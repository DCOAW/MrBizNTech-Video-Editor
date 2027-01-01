import {randomUUID} from 'node:crypto';
import {lstat,mkdir,readdir,readFile,open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {digest} from './speech-cache.mjs';
import {starters,validateTemplate} from './rapid.mjs';
import {presets} from './captions.mjs';

async function directory(root,folder){
  let path=root;
  for(const part of ['',...folder.split('/')]){
    if(part)path=join(path,part);
    try{await mkdir(path,{recursive:!part});}catch(e){if(e.code!=='EEXIST')throw e;}
    if(!(await lstat(path)).isDirectory())throw Error('Inbox folders must be real directories. Remove symbolic links.');
  }
  return path;
}

export async function openInbox({root,dataDir,recovered,store,atomic,importVideo,runRapid,available,interval=5000,maxBytes}){
  const config=join(dataDir,'recording-templates.json'),receipts=join(dataDir,'inbox-receipts.json');
  const load=async(path,fallback)=>{
    try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}
  };
  let custom=await load(config,[]),seen=await load(receipts,{}),saving=Promise.resolve();
  for(const [receipt,id] of recovered)seen[receipt]=id;
  const pending=new Map(),events=[],errors=new Map();
  let current,closed=false;
  const templates=()=>[...starters,...custom];
  const view=()=>({root,templates:templates(),styles:Object.keys(presets),events,errors:[...errors.values(),...[...pending.values()].map(v=>v.error).filter(Boolean)],
    series:store().campaigns.map(({id,name,kitId})=>({id,name,brand:store().kits.find(k=>k.id===kitId)?.name}))});
  function update({op,template,id}){
    saving=saving.catch(()=>{}).then(async()=>{
      const next=custom.filter(t=>t.id!==id);
      if(id&&next.length===custom.length)throw Error('Choose a saved custom template.');
      if(op==='save'){
        const item=validateTemplate(template,store());
        item.id=id||randomUUID();item.folder=item.folder.trim();item.name=item.name.trim();
        if(item.folder){
          if(next.some(t=>t.folder.toLowerCase()===item.folder.toLowerCase()))throw Error('This folder already has a template.');
          await directory(root,item.folder);
        }
        next.push(item);
      }else if(op!=='delete'||!id)throw Error('Choose a template action.');
      await atomic(config,next);custom=next;errors.delete(id);
      return view();
    });
    return saving;
  }

  const stamp=s=>[s.ino,s.size,s.mtimeMs,s.ctimeMs].join('-');
  async function poll(){
    const listed=new Set();
    for(const t of custom){
      if(!t.folder||closed)continue;
      try{
        validateTemplate(t,store());
        const dir=await directory(root,t.folder);
        for(const entry of await readdir(dir,{withFileTypes:true})){
          if(closed||!custom.includes(t))return;
          if(!entry.isFile()||entry.name.startsWith('.')||!/(?:\.mp4|\.mov|\.webm|\.mkv|\.m4v)$/i.test(entry.name))continue;
          const path=join(dir,entry.name);
          try{
            const info=await lstat(path);
            if(!info.isFile()||!info.size)continue;
            listed.add(path);
            const last=pending.get(path),key=stamp(info);
            if(last?.key!==key){pending.set(path,{key,count:0});continue;}
            if(last.done||++last.count<2||!available()||Date.now()<last.retryAt)continue;
            if(info.size>maxBytes)throw Error('File exceeds upload limit: '+entry.name);
            const handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
            try{
              if(stamp(await handle.stat())!==key)continue;
              const hash=await digest(handle.createReadStream({autoClose:false,start:0}));
              const receipt=t.folder+'/'+hash;
              if(!Object.hasOwn(seen,receipt)){
                if(closed||!custom.includes(t)||stamp(await lstat(path))!==key)continue;
                const project=await importVideo(t,entry.name,handle.createReadStream({autoClose:false,start:0}),hash,receipt,
                  async()=>!closed&&custom.includes(t)&&stamp(await lstat(path))===key);
                seen[receipt]=project.id;
                await atomic(receipts,seen);
                const event={name:entry.name,id:project.id,status:'Imported'};
                events.unshift(event);events.splice(20);
                if(t.auto&&!closed){
                  event.status='Preparing draft';
                  try{await runRapid(project.id,t);event.status='Draft submitted';}
                  catch(e){event.status=e.message;}
                }
              }
              last.done=true;delete last.error;
            }finally{await handle.close();}
          }catch(e){
            const last=pending.get(path);
            if(last){last.retryAt=Date.now()+60000;last.error=entry.name+' — '+e.message;}
          }
        }
        errors.delete(t.id);
      }catch(e){errors.set(t.id,t.folder+' — '+e.message);}
    }
    for(const path of pending.keys())if(!listed.has(path))pending.delete(path);
  }
  function tick(){
    if(!current&&!closed)current=poll().finally(()=>{current=null;});
    return current;
  }
  const timer=setInterval(tick,interval);timer.unref();
  return {view,update,tick,find:id=>templates().find(t=>t.id===id),
    async close(){closed=true;clearInterval(timer);await current;await saving.catch(()=>{});}};
}
