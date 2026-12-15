import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createEditorApp } from '../editor/server.mjs';
import { overlayPreview, probe, renderProject, run } from '../editor/lib/media.mjs';

import { buildPlan } from '../editor/lib/plan.mjs';

const hasTools = ['ffmpeg', 'ffprobe'].every(command => spawnSync(command, ['-version'], { stdio: 'ignore' }).status === 0);

test('real upload → mixed-aspect silent/audio clips → crossfade → voice/music/SRT → versioned MP4', { skip: !hasTools, timeout: 120000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'editor-render-'));
  const make = (args, file) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, file]);
  const red = join(dir, 'red.mp4'), blue = join(dir, 'blue.mp4'), voice = join(dir, 'voice.wav'), music = join(dir, 'music.wav');
  await make(['-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'], red);
  await make(['-f', 'lavfi', '-i', 'color=c=blue:s=180x320:r=24:d=2', '-c:v', 'libx264', '-threads', '1', '-pix_fmt', 'yuv420p'], blue);
  await make(['-f', 'lavfi', '-i', 'sine=frequency=880:duration=1.4'], voice);
  await make(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=1'], music);
  const app = await createEditorApp({ dataDir: join(dir, 'store') });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${app.server.address().port}`, token = (await (await fetch(base + '/api/status')).json()).token;
  async function request(path, method = 'GET', data) {
    const r = await fetch(base + path, { method, headers: { 'x-editor-token': token, 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
    const result = await r.json(); assert.ok(r.ok, JSON.stringify(result)); return result;
  }
  let p = await request('/api/projects', 'POST', { name: 'Actual media test' });
  for (const [role, file] of [['video', red], ['video', blue], ['voiceover', voice], ['voiceover', voice], ['music', music], ['music', music]]) {
    const r = await fetch(base + `/api/projects/${p.id}/assets?${new URLSearchParams({ role, name: role === 'video' ? `clip's ${role} ${file.endsWith('red.mp4') ? '一' : '二'}.mp4` : `${role}.wav` })}`, { method: 'POST', headers: { 'x-editor-token': token }, body: await readFile(file) });
    const result = await r.json(); assert.equal(r.status, 201, JSON.stringify(result)); p = result;
  }
  const filters = await run('ffmpeg', ['-hide_banner', '-filters']);
  const canOverlay = /\bdrawtext\b/.test(filters);
  const canCaption = /\bsubtitles\b/.test(filters);
  if (canCaption) {
    const r = await fetch(base + `/api/projects/${p.id}/assets?role=captions&name=captions.srt`, { method: 'POST', headers: { 'x-editor-token': token }, body: '1\n00:00:00,000 --> 00:00:01,000\nA real render.\n' });
    assert.equal(r.status, 201); p = await r.json();
  }
  p.settings = { ...p.settings, transition: 'fade', transitionSeconds: 0.4, aspect: 'landscape', originalVolume: 0.3, musicVolume: 0.15, voiceStart: 0.2,
    overlays: canOverlay ? [{ text: '100%: [TEST]\nSECOND\nTHIRD', start: 0.5, end: 1 }] : [] };
  await request(`/api/projects/${p.id}`, 'PATCH', { settings: p.settings });
  const submitted = await request(`/api/projects/${p.id}/jobs`, 'POST'); const jobId = submitted.jobs[0].id;
  const blocked = await fetch(base + '/api/projects/' + p.id, { method:'DELETE', headers:{'x-editor-token':token} });
  assert.equal(blocked.status,409,'Deleting a rendering project must leave the worker running');
  // A later change must not alter the render snapshot already in flight.
  await request(`/api/projects/${p.id}`, 'PATCH', { settings: { ...p.settings, musicVolume: 0.9 } });
  let job;
  for (let attempt = 0; attempt < 200; attempt++) {
    const current = await request(`/api/projects/${p.id}`); job = current.jobs.find(j => j.id === jobId);
    if (['completed', 'failed', 'cancelled'].includes(job.status)) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(job.status, 'completed', job.error);
  assert.equal(job.plan.settings.musicVolume, 0.15); assert.equal(job.plan.segments.length, 2);
  assert.equal(job.plan.voiceAssetIds.length, 2); assert.equal(job.plan.musicAssetIds.length, 2);
  assert.equal(job.output.width, 960); assert.equal(job.output.height, 540); assert.ok(Math.abs(job.output.duration - 3.6) < 0.15);
  const output = join(dir, 'store', p.id, 'jobs', jobId, 'draft.mp4');
  const meta = await probe(output); assert.ok(meta.hasVideo && meta.hasAudio);
  function pixel(seconds) {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', output, '-vf', 'scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    assert.equal(r.status, 0, r.stderr.toString()); return [...r.stdout.slice(0, 3)];
  }
  if (canOverlay) {
    const region = seconds => run('ffmpeg', ['-v', 'error', '-ss', String(seconds), '-i', output, '-vf',
      'crop=320:60:320:64,scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    const [before, visible, after] = await Promise.all([0.2, 0.7, 1.2].map(region));
    assert.equal(before, after, 'Overlay is absent before and after its window.');
    assert.notEqual(visible, before, 'Overlay changes pixels during its window.');
    // Count distinct rows of lime headline lettering above the SRT caption.
    const frame = spawnSync('ffmpeg', ['-v', 'error', '-ss', '0.7', '-i', output,
      '-vf', 'crop=640:210:160:30', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    assert.equal(frame.status, 0, frame.stderr.toString());
    let bands = 0, previous = false;
    for (let y = 0; y < 210; y++) {
      let bright = 0;
      for (let x = 0; x < 640; x++) {
        const i = (y * 640 + x) * 3;
        if (frame.stdout[i + 1] > 170 && frame.stdout[i + 1] > frame.stdout[i + 2] + 40) bright++;
      }
      const lettering = bright >= 3;
      if (lettering && !previous) bands++;
      previous = lettering;
    }
    assert.equal(bands, 3, 'The encoded frame contains three distinct lines of text.');
  }
  const first = pixel(0.3), last = pixel(3.3);
  assert.ok(first[0] > first[2] + 30, `First clip was not red: ${first}`);
  assert.ok(last[2] > last[0] + 20, `Second clip was not blue: ${last}`);
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', output, '-vn', '-ar', '48000', '-ac', '1', '-f', 'f32le', 'pipe:1']);
  assert.equal(pcm.status, 0);
  const samples = new Float32Array(pcm.stdout.buffer, pcm.stdout.byteOffset, pcm.stdout.byteLength / 4);
  function toneEnergy(start, end, frequency) {
    let real = 0, imaginary = 0;
    const first = Math.floor(start * 48000), last = Math.floor(end * 48000);
    for (let i = first; i < last; i++) { const phase = 2 * Math.PI * frequency * i / 48000; real += samples[i] * Math.cos(phase); imaginary += samples[i] * Math.sin(phase); }
    return Math.hypot(real, imaginary) / (last - first);
  }
  assert.ok(toneEnergy(0.5, 0.8, 880) > toneEnergy(3.2, 3.5, 880) * 5, 'Voiceover should be audible during its scheduled window and end before the video.');
  assert.ok(toneEnergy(2, 2.4, 880) > toneEnergy(3.2, 3.5, 880) * 5, 'The second narration file plays after the first.');
  const partial = await fetch(base + `/api/projects/${p.id}/jobs/${jobId}/video`, { headers: { Range: 'bytes=0-31' } });
  assert.equal(partial.status, 206); assert.equal((await partial.arrayBuffer()).byteLength, 32);
  const original = await readFile(red); const stored = await readFile(join(dir, 'store', p.id, 'media', p.assets[0].storageName)); assert.deepEqual(stored, original);
  const styledOverlays = canOverlay ? ['left', 'center', 'right'].map((align, i) => ({
    text: 'HHHH\nHH', start: i * 0.5, end: (i + 1) * 0.5,
    design: { template: 'technical', align, font: ['sans', 'serif', 'mono'][i], size: 60 + 12 * i, background: i === 2 ? 'clear' : 'navy' },
  })) : [];
  await request(`/api/projects/${p.id}`, 'PATCH', { settings: { ...p.settings, overlays: styledOverlays, transition: 'cut', voiceAssetId: null, musicAssetId: null, voiceSequence: [], musicSequence: [], captionsAssetId: null } });
  const second = await request(`/api/projects/${p.id}/jobs`, 'POST'); const secondId = second.jobs.at(-1).id;
  for (let attempt = 0; attempt < 200; attempt++) {
    const current = await request(`/api/projects/${p.id}`); job = current.jobs.find(j => j.id === secondId);
    if (['completed', 'failed', 'cancelled'].includes(job.status)) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.equal(job.status, 'completed', job.error); assert.ok(Math.abs(job.output.duration - 4) < 0.15);
  // On this red footage and the neutral preview, only the lettering has a bright green channel.
  const rendered = join(dir, 'store', p.id, 'jobs', secondId, 'draft.mp4');
  for (const [i, item] of styledOverlays.entries()) {
    const preview = await fetch(base + '/api/overlay-preview', { method: 'POST',
      headers: { 'x-editor-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ ...item, aspect: 'landscape', quality: 'draft' }) });
    assert.equal(preview.status, 200);
    const decode = (input, args) => {
      const frame = spawnSync('ffmpeg', ['-v', 'error', ...args, '-frames:v', '1', '-pix_fmt', 'rgb24',
        '-f', 'rawvideo', 'pipe:1'], { input, maxBuffer: 4_000_000 });
      assert.equal(frame.status, 0, frame.stderr.toString());
      return frame.stdout;
    };
    const sample = decode(Buffer.from(await preview.arrayBuffer()), ['-i', 'pipe:0']);
    const height = sample.length / (960 * 3);
    const frame = decode(undefined, ['-ss', String(item.start + 0.2), '-i', rendered, '-vf', `crop=960:${height}:0:20`]);
    assert.equal(frame.length, sample.length);
    const bands = [];
    let band, common = 0, union = 0;
    for (let y = 0; y < height; y++) {
      let min = 960, max = -1;
      for (let x = 0; x < 960; x++) {
        const green = (y * 960 + x) * 3 + 1;
        const a = sample[green] > 175, b = frame[green] > 175;
        if (a && b) common++;
        if (a || b) union++;
        if (b) { min = Math.min(min, x); max = x; }
      }
      if (max < 0) { band = null; continue; }
      if (!band) { band = { min, max }; bands.push(band); }
      band.min = Math.min(band.min, min); band.max = Math.max(band.max, max);
    }
    assert.ok(common / union > 0.9, `Preview and encoded text pixels match for ${item.design.align}: ${common / union}`);
    assert.equal(bands.length, 2);
    const anchor = ({ min, max }) => [min, (min + max) / 2, max][i];
    assert.ok(Math.abs(anchor(bands[0]) - anchor(bands[1])) < 3);
    assert.ok(Math.abs(anchor(bands[0]) - [62, 480, 892][i]) < 12);
  }
  const third = await request(`/api/projects/${p.id}/jobs`, 'POST'); const thirdId = third.jobs.at(-1).id;
  await request(`/api/projects/${p.id}/jobs/${thirdId}/cancel`, 'POST');
  for (let attempt = 0; attempt < 100; attempt++) {
    const current = await request(`/api/projects/${p.id}`); job = current.jobs.find(j => j.id === thirdId);
    if (job.status === 'cancelled') { assert.equal(current.jobs[0].status, 'completed'); assert.equal(current.jobs[1].status, 'completed'); break; }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(job.status, 'cancelled');
});

test('motion exports and preview clips share their entrance, hold and exit frames', { skip: !hasTools, timeout: 120000 }, async t => {
  if (!/\bdrawtext\b/.test(await run('ffmpeg', ['-hide_banner', '-filters']))) return t.skip('drawtext unavailable');
  const dir = await mkdtemp(join(tmpdir(), 'motion-frames-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'media'));
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x596468:s=320x180:r=30:d=5.2',
    '-c:v', 'libx264', '-threads', '1', join(dir, 'media', 'source.mp4')]);
  const project = {
    clips: [{ assetId: 'clip', inSeconds: 0, outSeconds: 5.2 }],
    assets: [{ id: 'clip', role: 'video', storageName: 'source.mp4', duration: 5.2 }],
    settings: { aspect: 'landscape', overlays: ['hook', 'softquote', 'lift', 'signal'].map((template, index) => ({
      text: 'ON CAMERA\nLIVE', start: 0.2 + index * 1.2, end: 1.4 + index * 1.2, design: { template },
    })) },
  };
  const plan = buildPlan(project);
  await renderProject({ project, plan, projectDir: dir, jobId: 'qa', onUpdate() {} });
  const output = join(dir, 'jobs', 'qa', 'draft.mp4');
  function pixels(file, time, crop) {
    const args = ['-v', 'error', '-ss', time.toFixed(4), '-i', file];
    if (crop) args.push('-vf', crop);
    const frame = spawnSync('ffmpeg', [...args, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
      { maxBuffer: 4_000_000 });
    assert.equal(frame.status, 0, frame.stderr.toString());
    return frame.stdout;
  }
  for (const item of plan.overlays) {
    const file = join(dir, item.design.template + '.mp4');
    await writeFile(file, await overlayPreview(item, plan.width, plan.height, undefined, true));
    const preview = await probe(file);
    assert.ok(Math.abs(preview.duration - 1.2) < 0.04);
    const crop = `crop=960:${preview.height}:0:20`;
    const blank = pixels(output, 0, crop);
    const amounts = [];
    for (const offset of [0, 0.1666, 0.6, 1.0333]) {
      const actual = pixels(output, item.start + offset, crop);
      const sample = pixels(file, offset);
      assert.equal(sample.length, actual.length);
      let actualChange = 0, previewDifference = 0;
      for (let i = 0; i < actual.length; i++) {
        actualChange += Math.abs(actual[i] - blank[i]);
        previewDifference += Math.abs(actual[i] - sample[i]);
      }
      amounts.push(actualChange / actual.length);
      assert.ok(previewDifference / actual.length < 2, `${item.style} preview/export at ${offset}s`);
    }
    const [start, entrance, hold, exit] = amounts;
    assert.ok(start < 0.5 && entrance > 0.1 && exit > 0.1 && hold > entrance * 1.2 && hold > exit * 1.2,
      `${item.style} should enter, hold and leave: ${amounts}`);
  }

  // Compare actual resting-frame ink for the same short wording and background.
  const widths = [];
  for (const padding of [undefined, 'tight', 'none']) {
    project.settings.overlays = [{ text: 'LIVE', start: 0, end: 1, design: { template: 'headline', padding } }];
    const item = buildPlan(project).overlays[0];
    const file = join(dir, 'fit.png');
    await writeFile(file, await overlayPreview(item, 960, 540));
    const frame = pixels(file, 0);
    let left = 960, right = -1;
    for (let i = 0; i < frame.length; i += 3) {
      if (Math.abs(frame[i] - frame[0]) < 30) continue;
      const x = (i / 3) % 960;
      left = Math.min(left, x); right = Math.max(right, x);
    }
    widths.push(right - left + 1);
  }
  assert.ok(widths[0] > 800 && widths[1] < 160 && widths[1] > widths[2], `Background widths: ${widths}`);
});

test('B-roll switches on the planned frames, under titles, without replacing speech', { skip: !hasTools, timeout: 60000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cutaways-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'media'));
  const assetId = '11111111-1111-4111-8111-111111111111';
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=3',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:v', 'libx264', '-threads', '1', join(dir, 'media', 'main.mp4')]);
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=180x320:r=24:d=1',
    '-f', 'lavfi', '-i', 'color=lime:s=180x320:r=24:d=1', '-f', 'lavfi', '-i', 'sine=frequency=1300:duration=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-threads', '1',
    join(dir, 'media', 'cut.mp4')]);
  const draw = /\bdrawtext\b/.test(await run('ffmpeg', ['-hide_banner', '-filters']));
  const project = {
    assets: [{ id: 'main', role: 'video', duration: 3, storageName: 'main.mp4', hasAudio: true },
      { id: assetId, role: 'broll', duration: 2, storageName: 'cut.mp4', name: 'Cut', hasAudio: true }],
    clips: [{ assetId: 'main', inSeconds: 0, outSeconds: 3 }],
    settings: { aspect: 'square', brollFirst: 0.5, brollEvery: 1, broll: [
      { assetId, duration: 0.5 }, { assetId, duration: 0.5, sourceStart: 1.1, start: 1.5 },
    ], overlays: draw ? [{ start: 0.5, end: 1, text: 'LIVE', design: { template: 'headline', enter: 'none', exit: 'fade' } }] : [] },
  };
  const plan = buildPlan(project);
  await renderProject({ project, plan, projectDir: dir, jobId: 'qa', onUpdate() {} });
  const output = join(dir, 'jobs', 'qa', 'draft.mp4');
  function decode(args) {
    const result = spawnSync('ffmpeg', ['-v', 'error', '-i', output, ...args, 'pipe:1'], { maxBuffer: 4000000 });
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
  }
  const frames = decode(['-vf', 'crop=2:2:12:300', '-f', 'rawvideo', '-pix_fmt', 'rgb24']);
  assert.equal(frames.length, 90 * 12);
  for (let n = 0; n < 90; n++) {
    const channel = n >= 15 && n < 30 ? 2 : n >= 45 && n < 60 ? 1 : 0;
    assert.ok(frames[n * 12 + channel] > 220, `Unexpected picture at frame ${n}`);
  }
  if (draw) {
    const titles = decode(['-vf', 'select=eq(n\\,15)+eq(n\\,29),crop=200:80:170:50', '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgb24']);
    const green = frame => titles.subarray(frame * 48000, (frame + 1) * 48000).filter((_, i) => i % 3 === 1);
    assert.equal(titles.length, 96000);
    assert.ok(green(0).some(v => v > 190) && green(1).every(v => v < 120), 'Instant text entrance and fade exit over blue');
  }
  const audio = decode(['-ac', '1', '-ar', '48000', '-f', 's16le']);
  for (const at of [0.65, 1.65]) {
    let crossings = 0;
    for (let i = at * 48000; i < at * 48000 + 9600; i++) {
      if (audio.readInt16LE(i * 2) > 0 && audio.readInt16LE(i * 2 - 2) <= 0) crossings++;
    }
    assert.ok(Math.abs(crossings - 88) < 3, '440 Hz main audio continues under both cutaways');
  }
});
