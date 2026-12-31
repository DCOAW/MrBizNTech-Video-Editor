import {mkdir,stat,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {run,probe} from './media.mjs';

export const proxyPath=(dir,id)=>join(dir,'proxies',id+'.mp4');

// One bounded encoder for the workspace. Originals remain the only render inputs.
export function proxyQueue(location){
  const jobs=new Map(), failed=new Map(), controller=new AbortController();
  let tail=Promise.resolve();
  function schedule(id,a){
    if(!['video','broll'].includes(a.role))return;
    if(jobs.has(a.id))return jobs.get(a.id).task;
    const dir=location(id), output=proxyPath(dir,a.id),temp=output+'.part.mp4';
    const signal=controller.signal;
    const task=tail.then(async()=>{
      signal.throwIfAborted();
      if(await stat(output).catch(()=>null))return;
      const width=a.displayWidth||a.width,height=a.displayHeight||a.height;
      const factor=Math.min(1,960/Math.max(width,height),540/Math.min(width,height));
      const size=[width,height].map(n=>Math.max(2,2*Math.round(n*factor/2))).join(':');
      await mkdir(join(dir,'proxies'),{recursive:true});
      await run('ffmpeg',['-nostdin','-v','error','-y','-protocol_whitelist','file,pipe','-threads','2','-i',join(dir,'media',a.storageName),
        '-map','0:v:0','-map','0:a:0?','-vf','scale='+size+':flags=fast_bilinear,setsar=1,fps=30',
        '-c:v','libx264','-preset','veryfast','-crf','25','-threads','2','-g','30','-pix_fmt','yuv420p',
        '-c:a','aac','-b:a','96k','-movflags','+faststart',temp],{signal,timeout:7200000});
      const meta=await probe(temp);
      if(!meta.hasVideo||Math.abs(meta.duration-a.duration)>.2)throw Error('Proxy duration mismatch.');
      await rename(temp,output);
    }).then(()=>failed.delete(a.id)).catch(e=>{
      failed.set(a.id,'Proxy unavailable for '+a.name+'. Using original. '+e.message.slice(0,160));
    }).finally(async()=>{await rm(temp,{force:true}).catch(()=>{});jobs.delete(a.id);});
    jobs.set(a.id,{id,task});tail=task;
    return task;
  }
  return {schedule,warning:a=>failed.get(a.id),busy:id=>[...jobs.values()].some(j=>j.id===id),
    async close(){controller.abort();await tail;}};
}
