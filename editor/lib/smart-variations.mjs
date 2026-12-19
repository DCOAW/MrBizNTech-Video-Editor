import {hash,remapCues} from './smart-analysis.mjs';
import {prepare} from './series-plan.mjs';
import {variantProject} from './production.mjs';
import {newCaptions} from './captions.mjs';
import {precise,initialZoom,windowsFor,validateZoom} from './zoom.mjs';
import {assemblySeconds} from './sections.mjs';
import {newLayer,emptyStudio,worldBox} from './brand-layers.mjs';
import {captionBox} from './caption-studio.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message);};
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const frame=t=>Math.round(t*30),sec=n=>n/30,clone=structuredClone;
import {variationOptions} from './smart-options.mjs';
export function smartState(p){return p.smart??={version:1,analyses:[],masters:{},variations:[],library:[],batches:[],preferences:{}};}
export function publicSmart(p){
  const s=smartState(p);
  return {version:s.version,analyses:s.analyses,variations:s.variations.map(({history,...v})=>({...v,historyCount:history?.length??0,historyRevisions:(history??[]).map(h=>h.revision)})),library:s.library,batches:s.batches,preferences:s.preferences};
}
export function rememberMaster(state,master){state.masters[master.id]??=master;return state.masters[master.id];}
export function findCandidate(state,id){
  for(const a of state.analyses)for(const r of a.results){const item=[...r.hooks,...r.clips].find(h=>h.id===id);if(item)return {item,cues:r.cues,analysisId:a.id};}
  throw Error('Analyze or select an available saved clip first.');
}
export function validateCandidate(h,master,plan){
  check(h&&h.ref.masterId===master.id&&['source','timeline'].includes(h.ref.kind)&&finite(h.start,0,7200)&&finite(h.end,h.start+1/30,7200),'Invalid hook reference.');
  const duration=h.ref.kind==='timeline'?(plan.cleanup?.frames??frame(plan.duration))/30:master.project.assets.find(a=>a.id===h.ref.assetId&&['video','broll'].includes(a.role))?.duration;
  check(Number.isFinite(duration)&&h.end<=duration+.00001&&Math.abs(h.start*30-frame(h.start))<1e-5&&Math.abs(h.end*30-frame(h.end))<1e-5,'Hook is outside the saved footage or not on the edit frame clock.');
}
function effectConfig(o,index){
  if(o.strategy==='controlled')return o;
  const style=clone(o);
  if(o.creative.includes('motion'))style.motion=[o.motion,'Quick punch-in','Slow cinematic push','Static camera'][index%4];
  if(o.creative.includes('transition'))style.transition=[o.transition,'cut','fade','slideleft'][index%4];
  if(o.creative.includes('sound')&&index%2)style.soundVolume*=.5;
  return style;
}
function makeVariation(state,master,chosen,o,index,batch,kind='variation'){
  const config=effectConfig(o,index);
  const brand=master.project.production?.kit??master.studio.kits[0];
  if(config.autoSound&&!config.soundId&&config.audioIntensity!=='None'){
    const a=master.studio.assets.find(a=>brand?.sounds.includes(a.id)&&a.license?.trim());
    if(a){config.soundId=a.id;config.soundLicense=a.license;}
  }
  if(config.audioIntensity==='None')config.soundId='';
  if(config.soundId){
    const a=master.studio.assets.find(a=>a.id===config.soundId&&a.type==='sounds');
    check(a&&(config.soundLicense.trim()||a.license?.trim()),'Choose an available sound and record its license or ownership.');
  }
  return {id:crypto.randomUUID(),kind,name:kind==='control'?'Control':(kind==='clip'?'Clip ': 'Variation ')+String(index+1).padStart(2,'0'),
    masterId:master.id,batchId:batch,revision:1,linked:true,locked:false,locks:[],status:'pending',hook:chosen?.item??null,analysisId:chosen?.analysisId??null,cues:chosen?.cues??[],
    config,history:[],performance:[],createdAt:new Date().toISOString()};
}
export function generateBatch(state,master,input){
  const o=variationOptions(input.options),batch=crypto.randomUUID(),selected=input.ids??[];
  check(Array.isArray(selected)&&selected.length<=250,'Choose up to 250 hook candidates.');
  const candidates=selected.length?selected.map(id=>findCandidate(state,id)):state.analyses.filter(a=>a.masterId===master.id).flatMap(a=>a.results.flatMap(r=>r.hooks.map(item=>({item,cues:r.cues,analysisId:a.id}))));
  const eligible=[...new Map(candidates.filter(({item:h})=>h.ref.masterId===master.id&&h.duration>=o.min-1e-7&&h.duration<=o.max+1e-7&&(!o.categories.length||o.categories.includes(h.category))).map(c=>[c.item.id,c])).values()];
  if(!selected.length)eligible.sort((a,b)=>(b.item.attention-Math.abs(b.item.duration-o.target)*.02)-(a.item.attention-Math.abs(a.item.duration-o.target)*.02));
  const distinct=[];
  for(const c of eligible){
    if(o.unique&&distinct.some(x=>x.item.ref.kind===c.item.ref.kind&&x.item.ref.assetId===c.item.ref.assetId&&Math.max(x.item.start,c.item.start)<Math.min(x.item.end,c.item.end)))continue;
    distinct.push(c);
  }
  check(distinct.length,'No matching hooks. Analyze more footage or adjust duration/categories.');
  const choices=o.unique?distinct.slice(0,o.count):Array.from({length:o.count},(_,i)=>distinct[i%distinct.length]);
  const created=choices.map((c,i)=>makeVariation(state,master,c,o,i,batch));
  if(o.control)created.push(makeVariation(state,master,null,o,created.length,batch,'control'));
  check(state.variations.length+created.length<=200,'Archive or delete variations before exceeding 200.');
  state.variations.push(...created);
  state.batches.push({id:batch,masterId:master.id,options:o,ids:created.map(v=>v.id),requested:o.count,generated:choices.length});
  return created;
}
export function createClip(state,id,input){
  const chosen=findCandidate(state,id),master=state.masters[chosen.item.ref.masterId];
  check(master,'The saved clip revision is missing.');
  const v=makeVariation(state,master,chosen,variationOptions({...input,motion:'Static camera',transition:'cut',outro:false}),state.variations.length,crypto.randomUUID(),'clip');
  check(state.variations.length<200,'Too many variations.');state.variations.push(v);return v;
}
const components=['hook','motion','peak','speed','focusX','focusY','easing','transition','transitionSeconds','endTransition','endSeconds','soundId','soundVolume','soundStart','soundDuration','headline','captionStyle','repeat','outro'];
function version(v){
  const {history,...copy}=v;(v.history??=[]).push(clone(copy));if(v.history.length>25)v.history.shift();v.revision++;
}
export function editVariation(state,id,op,input,currentMaster){
  const v=state.variations.find(v=>v.id===id);
  check(v,'Variation not found.');
  if(op==='lock'){v.locked=Boolean(input.locked);return v;}
  if(op==='approve'){check(['approved','rejected','pending'].includes(input.status),'Choose review status.');v.status=input.status;return v;}
  if(op==='performance'){
    const data={platform:String(input.platform??'').slice(0,80),date:String(input.date??'').slice(0,10)};
    for(const k of ['views','retention3','watchTime','completion','shares','saves','engagement','ctr'])if(input[k]!==undefined&&input[k]!==''){check(finite(input[k],0,k==='retention3'||k==='completion'||k==='ctr'?100:1e12),'Invalid performance metric.');data[k]=input[k];}
    check(data.platform&&/^\d{4}-\d{2}-\d{2}$/.test(data.date),'Enter platform and date.');v.performance.push({...data,revision:v.revision});return v;
  }
  if(op==='duplicate'){
    check(state.variations.length<200,'Too many variations.');const copy=clone(v);copy.id=crypto.randomUUID();copy.name=(v.name+' copy').slice(0,100);copy.revision=1;copy.history=[];copy.performance=[];copy.status='pending';copy.locked=false;state.variations.push(copy);return copy;
  }
  check(!v.locked,'Unlock this variation before changing it.');
  if(op==='delete'){state.variations=state.variations.filter(x=>x!==v);return null;}
  if(op==='restore'){
    const old=v.history.find(h=>h.revision===input.revision);check(old,'Revision is no longer available.');
    version(v);const {revision,history}=v;Object.assign(v,clone(old),{revision,history,status:'pending'});return v;
  }
  if(op==='detach'||op==='link'){version(v);v.linked=op==='link';return v;}
  if(op==='sync'){
    check(v.linked,'Link the variation before synchronizing.');
    const old=state.masters[v.masterId],next=currentMaster;
    check(next,'Master unavailable.');
    const timelineKey=m=>hash([m.project.clips,m.project.assets,m.project.settings.sections,m.project.settings.broll,m.project.settings.transition,m.project.settings.transitionSeconds,m.project.settings.mode,m.project.settings.targetSeconds,m.project.settings.voiceSequence,m.project.settings.voiceAssetId,m.project.settings.voiceStart,m.project.interview,m.project.captionTrack?.cues,m.project.episode?.cues,m.project.episode?.rules,m.project.production?.kit?.transition,m.studio.kits[0]?.transition]);
    const replacement=input.hookId?findCandidate(state,input.hookId):null;
    check(!replacement||replacement.item.ref.masterId===next.id,'Replacement must belong to the updated master.');
    check(replacement||!v.hook||v.hook.ref.kind==='source'||timelineKey(old)===timelineKey(next),'Master timing or speech changed. Reanalyze and choose a replacement hook when syncing.');
    version(v);rememberMaster(state,next);v.masterId=next.id;
    if(replacement)Object.assign(v,{hook:replacement.item,cues:replacement.cues,analysisId:replacement.analysisId});
    else if(v.hook)v.hook={...v.hook,ref:{...v.hook.ref,masterId:next.id}};
    v.status='pending';return v;
  }
  check(['edit','regenerate'].includes(op),'Unknown variation operation.');
  const proposed=variationOptions({...v.config,...input.options}),locks=input.locks??v.locks;
  check(Array.isArray(locks)&&locks.every(k=>components.includes(k)),'Invalid component lock.');
  if(op==='regenerate')for(const k of v.locks)if(k!=='hook')proposed[k]=v.config[k];
  let hook=v.hook,cues=v.cues,analysisId=v.analysisId;
  if(input.hookId&&!(op==='regenerate'&&v.locks.includes('hook'))){
    const c=findCandidate(state,input.hookId);check(c.item.ref.masterId===v.masterId,'Select a hook from the same master revision.');
    hook=c.item;cues=c.cues;analysisId=c.analysisId;
  }
  if(input.trim&&hook){
    check(!(op==='regenerate'&&v.locks.includes('hook')),'Hook is locked.');
    const a=sec(frame(input.trim.start)),b=sec(frame(input.trim.end));
    check(finite(a,hook.start,hook.end)&&finite(b,a+1/30,hook.end),'Manual trim must stay within the selected candidate.');
    hook={...hook,start:a,end:b,duration:b-a,transcript:remapCues(cues,[{start:a,end:b}]).map(c=>c.text).join(' '),boundaryConfidence:.3,reason:'Manual trim; review speech continuity.'};
  }
  const name=input.name??v.name;check(typeof name==='string'&&name.trim()&&name.length<=100,'Enter a variation name.');
  version(v);Object.assign(v,{config:proposed,hook,cues,analysisId,locks:[...new Set(locks)],name,status:'pending'});return v;
}
export function manifest(state,ids){
  return state.variations.filter(v=>!ids||ids.includes(v.id)).map(({history,cues,...v})=>clone(v));
}
function sourceMotion(plan,start,end,o){
  if(o.motion==='Static camera')return [];
  const cuts=plan.cleanup?.cuts??[],a=assemblySeconds(start,cuts),b=assemblySeconds(Math.max(start,end-1/30),cuts)+1/30;
  const available=windowsFor(plan).map(s=>({start:Math.max(s.start,a),end:Math.min(s.end,b)})).filter(s=>s.end-s.start>=.6);
  const slot=available.sort((x,y)=>(y.end-y.start)-(x.end-x.start))[0];
  if(!slot)return [];
  const begin=frame(slot.start),finish=frame(slot.end),n=o.motion==='Double punch-in'&&finish-begin>=36?2:1;
  const zooms=[];
  for(let i=0;i<n;i++){
    const startFrame=begin+Math.floor((finish-begin)*i/n),limit=begin+Math.floor((finish-begin)*(i+1)/n);
    const length=['Slow cinematic push','Progressive zoom','Zoom-out reveal','Subtle handheld movement'].includes(o.motion)?limit-startFrame:Math.min(limit-startFrame,Math.max(18,frame(o.speed*3)));
    const peakFrame=startFrame+Math.max(1,Math.min(length-2,frame(o.motion==='Slow cinematic push'?length/30*.75:o.speed)));
    const e=precise({start:sec(startFrame),end:sec(startFrame+length),peak:o.peak,focus:'Custom focus point'});
    Object.assign(e,{peakTime:sec(peakFrame),hold:sec(Math.max(0,Math.min(6,startFrame+length-peakFrame-1))),x:o.focusX,y:o.focusY,panX:o.focusX,panY:o.focusY,easeIn:o.easing,easeOut:'ease-in-out cubic'});
    if(o.motion==='Zoom-out reveal')Object.assign(e,{initial:o.peak,hold:0});
    if(o.motion==='Subtle handheld movement')Object.assign(e,{pan:true,panX:Math.min(1,o.focusX+.04),panY:Math.min(1,o.focusY+.025)});
    zooms.push(e);
  }
  return zooms;
}
function captionText(plan,head,start,end){
  if(!head)return;
  const s=plan.settings,brand=s.branded??=emptyStudio();
  const layout=s.layout,caption=plan.captionTrack&&captionBox(plan.captionTrack,layout);
  const regions=[{x:.12,y:.18,w:.68,h:.09},{x:.12,y:.56,w:.68,h:.09},{x:.12,y:.68,w:.68,h:.09}];
  const occupied=brand.layers.filter(l=>l.visible&&l.start<end&&(l.end===null||l.end>start)).map(l=>worldBox(brand,l,layout));
  if(caption)occupied.push(caption);
  // Legacy titles and captions reserve the top/bottom thirds.
  if(plan.studio?.scenes.some(s=>s.start<end&&s.end>start))occupied.push({x:0,y:.12,w:1,h:.22},{x:0,y:.63,w:1,h:.3});
  if(plan.captionsAssetId||plan.captionTrack?.enabled&&!caption)occupied.push({x:0,y:.68,w:1,h:.28});
  const box=regions.find(b=>!occupied.some(c=>c&&b.x<c.x+c.w&&c.x<b.x+b.w&&b.y<c.y+c.h&&c.y<b.y+b.h));
  check(box,'No clear hook headline area. Move existing overlays or leave the hook headline blank.');
  const layer=newLayer('headline');Object.assign(layer,{name:'Hook headline',box,text:head,start,end,enter:'fade',exit:'fade'});
  layer.style.size=56;layer.style.align='center';layer.style.accent=plan.studio?.brand.gold??'#ffffff';layer.style.font=plan.studio?.brand.primary??'sans';
  brand.layers.push(layer);
}
function changeHookPlan(plan,start,end,o,warnings){
  const result=clone(plan),cuts=plan.cleanup?.cuts??[];
  const a=assemblySeconds(start,cuts),b=assemblySeconds(Math.max(start,end-1/30),cuts)+1/30;
  const moves=sourceMotion(result,start,end,o);
  if(moves.length){
    const z=result.settings.zoom??initialZoom();
    const others=z.events.filter(e=>!moves.some(m=>e.start<m.end&&e.end>m.start));
    result.settings.zoom=validateZoom({...z,events:[...others,...moves].sort((x,y)=>x.start-y.start).slice(0,24)});
  }else if(o.motion!=='Static camera')warnings.push('No uninterrupted primary footage for zoom; static framing retained.');
  if(o.captionStyle&&result.captionTrack)result.captionTrack.style={...result.captionTrack.style,...o.captionStyle};
  captionText(result,o.headline,a,b);
  // Do not mask the extracted hook with a full-frame intro card.
  if(result.settings.introCard?.enabled&&start<result.settings.introCard.seconds){result.settings.introCard.enabled=false;warnings.push('Intro card disabled during hook footage; body intro remains intact.');}
  return result;
}
function sourceHook(master,h,v,aspect,quality){
  const p=variantProject(clone(master.project),aspect),asset=p.assets.find(a=>a.id===h.ref.assetId),settings=p.settings;
  if(!p.production&&settings.aspect!==aspect){settings.aspect=aspect;if(settings.layout)settings.layout.custom=null;}
  p.assets=p.assets.map(a=>a.id===asset.id?{...a,role:'video'}:a);
  p.clips=[{assetId:asset.id,inSeconds:h.start,outSeconds:h.end}];p.interview=undefined;
  Object.assign(settings,{quality,mode:'join',transition:'cut',instructions:'',sections:null,broll:[],overlays:[],voiceAssetId:null,voiceSequence:null,musicAssetId:null,musicSequence:null,captionsAssetId:null,zoom:null,endCard:null,introCard:null,originalVolume:1});
  if(settings.branded)settings.branded.layers=settings.branded.layers.filter(l=>['logo','series','gradient','panel','divider'].includes(l.kind)&&l.start===0&&l.end===null);
  if(p.episode){p.episode={...p.episode,cues:[],rules:[],effects:[],useMusic:false,useTransition:false,templates:Object.fromEntries(Object.entries(master.studio.kits[0]?.templates??{}).map(([k,t])=>[k,{...t,enabled:false}]))};}
  p.captionTrack={...(p.captionTrack??newCaptions()),enabled:v.cues.length>0,cues:remapCues(v.cues,[{start:h.start,end:h.end}])};
  return prepare(p,master.studio);
}
export function prepareVariation(master,v,aspect,quality,preview=null){
  check(master&&master.id===v.masterId,'Missing pinned master revision.');
  const p=variantProject(clone(master.project),aspect);
  p.settings.quality=quality;
  if(!p.production&&p.settings.aspect!==aspect){p.settings.aspect=aspect;if(p.settings.layout)p.settings.layout.custom=null;}
  const {plan,snapshot}=prepare(p,master.studio);
  plan.exportDuration??=plan.duration;
  check(plan.settings.layout?.codec!=='mov','Smart variation exports currently require an opaque MP4 canvas.');
  const story=(plan.cleanup?.frames??frame(plan.duration))/30,masterDuration=plan.exportDuration??plan.duration,o=variationOptions(v.config);
  let h=v.hook?clone(v.hook):null;
  if(h)validateCandidate(h,master,plan);
  if(v.kind==='control'){h=null;o.soundId='';o.outro=true;o.endTransition='none';}
  const warnings=[];
  if(o.repeat==='recommend'&&h)warnings.push('Continuity recommendation: retain the original body for context.');
  if(o.repeat==='condensed'&&h){
    const shorter=v.cues.filter(c=>c.start>=h.start-1e-7&&c.end<=h.end+1e-7&&c.end-h.start>=1&&c.end-h.start<=h.duration*.75&&/[.!?]$/.test(c.text.trim())).at(-1);
    if(shorter){h.end=sec(frame(shorter.end));h.duration=h.end-h.start;}
    else warnings.push('No complete shorter phrase found. Full hook retained.');
  }
  let body=v.kind==='clip'?[]:[{start:0,end:story}];
  if(h&&v.kind!=='clip'&&o.repeat==='seamless'){
    check(h.ref.kind==='timeline','Seamless extraction is available only for hooks from the edited timeline.');
    check(h.boundaryConfidence>=.5,'Low-confidence hook boundary. Use cold open or manually review and choose a complete statement.');
    body=[{start:0,end:h.start},{start:h.end,end:story}].filter(w=>w.end-w.start>=1/30-1e-7);
    warnings.push('Original hook occurrence removed. Review the remaining sentence and narrative continuity.');
  }
  const introLength=h?h.duration:0,card=v.kind==='clip'||!o.outro?0:Math.max(0,masterDuration-story);
  let remaining=o.maxDuration===null||v.kind==='control'&&o.strategy==='controlled'?Infinity:sec(frame(o.maxDuration))-introLength-card;
  if(remaining<0)throw Error('Hook and outro alone exceed the maximum video duration.');
  const bodyDuration=body.reduce((sum,w)=>sum+w.end-w.start,0);
  if(bodyDuration>remaining+1e-6){
    check(o.trimBody,'Maximum duration would trim the master. Enable body trimming explicitly.');
    body=body.flatMap(w=>{const length=Math.min(w.end-w.start,remaining);remaining-=length;return length>=1/30-1e-7?[{...w,end:w.start+length}]:[];});warnings.push('Body shortened to the selected duration; review context.');
  }
  if(card>1/30)body.push({start:story,end:masterDuration});
  if(v.kind==='control')body=[{start:0,end:o.outro?masterDuration:story}];
  let hookPlan=null,hookSnapshot=null,hookWindow=null;
  if(h){
    if(h.ref.kind==='source'){
      const raw=sourceHook(master,h,v,aspect,quality);hookSnapshot=raw.snapshot;
      hookPlan=changeHookPlan(raw.plan,0,raw.plan.duration,o,warnings);hookWindow={start:0,end:raw.plan.duration};
    }else{
      hookPlan=changeHookPlan(plan,h.start,h.end,o,warnings);hookWindow={start:h.start,end:h.end};
    }
  }
  const total=(hookWindow?hookWindow.end-hookWindow.start:0)+body.reduce((sum,w)=>sum+w.end-w.start,0);
  check(total>=1/30&&total<=7200,'Variation duration must be within two hours.');
  const sound=o.soundId?master.studio.assets.find(a=>a.type==='sounds'&&a.id===o.soundId):null;
  check(!o.soundId||sound&&(o.soundLicense.trim()||sound.license?.trim()),'Missing sound effect or license. Choose a licensed library sound.');
  const metadata={id:v.id,revision:v.revision,masterId:master.id,name:v.name,kind:v.kind,hook:h,hookWindow,body,config:o,masterDuration,preview,computedDuration:total,warnings,sound:sound&&{id:sound.id,name:sound.name},hookPlan,hookSnapshot};
  const fileBase=[master.project.production?.kit?.name??master.studio.kits[0]?.name??master.project.name,master.project.episode&&'Episode'+String(master.project.episode.number).padStart(2,'0'),v.name,h?.category].filter(Boolean).join('_').replace(/[^a-zA-Z0-9_-]+/g,'').slice(0,140);
  return {plan:{...plan,exportDuration:preview?Math.min(preview==='hook'?introLength||total:preview,total):total,variation:metadata},snapshot,fileBase};
}
