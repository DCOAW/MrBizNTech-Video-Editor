import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './media.mjs';
import { transcript } from './interview.mjs';

export async function scanTake(file, duration, transcribe, signal) {
  const cwd = await mkdtemp(join(tmpdir(),'street-'));
  try {
    const options = { cwd, signal, timeout:180000 };
    const args = ['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',file,'-map','0:a:0','-t',String(duration),
      '-af','silencedetect=noise=-32dB:d=0.8,ametadata=mode=print:file=quiet.txt','-ac','1','-ar','16000'];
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
    try {
      await run('whisper',['audio.wav','--model','base.en','--device','cpu','--fp16','False','--word_timestamps','True',
        '--output_format','json','--verbose','False','--initial_prompt','Um, uh, well, let me think.'],{ cwd,signal,timeout:1800000 });
    } catch (e) {
      if (e.message.startsWith('whisper is not installed')) throw new Error('Install openai-whisper on PATH and restart, or import word timestamps and scan pauses.');
      throw e;
    }
    const words = transcript(JSON.parse(await readFile(join(cwd,'audio.json'),'utf8')));
    return {silences, words};
  } finally { await rm(cwd,{force:true,recursive:true}); }
}
