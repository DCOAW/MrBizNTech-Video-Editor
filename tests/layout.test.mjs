import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {canvasEngine} from '../editor/lib/series-render.mjs';
import {newLayout,checkLayout,paintLayout,dimensions,guideRects,rect} from '../editor/lib/canvas-layout.mjs';
import {prepare} from '../editor/lib/series-plan.mjs';
import {defaults,outputDimensions,validateSettings} from '../editor/lib/plan.mjs';
import {renderProject,run,probe} from '../editor/lib/media.mjs';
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

test('workspace persists the project layout and reusable presets across server restarts',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'layout-api-'));let app,base,token;
  async function boot(){app=await createEditorApp({dataDir:dir});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port+'/api/';token=(await fetch(base+'status').then(r=>r.json())).token;}
  async function call(path,body,method='POST'){
    const res=await fetch(base+path,{method:body?method:'GET',headers:{'x-editor-token':token},body:body&&JSON.stringify(body)});
    const data=await res.json();assert.ok(res.ok,data.error);return data;
  }
  await boot();t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  const {id}=await call('projects',{name:'Layout test'}),layout=newLayout('compact');layout.guides.linkedin.crop=true;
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
