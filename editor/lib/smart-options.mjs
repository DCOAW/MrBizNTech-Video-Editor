import {sizes} from './canvas-layout.mjs';
import {easings} from './zoom.mjs';
import {validateStyle} from './caption-studio.mjs';
export const categories=['Curiosity','Bold statement','Contrarian','Emotional','Educational','Problem','Question','Humor','Storytelling','Social proof','Data','Inspirational','Visual'];
const check=(ok,message)=>{if(!ok)throw Error(message);};
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
export const motionNames=['Static camera','Quick punch-in','Double punch-in','Progressive zoom','Impact zoom','Snap zoom','Slow cinematic push','Zoom-out reveal','Subtle handheld movement','Subject-focused reframing'];
export const transitions={cut:'Hard / jump cut',fade:'Crossfade',fadeblack:'Dip to black',fadewhite:'Flash / dip to white',slideleft:'Slide left',slideright:'Slide right',wipeleft:'Wipe left',wiperight:'Wipe right',hblur:'Horizontal motion blur',pixelize:'Pixel transition'};
export const intensities=['None','Minimal','Professional','Energetic','Cinematic','High-energy social'];
export const variationDefaults={count:5,control:true,strategy:'controlled',repeat:'cold',min:3,target:5,max:8,style:'Clean Executive',
  categories:[],unique:true,motion:'Quick punch-in',peak:118,speed:.23,focusX:.5,focusY:.38,easing:'ease-out',
  transition:'cut',transitionSeconds:.25,endTransition:'none',endSeconds:.3,soundId:'',soundVolume:.16,soundStart:0,soundDuration:.4,
  audioIntensity:'Professional',soundLicense:'',autoSound:false,headline:'',captionStyle:null,maxDuration:null,trimBody:false,outro:true,creative:['motion','transition'],format:'vertical',quality:'final'};
export const builtInStyles={
  'Clean Executive':{motion:'Quick punch-in',peak:112,transition:'cut',audioIntensity:'Minimal',soundVolume:.08},
  'High-Energy Creator':{motion:'Double punch-in',peak:125,transition:'hblur',audioIntensity:'High-energy social',soundVolume:.2},
  'Cinematic Storyteller':{motion:'Slow cinematic push',peak:112,transition:'fade',audioIntensity:'Cinematic',soundVolume:.12},
  'Educational Authority':{motion:'Progressive zoom',peak:115,transition:'cut',audioIntensity:'Professional',soundVolume:.1},
  'Street Interview':{motion:'Subject-focused reframing',peak:118,transition:'slideleft',audioIntensity:'Energetic',soundVolume:.15},
  'Community Impact':{motion:'Slow cinematic push',peak:108,transition:'fade',audioIntensity:'Minimal',soundVolume:.08}
};
export function variationOptions(input={}){
  const o={...variationDefaults,...Object.fromEntries(Object.keys(variationDefaults).filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]))};
  check(Number.isInteger(o.count)&&finite(o.count,1,20)&&[o.control,o.unique,o.trimBody,o.outro,o.autoSound].every(v=>typeof v==='boolean'),'Choose 1–20 variations and valid switches.');
  check(['controlled','creative'].includes(o.strategy)&&['cold','seamless','condensed','recommend'].includes(o.repeat),'Choose a generation and repetition strategy.');
  check(finite(o.min,1,30)&&finite(o.target,o.min,30)&&finite(o.max,o.target,30),'Hook duration must be ordered and between 1 and 30 seconds.');
  check(Array.isArray(o.categories)&&o.categories.every(c=>categories.includes(c))&&typeof o.style==='string'&&o.style.length<=100,'Check hook categories and style.');
  check(motionNames.includes(o.motion)&&Number.isInteger(o.peak)&&finite(o.peak,101,130)&&finite(o.speed,.1,2)&&finite(o.focusX,0,1)&&finite(o.focusY,0,1)&&Object.hasOwn(easings,o.easing),'Check camera motion values.');
  check(Object.hasOwn(transitions,o.transition)&&finite(o.transitionSeconds,.15,1)&&['none','black','white'].includes(o.endTransition)&&finite(o.endSeconds,.15,1),'Check transition settings.');
  check(typeof o.soundId==='string'&&(!o.soundId||/^[a-f0-9-]{36}$/.test(o.soundId))&&finite(o.soundVolume,0,.5)&&finite(o.soundStart,0,30)&&finite(o.soundDuration,.05,3)&&intensities.includes(o.audioIntensity)&&typeof o.soundLicense==='string'&&o.soundLicense.length<=300,'Check sound effect and license settings.');
  check(typeof o.headline==='string'&&o.headline.length<=100&&(!o.captionStyle||typeof o.captionStyle==='object')&&(o.maxDuration===null||finite(o.maxDuration,1,7200))&&Array.isArray(o.creative)&&o.creative.every(k=>['motion','transition','sound','headline','caption'].includes(k)),'Check text and duration settings.');
  if(o.captionStyle)validateStyle(o.captionStyle);
  check(Object.hasOwn(sizes,o.format)&&['draft','final'].includes(o.quality),'Choose an export format and quality.');
  return o;
}
