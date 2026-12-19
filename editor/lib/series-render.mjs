import {cardArt} from './production-art.mjs';
import {captionFrames} from './caption-studio.mjs';
import {headlineFace,captionFace,captionRegular} from './caption-face.mjs';
import {brandTicks} from './brand-layers.mjs';
import {drawContent,ownsCaptions,brandAssets} from './brand-draw.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFile, readFile } from 'node:fs/promises';
import { fonts } from './overlay-design.mjs';
import { textZones } from './text-layout.mjs';
import { drawStudio } from './series-draw.mjs';
import { styles,parseCaptions } from './series.mjs';

let engine;
export async function canvasEngine() {
  if (!engine) {
    const canvas = await import('@napi-rs/canvas').catch(() => {
      throw new Error('Install the Series Studio renderer with npm ci --omit=dev and restart.');
    });
    for (const [key, font] of Object.entries(fonts)) {
      const path = key==='editorial'?headlineFace:fileURLToPath(new URL('../fonts/'+font.file, import.meta.url));
      if (!canvas.GlobalFonts.registerFromPath(path, 'series-'+key)) throw new Error('Missing font: '+font.label);
    }
    if(!canvas.GlobalFonts.registerFromPath(captionRegular,'series-arialRegular')||!canvas.GlobalFonts.registerFromPath(captionFace,'series-arial'))throw Error('Caption font unavailable. Restore editor/caption-fonts from the checkout and restart the editor.');
    engine = canvas;
  }
  return engine;
}
export async function checkCanvas() {
  try { await canvasEngine(); return { ok:true, fonts:Object.values(fonts).map(f => f.label) }; }
  catch (error) { return { ok:false, error:error.message }; }
}

export async function normalizeLogo(bytes) {
  // Decode only bounded PNG bytes. Never pass a user filename, URL or SVG document to the native decoder.
  if (bytes.length < 33 || bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.toString('ascii',12,16) !== 'IHDR' || [16,20].some(i => !bytes.readUInt32BE(i) || bytes.readUInt32BE(i) > 4096)) {
    throw new Error('Choose a PNG up to 4096 × 4096 or upload SVG through the studio.');
  }
  const { createCanvas, loadImage } = await canvasEngine();
  const image = await loadImage(bytes);
  const scale = Math.min(1, 1600/Math.max(image.width, image.height));
  const canvas = createCanvas(Math.max(1, Math.round(image.width*scale)), Math.max(1, Math.round(image.height*scale)));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.encode('png');
}

async function artwork(studio, source) {
  const { loadImage } = await canvasEngine(), images = new Map();
  for (const id of new Set([...studio.brand.logos.slice(0,4), ...studio.episode.partnerLogos])) {
    images.set(id, await loadImage(await readFile(source(id))));
  }
  return images;
}
export async function thumbnail(studio, aspect, width, height, source, cover = null) {
  const { createCanvas } = await canvasEngine();
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  const layer = createCanvas(width, height);
  const { brand: b, episode: e, campaign } = studio;
  const gradient = ctx.createLinearGradient(0,0,width,height);
  gradient.addColorStop(0, b[styles[e.style].accent]);
  gradient.addColorStop(0.8, b.black);
  ctx.fillStyle = gradient; ctx.fillRect(0,0,width,height);
  if (cover) {
    const { loadImage } = await canvasEngine();
    ctx.drawImage(await loadImage(cover),0,0,width,height);
  }
  const scenes = cover ? studio.scenes.filter(s => s.kind === 'title').map(s => ({...s,end:2})) : [{ kind: 'title', text: b.templates.title.text || e.title, detail: campaign.name+'  /  EP '+e.number, start: 0, end: 2 }];
  drawStudio(layer.getContext('2d'), { ...studio, scenes }, aspect, 1, await artwork(studio, source));
  ctx.drawImage(layer, 0, 0);
  return canvas.encode('png');
}

// Hold still frames until the next change. FFmpeg reads one transparent track
// regardless of caption count. The manifest contains only generated basenames.
export async function studioTrack(plan, dir, source, signal, onUpdate) {
  const { studio, width, height, duration, settings } = plan;
  const { createCanvas } = await canvasEngine();
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  const images = studio ? await artwork(studio, source) : new Map();
  const track = plan.captionTrack,brand=settings.branded,episode=studio?.episode.number;
  const owns=ownsCaptions(brand,episode);
  const model=owns&&studio?{...studio,scenes:studio.scenes.filter(s=>s.kind!=='captions')}:studio;
  const brandedCues=owns&&plan.captionsAssetId ? parseCaptions(await readFile(source(plan.captionsAssetId),'utf8')) : (studio?.scenes??[]).filter(s=>s.kind==='captions');
  for(const id of brandAssets(brand))if(!images.has(id))images.set(id,await (await canvasEngine()).loadImage(await readFile(source(id))));
  const zones = textZones(width,height,settings.aspect,track,studio,plan.overlays,settings.layout);
  const logo = track?.logo.id && await (await canvasEngine()).loadImage(await readFile(source(track.logo.id)));
  const frames = new Set([0,...brandTicks(brand,duration,episode)]), last = Math.round(duration*30);
  for(const cue of owns?brandedCues:[]){frames.add(Math.ceil(cue.start*30-1e-7));frames.add(Math.ceil(cue.end*30-1e-7));}
  for(const n of captionFrames(track,duration))frames.add(n);
  for (const scene of studio?.scenes ?? []) {
    const t = studio.brand.templates[scene.kind];
    const ramp = t.motion === 'still' ? 0 : Math.ceil(Math.min(t.speed, (scene.end-scene.start)/3)*30);
    const start = Math.ceil(scene.start*30-1e-7), end = Math.ceil(scene.end*30-1e-7);
    for (let i = 0; i <= ramp; i++) {
      frames.add(start+i); frames.add(end-i);
    }
  }
  const ticks = [...frames].filter(n => n >= 0 && n < last).sort((a,b) => a-b);
  const manifest = ['ffconcat version 1.0'];
  for (const [i, n] of ticks.entries()) {
    signal?.throwIfAborted();
    if (i % 20 === 0) onUpdate({ stage: 'Drawing brand layers', progress: 0.78 + 0.05*i/ticks.length });
    if (model) drawStudio(ctx, model, settings.aspect, n/30+1e-8, images, false, zones);
    else ctx.clearRect(0,0,width,height);
    drawContent(ctx,settings,{layout:settings.layout,time:n/30+1e-8,duration,episode,images,track,cues:brandedCues,aspect:settings.aspect,exporting:true},logo);
    const file = 'layer-'+n+'.png';
    await writeFile(join(dir, file), await canvas.encode('png'));
    manifest.push('file '+file, 'option framerate 30', 'duration '+(((ticks[i+1] ?? last)-n)/30).toFixed(8));
  }
  await writeFile(join(dir, 'layers.ffconcat'), manifest.join('\n')+'\n');
}

export async function endCardImage(plan, logoPath, backgroundPath) {
  const {createCanvas,loadImage} = await canvasEngine();
  const {width,height} = plan;
  if(plan.settings.endCard.version===2)return cardArt(plan.settings.endCard,width,height,logoPath,backgroundPath);
  const {cta,website} = plan.settings.endCard;
  const canvas = createCanvas(width,height);
  const ctx = canvas.getContext('2d');
  const color = plan.settings.endCard.backgroundColor ?? '#101713';
  ctx.fillStyle = color;
  ctx.fillRect(0,0,width,height);
  if (backgroundPath) {
    const image = await loadImage(await readFile(backgroundPath));
    const cover = Math.max(width/image.width,height/image.height);
    ctx.drawImage(image,(width-image.width*cover)/2,(height-image.height*cover)/2,image.width*cover,image.height*cover);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0,0,width,height);
  }
  const [r,g,b] = color.slice(1).match(/../g).map(hex=>parseInt(hex,16));
  const lightBackground = !backgroundPath && .299*r+.587*g+.114*b > 150;
  const mark = await loadImage(await readFile(logoPath));
  const scale = Math.min(width*.55/mark.width,height*.24/mark.height);
  ctx.drawImage(mark,(width-mark.width*scale)/2,height*.33-mark.height*scale/2,mark.width*scale,mark.height*scale);
  const unit = Math.min(width,height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxWidth = width*.78;
  let size = unit*.066, rows;
  do {
    ctx.font = size+'px series-barlow';
    rows = [''];
    for (const word of cta.trim().split(/\s+/)) {
      const last = rows.length-1;
      const line = (rows[last]+' '+word).trim();
      if (rows[last] && ctx.measureText(line).width > maxWidth) rows.push(word);
      else rows[last] = line;
    }
    if (rows.length<=3) break;
    size *= .9;
  } while (size>6);
  ctx.fillStyle = lightBackground ? '#101713' : '#ffffff';
  rows.forEach((line,index)=>ctx.fillText(line,width/2,height*.55+(index-(rows.length-1)/2)*size*1.15,maxWidth));
  ctx.font = unit*.044+'px series-sans';
  ctx.fillStyle = lightBackground ? '#193c12' : '#cbf582';
  ctx.fillText(website.trim(),width/2,height*.73,maxWidth);
  return canvas.encode('png');
}
