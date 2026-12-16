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
import { speechWav, generateCaptions } from '../editor/lib/caption-audio.mjs';
import { defaults } from '../editor/lib/plan.mjs';
import { run, renderProject } from '../editor/lib/media.mjs';

function fixture() {
  const assets=[{role:'video',id:'clip',storageName:'clip.mp4',hasAudio:true,duration:3}];
  const track=newCaptions();
  track.enabled=true;
  track.cues=[{start:.5,end:1.8,text:'YES NOW',starts:[.5,1.2]}];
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
  reject({logo:{...track.logo,id:'../outside'}});
  for(const patch of [{font:'constructor'},{background:'invalid'},{position:'unknown'},{opacity:121},{lines:4}])
    reject({style:{...track.style,...patch}});
  reject({cues:[...track.cues,...track.cues]});
  reject({cues:[{...track.cues[0],starts:[0,1]}]});
  track.cues[0].end=4;assert.throws(()=>prepare(p,store),/ends after/);
});

test('all templates and positions render, respecting measured or estimated word starts',()=>{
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
  assert.equal(regroup(cues,1)[1].start,1);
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
    assert.deepEqual(cues,[{text:'Hi there',start:.6,end:1.3,starts:[.6,1.1]}]);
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
