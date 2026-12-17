import { scanTake } from './interview-scan.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { run, probe } from './media.mjs';
import { groupWords } from './captions.mjs';

// Assemble speech alone on the render clock. Never transcribe music or B-roll.
export async function speechWav({plan,snapshot},dir,voice,file,signal) {
  const assets=new Map(snapshot.assets.map(a=>[a.id,a]));
  const tracks=voice ? plan.voiceAssetIds.map(assetId=>({assetId,duration:assets.get(assetId).duration})) : plan.segments;
  if (!tracks.length || !tracks.some(t=>assets.get(t.assetId)?.hasAudio))
    throw new Error(voice?'Select a voiceover in Sound first.':'No camera audio. Select a voiceover or import subtitles.');
  const args=['-nostdin','-v','error','-filter_complex_threads','1'], filters=[];
  const skip=plan.interview?.cuts.map(({a,b})=>'between(n,'+a+','+(b-1)+')').join('+');
  const cut=!voice && skip ? "asetnsamples=n=1600:p=1,aselect='not("+skip+")',asetpts=N/SR/TB," : '';
  let prev;
  for (const [i,t] of tracks.entries()) {
    const a=assets.get(t.assetId);
    if (a.hasAudio) args.push('-protocol_whitelist','file,pipe','-ss',String(t.sourceStart??0),'-i',join(dir,'media',a.storageName));
    else args.push('-f','lavfi','-i','anullsrc=r=48000:cl=mono');
    filters.push('['+i+':a:0]asetpts=PTS-STARTPTS,aresample=48000,'+cut+
      'aformat=channel_layouts=mono,apad,atrim=duration='+t.duration.toFixed(6)+'[s'+i+']');
    if (!i) prev='[s0]';
    else {
      const joinFilter=!voice && plan.transitionSeconds ? 'acrossfade=d='+plan.transitionSeconds.toFixed(6) : 'concat=n=2:v=0:a=1';
      filters.push(prev+'[s'+i+']'+joinFilter+'[mix'+i+']');
      prev='[mix'+i+']';
    }
  }
  const delay=voice ? 'adelay='+Math.round(plan.settings.voiceStart*1000)+':all=1,' : '';
  filters.push(prev+delay+'aresample=16000,atrim=duration='+plan.duration.toFixed(6)+'[out]');
  await run('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[out]','-c:a','pcm_s16le',file],{signal,timeout:600000});
}

export async function generateCaptions(edit,dir,voice,limit,signal) {
  const cwd=await mkdtemp(join(tmpdir(),'herk-captions-'));
  try {
    await speechWav(edit,dir,voice,join(cwd,'speech.wav'),signal);
    try {
      await run('whisper',['speech.wav','--model','base.en','--device','cpu','--fp16','False',
        '--word_timestamps','True','--output_format','json','--verbose','False'],{cwd,signal,timeout:7200000});
    } catch(e) {
      if (e.message.startsWith('whisper is not installed')) throw new Error('Install openai-whisper on PATH and restart the editor, or import SRT / WebVTT.');
      throw e;
    }
    const {segments}=JSON.parse(await readFile(join(cwd,'speech.json'),'utf8'));
    const cues=groupWords(segments.flatMap(s=>s.words??[]),limit,edit.plan.duration);
    if (!cues.length) throw new Error('No timed speech detected. Check the audio source or import subtitles.');
    if (cues.length>3000) throw new Error('More than 3,000 groups. Increase words per caption or split the edit.');
    return cues;
  } finally { await rm(cwd,{recursive:true,force:true}); }
}

export async function scanSpeechPauses(edit,dir,voice,signal) {
  const cwd=await mkdtemp(join(tmpdir(),'herk-pauses-'));
  try {
    const file=join(cwd,'speech.wav');
    await speechWav(edit,dir,voice,file,signal);
    const {duration}=await probe(file);
    return await scanTake(file,Math.min(duration,edit.plan.duration),false,signal);
  } finally { await rm(cwd,{recursive:true,force:true}); }
}
