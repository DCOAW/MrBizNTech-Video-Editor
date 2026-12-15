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
const evidence = join(root, 'tmp', 'interview-qa'); await mkdir(evidence, { recursive: true });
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
  await page.getByLabel('Project name',{exact:true}).fill('What would you change?');
  await click('Create project');
  await page.locator('#video-files').setInputFiles(join(scratch,'guest.mp4'));
  await click('Set up interview');
  await click('Scan pauses only');
  await page.locator('[data-cut="gap-0"]').waitFor();
  const words=[{start:.1,end:.7,text:'Today.'},{start:1,end:1.5,text:'Um,'},{start:4,end:5,text:'Change.'}];
  await page.locator('#street-file').setInputFiles({name:'words.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({words}))});
  const filler=page.locator('[data-cut="word-1"]');
  await filler.uncheck();
  assert.match(await page.locator('.street-results').innerText(),/1 cuts?/);
  await filler.check();
  await page.getByLabel('Closing call to action').fill('Follow @MrBizNTech');
  await page.locator('.street').screenshot({path:join(evidence,'interview.png')});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
  await click('Render interview');
  await page.getByText('Cover PNG').waitFor({timeout:90000});
  assert.equal(await page.getByText('Caption file').count(),1);
  await page.reload();
  await filler.waitFor();
  assert.ok(await filler.isChecked());
  await click('Turn off');
  await page.getByText('Set up interview').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Street interview UI passed.');
} finally {
  await browser?.close(); await app.close(); await rm(scratch, {recursive:true,force:true});
}
