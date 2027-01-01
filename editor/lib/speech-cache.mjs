import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join,basename,dirname} from 'node:path';
import {run} from './media.mjs';

export async function digest(file,signal){
  const hash=createHash('sha256');
  for await(const chunk of (typeof file==='string'?createReadStream(file,{signal}):file))hash.update(chunk);
  return hash.digest('hex');
}

// Hash the actual mono speech waveform. Regrouping and visual edits reuse it.
// The project owns its cache, including when that project is deleted.
export async function cachedSpeech(file,projectDir,signal,recognize=whisper){
  const dir=join(projectDir,'speech-cache');
  await mkdir(dir,{recursive:true});
  const path=join(dir,'v1-base.en-'+await digest(file,signal)+'.json');
  try{
    const data=JSON.parse(await readFile(path,'utf8'));
    if(valid(data))return data;
  }catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}
  const data=await recognize(file,signal);
  if(!valid(data))throw Error('No timed speech detected. Check the audio source or import subtitles.');
  const temp=path+'.'+randomUUID();
  try{
    await writeFile(temp,JSON.stringify(data),{mode:0o600});
    await rename(temp,path);
  }finally{await rm(temp,{force:true});}
  return data;
}
function valid(data){
  return Array.isArray(data?.segments)&&data.segments.some(s=>s?.words?.length)
    &&data.segments.every(s=>Array.isArray(s?.words)&&s.words.every(w=>typeof w?.word==='string'
      &&Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.end>=w.start));
}
async function whisper(file,signal){
  const cwd=dirname(file);
  try{
    await run('whisper',[basename(file),'--model','base.en','--device','cpu','--fp16','False',
      '--word_timestamps','True','--output_format','json','--verbose','False'],{cwd,signal,timeout:7200000});
  }catch(e){
    if(e.message.startsWith('whisper is not installed'))throw Error('Install openai-whisper on PATH and restart, or import SRT / WebVTT in Captions and retry.');
    throw e;
  }
  return JSON.parse(await readFile(file.replace(/\.wav$/,'.json'),'utf8'));
}
