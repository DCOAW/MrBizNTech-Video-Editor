import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { initialZoom, validateZoom, checkEvents, suggestions, windowsFor, scaleAt, moveAt, profiles } from '../editor/lib/zoom.mjs';
import { defaults, validateSettings } from '../editor/lib/plan.mjs';
import { prepare } from '../editor/lib/series-plan.mjs';
import { newCaptions } from '../editor/lib/captions.mjs';
import { renderProject, run } from '../editor/lib/media.mjs';

const timeline={segments:[{timelineStart:0},{timelineStart:15}],duration:32,
  broll:[{start:10,end:12}],transitionSeconds:.5};
const event={start:2,end:6,peak:115,focus:'Center'};

test('priority phrases span caption groups, outrank hooks and respect word timings',()=>{
  const z={...initialZoom(),keywords:'new worlds, future'};
  const cues=[
    {start:0,end:1,text:'Why now?'},
    {start:3,end:5,text:'Imagine new',starts:[3,4.8]},
    {start:5,end:6,text:'worlds today.'},
    {start:10,end:11,text:'The future?'},
    {start:15,end:15.4,text:'100%'},
    {start:19,end:21,text:'We reached 1500 students.'},
    {start:29,end:31,text:'um...'}
  ];
  const picks=suggestions(cues,z,timeline);
  assert.equal(picks.length,2);
  assert.equal(picks[0].text,'Imagine new worlds today.');
  assert.equal(picks[0].time,4.5); // Segment-only timestamps bound the whole matching phrase.
  assert.ok(picks[0].reasons.includes('Keyword'));
  assert.ok(picks[1].reasons.includes('Number'));
  assert.deepEqual(suggestions(cues,{...z,events:picks.map(c=>c.move)},timeline),[]);
  assert.deepEqual(suggestions([],z,timeline),[]);
  assert.equal(z.events.length,0);
});

test('automatic and manual zooms avoid cutaways and transitions and ease to the original frame',()=>{
  const slots=windowsFor(timeline);
  assert.deepEqual(slots,[{start:0,end:10},{start:12,end:15},{start:15.5,end:32}]);
  for(const preset of Object.keys(profiles)) {
    const z={...initialZoom(),preset};
    assert.equal(moveAt(10,z,slots),null);
    assert.equal(moveAt(15.3,z,slots),null);
    const e=moveAt(12.1,z,slots);
    checkEvents([e],timeline);
    assert.equal(scaleAt(e,e.start),1);
    assert.equal(scaleAt(e,e.end),1);
    assert.equal(scaleAt(e,(e.start+e.end)/2),1.1);
  }
  assert.ok(scaleAt(event,2.4)<scaleAt(event,3.1));
  assert.equal(scaleAt(event,3),scaleAt(event,5));
  assert.throws(()=>checkEvents([{...event,end:12}],timeline),/B-roll/);
  assert.throws(()=>checkEvents([{...event,start:30,end:33}],timeline),/end/);
});

test('old projects stay still and invalid or overlapping moves never reach FFmpeg',()=>{
  assert.equal(validateSettings({}).zoom,null);
  for(const patch of [{focus:'constructor'},{peak:'105'},{peak:145},{end:2.2},{start:NaN},{start:-2}]) {
    assert.throws(()=>validateZoom({...initialZoom(),events:[{...event,...patch}]}));
  }
  assert.throws(()=>validateZoom({...initialZoom(),events:[event,event]}),/overlap/);
  assert.throws(()=>validateZoom({...initialZoom(),events:Array(25).fill(event)}));
  assert.throws(()=>validateZoom({...initialZoom(),preset:'__proto__'}));
});

const ff=spawnSync('ffmpeg',['-hide_banner','-filters'],{encoding:'utf8'});
test('export follows two zooms, preserves a cutaway, fixed captions, duration and audio',
  {skip:!ff.stdout?.includes('perspective')}, async t=>{
    const dir=await mkdtemp(join(tmpdir(),'zoom-render-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    await mkdir(join(dir,'media'));
    await run('ffmpeg',['-v','error','-f','lavfi','-i',
      'color=black:s=540x960:r=30:d=5,drawbox=x=100:y=30:w=30:h=890:t=fill:color=white',
      '-f','lavfi','-i','sine=frequency=440:duration=5','-c:v','libx264','-threads','1','-c:a','aac',join(dir,'media','clip.mp4')]);
    const id='12345678-1234-1234-1234-123456789abc';
    const asset={storageName:'clip.mp4',duration:5,hasAudio:true};
    const events=[{...event,start:.2,end:2.2,peak:120},{...event,start:3,end:5,peak:110}];
    const track=newCaptions();
    track.enabled=true;
    track.cues=[{text:'Stable',start:0,end:5}];
    Object.assign(track.style,{background:'#0000ff',opacity:100,position:'top'});
    const p={assets:[{...asset,id:'clip',role:'video'},{...asset,id,role:'broll'}],
      clips:[{assetId:'clip',inSeconds:0,outSeconds:5}],captionTrack:track,
      settings:{...defaults,zoom:{...initialZoom(),events},broll:[{assetId:id,start:2.2,duration:.8}]}};
    const edit=prepare(p,{assets:[]});
    events[0].end=3;
    assert.throws(()=>prepare(p,{assets:[]}),/B-roll/);
    const result=await renderProject({plan:edit.plan,project:edit.snapshot,projectDir:dir,jobId:'test',onUpdate:()=>{}});
    assert.ok(Math.abs(result.duration-5)<.06);
    const output=spawnSync('ffmpeg',['-v','error','-i',join(dir,'jobs','test','draft.mp4'),'-vf',
      "select='eq(n,0)+eq(n,18)+eq(n,36)+eq(n,54)+eq(n,78)+eq(n,120)+eq(n,149)'",
      '-fps_mode','vfr','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:12000000});
    assert.equal(output.status,0,output.stderr.toString());
    const data=output.stdout;
    for(const [i,x] of [100,83,66,83,100,83,100].entries()){
      const row=(i*960+480)*540*3;
      const edge=Math.floor(data.subarray(row,row+540*3).findIndex(v=>v>128)/3);
      assert.ok(Math.abs(edge-x)<=2,'sample '+i+' edge '+edge+' expected '+x);
      const panel=((i*960+118)*540+270)*3;
      assert.ok(data[panel+2]>180 && data[panel]<50);
    }
  });

test('horizontal flips apply per placement before captions are drawn', {skip:!ff.stdout?.includes('hflip')},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'flip-render-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'media'));
  await run('ffmpeg',['-v','error','-f','lavfi','-i',
    'color=black:s=180x320:r=30:d=2,drawbox=x=15:y=0:w=30:h=320:t=fill:color=white',
    '-c:v','libx264','-threads','1',join(dir,'media','asymmetric.mp4')]);
  const asset={storageName:'asymmetric.mp4',duration:2,hasAudio:false};
  const id='12345678-1234-1234-1234-123456789abc';
  const clip={assetId:'clip',inSeconds:0,outSeconds:2};
  const cut={assetId:id,duration:.5};
  const track=newCaptions();
  track.enabled=true;
  track.cues=[{start:0,end:4,text:'Left'}];
  Object.assign(track.style,{position:'top-left',background:'#0000ff',opacity:100});
  const project={assets:[{...asset,id:'clip',role:'video'},{...asset,id,role:'broll'}],
    clips:[clip,{...clip,flipHorizontal:true}],captionTrack:track,
    settings:{...defaults,broll:[{...cut,start:1,flipHorizontal:true},{...cut,start:3}]}};
  const {plan,snapshot}=prepare(project,{assets:[]});
  const result=await renderProject({project:snapshot,plan,projectDir:dir,jobId:'flip',onUpdate:()=>{}});
  assert.ok(Math.abs(result.duration-4)<.08);
  const pixels=spawnSync('ffmpeg',['-v','error','-i',join(dir,'jobs','flip','draft.mp4'),'-vf',
    "select='eq(n,15)+eq(n,36)+eq(n,75)+eq(n,96)',scale=180:320",'-fps_mode','vfr','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  assert.equal(pixels.status,0,pixels.stderr.toString());
  assert.equal(pixels.stdout.length,4*180*320*3);
  for(const [index,flipped] of [false,true,true,false].entries()){
    const pixel=(x,y,c)=>pixels.stdout[((index*320+y)*180+x)*3+c];
    assert.equal(pixel(30,150,0)>180,!flipped);
    assert.equal(pixel(149,150,0)>180,flipped);
    assert.ok(pixel(19,40,2)>160 && pixel(19,40,0)<60,'caption stays left');
  }
  project.clips[0].flipHorizontal='false';
  assert.throws(()=>prepare(project,{assets:[]}),/Horizontal flip/);
  assert.throws(()=>validateSettings({broll:[{...cut,flipHorizontal:1}]}),/Horizontal flip/);
});

test('precision events retain independent clocks, easing, focus, pan, disabling and cut mapping',async()=>{
  const {precise,cameraAt,shiftMove,ease}=await import('../editor/lib/zoom.mjs');
  const {editedSeconds,assemblySeconds}=await import('../editor/lib/sections.mjs');
  const e={...precise(event),peakTime:3,hold:1,initial:101,final:105,x:0,y:1,pan:true,panX:1,panY:0,easeIn:'linear',easeOut:'ease-in'};
  assert.deepEqual(validateZoom({...initialZoom(),events:[e]}).events,[e]);
  assert.deepEqual(cameraAt(e,2),{scale:1.01,x:0,y:1});
  assert.equal(cameraAt(e,3).scale,1.15);assert.equal(cameraAt(e,4).scale,1.15);
  assert.equal(cameraAt(e,5).scale,1.1375);assert.deepEqual(cameraAt(e,6),{scale:1.05,x:1,y:0});
  const copy=shiftMove(e,5);assert.equal(copy.peakTime,8);
  const z={...initialZoom(),events:[e,copy,{...e,enabled:false}]};validateZoom(z);
  assert.equal(cameraAt(z.events[2],3).scale,1);assert.equal(ease('ease-in-out cubic',.5),.5);
  for(const invalid of [{x:-.01},{panY:1.1},{peakTime:6},{hold:4},{initial:92},{easeIn:'unknown'}])
    assert.throws(()=>validateZoom({...z,events:[{...e,...invalid}]}));
  const cuts=[{a:15,b:30},{a:27,b:45},{a:60,b:75}];assert.equal(editedSeconds(3,cuts),1.5);assert.equal(assemblySeconds(.5,cuts),1.5);assert.equal(assemblySeconds(1.5,cuts),3);
});

test('encoded off-center pan follows the same frame samples after a clip offset', {skip:!ff.stdout?.includes('perspective')},async()=>{
  const {precise,cameraAt,zoomFilter}=await import('../editor/lib/zoom.mjs');
  const e={...precise({start:3,end:5,peak:120,focus:'Center'}),peakTime:3.6,hold:.4,x:.2,y:.4,pan:true,panX:.8,panY:.6,initial:103,final:106,easeIn:'ease-in-out cubic',easeOut:'ease-out'};
  const w=180,h=100,cmd=spawnSync('ffmpeg',['-v','error','-f','lavfi','-i','color=black:s=180x100:r=30:d=2,drawbox=x=58:y=10:w=8:h=70:color=white:t=fill','-vf',zoomFilter(e,3),'-pix_fmt','gray','-f','rawvideo','pipe:1'],{maxBuffer:2e6});
  assert.equal(cmd.status,0,cmd.stderr.toString());
  for(const n of [0,8,18,25,36,50,59]){
    const view=cameraAt(e,3+n/30),x=58*view.scale+w*view.x*(1-view.scale);
    const i=(n*h+45)*w,actual=cmd.stdout.subarray(i,i+w).findIndex(v=>v>128);
    assert.ok(Math.abs(actual-x)<2,'frame '+n+' pixel '+actual+' expected '+x);
  }
});

test('section removal compresses a precision zoom and a timed CTA on the same frames', {skip:!ff.stdout?.includes('perspective')},async t=>{
  const {precise,cameraAt}=await import('../editor/lib/zoom.mjs');
  const {emptyStudio,newLayer}=await import('../editor/lib/brand-layers.mjs');
  const {newLayout}=await import('../editor/lib/canvas-layout.mjs');
  const dir=await mkdtemp(join(tmpdir(),'motion-cuts-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'media'));
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=black:s=180x320:r=30:d=3,drawbox=x=58:y=70:w=8:h=130:color=white:t=fill','-threads','1',join(dir,'media','stripe.mp4')]);
  const id=crypto.randomUUID(),layout=newLayout(),branded=emptyStudio();
  layout.custom=[180,320];
  const cta=newLayer('cta');Object.assign(cta,{text:'',start:1.5,end:2,box:{x:.1,y:.15,w:.5,h:.1}});
  cta.style.background='#ff0000';cta.style.backgroundOpacity=1;branded.layers.push(cta);
  const e={...precise({start:1,end:2.5,peak:120,focus:'Center'}),x:.15,y:.5,peakTime:1.7,hold:.25};
  const props={assets:[{id,role:'video',storageName:'stripe.mp4',duration:3,hasAudio:false}],clips:[{assetId:id,inSeconds:.5,outSeconds:1.5},{assetId:id,inSeconds:1,outSeconds:2.5}],
    settings:{...defaults,layout,branded,quality:'final',zoom:{...initialZoom(),events:[e]},sections:[{kind:'pause',a:36,b:45}]}};
  const {plan,snapshot}=prepare(props,{assets:[]});
  await renderProject({plan,project:snapshot,projectDir:dir,jobId:'short',onUpdate(){}});
  const rgb=spawnSync('ffmpeg',['-v','error','-i',join(dir,'jobs','short','draft.mp4'),'-an','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:16e6});
  assert.equal(rgb.status,0,rgb.stderr.toString());
  for(const n of [31,35,36,40,49,50,52,60]){
    const original=(n+(n>=36?9:0))/30,{scale,x}=cameraAt(e,original),off=n*180*320;
    const expected=58*scale+x*180*(1-scale),row=rgb.stdout.subarray((off+130*180)*3,(off+131*180)*3);
    const edge=Math.floor(row.findIndex(v=>v>155)/3);assert.ok(Math.abs(edge-expected)<=2,'framing at cut frame '+n);
    const red=rgb.stdout[(off+60*180+35)*3];assert.equal(red>170,original>=1.5&&original<2,'CTA at cut frame '+n);
  }
});
