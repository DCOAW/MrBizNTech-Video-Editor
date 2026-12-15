#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createEditorApp } from '../editor/server.mjs';
import { run } from '../editor/lib/media.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = await mkdtemp(join(tmpdir(), 'editor-browser-'));
const evidence = join(root, 'tmp', 'editor-qa'); await mkdir(evidence, { recursive: true });
const app = await createEditorApp({ dataDir: join(scratch, 'data') });
await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${app.server.address().port}`;
const executablePath = [process.env.EDITOR_BROWSER_PATH, '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p) && spawnSync(p, ['--version'], { stdio: 'ignore' }).status === 0);
let browser;
try {
  for (const [name, color, dimensions] of [['first', '0x965b36', '320x180'], ['second', '0x335d43', '180x320']]) {
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:size=${dimensions}:rate=30:duration=3`, '-c:v', 'libx264', '-threads', '1', join(scratch, name + '.mp4')]);
  }
  for (const [name, frequency, seconds] of [['music', 220, 1], ['voice', 880, 4]]) {
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=${seconds}`, join(scratch, name + '.wav')]);
  }
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true });
  await page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.reject(new Error('Pointer lock disabled for UI tests')); });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base); await page.getByRole('button', { name: 'Start your first project' }).waitFor();
  await page.screenshot({ path: join(evidence, '01-welcome-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: 'Start your first project' }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Studio test · A new perspective');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.locator('#video-files').setInputFiles([join(scratch, 'first.mp4'), join(scratch, 'second.mp4')]);
  await page.locator('.clip').nth(1).waitFor(); await page.locator('#upload-progress').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Move clip 2 up', exact: true }).click();
  assert.match(await page.locator('.clip-name strong').first().textContent(), /second/);
  await page.getByRole('button', { name: 'Move clip 1 down', exact: true }).click();
  assert.match(await page.locator('.clip-name strong').first().textContent(), /first/);
  await page.locator('#broll-files').setInputFiles([join(scratch, 'second.mp4'), join(scratch, 'first.mp4')]);
  await page.locator('.broll-row').nth(1).waitFor();
  await page.locator('#upload-progress').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.clip').count(), 2);
  await page.getByLabel('Automatic placement').selectOption('interval');
  await page.getByLabel('First at (s)').fill('0.5');
  await page.getByLabel('Every (s)').fill('2');
  await page.getByLabel('B-roll 1 Length (s)').fill('1');
  await page.getByLabel('B-roll 2 placement').selectOption('manual');
  await page.getByLabel('B-roll 2 Timeline (s)').fill('2.5');
  await page.getByLabel('B-roll 2 Source in (s)').fill('0.5');
  await page.getByLabel('B-roll 2 Length (s)').fill('1');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile B-roll must fit.');
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.screenshot({ path: join(evidence, '02-footage-desktop.png'), fullPage: true });
  await page.locator('.step[data-step="1"]').click();
  await page.locator('#voiceover-files').setInputFiles(join(scratch, 'voice.wav'));
  await page.locator('#upload-progress').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll(".sound-card audio").length === 1);
  await page.locator('#music-files').setInputFiles(join(scratch, 'music.wav'));
  await page.locator('#upload-progress').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll(".sound-card audio").length === 2);
  await page.screenshot({ path: join(evidence, '03-sound-desktop.png'), fullPage: true });
  await page.locator('.step[data-step="2"]').click();
  await page.locator('select[data-setting="mode"]').selectOption('voiceover');
  await page.locator('textarea[data-setting="instructions"]').fill('Soft crossfades. Mute original audio. Lower music.');
  const overlayText = 'New worlds\nReal possibilities\nBuild with us';
  await page.getByRole('button', { name: 'Add text overlay' }).click();
  const overlay = page.getByLabel('Overlay 1 text');
  await overlay.fill(overlayText + '\nFourth line');
  await page.getByRole('button', { name: 'Preview edit plan' }).click();
  await page.getByText(/Overlay 1 exceeds the limit/).waitFor();
  assert.equal(await overlay.inputValue(), overlayText + '\nFourth line');
  await overlay.fill(overlayText);
  const panel = page.locator('.overlay-designer[open]');
  const canDraw = /\bdrawtext\b/.test(await run('ffmpeg', ['-hide_banner', '-filters']));
  assert.deepEqual(await panel.locator('.template-example').allTextContents(), Array(8).fill(overlayText));
  await panel.getByRole('button', { name: 'Signal card template' }).click();
  await panel.getByLabel('Text in', { exact: true }).selectOption('none');
  await panel.getByLabel('Text out', { exact: true }).selectOption('none');
  assert.ok(await panel.locator('.motion-play').isHidden());
  await panel.getByLabel('Text in', { exact: true }).selectOption('bottom');
  await panel.getByLabel('Text out', { exact: true }).selectOption('fade');
  await panel.getByLabel('Font', { exact: true }).selectOption('barlow');
  await panel.getByLabel('Background padding').selectOption('none');
  await panel.getByLabel('Font size (Full HD px)').fill('76');
  await panel.getByLabel('Text alignment').selectOption('right');
  await panel.getByLabel('Text background').selectOption('custom');
  await panel.getByLabel('Background color').fill('#132d42');
  if (canDraw) {
    await panel.getByRole('button', { name: 'Preview animation' }).click();
    await page.waitForFunction(() => document.querySelector('.style-preview video')?.currentTime > 0);
  }


  await page.getByRole('button', { name: 'Preview edit plan' }).click();
  await page.getByText('Original clip audio muted', { exact: true }).waitFor();
  assert.equal(await page.locator('.overlay-lines').innerText(), overlayText);
  await page.reload(); await page.locator('.clip').nth(1).waitFor();
  await page.locator('.step[data-step="2"]').click();
  assert.equal(await panel.getByLabel('Text in', { exact: true }).inputValue(), 'bottom');
  assert.equal(await panel.getByLabel('Text out', { exact: true }).inputValue(), 'fade');
  assert.equal(await overlay.inputValue(), overlayText);
  assert.equal(await panel.getByLabel('Text alignment').inputValue(), 'right');
  assert.equal(await panel.getByLabel('Text background').inputValue(), 'custom');
  assert.equal(await panel.getByLabel('Background color').inputValue(), '#132d42');
  assert.equal(await panel.getByLabel('Font', { exact: true }).inputValue(), 'barlow');
  assert.equal(await panel.getByLabel('Background padding').inputValue(), 'none');
  assert.equal(await panel.getByLabel('Font size (Full HD px)').inputValue(), '76');
  assert.equal(await panel.getByRole('button', { name: 'Signal card template' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Preview edit plan' }).click();
  await page.locator('.overlay-lines').waitFor();
  await page.getByText(/B-roll · Auto · 0.50–1.50s/).waitFor();
  await page.getByText(/B-roll · Manual · 2.50–3.50s/).waitFor();
  if (canDraw) await page.waitForFunction(() => document.querySelector('.style-preview img')?.naturalWidth > 0);
  await page.screenshot({ path: join(evidence, '04-edit-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(evidence, '05-edit-mobile.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile edit screen must not overflow horizontally.');
  await page.setViewportSize({ width: 1440, height: 1050 });
  if (!canDraw) {
    await page.getByRole('button', { name: 'Remove overlay 1' }).click();
  }
  await page.getByRole('button', { name: 'Generate draft' }).click();
  await page.locator('.review-player video').waitFor({ timeout: 90000 });
  await page.locator('.review-player video').evaluate(async video => { video.currentTime = 1; await video.play(); video.pause(); });
  await page.screenshot({ path: join(evidence, '06-review-desktop.png'), fullPage: true });
  const downloadPromise = page.waitForEvent('download'); await page.getByRole('link', { name: 'Download MP4' }).click();
  const download = await downloadPromise; await download.saveAs(join(evidence, 'browser-render.mp4'));
  assert.ok((await stat(join(evidence, 'browser-render.mp4'))).size > 1000);
  await page.reload(); await page.locator('.clip').nth(1).waitFor();
  await page.locator('.step[data-step="1"]').click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile sound screen must not overflow horizontally.');
  await page.screenshot({ path: join(evidence, '07-sound-mobile.png'), fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS: browser project creation, batch upload, ordering, audio upload, settings, notes, voiceover-fit render, playback, MP4 download, reload persistence and mobile overflow.');
  console.log('Screenshots and the synthetic rendered MP4 are in tmp/editor-qa/ (ignored).');
} finally {
  await browser?.close(); await app.close(); await rm(scratch, { recursive: true, force: true });
}
