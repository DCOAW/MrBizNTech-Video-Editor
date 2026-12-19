import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { newCaptions, drawCaptions, presets, groupWords, regroup, validateCaptions, anchors } from '../editor/lib/captions.mjs';
import { newEpisode, newKit, parseCaptions } from '../editor/lib/series.mjs';
import { prepare } from '../editor/lib/series-plan.mjs';
import { cutPlan, speechSuggestions, section, retimeSrt } from '../editor/lib/sections.mjs';
import { speechWav, generateCaptions, scanSpeechPauses } from '../editor/lib/caption-audio.mjs';
import { textZones, overlayBox, safeZone } from '../editor/lib/text-layout.mjs';
import { drawStudio } from '../editor/lib/series-draw.mjs';
import { defaults, planOverlay } from '../editor/lib/plan.mjs';
import { run, renderProject } from '../editor/lib/media.mjs';

function fixture() {
  const assets=[{role:'video',id:'clip',storageName:'clip.mp4',hasAudio:true,duration:3}];
  const track=newCaptions();
  track.enabled=true;
  track.cues=[{start:.5,end:1.8,text:'YES NOW',starts:[.5,1.2],ends:[1.1,1.8],timingSource:'verified'}];
  track.style={...track.style,size:96,background:'#0000ff',opacity:100,position:'center',accent:'#ffff00',highlight:true};
  track.logo.id='logo';
  return {p:{assets,settings:{...defaults},clips:[{assetId:'clip',inSeconds:0,outSeconds:3}],captionTrack:track},
    store:{assets:[{id:'logo',type:'logos',name:'Brand PNG'}]}};
}
test('caption designer validates positions, timing, references and hard overrides without modifying an episode',()=>{
  const {p,store}=fixture(), track=p.captionTrack;
  const kit={...newKit(),id:'kit',logos:['logo']};
  store.kits=[kit];store.campaigns=[{id:'series',kitId:'kit',name:'Series'}];
  p.episode={...newEpisode('series',1),title:'Guest',cues:[{start:.2,end:1,text:'Legacy'}]};
  const {snapshot,plan}=prepare(p,store);
  assert.equal(plan.studio.brand.watermark,'off');
  assert.equal(plan.studio.scenes.some(s=>s.kind==='captions'),false);
  assert.equal(snapshot.assets.filter(a=>a.id==='logo').length,1);
  assert.equal(kit.watermark,'top-right');
  track.enabled=false;track.logo.id='';
  const legacy=prepare(p,store).plan;
  assert.ok(legacy.studio.scenes.some(s=>s.kind==='captions'));
  assert.equal(legacy.studio.brand.watermark,'top-right');
  assert.equal(plan.captionTrack.enabled,true);
  track.enabled=true;
  const reject=change=>assert.throws(()=>validateCaptions({...track,...change},store.assets));
  for (const overlayOffset of [-1,26,1.2,'5',null]) reject({overlayOffset});
  delete track.overlayOffset;
  validateCaptions(track,store.assets);
  reject({logo:{...track.logo,id:'../outside'}});
  for(const patch of [{font:'constructor'},{background:'invalid'},{position:'unknown'},{opacity:121},{lines:4}])
    reject({style:{...track.style,...patch}});
  reject({cues:[...track.cues,...track.cues]});
  reject({cues:[{...track.cues[0],starts:[0,1]}]});
  track.cues[0].end=4;assert.throws(()=>prepare(p,store),/ends after/);
});

test('all templates and positions render, using word highlighting only for measured intervals',()=>{
  assert.equal(Object.keys(presets).length,8);
  const {p,store}=fixture(), track=p.captionTrack;
  const canvas=createCanvas(540,960),ctx=canvas.getContext('2d');
  for(const style of Object.values(presets)) for(const position of anchors) {
    track.style={...style,position};
    validateCaptions(track,store.assets);
    ctx.clearRect(0,0,540,960);
    drawCaptions(ctx,track,'vertical',.7);
    assert.ok(ctx.getImageData(0,0,540,960).data.some(x=>x>0));
  }
  const grouped=groupWords([{word:'Hello',start:.1,end:.45},{word:'world',start:.55,end:1}],5,1);
  assert.deepEqual(grouped[0].starts,[.1,.55]);
  assert.equal(regroup(grouped,1)[1].start,.55);
  const cues=parseCaptions('WEBVTT\n\n00:00.000 --> 00:02.000\nTwo words');
  assert.deepEqual(regroup(cues,1),cues);
});

const ff=spawnSync('ffmpeg',['-version']).status===0;
async function workspace(t) {
  const dir=await mkdtemp(join(tmpdir(),'caption-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'project','media'),{recursive:true});
  await mkdir(join(dir,'brand-assets'));
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=black:s=180x320:r=30:d=3',
    '-f','lavfi','-i','sine=frequency=440:duration=3','-c:v','libx264','-threads','1','-c:a','aac',join(dir,'project','media','clip.mp4')]);
  const canvas=createCanvas(40,40),ctx=canvas.getContext('2d');
  ctx.fillStyle='red';ctx.fillRect(0,0,24,40);
  await writeFile(join(dir,'brand-assets','logo'),await canvas.encode('png'));
  return join(dir,'project');
}
test('render transparent persistent logo, styled words, gaps and edited SRT in an ordinary project', {skip:!ff},async t=>{
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  p.assets.push({role:'captions',id:'12345678-1234-1234-1234-123456789abc'});
  p.settings.captionsAssetId='12345678-1234-1234-1234-123456789abc';
  const {plan,snapshot}=prepare(p,store);
  assert.equal(plan.captionsAssetId,null);
  const jobId='render';
  await renderProject({project:snapshot,plan,projectDir,jobId,onUpdate:()=>{}});
  const dir=join(projectDir,'jobs',jobId);
  const srt=await readFile(join(dir,'captions.srt'),'utf8');
  assert.match(srt,/00:00:00,500 --> 00:00:01,800\nYES NOW/);
  const result=spawnSync('ffmpeg',['-v','error','-i',join(dir,'draft.mp4'),'-vf',
    "select='eq(n,0)+eq(n,24)+eq(n,45)+eq(n,84)'",'-fps_mode','vfr','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:8000000});
  assert.equal(result.status,0,result.stderr.toString());
  const pixel=(n,x,y,k)=>result.stdout[((n*960+y)*540+x)*3+k];
  for(const n of [0,1,2,3]){
    assert.ok(pixel(n,415,150,0)>180,'red logo at sample '+n);
    assert.ok(pixel(n,475,150,0)<40,'transparent logo edge');
    assert.equal(pixel(n,270,407,2)>150,[1,2].includes(n),'caption panel at sample '+n);
  }
  function yellow(n,start,end){
    let count=0;
    for(let x=start;x<end;x++) for(let y=410;y<465;y++)
      if(pixel(n,x,y,0)>170 && pixel(n,x,y,1)>170 && pixel(n,x,y,2)<110) count++;
    return count;
  }
  assert.ok(yellow(1,165,250)>60 && yellow(1,285,370)<10,'first active word');
  assert.ok(yellow(2,285,370)>60 && yellow(2,165,250)<10,'second active word');
});

test('transcription input honors trims, silent clips, transition overlap and delayed sequential voiceovers', {skip:!ff},async t=>{
  const dir=await workspace(t);
  const {p,store}=fixture();
  p.assets.push({...p.assets[0],id:'muted',hasAudio:false},{...p.assets[0],id:'22345678-1234-1234-1234-123456789abc',duration:1,role:'voiceover'});
  p.clips=[{assetId:'muted',inSeconds:1,outSeconds:2.5},{assetId:'clip',inSeconds:.5,outSeconds:2.5}];
  Object.assign(p.settings,{transition:'fade',transitionSeconds:.3,voiceStart:.4,voiceAssetId:'22345678-1234-1234-1234-123456789abc',voiceSequence:['22345678-1234-1234-1234-123456789abc','22345678-1234-1234-1234-123456789abc']});
  const edit=prepare(p,store);
  for(const voice of [true,false]){
    const file=join(dir,voice?'voice.wav':'camera.wav');
    await speechWav(edit,dir,voice,file);
    const pcm=spawnSync('ffmpeg',['-v','error','-i',file,'-f','s16le','pipe:1']).stdout;
    const energy=time=>pcm.subarray(time*32000,time*32000+2400).some(v=>v>25);
    assert.ok(Math.abs(pcm.length/32000-(voice?2.4:3.2))<.01);
    assert.equal(energy(.1),false);
    assert.equal(energy(.75),voice);
    assert.ok(energy(2));
  }
  // Exercise the command contract without downloading a model during tests.
  if(process.platform==='win32') return;
  await writeFile(join(dir,'whisper'),`#!/usr/bin/env node
const fs=require('node:fs');
if (!fs.existsSync('speech.wav') || !process.argv.includes('--word_timestamps')) process.exit(1);
fs.writeFileSync('speech.json', JSON.stringify({segments:[{words:[{word:'Hi',start:.6,end:1},{word:'there',start:1.1,end:1.3}]}]}));
`,{mode:0o755});
  const prev=process.env.PATH;
  try {
    process.env.PATH=dir+':'+prev;
    const cues=await generateCaptions(edit,dir,true,4);
    assert.deepEqual(cues,[{text:'Hi there',start:.6,end:1.3,starts:[.6,1.1],ends:[1,1.3],timingSource:'whisper'}]);
  } finally {process.env.PATH=prev;}
});

test('a standalone logo stays visible across clip joins with subtitles disabled', {skip:!ff},async t=>{
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  p.clips=[{assetId:'clip',inSeconds:0,outSeconds:1},{assetId:'clip',inSeconds:1,outSeconds:2}];
  p.captionTrack.enabled=false;
  p.captionTrack.logo.position='bottom-left';
  const {plan,snapshot}=prepare(p,store);
  assert.equal(plan.captionTrack.cues.length,0);
  await renderProject({project:snapshot,plan,projectDir,jobId:'logo',onUpdate:()=>{}});
  const result=spawnSync('ffmpeg',['-v','error','-i',join(projectDir,'jobs','logo','draft.mp4'),
    '-vf','crop=2:2:64:700','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.equal(result.status,0,result.stderr.toString());
  assert.ok(result.stdout.length>=59*12);
  for(let n=0;n<result.stdout.length;n+=12) assert.ok(result.stdout[n]>180,'logo on frame '+n/12);
});

test('reserve space only for simultaneous captions and keep tall titles inside all four frames',()=>{
  const {p}=fixture(), track=p.captionTrack;
  const intro=planOverlay({start:0,end:1,text:'ONE\nTWO\nTHREE',design:{template:'lift',size:160}});
  const later={...intro,start:1.8,end:3};
  for (const [aspect,w,h] of [['vertical',540,960],['landscape',960,540],['square',540,540],['portrait',544,680]]) {
    const safe=safeZone(w,h,aspect);
    for (const position of anchors) {
      Object.assign(track.style,{position,lines:3,size:130,padding:40,outline:10,shadow:12});
      const layout=()=>textZones(w,h,aspect,track,null,[intro,later]);
      track.overlayOffset=0;
      const auto=layout().get(intro);
      track.overlayOffset=25;
      const zones=layout(), free=zones.get(intro);
      assert.ok(!zones.has(later),'touching endpoints do not overlap');
      if (position.startsWith('top')) assert.ok(free.y>auto.y);
      else assert.deepEqual(free,auto);
      const box=overlayBox(intro,w,h,4,free);
      assert.ok(box.min<=box.top && box.top<=box.max);
      assert.ok(box.min-box.pad>=safe.y);
      assert.ok(box.max+3*box.leading+box.pad<=safe.y+safe.h);
    }
  }
  track.enabled=false;
  assert.equal(textZones(540,960,'vertical',track,null,[intro]).size,0);
});

test('Street Interview and Series Studio titles avoid caption bands throughout the rise animation',()=>{
  const {p,store}=fixture();
  p.interview={assetId:'clip',enabled:true,words:[],kept:[],silences:[],threshold:1.2,
    fillers:false,pauses:false,captions:false,title:'What inspires you?',cta:''};
  p.captionTrack.style.position='top-right';
  p.captionTrack.overlayOffset=6;
  const {plan}=prepare(p,store);
  const {studio,captionTrack}=plan;
  const title=studio.scenes.find(s=>s.kind==='title');
  const ctx=createCanvas(540,960).getContext('2d');
  studio.brand.templates.title.motion='rise';
  for (const kind of ['title','intro']) {
    title.kind=kind;
    studio.brand.templates[kind].position='top';
    const zones=textZones(540,960,'vertical',captionTrack,studio);
    const zone=zones.get(title);
    assert.ok(zone.y>=960*.18+96*1.22);
    for (const time of [.08,1,title.end-.08]) {
      drawStudio(ctx,studio,'vertical',time,new Map(),false,zones);
      const above=ctx.getImageData(0,0,540,Math.floor(zone.y)).data;
      assert.ok(!above.some(Boolean),'no title pixels in caption area');
      assert.ok(ctx.getImageData(0,Math.ceil(zone.y),540,Math.floor(zone.h)).data.some(Boolean));
    }
  }
  const cue={kind:'captions',start:0,end:1,text:'Native',detail:''};
  studio.scenes.push(cue);
  studio.brand.templates.captions.anchors.vertical='top';
  const native=textZones(540,960,'vertical',null,studio);
  assert.ok(native.get(title).y>native.get(cue).y+native.get(cue).h);
});

test('render animated three-line overlay below top captions on entrance, hold and exit',{skip:!ff},async t=>{
  if (!/\bdrawtext\b/.test(await run('ffmpeg',['-hide_banner','-filters']))) return t.skip('drawtext unavailable');
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  p.captionTrack.style.position='top';
  p.captionTrack.overlayOffset=7;
  p.captionTrack.logo.id='';
  p.settings.overlays=[{start:.5,end:1.8,text:'WELCOME\nTO THE\nSHOW',
    design:{template:'lift',background:'custom',tint:'#ff0000',enter:'top',exit:'top'}}];
  const {plan,snapshot}=prepare(p,store);
  await renderProject({project:snapshot,plan,projectDir,jobId:'spacing',onUpdate:()=>{}});
  const result=spawnSync('ffmpeg',['-v','error','-i',join(projectDir,'jobs','spacing','draft.mp4'),
    '-vf',"select='eq(n,20)+eq(n,30)+eq(n,49)'",'-fps_mode','vfr','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:6000000});
  assert.equal(result.status,0,result.stderr.toString());
  for (let n=0;n<3;n++) {
    let blue=-1,red=960;
    for (let y=0;y<960;y++) for (let x=0;x<540;x++) {
      const i=((n*960+y)*540+x)*3, r=result.stdout[i], b=result.stdout[i+2];
      if (b>150 && r<60) blue=y;
      if (r>85 && result.stdout[i+1]<45 && b<45) red=Math.min(red,y);
    }
    assert.ok(blue>115 && red<760 && red>blue+960*.07,'visible, separated panels at sample '+n+' blue='+blue+' red='+red);
  }
});

test('social card appends logo, CTA and website after footage on the export clock', {skip:!ff}, async t=>{
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  delete p.captionTrack;
  const id='f828a820-b4cd-487c-a974-59cc43689ee5';
  store.assets[0].id=id;
  const shared=join(projectDir,'..','brand-assets');
  await writeFile(join(shared,id),await readFile(join(shared,'logo')));
  const card=p.settings.endCard={enabled:true,seconds:3,logoId:id,website:'onanother.world',cta:'See the next episode'};
  for (const seconds of [3,4,5]){
    card.seconds=seconds;
    assert.equal(prepare(p,store).plan.exportDuration,3+seconds);
  }
  card.seconds=2;
  assert.throws(()=>prepare(p,store),/card settings/);
  card.seconds=3;
  const {plan,snapshot}=prepare(p,store);
  assert.equal(plan.duration,3);
  await renderProject({plan,project:snapshot,projectDir,jobId:'social',onUpdate:()=>{}});
  const file=join(projectDir,'jobs','social','draft.mp4');
  const pixels=spawnSync('ffmpeg',['-v','error','-ss','5.8','-i',file,'-frames:v','1','-vf','scale=180:320','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.equal(pixels.status,0);
  const data=pixels.stdout;
  function visible(top,bottom,predicate){
    for(let i=top*180*3;i<bottom*180*3;i+=3) if(predicate(data[i],data[i+1],data[i+2])) return true;
    return false;
  }
  assert.ok(visible(65,145,(r,g,b)=>r>200 && g<60 && b<60),'logo');
  assert.ok(visible(154,197,(r,g,b)=>Math.min(r,g,b)>180),'CTA');
  assert.ok(visible(220,247,(r,g,b)=>g>155 && g>b+35),'website');
  const audio=spawnSync('ffmpeg',['-v','error','-ss','4','-i',file,'-t','1','-f','s16le','pipe:1']);
  assert.ok(audio.stdout.length>1000 && audio.stdout.every(byte=>byte===0),'silent end card');
});

test('three motion reveals retain story length and render the chosen end card background', {skip:!ff}, async t=>{
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  delete p.captionTrack;
  const logoId='10000000-0000-4000-8000-000000000001';
  const imageId='10000000-0000-4000-8000-000000000002';
  const shared=join(projectDir,'..','brand-assets');
  store.assets[0].id=logoId;
  store.assets.push({type:'backgrounds',id:imageId});
  await writeFile(join(shared,logoId),await readFile(join(shared,'logo')));
  const image=createCanvas(120,40), ctx=image.getContext('2d');
  ctx.fillStyle='#0000ff';ctx.fillRect(0,0,120,40);
  await writeFile(join(shared,imageId),await image.encode('png'));
  const card=p.settings.endCard={enabled:true,seconds:3,logoId,website:'example.com',cta:'Follow along',
    backgroundColor:'#00ff00',backgroundId:logoId};
  assert.throws(()=>prepare(p,store),/available end card background/);
  for(const transition of ['slideleft','wipeup','circleopen']){
    card.transition=transition;
    card.backgroundId=transition==='circleopen'?imageId:'';
    const {snapshot,plan}=prepare(p,store);
    const output=await renderProject({project:snapshot,plan,projectDir,jobId:transition,onUpdate:()=>{}});
    assert.ok(Math.abs(output.duration-6)<.06);
    const file=join(projectDir,'jobs',transition,'draft.mp4');
    const sample=spawnSync('ffmpeg',['-v','error','-i',file,'-vf',
      "select='eq(n,89)+eq(n,98)+eq(n,178)',scale=60:100",'-fps_mode','vfr','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    assert.equal(sample.status,0);
    assert.equal(sample.stdout.length,60*100*3*3);
    const channel=card.backgroundId?2:1;
    const coverage=[0,1,2].map(frame=>{
      let count=0;
      for(let i=0;i<6000;i++){
        const offset=(frame*6000+i)*3;
        if(sample.stdout[offset+channel]>80 && sample.stdout[offset]<50) count++;
      }
      return count;
    });
    assert.ok(coverage[0]<10 && coverage[1]>50 && coverage[1]<coverage[2]-50 && coverage[2]>4000,
      transition+' background coverage '+coverage.join(','));
  }
});


test('section analysis respects word boundaries, keeps the first take, and merges intersecting cuts',()=>{
  const cues=[
    {start:0,end:.3,text:'Um!'},
    {start:.5,end:1.4,text:'Build this',starts:[.5,1]},
    {start:1.4,end:2.5,text:'with us.'},
    {start:3,end:4,text:'BUILD this WITH US!'},
    {start:4,end:5,text:'summary summer'},
  ];
  const picks=speechSuggestions(cues);
  assert.deepEqual(picks.map(({a,b,kind})=>({a,b,kind})),[section(0,.3,'filler'),section(3,4,'repeat')]);
  assert.deepEqual(speechSuggestions([{start:0,end:2,text:'I um wonder'}]),[]);
  const {cuts,frames}=cutPlan([...picks,section(.1,.6)],5);
  assert.deepEqual(cuts,[{a:0,b:18},{a:90,b:120}]);assert.equal(frames,102);
  assert.throws(()=>cutPlan([section(4,6)],5),/past the edit/);
  assert.throws(()=>cutPlan([section(0,5)],5),/at least one frame/);
  assert.match(retimeSrt('1\n00:00:00,000 --> 00:00:03,000\nTwo\nlines',cuts),/00:00:00,000 --> 00:00:02,400\nTwo\nlines/);
});

test('cleanup removes fully cut words from a styled caption while retaining the editable transcript',()=>{
  const {p,store}=fixture();
  p.captionTrack.cues=[{start:.2,end:2,text:'Build um together',starts:[.2,.8,1.2]}];
  p.settings.sections=[section(.8,1.2,'filler')];
  assert.deepEqual(prepare(p,store).plan.captionTrack.cues[0],{start:.2,end:2,text:'Build together',starts:[.2,1.2]});
  assert.equal(p.captionTrack.cues[0].text,'Build um together');
});

test('section export cuts both streams across clip boundaries and retimes downloadable captions', {skip:!ff}, async t=>{
  const projectDir=await workspace(t);
  const {p,store}=fixture();
  // Green and an 880 Hz tone should disappear along with the middle clip.
  const mid='mid.mp4';
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=lime:s=180x320:r=30:d=1',
    '-f','lavfi','-i','sine=frequency=880:duration=1','-c:v','libx264','-threads','1','-c:a','aac',join(projectDir,'media',mid)]);
  p.assets.push({...p.assets[0],id:'middle',duration:1,storageName:mid});
  p.clips=[{assetId:'clip',inSeconds:0,outSeconds:1},{assetId:'middle',inSeconds:0,outSeconds:1},{assetId:'clip',inSeconds:2,outSeconds:3}];
  p.settings.sections=[section(.8,1.4),section(1.3,2.1,'repeat')];
  p.captionTrack.cues=[{start:1,end:2,text:'Repeat'},{start:2.2,end:2.8,text:'Keep'}];
  const {plan,snapshot}=prepare(p,store);
  assert.equal(plan.cleanup.frames,51);
  assert.deepEqual(p.captionTrack.cues[1],{start:2.2,end:2.8,text:'Keep'});
  const jobId='cleanup';
  await renderProject({project:snapshot,plan,projectDir,jobId,onUpdate(){}});
  const file=join(projectDir,'jobs',jobId,'draft.mp4');
  const video=spawnSync('ffmpeg',['-v','error','-i',file,'-vf','crop=8:8:4:4','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.equal(video.status,0);assert.equal(video.stdout.length,51*8*8*3);
  assert.ok(!video.stdout.some(v=>v>40),'green middle clip removed');
  const pcm=spawnSync('ffmpeg',['-v','error','-i',file,'-ar','8000','-ac','1','-f','f32le','pipe:1']).stdout;
  const power=(t,f)=>{let x=0,y=0;for(let n=0;n<800;n++){
    const s=pcm.readFloatLE(4*(Math.round(t*8000)+n)), a=2*Math.PI*f*n/8000;
    x+=s*Math.cos(a);y+=s*Math.sin(a);
  }return Math.hypot(x,y);};
  for (const t of [.2,.85,1.2]) assert.ok(power(t,440)>5*power(t,880));
  const srt=await readFile(join(projectDir,'jobs',jobId,'captions.srt'),'utf8');
  assert.doesNotMatch(srt,/Repeat/);assert.match(srt,/00:00:00,900 --> 00:00:01,500\nKeep/);
  const edit=prepare({...p,settings:{...p.settings,sections:[]},assets:p.assets.map(a=>a.id==='middle'?{...a,hasAudio:false}:a)},store);
  const {silences}=await scanSpeechPauses(edit,projectDir,false);
  assert.ok(silences.some(s=>Math.abs(s.start-1)<.1 && Math.abs(s.end-2)<.1));
});

test('segment clocks never animate spoken words and keyword suggestions require approval',async()=>{
  const {captionFrames,dnyStyle,suggestKeywords,reliable,studioPresets}=await import('../editor/lib/caption-studio.mjs');
  for(const style of Object.values(studioPresets))validateCaptions({...newCaptions(),style},[]);
  for(const header of ['','WEBVTT\n\n']){
    const [c]=parseCaptions(header+'1\n00:00:00.000 --> 00:00:02.000\nAI and small business');
    assert.equal(reliable(c),false);
    assert.deepEqual([...captionFrames({style:{...dnyStyle,animation:'active'},cues:[c]},2)],[0,60]);
    assert.deepEqual(suggestKeywords(c).map(x=>x.label),['AI','small business']);
    assert.equal(c.marks,undefined);
  }
  const legacy={start:0,end:2,text:'AI today',starts:[0,1]};
  assert.equal(reliable(legacy),false);
  const measured={...legacy,ends:[.5,1.5],timingSource:'whisper'};
  assert.deepEqual([...captionFrames({style:studioPresets['Active word highlight'],cues:[measured]},2)].sort((a,b)=>a-b),[0,15,30,45,60]);
});
test('keyword ranges and measured intervals follow splits, merges, timeline nudges and removals',async()=>{
  const {splitCue,mergeCues,reliable,shiftCue}=await import('../editor/lib/caption-studio.mjs');
  const {survivingWords}=await import('../editor/lib/sections.mjs');
  const c={id:'source',start:0,end:2,text:'Build um real impact',style:{size:74},starts:[0,.5,1,1.5],ends:[.4,1,1.4,2],timingSource:'verified',
    marks:[{from:2,to:4,bold:true,italic:false,animate:false,color:'#FAAF3C'}]};
  const [a,b]=splitCue(c,2);
  assert.equal(a.id,c.id);assert.notEqual(b.id,a.id);assert.equal(b.marks[0].from,0);
  const joined=mergeCues(a,b);assert.deepEqual(joined,c);
  const [short]=survivingWords([c],[section(.5,1)]);
  assert.equal(short.text,'Build real impact');assert.equal(short.marks[0].from,1);assert.ok(reliable(short));
  shiftCue(short,1);assert.equal(short.starts[1],2);assert.equal(short.ends[1],2.4);
  assert.equal(c.text,'Build um real impact');
  const plain={id:'segment',start:0,end:3,text:'Choose the time'};
  assert.throws(()=>splitCue(plain,1,0),/playhead/);
  assert.deepEqual(splitCue(plain,1,1.75).map(x=>[x.start,x.end,reliable(x)]),[[0,1.75,false],[1.75,3,false]]);
});
test('shared painter matches stationary caption bounds and phrase colors in the encoded zoomed video',{skip:!ff},async t=>{
  const {captionBox,dnyStyle}=await import('../editor/lib/caption-studio.mjs');
  const {initialZoom}=await import('../editor/lib/zoom.mjs');
  const {newLayout}=await import('../editor/lib/canvas-layout.mjs');
  const {p,store}=fixture(),projectDir=await workspace(t),track=p.captionTrack;
  const layout=newLayout('dny');
  const boxes=['top','videoTop','videoCenter','videoBottom','bottom'].map(placement=>captionBox({placement},layout));
  assert.ok(boxes[0].y<boxes.at(-1).y);assert.ok(boxes[1].y<boxes[2].y&&boxes[2].y<boxes[3].y);
  track.logo.id='';track.placement='custom';track.box={x:.1,y:.2,w:.8,h:.2};track.style={...dnyStyle};
  track.cues=[{id:'dny',start:0,end:3,text:'Create real impact',style:{size:72},marks:[{from:2,to:3,color:'#FAAF3C',bold:true,italic:true,animate:false}]}];
  p.clips[0].flipHorizontal=true;
  p.settings.zoom={...initialZoom(),events:[{start:0,end:2.8,peak:122,focus:'Center'}]};
  const {plan,snapshot}=prepare(p,store);
  await renderProject({project:snapshot,plan,projectDir,jobId:'stationary',onUpdate:()=>{}});
  const file=join(projectDir,'jobs','stationary','draft.mp4'),w=plan.width,h=plan.height,canvas=createCanvas(w,h),ctx=canvas.getContext('2d');
  drawCaptions(ctx,track,'vertical',.5);
  const goldBox=(data,channels)=>{
    let left=w,top=h,right=-1,bottom=-1;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*channels;
      if(data[i]>190&&data[i+1]>105&&data[i+1]<215&&data[i+2]<130&&(channels===3||data[i+3]>128)){
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
    assert.ok(right-left>20&&bottom-top>5);return [left,top,right,bottom];
  };
  const expected=goldBox(ctx.getImageData(0,0,w,h).data,4);
  for(const sec of ['0.2','1.4','2.6']){
    const result=spawnSync('ffmpeg',['-v','error','-ss',sec,'-i',file,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:w*h*4});
    assert.equal(result.status,0,result.stderr.toString());
    goldBox(result.stdout,3).forEach((x,i)=>assert.ok(Math.abs(x-expected[i])<=3,'shared bounds at '+sec+' sec'));
  }
  const updated={...track,style:{...track.style,size:32,color:'#CCEEFF'}};
  assert.deepEqual(updated.cues[0].style,{size:72});
  validateCaptions(updated,[]);
});
