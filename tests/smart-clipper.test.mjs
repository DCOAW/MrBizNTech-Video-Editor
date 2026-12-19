import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defaults} from '../editor/lib/plan.mjs';
import {newCaptions} from '../editor/lib/captions.mjs';
import {analysisOptions,discover,remapCues,keptWindows,masterRecord,analyzeMaster} from '../editor/lib/smart-analysis.mjs';
import {smartState,rememberMaster,generateBatch,editVariation,prepareVariation,createClip} from '../editor/lib/smart-variations.mjs';
import {variationDefaults} from '../editor/lib/smart-options.mjs';
import {renderVariation} from '../editor/lib/smart-render.mjs';
import {run,probe} from '../editor/lib/media.mjs';
import {createEditorApp} from '../editor/server.mjs';
const studio={assets:[],kits:[],campaigns:[]},words=['Why does strategy matter?','Most people think this is impossible.','Our clients saved 30 percent.','I felt grateful for the opportunity.','Understand how the system works.','Never lose sight of the purpose.','Remember when I started?','Build a better future.'];
const cueList=words.map((text,i)=>({id:crypto.randomUUID(),start:i*6,end:i*6+5,text}));
const ref={kind:'timeline',masterId:'x'};
test('fixed 5s, adaptive natural boundaries, threshold, short hooks, valid bounds',()=>{
 const fixed=discover(ref,50,cueList,[],[],analysisOptions({mode:'fixed',target:5,max:5}));
 assert.equal(fixed.clips.length,10);assert.ok(fixed.clips.every(c=>c.duration===5));
 const adaptive=discover(ref,50,cueList,[],[],analysisOptions({target:6,max:12,hookMin:1,hookTarget:3}));
 assert.ok(adaptive.hooks.some(h=>h.start>30));assert.ok(adaptive.clips.every(c=>c.duration>=5&&c.end<=50));
 assert.equal(discover(ref,40,cueList,[],[],analysisOptions()).skipped,true);
 assert.throws(()=>analysisOptions({min:4}),/five seconds/);
 assert.ok(discover(ref,50,[],[{time:20,score:1}],[],analysisOptions({mode:'visual'})).hooks.length>0);
});
test('word timing and trim mapping preserve actual words',()=>{
 const c={id:'a',start:1,end:4,text:'one two three',starts:[1,2,3],ends:[1.5,2.5,4],timingSource:'whisper'};
 const w=keptWindows(6,[{a:60,b:90}]);
 const output=remapCues([c],w);assert.equal(output.length,2);assert.equal(output[0].text,'one');assert.equal(output[1].text,'three');assert.equal(output[1].start,2);
});
function project(duration=50){
 const id=crypto.randomUUID(),asset={id:crypto.randomUUID(),role:'video',storageName:'source.mp4',name:'SC01.mp4',duration,hasAudio:true,width:320,height:180};
 return {id,name:'Master',assets:[asset],clips:[{assetId:asset.id,inSeconds:0,outSeconds:duration}],settings:{...defaults,aspect:'landscape',quality:'draft'},captionTrack:{...newCaptions(),enabled:true,cues:cueList.filter(c=>c.end<=duration)}};
}
function seed(p){
 const m=masterRecord(p,studio),s=smartState(p);rememberMaster(s,m);
 const result=discover({kind:'timeline',masterId:m.id},p.assets[0].duration,p.captionTrack.cues,[],[],analysisOptions({force:true}));
 s.analyses.push({id:'test',masterId:m.id,results:[{...result,cues:p.captionTrack.cues}]});
 return {m,s,result};
}
test('five nonoverlapping hooks, immutable master, locks, restore and sync',()=>{
 const p=project(),original=structuredClone(p),{m,s}=seed(p),vs=generateBatch(s,m,{options:{...variationDefaults,count:5}});
 assert.equal(vs.length,6);assert.equal(new Set(vs.filter(v=>v.hook).map(v=>v.hook.id)).size,5);
 assert.deepEqual(m.project,original);
 const v=vs[0],peak=v.config.peak;
 editVariation(s,v.id,'edit',{locks:['peak'],name:'Locked intensity'});
 editVariation(s,v.id,'regenerate',{options:{peak:129,transition:'fade'}});
 assert.equal(v.config.peak,peak);assert.equal(v.config.transition,'fade');
 editVariation(s,v.id,'restore',{revision:1});assert.equal(v.name,'Variation 01');
 const p2=structuredClone(original);p2.name='New name';const m2=masterRecord(p2,studio);
 editVariation(s,v.id,'sync',{},m2);assert.equal(v.masterId,m2.id);
 const next=structuredClone(p2);next.clips[0].outSeconds=40;
 assert.throws(()=>editVariation(s,v.id,'sync',{},masterRecord(next,studio)),/timing or speech changed/);
 const plan=prepareVariation(m,vs[1],'vertical','draft').plan;assert.equal(plan.width,540);assert.equal(plan.height,960);assert.ok(plan.exportDuration>50);
});
test('real render: source camera motion, transition, subtitle mapping, mixed licensed sound and master cache', {timeout:120000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'herk-smart-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const root=join(dir,'project');await mkdir(join(root,'media'),{recursive:true});await mkdir(join(dir,'brand-assets'));
 await run('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=12','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=12','-c:v','libx264','-threads','1','-c:a','aac',join(root,'media','source.mp4')]);
 const p=project(12),sound={id:crypto.randomUUID(),type:'sounds',name:'synthetic.wav',license:'Original synthetic test tone'};
 await run('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=1','-f','wav',join(dir,'brand-assets',sound.id)]);
 const store={...studio,assets:[sound]},m=masterRecord(p,store),s=smartState(p);rememberMaster(s,m);
 const result=discover({kind:'timeline',masterId:m.id},12,p.captionTrack.cues,[],[],analysisOptions({force:true}));
 s.analyses.push({id:'test',masterId:m.id,results:[{...result,cues:p.captionTrack.cues}]});
 const h=result.hooks.find(h=>h.start>=6&&h.end<=12);assert.ok(h);
 const [v]=generateBatch(s,m,{ids:[h.id],options:{...variationDefaults,count:1,control:false,transition:'fade',soundId:sound.id,endTransition:'black',quality:'draft'}});
 const file=await readFile(join(root,'media','source.mp4')),prepared=prepareVariation(m,v,'landscape','draft');
 const o=await renderVariation({project:prepared.snapshot,plan:prepared.plan,jobId:'job',projectDir:root,signal:new AbortController().signal,onUpdate:()=>{}});
 assert.equal(o.width,960);assert.equal(o.height,540);assert.ok(Math.abs(o.duration-(12+h.duration))<.15);
 const subtitles=await readFile(join(root,'jobs/job/captions.srt'),'utf8');assert.ok(subtitles.indexOf(words[1])<subtitles.indexOf(words[0]));
 assert.deepEqual(await readFile(join(root,'media','source.mp4')),file);
 const clip=createClip(s,h.id,variationDefaults);const c=prepareVariation(m,clip,'landscape','draft');
 const clipOutput=await renderVariation({project:c.snapshot,plan:c.plan,jobId:'clip',projectDir:root,signal:new AbortController().signal,onUpdate:()=>{}});
 assert.ok(Math.abs(clipOutput.duration-h.duration)<.15);
});
test('real media analysis: silent visual source, cached fallback, API persistence and approval', {timeout:120000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'herk-smart-api-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const app=await createEditorApp({dataDir:dir});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const base='http://127.0.0.1:'+app.server.address().port,token=(await(await fetch(base+'/api/status')).json()).token;
 const request=async(path,body,method='POST')=>{const res=await fetch(base+path,{method:body===undefined?'GET':method,headers:{'x-editor-token':token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await res.json();assert.ok(res.ok,d.error);return d;};
 const p=await request('/api/projects',{name:'Silent footage'}),file=join(dir,'fixture.mp4');
 await run('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=46','-c:v','libx264','-threads','1',file]);
 const r=await fetch(base+'/api/projects/'+p.id+'/assets?role=video&name=SC01.mp4',{method:'POST',headers:{'x-editor-token':token},body:await readFile(file)});assert.ok(r.ok,await r.text());
 const path='/api/projects/'+p.id+'/smart';
 const poll=async(fn)=>{for(let i=0;i<100;i++){const d=await request(path);if(fn(d))return d;await new Promise(r=>setTimeout(r,150));}throw Error('Timed out');};
 await request(path,{op:'analyze',options:{mode:'visual',provider:'local'}});
 const analyzed=await poll(d=>d.scan?.status!=='running');assert.equal(analyzed.scan.status,'completed',analyzed.scan.error);assert.ok(analyzed.analyses[0].results[0].hooks.length);
 await request(path,{op:'generate',masterId:analyzed.analyses[0].masterId,options:{...variationDefaults,count:2,control:false,unique:false,motion:'Static camera'}});
 const d=await request(path),ids=d.variations.map(v=>v.id);assert.equal(ids.length,2);
 await request(path,{op:'approve',ids,status:'approved'});
 const saved=await request(path);assert.ok(saved.variations.every(v=>v.status==='approved'));
 assert.equal((await fetch(base+'/smart')).status,200);
 const queued=await request(path,{op:'render',ids:[ids[0]],formats:['landscape'],quality:'draft',preview:3});assert.equal(queued.errors.length,0,JSON.stringify(queued.errors));
 const result=await poll(d=>d.jobs.some(j=>['completed','failed'].includes(j.status)));assert.equal(result.jobs[0].status,'completed',result.jobs[0].error);
});

test('seamless extraction and maximum duration require explicit safe decisions',()=>{
 const p=project(),{m,s,result}=seed(p),h=result.hooks.find(h=>h.start>4&&h.boundaryConfidence>=.5);
 assert.ok(h);
 const [v]=generateBatch(s,m,{ids:[h.id],options:{...variationDefaults,count:1,control:false,repeat:'seamless',motion:'Static camera'}});
 const plan=prepareVariation(m,v,'landscape','draft').plan;
 assert.ok(Math.abs(plan.exportDuration-50)<1e-6);assert.deepEqual(plan.variation.body,[{start:0,end:h.start},{start:h.end,end:50}]);
 v.config={...v.config,repeat:'cold',maxDuration:20};
 assert.throws(()=>prepareVariation(m,v,'landscape','draft'),/trim the master/);
 v.config.trimBody=true;assert.equal(prepareVariation(m,v,'landscape','draft').plan.exportDuration,20);
});
