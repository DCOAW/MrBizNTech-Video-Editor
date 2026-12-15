import test from 'node:test';
import assert from 'node:assert/strict';
import { transcript, validateInterview, interviewEdit, srt } from '../editor/lib/interview.mjs';
import { defaults } from '../editor/lib/plan.mjs';
import { prepare } from '../editor/lib/series-plan.mjs';
import { newKit, newEpisode } from '../editor/lib/series.mjs';

const words = [{start:.1,end:.7,text:'Today.'},{start:1,end:1.5,text:'Um,'},
  {start:1.5,end:2,text:'Umbrellas.'},{start:4,end:5,text:'Matter.'}];
const i = {words,assetId:'take',enabled:true,kept:[],silences:[{start:2,end:4}],threshold:1.2,
  fillers:true,pauses:true,captions:true,title:'Your take?',cta:'Follow @MrBizNTech'};
const clip = {assetId:'take',inSeconds:0,outSeconds:6};
const p = {interview:i,assets:[{id:'take',role:'video',duration:6,hasAudio:true}],clips:[clip],settings:defaults};

test('word import normalizes Scribe and Whisper and rejects mistimed entries',()=>{
  assert.deepEqual(transcript({words:[{type:'spacing'},...words]}),words);
  assert.deepEqual(transcript({segments:[{words:words.map(w=>({...w,word:' '+w.text}))}]}),words);
  assert.deepEqual(transcript({words:[words[1],{start:1.5,end:1.5,text:'today'}]}),[{...words[1],text:'Um, today'}]);
  assert.throws(()=>transcript({segments:[{text:'a whole phrase'}]}),/word-timed/);
  assert.throws(()=>validateInterview({...i,words:words.slice().reverse()},p.assets),/timing/);
  assert.throws(()=>validateInterview({...i,silences:[{start:4,end:8}]},p.assets),/timing/);
});

test('source times, breath padding, retained fillers and captions share the edited clock',()=>{
  const result = interviewEdit(i,clip);
  assert.deepEqual(result.cuts,[{a:30,b:45},{a:65,b:115}]);
  assert.equal(result.frames,115);
  assert.equal(result.cues[2].start,55/30);
  assert.match(srt(result.cues),/00:00:01,833/);
  assert.equal(result.cues[1].text,'Umbrellas.');
  const kept = interviewEdit({...i,kept:['word-1'],threshold:2.5},clip);
  assert.equal(kept.saved,0);
  assert.match(srt(kept.cues),/Um,/);
  assert.equal(interviewEdit({...i,silences:[{start:1,end:4}]},clip).cuts.length,1);
  const trim = interviewEdit(i,{...clip,inSeconds:1.5});
  assert.equal(trim.cues[0].start,0);
  assert.equal(trim.cuts.length,1);
});
test('interview graphic timings, source binding, optional studio inheritance and off switch',()=>{
  const {plan} = prepare(p,{assets:[]});
  assert.equal(plan.duration,115/30);
  assert.equal(plan.studio.scenes.find(s=>s.kind==='outro').end,plan.duration);
  assert.equal(plan.studio.scenes[0].text,i.title);
  assert.equal(plan.studio.scenes[0].end,plan.studio.scenes.at(-1).start);
  assert.equal(prepare({...p,interview:{...i,enabled:false}},{}).plan.duration,6);
  assert.throws(()=>prepare({...p,clips:[clip,clip]},{}),/original interview/);
  const kit = {...newKit(),id:'brand',black:'#0f0f0f'};
  const store = {campaigns:[{id:'c',kitId:'brand',name:'Show'}],kits:[kit],assets:[]};
  const episode = {...newEpisode('c',7),title:'Original'};
  const a=prepare({...p,episode},store);
  assert.equal(a.plan.studio.brand.black,kit.black);
  assert.equal(episode.title,'Original');
  assert.equal(kit.templates.intro.enabled,true);
});

import { createEditorApp } from '../editor/server.mjs';
import { run, checkTools } from '../editor/lib/media.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { loadImage,createCanvas } from '@napi-rs/canvas';

test('synthetic interview → scan silence → cut video and audio → download cover, SRT and MP4',async t=>{
  const tools=await checkTools();
  if (!tools.ffmpeg.ok || !tools.ffprobe.ok) return t.skip('Needs FFmpeg and ffprobe');
  const dir=await mkdtemp(join(tmpdir(),'guest-test-'));
  const app=await createEditorApp({dataDir:dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const api='http://127.0.0.1:'+app.server.address().port+'/api/';
  const {token}=await (await fetch(api+'status')).json();
  async function post(path,data,method='POST'){
    const response=await fetch(api+path,{method,headers:{'x-editor-token':token},body:Buffer.isBuffer(data)?data:JSON.stringify(data)});
    const result=await response.json(); assert.ok(response.ok,result.error); return result;
  }
  const project=await post('projects',{name:'Guest'});
  const path='projects/'+project.id;
  const file=join(dir,'test.mp4');
  await run('ffmpeg',['-v','error','-f','lavfi','-i',"color=blue:s=180x320:r=30:d=6,drawbox=c=red:t=fill:enable='gte(t,4)'",
    '-f','lavfi','-i',"aevalsrc='if(between(t,2,4),0,0.3*sin(2*PI*440*t))':s=48000:d=6",
    '-c:v','libx264','-threads','1','-c:a','aac',file]);
  const source=await post(path+'/assets?role=video&name=camera.mp4',await readFile(file));
  const assetId=source.assets[0].id;
  const {silences}=await post(path+'/interview-scan',{assetId,transcribe:false});
  assert.equal(silences.length,1);
  const saved=await post(path,{interview:{...i,assetId,silences}},'PATCH');
  assert.equal(saved.interview.words.length,4);
  const plan=await post(path+'/plan',{});
  assert.equal(plan.interview.cuts.length,2);
  const job=(await post(path+'/jobs',{})).jobs[0];
  const base=api+path+'/jobs/'+job.id+'/';
  let state;
  for(let n=0;n<600;n++){
    state=(await (await fetch(api+path)).json()).jobs[0];
    if(!['queued','running'].includes(state.status)) break;
    await new Promise(r=>setTimeout(r,200));
  }
  assert.equal(state.status,'completed',state.error);
  assert.ok(Math.abs(state.output.duration-115/30)<.08);
  const captions=await (await fetch(base+'captions')).text();
  assert.match(captions,/00:00:01,833/);
  assert.doesNotMatch(captions,/Um,/);
  const image=await loadImage(Buffer.from(await (await fetch(base+'thumbnail')).arrayBuffer()));
  const ctx=createCanvas(540,960).getContext('2d'); ctx.drawImage(image,0,0);
  assert.ok(ctx.getImageData(260,490,1,1).data[2]>200);
  assert.ok(ctx.getImageData(120,120,300,100).data.some((x,n)=>n%4===0 && x>200));
  const movie=Buffer.from(await (await fetch(base+'video')).arrayBuffer());
  const decode=(args)=>spawnSync('ffmpeg',['-v','error','-i','pipe:0',...args,'pipe:1'],{input:movie}).stdout;
  const pcm=decode(['-vn','-ac','1','-ar','16000','-f','s16le']);
  const energy=t=>{let sum=0;for(let k=0;k<800;k++)sum+=Math.abs(pcm.readInt16LE(2*(Math.round(t*16000)+k)));return sum/800;};
  assert.ok(energy(1.62)<100 && energy(2.05)>400);
  const rgb=decode(['-vf','crop=2:2:270:480','-pix_fmt','rgb24','-f','rawvideo']);
  assert.ok(rgb[47*12+2]>180 && rgb[60*12]>180);
});
