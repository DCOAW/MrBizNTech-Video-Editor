import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {canvasEngine} from '../editor/lib/series-render.mjs';
import {newLayout,checkLayout,paintLayout,paintLayer,alignLayoutText,dimensions,guideRects,rect} from '../editor/lib/canvas-layout.mjs';
import {prepare} from '../editor/lib/series-plan.mjs';
import {defaults,outputDimensions,validateSettings} from '../editor/lib/plan.mjs';
import {renderProject,run,probe} from '../editor/lib/media.mjs';
import {newCaptions,drawCaptions} from '../editor/lib/captions.mjs';
import {newLayer,emptyStudio,validateBrand} from '../editor/lib/brand-layers.mjs';
import {drawBrand} from '../editor/lib/brand-draw.mjs';
import {createEditorApp} from '../editor/server.mjs';

test('preset geometry, normalized coordinates, margins, independent layers and legacy dimensions',()=>{
  const l=newLayout('dny'), [w,h]=dimensions(l,'vertical');
  const original=structuredClone(l.layers);
  assert.deepEqual(l.layers.map(p=>{const r=rect(p,w,h);return [r.y,r.y+r.h];}),[[0,270],[280,370],[380,510],[540,1148],[1165,1285],[1315,1405],[1440,1920]]);
  const head=rect(l.layers[2],w,h);assert.deepEqual([head.x,head.x+head.w],[80,900]);
  assert.ok(rect(newLayout('compact').layers[5],w,h).y+rect(newLayout('compact').layers[5],w,h).h<1240);
  l.layers[3].x=.3;assert.deepEqual(l.layers.filter(p=>p.id!=='video'),original.filter(p=>p.id!=='video'));
  l.guides.reels.left=.155;l.guides.reels.crop=true;
  assert.equal(guideRects(l,1000,1000)[0].x,155);assert.equal(guideRects(l,1000,1000)[1].type,'crop');
  for(const [aspect,wh] of Object.entries({vertical:[1080,1920],landscape:[1920,1080],square:[1080,1080],portrait:[1080,1350]}))assert.deepEqual(dimensions(l,aspect),wh);
  assert.deepEqual(outputDimensions({aspect:'portrait',quality:'draft'}),[544,680]);
  assert.equal(validateSettings({}).layout,null);
  assert.throws(()=>checkLayout({...l,version:8}),/version/);
  assert.throws(()=>checkLayout({...l,custom:[403,400]}),/even/);
});

// Measure visible light glyphs rather than relying on mocked Canvas calls.
function ink(data,width,bounds){
  let min=Infinity,max=-Infinity;
  for(let y=bounds.y;y<bounds.y+bounds.h;y++)for(let x=bounds.x;x<bounds.x+bounds.w;x++){
    const i=(y*width+x)*4;
    if(data[i]>195&&data[i+1]>195&&data[i+2]>195&&data[i+3]>120){min=Math.min(x,min);max=Math.max(x,max);}
  }
  assert.ok(Number.isFinite(min),'Expected visible text');return {min,max,center:(min+max)/2};
}
function assertAligned(rows,x,w,tolerance=7){
  assert.ok(Math.abs(rows[0].min-x)<tolerance,JSON.stringify(rows));
  assert.ok(Math.abs(rows[1].center-(x+w/2))<tolerance,JSON.stringify(rows));
  assert.ok(Math.abs(rows[2].max-(x+w))<tolerance,JSON.stringify(rows));
  assert.ok(rows[0].center<rows[1].center&&rows[1].center<rows[2].center);
}
test('all static layout text aligns within its own bounds, preserving geometry and old left default',async()=>{
  const {createCanvas}=await canvasEngine(),canvas=createCanvas(540,960),ctx=canvas.getContext('2d');
  const l=newLayout('dny'),locked=l.layers.find(v=>v.id==='cta');locked.locked=true;
  alignLayoutText(l,'center');assert.equal(locked.textAlign,'left');assert.equal(l.layers.find(v=>v.id==='headline').textAlign,'center');assert.equal(l.layers.find(v=>v.id==='video').textAlign,undefined);
  assert.throws(()=>alignLayoutText(l,'middle'),/alignment/);
  for(const id of ['logo','headline','lower','cta']){
    const layer=l.layers.find(v=>v.id===id),box=rect(layer,540,960);
    layer.text='HELLO\nHI';const original={...layer};
    const draw=align=>{
      ctx.clearRect(0,0,540,960);if(align)layer.textAlign=align;else delete layer.textAlign;
      paintLayer(ctx,layer,new Map());
      const data=ctx.getImageData(0,0,540,960).data,half=Math.floor(box.h/2);
      return [ink(data,540,{...box,h:half}),ink(data,540,{...box,y:box.y+half,h:box.h-half})];
    };
    const rows=['left','center','right'].map(draw);assertAligned(rows.map(r=>r[0]),box.x,box.w);assertAligned(rows.map(r=>r[1]),box.x,box.w);
    assert.deepEqual(draw(undefined),rows[0]);
    assert.deepEqual([layer.x,layer.y,layer.w,layer.h],[original.x,original.y,original.w,original.h]);
    layer.text='LONG HEADLINE '.repeat(9);layer.textAlign='center';ctx.clearRect(0,0,540,960);
    paintLayer(ctx,layer,new Map());const long=ink(ctx.getImageData(0,0,540,960).data,540,box);
    assert.ok(long.min>=box.x&&long.max<box.x+box.w&&Math.abs(long.center-(box.x+box.w/2))<7);
  }
});
test('logo label aligns in remaining space and caption alignment stays within region',async()=>{
  const {createCanvas}=await canvasEngine(),canvas=createCanvas(540,960),ctx=canvas.getContext('2d');
  const l=newLayout('dny'),layer=l.layers.find(v=>v.id==='logo'),box=rect(layer,540,960);
  const logo=createCanvas(100,100),g=logo.getContext('2d');g.fillStyle='#ff0000';g.fillRect(0,0,100,100);
  layer.assetId='12345678-1234-4234-8321-123456789abc';layer.text='SERIES';const ownX=box.x+Math.min(box.w*.35,box.h)+box.h*.15;
  const rows=['left','center','right'].map(textAlign=>{
    layer.textAlign=textAlign;ctx.clearRect(0,0,540,960);paintLayer(ctx,layer,new Map([[layer.assetId,logo]]));
    const data=ctx.getImageData(0,0,540,960).data;assert.equal(data[((box.y+Math.floor(box.h/2))*540+box.x+5)*4],255);
    return ink(data,540,box);
  });
  assertAligned(rows,ownX,box.x+box.w-ownX);
  const lower=l.layers.find(v=>v.id==='lower'),b=rect(lower,540,960),track=newCaptions();track.enabled=true;track.cues=[{start:0,end:2,text:'Hello'}];Object.assign(track.style,{opacity:0,padding:0,size:52});
  const captions=align=>{lower.captionAlign=align;ctx.clearRect(0,0,540,960);drawCaptions(ctx,track,'vertical',1,null,l);return ink(ctx.getImageData(0,0,540,960).data,540,b);};
  assertAligned(['left','center','right'].map(captions),b.x,b.w);
  track.cues[0].style={align:'right'};assert.deepEqual(captions('left'),captions('right'),'per-cue override wins');
  const branded=emptyStudio(),cap=newLayer('captions','lower');branded.layers.push(cap);delete track.cues[0].style;
  const brandInk=align=>{cap.captionAlign=align;ctx.clearRect(0,0,540,960);drawBrand(ctx,branded,{layout:l,time:1,duration:2,images:new Map(),track,exporting:true});return ink(ctx.getImageData(0,0,540,960).data,540,b);};
  assertAligned(['left','center','right'].map(brandInk),b.x,b.w);
  cap.captionAlign='middle';assert.throws(()=>validateBrand(branded),/caption alignment/);
  delete cap.captionAlign;assert.equal(validateBrand(branded),branded);
  lower.captionAlign='invalid';assert.throws(()=>checkLayout(l),/caption region alignment/);
  delete lower.captionAlign;layer.assetId='';layer.textAlign='middle';assert.throws(()=>checkLayout(l),/text alignment/);
  delete layer.textAlign;assert.equal(checkLayout(l),l);
});
test('branded text alignment uses the layer bounds for headlines and CTA supporting text',async()=>{
  const {createCanvas}=await canvasEngine(),ctx=createCanvas(540,960).getContext('2d');
  const studio=emptyStudio(),layer=newLayer('cta');studio.layers.push(layer);
  Object.assign(layer,{text:'HELLO',subtitle:'HI',url:'',ctaStyle:'plain',box:{x:.2,y:.2,w:.6,h:.15}});Object.assign(layer.style,{padding:0,size:64,color:'#ffffff',shadow:0,stroke:0});
  const bounds=rect(layer.box,540,960),rows=['left','center','right'].map(align=>{
    layer.style.align=align;ctx.clearRect(0,0,540,960);drawBrand(ctx,studio,{time:1,duration:2,images:new Map(),exporting:true});
    return ink(ctx.getImageData(0,0,540,960).data,540,bounds);
  });
  assertAligned(rows,bounds.x,bounds.w);
});
test('workspace persists the project layout and reusable presets across server restarts',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'layout-api-'));let app,base,token;
  async function boot(){app=await createEditorApp({dataDir:dir});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port+'/api/';token=(await fetch(base+'status').then(r=>r.json())).token;}
  async function call(path,body,method='POST'){
    const res=await fetch(base+path,{method:body?method:'GET',headers:{'x-editor-token':token},body:body&&JSON.stringify(body)});
    const data=await res.json();assert.ok(res.ok,data.error);return data;
  }
  await boot();t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  const {id}=await call('projects',{name:'Layout test'}),layout=newLayout('compact');layout.guides.linkedin.crop=true;layout.layers.find(p=>p.id==='headline').textAlign='center';layout.layers.find(p=>p.id==='lower').captionAlign='right';
  await call('projects/'+id,{settings:{...defaults,layout}},'PATCH');
  await call('series/layouts',{name:'Compact campaign',layout,aspect:'vertical'});
  await app.close();await boot();
  assert.deepEqual((await call('projects/'+id)).settings.layout,layout);
  assert.deepEqual((await call('series')).layouts[0].layout,layout);
});

test('FFmpeg agrees with preview geometry, guide exclusion, stacking, blur, B-roll and MOV alpha',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'canvas-export-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'media'));const {createCanvas}=await canvasEngine();
  const source=createCanvas(160,90),s=source.getContext('2d');
  s.fillStyle='#ef2020';s.fillRect(0,0,80,90);s.fillStyle='#234fea';s.fillRect(80,0,80,90);
  await writeFile(join(dir,'source.png'),await source.encode('png'));
  await run('ffmpeg',['-v','error','-loop','1','-framerate','30','-i',join(dir,'source.png'),'-t','1','-pix_fmt','yuv420p','-threads','1',join(dir,'media','clip.mp4')]);
  const layout=newLayout('dny');layout.custom=[240,320];layout.bg.color='#004422';
  const asset={id:'clip',role:'video',name:'test clip',storageName:'clip.mp4',width:160,height:90,duration:1,hasAudio:false};
  const p={assets:[asset],clips:[{assetId:'clip',inSeconds:0,outSeconds:1}],settings:{...defaults,layout,quality:'final'}},store={assets:[]};
  const v=layout.layers.find(p=>p.id==='video');Object.assign(v,{x:.1,y:.25,w:.8,h:.5});
  const title=layout.layers.find(p=>p.id==='headline');Object.assign(title,{text:'CANVAS',x:.12,y:.06,w:.7,h:.12});
  async function render(jobId){
    const {plan,snapshot}=prepare(p,store);const out=await renderProject({project:snapshot,plan,projectDir:dir,jobId,onUpdate(){}});
    assert.deepEqual([out.width,out.height],[240,320]);
    const file=join(dir,'jobs',jobId,'draft.'+out.extension);
    const data=spawnSync('ffmpeg',['-v','error','-ss','0.25','-i',file,'-frames:v','1','-pix_fmt','rgba','-f','rawvideo','pipe:1']);
    assert.equal(data.status,0,data.stderr.toString());return data.stdout;
  }
  async function compare(id){
    const ctx=createCanvas(240,320).getContext('2d');
    paintLayout(ctx,layout,new Map(),source);
    const preview=ctx.getImageData(0,0,240,320).data,output=await render(id);
    // Include points on both sides of each video edge; sample inside flat areas.
    for(const y of [8,65,102,111,160,210,217,270])for(const x of [10,28,65,160,212,231]){
      const offset=(y*240+x)*4;
      for(let k=0;k<4;k++)assert.ok(Math.abs(preview[offset+k]-output[offset+k])<10,id+' '+[x,y,k,preview[offset+k],output[offset+k]]);
    }
    return output;
  }
  const a=await compare('contain');
  const titleBounds=rect(title,240,320);
  const aligned=[];
  for(const align of ['left','center','right']){
    title.textAlign=align;
    const preview=createCanvas(240,320).getContext('2d');paintLayout(preview,layout,new Map(),source);
    const expected=ink(preview.getImageData(0,0,240,320).data,240,titleBounds);
    const actual=ink(align==='left'?a:await render('text-'+align),240,titleBounds);
    assert.ok(Math.abs(actual.center-expected.center)<3,JSON.stringify({align,actual,expected}));aligned.push(actual);
  }
  assertAligned(aligned,titleBounds.x,titleBounds.w);
  title.textAlign='left';
  layout.guides.reels.ui=false;layout.guides.tiktok.crop=true;layout.guides.custom.ui=true;layout.guides.custom.left=.35;
  const b=await render('guides');assert.deepEqual(a,b);
  layout.codec='mov';layout.bg.type='transparent';layout.video.flip=true;v.x=.16;
  await compare('transparent');
  layout.codec='mp4';layout.bg.type='gradient';layout.bg.color='#225544';layout.bg.second='#000000';layout.bg.angle=45;layout.bg.opacity=.7;
  layout.video.fit='custom';layout.video.scale=.85;layout.video.crop.left=.1;
  await compare('gradient-and-crop');
  layout.video.crop.left=0;layout.video.scale=1;
  layout.bg.opacity=1;layout.bg.type='blur';layout.video.fit='cover';
  const blurred=await render('blur');assert.ok(blurred[(315*240+18)*4]>150);
  const cut='12345678-1234-4234-8321-123456789abc';
  p.assets.push({...asset,id:cut,role:'broll'});p.settings.broll=[{assetId:cut,start:.1,sourceStart:0,duration:.5,flipHorizontal:true}];
  const cutaway=await render('cutaway');
  assert.ok(cutaway[(160*240+75)*4]>170);
  // Set a 90-degree MP4 display matrix, as written by phone cameras.
  // This fixture also works on FFmpeg versions with different rotation CLI flags.
  const rotated=await readFile(join(dir,'media','clip.mp4'));
  const header=rotated.indexOf('tkhd')+4;assert.equal(rotated[header],0);
  for(const [i,n] of [0,-65536,0,65536,0,0,0,0,1<<30].entries())rotated.writeInt32BE(n,header+40+4*i);
  await writeFile(join(dir,'media','upright.mp4'),rotated);
  asset.storageName='upright.mp4'; p.settings.broll=[];layout.bg.type='solid';layout.bg.color='#000000';layout.video.fit='contain';layout.video.flip=false;
  const info=await probe(join(dir,'media','upright.mp4'));assert.deepEqual([info.displayWidth,info.displayHeight],[90,160]);
  const portrait=await render('upright');
  assert.ok(portrait[(160*240+55)*4]<15,'pillar outside rotated portrait');
  assert.ok(portrait[(100*240+132)*4+2]>170,'blue top of upright portrait');
});
