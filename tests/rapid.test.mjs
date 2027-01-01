import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,copyFile,symlink,readdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createEditorApp} from '../editor/server.mjs';
import {run,probe} from '../editor/lib/media.mjs';
import {cachedSpeech} from '../editor/lib/speech-cache.mjs';
import {starters} from '../editor/lib/rapid.mjs';
import {newCaptions} from '../editor/lib/captions.mjs';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'rapid-test-')),dir=join(root,'data'),inbox=join(root,'inbox');
  let app,base,token;
  async function start(){
    app=await createEditorApp({dataDir:dir,inboxRoot:inbox,inboxInterval:600000});
    await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
    base='http://127.0.0.1:'+app.server.address().port+'/api/';
    token=(await(await fetch(base+'status')).json()).token;
  }
  await start();
  t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
  async function request(path,input,method=input?'POST':'GET'){
    const r=await fetch(base+path,{method,headers:{'x-editor-token':token},body:Buffer.isBuffer(input)?input:JSON.stringify(input)});
    if(!r.ok)throw Error((await r.json()).error);
    return r.headers.get('content-type').includes('json')?r.json():Buffer.from(await r.arrayBuffer());
  }
  const file=join(root,'video.mp4');
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=1280x720:r=30:d=2','-f','lavfi','-i','anullsrc=d=2','-c:v','libx264','-threads','1','-c:a','aac',file]);
  async function finished(path){
    for(let i=0;i<240;i++){
      const p=await request(path),job=p.jobs.at(-1);
      if(job.status==='failed')assert.fail(job.error);
      if(job.status==='completed')return p;
      await delay(250);
    }
    assert.fail('Render timed out');
  }
  return {request,dir,inbox,file,finished,scan:()=>app.scanInbox(),restart:async()=>{await app.close();await start();}};
}

test('speech cache reuses word times across regrouping and invalidates changed audio and broken entries',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'speech-test-')),file=join(dir,'audio.wav');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let runs=0;
  const recognize=async()=>{runs++;return {segments:[{words:[{word:'hello',start:0,end:.5}]}]};};
  const read=()=>cachedSpeech(file,dir,undefined,recognize);
  await writeFile(file,'audio A');assert.deepEqual(await read(),await read());assert.equal(runs,1);
  const cache=join(dir,'speech-cache');
  await writeFile(join(cache,(await readdir(cache))[0]),'bad json');
  await read();assert.equal(runs,2);
  await writeFile(file,'audio B');await read();assert.equal(runs,3);
});

test('one-click draft preserves captions and original files, previews through a proxy and restores settings',async t=>{
  const {request,dir,file,finished}=await fixture(t);
  const p=await request('projects',{name:'Test'}),path='projects/'+p.id,bytes=await readFile(file);
  const uploaded=await request(path+'/assets?role=video&name=test.mp4',bytes);
  const captions=newCaptions();
  captions.enabled=true;captions.cues=[{start:0,end:.3,text:'Um'},{start:.4,end:1.5,text:'Custom words'}];
  await request(path,{captionTrack:captions,settings:{...p.settings,quality:'final'}},'PATCH');
  const draft=await request(path+'/rapid',{id:starters[0].id});
  assert.equal(draft.jobs[0].plan.width,540);assert.equal(draft.settings.quality,'final');
  assert.equal(draft.settings.sections[0].kind,'filler');
  assert.deepEqual(draft.captionTrack.cues,captions.cues);
  const id=uploaded.assets[0].id,url=path+'/assets/'+id;
  const proxy=join(dir,p.id,'proxies',id+'.mp4');
  assert.equal((await probe(proxy)).width,960);
  assert.deepEqual(await request(url+'?preview'),await readFile(proxy));
  assert.deepEqual(await request(url),bytes);
  await finished(path);
  const restored=await request(path+'/rapid',{op:'undo'});
  assert.equal(restored.settings.sections,null);assert.equal(restored.jobs.length,1);
});

test('brand inbox waits for stable video, ignores symlinks, applies session and deduplicates after restart', {timeout:90000},async t=>{
  const {request,inbox,file,finished,scan,restart}=await fixture(t);
  const series=(await request('rapid')).series[0];
  const template={...starters[0],name:'Brand',campaignId:series.id,folder:'OAW/Updates',auto:true,captions:false,pauses:false};
  await assert.rejects(request('rapid',{op:'save',template:{...template,folder:'../escape'}}),/Brand/);
  const saved=await request('rapid',{op:'save',template});
  const id=saved.templates.at(-1).id,folder=join(inbox,template.folder);
  await symlink(file,join(folder,'link.mp4'));
  await writeFile(join(folder,'bad.mp4'),'unfinished');
  await copyFile(file,join(folder,'episode.mov'));
  await scan();await scan();
  assert.equal((await request('projects')).projects.length,0);
  await scan();
  const status=await request('rapid');assert.match(status.errors[0],/bad.mp4/);
  assert.equal(status.events[0]?.status,'Draft submitted',JSON.stringify(status.events));
  const projects=(await request('projects')).projects;
  assert.equal(projects.length,1);
  const p=await finished('projects/'+projects[0].id);
  assert.equal(p.rapidTemplate,id);assert.equal(p.episode.campaignId,series.id);
  await restart();await copyFile(file,join(folder,'again.mp4'));
  await scan();await scan();await scan();
  assert.equal((await request('projects')).projects.length,1);
  await request('rapid',{op:'delete',id});
  assert.deepEqual(await readFile(join(folder,'episode.mov')),await readFile(file));
  await mkdir(join(inbox,'other'));await symlink(join(inbox,'other'),join(inbox,'alias'));
  await assert.rejects(request('rapid',{op:'save',template:{...template,folder:'alias/test'}}),/symbolic links/);
});

test('DNY session applies the production layout, transcribes once, and reuses timestamps for section scans',async t=>{
  const {request,dir,file,finished}=await fixture(t);
  await run('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=blue:s=320x180:r=30:d=2','-f','lavfi','-i','sine=frequency=420:sample_rate=44100:duration=2','-c:v','libx264','-threads','1','-c:a','aac',file]);
  const {kits}=await request('series');
  const campaign=await request('series/campaigns',{name:'Daily',kitId:kits.find(k=>k.name==='DNY Enterprises').id,credit:'DNY',presetId:'cto'});
  const template={...starters[1],campaignId:campaign.id,pauses:false};
  const id=(await request('rapid',{op:'save',template})).templates.at(-1).id;
  const path='projects/'+(await request('projects',{name:'Daily recap'})).id;
  const upload=await request(path+'/assets?role=video&name=daily.mp4',await readFile(file));
  // Local stand-in for the optional CLI. No model download in CI.
  const old=process.env.PATH;
  t.after(()=>{process.env.PATH=old;});
  const words=[{word:'Good',start:.1,end:.4},{word:'news',start:.5,end:.95}];
  await writeFile(join(dir,'whisper'),'#!/bin/sh\necho called >> "'+dir+'/calls"\necho \''+JSON.stringify({segments:[{words}]})+'\' > "${1%.wav}.json"\n',{mode:0o700});
  process.env.PATH=dir+':'+old;
  const p=await request(path+'/rapid',{id});
  assert.equal(p.production.presetId,'cto');
  assert.equal(p.episode.number,1);
  assert.equal(p.captionTrack.cues[0].text,'Good news');
  const other=await request(path+'/auto-captions',{source:'camera',words:1});
  assert.equal(other.cues.length,2);
  assert.equal(await readFile(join(dir,'calls'),'utf8'),'called\n');
  const scan=await request(path+'/interview-scan',{assetId:upload.assets[0].id,transcribe:true});
  assert.equal(scan.words.length,2);
  assert.equal(await readFile(join(dir,'calls'),'utf8'),'called\n');
  await finished(path);
  await request(path,{settings:{...p.settings,originalVolume:.2}},'PATCH');
  await assert.rejects(request(path+'/rapid',{op:'undo'}),/timeline changed/);
});
