import {headlineFace} from './caption-face.mjs';
import {precisionProject,ownsCaptions} from './brand-draw.mjs';
import {layoutPlates,composeFootage} from './layout-render.mjs';
import { retimeSrt } from './sections.mjs';
import { zoomFilter } from './zoom.mjs';
import { overlayBox, textZones } from './text-layout.mjs';
import { srt } from './interview.mjs';
import { studioTrack, thumbnail, endCardImage } from './series-render.mjs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import fontWidths from './font-widths.json' with { type: 'json' };
import { fonts } from './overlay-design.mjs';
import { spawn } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function run(command, args, { cwd, onProgress, signal, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], signal });
    let stdout = '', stderr = '', timer;
    if (timeout) timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    child.stdout.on('data', bytes => {
      stdout = (stdout + bytes.toString()).slice(-2_000_000);
      if (onProgress) for (const line of bytes.toString().split('\n')) {
        const match = /^out_time_us=(\d+)/.exec(line); if (match) onProgress(Number(match[1]) / 1e6);
      }
    });
    child.stderr.on('data', bytes => { stderr = (stderr + bytes.toString()).slice(-12000); });
    child.on('error', error => { clearTimeout(timer); reject(error.code === 'ENOENT' ? new Error(`${command} is not installed or is not on PATH.`) : error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${command} failed: ${stderr.trim().slice(-2500) || `exit ${code}`}`));
      else resolve(stdout);
    });
  });
}

export async function probe(file, videoOnly = false) {
  const data = JSON.parse(await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', 'mov,matroska,webm,mp3,wav,flac,ogg,aac', '-show_format', '-show_streams', '-of', 'json', file], { timeout: 60000 }));
  const video = data.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = data.streams.find(s => s.codec_type === 'audio');
  const duration = videoOnly && Number(video?.duration) > 0
    ? Number(video.duration) : Number(data.format.duration ?? video?.duration ?? audio?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('The file has no readable duration. Try exporting it as MP4, WAV or MP3.');
  const rotation=Number(video?.side_data_list?.find(s=>s.rotation!=null)?.rotation ?? video?.tags?.rotate ?? 0);
  const sideways=Math.abs(Math.round(rotation/90))%2===1;
  const [sarX,sarY]=String(video?.sample_aspect_ratio??'1:1').split(':').map(Number);
  const squareWidth=video?Math.max(1,Math.round(video.width*(sarX>0&&sarY>0?sarX/sarY:1))):null;
  return {duration,hasVideo:!!video,hasAudio:!!audio,width:video?.width??null,height:video?.height??null,
    displayWidth:sideways?video.height:squareWidth,displayHeight:sideways?squareWidth:video?.height??null};
}

export async function checkTools() {
  const entries = await Promise.all(['ffmpeg', 'ffprobe'].map(async command => {
    try { return [command, { ok: true, version: (await run(command, ['-version'], { timeout: 10000 })).split('\n')[0] }]; }
    catch (error) { return [command, { ok: false, error: error.message }]; }
  }));
  return Object.fromEntries(entries);
}

const ff = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-filter_complex_threads', '1'];
function cardFades(card,length,alpha){
  const d=Math.min(.35,length/2),suffix=':d='+d+(alpha?':alpha=1':'');
  return (card.entrance==='fade'?',fade=t=in:st=0'+suffix:'')+(card.exit==='fade'?',fade=t=out:st='+(length-d)+suffix:'');
}
const sec = value => Number(value.toFixed(6)).toString();

// Both the text and its fitted box use drawtext's coordinates and alpha.
function motionExpressions(item, width, height) {
  const { seconds, enter, exit } = item.appearance.motion;
  const duration = item.end - item.start;
  const ramp = Math.min(seconds, duration / 3);
  const into = !enter ? '0' : `clip((${sec(item.start + ramp)}-t)/${sec(ramp)},0,1)`;
  const out = !exit ? '0' : `clip((t-${sec(item.end - ramp)})/${sec(ramp)},0,1)`;
  const offset = (axis, extent) => `+(${Math.round((enter?.[axis] ?? 0) * extent)})*${into}^2+(${Math.round((exit?.[axis] ?? 0) * extent)})*${out}^2`;
  return { x: offset(0, width), y: offset(1, height), alpha: `:alpha='(1-${into})*(1-${out})'` };
}

export function overlayWidth({appearance,lines}) {
  // Printable ASCII advances are rounded up from the bundled TTF metrics,
  // in hundredths of an em. Reserve a full wide glyph for other characters.
  const widthInEms = line => [...line].reduce((sum, character) =>
    sum + ((fontWidths[appearance.font]??fontWidths.serif)[character.codePointAt(0) - 32] ?? 110) / 100, 0);
  return appearance.legacy ? 1.1 * Math.max(...lines.map(line => [...line].length))
    : Math.max(1, ...lines.map(widthInEms));
}

async function overlayFilters(item, { width, height }, dir, index, animate = false, zone) {
  const { appearance, lines } = item;
  const { fontSize, margin, pad, leading, top, min, max } = overlayBox(item,width,height,overlayWidth(item),zone);
  const headline = item.style === 'Headline';
  if (appearance.legacy) {
    const file = `overlay-${index}.txt`;
    await writeFile(join(dir, file), lines.join('\n'));
    return [`drawtext=textfile=${file}:expansion=none:font='${item.font.replaceAll(':', '\\:')}':fontsize=${fontSize}:line_spacing=${Math.round(fontSize * 0.22)}:fontcolor=${headline ? '0xcbf582' : 'white'}:box=1:boxcolor=0x101713@0.90:boxborderw=${Math.ceil(fontSize / 2)}:x=(w-tw)/2:y=${zone ? top : 'h*0.13'}`];
  }

  const font = fonts[appearance.font].file;
  // Relative, controlled names also work when the project path contains filter punctuation.
  await copyFile(appearance.font==='editorial'?headlineFace:fileURLToPath(new URL('../fonts/' + font, import.meta.url)), join(dir, font));
  const fitted = Boolean(appearance.padding);
  const motion = animate && appearance.motion ? motionExpressions(item, width, height) : { x: '', y: '', alpha: '' };
  const shift = zone && motion.y ? `+clip(0${motion.y},${min-top},${max-top})` : motion.y;
  const fill = appearance.fill;
  const filters = [];
  if (fill && !fitted) {
    filters.push(`drawbox=x=${margin}:y=${top - pad}:w=${width - 2 * margin}:h=${leading * lines.length + 2 * pad}:color=${fill}:t=fill`);
  }
  const inset = margin + pad;
  const x = { left: inset, center: '(w-tw)/2', right: `w-tw-${inset}` }[appearance.align];
  for (const [row, text] of lines.entries()) {
    if (!text.trim()) continue;
    const file = `overlay-${index}-line-${row}.txt`;
    await writeFile(join(dir, file), text);
    const baseline = top + fontSize + row * leading;
    const outline = fill ? '' : `:borderw=${Math.max(1, Math.round(fontSize / 24))}:bordercolor=black@0.8`;
    const box = fitted && fill ? `:box=1:boxcolor=${fill}:boxborderw=${pad}` : '';
    filters.push(`drawtext=textfile=${file}:expansion=none:fontfile=${font}:fontsize=${fontSize}:fontcolor=${appearance.color}${outline}${box}${motion.alpha}:x='${x}${motion.x}':y='${baseline}-ascent${shift}'`);
  }
  return filters;
}

// Render a resting frame or a short motion sample with the export filters on a neutral backdrop.
export async function overlayPreview(item, width, height, signal, animate = false) {
  const dir = await mkdtemp(join(tmpdir(), 'overlay-preview-'));
  try {
    // Long previews shorten the hold while retaining the original entrance and exit speeds.
    const duration = Math.min(2.4, item.end - item.start);
    const sample = { ...item, start: 0, end: duration };
    const filters = await overlayFilters(sample, { width, height }, dir, 0, animate);
    const top = Math.max(0, Math.floor(height * 0.13 - Math.min(width, height) * 0.09));
    const cropHeight = Math.min(height - top, Math.ceil(Math.max(width * 0.20,
      Math.min(width, height) * (0.22 + item.lines.length * (item.appearance.size ?? 72) * 1.28 / 1080))));
    filters.push(`crop=iw:${cropHeight}:0:${top}`, `scale=${Math.min(960, width)}:${animate ? -2 : -1}`);
    const file = animate ? 'preview.mp4' : 'preview.png';
    const output = animate ? ['-t', sec(duration), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'] : ['-frames:v', '1'];
    await run('ffmpeg', [...ff, '-f', 'lavfi', '-i', `color=c=0x596468:s=${width}x${height}:r=30`,
      '-vf', filters.join(','), ...output, '-threads', '1', file], { cwd: dir, signal, timeout: 20000 });
    return await readFile(join(dir, file));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function renderProject({ project, plan, projectDir, jobId, outputDir, onUpdate, signal }) {
  const dir = outputDir ?? join(projectDir, 'jobs', jobId); await mkdir(dir, { recursive: true });
  const assets = new Map(project.assets.map(a => [a.id, a]));
  const source = id => assets.get(id).shared ? join(projectDir, '..', 'brand-assets', id) : join(projectDir, 'media', assets.get(id).storageName);
  const studio = plan.studio;
  // Some AAC sources contain digital silence. Avoid feeding non-finite
  // loudnorm output into the speech sidechain or the final AAC encoder.
  const finite = "aeval='if(isnan(val(ch))+isinf(val(ch)),0,val(ch))':c=same,";
  const normalize = studio?.episode.normalize ? 'loudnorm=I=-18:TP=-2:LRA=9,aresample=48000,' + finite : '';
  const speech = plan.segments.some(segment => assets.get(segment.assetId).hasAudio) ? normalize : '';
  const layout=plan.settings.layout, alpha=layout?.codec==='mov';
  const ext=alpha?'mov':'mp4';
  const encode=alpha?['-c:v','qtrle','-pix_fmt','argb']:['-c:v','libx264','-preset','ultrafast','-crf','20'];
  const cameraActive=plan.settings.zoom?.events?.some(e=>e.enabled!==false);
  if(plan.captionTrack?.enabled||cameraActive){
    const filters=await run('ffmpeg',['-hide_banner','-filters'],{signal});
    if(cameraActive&&!/\bperspective\b/.test(filters))throw Error('Camera motion needs the FFmpeg perspective filter. Use a full FFmpeg build on PATH or disable the sequences.');
    if(plan.captionTrack?.enabled&&!/\boverlay\b/.test(filters))throw Error('Caption compositing requires the FFmpeg overlay filter. Install a full FFmpeg build, put its bin directory first on PATH, and restart the editor.');
  }
  if(layout){
    await layoutPlates(plan,dir,source);
    // Older asset records predate display dimensions. FFmpeg auto-rotates before
    // filtering, so use the same upright, square-pixel frame as the browser.
    for(const id of new Set([...plan.segments,...(plan.broll??[])].map(p=>p.assetId))){
      const asset=assets.get(id), info=asset.displayWidth?asset:await probe(source(id),true);
      assets.set(id,{...asset,width:info.displayWidth,height:info.displayHeight});
    }
  }
  const count = plan.segments.length;
  for (let i = 0; i < count; i++) {
    const segment = plan.segments[i], asset = assets.get(segment.assetId), d = sec(segment.duration);
    onUpdate({ progress: 0.05 + 0.5 * i / count, stage: `Preparing clip ${i + 1} of ${count}` });
    const args = [...ff, '-protocol_whitelist', 'file,pipe', '-ss', sec(segment.sourceStart), '-i', source(segment.assetId)];
    if (!asset.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo'+(layout?':d='+sec(asset.duration):''));
    const scale = plan.settings.framing === 'cover'
      ? `scale=${plan.width}:${plan.height}:force_original_aspect_ratio=increase,crop=${plan.width}:${plan.height}`
      : `scale=${plan.width}:${plan.height}:force_original_aspect_ratio=decrease,pad=${plan.width}:${plan.height}:(ow-iw)/2:(oh-ih)/2:color=black`;
    // At 48 kHz exactly 1600 samples belong to one 30 fps video frame.
    // Drop identical frame indices on both streams before scaling or mixing.
    const skip = plan.interview?.cuts.map(({a,b}) => `between(n,${a},${b-1})`).join('+');
    const videoCut = skip ? `select='not(${skip})',setpts=N/(30*TB),` : '';
    const audioCut = skip ? `asetnsamples=n=1600:p=1,aselect='not(${skip})',asetpts=N/SR/TB,` : '';
    let contents;
    if(layout){
      const graph=['[0:v]setpts=PTS-STARTPTS,fps=30,'+videoCut+'scale='+asset.width+':'+asset.height+',setsar=1,format=rgba[src]'];
      const {picture}=composeFootage({plan,asset,args,filters:graph,firstInput:asset.hasAudio?1:2,
        sourceLabel:'[src]',prefix:'lay',dir,duration:segment.duration,flip:segment.flipHorizontal,moves:plan.settings.zoom?.events,offset:segment.timelineStart});
      contents=graph.join(';')+';'+picture+'format='+(alpha?'argb':'yuv420p')+'[v]';
    }
    const filters = (contents ?? `[0:v]setpts=PTS-STARTPTS,fps=30,${videoCut}${scale}${segment.flipHorizontal ? ',hflip' : ''},setsar=1,settb=AVTB,format=yuv420p[v]`) + ';' +
      `[${asset.hasAudio ? '0:a' : '1:a'}]asetpts=PTS-STARTPTS,aresample=48000,${audioCut}aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${d}[a]`;
    args.push('-filter_complex', filters, '-map', '[v]', '-map', '[a]', '-t', d, ...encode, '-threads', '2', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', join(dir, `segment-${i}.${ext}`));
    await run('ffmpeg', args, { signal, timeout: 3600_000 });
  }
  const assembled = join(dir, 'assembled.'+ext);
  onUpdate({ progress: 0.58, stage: plan.transitionSeconds ? 'Applying transitions' : 'Joining clips' });
  if (!plan.transitionSeconds) {
    await writeFile(join(dir, 'concat.txt'), plan.segments.map((_, i) => `file 'segment-${i}.${ext}'`).join('\n'));
    await run('ffmpeg', [...ff, '-f', 'concat', '-safe', '1', '-i', 'concat.txt', '-c', 'copy', assembled], { cwd: dir, signal, timeout: 3600_000 });
  } else {
    const args = [...ff]; for (let i = 0; i < count; i++) args.push('-i', join(dir, `segment-${i}.${ext}`));
    const filters = [];
    let length = plan.segments[0].duration;
    for (let i = 1; i < count; i++) {
      const prevV = i === 1 ? '0:v' : `v${i - 1}`, prevA = i === 1 ? '0:a' : `a${i - 1}`;
      filters.push(`[${prevV}][${i}:v]xfade=transition=${plan.settings.transition}:duration=${sec(plan.transitionSeconds)}:offset=${sec(length - plan.transitionSeconds)}[v${i}]`);
      filters.push(`[${prevA}][${i}:a]acrossfade=d=${sec(plan.transitionSeconds)}:c1=tri:c2=tri[a${i}]`);
      length += plan.segments[i].duration - plan.transitionSeconds;
    }
    args.push('-filter_complex', filters.join(';'), '-map', `[v${count - 1}]`, '-map', `[a${count - 1}]`, '-t', sec(plan.duration),
      ...(alpha?encode:['-c:v','libx264','-preset','veryfast','-crf','20']), '-threads', '2', '-c:a', 'aac', '-ar', '48000', assembled);
    await run('ffmpeg', args, { signal, timeout: 7200_000 });
  }
  onUpdate({ progress: 0.78, stage: 'Mixing voiceover and music' });
  const d = sec(plan.duration), settings = plan.settings, args = [...ff, '-i', assembled], filters = [];
  async function audioSequence(ids, name) {
    if (ids.length === 1) return source(ids[0]);
    const inputs = ids.flatMap(id => ['-protocol_whitelist', 'file,pipe', '-i', source(id)]);
    const filters = ids.map((_, i) =>
      `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`);
    filters.push(ids.map((_, i) => `[a${i}]`).join('') + `concat=n=${ids.length}:v=0:a=1[out]`);
    const file = join(dir, name + '.wav');
    await run('ffmpeg', [...ff, ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-c:a', 'pcm_s16le', file], { signal, timeout: 3600_000 });
    return file;
  }
  let input = 1;
  filters.push(`[0:a]${speech}volume=${settings.originalVolume},apad,atrim=duration=${d}[original]`);
  let dialogue = 'original';
  if (plan.voiceAssetId) {
    args.push('-i', await audioSequence(plan.voiceAssetIds ?? [plan.voiceAssetId], 'voiceover'));
    filters.push(`[${input++}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,${normalize}volume=${settings.voiceVolume},adelay=${Math.round(settings.voiceStart * 1000)}:all=1,apad,atrim=duration=${d}[voice]`);
    filters.push('[original][voice]amix=inputs=2:duration=longest:normalize=0[dialogue]'); dialogue = 'dialogue';
  }
  let mix = dialogue;
  if (plan.musicAssetId) {
    args.push('-stream_loop', '-1', '-i', await audioSequence(plan.musicAssetIds ?? [plan.musicAssetId], 'music'));
    const fade = Math.min(settings.musicFade, plan.duration / 2);
    filters.push(`[${input++}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,volume=${settings.musicVolume},atrim=duration=${d},afade=t=in:d=${sec(fade)},afade=t=out:st=${sec(plan.duration - fade)}:d=${sec(fade)}[music]`);
    if (settings.duckMusic && ((plan.voiceAssetId && settings.voiceVolume > 0) || settings.originalVolume > 0)) {
      filters.push(`[${dialogue}]asplit=2[sidechain][speech]`);
      filters.push('[music][sidechain]sidechaincompress=threshold=0.025:ratio=8:attack=15:release=400[ducked]');
      filters.push('[speech][ducked]amix=inputs=2:duration=longest:normalize=0[mix]');
    } else filters.push(`[${dialogue}][music]amix=inputs=2:duration=longest:normalize=0[mix]`);
    mix = 'mix';
  }
  for (const [i, effect] of (studio?.episode.effects ?? []).entries()) {
    args.push('-protocol_whitelist', 'file,pipe', '-i', source(effect.id));
    filters.push(`[${input++}:a]aresample=48000,asetpts=PTS-STARTPTS,volume=${effect.volume},adelay=${Math.round(effect.start*1000)}:all=1[sfx${i}]`);
    filters.push(`[${mix}][sfx${i}]amix=inputs=2:duration=first:normalize=0[effect${i}]`);
    mix = 'effect'+i;
  }
  filters.push(`[${mix}]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,${studio || layout || settings.branded?.layers.length || plan.cleanup || plan.captionTrack ? finite : ''}atrim=duration=${d}[out]`);
  // Composite picture only, after transitions and before captions and titles.
  // The original audio graph and edit length never depend on the cutaways.
  let picture = '0:v:0';
  const moves = layout ? [] : (plan.settings.zoom?.events??[]).filter(e=>e.enabled!==false);
  if (moves.length || plan.broll?.length) {
    // AAC priming can leave the last frame just short of a full tick.
    filters.push(`[0:v]setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame=${Math.round(plan.duration * 30)}[base]`);
    picture = '[base]';
    if (moves.length) {
      filters.push('[base]'+moves.map(e=>zoomFilter(e)).join(',')+'[camera]');
      picture = '[camera]';
    }
    for (const [i, cut] of (plan.broll ?? []).entries()) {
      args.push('-threads', '1', '-protocol_whitelist', 'file,pipe', '-ss', sec(cut.sourceStart),
        '-t', sec(cut.duration), '-i', source(cut.assetId));
      const start = Math.round(cut.start * 30), end = Math.round(cut.end * 30);
      if(layout){
        const label='br'+i,src='['+label+'src]';
        const upright=assets.get(cut.assetId);
        filters.push('['+(input++)+':V:0]setpts=PTS-STARTPTS,fps=30,scale='+upright.width+':'+upright.height+',setsar=1,format=rgba'+src);
        const cutaway=composeFootage({plan,asset:assets.get(cut.assetId),args,filters,firstInput:input,sourceLabel:src,prefix:label,dir,duration:cut.duration,flip:cut.flipHorizontal});
        input=cutaway.nextInput;
        filters.push(cutaway.picture+'trim=end_frame='+(end-start)+',setpts=PTS-STARTPTS,tpad=start='+start+':start_mode=clone[cut'+i+']');
        filters.push(picture+'[cut'+i+']blend=all_expr=B:enable=\'gte(t,'+sec(start/30)+')*lt(t,'+sec(end/30)+')\'[placed'+i+']');
        picture='[placed'+i+']';continue;
      }
      filters.push(`[${input++}:V:0]setpts=PTS-STARTPTS,fps=30:eof_action=pass,scale=${plan.width}:${plan.height}:force_original_aspect_ratio=increase,` +
        `crop=${plan.width}:${plan.height}${cut.flipHorizontal ? ',hflip' : ''},setsar=1,format=yuv420p,setpts=PTS+${start}[cut${i}]`);
      filters.push(`${picture}[cut${i}]overlay=enable='gte(n,${start})*lt(n,${end})'[placed${i}]`);
      picture = `[placed${i}]`;
    }
  }
  let plateInput;
  function compositeBrand(){
    if(plateInput===undefined)return;
    if(picture==='0:v:0'){filters.push('[0:v]setpts=PTS-STARTPTS[main]');picture='[main]';}
    filters.push(`${picture}[${plateInput}:v]overlay=repeatlast=1${alpha?':format=auto':''}[branded]`);picture='[branded]';
  }
  const layerDir = join(dir, 'layers');
  if (studio || plan.captionTrack || settings.branded?.layers.length) {
    await mkdir(layerDir, { recursive:true });
    try {
      await studioTrack(plan, layerDir, source, signal, onUpdate);
      if (plan.interview) {
        await run('ffmpeg',[...ff,'-i',assembled,'-frames:v','1','-threads','1',join(dir,'cover.png')],{signal});
        if (plan.interview.captions) await writeFile(join(dir,'captions.srt'),srt(studio.episode.cues));
      }
      if (plan.captionTrack?.enabled) await writeFile(join(dir,'captions.srt'),srt(plan.captionTrack.cues));
      if (studio) await writeFile(join(dir, 'thumbnail.png'), await thumbnail(studio, settings.aspect, plan.width, plan.height, source,
        plan.interview ? await readFile(join(dir,'cover.png')) : null));
    } catch (error) {
      await rm(layerDir, { recursive:true, force:true });
      throw error;
    }
    args.push('-protocol_whitelist', 'file', '-f', 'concat', '-safe', '0', '-i', 'layers/layers.ffconcat');
    plateInput=input++;if(!precisionProject(settings))compositeBrand();
  }
  const videoFilters = [];
  // Joined MP4s can begin a fraction of a frame after zero due to AAC priming.
  // The motion clock and the browser preview both start at frame zero.
  if (!plan.broll?.length && plan.overlays?.some(item => item.appearance.motion)) videoFilters.push('setpts=PTS-STARTPTS');
  if (plan.captionsAssetId) {
    await copyFile(source(plan.captionsAssetId), join(dir, 'captions.srt'));
    if(!ownsCaptions(settings.branded,studio?.episode.number))videoFilters.push('subtitles=captions.srt');
  }
  if (plan.overlays?.length) {
    const filters = await run('ffmpeg', ['-hide_banner', '-filters'], { signal });
    if (!/\bdrawtext\b/.test(filters)) throw new Error('Text overlays need FFmpeg with drawtext. On Mac install ffmpeg-full and put its bin folder first on PATH.');
    const zones = textZones(plan.width, plan.height, plan.settings.aspect, plan.captionTrack, studio, plan.overlays,layout);
    for (const [i, item] of plan.overlays.entries()) {
      const itemFilters = await overlayFilters(item, plan, dir, i, true, zones.get(item));
      const window = `:enable='gte(t,${sec(item.start)})*lt(t,${sec(item.end)})'`;
      videoFilters.push(...itemFilters.map(filter => filter + window));
    }
  }
  if (videoFilters.length) {
    const inputLabel = picture === '0:v:0' ? '[0:v]' : picture;
    filters.push(inputLabel + videoFilters.join(',') + '[finished]');
    picture = '[finished]';
  }
  if(precisionProject(settings))compositeBrand();
  let audio = '[out]';
  const storyFrames = plan.cleanup?.frames ?? Math.round(plan.duration*30);
  if (plan.cleanup) {
    const skip = plan.cleanup.cuts.map(({a,b})=>'between(n,'+a+','+(b-1)+')').join('+');
    const base = picture === '0:v:0' ? '[0:v]' : picture;
    filters.push(base+`setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame=${Math.round(plan.duration*30)},select='not(${skip})',setpts=N/(30*TB)[cutvideo]`);
    filters.push(`[out]aresample=48000,asetnsamples=n=1600:p=1,aselect='not(${skip})',asetpts=N/SR/TB[cutmix]`);
    picture='[cutvideo]'; audio='[cutmix]';
  }
  const intro=settings.introCard;
  if(intro?.enabled){
    const file=join(dir,'intro-card.png'),length=Math.min(storyFrames/30,intro.seconds);
    await writeFile(file,await endCardImage({...plan,settings:{...settings,endCard:intro}},intro.logoId&&source(intro.logoId),intro.backgroundId&&source(intro.backgroundId)));
    args.push('-loop','1','-framerate','30','-t',sec(length),'-i',file);
    const fades=cardFades(intro,length,true);
    filters.push('['+(input++)+':v]format=rgba'+fades+'[introplate]');
    filters.push((picture==='0:v:0'?'[0:v]':picture)+"[introplate]overlay=eof_action=pass:enable='lt(t,"+sec(length)+")'[introcomposite]");picture='[introcomposite]';
  }
  const card = settings.endCard;
  const exportDuration = plan.exportDuration ?? plan.duration;
  if (card?.enabled) {
    const file = join(dir,'end-card.png');
    await writeFile(file, await endCardImage(plan,card.logoId&&source(card.logoId),card.backgroundId && source(card.backgroundId)));
    args.push('-loop','1','-framerate','30','-t',String(card.seconds),'-i',file);
    const base = picture === '0:v:0' ? '[0:v]' : picture;
    filters.push(base+'fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame='+storyFrames+',setpts=PTS-STARTPTS,setsar=1[story]');
    filters.push('['+input+':v]format='+(alpha?'argb':'yuv420p')+',setsar=1'+cardFades(card,card.seconds,false)+'[card]');
    if (card.transition && card.transition !== 'cut') {
      // Animate during the first half-second of card time using the final source frame.
      filters.push('[story]split[body][tail]');
      filters.push('[tail]trim=start_frame='+ (storyFrames-1) +
        ',loop=loop=16:size=1:start=0,setpts=N/(30*TB),fps=30,settb=1/30[held]');
      filters.push('[card]fps=30,settb=1/30[reveal]');
      filters.push('[held][reveal]xfade=transition='+card.transition+':duration=0.5:offset=0,format='+(alpha?'argb':'yuv420p')+'[animatedcard]');
      filters.push('[body][animatedcard]concat=n=2:v=1:a=0[social]');
    } else {
      filters.push('[story][card]concat=n=2:v=1:a=0[social]');
    }
    filters.push(audio+'apad,atrim=duration='+sec(exportDuration)+'[socialaudio]');
    picture = '[social]';
    audio = '[socialaudio]';
  }
  args.push('-filter_complex', filters.join(';'), '-map', picture, '-map', audio);
  if (alpha) args.push(...encode,'-threads','2');
  else if (picture !== '0:v:0') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2');
  else args.push('-c:v', 'copy');
  args.push('-c:a', 'aac', '-b:a', '192k', '-t', sec(exportDuration), '-movflags', '+faststart', '-progress', 'pipe:1', join(dir, 'draft.'+ext));
  try {
    await run('ffmpeg', args, { cwd: dir, signal, timeout: 7200_000,
      onProgress: seconds => onUpdate({ progress: Math.min(0.96, 0.83 + 0.13 * seconds / plan.duration), stage: 'Encoding '+ext.toUpperCase() }) });
  } finally {
    if (studio || plan.captionTrack || settings.branded?.layers.length) await rm(layerDir, { recursive:true, force:true });
  }
  if (plan.cleanup && (plan.captionTrack?.enabled || plan.interview?.captions || plan.captionsAssetId)) {
    const file = join(dir,'captions.srt');
    await writeFile(file,retimeSrt(await readFile(file,'utf8'),plan.cleanup.cuts));
  }
  const output = await probe(join(dir, 'draft.'+ext));
  if (!output.hasVideo || !output.hasAudio || Math.abs(output.duration - exportDuration) > Math.max(0.2, count / 30 + 0.05)) throw new Error('Output duration or streams did not match the edit plan. Review the source files and try again.');
  await writeFile(join(dir, 'edit-plan.json'), JSON.stringify(plan, null, 2));
  return { duration: output.duration, width: output.width, height: output.height, extension:ext };
}
