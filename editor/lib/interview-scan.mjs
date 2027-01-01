import {cachedSpeech} from './speech-cache.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './media.mjs';
import { transcript } from './interview.mjs';

export async function scanTake(file, duration, transcribe, signal, projectDir) {
  const cwd = await mkdtemp(join(tmpdir(),'street-'));
  try {
    const options = { cwd, signal, timeout:180000 };
    // Match the caption mixdown for an untrimmed take, including 44.1 kHz input.
    const clock=duration.toFixed(6);
    const normalize=transcribe?',asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=mono,apad,atrim=duration='+clock+',aresample=16000,atrim=duration='+clock:'';
    const args = ['-nostdin','-v','error','-protocol_whitelist','file,pipe','-ss','0','-i',file,'-map','0:a:0','-t',String(duration),
      '-af','silencedetect=noise=-32dB:d=0.8,ametadata=mode=print:file=quiet.txt'+normalize,'-ac','1','-ar','16000'];
    await run('ffmpeg',[...args,...(transcribe ? ['audio.wav'] : ['-f','null','-'])],options);
    const lines = await readFile(join(cwd,'quiet.txt'),'utf8');
    let start;
    const silences = [];
    for (const [,event,value] of lines.matchAll(/lavfi\.silence_(start|end)=([0-9.e+-]+)/g)) {
      if (event === 'start') start = Number(value);
      else if (start != null) { silences.push({start,end:Math.min(duration,Number(value))}); start = null; }
    }
    if (start != null && start < duration) silences.push({start,end:duration});
    if (!transcribe) return {silences};
    const words = transcript(await cachedSpeech(join(cwd,'audio.wav'),projectDir??cwd,signal));
    return {silences, words};
  } finally { await rm(cwd,{force:true,recursive:true}); }
}
