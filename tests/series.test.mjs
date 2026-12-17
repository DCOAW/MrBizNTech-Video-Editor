import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { newKit, newEpisode, parseCaptions, formats } from '../editor/lib/series.mjs';
import { prepare, validateKit } from '../editor/lib/series-plan.mjs';
import { drawStudio, safeZone } from '../editor/lib/series-draw.mjs';
import { textZones } from '../editor/lib/text-layout.mjs';
import { newSeriesIntro, introFrame } from '../editor/lib/series-intro.mjs';
import { normalizeLogo } from '../editor/lib/series-render.mjs';
import { renderProject, run } from '../editor/lib/media.mjs';
import { createEditorApp } from '../editor/server.mjs';
import { defaults, outputDimensions } from '../editor/lib/plan.mjs';

function fixture() {
  const kit = { ...newKit(), id: randomUUID() };
  const campaign = { id: randomUUID(), name: kit.name, credit: 'OAW × MrBizNTech', kitId: kit.id };
  const store = { campaigns: [campaign], kits: [kit], assets: [] };
  const e = newEpisode(campaign.id, 1);
  e.title = "Founder's <story> / 90%";
  e.cues = parseCaptions('WEBVTT\n\n00:00.500 --> 00:01.500\nReal possibilities');
  const p = { episode: e, settings: { ...defaults }, assets: [{ id: 'clip', name: 'source', storageName: 'test.mp4', role: 'video', duration: 2, hasAudio: true }],
    clips: [{ assetId: 'clip', inSeconds: 0, outSeconds: 2 }] };
  return { kit, e, p, store };
}
test('episode inherits kit, matches SRT and keyword triggers and guards asset paths', async () => {
  const { kit, p, e, store } = fixture();
  const id = randomUUID();
  p.assets.push({ id, name: 'cut', role: 'broll', duration: 3 });
  p.settings.broll = [{ assetId: id, start: null, duration: 0.5 }];
  e.overrides.gold = '#112233';
  e.rules = [{ type: 'keyword', number: 1, keyword: 'REAL', offset: 0.2, index: 0, assetId: id }];
  const { plan } = prepare(p, store);
  assert.equal(plan.broll[0].start, 0.7);
  assert.equal(plan.studio.brand.gold, '#112233');
  assert.equal(kit.gold, '#F5C344');
  e.cues = parseCaptions('1\r\n00:00:00,200 --> 00:00:01,000\r\nTest');
  assert.throws(() => prepare(p, store), /No matching/);
  e.rules[0].type = 'segment';
  assert.equal(prepare(p, store).plan.broll[0].start, 0.4);
  assert.equal(p.settings.broll[0].start, null);
  assert.throws(() => validateKit({ ...kit, logos: ['../../a.png'] }, []), /reference/);
  assert.throws(() => validateKit({ ...kit, primary: '../bad.ttf' }, []), /font/);
  await assert.rejects(normalizeLogo(Buffer.from('<svg onload="bad"/>')), /PNG/);
});
test('safe zones fit every aspect and caption animation respects boundaries', () => {
  const { p, store, kit } = fixture();
  kit.templates.intro.enabled = false;
  const { plan } = prepare(p, store);
  for (const aspect of Object.keys(formats)) {
    const [w,h] = outputDimensions({ aspect });
    const zone = safeZone(w,h,aspect);
    const ctx = createCanvas(w,h).getContext('2d');
    for (const time of [0.4, 0.55, 1, 1.5]) {
      drawStudio(ctx, plan.studio, aspect, time, new Map());
      const bytes = ctx.getImageData(0,0,w,h).data;
      let alpha = 0;
      for (let i = 3; i < bytes.length; i += 4) {
        if (!bytes[i]) continue;
        const x = (i>>2)%w, y = Math.floor((i>>2)/w);
        if (time === 1) assert.ok(x >= zone.x-1 && x <= zone.x+zone.w+1 && y >= zone.y-1 && y <= zone.y+zone.h+1);
        alpha = Math.max(alpha, bytes[i]);
      }
      if (time === 0.55) assert.ok(alpha > 0 && alpha < 255);
      else assert.equal(alpha, time === 1 ? 255 : 0);
    }
  }
});
const media = spawnSync('ffmpeg',['-version']).status === 0;
test('render transparent watermark, timed caption, library music, normalized voice and SFX in all formats', { skip: !media, timeout: 120000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'series-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'project'), lib = join(root, 'brand-assets');
  await mkdir(join(dir,'media'), { recursive: true }); await mkdir(lib);
  const { kit, p, e, store } = fixture();
  await run('ffmpeg', ['-v','error','-f','lavfi','-i','color=blue:s=240x240:r=30:d=2','-f','lavfi','-i','sine=f=440:d=2','-c:v','libx264','-threads','1',join(dir,'media','test.mp4')]);
  const canvas = createCanvas(100,100), ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ff0000'; ctx.fillRect(0,0,50,100);
  for (const type of ['logos','music','sounds']) {
    const id = randomUUID();
    kit[type].push(id);
    store.assets.push({ id, type, name: 'test', duration: 1 });
    if (type === 'logos') await writeFile(join(lib,id), await normalizeLogo(canvas.toBuffer('image/png')));
    else await run('ffmpeg', ['-v','error','-f','lavfi','-i','sine=f='+(type === 'music'?220:900)+':d=1','-f','wav',join(lib,id)]);
  }
  e.effects = [{ id: kit.sounds[0], volume: 0.5, start: 0.7 }];
  e.keywords = 'real';
  kit.templates.intro.enabled = false;
  kit.templates.captions.motion = 'still';
  kit.markOpacity = 1;
  p.settings.framing = 'cover';
  const cut = randomUUID();
  p.assets.push({ id:cut, storageName:'cut.mp4', duration:1, role:'broll', name:'Keyword cutaway' });
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=lime:s=160x160:r=30:d=1','-threads','1',join(dir,'media','cut.mp4')]);
  p.settings.broll = [{ assetId:cut, duration:0.5 }];
  e.rules = [{ type:'keyword', index:0, assetId:cut, number:1, keyword:'real', offset:0 }];
  p.settings.musicFade = 0.1;
  for (const aspect of Object.keys(formats)) {
    p.settings.aspect = aspect;
    const { snapshot, plan } = prepare(p, store);
    const result = await renderProject({ project: snapshot, plan, projectDir: dir, jobId: aspect, onUpdate() {} });
    const { width: w, height: h } = result;
    assert.deepEqual([w,h], outputDimensions(p.settings));
    const job = join(dir, 'jobs', aspect);
    assert.equal((await readFile(join(job,'thumbnail.png'))).readUInt32BE(16), w);
    const z = safeZone(w,h,aspect), size = Math.min(w,h)*kit.markSize;
    const frames = spawnSync('ffmpeg', ['-v','error','-i',join(job,'draft.mp4'),'-vf','select=eq(n\\,14)+eq(n\\,15)+eq(n\\,45)','-vsync','0','-pix_fmt','rgb24','-f','rawvideo','pipe:1'], { maxBuffer: 8000000 });
    assert.equal(frames.status, 0, frames.stderr.toString());
    const pixel = (f,x,y,c) => frames.stdout[((f*h+Math.floor(y))*w+Math.floor(x))*3+c];
    assert.ok(pixel(0,z.x+z.w-0.75*size,z.y+size/2,0)>200);
    assert.ok(pixel(0,z.x+z.w-0.25*size,z.y+size/2,2)>200);
    assert.ok(pixel(1,w/2,h/2,1)>220, 'Transcript cue switches to B-roll.');
    assert.ok(pixel(1,z.x+z.w-0.75*size,z.y+size/2,0)>200, 'Watermark survives cutaway.');
    if (aspect === 'portrait') {
      const audio = spawnSync('ffmpeg',['-v','error','-i',join(job,'draft.mp4'),'-ar','48000','-ac','1','-f','f32le','pipe:1']);
      assert.equal(audio.status,0);
      const tone = (start,freq) => {
        let x = 0, y = 0;
        for (let i=0;i<9600;i++) {
          const sample = audio.stdout.readFloatLE(4*(Math.round(start*48000)+i));
          x += sample * Math.cos(2*Math.PI*freq*i/48000);
          y += sample * Math.sin(2*Math.PI*freq*i/48000);
        }
        return Math.hypot(x,y)/9600;
      };
      assert.ok(tone(0.8,440)>0.01 && tone(0.8,220)>0.0001,'Main speech and music are audible.');
      assert.ok(tone(0.8,900)>0.005 && tone(0.3,900)<0.001,'Effect starts at the requested time.');
    }
    const blue = [0,1,2].map(f => pixel(f,w/2,z.y+z.h-6,2));
    assert.ok(blue[0]>200 && blue[1]<70 && blue[2]>200, aspect+' caption boundaries '+blue);
  }
});

test('persistent batch recovers frozen episodes, isolates bad settings and permits retry', { skip: !media, timeout: 120000 }, async t => {
  const dataDir = await mkdtemp(join(tmpdir(),'series-batch-'));
  let app, url, token;
  async function start() {
    app = await createEditorApp({dataDir});
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    url = 'http://127.0.0.1:'+app.server.address().port+'/api/';
    token = (await (await fetch(url+'status')).json()).token;
  }
  await start();
  t.after(async()=>{await app.close(); await rm(dataDir,{recursive:true,force:true});});
  async function request(path, data, method = data ? 'POST':'GET') {
    const response = await fetch(url+path,{method,headers:{'x-editor-token':token},body:Buffer.isBuffer(data)?data:JSON.stringify(data)});
    const value = await response.json();
    assert.ok(response.ok,JSON.stringify(value).slice(0,400));
    return value;
  }
  const store = await request('series'), kit = store.kits[0];
  const ids = [];
  const file = join(dataDir, 'silent.mp4');
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=lime:s=320x180:d=3','-threads','1',file]);
  const upload = async id=>request('projects/'+id+'/assets?role=video&name=test.mp4', await readFile(file));
  for (const n of [1,2,3]) {
    const e = newEpisode(store.campaigns[0].id,n);
    e.title = 'Day '+n;
    const {id} = await request('projects',{name:e.title});
    ids.push(id);
    await request('projects/'+id,{episode:e},'PATCH');
    if (n !== 2) await upload(id);
  }
  const result = await request('series/batch',{ids});
  assert.match(result[1].error,/video clips/);
  assert.ok(result[0].jobId && result[2].jobId);
  const oldGold = kit.gold;
  await request('series/kits',{...kit,gold:'#aabbcc'});
  await app.close();
  await start();
  assert.equal((await request('series')).kits[0].gold,'#aabbcc');
  await upload(ids[1]);
  await request('series/batch',{ids:[ids[1]]});
  for (const [i,id] of ids.entries()) {
    let last;
    for (let n=0;n<350;n++) {
      last = (await request('projects/'+id)).jobs.at(-1);
      if (['completed','failed','cancelled'].includes(last.status)) break;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    assert.equal(last.status,'completed',last.error);
    assert.equal(last.plan.studio.brand.gold,i===1?'#aabbcc':oldGold);
    assert.equal(last.progress,1);
    if (i!==1) assert.equal(last.id,result[i].jobId);
  }
});

test('all nine templates render inside guides with every animation and editing style', () => {
  const { kit, p, e, store } = fixture();
  Object.assign(e, { speaker:'Founder', role:'Host', statistic:'42%', source:'Sample source', impact:'One pilot',
    partner:'Example', quote:'Think bigger', cta:'Learn more', keywords:'possibilities' });
  for (const t of Object.values(kit.templates)) Object.assign(t,{enabled:true,start:0,duration:1});
  p.clips.push({ ...p.clips[0] });
  for (const style of ['Founder Commentary','Impact Story','Technology Breakdown','Visionary Manifesto']) {
    e.style = style;
    const {studio} = prepare(p,store).plan;
    assert.equal(new Set(studio.scenes.map(s=>s.kind)).size,9);
    const ctx = createCanvas(360,640).getContext('2d');
    for (const scene of studio.scenes) {
      drawStudio(ctx,{ ...studio, scenes:[scene] },'vertical',(scene.start+scene.end)/2,new Map());
      assert.ok(ctx.getImageData(0,0,360,640).data.some((v,i)=>i%4===3 && v>200),scene.kind);
    }
  }
});

test('stacked intro inherits episode metadata and reserves space for captions and the footer', () => {
  const {kit,e,p,store} = fixture();
  const cfg = newSeriesIntro();
  Object.assign(kit.templates.intro,{motion:'still',seriesIntro:cfg});
  Object.assign(e,{number:2,speaker:'Dennis Campbell',role:'CEO, OAW',cta:'ONANOTHER.WORLD'});
  const {studio} = prepare(p,store).plan;
  const intro = studio.scenes.find(s => s.kind === 'intro');
  const caption = studio.scenes.find(s => s.kind === 'captions');
  const ctx = createCanvas(540,960).getContext('2d');
  const zones = textZones(540,960,'vertical',null,studio);
  assert.ok(zones.get(intro).footer.y >= zones.get(caption).y+zones.get(caption).h);
  const printed = [];
  const fill = ctx.fillText.bind(ctx);
  ctx.fillText = (s,...args) => { printed.push(s); fill(s,...args); };
  drawStudio(ctx,studio,'vertical',1,new Map(),false,zones);
  for (const s of ['DAY 02/12','Dennis Campbell','CEO, OAW','ONANOTHER.WORLD',studio.campaign.name])
    assert.ok(printed.includes(s),s);
  const frame = introFrame(540,960,'vertical',safeZone(540,960,'vertical'));
  const rightRail = () => ctx.getImageData(535,480,1,1).data[3];
  assert.equal(rightRail(),0);
  assert.equal(ctx.getImageData(270,Math.round(frame.y+frame.h*.38),1,1).data[3],0);
  drawStudio(ctx,studio,'vertical',1,new Map(),true,zones);
  assert.ok(rightRail()>0);
  e.templates.intro = structuredClone(kit.templates.intro);
  e.templates.intro.seriesIntro.badge = false;
  assert.equal(prepare(p,store).plan.studio.brand.templates.intro.seriesIntro.badge,false);
  assert.equal(cfg.badge,true);
  cfg.width = 101;
  assert.throws(() => validateKit(kit,[]),/series intro/);
});

test('encoded series intro appears over footage only inside its saved time range', {skip:!media}, async t => {
  const root = await mkdtemp(join(tmpdir(),'intro-render-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'media'));
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=120x160:r=30:d=2','-threads','1',join(root,'media','test.mp4')]);
  const {p,store,kit,e} = fixture();
  for (const t of Object.values(kit.templates)) t.enabled = false;
  Object.assign(kit.templates.intro,{start:.5,duration:1,enabled:true,motion:'still',seriesIntro:newSeriesIntro()});
  e.cta = 'ONANOTHER.WORLD';
  p.assets[0].hasAudio = false;
  p.settings.aspect = 'vertical';
  p.settings.framing = 'cover';
  const {snapshot,plan} = prepare(p,store);
  const {width:w,height:h} = await renderProject({project:snapshot,plan,projectDir:root,jobId:'stack',onUpdate(){}});
  const frame = introFrame(w,h,'vertical',safeZone(w,h,'vertical'));
  const x = Math.ceil(frame.x+w*.012), y = Math.ceil(frame.y+w*.045);
  for (const [at,shouldBeBlue] of [[.2,true],[.8,false],[1.8,true]]) {
    const pixel = spawnSync('ffmpeg',['-v','error','-ss',String(at),'-i',join(root,'jobs/stack/draft.mp4'),
      '-vf',`format=rgb24,crop=1:1:${x}:${y}`,'-frames:v','1','-f','rawvideo','pipe:1']);
    assert.equal(pixel.status,0,pixel.stderr.toString());
    assert.equal(pixel.stdout.length,3);
    assert.equal(pixel.stdout[2]>180,shouldBeBlue,'banner at '+at);
  }
});
