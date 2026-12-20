import {captionBox,validateStudio,reliable,dropTiming,extraStyle,words,splitCue,mergeCues} from './caption-studio.mjs';
import { rect, alignmentFactor } from './canvas-layout.mjs';
// Shared by the browser preview and the offline Canvas renderer.
import { fonts } from './overlay-design.mjs';
import { safeZone } from './text-layout.mjs';

export const anchors = ['top-left','top','top-right','middle-left','center','middle-right','bottom-left','bottom','bottom-right'];
const standard = { font:'barlow', size:66, color:'#ffffff', background:'#080808', opacity:85,
  padding:12, outline:0, shadow:0, position:'bottom', align:'center', lines:2, words:5,
  uppercase:false, highlight:false, accent:'#ff8500' };
export const presets = {
  'Street Interview': standard,
  'Grateful Builder': { ...standard, uppercase:true, words:3, opacity:0, outline:5, highlight:true },
  MrBizNTech: { ...standard, font:'archivo', words:3, size:58, highlight:true, accent:'#ed241f' },
  'On Another World': { ...standard, font:'sans', size:54, background:'#122638', highlight:true },
  'Civic Commons': { ...standard, font:'sans', size:48, background:'#162435', opacity:100, words:7, padding:18 },
  Podcast: { ...standard, font:'sans', size:52, opacity:65, words:7 },
  'Viral Pop': { ...standard, uppercase:true, font:'archivo', size:76, words:3, highlight:true, accent:'#f5c344', opacity:0, outline:6, shadow:5 },
  Cinematic: { ...standard, font:'dmserif', size:56, opacity:0, shadow:5, outline:2, words:8 }
};
export function newCaptions() {
  return { enabled:false, overlayOffset:0, cues:[], style:{...standard}, logo:{ id:'', position:'top-right', size:16, opacity:90 } };
}

export function validateCaptions(track, assets) {
  const {style:s,logo:l,cues} = track ?? {};
  const num = (n,min,max) => Number.isInteger(n) && n>=min && n<=max;
  if (track?.overlayOffset !== undefined && !num(track.overlayOffset,0,25))
    throw new Error('Choose an overlay offset from 0 to 25 percent.');
  if (typeof track?.enabled !== 'boolean' || !s || typeof s.font!=='string' || !(s.font==='arial'||Object.hasOwn(fonts,s.font)) ||
    !num(s.size,24,130) || !num(s.lines,1,3) || !num(s.words,1,12) || !num(s.padding,0,40) ||
    !num(s.outline,0,10) || !num(s.shadow,0,12) || !num(s.opacity,0,100) ||
    !anchors.includes(s.position) || !['left','center','right'].includes(s.align) ||
    typeof s.uppercase!=='boolean' || typeof s.highlight!=='boolean' ||
    ![s.color,s.background,s.accent].every(c=>typeof c==='string' && /^#[a-f0-9]{6}$/i.test(c)))
    throw new Error('Check the caption style, colors and font.');
  if (!l || !num(l.size,4,40) || !num(l.opacity,1,100) || !anchors.includes(l.position) ||
      !(l.id==='' || assets.some(a=>a.type==='logos' && a.id===l.id)))
    throw new Error('Choose an available brand logo and valid placement.');
  if (!Array.isArray(cues) || cues.length>3000) throw new Error('Use up to 3,000 caption groups.');
  for (const [index,c] of cues.entries()) {
    if (!Number.isFinite(c?.start) || !Number.isFinite(c.end) || c.start < (cues[index-1]?.end ?? 0) ||
        c.end-c.start < .033-1e-8 || c.end>7200 || typeof c.text!=='string' || !c.text.trim() || c.text.length>250 ||
        (c.starts !== undefined && (!Array.isArray(c.starts) || c.starts.length!==words(c).length ||
          !c.starts.every((v,i)=>Number.isFinite(v) && v>=(c.starts[i-1]??c.start) && v<c.end))))
      throw new Error('Check caption '+(index+1)+'. Use nonempty text and ordered times without overlaps.');
  }
  validateStudio(track);return track;
}

export const starts=c=>reliable(c)?c.starts:[];

export function groupWords(input,limit,duration) {
  const cues=[];
  for(const word of input){
    const text=(word.word??word.text??'').trim(),start=Math.max(0,word.start),end=Math.min(duration,word.end);
    if(!text||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
    const prev=cues.at(-1),one=words({text}).length===1;
    if(prev&&one&&reliable(prev)&&start>=prev.end&&prev.starts.length<limit&&start-prev.end<.5&&end-prev.start<=3.2&&!/[.!?]$/.test(prev.text)&&prev.text.length+text.length<90){
      prev.text+=' '+text;prev.end=end;prev.starts.push(start);prev.ends.push(end);
    }else{
      // Whisper may emit a phrase in one interval. Preserve its segment clock.
      const cue={start,end,text};if(one)Object.assign(cue,{starts:[start],ends:[end],timingSource:'whisper'});
      if(prev&&start<prev.end){prev.end=start;if(prev.ends)prev.ends[prev.ends.length-1]=start;if(!reliable(prev))dropTiming(prev);if(prev.end-prev.start<.033)cues.pop();}
      cues.push(cue);
    }
  }
  return cues;
}
export function regroup(cues,limit){
  const result=[];
  for(const c of cues){
    if(!reliable(c)){result.push(structuredClone(c));continue;}
    const prev=result.at(-1);
    const canJoin=prev&&reliable(prev)&&c.start>=prev.end&&c.start-prev.end<.5&&c.end-prev.start<=3.2&&prev.text.length+c.text.length<240&&
      !/[.!?]$/.test(prev.text)&&!!prev.hidden===!!c.hidden&&JSON.stringify(prev.style??{})===JSON.stringify(c.style??{});
    let tail=canJoin?mergeCues(result.pop(),c):structuredClone(c);
    while(words(tail).length>limit){const [head,next]=splitCue(tail,limit);result.push(head);tail=next;}
    result.push(tail);
  }
  return result;
}
function place(zone,position,w,h) {
  const x=position.endsWith('left')?0:position.endsWith('right')?1:.5;
  const y=position.startsWith('top')?0:position.startsWith('bottom')?1:.5;
  return [zone.x+(zone.w-w)*x,zone.y+(zone.h-h)*y];
}

export function drawCaptions(ctx,track,aspect,time,image,layout,alpha=1) {
  const {width,height}=ctx.canvas, zone=safeZone(width,height,aspect);
  const {logo:l}=track;
  const cue=track.enabled && track.cues.find(c=>!c.hidden&&time>=c.start && time<c.end);
  const unit=Math.min(width,height)/1080;
  const region=captionBox(track,layout);
  if (cue && region?.visible!==false) {
    const bounds=region?rect(region,width,height):zone;
    ctx.save();
    const regionAlign=track.regionAlign??region?.captionAlign;
    const s={...extraStyle,...track.style,...(regionAlign?{align:regionAlign}:{}),...cue.style},parts=words(cue).map(w=>s.uppercase?w.toUpperCase():w);
    const active=(s.highlight||s.animation==='active')&&reliable(cue)?cue.starts.findIndex((t,i)=>time>=t&&time<cue.ends[i]):-1;
    const pad=Math.min(s.padding*unit,bounds.w/4,bounds.h/4),max=Math.max(.1,Math.min(bounds.w-2*pad,(cue.style?.maxWidth??track.style.maxWidth??Infinity)*unit));
    const marks=parts.map((_,i)=>cue.marks?.findLast(m=>m.from<=i&&i<m.to));
    let rows,size=s.size*unit,gap;
    const weight=i=>marks[i]?.bold?Math.max(800,s.weight):s.weight;
    const family=i=>s.font==='arial'&&weight(i)<700?'arialRegular':s.font;
    const font=i=>weight(i)+' '+size+'px series-'+family(i);
    do{
      rows=[{parts:[],w:0}];ctx.font=font(0);gap=ctx.measureText(' ').width+s.spacing*unit;
      for(const [i,text] of parts.entries()){
        ctx.font=font(i);
        ctx.letterSpacing=s.spacing*unit+'px';
        const w=ctx.measureText(text).width;let row=rows.at(-1);
        if(row.parts.length&&row.w+gap+w>max){row={parts:[],w:0};rows.push(row);}
        row.w+=w+(row.parts.length?gap:0);row.parts.push({text,i,w});
      }
      if(rows.length<=s.lines&&rows.every(r=>r.w<=max)&&rows.length*size*s.leading+2*pad<=bounds.h)break;
      size*=.94;
    }while(size>.1);
    const w=Math.max(...rows.map(r=>r.w)),line=size*s.leading,h=line*rows.length;
    let [x,y]=place(bounds,track.placement&&track.placement!=='inherit'?'center':s.position,w+pad*2,h+pad*2);
    // Explicit layout-region alignment also anchors single-line captions.
    // Older caption projects keep their existing position and line alignment.
    if(region&&regionAlign)x=bounds.x+(bounds.w-w-pad*2)*alignmentFactor(s.align);
    const phase=Math.min(1,(time-cue.start)/s.motionDuration),out=Math.min(1,(cue.end-time)/s.motionDuration);
    const opacity=alpha*(s.animation==='fade'?1-s.intensity*(1-Math.min(phase,out)):1);
    if(s.animation==='slide')ctx.translate(0,(1-phase)*s.intensity*size*.6);
    if(s.animation==='pop'){const k=1-(1-phase)**2*.22*s.intensity,cx=x+w/2+pad,cy=y+h/2+pad;ctx.translate(cx,cy);ctx.scale(k,k);ctx.translate(-cx,-cy);}
    if(s.animation==='reveal'){ctx.beginPath();ctx.rect(x-2*unit,y-2*unit,(w+2*pad+4*unit)*(1-s.intensity*(1-phase)),h+2*pad+4*unit);ctx.clip();}
    ctx.fillStyle=s.background;ctx.globalAlpha=opacity*s.opacity/100;
    ctx.beginPath();ctx.roundRect(x,y,w+2*pad,h+2*pad,Math.min(s.radius*unit,(h+2*pad)/2,(w+2*pad)/2));ctx.fill();
    ctx.globalAlpha=opacity;ctx.textAlign='left';ctx.textBaseline='middle';ctx.lineJoin='round';
    ctx.shadowColor='#000';ctx.shadowOffsetY=s.shadow*unit;ctx.shadowBlur=s.shadow*unit;
    rows.forEach((row,n)=>{
      let left=x+pad+(w-row.w)*({left:0,center:.5,right:1}[s.align]);
      const mid=y+pad+(n+.5)*line;
      for(const part of row.parts){
        const m=marks[part.i];ctx.save();ctx.font=font(part.i);
        if(m?.animate){const k=1+.1*s.intensity*Math.sin(Math.PI*phase);ctx.translate(left,mid);ctx.scale(k,k);ctx.translate(-left,-mid);}
        if(m?.background){ctx.fillStyle=m.background;ctx.fillRect(left,mid-line/2,part.w,line);}
        if(m?.italic){ctx.translate(left,mid);ctx.transform(1,0,-.20,1,0,0);ctx.translate(-left,-mid);}
        const fill=part.i===active?s.accent:m?(m.color??s.keyword):s.color;
        if(s.outline){ctx.strokeStyle='#080808';ctx.lineWidth=s.outline*2*unit;ctx.strokeText(part.text,left,mid);}
        // Static bundled faces have a single native weight; add visible emphasis.
        const baseline=family(part.i)==='arialRegular'?400:700;
        const extra=Math.max(0,weight(part.i)-baseline);
        if(extra){ctx.strokeStyle=fill;ctx.lineWidth=size*extra*.00014;ctx.strokeText(part.text,left,mid);}
        ctx.fillStyle=fill;ctx.fillText(part.text,left,mid);ctx.restore();left+=part.w+gap;
      }
    });
    ctx.restore();
  }
  if (l.id && image) {
    const scale=Math.min(width*l.size/100/image.width,zone.h*.45/image.height);
    const w=image.width*scale,h=image.height*scale;
    const [x,y]=place(zone,l.position,w,h);
    ctx.save(); ctx.globalAlpha=l.opacity/100; ctx.drawImage(image,x,y,w,h); ctx.restore();
  }
}
