import {join} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {canvasEngine} from './series-render.mjs';
import {rect,fitSource,paintBackground,paintLayer} from './canvas-layout.mjs';
import {zoomFilter} from './zoom.mjs';

// Only authored artwork goes into these plates. Selection and platform guides
// live in the browser. Splitting at the footage layer preserves stack order.
export async function layoutPlates(plan,dir,source) {
  const {createCanvas,loadImage}=await canvasEngine(),l=plan.settings.layout,images=new Map();
  for(const id of [l.bg.assetId,...l.layers.map(p=>p.assetId)].filter(Boolean))
    if(!images.has(id))images.set(id,await loadImage(source(id)));
  const c=createCanvas(plan.width,plan.height),ctx=c.getContext('2d');
  const index=l.layers.findIndex(p=>p.id==='video');
  paintBackground(ctx,l,images,null);
  await writeFile(join(dir,'canvas-back.png'),await c.encode('png'));
  for(const [name,layers] of [['under',l.layers.slice(0,index)],['over',l.layers.slice(index+1)]]){
    ctx.clearRect(0,0,c.width,c.height);for(const p of layers)paintLayer(ctx,p,images);
    await writeFile(join(dir,'canvas-'+name+'.png'),await c.encode('png'));
  }
}

export function composeFootage({plan,asset,args,filters,firstInput,sourceLabel,prefix,dir,flip,duration,moves=[],offset=0}){
  const l=plan.settings.layout,v=l.video,p=l.layers.find(p=>p.id==='video'),w=plan.width,h=plan.height;
  const label=name=>'['+prefix+name+']';
  let input=firstInput;
  function plate(name){
    args.push('-threads','1','-framerate','30','-i',join(dir,'canvas-'+name+'.png'));
    return '['+(input++)+':v]';
  }
  const bg=plate('back'),under=plate('under'),over=plate('over');
  filters.push(bg+'tpad=stop_mode=clone:stop='+Math.ceil(duration*30)+label('bg'));
  let base=label('bg'),video=sourceLabel;
  const overlay=(a,b,x,y,out)=>{filters.push(a+b+'overlay=x='+x+':y='+y+':format=auto'+label(out));return label(out);};
  if(l.bg.type==='blur'){
    filters.push(video+'split'+label('src')+label('blurIn'));video=label('src');
    const g=fitSource(asset.width,asset.height,{x:0,y:0,w,h},'cover',{},1.16);
    filters.push(label('blurIn')+cropFilter(g)+',scale='+w+':'+h+',setsar=1,format=rgba,gblur=sigma='+Math.max(1,Math.round(Math.min(w,h)*.025))+',colorchannelmixer=aa='+l.bg.opacity+label('blur'));
    base=overlay(base,label('blur'),0,0,'backdrop');
  }
  base=overlay(base,under,0,0,'under');
  if(p.visible){
    const g=fitSource(asset.width,asset.height,rect(p,w,h),v.fit,v.crop,v.scale);
    const effects=moves.filter(m=>m.enabled!==false&&m.end>offset&&m.start<offset+duration).map(m=>zoomFilter(m,offset));
    filters.push(video+[cropFilter(g),'scale='+g.w+':'+g.h,'setsar=1',...(Boolean(flip)!==v.flip?['hflip']:[]),...effects,'format=rgba'].join(',')+label('fg'));
    base=overlay(base,label('fg'),g.x,g.y,'placed');
  }else filters.push(video+'nullsink');
  return {picture:overlay(base,over,0,0,'done'),nextInput:input};
}
function cropFilter(g){
  return 'crop=w='+Math.max(1,Math.round(g.sw))+':h='+Math.max(1,Math.round(g.sh))+':x='+Math.round(g.sx)+':y='+Math.round(g.sy)+':exact=1';
}
