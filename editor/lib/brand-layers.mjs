import {ease,easings} from './zoom.mjs';
import {fonts} from './overlay-design.mjs';

export const kinds={text:'Text',logo:'Logo / image',series:'Series title',episode:'Episode title',headline:'Video headline / hook',topic:'Topic label',speaker:'Speaker identification',lower:'Lower third',cta:'CTA',divider:'Divider',panel:'Background panel',gradient:'Gradient accent',captions:'Dynamic captions'};
export const sections={header:'Header',upper:'Upper caption area',main:'Main video',lower:'Lower caption area',footer:'Footer',cta:'CTA',free:'Free placement'};
export const roles=['Primary company','Secondary','Personal brand','Partner','Sponsor','Series'];
export const ctaStyles={plain:'Plain text',solid:'Solid banner',gradient:'Gradient banner',outline:'Outlined button',split:'Headline and subtitle',icon:'Icon and text'};
export const motions=['still','fade','rise','slide','zoom','from left','from right','from top','from bottom','scale reveal','gradient wipe','text reveal'];
export const arrangements={top:'Top headline · bottom captions',bottom:'Top captions · bottom headline',promo:'Top headline · bottom captions · CTA panel'};
const frame=(x=0,y=0,w=1,h=1)=>({x,y,w,h});
const safe={header:frame(.075,.15,.755,.115),upper:frame(.075,.16,.755,.115),main:frame(0,.28,1,.32),lower:frame(.075,.61,.755,.09),footer:frame(.075,.70,.755,.065),cta:frame(.075,.695,.755,.055),free:frame()};
export const emptyStudio=()=>({version:1,layers:[],groups:[]});
const uid=()=>globalThis.crypto.randomUUID();
export const newGroup=(name,section)=>({id:uid(),name,section,box:frame()});
export function newLayer(kind,section='free'){
  return {id:uid(),name:kinds[kind],kind,section,group:'',box:section==='free'?frame(.1,.35,.75,.13):frame(),
    visible:true,locked:false,opacity:1,start:0,end:null,track:kinds[kind],enter:'still',exit:'still',motionSeconds:.35,
    text:['logo','panel','divider','gradient','captions'].includes(kind)?'':kinds[kind],subtitle:'',url:'',icon:'→',ctaStyle:'solid',
    assetId:'',role:roles[0],episodes:[],lockRatio:true,overrides:[],
    style:{font:'barlow',weight:600,size:64,spacing:0,leading:1.12,align:'left',color:'#ffffff',background:'#102723',backgroundOpacity:kind==='cta'||kind==='panel'||kind==='gradient'||kind==='divider'?1:0,
      accent:'#ff941c',second:'#ca2782',padding:8,radius:6,border:0,borderColor:'#ff941c',stroke:0,strokeColor:'#080808',shadow:0,shadowColor:'#080808',maxWidth:100,wrap:true,lines:4,autoFit:true}};
}
export function sectionBox(section,layout){
  if(!layout)return safe[section];
  const id={header:'headline',upper:'headline',main:'video',lower:'lower',footer:'cta',cta:'cta'}[section];
  return layout.layers.find(l=>l.id===id)??safe[section];
}
export function nested(outer,inner){return frame(outer.x+inner.x*outer.w,outer.y+inner.y*outer.h,inner.w*outer.w,inner.h*outer.h);}
export function relative(box,parent){return frame((box.x-parent.x)/parent.w,(box.y-parent.y)/parent.h,box.w/parent.w,box.h/parent.h);}
export function parentBox(studio,layer,layout){
  const group=studio.groups.find(g=>g.id===layer.group);
  return group?nested(sectionBox(group.section,layout),group.box):sectionBox(layer.section,layout);
}
export function worldBox(studio,layer,layout){return nested(parentBox(studio,layer,layout),layer.box);}
export function activeAt(layer,time,episode){
  return layer.visible&&time>=layer.start&&(layer.end===null||time<layer.end)&&(!layer.episodes.length||layer.episodes.includes(episode));
}
export function setArrangement(s,key){
  const slot=(kind,section)=>{
    let l=s.layers.find(l=>l.kind===kind&&!l.locked);
    if(!l){l=newLayer(kind,section);s.layers.push(l);}
    Object.assign(l,{section,group:'',box:frame()});return l;
  };
  slot('headline',key==='bottom'?'lower':'header');slot('captions',key==='bottom'?'upper':'lower');
  if(key==='promo')slot('cta','cta');
}
export function groupPreset(s,id){
  const group=s.groups.find(g=>g.id===id);
  if(!group)throw Error('Select a group first.');
  const layers=s.layers.filter(l=>l.group===id);
  if(!layers.length)throw Error('Add a layer to the group first.');
  return structuredClone({version:1,groups:[group],layers});
}
export function insertPreset(s,preset){
  const groups=new Map();
  for(const old of preset.groups){const g={...structuredClone(old),id:uid()};groups.set(old.id,g.id);s.groups.push(g);}
  const copies=preset.layers.map(l=>({...structuredClone(l),id:uid(),group:groups.get(l.group)??''}));
  s.layers.push(...copies);return copies[0];
}
export function brandExample(){
  const s=emptyStudio(),header=newGroup('DNY header','header'),footer=newGroup('DNY footer','lower');
  header.box.y=-.62;header.box.h=1.62;
  s.groups.push(header,footer);
  const add=(kind,group,box,text)=>{
    const l=newLayer(kind,group.section);Object.assign(l,{group:group.id,box,text});s.layers.push(l);return l;
  };
  const mark=add('logo',header,frame(0,0,.16,.26),'');mark.name='Company logo';
  const series=add('series',header,frame(.18,0,.82,.25),'THINK LIKE A CTO');series.style.color='#ffad48';
  const hook=add('headline',header,frame(0,.28,1,.63),'AI IS A TOOL.\nSTRATEGY IS THE ADVANTAGE.');
  hook.style.font='archivo';hook.overrides=[{line:2,phrase:'',color:'#ffa630',weight:800}];
  const accent=add('gradient',header,frame(0,.95,1,.035),'');accent.style.radius=0;
  add('captions',footer,frame(0,0,1,.93),'');
  const call=add('cta',footer,frame(0,1.18,1,.85),'BOOK YOUR FREE 15-MINUTE EXPLORATION CALL');
  call.ctaStyle='outline';call.url='DNYEnterprises.com';call.style.padding=9;return s;
}
const validId=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/i.test(s);
const bounded=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const short=(s,max)=>typeof s==='string'&&s.length<=max;
const hex=s=>typeof s==='string'&&/^#[a-f\d]{6}$/i.test(s);
const isBox=b=>b&&bounded(b.x,-16,16)&&bounded(b.y,-16,16)&&bounded(b.w,.0001,32)&&bounded(b.h,.0001,32);
export function validateBrand(s){
  const ok=(v,msg)=>{if(!v)throw Error('Branded layers: '+msg);};
  ok(s?.version===1&&Array.isArray(s.groups)&&s.groups.length<=32&&Array.isArray(s.layers)&&s.layers.length<=128,'use version 1, up to 32 groups and 128 layers.');
  const ids=new Set();for(const row of [...s.groups,...s.layers]){
    ok(row&&validId(row.id)&&!ids.has(row.id)&&short(row.name,100)&&row.name.trim()&&Object.hasOwn(sections,row.section)&&isBox(row.box),'invalid name, placement or ID.');ids.add(row.id);
  }
  for(const l of s.layers){
    ok(Object.hasOwn(kinds,l.kind)&&(l.group===''||s.groups.some(g=>g.id===l.group)),'unknown layer type or group.');
    ok([l.visible,l.locked,l.lockRatio].every(b=>typeof b==='boolean')&&bounded(l.opacity,0,1)&&bounded(l.start,0,7200)&&(l.end===null||bounded(l.end,0,7200)&&l.end>l.start)&&motions.includes(l.enter)&&motions.includes(l.exit)&&bounded(l.motionSeconds,.03,10),'check timing, opacity and animation.');
    ok(short(l.track,80)&&short(l.text,2000)&&short(l.subtitle,450)&&short(l.url,250)&&short(l.icon,16)&&Object.hasOwn(ctaStyles,l.ctaStyle),'check content and CTA style.');
    ok((l.assetId===''||validId(l.assetId))&&roles.includes(l.role)&&Array.isArray(l.episodes)&&l.episodes.length<=100&&l.episodes.every(n=>Number.isInteger(n)&&bounded(n,1,10000)),'choose a logo and valid episode numbers.');
    for(const side of ['enter','exit']){
      const d=l[side+'Duration'],delay=l[side+'Delay'],curve=l[side+'Ease'];
      ok((d===undefined||bounded(d,.03,10))&&(delay===undefined||bounded(delay,0,30))&&(curve===undefined||curve==='legacy'||Object.hasOwn(easings,curve)),'check entrance and exit duration, delay and easing.');
    }
    if(l.transcriptLink)ok(['headline','topic'].includes(l.kind)&&[l.transcriptLink.first,l.transcriptLink.last].every(v=>typeof v==='string'&&/^[\w-]{1,64}$/.test(v)),'invalid transcript link.');
    ok(l.captionAlign===undefined||l.kind==='captions'&&['left','center','right'].includes(l.captionAlign),'check caption alignment.');
    const t=l.style;
    ok(t&&Object.hasOwn(fonts,t.font)&&Number.isInteger(t.weight)&&bounded(t.weight,100,900)&&bounded(t.size,4,400)&&bounded(t.spacing,-3,50)&&bounded(t.leading,.8,3)&&['left','center','right'].includes(t.align),'check text typography.');
    ok([t.color,t.background,t.accent,t.second,t.borderColor,t.strokeColor,t.shadowColor].every(hex)&&bounded(t.backgroundOpacity,0,1)&&bounded(t.padding,0,100)&&bounded(t.radius,0,150)&&bounded(t.border,0,25)&&bounded(t.stroke,0,16)&&bounded(t.shadow,0,50)&&bounded(t.maxWidth,1,100)&&typeof t.wrap==='boolean'&&Number.isInteger(t.lines)&&bounded(t.lines,1,30)&&typeof t.autoFit==='boolean','check panel, shadow and wrapping options.');
    ok(Array.isArray(l.overrides)&&l.overrides.length<=32&&l.overrides.every(r=>r&&Number.isInteger(r.line)&&bounded(r.line,0,100)&&short(r.phrase,300)&&(r.line||r.phrase)&&(r.color===null||hex(r.color))&&(r.weight===null||Number.isInteger(r.weight)&&bounded(r.weight,100,900))),'check line and phrase overrides.');
  }
  return s;
}
// Entrance delay starts at layer start; exit delay reserves time at the tail.
export function phaseSpec(layer,side,start,end){
  const delay=layer[side+'Delay']??0,available=Math.max(0,(end-start)/2);
  return {delay:Math.min(delay,available),duration:Math.max(0,Math.min(layer[side+'Duration']??layer.motionSeconds,available-delay)),easing:layer[side+'Ease']??'legacy'};
}
export function phaseValue(spec,time){
  if(time<spec.delay)return 0;
  const u=spec.duration?Math.max(0,Math.min(1,(time-spec.delay)/spec.duration)):1;
  return spec.easing==='legacy'?1-(1-u)**2:ease(spec.easing,u);
}
export function resolveTopics(s,cues=[]){
  if(!s?.layers.some(l=>l.transcriptLink))return s;
  const byId=new Map(cues.map(c=>[c.id,c]));
  return {...s,layers:s.layers.map(l=>{
    if(!l.transcriptLink)return l;
    const a=byId.get(l.transcriptLink.first),b=byId.get(l.transcriptLink.last);
    return a&&b&&a.start<b.end?{...l,start:a.start,end:b.end}:l;
  })};
}
export function brandTicks(s,duration,episode){
  const frames=new Set(),last=Math.round(duration*30);
  for(const l of s?.layers??[]){
    if(!activeAt(l,l.start,episode))continue;
    const end=Math.min(duration,l.end??duration);
    frames.add(Math.ceil(l.start*30-1e-7));frames.add(Math.ceil(end*30-1e-7));
    for(const side of ['enter','exit']){
      if(l[side]==='still')continue;
      const spec=phaseSpec(l,side,l.start,end),lo=side==='enter'?l.start+spec.delay:end-spec.delay-spec.duration;
      for(let n=Math.max(0,Math.floor(lo*30));n<=Math.min(last,Math.ceil((lo+spec.duration)*30)+1);n++)frames.add(n);
    }
  }
  return frames;
}
