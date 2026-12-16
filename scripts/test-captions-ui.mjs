#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { createEditorApp } from '../editor/server.mjs';
import { run } from '../editor/lib/media.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = await mkdtemp(join(tmpdir(), 'editor-browser-'));
const evidence = join(root, 'tmp', 'caption-qa'); await mkdir(evidence, { recursive: true });
const app = await createEditorApp({ dataDir: join(scratch, 'data') });
await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${app.server.address().port}`;
const executablePath = [process.env.EDITOR_BROWSER_PATH, '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p) && spawnSync(p, ['--version'], { stdio: 'ignore' }).status === 0);
let browser;
try {
  await run('ffmpeg',['-v','error','-f','lavfi','-i','color=teal:s=180x320:r=30:d=6',
    '-f','lavfi','-i',"aevalsrc='if(between(t,2,4),0,0.3*sin(2*PI*440*t))':s=48000:d=6",
    '-c:v','libx264','-threads','1','-c:a','aac',join(scratch,'guest.mp4')]);
  browser = await chromium.launch({ executablePath, headless:true, args:['--no-sandbox','--disable-dev-shm-usage'] });
  const page = await browser.newPage({viewport:{width:1300,height:920}});
  await page.addInitScript(()=>{ Element.prototype.requestPointerLock = () => Promise.reject(new Error('Pointer lock disabled')); });
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message);});
  page.setDefaultTimeout(30000);
  await page.goto(base);
  const click = name=>page.getByRole('button',{name}).click();
  await click('Start your first project');
  await page.getByLabel('Project name',{exact:true}).fill('Brand story');
  await click('Create project');
  await page.locator('#video-files').setInputFiles(join(scratch,'guest.mp4'));
  await page.locator('.clip').waitFor();
  await page.locator('.step[data-step="2"]').click();
  await click('Add text overlay');
  await page.getByLabel('Overlay 1 text').fill('WELCOME');
  await click('Headline template');
  await page.locator('.step[data-step="3"]').click();
  await page.locator('#sub-file').setInputFiles({name:'interview.srt',mimeType:'text/plain',
    buffer:Buffer.from('1\n00:00:00,200 --> 00:00:02,000\nNew worlds.\n\n2\n00:00:02,500 --> 00:00:05,000\nReal possibilities.')});
  await page.locator('[data-cue="text"]').first().fill('New worlds for everyone.');
  await page.locator('#cap-preset').selectOption('Grateful Builder');
  const control=key=>page.locator('[data-control="'+key+'"]');
  await control('font').selectOption('archivo');
  await control('position').selectOption('center');
  assert.ok(await control('overlayOffset').isHidden());
  await control('position').selectOption('top');
  await page.locator('#cap-seek').fill('1');
  await page.waitForFunction(()=>document.querySelector('#cap-frame video').readyState>=2);
  const titleRow=()=>page.locator('#cap-frame canvas').evaluate(canvas=>{
    const ctx=canvas.getContext('2d');
    // Left edge of the full-width Headline background, outside the caption safe zone.
    const x=Math.round(canvas.width*.07);
    const pixels=ctx.getImageData(x,0,1,canvas.height).data;
    return Math.floor(pixels.findIndex((value,i)=>i%4===3 && value>128)/4);
  });
  const auto=await titleRow();
  assert.ok(auto>200,'intro below top captions');
  await control('overlayOffset').fill('8');
  assert.ok(Math.abs((await titleRow())-auto-960*.08)<2,'preview applies extra spacing');
  await page.locator('[data-zoom="keywords"]').fill('possibilities');
  await click('Find best moments');
  const pick=page.locator('[data-pick]');
  assert.equal(await pick.count(),1);
  assert.match(await pick.innerText(),/Real possibilities/);
  await pick.locator('input').uncheck();
  await click('Apply selected');
  assert.equal(await page.locator('[data-move]').count(),0);
  await pick.locator('input').check();
  await pick.locator('button').click();
  assert.match(await page.locator('#cap-clock').innerText(),/110%/);
  await click('Apply selected');
  const move=page.locator('[data-move]');
  await move.locator('[data-zoom="peak"]').fill('116');
  await move.locator('[data-zoom="peak"]').blur();
  await page.waitForFunction(()=>document.querySelector('#cap-frame video').style.transform==='scale(1.16)');
  await control('opacity').fill('90');
  await control('background').fill('#350066');
  await page.locator('#logo-file').setInputFiles({name:'mark.svg',mimeType:'image/svg+xml',
    buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="30"><rect width="60" height="30" fill="red" rx="6"/></svg>')});
  await page.waitForFunction(()=>document.querySelector('[data-control="logo.id"]').value);
  await control('logo.position').selectOption('bottom-left');
  await control('card.enabled').check();
  await control('card.logoId').selectOption(await control('logo.id').inputValue());
  await control('card.website').fill('onanother.world');
  await control('card.cta').fill('Discover new worlds');
  await page.locator('#cap-seek').fill('1');
  await page.waitForFunction(()=>document.querySelector('#cap-frame video').readyState>=2);
  await page.screenshot({path:join(evidence,'designer.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(evidence,'phone.png'),fullPage:true});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
  if (!/\bdrawtext\b/.test(await run('ffmpeg',['-hide_banner','-filters']))) {
    // Machines without drawtext can still render the styled track and logo.
    await page.locator('.step[data-step="2"]').click();
    await click('Remove overlay 1');
    await page.locator('.step[data-step="3"]').click();
  }
  await page.locator('[data-cap="render"]').click();
  await page.locator('.review-player video').waitFor({timeout:90000});
  const response=await page.request.get(await page.getByText('Caption file').getAttribute('href').then(path=>base+path));
  assert.match(await response.text(),/New worlds for everyone/);
  await page.waitForFunction(()=>Math.abs(document.querySelector('.review-player video').duration-10)<.1);
  page.once('dialog',dialog=>dialog.accept('Social launch'));
  await click('Rename version');
  await page.getByText('Social launch',{exact:true}).waitFor();
  const download=await page.request.head(base+await page.getByText('Download MP4').getAttribute('href'));
  assert.match(download.headers()['content-disposition'],/Social%20launch-/);
  await page.reload();
  await page.locator('.step[data-step="4"]').click();
  await page.getByText('Social launch',{exact:true}).waitFor();
  page.once('dialog',dialog=>dialog.dismiss());
  await click('Delete version');
  await page.getByText('Social launch',{exact:true}).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await click('Delete version');
  await page.getByText('Your first draft is waiting.').waitFor();
  await page.locator('.step[data-step="3"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-control="logo.id"]').value);
  assert.equal(await control('position').inputValue(),'top');
  assert.equal(await control('overlayOffset').inputValue(),'8');
  assert.equal(await control('font').inputValue(),'archivo');
  assert.equal(await control('background').inputValue(),'#350066');
  assert.equal(await move.locator('[data-zoom="peak"]').inputValue(),'116');
  await click('Remove zoom');
  assert.equal(await move.count(),0);
  await page.locator('[data-cap="zoom"]').first().click();
  assert.equal(await move.locator('[data-zoom="start"]').inputValue(),'0');
  await page.locator('[data-cap="remove"]').first().click();
  assert.equal(await page.locator('[data-cue="text"]').count(),1);
  assert.deepEqual(errors,[]);
  console.log('Caption Designer UI passed');
} finally {
  await browser?.close(); await app.close(); await rm(scratch,{recursive:true,force:true});
}
