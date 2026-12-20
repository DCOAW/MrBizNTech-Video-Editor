// A variation is a composition of frame ranges from immutable, normally
// rendered HerkEdits timelines. Camera changes are applied to the source
// layer in a separate hook render, leaving the cached master body untouched.
import {mkdir,readFile,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {renderProject,run,probe} from './media.mjs';
import {hash,remapCues} from './smart-analysis.mjs';
import {parseCaptions} from './series.mjs';
import {srt} from './interview.mjs';

const frame=t=>Math.round(t*30),sec=n=>String(Number((n/30).toFixed(8)));
const argsBase=['-hide_banner','-loglevel','error','-nostdin','-y','-filter_complex_threads','1'];
async function exists(file){try{await stat(file);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function captions(dir){
  const path=join(dir,'captions.srt');
  const value=await exists(path)?await readFile(path,'utf8'):'';return value.trim()?parseCaptions(value):[];
}
async function cachedMaster({project,plan,projectDir,signal,onUpdate}){
  const cache=join(projectDir,'smart-renders'),key=hash({version:1,project,plan}),dir=join(cache,key),file=join(dir,'draft.mp4');
  await mkdir(cache,{recursive:true});
  if(await exists(join(dir,'complete.json'))&&await exists(file))return dir;
  const temp=dir+'.'+crypto.randomUUID()+'.tmp';
  try{
    const result=await renderProject({project,plan,projectDir,outputDir:temp,jobId:'master',signal,onUpdate});
    // Keep only reusable outputs. Segment encodes are disposable.
    const {readdir}=await import('node:fs/promises');
    for(const name of await readdir(temp))if(!['draft.mp4','captions.srt','thumbnail.png','edit-plan.json'].includes(name))
      await rm(join(temp,name),{recursive:true,force:true});
    await writeFile(join(temp,'complete.json'),JSON.stringify(result));
    await rm(dir,{recursive:true,force:true});await rename(temp,dir);return dir;
  }finally{await rm(temp,{recursive:true,force:true});}
}
export async function renderVariation({project,plan,projectDir,jobId,signal,onUpdate}){
  const v=plan.variation,o=v.config,dir=join(projectDir,'jobs',jobId),master={...plan,exportDuration:v.masterDuration};
  delete master.variation;
  await mkdir(dir,{recursive:true});
  let hookTemp;
  try{
    const masterDir=await cachedMaster({project,plan:master,projectDir,signal,onUpdate:p=>onUpdate({...p,progress:.02+p.progress*.43,stage:'Master · '+p.stage})});
    const masterFile=join(masterDir,'draft.mp4');
    let hookDir=masterDir;
    if(v.hookWindow&&(v.hookSnapshot||hash(v.hookPlan)!==hash(master))){
      hookTemp=join(dir,'hook-work');
      await renderProject({project:v.hookSnapshot??project,plan:v.hookPlan,projectDir,outputDir:hookTemp,jobId,signal,onUpdate:p=>onUpdate({...p,progress:.45+p.progress*.32,stage:'Hook · '+p.stage})});
      hookDir=hookTemp;
    }
    const parts=[...(v.hookWindow?[{...v.hookWindow,dir:hookDir,hook:true}]:[]),...v.body.map(w=>({...w,dir:masterDir,hook:false}))];
    const args=[...argsBase],filters=[],lengths=[];
    for(const [i,p] of parts.entries()){
      const count=frame(p.end)-frame(p.start);if(count<=0)throw Error('A variation range is empty.');
      lengths.push(count);
      args.push('-ss',sec(frame(p.start)),'-i',join(p.dir,'draft.mp4'));
      filters.push('['+i+':v]setpts=PTS-STARTPTS,fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame='+count+',format=yuv420p,setsar=1,settb=1/30,setpts=N,fps=30[v'+i+']');
      filters.push('['+i+':a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=end_sample='+(count*1600)+',asetpts=N/SR/TB[a'+i+']');
    }
    if(!parts.length)throw Error('Nothing to export.');
    const hasHook=Boolean(v.hookWindow),bodyStart=hasHook?1:0;
    let video='[v0]',audio='[a0]';
    if(parts.length>1){
      filters.push(parts.map((_,i)=>'[a'+i+']').join('')+'concat=n='+parts.length+':v=0:a=1[wholeaudio]');audio='[wholeaudio]';
      const bodyCount=parts.length-bodyStart;
      if(hasHook&&o.transition!=='cut'&&bodyCount){
        let body='[v1]';
        if(bodyCount>1){filters.push(parts.slice(1).map((_,i)=>'[v'+(i+1)+']').join('')+'concat=n='+bodyCount+':v=1:a=0,settb=1/30,setpts=N,fps=30[body]');body='[body]';}
        const overlap=Math.min(frame(o.transitionSeconds),lengths[0]-1,lengths.slice(1).reduce((a,b)=>a+b,0));
        if(overlap>0){
          // Freeze the first body frame underneath the hook exit. Speech and
          // body frames are retained in full; audio stays on a straight join.
          filters.push(body+'tpad=start_mode=clone:start='+overlap+',settb=1/30,setpts=N,fps=30[entry]');
          filters.push('[v0][entry]xfade=transition='+o.transition+':duration='+sec(overlap)+':offset='+sec(lengths[0]-overlap)+'[joined]');
          video='[joined]';
        }
      }
      if(video==='[v0]'){filters.push(parts.map((_,i)=>'[v'+i+']').join('')+'concat=n='+parts.length+':v=1:a=0[joined]');video='[joined]';}
    }
    if(v.kind!=='control'&&v.sound&&hasHook){
      const i=parts.length,delay=Math.round(Math.min(o.soundStart,Math.max(0,lengths[0]/30-.05))*1000),duration=Math.min(o.soundDuration,lengths[0]/30-delay/1000);
      args.push('-protocol_whitelist','file,pipe','-i',join(projectDir,'..','brand-assets',v.sound.id));
      const gain=o.soundVolume*({None:0,Minimal:.65,Professional:.8,Energetic:1,Cinematic:.85,'High-energy social':1}[o.audioIntensity]??1);
      const fade=Math.min(.07,duration/3);
      filters.push('['+i+':a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration='+duration+',afade=t=in:d='+fade+',afade=t=out:st='+(duration-fade)+':d='+fade+',volume='+gain+',adelay='+delay+':all=1[sfx]');
      filters.push(audio+'[sfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=.84:level=false:latency=true[mixed]');audio='[mixed]';
    }
    const total=lengths.reduce((sum,n)=>sum+n,0),outputFrames=Math.min(total,frame(plan.exportDuration));
    const fadeFrames=Math.min(frame(o.endSeconds),Math.floor(total/2));
    const end=v.kind==='control'||o.endTransition==='none'||v.preview?'':',fade=t=out:s='+(total-fadeFrames)+':n='+fadeFrames+':color='+o.endTransition;
    filters.push(video+'fps=30,tpad=stop_mode=clone:stop=1,trim=end_frame='+outputFrames+',setpts=PTS-STARTPTS'+end+'[videoout]');
    filters.push(audio+'apad,atrim=end_sample='+(outputFrames*1600)+',asetpts=PTS-STARTPTS[audioout]');
    onUpdate({progress:.79,stage:'Composing approved hook and body'});
    await run('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[videoout]','-map','[audioout]','-t',sec(outputFrames),'-c:v','libx264','-preset','veryfast','-crf','20','-threads','2','-c:a','aac','-ar','48000','-movflags','+faststart','-progress','pipe:1',join(dir,'draft.mp4')],{signal,timeout:7200000,onProgress:t=>onUpdate({progress:Math.min(.98,.79+.19*t/(outputFrames/30)),stage:'Encoding variation'})});
    const output=await probe(join(dir,'draft.mp4'));
    if(!output.hasVideo||!output.hasAudio||output.width!==plan.width||output.height!==plan.height||Math.abs(output.duration-outputFrames/30)>.15)throw Error('Variation output does not match expected duration, streams or canvas.');
    const masterCues=await captions(masterDir),hookCues=hookDir===masterDir?masterCues:await captions(hookDir);
    let elapsed=0,subtitles=[];
    for(const p of parts){
      const rows=remapCues(p.hook?hookCues:masterCues,[p]);
      subtitles.push(...rows.map(c=>({...c,start:c.start+elapsed,end:c.end+elapsed})));
      elapsed+=p.end-p.start;
    }
    subtitles=subtitles.filter(c=>c.start<outputFrames/30).map(c=>({...c,end:Math.min(c.end,outputFrames/30)})).filter(c=>c.end-c.start>=1/30-1e-7);
    if(subtitles.length)await writeFile(join(dir,'captions.srt'),srt(subtitles));
    await writeFile(join(dir,'edit-plan.json'),JSON.stringify(plan,null,2));
    await run('ffmpeg',[...argsBase,'-ss',sec(Math.min(outputFrames-1,15)),'-i',join(dir,'draft.mp4'),'-frames:v','1','-vf','scale=360:-2','-threads','1',join(dir,'thumbnail.png')],{signal,timeout:30000});
    return {duration:output.duration,width:output.width,height:output.height,extension:'mp4',captions:subtitles.length>0};
  }finally{if(hookTemp)await rm(hookTemp,{recursive:true,force:true});}
}
