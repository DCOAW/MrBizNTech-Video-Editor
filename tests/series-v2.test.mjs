import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {defaults} from '../editor/lib/plan.mjs';
import {newEpisode,newKit} from '../editor/lib/series.mjs';
import {prepare} from '../editor/lib/series-plan.mjs';
import {createProduction,dnyKit,initialPresets,makeCard,presetsFromProject,switchFormat,variantProject,checkpoint,restoreProduction} from '../editor/lib/production.mjs';
import {openStudio} from '../editor/lib/series-store.mjs';
import {cardArt} from '../editor/lib/production-art.mjs';
import {validateCard,validCover,validateSpec} from '../editor/lib/production-validation.mjs';

function example(index=0){
  const kit=dnyKit(),preset=initialPresets[index],campaign={id:crypto.randomUUID(),kitId:kit.id,name:'DNY weekly',credit:'',defaults:{}};
  const p={settings:{...defaults},episode:{...newEpisode(campaign.id,1),title:'A founder’s decision',takeaway:'Measure impact'},assets:[{id:'clip',role:'video',duration:4,name:'SC01',storageName:'source.mp4',hasAudio:true}],clips:[{assetId:'clip',inSeconds:0,outSeconds:4}]};
  createProduction(p,campaign,kit,preset);return {p,kit,preset,campaign};
}

test('legacy studio migration is additive and repeatable; updating a kit retains previous revisions',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'herk-v1-')),atomic=(f,v)=>writeFile(f,JSON.stringify(v));
  try{
    const legacy={...newKit(),id:crypto.randomUUID()},c={name:'First',id:crypto.randomUUID(),kitId:legacy.id,credit:''};
    await atomic(join(dir,'studio.json'),{kits:[legacy],assets:[],campaigns:[c]});
    const studio=await openStudio(dir,atomic);
    assert.deepEqual(studio.data.kits[0],legacy);assert.deepEqual(studio.data.campaigns[0],c);
    const kit=studio.data.kits[1];assert.deepEqual(kit.logos,[]);
    await studio.save('kits',{...kit,name:'DNY 2'});
    await assert.rejects(studio.save('kits',{...kit,name:'Stale'}),/another window/);
    const reloaded=await openStudio(dir,atomic);
    assert.equal(reloaded.data.presets.length,3);assert.equal(reloaded.data.kits.length,2);
    assert.equal(reloaded.data.kitHistory[kit.id][0].name,'DNY Enterprises');
    assert.equal(JSON.parse(await readFile(join(dir,'studio.json'))).version,2);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('preset placements, caption bounds, paid-social CTA and outro durations differ',()=>{
  const [cto,founder,ad]=[0,1,2].map(i=>example(i).p);
  const y=(p,kind)=>p.settings.branded.layers.find(l=>l.kind===kind).box.y;
  assert.ok(y(cto,'headline')<y(cto,'captions'));assert.ok(y(founder,'headline')>y(founder,'captions'));
  assert.equal(founder.settings.branded.layers.find(l=>l.kind==='headline').text,'Measure impact');
  assert.ok(y(ad,'cta')<y(cto,'cta'));assert.equal(cto.settings.endCard.seconds,3);assert.equal(ad.settings.endCard.seconds,5);
  assert.equal(cto.captionTrack.style.keyword,'#FAAF3C');
});
test('format-specific placement and cover positions survive switches and JSON reload; changing the kit does not change saved episodes',()=>{
  const {p,kit,campaign}=example();p.settings.layout.layers[3].x=.12;p.production.cover.x=.1;
  const other=variantProject(p,'landscape');assert.notEqual(other.settings.layout.layers[3].x,.12);
  switchFormat(p,'landscape');p.settings.layout.layers[3].x=.25;p.production.cover.x=.5;
  const saved=JSON.parse(JSON.stringify(p));switchFormat(saved,'vertical');
  assert.equal(saved.settings.layout.layers[3].x,.12);assert.equal(saved.production.cover.x,.1);
  assert.equal(variantProject(saved,'landscape').settings.layout.layers[3].x,.25);
  kit.gold='#000000';campaign.defaults.cta='Updated';
  const {plan}=prepare(saved,{kits:[kit],campaigns:[campaign],assets:[]});assert.equal(plan.studio.brand.gold,'#FAAF3C');
  assert.equal(plan.settings.endCard.seconds,3);assert.ok(plan.settings.branded.layers.some(l=>l.text==='COMMENT DNY'));
});
test('duplicated layout preset binds fresh episode titles without losing custom typography',()=>{
  const {p,kit,campaign}=example();p.captionTrack.style.size=65;
  const preset=presetsFromProject(p,'Weekly clone');validateSpec(preset);
  p.episode.title='A new episode';createProduction(p,campaign,kit,preset);
  assert.equal(p.settings.branded.layers.find(l=>l.kind==='headline').text,'A new episode');
  assert.equal(p.captionTrack.style.size,65);
});
test('production undo and redo preserve separately edited transcript and captions',()=>{
  const {p}=example();checkpoint(p);p.settings.endCard.headline='Revised';p.captionTrack.cues=[{text:'Hello',start:0,end:1}];
  restoreProduction(p,false);assert.notEqual(p.settings.endCard.headline,'Revised');assert.equal(p.captionTrack.cues[0].text,'Hello');
  restoreProduction(p,true);assert.equal(p.settings.endCard.headline,'Revised');
});
test('image and QR card generator honors colors and rejects invalid asset paths and URLs',async()=>{
  const {kit,p}=example();const card={...makeCard(kit),gradient:true,qr:'https://dnyenterprises.com/consult'};
  validateCard(card);const img=await loadImage(await cardArt(card,360,640));
  const c=createCanvas(360,640),ctx=c.getContext('2d');ctx.drawImage(img,0,0);
  const rgb=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
  assert.notDeepEqual(rgb(1,1),rgb(358,638));
  const qr=ctx.getImageData(110,505,140,80).data;assert.ok(qr.some((v,i)=>i%4===0&&v===255));assert.ok(qr.some((v,i)=>i%4===0&&v===0));
  assert.throws(()=>validateCard({...card,qr:'file:///tmp/image'}),/HTTP/);assert.throws(()=>validateCard({...card,backgroundId:'../../image'}),/asset/);
  assert.throws(()=>validCover({...p.production.cover,x:-1}),/coordinates/);
});

test('cover export reads the chosen source frame, preserves footage and omits preview guides',async()=>{
  const {coverArt}=await import('../editor/lib/production-art.mjs');
  const {run}=await import('../editor/lib/media.mjs');
  const {p}=example(),dir=await mkdtemp(join(tmpdir(),'herk-cover-test-'));
  try{
    const file=join(dir,'source.mp4');
    await run('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:size=320x180:duration=1','-threads','1',file]);
    const original=await readFile(file);
    p.production.cover.frame=.5;
    const art=async(guides)=>coverArt(p,'landscape','png',guides,dir,dir,[]);
    const png=await art(false),guides=await art(true);
    const decoded=await loadImage(png);
    assert.deepEqual([decoded.width,decoded.height],[1280,720]);
    assert.notDeepEqual(png,guides);assert.deepEqual(await art(false),png);
    assert.deepEqual(await readFile(file),original);
    p.production.cover.frame=5;await assert.rejects(art(false),/within its duration/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
