import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import { buildPlan, defaults, interpretDirections, sortSceneClips } from '../editor/lib/plan.mjs';
import { createEditorApp, parseRange } from '../editor/server.mjs';

function fixture(lengths = [4, 6]) {
  const assets = lengths.map((duration, i) => ({ id: randomUUID(), role: 'video', duration, name: `clip-${i}.mp4`, hasAudio: true }));
  return { assets, clips: assets.map(a => ({ assetId: a.id, inSeconds: 0, outSeconds: a.duration })), settings: { ...defaults } };
}
async function appFixture(t, existingDir) {
  const dataDir = existingDir || await mkdtemp(join(tmpdir(), 'editor-api-'));
  const app = await createEditorApp({ dataDir }); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const status = await (await fetch(base + '/api/status')).json();
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await app.close(); } };
  t.after(async () => { await close(); if (!existingDir) await rm(dataDir, { recursive: true, force: true }); });
  async function request(path, { method = 'GET', data, headers = {} } = {}) {
    const response = await fetch(base + path, { method, headers: { 'x-editor-token': status.token, 'Content-Type': 'application/json', ...headers }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, data: await response.json() };
  }
  return { app, base, status, request, dataDir, close };
}

test('join plan preserves source ranges/order and accounts for transition overlap', () => {
  const p = fixture(); p.clips[0].inSeconds = 1; p.settings.transition = 'fade';
  const plan = buildPlan(p);
  assert.equal(plan.duration, 8.6); assert.equal(plan.segments[0].sourceStart, 1);
  assert.equal(plan.segments[1].timelineStart, 2.6);
  assert.equal(plan.width, 540); assert.equal(plan.height, 960);
  assert.equal(p.clips[0].outSeconds, 4);
});

test('overlays preserve chosen lines and keep automatic wrapping within three lines', () => {
  const p = fixture();
  const planOverlay = text => {
    p.settings.overlays = [{ text, start: 0.5, end: 2 }];
    return buildPlan(p).overlays[0];
  };
  for (const text of ['One', 'One\nTwo', 'One\n\nThree', 'A longer first line that stays together\nTwo\nThree']) {
    const overlay = planOverlay(text);
    assert.deepEqual(overlay.lines, text.split('\n'));
    assert.equal(overlay.text, text);
  }
  assert.deepEqual(planOverlay('One\r\nTwo\rThree').lines, ['One', 'Two', 'Three']);
  assert.equal(planOverlay('One\nTwo').style, 'Headline');
  assert.equal(planOverlay('A longer first line that stays together\nTwo').style, 'Editorial note');
  const long = 'W'.repeat(140);
  const wrapped = planOverlay(long).lines;
  assert.equal(wrapped.length, 3);
  assert.equal(wrapped.join(''), long);
  const words = 'Build a story with the community every day';
  assert.equal(planOverlay(words).lines.join(' '), words);
  for (const text of ['1\n2\n3\n4', '1\n2\n3\n', '1\0x', '1\tx', ' \n ', long + 'W']) {
    assert.throws(() => planOverlay(text), /1–3 lines/);
  }
});

test('voiceover fit retains narration across many fractional clip lengths', () => {
  const p = fixture(Array.from({ length: 35 }, () => 3.137));
  const voice = { id: randomUUID(), role: 'voiceover', duration: 45.127 };
  p.assets.push(voice); Object.assign(p.settings, { mode: 'voiceover', voiceAssetId: voice.id, transition: 'fade', voiceStart: 1.25 });
  const plan = buildPlan(p);
  assert.ok(Math.abs(plan.duration - 46.377) <= 1 / 30);
  for (const segment of plan.segments) {
    assert.ok(segment.sourceEnd <= 3.137 + 1e-6);
    assert.ok(segment.duration > 0);
  }
});

test('rejects insufficient footage, clipped narration, malformed trims and wrong track roles', () => {
  const p = fixture([2, 2]); Object.assign(p.settings, { mode: 'target', targetSeconds: 10 });
  assert.throws(() => buildPlan(p), /Not enough footage/);
  Object.assign(p.settings, { mode: 'voiceover' }); assert.throws(() => buildPlan(p), /select a voiceover/);
  const voice = { id: randomUUID(), role: 'voiceover', duration: 9 }; p.assets.push(voice);
  Object.assign(p.settings, { mode: 'join', voiceAssetId: voice.id }); assert.throws(() => buildPlan(p), /cut off/);
  p.settings.voiceAssetId = p.assets[0].id; assert.throws(() => buildPlan(p), /valid voiceover/);
  p.settings.voiceAssetId = null; p.clips[0].outSeconds = NaN; assert.throws(() => buildPlan(p));
});

test('supported notes apply narrowly and ambiguous styles keep the explicit control', () => {
  let r = interpretDirections({ ...defaults, instructions: 'Soft crossfades. Mute original audio. Lower music. Find the best scene.' });
  assert.equal(r.settings.transition, 'fade'); assert.equal(r.settings.originalVolume, 0); assert.equal(r.settings.musicVolume, 0.1);
  assert.equal(r.applied.length, 3); assert.match(r.notes.join(' '), /Other creative directions remain notes/);
  r = interpretDirections({ ...defaults, transition: 'wipeleft', instructions: 'Mostly clean cuts, with soft crossfades.' });
  assert.equal(r.settings.transition, 'wipeleft'); assert.match(r.notes[0], /Multiple transition/);
});

test('byte ranges handle scrubbing, suffix reads and invalid ranges', () => {
  assert.deepEqual(parseRange('bytes=0-31', 100), { start: 0, end: 31 });
  assert.deepEqual(parseRange('bytes=-12', 100), { start: 88, end: 99 });
  assert.deepEqual(parseRange('bytes=80-', 100), { start: 80, end: 99 });
  assert.deepEqual(parseRange('bytes=0-999', 100), { start: 0, end: 99 });
  for (const range of ['bytes=100-', 'bytes=9-3', 'bytes=-0', 'bytes=0-1,5-6', 'nope']) assert.equal(parseRange(range, 100), null);
});

test('API persists projects and validates writes, origins and corrupt uploads', async t => {
  const a = await appFixture(t);
  const created = await a.request('/api/projects', { method: 'POST', data: { name: 'An off-camera story' } });
  assert.equal(created.status, 201); const id = created.data.id;
  const missingToken = await fetch(a.base + '/api/projects', { method: 'POST', body: '{}' }); assert.equal(missingToken.status, 403);
  const wrongOrigin = await a.request('/api/projects', { method: 'POST', data: { name: 'bad' }, headers: { Origin: 'https://untrusted.example' } }); assert.equal(wrongOrigin.status, 403);
  const wrongHostStatus = await new Promise((resolve, reject) => { get(a.base + '/api/projects', { headers: { Host: 'untrusted.example' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject); });
  assert.equal(wrongHostStatus, 403);
  const invalid = await a.request(`/api/projects/${id}`, { method: 'PATCH', data: { settings: { ...defaults, targetSeconds: -2 } } }); assert.equal(invalid.status, 400);
  const corrupt = await fetch(a.base + `/api/projects/${id}/assets?role=video&name=broken.mp4`, { method: 'POST', headers: { 'x-editor-token': a.status.token }, body: Buffer.from('not video') });
  assert.equal(corrupt.status, 400);
  const subtitle = await fetch(a.base + `/api/projects/${id}/assets?role=captions&name=words.srt`, { method: 'POST', headers: { 'x-editor-token': a.status.token }, body: '1\n00:00:00,000 --> 00:00:01,000\nA new perspective.\n' });
  assert.equal(subtitle.status, 201); const p = await subtitle.json(); assert.equal(p.assets.length, 1); assert.equal(p.settings.captionsAssetId, p.assets[0].id);
  const saved = await a.request(`/api/projects/${id}`); assert.equal(saved.data.assets.length, 1);
  const media = await fetch(a.base + `/api/projects/${id}/assets/${p.assets[0].id}`, { headers: { Range: 'bytes=0-9' } });
  assert.equal(media.status, 206); assert.equal((await media.arrayBuffer()).byteLength, 10);
  const badRange = await fetch(a.base + `/api/projects/${id}/assets/${p.assets[0].id}`, { headers: { Range: 'bytes=999999-' } }); assert.equal(badRange.status, 416);
  await a.close();
  const b = await appFixture(t, a.dataDir);
  const restored = await b.request(`/api/projects/${id}`); assert.equal(restored.data.name, 'An off-camera story'); assert.equal(restored.data.assets.length, 1);
});

test('restart marks incomplete jobs interrupted while retaining completed history', async t => {
  const a = await appFixture(t);
  const { data: project } = await a.request('/api/projects', { method: 'POST', data: { name: 'Restart recovery' } });
  await a.close();
  const file = join(a.dataDir, project.id, 'project.json');
  const p = JSON.parse(await readFile(file, 'utf8'));
  p.jobs = [{ id: randomUUID(), status: 'running' }, { id: randomUUID(), status: 'completed' }]; await writeFile(file, JSON.stringify(p));
  const b = await appFixture(t, a.dataDir); const { data: restored } = await b.request(`/api/projects/${p.id}`);
  assert.equal(restored.jobs[0].status, 'failed'); assert.match(restored.jobs[0].error, /stopped/); assert.equal(restored.jobs[1].status, 'completed');
});

test('scene naming sorts numerically, keeps duplicate scenes stable and puts unnumbered clips last', () => {
  const assets = ['intro.mov', 'SC10-end.mov', 'sc02-demo.mov', 'SC#2-alt.mov', 'SC1.mov']
    .map((name, id) => ({ name, id }));
  const clips = assets.map(asset => ({ assetId: asset.id }));
  assert.deepEqual(sortSceneClips(clips, assets).map(c => c.assetId), [4, 2, 3, 1, 0]);
});

test('overlay designs are validated per segment and saved projects retain automatic styling', () => {
  const project = fixture();
  const design = { template: 'quote', align: 'right', font: 'mono', size: 80, background: 'clear' };
  project.settings.overlays = [{ text: 'Existing', start: 0, end: 1 }, { text: 'Custom', start: 1, end: 2, design }];
  const [legacy, custom] = buildPlan(project).overlays;
  assert.equal(legacy.appearance.legacy, true);
  assert.equal(custom.appearance.legacy, false);
  assert.equal(custom.font, 'Liberation Mono');
  assert.deepEqual(JSON.parse(JSON.stringify(custom.design)), design);
  project.settings.overlays[1].design = { background: 'custom', tint: '#ffffaa' };
  assert.equal(buildPlan(project).overlays[1].appearance.color, 'black');
  for (const invalid of [{ template: 'missing' }, { font: ['sans'] }, { align: 'top' }, { size: 9 },
    { size: 161 }, { size: '72' }, { padding: 'arbitrary' }, { background: '__proto__' }, { background: 'custom', tint: 'bad value' }]) {
    project.settings.overlays[1].design = invalid;
    assert.throws(() => buildPlan(project), /Choose|size/);
  }
});

test('automatic B-roll uses finished timing and reserves manual slots first', () => {
  const p = fixture([6, 6]);
  const assetId = randomUUID();
  p.assets.push({ id: assetId, role: 'broll', duration: 3, name: 'demo.mp4' });
  p.settings.transition = 'fade';
  p.settings.mode = 'target';
  p.settings.targetSeconds = 10;
  const auto = { assetId, duration: 2 };
  p.settings.broll = [auto, auto];
  assert.deepEqual(buildPlan(p).broll.map(c => [c.start, c.end]), [[2, 4], [6, 8]]);
  const manual = { ...auto, start: 1 };
  p.settings.broll = [auto, manual, auto];
  const spread = buildPlan(p);
  assert.equal(spread.duration, 10);
  assert.ok(spread.broll[1].start >= 3 && spread.broll[2].start >= spread.broll[1].end);
  p.settings.brollFirst = 1;
  p.settings.brollEvery = 3;
  assert.deepEqual(buildPlan(p).broll.map(c => [c.auto, c.start]), [[false, 1], [true, 4], [true, 7]]);
  p.settings.broll.push(auto);
  assert.throws(() => buildPlan(p), /does not fit/);
  for (const [cuts, error] of [
    [[manual, { ...auto, start: 2 }], /overlap/],
    [[{ ...auto, start: 9 }], /ends after/],
    [[{ ...auto, sourceStart: 2 }], /past its source/],
    [[{ ...auto, assetId: p.assets[0].id }], /valid B-roll/],
    [[{ ...auto, start: -1 }], /timeline start/],
    [Array(41).fill(auto), /40 B-roll/],
  ]) {
    p.settings.broll = cuts;
    assert.throws(() => buildPlan(p), error);
  }
});

test('any overlay supports separate entrance, exit and template defaults', () => {
  const p = fixture();
  const style = design => {
    p.settings.overlays = [{ text: 'LIVE', start: 0, end: 1, design }];
    return buildPlan(p).overlays[0].appearance;
  };
  assert.equal(style({ template: 'hook', enter: 'none', exit: 'none' }).motion, undefined);
  assert.deepEqual(style({ template: 'hook', enter: 'fade' }).motion, { enter: [0, 0], exit: [1, 0], seconds: 0.38 });
  assert.deepEqual(style({ enter: 'bottom', exit: 'none' }).motion, { enter: [0, 1], exit: null, seconds: 0.35 });
  assert.equal(style({ exit: 'top' }).legacy, false);
  assert.equal(style({ template: 'technical', enter: 'right' }).padding, 'tight');
  for (const design of [{ enter: 'unknown' }, { exit: ['fade'] }, { enter: '__proto__' }]) {
    assert.throws(() => style(design), /animation/);
  }
});
