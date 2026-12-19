import QRCode from '../vendor/qr/index.js';
import {canvasEngine} from './series-render.mjs';
import {paintLayout,guideRects,sizes} from './canvas-layout.mjs';
import {drawContent} from './brand-draw.mjs';
import {variantProject} from './production.mjs';
import {run} from './media.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

export async function cardArt(card,w,h,logoPath,bgPath){
  const {createCanvas,loadImage}=await canvasEngine(),c=createCanvas(w,h),ctx=c.getContext('2d'),unit=Math.min(w,h);
  let fill=card.backgroundColor;
  if(card.gradient){fill=ctx.createLinearGradient(0,0,w,h);fill.addColorStop(0,card.backgroundColor);fill.addColorStop(1,card.second);}
  ctx.fillStyle=fill;ctx.fillRect(0,0,w,h);
  if(bgPath){const img=await loadImage(bgPath),k=Math.max(w/img.width,h/img.height);ctx.drawImage(img,(w-img.width*k)/2,(h-img.height*k)/2,img.width*k,img.height*k);ctx.fillStyle='#0008';ctx.fillRect(0,0,w,h);}
  if(logoPath){const img=await loadImage(logoPath),k=Math.min(w*.35/img.width,h*.16/img.height);ctx.drawImage(img,(w-img.width*k)/2,h*.09,img.width*k,img.height*k);}
  ctx.textAlign='center';ctx.textBaseline='middle';
  for(const [text,y,em,font,color] of [[card.headline,.34,.061,'editorial',card.accent],[card.cta,.50,.044,'arial','#ffffff'],[card.website,.64,.034,'arial','#ffffff'],[card.tagline,.72,.03,'arial',card.accent]]){
    const lines=text.split('\n');let fs=Math.min(unit*em,h*.13/Math.max(1,lines.length));ctx.font=fs+'px series-'+font;
    fs*=Math.min(1,w*.84/Math.max(1,...lines.map(l=>ctx.measureText(l).width)));ctx.font=fs+'px series-'+font;ctx.fillStyle=color;
    lines.forEach((line,i)=>ctx.fillText(line,w/2,h*y+(i-(lines.length-1)/2)*fs*1.15));
  }
  if(card.qr){const q=new QRCode(-1,1);q.addData(new URL(card.qr).href);q.make();const n=q.getModuleCount(),size=Math.max(1,Math.floor(Math.min(unit*.23,h*.19)/(n+8))),len=size*(n+8),x=Math.floor((w-len)/2),y=Math.floor(h*.79);
    ctx.fillStyle='white';ctx.fillRect(x,y,len,len);ctx.fillStyle='black';
    for(let row=0;row<n;row++)for(let col=0;col<n;col++)if(q.isDark(row,col))ctx.fillRect(x+(col+4)*size,y+(row+4)*size,size,size);
  }
  return c.encode('png');
}

export async function coverArt(p,aspect,kind,guides,sourceDir,brandDir,assets){
  if(!p.production)throw Error('Apply a production preset first.');
  const v=variantProject(p,aspect),cover=aspect===p.production.active?p.production.cover:p.production.covers?.[aspect]??{...p.production.cover,x:null,y:null,ctaX:null,ctaY:null,logoX:null,logoY:null},clip=p.assets.find(a=>a.id===(cover.assetId||p.clips[0]?.assetId)&&a.role==='video');
  if(!clip||cover.frame>=clip.duration)throw Error('Choose an uploaded video and a frame within its duration.');
  const [w,h]=aspect==='landscape'?[1280,720]:sizes[aspect],{createCanvas,loadImage}=await canvasEngine();
  const dir=await mkdtemp(join(tmpdir(),'herk-cover-'));
  try{
    const file=join(dir,'frame.png');await run('ffmpeg',['-v','error','-ss',String(cover.frame),'-i',join(sourceDir,clip.storageName),'-frames:v','1','-threads','1',file]);
    const img=await loadImage(file),canvas=createCanvas(w,h),ctx=canvas.getContext('2d'),images=new Map(),layout=v.settings.layout,b=structuredClone(v.settings.branded);
    for(const l of b.layers){
      const move=(x,y)=>{if(x!=null)l.box.x=x;if(y!=null)l.box.y=y;};
      if(l.kind==='headline'){l.text=cover.headline||l.text;move(cover.x,cover.y);}
      if(l.kind==='cta'){l.text=cover.cta||l.text;move(cover.ctaX,cover.ctaY);}
      if(l.kind==='logo'){l.assetId=cover.logoId||l.assetId;move(cover.logoX,cover.logoY);}
      l.enter=l.exit='still';l.start=0;l.end=null;
    }
    for(const id of new Set([layout.bg.assetId,...layout.layers.map(l=>l.assetId),...b.layers.map(l=>l.assetId)].filter(Boolean))){
      if(!assets.some(a=>a.id===id&&['logos','backgrounds'].includes(a.type)))throw Error('A cover asset is missing from this workspace.');
      images.set(id,await loadImage(join(brandDir,id)));
    }
    paintLayout(ctx,layout,images,img,p.clips.find(c=>c.assetId===clip.id)?.flipHorizontal);
    drawContent(ctx,{...v.settings,branded:b},{layout,time:0,duration:1,images,aspect,episode:p.episode.number,exporting:true},null);
    if(guides){ctx.strokeStyle='#b8fa83';ctx.lineWidth=3;ctx.setLineDash([12,8]);for(const r of guideRects(layout,w,h))ctx.strokeRect(r.x,r.y,r.w,r.h);}
    return canvas.encode(kind==='jpeg'?'jpeg':'png');
  }finally{await rm(dir,{recursive:true,force:true});}
}
