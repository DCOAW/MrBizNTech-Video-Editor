import {sizes,guideNames,checkLayout} from './canvas-layout.mjs';
import {validateBrand,ctaStyles,motions} from './brand-layers.mjs';
import {validateStyle} from './caption-studio.mjs';
import {profiles} from './zoom.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
const hex=v=>typeof v==='string'&&/^#[a-f\d]{6}$/i.test(v);
const str=(v,max)=>typeof v==='string'&&v.length<=max;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export function formatsOK(v){return Array.isArray(v)&&v.length>0&&v.length<=4&&new Set(v).size===v.length&&v.every(x=>Object.hasOwn(sizes,x));}
export function validateCard(c){
  check(c.version===2&&typeof c.enabled==='boolean'&&Number.isInteger(c.seconds)&&c.seconds>=1&&c.seconds<=30,'Card duration must be 1–30 seconds.');
  check([c.headline,c.cta,c.tagline,c.website].every(v=>str(v,400))&&[c.logoId,c.backgroundId].every(v=>v===''||uuid(v)),'Check card copy and asset references.');
  check([c.backgroundColor,c.second,c.accent].every(hex)&&typeof c.gradient==='boolean'&&[c.entrance,c.exit].every(v=>['none','fade'].includes(v))&&['cut','slideleft','wipeup','circleopen'].includes(c.transition),'Check card colors and transitions.');
  check(str(c.qr,350)&&(!c.qr||/^https?:\/\//i.test(c.qr)&&URL.canParse(c.qr)),'Use an HTTP or HTTPS URL for the QR code.');return c;
}
export function validatePreferences(v,assets){
  check(v&&str(v.tagline,200)&&str(v.website,180)&&hex(v.gray)&&Array.isArray(v.gradient)&&v.gradient.length===2&&v.gradient.every(hex),'Check kit text, gray and gradient.');
  check(['top-left','top-right'].includes(v.logoPosition)&&Object.hasOwn(ctaStyles,v.ctaStyle)&&motions.includes(v.animation)&&Object.hasOwn(guideNames,v.safeGuide)&&formatsOK(v.formats),'Check production preferences.');
  check(v.variants&&['gradient','black','white','personal'].every(k=>v.variants[k]===''||assets.some(a=>a.id===v.variants[k]&&a.type==='logos')),'A selected logo is missing. Upload the official asset or clear its assignment.');
  check([v.introBackground,v.outroBackground].every(id=>id===''||assets.some(a=>a.type==='backgrounds'&&a.id===id)),'Choose an available card background.');
  validateStyle(v.captionStyle);return v;
}
export function validateSpec(s,partial=false){
  check(s&&typeof s==='object','Choose production settings.');
  if(partial)check(Object.keys(s).every(k=>['seriesLabel','cta','subtitle','zoom','format','formats','captionStyle','captionPreset','logoVariant','musicId','intro','outro','savedVariants'].includes(k)),'Unknown series default.');
  const field=(k,ok)=>{if(!partial||s[k]!==undefined)check(ok(s[k]),'Invalid production '+k+'.');};
  if(!partial){field('name',v=>str(v,100)&&v.trim());field('kind',v=>['cto','accelerator','founder'].includes(v));}
  for(const k of ['seriesLabel','cta','subtitle'])field(k,v=>str(v,300));
  field('zoom',v=>Object.hasOwn(profiles,v));field('format',v=>Object.hasOwn(sizes,v));field('logoVariant',v=>['gradient','black','white','personal'].includes(v));
  if(s.formats)check(formatsOK(s.formats),'Choose at least one delivery format.');
  if(s.captionStyle)validateStyle(s.captionStyle);
  if(s.musicId)check(uuid(s.musicId),'Choose a music asset.');
  for(const c of [s.intro,s.outro])if(c)validateCard(c);
  if(s.savedVariants)for(const [key,v] of Object.entries(s.savedVariants)){check(Object.hasOwn(sizes,key),'Unknown variant.');checkLayout(v.layout);validateBrand(v.branded);check(['inherit','top','bottom','videoTop','videoCenter','videoBottom','custom'].includes(v.placement),'Invalid caption placement.');}
  return s;
}
export function validCover(c){
  check(c&&Number.isFinite(c.frame)&&c.frame>=0&&c.frame<=7200&&[c.assetId,c.logoId].every(v=>v===''||uuid(v))&&[c.headline,c.cta].every(v=>str(v,400)),'Choose a valid cover frame and copy.');
  for(const k of ['x','y','ctaX','ctaY','logoX','logoY'])check(c[k]===null||Number.isFinite(c[k])&&c[k]>=0&&c[k]<1,'Keep cover coordinates in the canvas.');
  return c;
}
