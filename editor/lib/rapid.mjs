import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {check,prepareTimeline} from './series-plan.mjs';
import {newEpisode,parseCaptions,formats} from './series.mjs';
import {newCaptions,presets} from './captions.mjs';
import {generateCaptions,scanSpeechPauses} from './caption-audio.mjs';
import {section,speechSuggestions} from './sections.mjs';
import {initialZoom,suggestions} from './zoom.mjs';
import {validateSettings} from './plan.mjs';

export const starters=[
  ['Quick Reel','vertical','MrBizNTech',true,true,true],
  ['Executive Insight','vertical','',true,true,true],
  ['Street Interview','vertical','Street Interview',true,true,false],
  ['YouTube Commentary','landscape','Podcast',true,false,true],
  ['Podcast','landscape','Podcast',true,false,false],
  ['Community Impact','vertical','On Another World',true,false,false],
  ['Product Demo','vertical','Cinematic',false,false,false]
].map(([name,aspect,style,pauses,fillers,motion],i)=>({id:'starter-'+i,name,aspect,style,pauses,fillers,motion,
  captions:true,source:'camera',campaignId:'',folder:'',auto:false}));

export function validateTemplate(t,store){
  check(typeof t?.name==='string'&&t.name.trim()&&t.name.length<=70,'Name your recording template.');
  check(Object.hasOwn(formats,t.aspect)&&(t.style===''||Object.hasOwn(presets,t.style)),'Check format and caption style.');
  check(['camera','voice'].includes(t.source)&&['captions','pauses','fillers','motion','auto'].every(k=>typeof t[k]==='boolean'),'Check recording preferences.');
  check(t.campaignId===''||store.campaigns.some(c=>c.id===t.campaignId),'Select an available series.');
  check(typeof t.folder==='string'&&(!t.folder||/^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}(\/[A-Za-z0-9][A-Za-z0-9 _-]{0,59})?$/.test(t.folder)),
    'Use Brand or Brand/Session with letters, numbers, spaces, hyphens and underscores.');
  check(!t.folder||!t.auto||t.source==='camera'||(!t.captions&&!t.pauses),'Automatic drafts need camera sound. Add a voiceover after import.');
  return Object.fromEntries(Object.keys(starters[0]).map(k=>[k,t[k]]));
}
const fields=['settings','captionTrack','production','episode'];
const capture=p=>Object.fromEntries(fields.map(k=>[k,p[k]??null]));
const signature=p=>createHash('sha256').update(JSON.stringify([capture(p),p.clips,p.interview])).digest('hex');
export function undoRapid(p){
  check(p.rapidUndo&&p.rapidUndo.after===signature(p),'The timeline changed since Rapid Edit. Keep the current edits or restore individual cuts in Captions.');
  for(const [k,v] of Object.entries(p.rapidUndo.before))if(v===null)delete p[k];else p[k]=v;
  delete p.rapidUndo;
}

export async function planRapid(p,t,store,dir,signal,applySeries,number,stage){
  check(p.clips.length,'Upload footage before running Rapid Edit.');
  check(!p.interview?.enabled,'Use Render interview or turn off interview mode first.');
  const before=structuredClone(capture(p)),original=signature(p);
  const series=store.campaigns.find(c=>c.id===t.campaignId);
  if(series){
    check(!p.episode||p.episode.campaignId===series.id,'This project belongs to another series. Choose its series or keep the current branding.');
    if(!p.episode){
      p.episode={...newEpisode(series.id,number),title:p.name,topic:p.name};
      if(p.settings.musicAssetId||p.settings.musicSequence?.length)p.episode.useMusic=false;
      if(p.settings.transition!=='cut')p.episode.useTransition=false;
      if(series.presetId){
        check(!p.settings.branded&&!p.settings.layout&&!p.settings.endCard&&!p.settings.introCard,
          'This project has custom graphics. Choose Keep current branding to preserve them.');
        applySeries(p,{...series,defaults:{...series.defaults,format:t.aspect}});
        if(before.settings.zoom?.events?.length)p.settings.zoom=structuredClone(before.settings.zoom);
        if(before.captionTrack) p.captionTrack=structuredClone(before.captionTrack);
      }
    }
  }
  if(!before.episode&&!p.production&&!p.settings.layout)p.settings.aspect=t.aspect;
  if(!before.episode&&p.episode&&p.clips.length>1&&before.settings.transition==='cut')p.episode.useTransition=false;
  const edit=prepareTimeline(p,store),voice=t.source==='voice';
  let cues=p.captionTrack?.cues??[];
  if(!cues.length)cues=p.episode?.cues??[];
  if(!cues.length&&p.settings.captionsAssetId){
    const a=p.assets.find(a=>a.id===p.settings.captionsAssetId&&a.role==='captions');
    check(a,'Choose available subtitles.');
    cues=parseCaptions(await readFile(join(dir,'media',a.storageName),'utf8'));
  }
  if(t.captions){
    const track=p.captionTrack??=newCaptions();
    if(t.style&&!before.captionTrack)track.style={...presets[t.style]};
    if(!cues.length){
      stage('Reading speech and generating captions');
      cues=await generateCaptions(edit,dir,voice,track.style.words,signal);
    }
    if(!track.cues.length)track.cues=cues.map(c=>({...c,id:c.id??randomUUID()}));
    track.enabled=true;
  }
  const cuts=p.settings.sections??=[];
  const add=c=>{if(c.b>c.a&&!cuts.some(x=>x.a<c.b&&x.b>c.a))cuts.push(c);};
  if(t.fillers)for(const c of speechSuggestions(cues))if(c.kind==='filler')add({a:c.a,b:c.b,kind:c.kind});
  if(t.pauses){
    stage('Checking long pauses');
    const {silences}=await scanSpeechPauses(edit,dir,voice,signal);
    for(const s of silences)if(s.end-s.start>=1.2&&s.end-s.start<edit.plan.duration-.1 &&
      !cues.some(c=>c.start<s.end-.16&&c.end>s.start+.16))add(section(s.start+.16,s.end-.16,'pause'));
  }
  if(t.motion&&cues.length){
    const z=p.settings.zoom??=initialZoom();
    z.events.push(...suggestions(cues,z,edit.plan).map(x=>x.move));
  }
  p.settings=validateSettings(p.settings);
  return target=>{
    check(signature(target)===original,'The timeline changed during Rapid Edit. Retry on the latest save.');
    for(const k of fields)if(p[k]!==undefined)target[k]=p[k];
    target.rapidUndo={before,after:signature(target)};
  };
}
