#!/usr/bin/env node
import {homedir} from 'node:os';
import {openInbox} from './lib/brand-inbox.mjs';
import {planRapid,undoRapid,validateTemplate} from './lib/rapid.mjs';
import {proxyQueue,proxyPath} from './lib/proxies.mjs';
import {digest} from './lib/speech-cache.mjs';
import {masterRecord,analyzeMaster,analysisOptions} from './lib/smart-analysis.mjs';
import {smartState,publicSmart,rememberMaster,generateBatch,findCandidate,createClip,editVariation,prepareVariation,manifest} from './lib/smart-variations.mjs';
import {variationOptions} from './lib/smart-options.mjs';
import {renderVariation} from './lib/smart-render.mjs';
import {createProduction,refreshCopy,switchFormat,variantProject,presetsFromProject,checkpoint,restoreProduction} from './lib/production.mjs';
import {formatsOK,validCover,validateCard} from './lib/production-validation.mjs';
import {suggestions} from './lib/zoom.mjs';
import {cardArt,coverArt} from './lib/production-art.mjs';
import {trajan,headlineFace,captionFace,captionRegular} from './lib/caption-face.mjs';
import { createServer } from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { validateInterview } from './lib/interview.mjs';
import { scanTake } from './lib/interview-scan.mjs';
import { openStudio } from './lib/series-store.mjs';
import { generateCaptions, scanSpeechPauses } from './lib/caption-audio.mjs';
import { validateCaptions } from './lib/captions.mjs';
import { prepare, prepareTimeline, validateEpisode, check } from './lib/series-plan.mjs';
import { checkCanvas, thumbnail } from './lib/series-render.mjs';
import { audioIds, horizontalFlip, defaults, outputDimensions, planOverlay, sortSceneClips, validateSettings } from './lib/plan.mjs';
import { fonts } from './lib/overlay-design.mjs';
import { checkTools, overlayPreview, overlayWidth, probe, renderProject, run } from './lib/media.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const uuid = /^[a-f0-9-]{36}$/;
const types = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.m4v': 'video/mp4',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.srt': 'text/plain; charset=utf-8' };

function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
async function body(req,maxBytes=1_000_000) {
  req.setEncoding('utf8');
  let text = '';
  for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > maxBytes) throw new Error('Request is too large.'); }
  try { return JSON.parse(text || '{}'); } catch { throw new Error('Invalid JSON request.'); }
}
async function atomic(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2)); await rename(temp, file);
}

export function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  let start, end;
  if (!match[1]) { const suffix = Number(match[2]); if (suffix <= 0) return null; start = Math.max(0, size - suffix); end = size - 1; }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start <= end && start < size ? { start, end } : null;
}

async function serveFile(req, res, file, contentType, downloadName) {
  const info = await stat(file);
  const headers = { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (downloadName) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  let range;
  if (req.headers.range) {
    range = parseRange(req.headers.range, info.size);
    if (!range) { res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }); res.end(); return; }
  }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': range ? range.end - range.start + 1 : info.size,
    ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${info.size}` } : {}) });
  if (req.method === 'HEAD') { res.end(); return; }
  await pipeline(createReadStream(file, range ?? {}), res);
}

export async function createEditorApp({ inboxRoot=resolve(process.env.HERK_INBOX || join(homedir(),"HerkEdits","Inbox")), inboxInterval, dataDir = resolve(process.env.EDITOR_DATA_DIR || join(root, '.editor-data')) } = {}) {
  const maxUploadGB = Number(process.env.EDITOR_MAX_UPLOAD_GB || 10);
  if (!Number.isFinite(maxUploadGB) || maxUploadGB <= 0) throw new Error('EDITOR_MAX_UPLOAD_GB must be a positive number.');
  await mkdir(dataDir, { recursive: true });
  const token = randomBytes(32).toString('hex'), locks = new Map(), live = new Map(), queue = [];
  const tools = await checkTools();
  const studio = await openStudio(dataDir, atomic);
  const deleting = new Set(), mediaWork = new Map();
  let analysis;
  const smartScans=new Map();
  let previewsRunning = 0;
  let active = null, pumping = null, closing = false;
  const location = id => { if (!uuid.test(id)) throw new Error('Invalid project id.'); return join(dataDir, id); };
  const proxies=proxyQueue(location);
  const loadProject = async id => {
    const project = JSON.parse(await readFile(join(location(id), 'project.json'), 'utf8'));
    project.jobs.forEach((job, index) => { job.version ??= index + 1; });
    project.nextVersion ??= project.jobs.length + 1;
    return project;
  };
  const mutate = async (id, fn) => {
    check(!deleting.has(id), 'This project is being deleted.');
    const previous = locks.get(id) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(async () => {
      const project = await loadProject(id); await fn(project); project.updatedAt = new Date().toISOString();
      await atomic(join(location(id), 'project.json'), project); return project;
    });
    locks.set(id, next);
    try { return await next; } finally { if (locks.get(id) === next) locks.delete(id); }
  };
  async function deleteProject(id, res) {
    // Claim the project before any await. Uploads and scans can hold files
    // outside mutate(), and batch renders can start from another tab.
    if (deleting.has(id) || locks.has(id) || mediaWork.has(id) || proxies.busy(id)) {
      return json(res, 409, { error: 'This project is busy. Wait for saving, uploads or analysis to finish and try again.' });
    }
    const renderBusy = () => json(res, 409, { error: 'Wait for the render to finish or cancel it in Review before deleting this project.' });
    // Let the worker continue writing job state even during a failed delete attempt.
    if (active?.projectId === id || queue.some(item => item.projectId === id)) return renderBusy();
    deleting.add(id);
    try {
      const dir = location(id);
      check((await lstat(dir)).isDirectory(), 'Invalid project folder.');
      const project = await loadProject(id);
      check(project.id === id, 'The project does not match its folder.');
      if (project.jobs.some(job => ['queued', 'running'].includes(job.status))) return renderBusy();
      // Keep the manifest until media cleanup succeeds so failed removals
      // remain visible and retryable. Never follow asset paths from metadata.
      const options = { recursive: true, maxRetries: 3 };
      for (const entry of await readdir(dir)) {
        if (entry !== 'project.json') await rm(join(dir, entry), { ...options, force: true });
      }
      await rm(dir, options);
      json(res, 200, { deleted: id });
    } finally { deleting.delete(id); }
  }
  const publicProject = ({smart,rapidUndo,...p}) => ({ ...p, canUndoRapid:!!rapidUndo, jobs: p.jobs.map(j => {
    const { snapshot, ...job } = j;
    if(job.plan?.variation){const {hookPlan,hookSnapshot,...variation}=job.plan.variation;job.plan={...job.plan,variation};}
    return { ...job, ...(live.get(j.id) ?? {}) };
  }) });
  const recovered=new Map();
  // Recover immutable episode snapshots in submission order. Ordinary drafts
  // retain the original interrupted-job behavior.
  for (const id of await readdir(dataDir)) {
    if (!uuid.test(id)) continue;
    await mutate(id, p => {
      if(p.inboxReceipt)recovered.set(p.inboxReceipt,id);
      for (const job of p.jobs) if (['queued', 'running'].includes(job.status)) {
      if ((job.plan?.studio||job.plan?.variation) && job.snapshot) {
        Object.assign(job, { status: 'queued', stage: 'Resuming', progress: 0 });
        queue.push({ projectId: id, jobId: job.id, snapshot: job.snapshot, plan: job.plan, createdAt: job.createdAt });
        continue;
      }
      job.status = 'failed'; job.stage = 'Interrupted'; job.error = 'The editor stopped during this render. Generate a new draft to retry.';
    } }).catch(() => {});
  }
  queue.sort((a,b) => a.createdAt.localeCompare(b.createdAt));
  if (queue.length) void pump();

  function applySeries(p,series){
    check(series,'Select a saved series.');
    createProduction(p,series,studio.data.kits.find(k=>k.id===series.kitId),studio.data.presets.find(v=>v.id===series.presetId));
    validateSettings(p.settings);
  }
  async function enqueue(id, batch = false, delivery = null, rapid = null) {
    if (!tools.ffmpeg.ok || !tools.ffprobe.ok) throw new Error('Install FFmpeg and ffprobe, then restart the editor before rendering.');
    const items=[];
    const project = await mutate(id, p => {
      check(!p.jobs.some(j => ['queued','running'].includes(j.status)), 'Wait for this episode’s queued exports or cancel them first.');
      if(rapid)rapid(p);
      if(batch)check(p.episode,'Choose an episode.');
      const variants = delivery?.formats ?? [null];
      if(delivery)check(p.production && formatsOK(variants),'Select one to four production formats.');
      check(queue.length+variants.length<=100,'The render queue is full.');
      for(const aspect of variants){
        const jobId=randomUUID(),createdAt=new Date().toISOString(),version=p.nextVersion++;
        try{
          const edit=aspect?variantProject(p,aspect):rapid?{...p,settings:{...p.settings,quality:'draft'}}:p;
          if(aspect)edit.settings.quality='final';
          const {plan,snapshot}=prepare(edit,studio.data);
          const fileBase=aspect?String(delivery.filename||p.name).slice(0,100).replace(/[^A-Za-z0-9._ -]/g,'-').trim()+'-'+aspect+'-v'+version:undefined;
          p.jobs.push({id:jobId,version,status:'queued',stage:'Queued',progress:0,createdAt,plan,snapshot,format:aspect,fileBase});
          items.push({projectId:id,jobId,plan,snapshot});
        }catch(error){
          if(!batch)throw error;
          p.jobs.push({id:jobId,version,createdAt,status:'failed',stage:'Check settings',error:error.message,progress:0});
        }
      }
    });
    if(items.length){queue.push(...items);void pump();}
    return publicProject(project);
  }
  async function enqueueSmart(id,input){
    check(tools.ffmpeg.ok&&tools.ffprobe.ok,'Install FFmpeg and ffprobe before rendering.');
    const items=[],errors=[];
    const project=await mutate(id,p=>{
      const state=smartState(p);
      if(input.retry){
        const old=p.jobs.find(j=>j.id===input.retry&&j.plan?.variation);
        check(old&&['failed','cancelled'].includes(old.status),'Choose a failed or cancelled variation render.');
        const jobId=randomUUID(),version=p.nextVersion++,createdAt=new Date().toISOString();
        const job={...old,id:jobId,version,createdAt,finishedAt:undefined,error:undefined,output:undefined,status:'queued',stage:'Queued retry',progress:0};
        p.jobs.push(job);items.push({projectId:id,jobId,plan:job.plan,snapshot:job.snapshot});return;
      }
      const ids=input.ids??state.variations.filter(v=>v.status==='approved').map(v=>v.id);
      check(Array.isArray(ids)&&ids.length&&ids.length<=200,'Select variations to render.');
      check(input.preview===undefined||[3,5,10,'hook'].includes(input.preview),'Choose hook-only or a 3, 5 or 10 second preview.');
      const formats=input.formats;
      check(formatsOK(formats)&&['draft','final'].includes(input.quality),'Choose output formats and resolution.');
      check(queue.length+ids.length*formats.length<=100,'The render queue supports up to 100 pending exports.');
      for(const vid of new Set(ids))for(const aspect of formats){
        const v=state.variations.find(v=>v.id===vid);
        try{
          check(v,'Variation no longer exists.');
          check(input.preview||v.status==='approved','Approve this variation before exporting.');
          const {plan,snapshot,fileBase}=prepareVariation(state.masters[v.masterId],v,aspect,input.quality,input.preview??null);
          const jobId=randomUUID(),version=p.nextVersion++,createdAt=new Date().toISOString();
          const label=fileBase+'_'+({vertical:'9x16',landscape:'16x9',portrait:'4x5',square:'1x1'}[aspect])+'_r'+v.revision+(input.preview?'_preview':'');
          p.jobs.push({id:jobId,version,createdAt,status:'queued',stage:'Queued',progress:0,plan,snapshot,format:aspect,fileBase:label});
          items.push({projectId:id,jobId,plan,snapshot});
        }catch(e){errors.push({id:vid,aspect,error:e.message});}
      }
    });
    if(items.length){queue.push(...items);void pump();}
    return {jobs:publicProject(project).jobs.filter(j=>items.some(i=>i.jobId===j.id)),errors};
  }
  function scanStatus(id){
    const scan=smartScans.get(id);
    return scan?{status:scan.status,stage:scan.stage,error:scan.error}:null;
  }
  function startSmartScan(id,master,options){
    check(!analysis,'Another analysis is in progress. Cancel or wait for it first.');
    const controller=analysis=new AbortController(),scan={controller,status:'running',stage:'Analyzing footage and speech'};
    smartScans.set(id,scan);mediaWork.set(id,(mediaWork.get(id)||0)+1);
    scan.task=(async()=>{
      try{
        const result=await analyzeMaster(master,location(id),options,controller.signal);
        await mutate(id,p=>{
          const state=smartState(p);rememberMaster(state,master);
          state.analyses=state.analyses.filter(a=>a.id!==result.id);
          state.analyses.push(result);
        });
        Object.assign(scan,{status:'completed',stage:'Ready to review'});
      }catch(e){Object.assign(scan,{status:controller.signal.aborted?'cancelled':'failed',stage:'Analysis stopped',error:e.message});}
      finally{
        if(analysis===controller)analysis=null;
        const count=mediaWork.get(id)-1;if(count)mediaWork.set(id,count);else mediaWork.delete(id);
      }
    })();
    return scanStatus(id);
  }
  async function pump() {
    if (pumping) return;
    pumping = (async () => {
      while (queue.length && !closing) {
        const { projectId, jobId, snapshot, plan } = queue.shift();
        const controller = new AbortController(); active = { projectId, jobId, controller };
        try {
          await mutate(projectId, p => Object.assign(p.jobs.find(j => j.id === jobId), { status: 'running', stage: 'Starting render', progress: 0.02 }));
          const render=plan.variation?renderVariation:renderProject;
          const output = await render({ project: snapshot, plan, projectDir: location(projectId), jobId, signal: controller.signal,
            onUpdate: patch => live.set(jobId, { ...patch, status: 'running' }) });
          await mutate(projectId, p => Object.assign(p.jobs.find(j => j.id === jobId), { status: 'completed', stage: 'Ready to review', progress: 1, output, finishedAt: new Date().toISOString() }));
        } catch (error) {
          if (closing && (plan.studio||plan.variation) && controller.signal.aborted) {
            await mutate(projectId, p => Object.assign(p.jobs.find(j => j.id === jobId), { status: 'queued', stage: 'Paused' }));
            continue;
          }
          await mutate(projectId, p => Object.assign(p.jobs.find(j => j.id === jobId), {
            status: controller.signal.aborted ? 'cancelled' : 'failed', stage: controller.signal.aborted ? 'Cancelled' : 'Render failed', error: error.message, finishedAt: new Date().toISOString(),
          })).catch(() => {});
        } finally { live.delete(jobId); active = null; }
      }
    })();
    try { await pumping; } finally { pumping = null; if (queue.length && !closing) void pump(); }
  }
  async function ingest(id,req,role,name,incoming){
    const ext = extname(name).toLowerCase();
    const isVideo = role === 'video' || role === 'broll';
    if (!['video', 'broll', 'music', 'voiceover', 'captions'].includes(role) || !types[ext] || name.length > 240) throw new Error('Choose a supported video, audio or SRT file.');
    if (role === 'captions' ? ext !== '.srt' : (isVideo ? !['.mp4', '.mov', '.mkv', '.webm', '.m4v'].includes(ext) : !['.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.mp4', '.mov', '.webm'].includes(ext))) throw new Error('That file type does not match this upload slot.');
    if(!incoming)await loadProject(id);
    const max = role === 'captions' ? 2_000_000 : maxUploadGB * 1024 ** 3;
    if (Number(req.headers?.['content-length']) > max) throw new Error('That file exceeds the upload limit.');
    const assetId = randomUUID(), storageName = assetId + ext, file = join(location(id), 'media', storageName), temp = file + '.upload';
    let bytes = 0;
    try {
      const limiter = new Transform({ transform(chunk, encoding, callback) { bytes += chunk.length; callback(bytes > max ? new Error('File exceeds the upload limit.') : null, chunk); } });
      await pipeline(req, limiter, createWriteStream(temp, { flags: 'wx' }));
      if (!bytes) throw new Error('The uploaded file is empty.');
      let meta = {};
      if (role === 'captions') {
        const text = await readFile(temp, 'utf8');
        if (!/\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(text)) throw new Error('Use an SRT file with valid subtitle timestamps.');
      } else {
        meta = await probe(temp, role === 'broll');
        if (isVideo && !meta.hasVideo) throw new Error('This file has no video stream.');
        if (!isVideo && !meta.hasAudio) throw new Error('This file has no audio stream.');
      }
      if(incoming)check(await digest(temp)===incoming.hash&&await incoming.stable(),'Transfer changed. Waiting for a stable file.');
      await rename(temp, file);
      if (isVideo) await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file,pipe', '-ss', String(Math.min(meta.duration / 3, 1)), '-i', file, '-frames:v', '1', '-vf', 'scale=320:-2', '-threads', '1', join(location(id), 'thumbs', assetId + '.jpg')], { timeout: 30000 }).catch(() => {});
      const attach = p => {
        if (p.assets.length >= 200) throw new Error('This project already has 200 source files. Start another project.');
        if (role === 'video' && p.clips.length >= 40) throw new Error('This draft already has 40 clips. Start another project or remove a clip from the sequence.');
        p.assets.push({ id: assetId, name, role, storageName, bytes, createdAt: new Date().toISOString(), ...meta });
        if (role === 'video') p.clips.push({ assetId, inSeconds: 0, outSeconds: meta.duration });
        else if (role === 'broll') {
          const cuts = p.settings.broll ??= [];
          if (cuts.length >= 40) throw new Error('Remove a B-roll placement before adding another.');
          if (meta.duration < 0.1) throw new Error('B-roll must be at least 0.1 seconds long.');
          cuts.push({ assetId, sourceStart: 0, start: null, duration: Math.min(3, Math.floor(meta.duration * 1000) / 1000) });
        } else if (role === 'captions') p.settings.captionsAssetId = assetId;
        else {
          const kind = role === 'voiceover' ? 'voice' : 'music';
          const ids = audioIds(p.settings, kind);
          if (ids.length >= 40) throw new Error('This audio sequence already has 40 files.');
          p.settings[kind + 'Sequence'] = [...ids, assetId];
          p.settings[kind + 'AssetId'] = ids[0] ?? assetId;
        }
        if (role === 'video') p.clips = sortSceneClips(p.clips, p.assets);
      };
      if(incoming){attach(incoming.project);return incoming.project;}
      const project=await mutate(id,attach);
      if(isVideo && Math.max(meta.displayWidth,meta.displayHeight)>960)proxies.schedule(id,project.assets.find(a=>a.id===assetId));
      return project;
    } catch (error) { await rm(temp, { force: true }); await rm(file, { force: true }); await rm(join(location(id), 'thumbs', assetId + '.jpg'), { force: true }); throw error; }
  }
  let stage='';
  async function runRapid(id,t){
    check(!closing&&!analysis,'Another analysis is running. Retry when it finishes.');
    validateTemplate(t,studio.data);
    const controller=analysis=new AbortController();
    const signal=controller.signal;
    mediaWork.set(id,(mediaWork.get(id)||0)+1);
    try{
      stage='Preparing preview files';
      const p=await loadProject(id);
      const ids=new Set([...p.clips,...(p.settings.broll??[])].map(c=>c.assetId));
      const videos=p.assets.filter(a=>ids.has(a.id));
      await Promise.all(videos.map(a=>proxies.schedule(id,a)));
      signal.throwIfAborted();
      let number=1;
      if(t.campaignId&&!p.episode)for(const other of await readdir(dataDir)){
        if(!uuid.test(other))continue;
        const e=(await loadProject(other).catch(()=>null))?.episode;
        if(e?.campaignId===t.campaignId)number=Math.max(number,e.number+1);
      }
      const apply=await planRapid(p,t,studio.data,location(id),signal,applySeries,number,msg=>{stage=msg;});
      signal.throwIfAborted();
      return await enqueue(id,false,null,target=>{
        apply(target);
        target.rapidTemplate=t.id;
        target.rapidWarnings=videos.map(a=>proxies.warning(a)).filter(Boolean);
      });
    }finally{
      stage='';analysis=null;
      const remaining=mediaWork.get(id)-1;
      if(remaining)mediaWork.set(id,remaining);else mediaWork.delete(id);
    }
  }
  async function importVideo(t,name,stream,hash,receipt,stable){
    const id=randomUUID(),now=new Date().toISOString();
    const project={id,name:name.replace(/\.[^.]+$/,'').trim().slice(0,100)||'Recording',createdAt:now,updatedAt:now,
      assets:[],clips:[],jobs:[],settings:{...defaults,aspect:t.aspect},rapidTemplate:t.id,inboxReceipt:receipt};
    await mkdir(location(id));
    try{
      await mkdir(join(location(id),'media'));await mkdir(join(location(id),'thumbs'));
      await ingest(id,stream,'video',name,{hash,stable,project});
      await atomic(join(location(id),'project.json'),project);
      proxies.schedule(id,project.assets[0]);
      return project;
    }catch(e){await rm(location(id),{recursive:true,force:true});throw e;}
  }
  const inbox=await openInbox({root:inboxRoot,dataDir,recovered,atomic,store:()=>studio.data,importVideo,runRapid,
    interval:inboxInterval,maxBytes:maxUploadGB*1024**3,available:()=>!closing&&!analysis});
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    let mediaProject;
    try {
      const host = req.headers.host || '';
      const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
      const codespace = process.env.CODESPACE_NAME ? `${process.env.CODESPACE_NAME}-${server.address()?.port}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}` : null;
      if (!local && host !== codespace) { json(res, 403, { error: 'Use the local editor URL or your private Codespaces port.' }); return; }
      const url = new URL(req.url, `http://${host}`), pathname = url.pathname;
      if (!['GET', 'HEAD'].includes(req.method)) {
        const provided = req.headers['x-editor-token'];
        if (typeof provided !== 'string' || provided.length !== token.length || !timingSafeEqual(Buffer.from(provided), Buffer.from(token))) { json(res, 403, { error: 'Refresh the editor page before saving.' }); return; }
        if (req.headers.origin) {
          const origin = new URL(req.headers.origin);
          if (!([`http://${host}`, `https://${host}`].includes(origin.origin) || (codespace && origin.origin === `https://${codespace}`))) { json(res, 403, { error: 'Cross-origin requests are not allowed.' }); return; }
        }
      }
      if (req.method === 'GET' && pathname === '/api/status') { json(res, 200, { token, tools, maxUploadBytes: maxUploadGB * 1024 ** 3 }); return; }
      if(pathname==='/api/rapid'){
        if(req.method==='GET'){json(res,200,{...inbox.view(),stage});return;}
        if(req.method==='POST'){json(res,200,await inbox.update(await body(req)));return;}
      }
      if(pathname==='/api/smart/library'&&req.method==='GET'){
        const rows=[];
        for(const id of await readdir(dataDir))if(uuid.test(id)){
          try{const p=await loadProject(id);rows.push(...(p.smart?.library??[]).map(v=>({...v,projectName:p.name})));}catch{}
        }
        json(res,200,{items:rows});return;
      }
      if (pathname === '/api/series' && req.method === 'GET') { json(res, 200, {...studio.data,faces:{headline:trajan?'Trajan Pro':'EB Garamond Bold',caption:captionFace.endsWith('Arimo-Bold.ttf')?'Arimo Bold':'Arial Bold'}}); return; }
      if (pathname === '/api/series/batch' && req.method === 'POST') {
        const { ids } = await body(req);
        check(Array.isArray(ids) && ids.length && ids.length <= 100 && ids.every(id => typeof id === 'string' && uuid.test(id)), 'Choose up to 100 episodes.');
        const results = [];
        for (const id of new Set(ids)) {
          try {
            const job = (await enqueue(id, true)).jobs.at(-1);
            results.push({ id, jobId: job.id, error: job.error });
          } catch (error) { results.push({ id, error: error.message }); }
        }
        json(res, 202, results); return;
      }
      if (pathname === '/api/series/assets' && req.method === 'POST') {
        json(res, 201, await studio.upload(req, url.searchParams)); return;
      }
      const shared = /^\/api\/series\/assets\/([a-f0-9-]{36})$/.exec(pathname);
      if (shared && ['GET','HEAD'].includes(req.method)) {
        const a = studio.data.assets.find(a => a.id === shared[1]);
        check(a, 'Asset not found.');
        await serveFile(req, res, join(studio.dir, a.id), ['logos','backgrounds'].includes(a.type) ? 'image/png' : types[extname(a.name).toLowerCase()]); return;
      }
      if (['/api/series/kits','/api/series/campaigns','/api/series/layouts','/api/series/brand-groups','/api/series/presets','/api/series/hook-presets','/api/series/sound-license'].includes(pathname) && req.method === 'POST') {
        json(res, 200, await studio.save(pathname.split('/').at(-1), await body(req))); return;
      }
      if (pathname === '/api/overlay-preview' && req.method === 'POST') {
        const { text, design, aspect, quality, duration = 1, animate = false } = await body(req);
        if (typeof animate !== 'boolean') throw new Error('Invalid motion preview option.');
        const settings = validateSettings({ aspect, quality, overlays: [{ text, design, start: 0, end: duration }] });
        if (previewsRunning >= 4) { json(res, 429, { error: 'Preview is busy. Try again in a moment.' }); return; }
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        previewsRunning++;
        try {
          const [width, height] = outputDimensions(settings);
          const preview = await overlayPreview(planOverlay(settings.overlays[0]), width, height, controller.signal, animate);
          res.writeHead(200, { 'Content-Type': animate ? 'video/mp4' : 'image/png', 'Cache-Control': 'no-store' });
          res.end(preview);
        } finally { previewsRunning--; }
        return;
      }
      if (pathname === '/api/projects' && req.method === 'GET') {
        const projects = [];
        for (const id of await readdir(dataDir)) if (uuid.test(id)) {
          try { const p = publicProject(await loadProject(id)); const latest = p.jobs.at(-1);
            const episode = p.episode && { number: p.episode.number, title: p.episode.title, campaignId: p.episode.campaignId };
            projects.push({ id: p.id, name: p.name, updatedAt: p.updatedAt, clips: p.clips.length, uploads: p.assets.length, drafts: p.jobs.length, episode,
              latestJob: latest ? { ...latest, plan: latest.plan?.studio ? undefined : latest.plan } : null }); } catch {}
        }
        projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); json(res, 200, { projects }); return;
      }
      if (pathname === '/api/projects' && req.method === 'POST') {
        const input = await body(req), name = String(input.name ?? '').trim();
        if (!name || name.length > 100) throw new Error('Use a project name between 1 and 100 characters.');
        const id = randomUUID(), now = new Date().toISOString();
        const project = { id, name, createdAt: now, updatedAt: now, assets: [], clips: [], settings: { ...defaults }, jobs: [] };
        await mkdir(join(location(id), 'media'), { recursive: true }); await mkdir(join(location(id), 'thumbs'));
        await atomic(join(location(id), 'project.json'), project); json(res, 201, publicProject(project)); return;
      }
      const route = /^\/api\/projects\/([a-f0-9-]{36})(?:\/(.*))?$/.exec(pathname);
      if (route) {
        const [, id, action = ''] = route;
        if (!action && req.method === 'DELETE') { await deleteProject(id, res); return; }
        if (deleting.has(id)) { json(res, 409, { error: 'This project is being deleted.' }); return; }
        if (req.method === 'POST' && (action === 'assets' || action === 'interview-scan' || action === 'scan-section-pauses' || action === 'auto-captions')) {
          mediaProject = id;
          mediaWork.set(id, (mediaWork.get(id) || 0) + 1);
        }
        if(action==='rapid'&&req.method==='POST'){
          const input=await body(req);
          if(input.op==='undo'){json(res,200,publicProject(await mutate(id,undoRapid)));return;}
          check(input.op==='draft'||input.op===undefined,'Unknown Rapid Edit operation.');
          const t=inbox.find(input.id);
          check(t,'Choose an available recording template.');
          json(res,202,await runRapid(id,t));return;
        }
        if(action==='smart' && req.method==='GET'){
          const p=await loadProject(id),master=masterRecord(p,studio.data),state=publicSmart(p);
          const campaign=studio.data.campaigns.find(c=>c.id===p.episode?.campaignId),kit=studio.data.kits.find(k=>k.id===campaign?.kitId);
          const preferences=variationOptions({...kit?.hookPrefs,...campaign?.hookPrefs,...p.episode?.hookPrefs,...state.preferences});
          const jobs=publicProject(p).jobs.filter(j=>j.plan?.variation).map(j=>({id:j.id,status:j.status,stage:j.stage,progress:j.progress,error:j.error,output:j.output,version:j.version,format:j.format,variationId:j.plan.variation.id,revision:j.plan.variation.revision,preview:j.plan.variation.preview,duration:j.plan.exportDuration,warnings:j.plan.variation.warnings}));
          json(res,200,{...state,masterId:master.id,project:{id:p.id,name:p.name,assets:p.assets.filter(a=>['video','broll'].includes(a.role)),episode:p.episode,aspect:p.settings.aspect},preferences,jobs,scan:scanStatus(id),
            presets:studio.data.hookPresets??[],sounds:studio.data.assets.filter(a=>a.type==='sounds'),providers:{openai:Boolean(process.env.OPENAI_API_KEY&&process.env.HERK_OPENAI_MODEL),gemini:Boolean(process.env.GEMINI_API_KEY&&process.env.HERK_GEMINI_MODEL)}});return;
        }
        if(action==='smart-manifest'&&req.method==='GET'){
          const p=await loadProject(id),state=smartState(p),rows=manifest(state);
          // No provider credentials or source filesystem paths are exported.
          const output={version:1,projectId:id,variations:rows,analyses:state.analyses.map(a=>({id:a.id,masterId:a.masterId,provider:a.provider,options:a.options})),exports:p.jobs.filter(j=>j.plan?.variation).map(j=>({id:j.id,variationId:j.plan.variation.id,revision:j.plan.variation.revision,masterId:j.plan.variation.masterId,format:j.format,quality:j.plan.settings.quality,status:j.status,fileBase:j.fileBase}))};
          res.setHeader('Content-Disposition','attachment; filename="variation-manifest.json"');json(res,200,output);return;
        }
        if(action==='smart'&&req.method==='POST'){
          const input=await body(req,2_000_000);
          if(input.op==='analyze'){
            const p=await loadProject(id),master=masterRecord(p,studio.data),options=analysisOptions(input.options);
            json(res,202,startSmartScan(id,master,options));return;
          }
          if(input.op==='cancel-analysis'){smartScans.get(id)?.controller.abort();json(res,200,{ok:true});return;}
          if(input.op==='render'){json(res,202,await enqueueSmart(id,input));return;}
          if(input.op==='save-defaults'&&input.scope!=='project'){
            const p=await loadProject(id),campaign=studio.data.campaigns.find(c=>c.id===p.episode?.campaignId);
            check(campaign,'Choose a series episode first.');
            const options=variationOptions(input.options);
            if(input.scope==='series')await studio.save('campaigns',{...campaign,hookPrefs:options});
            else if(input.scope==='kit'){
              const kit=studio.data.kits.find(k=>k.id===campaign.kitId);await studio.save('kits',{...kit,hookPrefs:options});
            }else throw Error('Choose project, series or kit defaults.');
            json(res,200,{ok:true});return;
          }
          const project=await mutate(id,p=>{
            const state=smartState(p);
            check(state.version===1,'This Smart Clipper data requires a newer editor.');
            if(input.op==='generate'){
              const master=state.masters[input.masterId];check(master,'Analyze the selected master first.');
              generateBatch(state,master,input);return;
            }
            if(input.op==='clip'){createClip(state,input.id,input.options);return;}
            if(input.op==='library'){
              const c=findCandidate(state,input.id),previous=state.library.find(v=>v.id===input.id);
              if(input.remove){state.library=state.library.filter(v=>v.id!==input.id);return;}
              const rating=input.rating??previous?.rating??0,tags=input.tags??previous?.tags??'';
              check(Number.isInteger(rating)&&rating>=0&&rating<=5&&typeof tags==='string'&&tags.length<=300,'Check library rating and tags.');
              const row={...c.item,projectId:id,seriesId:p.episode?.campaignId,episode:p.episode?.number,kitId:p.production?.kitId,analysisId:c.analysisId,rating,tags,favorite:Boolean(input.favorite??previous?.favorite),savedAt:previous?.savedAt??new Date().toISOString(),usage:previous?.usage??0};
              if(previous)Object.assign(previous,row);else state.library.push(row);return;
            }
            if(input.op==='save-defaults'){state.preferences=variationOptions(input.options);return;}
            const ids=input.ids??[input.id];check(Array.isArray(ids)&&ids.length&&ids.length<=200,'Choose variation IDs.');
            for(const vid of new Set(ids)){
              const v=state.variations.find(v=>v.id===vid);
              check(v,'Variation is missing.');
              if(input.revision!==undefined&&input.op!=='restore')check(input.revision===v.revision,'Variation changed in another window. Reload first.');
              editVariation(state,vid,input.op,input,input.op==='sync'?masterRecord(p,studio.data):null);
            }
          });
          json(res,200,publicSmart(project));return;
        }
        if (!action && req.method === 'GET') { json(res, 200, publicProject(await loadProject(id))); return; }
        if (!action && req.method === 'PATCH') {
          const input = await body(req,8_000_000);
          const project = await mutate(id, p => {
            if(input.productionRevision!==undefined)check(input.productionRevision===p.production?.revision,'This episode changed in another window. Reload before editing.');
            if(input.episodeDelivery){
              const {aspect,quality}=input.episodeDelivery;
              check(formatsOK([aspect])&&['draft','final'].includes(quality),'Choose a valid episode delivery format and resolution.');
              if(p.production&&aspect!==p.production.active)switchFormat(p,aspect);
              if(p.settings.layout&&p.settings.aspect!==aspect)p.settings.layout.custom=null;
              Object.assign(p.settings,{aspect,quality});
            }
            if (input.settings) {
              if(p.production && p.production.active!==input.settings.aspect){
                if(input.captionTrack)Object.assign(input.captionTrack,{placement:p.production.variants[input.settings.aspect]?.placement,box:p.production.variants[input.settings.aspect]?.box});
                switchFormat(p,input.settings.aspect);
                input.settings={...input.settings,layout:p.settings.layout,branded:p.settings.branded};
              }
              p.settings = validateSettings(input.settings);
              for (const cut of p.settings.broll) {
                if (!p.assets.some(a => a.id === cut.assetId && a.role === 'broll')) throw new Error('Choose an uploaded B-roll source.');
              }
            }
            if (input.captionTrack !== undefined) p.captionTrack = validateCaptions(input.captionTrack, studio.data.assets);
            if (input.interview !== undefined) p.interview = validateInterview(input.interview,p.assets);
            if (input.episode !== undefined) {
              validateEpisode(input.episode, studio.data);
              const previous=p.episode;
              p.episode = input.episode;
              const series=studio.data.campaigns.find(c=>c.id===p.episode.campaignId);
              if(!previous&&input.applySeriesDefaults&&series.presetId)applySeries(p,series);
              if(previous)refreshCopy(p,previous);
              if(p.production&&input.importEpisodeCues){
                p.captionTrack.cues=p.episode.cues.map(c=>({...c,id:randomUUID()}));
                validateCaptions(p.captionTrack,studio.data.assets);
              }
            }
            if (input.name !== undefined) { if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100) throw new Error('Invalid project name.'); p.name = input.name.trim(); }
            if (input.clips !== undefined) {
              if (!Array.isArray(input.clips) || input.clips.length > 40) throw new Error('Select at most 40 video clips.');
              p.clips = input.clips.map(c => {
                const asset = p.assets.find(a => a.id === c.assetId && a.role === 'video');
                if (!asset || !Number.isFinite(c.inSeconds) || !Number.isFinite(c.outSeconds) || c.inSeconds < 0 || c.outSeconds > asset.duration + 0.05 || c.outSeconds - c.inSeconds < 0.25) throw new Error('Each clip needs a valid file and in/out times at least 0.25 seconds apart.');
                return { assetId: c.assetId, flipHorizontal: horizontalFlip(c.flipHorizontal), inSeconds: c.inSeconds, outSeconds: c.outSeconds };
              });
            }
          }); json(res, 200, publicProject(project)); return;
        }
        if (action === 'caption-timeline' && req.method === 'POST') {
          const {plan} = prepareTimeline(await loadProject(id),studio.data);
          const {duration,segments,broll,interview,studio:info} = plan;
          const overlays = plan.overlays.map(item=>({...item,longest:overlayWidth(item)}));
          const graphics = info && {brand:info.brand, scenes:info.scenes, episode:{
            number:info.episode.number,speaker:info.episode.speaker,role:info.episode.role,cta:info.episode.cta,style:info.episode.style, keywords:info.episode.keywords, partnerLogos:info.episode.partnerLogos
          }};
          json(res,200,{duration,segments,broll,transitionSeconds:plan.transitionSeconds,interview,overlays,graphics,cues:info?.episode.cues ?? []}); return;
        }
        if (['auto-captions','scan-section-pauses'].includes(action) && req.method === 'POST') {
          const {source,words} = await body(req);
          const pauses = action === 'scan-section-pauses';
          check(['camera','voice'].includes(source) && (pauses || Number.isInteger(words) && words>=1 && words<=12),'Choose an audio source and 1–12 words.');
          const edit=prepareTimeline(await loadProject(id),studio.data);
          check(!analysis,'Another transcription or scan is in progress.');
          const controller=analysis=new AbortController();
          res.once('close',()=>controller.abort());
          try {
            const result = pauses ? await scanSpeechPauses(edit,location(id),source==='voice',controller.signal)
              : {cues:await generateCaptions(edit,location(id),source==='voice',words,controller.signal)};
            json(res,200,result);
          } finally { analysis=null; }
          return;
        }
        if (action === 'interview-scan' && req.method === 'POST') {
          const {assetId,transcribe} = await body(req);
          const p = await loadProject(id);
          const a = p.assets.find(a => a.id === assetId && a.role === 'video' && a.hasAudio);
          check(a && a.duration <= 600 && typeof transcribe === 'boolean','Use a camera take with sound up to ten minutes.');
          check(!analysis,'An interview scan is already running.');
          const controller = analysis = new AbortController();
          res.once('close', () => controller.abort());
          try {
            const result = await scanTake(join(location(id),'media',a.storageName),a.duration,transcribe,controller.signal,location(id));
            json(res,200,result);
          } finally { analysis = null; }
          return;
        }
        if (action === 'assets' && req.method === 'POST') {
          const role = url.searchParams.get('role'), name = url.searchParams.get('name') || '';
          json(res,201,publicProject(await ingest(id,req,role,name)));return;
        }
        const media = /^assets\/([a-f0-9-]{36})(?:\/(thumbnail))?$/.exec(action);
        if (media && ['GET', 'HEAD'].includes(req.method)) {
          const project = await loadProject(id), asset = project.assets.find(a => a.id === media[1]);
          if (!asset) { json(res, 404, { error: 'Source file not found.' }); return; }
          if(!media[2]&&url.searchParams.has('preview')&&!url.searchParams.has('download')&&['video','broll'].includes(asset.role)){
            const proxy=proxyPath(location(id),asset.id);
            if(await stat(proxy).catch(()=>null)){await serveFile(req,res,proxy,'video/mp4');return;}
            // Keep byte range requests on the same original while its proxy finishes.
            res.writeHead(307,{'Location':pathname,'Cache-Control':'no-store'});res.end();return;
          }
          await serveFile(req, res, media[2] ? join(location(id), 'thumbs', asset.id + '.jpg') : join(location(id), 'media', asset.storageName), media[2] ? 'image/jpeg' : types[extname(asset.storageName)], url.searchParams.has('download') ? asset.name : undefined); return;
        }
        if(action==='production' && req.method==='POST'){
          const input=await body(req);
          if(input.op==='batch'){json(res,202,await enqueue(id,false,input));return;}
          if(input.op==='preset'){
            const p=await loadProject(id);
            check(p.production,'Apply a series preset first.');
            json(res,201,await studio.save('presets',presetsFromProject(p,input.name)));return;
          }
          const project=await mutate(id,p=>{
            if(input.op==='undo'||input.op==='redo'){restoreProduction(p,input.op==='redo');return;}
            check(p.episode,'Save the episode first.');
            if(input.op==='apply'){checkpoint(p);applySeries(p,studio.data.campaigns.find(c=>c.id===p.episode.campaignId));return;}
            check(p.production,'Apply a series preset first.');
            if(input.op==='motion'){
              const {plan}=prepareTimeline(p,studio.data);
              const z=p.settings.zoom, additions=suggestions(p.captionTrack?.cues.length?p.captionTrack.cues:p.episode.cues,z,plan);
              check(additions.length,'No additional motion fits the current speech and cut windows.');
              checkpoint(p);z.events.push(...additions.map(s=>s.move));return;
            }
            if(input.op==='switch'){switchFormat(p,input.aspect);return;}
            check(input.op==='save','Unknown production action.');
            check(input.revision===(p.production.revision??0),'Production settings changed. Reload before saving.');
            checkpoint(p);
            p.production.cover=validCover(input.cover);
            check(formatsOK(input.formats),'Select at least one export format.');
            p.production.exports=input.formats;
            p.production.filename=String(input.filename??'').slice(0,100);
            p.settings.introCard=validateCard(input.intro);
            p.settings.endCard=validateCard(input.outro);
            for(const card of [input.intro,input.outro]){
              for(const [key,type] of [['logoId','logos'],['backgroundId','backgrounds']]){
                check(!card[key]||studio.data.assets.some(a=>a.id===card[key]&&a.type===type),'A card asset is missing from this workspace.');
              }
            }
            p.production.revision=(p.production.revision??0)+1;
          });
          json(res,200,publicProject(project));return;
        }
        if(['cover','production-card'].includes(action)&&req.method==='GET'){
          check(previewsRunning<4,'Preview is busy. Try again shortly.');
          const p=await loadProject(id),q=url.searchParams,aspect=q.get('aspect')||p.settings.aspect,kind=q.get('kind')==='jpeg'?'jpeg':'png';
          check(p.production && formatsOK([aspect]),'Choose a production episode and format.');
          previewsRunning++;
          try{
            let bytes;
            if(action==='cover')bytes=await coverArt(p,aspect,kind,q.has('guides')&&!q.has('download'),join(location(id),'media'),studio.dir,studio.data.assets);
            else{
              const card=p.settings[q.get('which')==='intro'?'introCard':'endCard'];
              const [w,h]=outputDimensions({aspect,quality:'draft'});
              bytes=await cardArt(card,w,h,card.logoId&&join(studio.dir,card.logoId),card.backgroundId&&join(studio.dir,card.backgroundId));
            }
            res.writeHead(200,{'Content-Type':'image/'+(action==='cover'?kind:'png'),'Cache-Control':'no-store',...(q.has('download')?{'Content-Disposition':'attachment; filename="cover-'+aspect+'.'+kind+'"'}:{})});res.end(bytes);
          }finally{previewsRunning--;}
          return;
        }
        if (action === 'thumbnail' && req.method === 'GET') {
          const p = await loadProject(id);
          check(p.episode, 'Choose an episode.');
          const info = validateEpisode(p.episode, studio.data);
          const [w,h] = outputDimensions({ ...p.settings, quality: 'final' });
          const png = await thumbnail(info, p.settings.aspect, w, h, assetId => join(studio.dir, assetId));
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); res.end(png); return;
        }
        if (action === 'plan' && req.method === 'POST') { json(res, 200, prepare(await loadProject(id), studio.data).plan); return; }
        if (action === 'jobs' && req.method === 'POST') {
          json(res, 202, await enqueue(id)); return;
        }
        const versionRoute = /^jobs\/([a-f0-9-]{36})$/.exec(action);
        if (versionRoute && ['PATCH','DELETE'].includes(req.method)) {
          const name = req.method === 'PATCH' ? (await body(req)).name : null;
          const project = await mutate(id, async p => {
            const index = p.jobs.findIndex(j => j.id === versionRoute[1]);
            check(index >= 0, 'This version no longer exists.');
            const job = p.jobs[index];
            if (req.method === 'PATCH') {
              check(typeof name === 'string' && name.trim() && name.trim().length <= 80,
                'Enter a version name of 1–80 characters.');
              job.name = name.trim();
            } else {
              check(!['queued','running'].includes(job.status) && active?.jobId !== job.id,
                'Finish or cancel this render before deleting its version.');
              await rm(join(location(id),'jobs',job.id), {recursive:true,force:true,maxRetries:3});
              p.jobs.splice(index,1);
            }
          });
          json(res,200,publicProject(project)); return;
        }
        const jobRoute = /^jobs\/([a-f0-9-]{36})\/(video|plan|captions|cancel|thumbnail)$/.exec(action);
        if (jobRoute) {
          const project = await loadProject(id), job = project.jobs.find(j => j.id === jobRoute[1]);
          if (!job) { json(res, 404, { error: 'Draft not found.' }); return; }
          if (jobRoute[2] === 'cancel' && req.method === 'POST') {
            const index = queue.findIndex(x => x.jobId === job.id);
            if (index >= 0) { queue.splice(index, 1); await mutate(id, p => Object.assign(p.jobs.find(j => j.id === job.id), { status: 'cancelled', stage: 'Cancelled' })); }
            else if (active?.jobId === job.id) active.controller.abort();
            json(res, 200, { ok: true }); return;
          }
          if (['GET', 'HEAD'].includes(req.method) && job.status === 'completed') {
            if (jobRoute[2] === 'video') {
              const label = job.name?.replace(/[^\p{L}\p{N} _-]/gu,'-') || project.name;
              const ext=job.output?.extension==='mov'?'mov':'mp4';
              await serveFile(req,res,join(location(id),'jobs',job.id,'draft.'+ext),ext==='mov'?'video/quicktime':'video/mp4',
                url.searchParams.has('download') ? (job.fileBase||label+'-'+job.id.slice(0,8))+'.'+ext : undefined);
            }
            else if (jobRoute[2] === 'plan') json(res, 200, job.plan);
            else if (jobRoute[2] === 'thumbnail') {
              check(job.plan.studio||job.plan.variation,'No thumbnail for this draft.');
              await serveFile(req,res,join(location(id),'jobs',job.id,'thumbnail.png'),'image/png','cover.png');
            }
            else if (job.plan.variation?job.output?.captions:job.plan.captionsAssetId || job.plan.interview?.captions || job.plan.captionTrack?.enabled) await serveFile(req, res, join(location(id), 'jobs', job.id, 'captions.srt'), 'text/plain', 'captions.srt');
            else json(res, 404, { error: 'No captions were supplied for this draft.' });
            return;
          }
        }
      }
      if(pathname==='/fonts/caption-regular.ttf'&&['GET','HEAD'].includes(req.method)){await serveFile(req,res,captionRegular,'font/ttf');return;}
      if(pathname==='/fonts/headline-face.otf'&&['GET','HEAD'].includes(req.method)){await serveFile(req,res,headlineFace,'font/otf');return;}
      if(pathname==='/fonts/caption-face.ttf'&&['GET','HEAD'].includes(req.method)){await serveFile(req,res,captionFace,'font/ttf');return;}
      const staticFiles = {
        '/rapid.js':['rapid.js','text/javascript'],
        '/smart':['smart.html','text/html; charset=utf-8'], '/smart.js':['smart.js','text/javascript'], '/smart.css':['smart.css','text/css'], '/smart-options.mjs':['../lib/smart-options.mjs','text/javascript'],
        '/production-ui.js':['production-ui.js','text/javascript'],
        '/caption-studio.mjs':['../lib/caption-studio.mjs','text/javascript'], '/caption-tools.js':['caption-tools.js','text/javascript'],
        '/sections.mjs':['../lib/sections.mjs','text/javascript'],
        '/section-editor.js':['section-editor.js','text/javascript'],
        '/brand-editor.js':['brand-editor.js','text/javascript'],
        '/brand-layers.mjs':['../lib/brand-layers.mjs','text/javascript'],
        '/brand-draw.mjs':['../lib/brand-draw.mjs','text/javascript'],
        '/canvas-layout.mjs':['../lib/canvas-layout.mjs','text/javascript'], '/layout-editor.js':['layout-editor.js','text/javascript'],
        '/zoom.mjs':['../lib/zoom.mjs','text/javascript'],
        '/zoom-editor.js':['zoom-editor.js','text/javascript'],
        '/captions.mjs':['../lib/captions.mjs','text/javascript'],
        '/caption-editor.js':['caption-editor.js','text/javascript'],
        '/logo.js':['logo.js','text/javascript'],
        '/interview.mjs': ['../lib/interview.mjs','text/javascript'], '/interview.js': ['interview.js','text/javascript'],
        '/studio': ['studio.html', 'text/html; charset=utf-8'], '/studio.css': ['studio.css', 'text/css'],
        '/studio.js': ['studio.js', 'text/javascript'], '/series.mjs': ['../lib/series.mjs', 'text/javascript'],
        '/text-layout.mjs': ['../lib/text-layout.mjs', 'text/javascript'],
        '/series-intro.mjs': ['../lib/series-intro.mjs', 'text/javascript'],
        '/series-draw.mjs': ['../lib/series-draw.mjs', 'text/javascript'], '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
        ...Object.fromEntries(Object.values(fonts).map(({ file }) => ['/fonts/' + file, ['../fonts/' + file, 'font/ttf']])),
        '/overlay-designer.js': ['overlay-designer.js', 'text/javascript'], '/overlay-design.mjs': ['../lib/overlay-design.mjs', 'text/javascript'] };
      if (['GET', 'HEAD'].includes(req.method) && staticFiles[pathname]) {
        const [name, type] = staticFiles[pathname]; await serveFile(req, res, join(root, 'editor', 'public', name), type); return;
      }
      json(res, 404, { error: 'Not found.' });
    } catch (error) {
      if (res.headersSent || res.destroyed) { res.destroy(); return; }
      json(res, error.code === 'ENOENT' ? 404 : 400, { error: error.code === 'ENOENT' ? 'Project or file not found.' : error.message });
    } finally {
      if (mediaProject) {
        const remaining = mediaWork.get(mediaProject) - 1;
        if (remaining) mediaWork.set(mediaProject, remaining);
        else mediaWork.delete(mediaProject);
      }
    }
  });
  server.requestTimeout = 0; server.timeout = 0;
  return { server, tools, scanInbox:inbox.tick, async close() {
    closing = true; analysis?.abort(); active?.controller.abort();
    for (const item of queue.splice(0)) if (!item.plan.studio&&!item.plan.variation) await mutate(item.projectId, p => Object.assign(p.jobs.find(j => j.id === item.jobId), { status: 'failed', stage: 'Interrupted', error: 'The editor stopped. Generate a new draft to retry.' }));
    await proxies.close();await inbox.close();
    await pumping; await Promise.all([...smartScans.values()].map(s=>s.task)); server.closeAllConnections(); await new Promise(resolveClose => server.close(resolveClose));
  } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Install Node.js 22 or newer.');
  if (process.argv.includes('--check')) {
    const tools = await checkTools();
    const filters = tools.ffmpeg.ok ? await run('ffmpeg', ['-hide_banner', '-filters']) : '';
    const features = Object.fromEntries(['perspective','drawtext','subtitles','overlay','loudnorm','sidechaincompress','xfade','aeval']
      .map(name => [name, filters.split('\n').some(line => line.trim().split(/\s+/)[1] === name)]));
    const series = await checkCanvas();
    console.log(JSON.stringify({ ...tools, features, series }, null, 2));
    process.exitCode = Object.values(tools).every(t => t.ok) ? 0 : 1;
  }
  else {
    const app = await createEditorApp(), port = Number(process.env.PORT || 4173);
    app.server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Try PORT=4174 npm start.` : error.message); process.exitCode = 1; });
    app.server.listen(port, '127.0.0.1', () => {
      const url = `http://localhost:${port}`;
      console.log(`\nMrBizNTech Video Editor\n${url}\nMedia stays in .editor-data. Keep this terminal open; Ctrl+C stops the editor.\n`);
      if (!Object.values(app.tools).every(t => t.ok)) console.log('FFmpeg tools are missing. On macOS: brew install ffmpeg. Restart after installing.');
      if (process.argv.includes('--open') && !process.env.CODESPACES) {
        const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? null : 'xdg-open';
        if (command) spawn(command, [url], { stdio: 'ignore' }).on('error', () => {});
      }
    });
    let stopping = false;
    const stop = async () => { if (stopping) return; stopping = true; console.log('Stopping editor…'); await app.close(); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
  }
}
