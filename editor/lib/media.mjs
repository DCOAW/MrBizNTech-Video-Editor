import { spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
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

export async function probe(file) {
  const data = JSON.parse(await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', 'mov,matroska,webm,mp3,wav,flac,ogg,aac', '-show_format', '-show_streams', '-of', 'json', file], { timeout: 60000 }));
  const video = data.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = data.streams.find(s => s.codec_type === 'audio');
  const duration = Number(data.format.duration ?? video?.duration ?? audio?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('The file has no readable duration. Try exporting it as MP4, WAV or MP3.');
  return { duration, hasVideo: !!video, hasAudio: !!audio, width: video?.width ?? null, height: video?.height ?? null };
}

export async function checkTools() {
  const entries = await Promise.all(['ffmpeg', 'ffprobe'].map(async command => {
    try { return [command, { ok: true, version: (await run(command, ['-version'], { timeout: 10000 })).split('\n')[0] }]; }
    catch (error) { return [command, { ok: false, error: error.message }]; }
  }));
  return Object.fromEntries(entries);
}

const ff = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-filter_complex_threads', '1'];
const sec = value => Number(value.toFixed(6)).toString();

export async function renderProject({ project, plan, projectDir, jobId, onUpdate, signal }) {
  const dir = join(projectDir, 'jobs', jobId); await mkdir(dir, { recursive: true });
  const assets = new Map(project.assets.map(a => [a.id, a]));
  const source = id => join(projectDir, 'media', assets.get(id).storageName);
  const count = plan.segments.length;
  for (let i = 0; i < count; i++) {
    const segment = plan.segments[i], asset = assets.get(segment.assetId), d = sec(segment.duration);
    onUpdate({ progress: 0.05 + 0.5 * i / count, stage: `Preparing clip ${i + 1} of ${count}` });
    const args = [...ff, '-protocol_whitelist', 'file,pipe', '-ss', sec(segment.sourceStart), '-i', source(segment.assetId)];
    if (!asset.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    const scale = plan.settings.framing === 'cover'
      ? `scale=${plan.width}:${plan.height}:force_original_aspect_ratio=increase,crop=${plan.width}:${plan.height}`
      : `scale=${plan.width}:${plan.height}:force_original_aspect_ratio=decrease,pad=${plan.width}:${plan.height}:(ow-iw)/2:(oh-ih)/2:color=black`;
    const filters = `[0:v]setpts=PTS-STARTPTS,fps=30,${scale},setsar=1,settb=AVTB,format=yuv420p[v];` +
      `[${asset.hasAudio ? '0:a' : '1:a'}]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${d}[a]`;
    args.push('-filter_complex', filters, '-map', '[v]', '-map', '[a]', '-t', d, '-c:v', 'libx264', '-preset', 'ultrafast',
      '-crf', '20', '-threads', '2', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', join(dir, `segment-${i}.mp4`));
    await run('ffmpeg', args, { signal, timeout: 3600_000 });
  }
  const assembled = join(dir, 'assembled.mp4');
  onUpdate({ progress: 0.58, stage: plan.transitionSeconds ? 'Applying transitions' : 'Joining clips' });
  if (!plan.transitionSeconds) {
    await writeFile(join(dir, 'concat.txt'), plan.segments.map((_, i) => `file 'segment-${i}.mp4'`).join('\n'));
    await run('ffmpeg', [...ff, '-f', 'concat', '-safe', '1', '-i', 'concat.txt', '-c', 'copy', assembled], { cwd: dir, signal, timeout: 3600_000 });
  } else {
    const args = [...ff]; for (let i = 0; i < count; i++) args.push('-i', join(dir, `segment-${i}.mp4`));
    const filters = [];
    let length = plan.segments[0].duration;
    for (let i = 1; i < count; i++) {
      const prevV = i === 1 ? '0:v' : `v${i - 1}`, prevA = i === 1 ? '0:a' : `a${i - 1}`;
      filters.push(`[${prevV}][${i}:v]xfade=transition=${plan.settings.transition}:duration=${sec(plan.transitionSeconds)}:offset=${sec(length - plan.transitionSeconds)}[v${i}]`);
      filters.push(`[${prevA}][${i}:a]acrossfade=d=${sec(plan.transitionSeconds)}:c1=tri:c2=tri[a${i}]`);
      length += plan.segments[i].duration - plan.transitionSeconds;
    }
    args.push('-filter_complex', filters.join(';'), '-map', `[v${count - 1}]`, '-map', `[a${count - 1}]`, '-t', sec(plan.duration),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2', '-c:a', 'aac', '-ar', '48000', assembled);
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
  filters.push(`[0:a]volume=${settings.originalVolume},apad,atrim=duration=${d}[original]`);
  let dialogue = 'original';
  if (plan.voiceAssetId) {
    args.push('-i', await audioSequence(plan.voiceAssetIds ?? [plan.voiceAssetId], 'voiceover'));
    filters.push(`[${input++}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,volume=${settings.voiceVolume},adelay=${Math.round(settings.voiceStart * 1000)}:all=1,apad,atrim=duration=${d}[voice]`);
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
  filters.push(`[${mix}]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,atrim=duration=${d}[out]`);
  args.push('-filter_complex', filters.join(';'), '-map', '0:v:0', '-map', '[out]');
  const videoFilters = [];
  if (plan.captionsAssetId) {
    await copyFile(source(plan.captionsAssetId), join(dir, 'captions.srt'));
    videoFilters.push('subtitles=captions.srt');
  }
  if (plan.overlays?.length) {
    const filters = await run('ffmpeg', ['-hide_banner', '-filters'], { signal });
    if (!/\bdrawtext\b/.test(filters)) throw new Error('Text overlays need FFmpeg with drawtext. On Mac install ffmpeg-full and put its bin folder first on PATH.');
    for (const [i, item] of plan.overlays.entries()) {
      const file = `overlay-${i}.txt`;
      const wrap = 24;
      const lines = [];
      let line = '';
      for (const word of item.text.split(/ +/)) {
        if (line && [...line + ' ' + word].length > wrap) { lines.push(line); line = ''; }
        const chars = [...word];
        while (chars.length > wrap) lines.push(chars.splice(0, wrap).join(''));
        line = [line, chars.join('')].filter(Boolean).join(' ');
      }
      if (line) lines.push(line);
      await writeFile(join(dir, file), lines.join('\n'));
      const headline = item.style === 'Headline';
      const fontSize = Math.round(Math.min(plan.width * (headline ? 0.035 : 0.029), plan.height * 0.068));
      videoFilters.push(`drawtext=textfile=${file}:expansion=none:font='${item.font.replaceAll(':', '\\:')}':fontsize=${fontSize}:fontcolor=${headline ? '0xcbf582' : 'white'}:box=1:boxcolor=0x101713@0.90:boxborderw=${Math.ceil(fontSize / 2)}:x=(w-tw)/2:y=h*0.13:enable='gte(t,${sec(item.start)})*lt(t,${sec(item.end)})'`);
    }
  }
  if (videoFilters.length) args.push('-vf', videoFilters.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '2');
  else args.push('-c:v', 'copy');
  args.push('-c:a', 'aac', '-b:a', '192k', '-t', d, '-movflags', '+faststart', '-progress', 'pipe:1', join(dir, 'draft.mp4'));
  await run('ffmpeg', args, { cwd: dir, signal, timeout: 7200_000,
    onProgress: seconds => onUpdate({ progress: Math.min(0.96, 0.78 + 0.18 * seconds / plan.duration), stage: 'Encoding MP4' }) });
  const output = await probe(join(dir, 'draft.mp4'));
  if (!output.hasVideo || !output.hasAudio || Math.abs(output.duration - plan.duration) > Math.max(0.2, count / 30 + 0.05)) throw new Error('Output duration or streams did not match the edit plan. Review the source files and try again.');
  await writeFile(join(dir, 'edit-plan.json'), JSON.stringify(plan, null, 2));
  return { duration: output.duration, width: output.width, height: output.height };
}
