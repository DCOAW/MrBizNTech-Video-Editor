import {rect,guideRects,fitSource,paintSource} from './canvas-layout.mjs';
import {worldBox,activeAt} from './brand-layers.mjs';
import {newCaptions,drawCaptions} from './captions.mjs';

export const ownsCaptions=(s,ep)=>s?.layers.some(l=>l.kind==='captions'&&(!l.episodes.length||l.episodes.includes(ep)));
export const brandAssets=s=>[...new Set((s?.layers??[]).map(l=>l.assetId).filter(Boolean))];
const textKinds=l=>!['panel','gradient','divider','logo'].includes(l.kind);
const pieces=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const glyphs=t=>Array.from(pieces.segment(t),s=>s.segment);
function copyLines(l){
  const parts=l.text.split('\n').map(text=>({text,ratio:1}));
  if(l.kind==='cta'){
    if(l.ctaStyle==='icon')parts[0].text=l.icon+'  '+parts[0].text;
    if(l.subtitle)parts.push({text:l.subtitle,ratio:l.ctaStyle==='split'?.57:.72});
    if(l.url)parts.push({text:l.url,ratio:.64});
  }
  return parts;
}
function runs(line,index,l){
  const base={color:l.style.color,weight:l.style.weight},cuts=new Set([0,line.length]),spans=[];
  for(const rule of l.overrides){
    if(rule.line&&rule.line!==index+1)continue;
    if(!rule.phrase){spans.push({a:0,b:line.length,rule});continue;}
    let a=0;
    while((a=line.indexOf(rule.phrase,a))!==-1){
      const b=a+rule.phrase.length;spans.push({a,b,rule});cuts.add(a);cuts.add(b);a=b;
    }
  }
  const points=[...cuts].sort((a,b)=>a-b),out=[];
  for(let i=1;i<points.length;i++){
    const from=points[i-1],style={...base};
    for(const {a,b,rule} of spans)if(a<=from&&b>from){style.color=rule.color??style.color;style.weight=rule.weight??style.weight;}
    for(const text of line.slice(from,points[i]).match(/\s+|\S+/gu)??[])out.push({text,...style});
  }
  return out;
}
function textBlock(ctx,l,box,unit){
  const s=l.style,pad=Math.min(s.padding*unit,box.h*.45,box.w*.45);
  const maxWidth=Math.max(.1,(box.w-2*pad)*s.maxWidth/100),room=box.h-2*pad;
  const lines=copyLines(l).map(({text,ratio},i)=>({tokens:runs(text,i,l),ratio}));
  function typeset(size){
    const rows=[];
    for(const {tokens,ratio} of lines){
      const px=size*ratio,tracking=s.spacing*unit;
      const font=px+'px series-'+s.font;ctx.font=font;
      const row=()=>({words:[],w:0,h:px*s.leading,font,px,tracking});let r=row();rows.push(r);
      function append(token,text,width){
        r.words.push({...token,text,w:width,x:r.w});r.w+=width+tracking;
      }
      function width(text){return tracking?glyphs(text).reduce((n,ch)=>n+ctx.measureText(ch).width,0)+(glyphs(text).length-1)*tracking:ctx.measureText(text).width;}
      for(const token of tokens){
        const word=token.text,space=!word.trim(),w=width(word);
        if(space&&!r.words.length)continue;
        if(s.wrap&&!space&&r.words.length&&r.w+w>maxWidth){r=row();rows.push(r);}
        if(s.wrap&&w>maxWidth&&!space){
          for(const ch of glyphs(word)){
            const cw=width(ch);if(r.words.length&&r.w+cw>maxWidth){r=row();rows.push(r);}append(token,ch,cw);
          }
        }else append(token,word,w);
      }
    }
    for(const r of rows){while(r.words.length&&!r.words.at(-1).text.trim())r.words.pop();const last=r.words.at(-1);r.w=last?last.x+last.w:0;}
    const h=rows.reduce((sum,r)=>sum+r.h,0);
    return {rows,h,pad,maxWidth,fit:rows.length<=s.lines&&h<=room&&rows.every(r=>r.w<=maxWidth+.01)};
  }
  let result=typeset(s.size*unit);
  if(!result.fit&&s.autoFit){
    let lo=.8*unit,hi=s.size*unit;result=typeset(lo);
    for(let i=0;i<9;i++){const mid=(lo+hi)/2,trial=typeset(mid);if(trial.fit){lo=mid;result=trial;}else hi=mid;}
  }
  return result;
}
function paintText(ctx,l,b,unit,layout){
  const s=l.style,align={left:0,center:.5,right:1}[s.align],rows=layout.rows.slice(0,s.lines);
  let y=b.y+Math.max(layout.pad,(b.h-layout.h)/2);
  ctx.textBaseline='middle';ctx.lineJoin='round';
  ctx.shadowColor=s.shadowColor;ctx.shadowBlur=s.shadow*unit;ctx.shadowOffsetY=s.shadow*unit/2;
  for(const r of rows){
    ctx.font=r.font;const start=b.x+layout.pad+(b.w-layout.pad*2-r.w)*align;
    for(const part of r.words){
      let x=start+part.x;const mid=y+r.h/2;ctx.fillStyle=part.color;
      const chars=r.tracking?glyphs(part.text):[part.text];
      for(const ch of chars){
        // The editor ships individual static faces. Synthesize a reproducible
        // weight with the same outline geometry in Web Canvas and native Skia.
        const weight=Math.max(0,(part.weight-100)/800)*r.px*.048;
        if(s.stroke){ctx.strokeStyle=s.strokeColor;ctx.lineWidth=2*s.stroke*unit+weight;ctx.strokeText(ch,x,mid);}
        if(weight){ctx.strokeStyle=part.color;ctx.lineWidth=weight;ctx.strokeText(ch,x,mid);}
        ctx.fillText(ch,x,mid);if(r.tracking)x+=ctx.measureText(ch).width+r.tracking;
      }
    }
    y+=r.h;
  }
}
function motion(ctx,l,b,t,duration){
  const end=Math.min(l.end??duration,duration);
  const sec=Math.min(l.motionSeconds,(end-l.start)/2);
  ctx.globalAlpha*=l.opacity;
  for(const [effect,phase] of [[l.enter,t-l.start],[l.exit,end-t]]){
    if(effect==='still'||sec<=0||phase>=sec)continue;
    const u=Math.max(0,phase/sec),k=1-(1-u)**2;
    ctx.globalAlpha*=k;
    if(effect==='rise')ctx.translate(0,b.h*.28*(1-k));
    if(effect==='slide')ctx.translate(-b.w*.2*(1-k),0);
    if(effect==='zoom'){ctx.translate(b.x+b.w/2,b.y+b.h/2);ctx.scale(.8+.2*k,.8+.2*k);ctx.translate(-b.x-b.w/2,-b.y-b.h/2);}
  }
}
function panel(ctx,l,b,unit){
  const s=l.style,cta=l.kind==='cta',style=l.ctaStyle;
  const grad=l.kind==='gradient'||cta&&style==='gradient';
  const fill=!(cta&&['plain','outline'].includes(style));
  ctx.beginPath();ctx.roundRect(b.x,b.y,b.w,b.h,Math.min(b.w/2,b.h/2,s.radius*unit));
  if(fill){
    ctx.save();ctx.globalAlpha*=s.backgroundOpacity;
    if(grad){const g=ctx.createLinearGradient(b.x,b.y,b.x+b.w,b.y);g.addColorStop(0,s.accent);g.addColorStop(1,s.second);ctx.fillStyle=g;}
    else ctx.fillStyle=l.kind==='divider'?s.accent:s.background;
    ctx.fill();ctx.restore();
  }
  const border=Math.max(s.border,cta&&style==='outline'?3:0);
  if(border){ctx.strokeStyle=s.borderColor;ctx.lineWidth=border*unit;ctx.stroke();}
}
// Call once per frame after Series graphics and the legacy watermark. Rectangles
// use the same coordinate system in both previews and the exported alpha track.
export function drawBrand(ctx,s,{layout,time,duration,episode,images,track,cues=[],aspect='vertical',exporting=false}){
  const warnings=[],occupied=[];if(!s)return warnings;
  const {width:w,height:h}=ctx.canvas,u=Math.min(w,h)/1080;
  const safe=layout&&!exporting?guideRects(layout,w,h):[];
  if(layout&&!exporting)for(const item of layout.layers){
    if(item.visible&&(item.text||item.assetId))occupied.push({...rect(item,w,h),name:'layout '+item.id});
  }
  for(const l of s.layers){
    if(!activeAt(l,time,episode))continue;
    const bounds=worldBox(s,l,layout),b=rect(bounds,w,h);
    if(l.kind==='captions'&&!((track?.enabled?track.cues:cues).some(c=>c.start<=time&&time<c.end)))continue;
    ctx.save();motion(ctx,l,b,time,duration);
    if(l.kind==='logo'){
      const img=images.get(l.assetId);
      if(img)paintSource(ctx,img,fitSource(img.width,img.height,b,'contain'));
    }else if(l.kind==='captions'){
      const cap=track?.enabled?track:{...newCaptions(),enabled:true,cues};
      drawCaptions(ctx,{...cap,logo:{...cap.logo,id:''}},aspect,time,null,cap.placement&&cap.placement!=='inherit'?layout:{captionRegion:true,layers:[{...bounds,id:'lower',visible:true}]},ctx.globalAlpha);
    }else{
      panel(ctx,l,b,u);
      if(textKinds(l)){
        const block=textBlock(ctx,l,b,u);
        if(!block.fit){
          const warning=l.name+' exceeds its text box or line limit.';
          if(exporting){ctx.restore();throw Error(warning+' Increase its bounds or line limit, or shorten the copy.');}
          warnings.push(warning);
        }
        ctx.beginPath();ctx.rect(b.x,b.y,b.w,b.h);ctx.clip();paintText(ctx,l,b,u,block);
      }
    }
    ctx.restore();
    if(!exporting&&(textKinds(l)||l.kind==='logo'&&l.assetId)){
      for(const a of occupied)if(b.x<a.x+a.w&&b.x+b.w>a.x&&b.y<a.y+a.h&&b.y+b.h>a.y)warnings.push(l.name+' overlaps '+a.name+'.');
      if(b.x<0||b.y<0||b.x+b.w>w+1||b.y+b.h>h+1)warnings.push(l.name+' crosses the canvas edge.');
      for(const g of safe)if(b.x<g.x-1||b.y<g.y-1||b.x+b.w>g.x+g.w+1||b.y+b.h>g.y+g.h+1)warnings.push(l.name+' crosses the '+g.id+' '+g.type+' guide.');
      occupied.push({...b,name:l.name});
    }
  }
  return warnings;
}
