// Exercise the real HTTP editor and renderer against a disposable local library.
import {createEditorApp} from '../editor/server.mjs';
import {newEpisode,parseCaptions} from '../editor/lib/series.mjs';
import {dnyId} from '../editor/lib/production.mjs';
import {createCanvas} from '@napi-rs/canvas';
import {mkdtemp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'herk-production-')),out=resolve(process.argv[2]||'docs/images/series-v2');
const ff=args=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args]);
await mkdir(out,{recursive:true});
const app=await createEditorApp({dataDir:dir});
try{
  await new Promise(ok=>app.server.listen(0,'127.0.0.1',ok));
  const base='http://127.0.0.1:'+app.server.address().port+'/api/';
  const {token}=await (await fetch(base+'status')).json();
  async function api(path,body,method=body===undefined?'GET':'POST'){
    const response=await fetch(base+path,{method,headers:{'x-editor-token':token},body:body===undefined?undefined:Buffer.isBuffer(body)?body:JSON.stringify(body)});
    if(!response.ok)throw Error(path+' '+await response.text());
    return response.headers.get('content-type').includes('json')?response.json():Buffer.from(await response.arrayBuffer());
  }
  // Original, unbranded systems diagram as stand-in footage.
  const c=createCanvas(768,432),g=c.getContext('2d'),bg=g.createLinearGradient(0,0,768,432);
  bg.addColorStop(0,'#10282c');bg.addColorStop(1,'#316968');g.fillStyle=bg;g.fillRect(0,0,768,432);
  for(let x=0;x<768;x+=24)for(let y=0;y<432;y+=24){g.fillStyle='#47706c';g.fillRect(x,y,2,2);}
  g.fillStyle='#d0e7db';g.font='20px sans-serif';g.fillText('OPERATIONS   /   FIELD NOTES',42,53);
  g.strokeStyle='#c3d59c';g.lineWidth=3;g.beginPath();g.moveTo(112,225);g.lineTo(656,225);g.stroke();
  for(const [i,label] of ['Observe','Measure','Improve'].entries()){
    const x=58+230*i;g.fillStyle=i===1?'#d7eabc':'#233f41';g.fillRect(x,165,188,118);
    g.fillStyle=i===1?'#172d30':'#edf8e9';g.font='bold 26px sans-serif';g.fillText(label,x+19,235);
  }
  await writeFile(join(dir,'source.png'),await c.encode('png'));
  ff(['-loop','1','-i',join(dir,'source.png'),'-f','lavfi','-i','sine=frequency=240:sample_rate=48000','-t','1.8','-threads','2','-pix_fmt','yuv420p',join(dir,'source.mp4')]);
  const source=await readFile(join(dir,'source.mp4')),studio=await api('series');
  for(const [i,spec] of studio.presets.entries()){
    const series=await api('series/campaigns',{name:spec.name,kitId:dnyId,credit:'Production demo',presetId:spec.id});
    let p=await api('projects',{name:spec.seriesLabel}),path='projects/'+p.id;
    const e=Object.assign(newEpisode(series.id,i+1),{title:['Measure the bottleneck','What founders miss','From pilot to rollout'][i],speaker:'Dennis Campbell',cues:parseCaptions('1\n00:00:00,100 --> 00:00:01,700\nMeasure the bottleneck first.')});
    p=await api(path,{episode:e,applySeriesDefaults:true,importEpisodeCues:true},'PATCH');
    p=await api(path+'/assets?role=video&name=SC01-workflow.mp4',source);
    const cue=p.captionTrack.cues[0];cue.marks=[{from:2,to:3,color:'#FAAF3C',bold:true,italic:false,animate:false}];
    p.settings.sections=[{a:50,b:53,kind:'manual'}];
    await api(path,{captionTrack:p.captionTrack,settings:p.settings},'PATCH');
    await api(path+'/production',{op:'motion'});
    if(i===2){
      const v=p.production;
      await api(path+'/production',{op:'save',revision:v.revision,cover:v.cover,formats:v.exports,intro:p.settings.introCard,
        outro:{...p.settings.endCard,qr:'https://dnyenterprises.com',gradient:true}});
    }
    for(const aspect of (i===0?['vertical','landscape','portrait','square']:['vertical'])){
      const cover=await api(path+'/cover?aspect='+aspect+'&kind=jpeg&download');
      const name=join(out,spec.id+'-'+aspect+'.jpg');await writeFile(name,cover);
      const {width,height}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',name])).streams[0];
      assert.deepEqual([width,height],{vertical:[1080,1920],landscape:[1280,720],square:[1080,1080],portrait:[1080,1350]}[aspect]);
    }
    const formats=i===0?['vertical','landscape','portrait','square']:['vertical'];
    await api(path+'/production',{op:'batch',formats,filename:spec.id});
    do{await new Promise(ok=>setTimeout(ok,400));p=await api(path);}while(p.jobs.some(j=>['queued','running'].includes(j.status)));
    for(const j of p.jobs){
      assert.equal(j.status,'completed',j.error);
      const file=join(dir,j.id+'.mp4');await writeFile(file,await api(path+'/jobs/'+j.id+'/video?download'));
      const {width,height}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams[0];
      assert.deepEqual([width,height],{vertical:[1080,1920],landscape:[1920,1080],square:[1080,1080],portrait:[1080,1350]}[j.format]);
      console.log(spec.id,j.format,width,height);
      if(j.format==='vertical'){
        ff(['-ss','0.8','-i',file,'-frames:v','1','-vf','scale=432:768','-threads','1',join(out,spec.id+'-frame.jpg')]);
        ff(['-i',file,'-vf','scale=360:640','-c:v','libx264','-threads','2','-crf','25','-c:a','aac','-b:a','48k','-movflags','+faststart',join(out,spec.id+'-sample.mp4')]);
      }
    }
  }
}finally{await app.close();await rm(dir,{recursive:true,force:true});}
