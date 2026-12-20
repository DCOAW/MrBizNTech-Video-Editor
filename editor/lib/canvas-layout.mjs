// Rectangles and crop insets use fractions of the canvas and source respectively.
export const sizes={vertical:[1080,1920],landscape:[1920,1080],portrait:[1080,1350],square:[1080,1080]};
export const layerNames={top:'Top clearance',logo:'Logo / series label',headline:'Headline',video:'Footage',lower:'Lower content',cta:'Call to action',bottom:'Bottom clearance'};
export const textAlignments={left:'Left',center:'Center',right:'Right'};
export const textLayerIds=['logo','headline','lower','cta'];
export const alignmentFactor=align=>align==='center'?.5:align==='right'?1:0;
export function alignLayoutText(layout,align){
  if(!Object.hasOwn(textAlignments,align))throw Error('Choose left, center or right text alignment.');
  for(const layer of layout.layers)if(textLayerIds.includes(layer.id)&&!layer.locked)layer.textAlign=align;
}
export const guideNames={reels:'Instagram Reels',profile:'Instagram profile',tiktok:'TikTok',facebook:'Facebook Reels',shorts:'YouTube Shorts',linkedin:'LinkedIn',custom:'Custom'};
const guideDefaults={reels:[14,25,7,16,4/5],profile:[8,12,5,5,3/4],tiktok:[10,22,6,18,1],facebook:[12,22,6,16,4/5],shorts:[10,22,6,17,1],linkedin:[7,12,5,5,4/5],custom:[10,15,6,10,1]};
export function newLayout(preset='full') {
  const compact=preset==='compact';
  const spans=compact?[[0,215],[225,295],[310,413],[425,935],[950,1060],[1080,1235],[1240,1920]]:
    [[0,270],[280,370],[380,510],[540,1148],[1165,1285],[1315,1405],[1440,1920]];
  const layers=Object.keys(layerNames).map((id,i)=>{
    const wide=['top','video','bottom'].includes(id),full=id==='video'&&preset==='full';
    return {id,x:wide?0:80/1080,y:full?0:spans[i][0]/1920,w:wide?1:820/1080,
      h:full?1:(spans[i][1]-spans[i][0])/1920,visible:true,locked:id==='top'||id==='bottom',
      text:'',color:'#ffffff',assetId:'',...(textLayerIds.includes(id)?{textAlign:'left'}:{})};
  });
  return {version:1,custom:null,codec:'mp4',layers,
    video:{fit:'contain',scale:1,flip:false,lockRatio:true,crop:{left:0,right:0,top:0,bottom:0}},
    bg:{type:'solid',color:preset==='full'?'#000000':'#101419',second:'#23445b',angle:90,opacity:1,assetId:''},
    guides:Object.fromEntries(Object.entries(guideDefaults).map(([id,[top,bottom,left,right,ratio]])=>[id,{
      ui:id==='reels'&&preset!=='full',crop:false,top:top/100,bottom:bottom/100,left:left/100,right:right/100,ratio}])),
    captionRegion:preset!=='full',snap:true,centers:true,bands:true};
}
const range=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const color=s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s);
const asset=s=>s===''||typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s);
export function checkLayout(l) {
  const check=(v,msg)=>{if(!v)throw new Error('Layout: '+msg);};
  check(l?.version===1,'unsupported version.');
  check(l.custom===null||Array.isArray(l.custom)&&l.custom.length===2&&l.custom.every(n=>Number.isInteger(n)&&n%2===0&&range(n,64,4096)),'use even canvas dimensions from 64 to 4096.');
  check(['mp4','mov'].includes(l.codec),'choose an export codec.');
  check(Array.isArray(l.layers)&&l.layers.length===7&&new Set(l.layers.map(p=>p.id)).size===7,'invalid layer stack.');
  for(const p of l.layers)check(Object.hasOwn(layerNames,p.id)&&range(p.x,-1,1)&&range(p.y,-1,1)&&range(p.w,.005,2)&&range(p.h,.005,2)&&typeof p.visible==='boolean'&&typeof p.locked==='boolean'&&typeof p.text==='string'&&p.text.length<=200&&color(p.color)&&asset(p.assetId),'invalid layer bounds or content.');
  for(const p of l.layers){
    check(p.textAlign===undefined||textLayerIds.includes(p.id)&&Object.hasOwn(textAlignments,p.textAlign),'invalid text alignment.');
    check(p.captionAlign===undefined||['headline','lower'].includes(p.id)&&Object.hasOwn(textAlignments,p.captionAlign),'invalid caption region alignment.');
  }
  const {video:v,bg:b}=l;
  check(v&&['contain','cover','custom'].includes(v.fit)&&range(v.scale,.1,4)&&typeof v.flip==='boolean'&&typeof v.lockRatio==='boolean','invalid footage framing.');
  check(v.crop&&['top','bottom','left','right'].every(k=>range(v.crop[k],0,.95))&&v.crop.left+v.crop.right<=.98&&v.crop.top+v.crop.bottom<=.98,'crop must leave some footage.');
  check(b&&['solid','gradient','image','blur','transparent'].includes(b.type)&&color(b.color)&&color(b.second)&&asset(b.assetId)&&range(b.angle,0,360)&&range(b.opacity,0,1),'invalid background.');
  check(b.type!=='transparent'||l.codec==='mov','transparency requires QuickTime Animation (MOV).');
  check([l.snap,l.centers,l.bands,l.captionRegion].every(x=>typeof x==='boolean'),'invalid guide switches.');
  for(const id of Object.keys(guideNames)){
    const g=l.guides?.[id];
    check(g&&typeof g.ui==='boolean'&&typeof g.crop==='boolean'&&['top','bottom','left','right'].every(k=>range(g[k],0,.99))&&g.top+g.bottom<1&&g.left+g.right<1&&range(g.ratio,.1,10),'invalid margins or crop ratio.');
  }
  return l;
}
export function dimensions(l,aspect,quality='final'){
  const [w,h]=l.custom??sizes[aspect];
  if(!l.custom&&aspect==='portrait'&&quality!=='final')return [544,680];
  return quality==='final'?[w,h]:[w,h].map(n=>Math.max(2,2*Math.round(n/4)));
}
export function rect(p,w,h){return {x:Math.round(p.x*w),y:Math.round(p.y*h),w:Math.max(2,Math.round(p.w*w)),h:Math.max(2,Math.round(p.h*h))};}
export function fitSource(sw,sh,box,fit='contain',crop={},scale=1){
  // Work in source pixels, then clip the destination to the footage boundary.
  const x=Math.round(sw*(crop.left||0)), y=Math.round(sh*(crop.top||0));
  const cw=Math.max(1,sw-x-Math.round(sw*(crop.right||0))),ch=Math.max(1,sh-y-Math.round(sh*(crop.bottom||0)));
  const k=fit==='cover'?Math.max(box.w/cw,box.h/ch):Math.min(box.w/cw,box.h/ch);
  const dw=(fit==='custom'?box.w:cw*k)*scale,dh=(fit==='custom'?box.h:ch*k)*scale;
  const w=Math.min(box.w,dw),h=Math.min(box.h,dh);
  return {sx:x+cw*(1-w/dw)/2,sy:y+ch*(1-h/dh)/2,sw:cw*w/dw,sh:ch*h/dh,
    x:Math.round(box.x+(box.w-w)/2),y:Math.round(box.y+(box.h-h)/2),w:Math.max(1,Math.round(w)),h:Math.max(1,Math.round(h))};
}
export function guideRects(l,w,h){
  const result=[];
  for(const [id,g] of Object.entries(l.guides)){
    if(g.ui)result.push({id,type:'ui',...rect({x:g.left,y:g.top,w:1-g.left-g.right,h:1-g.top-g.bottom},w,h)});
    if(g.crop){const cw=Math.min(w,h*g.ratio),ch=cw/g.ratio;result.push({id,type:'crop',x:(w-cw)/2,y:(h-ch)/2,w:cw,h:ch});}
  }
  return result;
}
export function paintSource(ctx,img,g,flip=false){
  ctx.save();ctx.translate(g.x+(flip?g.w:0),g.y);if(flip)ctx.scale(-1,1);
  ctx.drawImage(img,g.sx,g.sy,g.sw,g.sh,0,0,g.w,g.h);ctx.restore();
}
export function paintBackground(ctx,l,images,footage){
  const {width:w,height:h}=ctx.canvas,b=l.bg;
  if(l.codec==='mp4'){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);}
  ctx.save();ctx.globalAlpha=b.opacity;
  if(b.type==='solid'||b.type==='gradient'){
    ctx.fillStyle=b.color;
    if(b.type==='gradient'){
      const a=b.angle*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),r=(Math.abs(w*dx)+Math.abs(h*dy))/2;
      const g=ctx.createLinearGradient(w/2-r*dx,h/2-r*dy,w/2+r*dx,h/2+r*dy);g.addColorStop(0,b.color);g.addColorStop(1,b.second);ctx.fillStyle=g;
    }
    ctx.fillRect(0,0,w,h);
  }else{
    const img=b.type==='image'?images.get(b.assetId):b.type==='blur'?footage:null;
    if(img){if(b.type==='blur')ctx.filter='blur('+Math.max(1,Math.round(Math.min(w,h)*.025))+'px)';
      paintSource(ctx,img,fitSource(img.videoWidth||img.width,img.videoHeight||img.height,{x:0,y:0,w,h},'cover',{},b.type==='blur'?1.16:1));}
  }
  ctx.restore();
}
export function paintLayer(ctx,p,images) {
  if(!p.visible||['video','top','bottom'].includes(p.id))return;
  const box=rect(p,ctx.canvas.width,ctx.canvas.height);
  ctx.save();ctx.beginPath();ctx.rect(box.x,box.y,box.w,box.h);ctx.clip();
  let x=box.x,w=box.w;
  const image=p.id==='logo'&&images.get(p.assetId);
  if(image){const iw=p.text?Math.min(w*.35,box.h*image.width/image.height):w;
    paintSource(ctx,image,fitSource(image.width,image.height,{...box,w:iw}));x+=iw+box.h*.15;w-=iw+box.h*.15;}
  if(p.text && w>0){
    const lines=p.text.split('\n'), lineH=box.h/lines.length;
    ctx.fillStyle=p.color;ctx.textBaseline='middle';
    ctx.font=Math.max(1,Math.min(lineH*.78,ctx.canvas.width*(p.id==='headline'?.077:.048)))+'px series-'+(p.id==='headline'?'archivo':'barlow');
    // Align each line inside the available text area, not the canvas or
    // the logo's image box. Explicit width fitting avoids renderer-specific
    // alignment of fillText's maxWidth and keeps long lines inside the layer.
    ctx.textAlign='left';
    const align=alignmentFactor(p.textAlign);
    lines.forEach((line,i)=>{
      const measured=ctx.measureText(line).width;
      if(!measured)return;
      const fitted=Math.min(measured,w);
      const start=x+(w-fitted)*align;
      ctx.save();ctx.translate(start,0);ctx.scale(fitted/measured,1);
      ctx.fillText(line,0,box.y+(i+.5)*lineH);ctx.restore();
    });
  }
  ctx.restore();
}

export function paintLayout(ctx,l,images,source,flip=false,zoom=null){
  const {width:w,height:h}=ctx.canvas;
  ctx.clearRect(0,0,w,h);paintBackground(ctx,l,images,source);
  for(const p of l.layers){
    if(!p.visible)continue;
    if(p.id!=='video'){paintLayer(ctx,p,images);continue;}
    if(!source)continue;
    const v=l.video,g=fitSource(source.videoWidth||source.width,source.videoHeight||source.height,rect(p,w,h),v.fit,v.crop,v.scale);
    ctx.save();ctx.beginPath();ctx.rect(g.x,g.y,g.w,g.h);ctx.clip();
    if(zoom){const x=g.x+g.w*zoom.x,y=g.y+g.h*zoom.y;ctx.translate(x,y);ctx.scale(zoom.scale,zoom.scale);ctx.translate(-x,-y);}
    paintSource(ctx,source,g,Boolean(flip)!==v.flip);ctx.restore();
  }
}
