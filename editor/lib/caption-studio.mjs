import {fonts} from './overlay-design.mjs';

export const placements={inherit:'Use layout / legacy anchor',top:'Top section',bottom:'Bottom section',videoTop:'Inside video · top',videoCenter:'Inside video · center',videoBottom:'Inside video · bottom',custom:'Custom coordinates'};
export const animations={static:'Static',fade:'Fade',pop:'Subtle pop',slide:'Slide up',active:'Active word highlight',reveal:'Phrase reveal'};
export const extraStyle={weight:700,keyword:'#FAAF3C',spacing:0,leading:1.22,maxWidth:820,radius:0,animation:'static',motionDuration:.22,intensity:.55};
export const dnyStyle={...extraStyle,font:'arial',size:52,color:'#FFFFFF',accent:'#FFFFFF',background:'#252525',opacity:0,padding:12,outline:2,shadow:0,position:'bottom',align:'center',lines:2,words:6,uppercase:false,highlight:false};
export const studioPresets={
  'Clean professional':dnyStyle,'Keyword emphasis':{...dnyStyle,weight:800},
  'Active word highlight':{...dnyStyle,highlight:true,animation:'active',accent:'#FAAF3C'},
  'Bold short-form':{...dnyStyle,font:'archivo',size:70,words:4,uppercase:true,animation:'pop'},
  'Two-line educational':{...dnyStyle,leading:1.35,words:8,opacity:75,radius:10},
  'Lower-third documentary':{...dnyStyle,font:'serif',size:46,align:'left',opacity:88,radius:4,animation:'fade'},
  Custom:{...dnyStyle}
};
export const words=c=>c.text.trim().split(/\s+/u).filter(Boolean);
export const withIds=cues=>cues.map(c=>c.id?c:{...c,id:crypto.randomUUID()});
export const reliable=c=>['whisper','verified'].includes(c.timingSource)&&Array.isArray(c.starts)&&Array.isArray(c.ends)&&c.starts.length===words(c).length&&c.ends.length===c.starts.length&&c.starts.every((t,i)=>Number.isFinite(t)&&t>=c.start-1e-7&&t>=(c.ends[i-1]??c.start)-1e-7&&Number.isFinite(c.ends[i])&&c.ends[i]>t&&c.ends[i]<=c.end+1e-7);
export function dropTiming(c){delete c.timingSource;delete c.starts;delete c.ends;}
export function editedText(c,text){
  const same=words(c).join(' ')===words({text}).join(' ');
  c.text=text;if(!same){dropTiming(c);delete c.marks;}
}
const color=v=>typeof v==='string'&&/^#[a-f\d]{6}$/i.test(v);
const range=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
export const styleFields={font:'font',size:[24,130],weight:[100,900],color:'color',accent:'color',keyword:'color',align:['left','center','right'],spacing:[-2,18],leading:[.85,2],maxWidth:[50,1920],lines:[1,3],words:[1,12],outline:[0,10],shadow:[0,12],background:'color',opacity:[0,100],padding:[0,40],radius:[0,90],animation:Object.keys(animations),motionDuration:[.03,2],intensity:[0,1],uppercase:'boolean',highlight:'boolean',position:['top-left','top','top-right','middle-left','center','middle-right','bottom-left','bottom','bottom-right']};
export function validateStyle(s){
  if(!s||typeof s!=='object'||Array.isArray(s))throw Error('Choose a caption style.');
  for(const [k,v] of Object.entries(s)){
    const rule=styleFields[k];
    const valid=rule==='font'?v==='arial'||Object.hasOwn(fonts,v):rule==='color'?color(v):rule==='boolean'?typeof v==='boolean':Array.isArray(rule)&&(typeof rule[0]==='number'?range(v,...rule):rule.includes(v));
    if(!valid||(['size','lines','words','weight','opacity','padding','outline','shadow'].includes(k)&&!Number.isInteger(v)))throw Error('Invalid caption style field '+k+'.');
  }
}
export function validateStudio(track){
  validateStyle(track.style);
  const ids=new Set();
  if(track.placement!==undefined&&!Object.hasOwn(placements,track.placement))throw Error('Choose a caption region.');
  if(track.box!==undefined){const b=track.box;if(!b||!range(b.x,0,1)||!range(b.y,0,1)||!range(b.w,.025,1)||!range(b.h,.025,1)||b.x+b.w>1.000001||b.y+b.h>1.000001)throw Error('Keep the caption box inside the canvas.');}
  if(track.placement==='custom'&&!track.box)throw Error('Set the custom caption box.');
  if(track.transcript!==undefined&&(typeof track.transcript!=='string'||track.transcript.length>800000))throw Error('Invalid original transcript.');
  for(const c of track.cues){
    if(c.id!==undefined){if(typeof c.id!=='string'||!/^[\w-]{1,64}$/.test(c.id)||ids.has(c.id))throw Error('Invalid or duplicate caption ID.');ids.add(c.id);}
    if(c.style!==undefined)validateStyle(c.style);
    if(c.hidden!==undefined&&typeof c.hidden!=='boolean')throw Error('Invalid caption visibility.');
    if((c.timingSource!==undefined||c.ends!==undefined)&&!reliable(c))throw Error('Check the measured word intervals.');
    if(c.marks!==undefined&&(!Array.isArray(c.marks)||c.marks.length>64||c.marks.some(m=>!m||!Number.isInteger(m.from)||!Number.isInteger(m.to)||m.from<0||m.to<=m.from||m.to>words(c).length||[m.color,m.background].some(v=>v!=null&&!color(v))||[m.bold,m.italic,m.animate].some(v=>typeof v!=='boolean'))))throw Error('Check keyword ranges and emphasis.');
  }
}
export function captionBox(track,layout){
  const mode=track.placement??'inherit',layers=layout?.layers??[],region=id=>layers.find(l=>l.id===id);
  const box=(x,y,w,h)=>({x,y,w,h});
  if(mode==='custom')return track.box;
  if(mode.startsWith('video')){
    const v=region('video')??box(0,0,1,1);
    return box(v.x+v.w*.07,v.y+v.h*({videoTop:.06,videoCenter:.38,videoBottom:.70}[mode]),v.w*.86,v.h*.24);
  }
  if(mode==='top'||mode==='bottom')return region(mode==='top'?'headline':'lower')??box(80/1080,mode==='top'?.15:.66,820/1080,.15);
  return layout?.captionRegion?region('lower'):null;
}
export function suggestKeywords(cue){
  const parts=words(cue),res=[];const add=(from,to)=>{if(!res.some(r=>r.from<to&&from<r.to)&&!cue.marks?.some(r=>r.from<to&&from<r.to))res.push({from,to,label:parts.slice(from,to).join(' ')});};
  const important=/^(?:strategy|ownership|technology|automation|entrepreneurship|founders?|community|retention|impact|revenue|possibilit(?:y|ies))$/i;
  for(let i=0;i<parts.length&&res.length<8;i++){
    const token=parts[i].replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu,'');
    if(/^(?:artificial intelligence|machine learning|small business|cash flow)$/i.test([token,parts[i+1]].join(' ')))add(i,i+2);
    else if(important.test(token)||/^\p{Lu}{2,}$/u.test(token)||/\d/.test(token))add(i,i+1);
  }
  return res;
}
export function splitCue(c,index,time){
  const tokens=words(c);
  if(index<=0||index>=tokens.length||!Number.isInteger(index))throw Error('Place the text cursor between the words to split.');
  const cut=reliable(c)?c.starts[index]:time;
  if(cut-c.start<.033||c.end-cut<.033)throw Error('Move the playhead inside this caption to set the split time.');
  const part=(a,b,start,end,id)=>{
    const out={...structuredClone(c),id,start,end,text:tokens.slice(a,b).join(' ')};
    if(reliable(c)){out.starts=c.starts.slice(a,b);out.ends=c.ends.slice(a,b);}else dropTiming(out);
    if(c.marks)out.marks=c.marks.filter(m=>m.from<b&&m.to>a).map(m=>({...m,from:Math.max(a,m.from)-a,to:Math.min(b,m.to)-a}));return out;
  };
  return [part(0,index,c.start,cut,c.id),part(index,tokens.length,cut,c.end,crypto.randomUUID())];
}
export function mergeCues(a,b){
  const n=words(a).length,out={...structuredClone(a),text:a.text+' '+b.text,end:b.end,marks:[...(a.marks??[]),...(b.marks??[]).map(m=>({...m,from:m.from+n,to:m.to+n}))]};
  if(out.text.length>250)throw Error('Merged captions must fit in 250 characters.');
  if(reliable(a)&&reliable(b)){out.starts=[...a.starts,...b.starts];out.ends=[...a.ends,...b.ends];}else dropTiming(out);
  return out;
}
export function shiftCue(c,delta){c.start+=delta;c.end+=delta;if(c.starts)c.starts=c.starts.map(t=>t+delta);if(c.ends)c.ends=c.ends.map(t=>t+delta);}
export function captionFrames(track,duration){
  const frames=new Set(),last=Math.ceil(duration*30);
  for(const c of track?.cues??[]){
    if(c.hidden)continue;
    const s={...extraStyle,...track.style,...c.style},tick=t=>Math.ceil(t*30-1e-7),a=tick(c.start),b=tick(c.end);
    frames.add(a);frames.add(b);
    if((s.highlight||s.animation==='active')&&reliable(c))for(const t of [...c.starts,...c.ends])frames.add(tick(t));
    const animated=['fade','pop','slide','reveal'].includes(s.animation)||c.marks?.some(m=>m.animate);
    if(animated){const ramp=Math.ceil(s.motionDuration*30);for(let i=0;i<=ramp&&a+i<b&&a+i<last;i++){frames.add(a+i);if(s.animation==='fade')frames.add(b-i-1);}}
  }
  return frames;
}
