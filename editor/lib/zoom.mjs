import {reliable} from './caption-studio.mjs';
// Seconds on the edited timeline. Presets seed new moves only.
export const profiles = {
  'Subtle Executive':[110,9,4], 'Founder Emphasis':[114,8,3], 'High-Impact Social':[118,6,2], Custom:[110,9,4],
  'Natural': [108, 12, 5],
  'Viral Social': [115, 5, 1.8],
  'Founder Authority': [110, 9, 4],
  'Cinematic Storytelling': [112, 14, 7],
  'Street Interview': [113, 7, 3]
};
export const anchors = {
  'Face and eyes':[.5,.30], 'Head and shoulders':[.5,.38], 'Upper body':[.5,.45], 'Custom focus point':[.5,.5],
  'Upper center':[.5,.32], Center:[.5,.5], 'Upper left':[.3,.32], 'Upper right':[.7,.32]
};
export const limit = 24;
export const initialZoom = () => ({
  preset:'Subtle Executive', peak:110, spacing:9, focus:'Upper center', keywords:'', events:[]
});
const overlap = (a,b) => a.start < b.end && a.end > b.start;
const frame = t => Math.round(t*30);
const within = (n,min,max) => Number.isInteger(n) && n>=min && n<=max;
const validLook = z => within(z?.peak,101,130) && typeof z.focus==='string' && Object.hasOwn(anchors,z.focus);

export function validateZoom(z) {
  if (z==null) return null;
  if (!validLook(z) || typeof z.preset!=='string' || !Object.hasOwn(profiles,z.preset) ||
      !within(z.spacing,3,60) || typeof z.keywords!=='string' || z.keywords.length>240 ||
      !Array.isArray(z.events) || z.events.length>limit) throw new Error('Check camera motion settings.');
  const events=z.events.map(item=>{
    if (!validLook(item) || !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
        item.start<0 || item.end>7200 || item.end-item.start<.5-1e-8)
      throw new Error('Each zoom needs at least half a second and a peak of 101–130%.');
    const {start,end,peak,focus}=item;
    const legacy={start,end,peak,focus};
    if(item.peakTime===undefined){
      if(Object.keys(item).some(k=>Object.hasOwn(precisionDefaults,k)))throw Error('Set the zoom peak timestamp.');
      return legacy;
    }
    const e={...legacy,...Object.fromEntries(Object.keys(precisionDefaults).map(k=>[k,item[k]])),peakTime:item.peakTime};
    const a=frame(start),b=frame(end),m=frame(e.peakTime),h=frame(e.hold);
    if(!Number.isFinite(e.peakTime)||m<=a||m>=b||!Number.isFinite(e.hold)||e.hold<0||m+h>=b||
      ![e.initial,e.final].every(v=>Number.isFinite(v)&&v>=100&&v<=peak)||
      ![e.x,e.y,e.panX,e.panY].every(v=>Number.isFinite(v)&&v>=0&&v<=1)||
      ![e.pan,e.enabled].every(v=>typeof v==='boolean')||![e.easeIn,e.easeOut].every(k=>Object.hasOwn(easings,k)))
      throw Error('Keep the peak and hold inside the zoom, scales between 100% and the peak, and focus coordinates between 0 and 1.');
    return e;
  }).sort((a,b)=>a.start-b.start);
  const active=events.filter(e=>e.enabled!==false);
  if (active.some((e,i)=>i && overlap(e,active[i-1]))) throw new Error('Zoom times cannot overlap.');
  const {preset,peak,spacing,focus,keywords}=z;
  return {preset,peak,spacing,focus,keywords,events};
}

// Build windows of uninterrupted camera footage, excluding both sides of a dissolve.
export function windowsFor({segments,broll,duration,transitionSeconds=0}) {
  let slots=segments.map((s,i)=>({
    start:s.timelineStart+(i ? transitionSeconds : 0),
    end:segments[i+1]?.timelineStart ?? duration
  }));
  for (const cut of broll) slots=slots.flatMap(slot=>overlap(slot,cut)
    ? [{start:slot.start,end:cut.start},{start:cut.end,end:slot.end}] : [slot]);
  return slots.map(s=>({start:Math.max(0,Math.ceil(s.start*100-1e-6))/100,end:Math.floor(s.end*100+1e-6)/100}))
    .filter(s=>s.end-s.start>=.5-1e-8);
}

export function checkEvents(events,timeline) {
  const slots=windowsFor(timeline);
  for (const e of events) {
    if (e.enabled!==false&&!slots.some(s=>frame(e.start)>=frame(s.start) && frame(e.end)<=frame(s.end)))
      throw new Error('Zoom at '+e.start+'s crosses a clip boundary, transition, B-roll or the end. Adjust it in Captions.');
  }
}

export function moveAt(time,z,slots) {
  const slot=slots.find(s=>s.start<=time && time<s.end);
  if (!slot) return null;
  // Shorten moves near a cut so early hooks reach the peak while still spoken.
  const edge=Math.min(time-slot.start,slot.end-time);
  const length=Math.min(profiles[z.preset][2],slot.end-slot.start,Math.max(1,edge*2));
  const start=Math.max(slot.start,Math.min(slot.end-length,time-length/2));
  const event={start:+start.toFixed(2),end:+(start+length).toFixed(2),peak:z.peak,focus:z.focus};
  return ['Subtle Executive','Founder Emphasis','High-Impact Social','Custom'].includes(z.preset)?precise(event):event;
}

// Rank actual speech, then apply spacing in score order so a weak opening
// cannot crowd out a later statistic or a phrase the editor requested.
export function suggestions(cues,z,timeline) {
  const slots=windowsFor(timeline);
  const normalize=word=>word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu,'');
  const keys=z.keywords.split(',').map(s=>s.trim().split(/\s+/).map(normalize)).filter(k=>k[0]);
  // Whisper groups can split a phrase. Match across adjacent groups without
  // matching across a long silence.
  const hits=new Map();
  if (keys.length) {
    const tokens=cues.flatMap((c,i)=>{
      const words=c.text.trim().split(/\s+/);
      return words.map((word,j)=>({word:normalize(word),i,
        start:reliable(c)?c.starts[j]:c.start,end:reliable(c)?c.ends[j]:c.end}));
    });
    for (const [n,first] of tokens.entries()) {
      if (hits.has(first.i)) continue;
      const key=keys.find(parts=>parts.every((part,j)=>{
        const token=tokens[n+j];
        if (token?.word!==part) return false;
        return !j || cues[token.i].start-cues[tokens[n+j-1].i].end<.6;
      }));
      if (key) {
        const last=tokens[n+key.length-1];
        hits.set(first.i,{time:(first.start+last.end)/2,last:last.i});
      }
    }
  }
  const candidates=[];
  cues.forEach((cue,i)=>{
    const text=cue.text.trim();
    if (!text || /^(um+|uh+|ah+|hmm+)[.,!?]*$/i.test(text)) return;
    const reasons=[];
    let score=0;
    const add=(label,weight)=>{reasons.push(label); score+=weight;};
    const words=text.toLowerCase().split(/\s+/);
    const hit=hits.get(i);
    if (hit) add('Keyword',20);
    if (/\d|\b(percent|million|billion|double[ds]?)\b/i.test(text)) add('Number',5);
    if (/\?|^(why|what|how|when|who)\b/i.test(text)) add('Question',4);
    if (/\b(lesson|secret|remember|important|key|mistake|truth|imagine|never|finally|because|instead|but)\b/i.test(text)) add('Emphasis',4);
    if (/\b(proud|afraid|heartbroken|excited|believe|felt|dream)\b/i.test(text)) add('Emotion',4);
    if (/\b(client|partner|customer|increased|grew|reduced|saved)\b/i.test(text)) add('Client result',4);
    if (/\b(follow|subscribe|comment|book|download|sign up|join us)\b/i.test(text)) add('Call to action',5);
    if (i===0 && cue.start<4) add('Opening',3);
    if (/[.!]$/.test(text) && words.length>=3) add('Statement',1);
    if (i>0 && cue.start-cues[i-1].end>=.6) add('After a pause',2);
    if (!score) return;
    const emphasis=words.findIndex(w=>/\d|\b(percent|million|billion|important|secret|lesson|mistake|truth)\b/i.test(w));
    const time=hit?.time ?? (emphasis<0 ? (cue.start+cue.end)/2 :
      reliable(cue)?(cue.starts[emphasis]+cue.ends[emphasis])/2:(cue.start+cue.end)/2);
    const move=moveAt(time,z,slots);
    const excerpt=hit ? cues.slice(i,hit.last+1).map(c=>c.text).join(' ') : text;
    if (move) candidates.push({move,text:excerpt,reasons,score,time});
  });
  const chosen=[];
  for (const c of candidates.sort((a,b)=>b.score-a.score || a.time-b.time)) {
    if (chosen.length+z.events.length>=limit) break;
    const close=e=>overlap(c.move,e) || Math.abs(c.move.start-e.start)<z.spacing;
    if (!z.events.some(close) && !chosen.some(other=>close(other.move))) chosen.push(c);
  }
  return chosen.sort((a,b)=>a.move.start-b.move.start);
}

// Cubic coefficients are used by both Canvas and the FFmpeg expression builder.
export const easings={linear:[0,0,1], 'ease-in':[1,0,0], 'ease-out':[1,-3,3], 'ease-in-out cubic':null};
export function ease(key,u){
  u=Math.max(0,Math.min(1,u));
  const c=easings[key];
  return c?((c[0]*u+c[1])*u+c[2])*u:u<.5?4*u**3:1-(-2*u+2)**3/2;
}
function easeExpr(key,u){
  const c=easings[key];
  return c?`(((${c[0]}*(${u})+${c[1]})*(${u})+${c[2]})*(${u}))`:`if(lt(${u},0.5),4*pow(${u},3),1-pow(2-2*(${u}),3)/2)`;
}
const precisionDefaults={initial:100,final:100,hold:0,x:.5,y:.32,panX:.5,panY:.32,pan:false,enabled:true,easeIn:'ease-in-out cubic',easeOut:'ease-in-out cubic'};
export function precise(e){
  if(e.peakTime!==undefined)return {...e};
  const [x,y]=anchors[e.focus],length=e.end-e.start;
  return {...e,...precisionDefaults,x,y,panX:x,panY:y,peakTime:+(e.start+length*.4).toFixed(4),hold:+(length*.2).toFixed(4)};
}
export function cameraAt(e,time){
  const a=frame(e.start),b=frame(e.end),n=frame(time),[x,y]=anchors[e.focus];
  if(e.enabled===false)return {x,y,scale:1};
  if(e.peakTime===undefined){
    const u=Math.max(0,Math.min(1,Math.min(n-a,b-n)/(.4*(b-a))));
    return {x,y,scale:1+(e.peak-100)/200*(1-Math.cos(Math.PI*u))};
  }
  const m=frame(e.peakTime),h=m+frame(e.hold),u=Math.max(0,Math.min(1,(n-a)/(b-a)));
  const percent=n<=m?e.initial+(e.peak-e.initial)*ease(e.easeIn,(n-a)/(m-a)):
    n<=h?e.peak:e.peak+(e.final-e.peak)*ease(e.easeOut,(n-h)/(b-h));
  return {scale:percent/100,x:e.x+(e.pan?e.panX-e.x:0)*u,y:e.y+(e.pan?e.panY-e.y:0)*u};
}
export const scaleAt=(e,time)=>cameraAt(e,time).scale;
export function zoomFilter(e,offsetSeconds=0){
  const offset=frame(offsetSeconds),a=frame(e.start)-offset,b=frame(e.end)-offset;
  let [x,y]=anchors[e.focus];
  let delta=`(${e.peak-100}/200*(1-cos(PI*min(1,min(in-(${a}),${b}-in)/(${b-a}*.4)))))`;
  if(e.peakTime!==undefined){
    const m=frame(e.peakTime)-offset,h=m+frame(e.hold);
    const into=easeExpr(e.easeIn,`clip((in-(${a}))/${m-a},0,1)`),out=easeExpr(e.easeOut,`clip((in-(${h}))/${b-h},0,1)`);
    delta=`((if(lte(in,${m}),${e.initial}+(${e.peak-e.initial})*${into},${e.peak}+(${e.final-e.peak})*${out})-100)/100)`;
    const pos=(from,to)=>e.pan?`(${from}+(${to-from})*clip((in-(${a}))/${b-a},0,1))`:from;
    x=pos(e.x,e.panX);y=pos(e.y,e.panY);
  }
  const corners=[0,1,2,3].flatMap(i=>[
    `x${i}='W*(${i%2}+(${i%2}-${x})*${delta})'`,
    `y${i}='H*(${i>>1}+(${i>>1}-${y})*${delta})'`
  ]);
  return `perspective=sense=destination:eval=frame:enable='between(n,${a},${b-1})':${corners.join(':')}`;
}

export function shiftMove(e,delta){
  const move={...e,start:e.start+delta,end:e.end+delta};
  if(e.peakTime!==undefined)move.peakTime=e.peakTime+delta;
  return move;
}
