import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {emptyStudio,newLayer,groupPreset,insertPreset,worldBox,setArrangement,brandExample,validateBrand,brandTicks,activeAt,ctaStyles} from '../editor/lib/brand-layers.mjs';
import {drawBrand,ownsCaptions} from '../editor/lib/brand-draw.mjs';
import {canvasEngine} from '../editor/lib/series-render.mjs';
import {newLayout,sizes} from '../editor/lib/canvas-layout.mjs';
import {defaults,validateSettings} from '../editor/lib/plan.mjs';
import {newCaptions} from '../editor/lib/captions.mjs';
import {prepare} from '../editor/lib/series-plan.mjs';
import {renderProject,run} from '../editor/lib/media.mjs';
import {createEditorApp} from '../editor/server.mjs';

test('group geometry, independent copy, arrangement swaps, and episode clocks',()=>{
  const s=validateBrand(brandExample()),logo=s.layers[0],heading=s.layers[2],caption=s.layers[4];
  const old=structuredClone(caption),id=heading.id,g=s.groups[0],b=worldBox(s,heading);
  g.box.x+=.1;g.box.w*=.5;const shifted=worldBox(s,heading);
  assert.ok(shifted.x>b.x);assert.equal(shifted.w,b.w/2);assert.deepEqual(caption,old);
  const copy=insertPreset(s,groupPreset(s,g.id));assert.notEqual(copy.group,g.id);assert.notEqual(copy.id,logo.id);
  setArrangement(s,'bottom');assert.equal(heading.id,id);assert.equal(heading.section,'lower');assert.equal(caption.section,'upper');
  setArrangement(s,'promo');assert.equal(s.layers.filter(l=>l.kind==='cta').length,1);
  Object.assign(logo,{episodes:[2],start:.2,end:.7,enter:'fade',exit:'rise'});
  assert.ok(activeAt(logo,.2,2));assert.ok(!activeAt(logo,.7,2));assert.ok(!activeAt(logo,.4,3));
  assert.ok(brandTicks(s,1,2).has(6));assert.ok(brandTicks(s,1,2).has(21));
  assert.equal(validateSettings({}).branded,null);assert.throws(()=>validateBrand({...s,version:2}));
  assert.throws(()=>validateBrand({...s,layers:[{...logo,end:.1}]}));assert.ok(ownsCaptions(s,2));
});

test('rich copy fits every output aspect and warns about unsafe positions and collisions',async()=>{
  const {createCanvas}=await canvasEngine();
  const s=emptyStudio(),l=newLayer('headline');s.layers.push(l);
  Object.assign(l,{box:{x:.09,y:.22,w:.7,h:.24},text:'AI IS A TOOL.\nSTRATEGY IS THE ADVANTAGE. AReallyLongUnbrokenWord',overrides:[{line:2,phrase:'STRATEGY',color:'#ff8614',weight:800}]});
  const layout=newLayout('dny'),args={layout,images:new Map(),time:1,duration:10};
  for(const dims of Object.values(sizes)){
    const [w,h]=dims.map(n=>Math.round(n/3)),c=createCanvas(w,h),ctx=c.getContext('2d');
    assert.deepEqual(drawBrand(ctx,s,args),[]);
    const rgba=ctx.getImageData(0,0,w,h).data;let orange=0,white=0;
    for(let i=0;i<rgba.length;i+=4)if(rgba[i+3]>120){if(rgba[i]>190&&rgba[i+1]<190&&rgba[i+2]<100)orange++;if(rgba[i+2]>200)white++;}
    assert.ok(orange>2&&white>15);
  }
  const c=createCanvas(270,480),ctx=c.getContext('2d');l.style.lines=1;l.style.autoFit=false;
  s.layers.push({...structuredClone(l),id:crypto.randomUUID(),name:'Second title'});s.layers[1].box.x=0;
  const warn=drawBrand(ctx,s,args).join(' ');assert.match(warn,/exceeds/);assert.match(warn,/overlaps/);assert.match(warn,/reels/);assert.throws(()=>drawBrand(ctx,s,{...args,exporting:true}),/line limit/);
  const cta=newLayer('cta','cta');cta.subtitle='Book a call';cta.url='DNYEnterprises.com';
  for(const style of Object.keys(ctaStyles)){cta.ctaStyle=style;assert.doesNotThrow(()=>drawBrand(ctx,{...s,layers:[cta]},args));}
});

test('saved reusable groups survive server restart and validate logo references',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'brand-api-'));let app,base,token;
  async function boot(){app=await createEditorApp({dataDir:dir});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port+'/api/';token=(await fetch(base+'status').then(r=>r.json())).token;}
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  await boot();const post=(path,body)=>fetch(base+path,{method:'POST',headers:{'x-editor-token':token},body:JSON.stringify(body)});
  const s=brandExample(),preset=groupPreset(s,s.groups[0].id);
  const row=await post('series/brand-groups',{preset});assert.equal(row.status,200);
  const broken=structuredClone(preset);broken.layers[0].assetId=crypto.randomUUID();
  assert.ok(!(await post('series/brand-groups',{preset:broken})).ok);
  await app.close();await boot();const data=await fetch(base+'series').then(r=>r.json());assert.deepEqual(data.brandGroups[0].preset,preset);
});

test('encoded layer timing, two undistorted logos, caption relocation and legacy watermark match preview',async t=>{
  const root=await mkdtemp(join(tmpdir(),'branded-video-')),dir=join(root,'project'),shared=join(root,'brand-assets');
  await mkdir(join(dir,'media'),{recursive:true});await mkdir(shared);
  t.after(()=>rm(root,{recursive:true,force:true}));
  const {createCanvas}=await canvasEngine(),assets=[],images=new Map();
  for(const color of ['#ff1010','#00ff10','#1449ef']){
    const id=crypto.randomUUID(),c=createCanvas(80,40),ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,80,40);await writeFile(join(shared,id),await c.encode('png'));images.set(id,c);assets.push({id,name:id,type:'logos'});
  }
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=black:s=160x90:r=30','-t','1.2','-threads','1',join(dir,'media','clip.mp4')]);
  const s=emptyStudio(),add=(kind,box)=>{const l=newLayer(kind);l.box=box;s.layers.push(l);return l;};
  const first=add('logo',{x:.1,y:.18,w:.2,h:.3});first.assetId=assets[0].id;
  const second=add('logo',{x:.6,y:.18,w:.25,h:.3});Object.assign(second,{assetId:assets[1].id,start:.3,end:.8,enter:'fade',motionSeconds:.1});
  add('captions',{x:.1,y:.6,w:.8,h:.25});
  const layout=newLayout();layout.custom=[240,320];const track=newCaptions();
  Object.assign(track,{enabled:true,cues:[{start:.1,end:1.1,text:'Build a system'}]});track.logo.id=assets[2].id;
  const id=crypto.randomUUID(),p={assets:[{id,role:'video',storageName:'clip.mp4',name:'clip',duration:1.2,hasAudio:false}],clips:[{assetId:id,inSeconds:0,outSeconds:1.2}],
    settings:{...defaults,layout,quality:'final',branded:s},captionTrack:track};
  const {snapshot,plan}=prepare(p,{assets});assert.equal(snapshot.assets.filter(a=>a.shared).length,3);
  const jobId='brand-render';await renderProject({project:snapshot,plan,projectDir:dir,jobId,onUpdate(){}});
  const movie=join(dir,'jobs',jobId,'draft.mp4'),w=240,h=320;
  const data=spawnSync('ffmpeg',['-v','error','-i',movie,'-an','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{maxBuffer:16e6});
  assert.equal(data.status,0,data.stderr.toString());
  for(const n of [3,8,9,12,19,23,24,29]){
    const c=createCanvas(w,h),ctx=c.getContext('2d');drawBrand(ctx,s,{layout,images,track,time:n/30,duration:1.2,aspect:'vertical'});
    const ref=ctx.getImageData(0,0,w,h).data,offset=n*w*h*3;
    for(const [x,y] of [[45,100],[46,72],[170,106],[170,78],[6,180]]){
      for(let k=0;k<3;k++){const expected=ref[(y*w+x)*4+k]*ref[(y*w+x)*4+3]/255;assert.ok(Math.abs(data.stdout[offset+(y*w+x)*3+k]-expected)<18,'frame '+n+' at '+[x,y,k,expected,data.stdout[offset+(y*w+x)*3+k]]);}
    }
    const blue=[...Array(85).keys()].some(y=>data.stdout[offset+(y*w+196)*3+2]>160);assert.ok(blue,'legacy watermark');
    let white=0;for(let y=192;y<272;y++)for(let x=25;x<216;x++){const k=offset+(y*w+x)*3;if(data.stdout[k]>160&&data.stdout[k+2]>160)white++;}
    assert.ok(white>5,'captions in moved region');
  }
});

test('independent delayed wipes and reveals share their export ticks, and topic links follow edits',async()=>{
  const {emptyStudio,newLayer,brandTicks,resolveTopics,validateBrand}=await import('../editor/lib/brand-layers.mjs');
  const {drawContent}=await import('../editor/lib/brand-draw.mjs');
  const {createCanvas}=await import('@napi-rs/canvas');
  const s=emptyStudio(),l=newLayer('panel');Object.assign(l,{start:0,end:3,box:{x:.1,y:.1,w:.8,h:.8},enter:'gradient wipe',enterDelay:.2,enterDuration:.4,exit:'text reveal',exitDuration:.6,exitDelay:.1});
  l.style.background='#ffffff';s.layers=[l];validateBrand(s);
  const c=createCanvas(100,100),ctx=c.getContext('2d'),pixel=(x,y)=>ctx.getImageData(x,y,1,1).data[3];
  function paint(time){ctx.clearRect(0,0,100,100);drawContent(ctx,{branded:s},{time,duration:3,images:new Map(),aspect:'square'},null);}
  paint(.05);assert.ok(pixel(50,50)<3);paint(.4);assert.ok(pixel(20,50)>240&&pixel(85,50)<10);paint(1.4);assert.equal(pixel(85,50),255);paint(2.95);assert.equal(pixel(50,50),0);
  const ticks=brandTicks(s,3);assert.ok(ticks.has(10)&&ticks.has(79)&&!ticks.has(42));
  const topic=newLayer('topic');topic.transcriptLink={first:'a',last:'b'};s.layers.push(topic);
  const linked=resolveTopics(s,[{id:'a',start:1,end:2},{id:'b',start:2,end:4}]);
  assert.equal(linked.layers[1].start,1);assert.equal(linked.layers[1].end,4);assert.equal(topic.start,0);
});
