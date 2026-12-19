import {newKit} from './series.mjs';
import {newLayout,sizes} from './canvas-layout.mjs';
import {newLayer,emptyStudio} from './brand-layers.mjs';
import {dnyStyle} from './caption-studio.mjs';
import {newCaptions} from './captions.mjs';
import {initialZoom,profiles} from './zoom.mjs';

export const dnyId='ed000000-0000-4000-8000-000000000001';
const keys=Object.keys(sizes);
const clone=structuredClone;

export function dnyKit(){
  const kit=newKit();
  Object.assign(kit,{id:dnyId,name:'DNY Enterprises',primary:'editorial',black:'#231F20',white:'#FFFFFF',red:'#D31C5C',orange:'#FAAF3C',gold:'#FAAF3C',revision:1,
    production:{tagline:'Strategy. Innovation. Execution.',website:'DNYEnterprises.com',gray:'#6D6F71',gradient:['#FAAF3C','#D31C5C'],variants:{gradient:'',black:'',white:'',personal:''},
      captionStyle:{...dnyStyle},logoPosition:'top-left',ctaStyle:'split',animation:'fade',safeGuide:'reels',formats:[...keys],introBackground:'',outroBackground:''}});
  for(const t of Object.values(kit.templates))t.enabled=false;
  kit.watermark='off';return kit;
}
export const initialPresets=[
  ['cto','DNY: Think Like a CTO','THINK LIKE A CTO','COMMENT DNY','Get our free AI playbook'],
  ['founder','MrBizNTech: Founder Insights','FOUNDER INSIGHTS','Follow for more business and technology insights',''],
  ['accelerator','DNY: Technology Accelerator','TECHNOLOGY ACCELERATOR','Book your FREE 15-minute exploration call','DNYEnterprises.com']
].map(([id,name,seriesLabel,cta,subtitle])=>({id,kind:id,name,seriesLabel,cta,subtitle,zoom:'Subtle Executive',format:'vertical',logoVariant:id==='founder'?'personal':'gradient',revision:1}));
export function makeCard(brand,commercial=false){
  return {version:2,enabled:true,seconds:commercial?5:3,transition:'cut',entrance:'fade',exit:'fade',backgroundColor:brand.black,backgroundId:brand.production?.outroBackground??'',gradient:false,
    second:brand.red,accent:brand.gold,logoId:brand.production?.variants.gradient??'',headline:commercial?'EXECUTION IS THE ADVANTAGE.':'KNOWLEDGE IS THE BEGINNING.',
    cta:commercial?'Book your FREE 15-minute exploration call.':"Comment DNY for our free AI-Era Entrepreneur's Playbook.",website:brand.production?.website??'',tagline:commercial?brand.production?.tagline??'':'',qr:''};
}
const episodeHeadline=(spec,e)=>(spec.kind==='founder'?e.takeaway:e.hook)||e.topic||e.title;
const box=(x,y,w,h)=>({x,y,w,h});
export function makeVariant(preset,kit,e,aspect){
  const founder=preset.kind==='founder',ad=preset.kind==='accelerator',land=aspect==='landscape';
  const layout=newLayout(ad?'compact':'dny'),branded=emptyStudio(),prefs=kit.production??dnyKit().production;
  const layer=id=>layout.layers.find(l=>l.id===id);
  layout.bg.color=kit.black;
  if(land){
    Object.assign(layer('video'),box(.045,.20,.55,.63));Object.assign(layer('headline'),box(.62,.23,.32,.22));
    Object.assign(layer('lower'),box(.62,.48,.32,.23));Object.assign(layer('cta'),box(.08,.84,.84,.09));
  }else if(aspect!=='vertical'){
    Object.assign(layer('video'),box(.08,.29,.84,.40));Object.assign(layer('headline'),box(.08,.125,.84,.15));
    Object.assign(layer('lower'),box(.08,.70,.84,.12));Object.assign(layer('cta'),box(.08,.83,.84,.11));
  }
  for(const [key,g] of Object.entries(layout.guides))g.ui=key===(land?'linkedin':prefs.safeGuide);
  const add=(kind,name,b,text='')=>{const l=newLayer(kind);l.name=name;l.box=b;l.text=text;l.style.color=kit.white;l.style.font=kit.primary;l.style.accent=prefs.gradient[0];l.style.second=prefs.gradient[1];l.enter=prefs.animation;l.motionSeconds=.28;branded.layers.push(l);return l;};
  const top=layer('headline'),lower=layer('lower'),call=layer('cta');
  const headerY=land?.061:aspect==='vertical'?(ad?.103:.137):.065;
  const mark=add('logo','Brand logo',box(.075,headerY,.12,.045));mark.assetId=prefs.variants[preset.logoVariant]||prefs.variants.gradient||kit.logos[0]||'';
  if(prefs.logoPosition==='top-right')mark.box.x=.79;
  const label=add('series','Series label',box(mark.box.x>.5?.075:.21,headerY,land?.48:.58,.045),preset.seriesLabel);label.style.color=kit.gold;label.style.size=39;
  const dest=founder?lower:top,heading=add('headline','Episode headline',box(dest.x,dest.y,dest.w,dest.h),episodeHeadline(preset,e));heading.style.size=ad?84:68;
  const accent=add('gradient','Signature divider',box(dest.x,dest.y+dest.h-.004,dest.w,.004));accent.style.radius=0;
  const cap=founder?top:lower;add('captions','Episode captions',box(cap.x,cap.y,cap.w,cap.h));
  const cta=add('cta','Production CTA',box(call.x,call.y,call.w,call.h),e.cta||preset.cta);cta.ctaStyle=ad?'solid':prefs.ctaStyle;cta.subtitle=preset.subtitle;cta.style.font='sans';cta.style.size=ad?47:40;
  cta.style.background=ad?kit.red:kit.black;cta.style.backgroundOpacity=ad?1:0;
  return {layout,branded,placement:'custom',box:box(cap.x,cap.y,cap.w,cap.h)};
}
function capture(p){
  return clone({layout:p.settings.layout,branded:p.settings.branded,placement:p.captionTrack?.placement??'inherit',box:p.captionTrack?.box});
}
function install(p,v,aspect){
  Object.assign(p.settings,{aspect,layout:clone(v.layout),branded:clone(v.branded)});
  p.captionTrack??=newCaptions();p.captionTrack.placement=v.placement;
  if(v.box)p.captionTrack.box=clone(v.box);else delete p.captionTrack.box;
}
export function variantProject(p,aspect){
  if(!Object.hasOwn(sizes,aspect))throw Error('Choose a supported output format.');
  const out={...p,settings:{...p.settings},captionTrack:p.captionTrack&&{...p.captionTrack}};
  if(p.production&&aspect!==p.production.active)install(out,p.production.variants[aspect],aspect);
  return out;
}
export function switchFormat(p,aspect){
  if(!p.production||!Object.hasOwn(sizes,aspect))throw Error('Select a production preset and a supported format.');
  p.production.variants[p.production.active]=capture(p);
  (p.production.covers??={})[p.production.active]=clone(p.production.cover);
  p.production.cover=clone(p.production.covers[aspect]??{...p.production.cover,x:null,y:null,ctaX:null,ctaY:null,logoX:null,logoY:null});
  p.production.revision=(p.production.revision??0)+1;
  install(p,p.production.variants[aspect],aspect);p.production.active=aspect;
}
export function createProduction(p,campaign,kit,preset){
  if(!preset||!kit)throw Error('Choose an available series preset and brand kit.');
  const spec={...preset,...campaign.defaults},prefs=kit.production??dnyKit().production;
  const variants=Object.fromEntries(keys.map(a=>[a,makeVariant(spec,kit,p.episode,a)]));
  if(spec.savedVariants)for(const a of keys)if(spec.savedVariants[a])variants[a]=clone(spec.savedVariants[a]);
  for(const variant of Object.values(variants)){
    for(const l of variant.branded.layers){
      if(l.binding==='headline')l.text=episodeHeadline(spec,p.episode);
      if(l.binding==='cta')l.text=p.episode.cta||spec.cta;
    }
  }
  const active=spec.format??'vertical';
  p.production={version:2,revision:(p.production?.revision??0)+1,active,presetId:preset.id,presetRevision:preset.revision,kitId:kit.id,kitRevision:kit.revision??1,kit:clone(kit),spec:clone(spec),variants,
    exports:clone(spec.formats??prefs.formats),cover:{frame:0,assetId:'',headline:'',cta:'',logoId:'',x:null,y:null,ctaX:null,ctaY:null,logoX:null,logoY:null}};
  p.captionTrack??=newCaptions();p.captionTrack.style={...prefs.captionStyle,...spec.captionStyle};
  p.captionTrack.enabled=true;install(p,variants[active],active);
  const zoom=p.settings.zoom??initialZoom();p.settings.zoom={...zoom,preset:spec.zoom,peak:profiles[spec.zoom][0],spacing:profiles[spec.zoom][1]};
  p.settings.endCard={...makeCard(kit,preset.kind==='accelerator'),...spec.outro};
  p.settings.introCard={...makeCard(kit),enabled:false,headline:spec.seriesLabel,cta:'',tagline:'',backgroundId:prefs.introBackground,...spec.intro};
  if(spec.musicId)p.production.kit.music=[spec.musicId];
}
export function refreshCopy(p,old){
  if(!p.production)return;
  const spec=p.production.spec;
  for(const v of Object.values(p.production.variants).concat([{branded:p.settings.branded}])){
    for(const l of v.branded?.layers??[]){
      if(l.name==='Episode headline'&&l.text===episodeHeadline(spec,old))l.text=episodeHeadline(spec,p.episode);
      if(l.name==='Production CTA'&&l.text===(old.cta||spec.cta))l.text=p.episode.cta||spec.cta;
    }
  }
}
export function presetsFromProject(p,name){
  const variants=clone(p.production.variants);variants[p.production.active]=capture(p);
  for(const v of Object.values(variants))for(const l of v.branded.layers){
    if(l.name==='Episode headline'&&l.text===episodeHeadline(p.production.spec,p.episode)){l.binding='headline';l.text='';}
    if(l.name==='Production CTA'&&l.text===(p.episode.cta||p.production.spec.cta)){l.binding='cta';l.text='';}
  }
  return {...p.production.spec,id:undefined,name,savedVariants:variants,zoom:p.settings.zoom.preset,outro:p.settings.endCard,intro:p.settings.introCard,captionStyle:p.captionTrack.style,formats:p.production.exports};
}
export function checkpoint(p){
  const take=({production,settings,captionTrack})=>clone({production,settings:{layout:settings.layout,branded:settings.branded,aspect:settings.aspect,zoom:settings.zoom,introCard:settings.introCard,endCard:settings.endCard},caption:captionTrack&&{style:captionTrack.style,placement:captionTrack.placement,box:captionTrack.box,enabled:captionTrack.enabled}});
  p.productionUndo=take(p);delete p.productionRedo;
}
export function restoreProduction(p,redo){
  const entry=p[redo?'productionRedo':'productionUndo'];if(!entry)throw Error('No production change to restore.');
  checkpoint(p);const current=p.productionUndo;delete p.productionUndo;
  p[redo?'productionUndo':'productionRedo']=current;p.production=entry.production;Object.assign(p.settings,entry.settings);
  if(entry.caption)Object.assign(p.captionTrack??=newCaptions(),entry.caption);else if(p.captionTrack)p.captionTrack.enabled=false;
}
