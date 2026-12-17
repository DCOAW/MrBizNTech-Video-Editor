// Canvas 2D runs in both the browser preview and the offline render worker.
import { drawSeriesIntro, introFrame, introGuide } from './series-intro.mjs';
import { styles } from './series.mjs';

import { safeZone, textZones } from './text-layout.mjs';
export { safeZone };

function anchor(zone, position, w, h) {
  const x = position.endsWith('left') ? 0 : position.endsWith('right') ? 1 : 0.5;
  const y = position.startsWith('top') ? 0 : position.startsWith('bottom') ? 1 : position === 'lower-left' ? 0.68 : 0.5;
  return [zone.x + (zone.w-w)*x, zone.y + (zone.h-h)*y];
}
function logo(ctx, image, x, y, w, h) {
  if (!image) return;
  const s = Math.min(w/image.width, h/image.height);
  ctx.drawImage(image, x+(w-image.width*s)/2, y+(h-image.height*s)/2, image.width*s, image.height*s);
}
function lines(ctx, text, max) {
  const result = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (line && ctx.measureText(line+' '+word).width > max) { result.push(line); line = ''; }
    line = line ? line+' '+word : word;
  }
  if (line) result.push(line);
  return result;
}

export function drawStudio(ctx, studio, aspect, time, images, guides = false, zones) {
  const { width: w, height: h } = ctx.canvas, unit = Math.min(w, h);
  ctx.clearRect(0, 0, w, h);
  const { brand: b, episode: e, scenes } = studio;
  const { accent, motion } = styles[e.style], frame = safeZone(w, h, aspect);
  zones ??= textZones(w,h,aspect,null,studio);
  for (const scene of scenes) {
    if (time < scene.start || time >= scene.end) continue;
    const { kind, text, detail } = scene, t = b.templates[kind];
    const caption = kind === 'captions', lower = kind === 'speaker';
    const reserved = zones.get(scene), zone = reserved ?? frame;
    const effect = t.motion || motion;
    const speed = Math.min(t.speed, (scene.end-scene.start)/3);
    const u = !speed || effect === 'still' ? 1 : Math.min(1, (time-scene.start)/speed, (scene.end-time)/speed);
    const v = t.easing === 'smooth' ? u*u*(3-2*u) : t.easing === 'ease-out' ? 1-(1-u)**3 : u;
    ctx.save();
    ctx.globalAlpha = v*t.opacity;
    if (kind === 'intro' && t.seriesIntro) {
      const size = unit*b.markSize;
      const mark = b.watermark !== 'off' && b.logos.length && b.markOpacity > 0
        ? [...anchor(frame,b.watermark,size,size),size] : null;
      drawSeriesIntro(ctx, studio, scene, t, introFrame(w,h,aspect,frame), reserved, v, effect, mark);
      ctx.restore();
      continue;
    }
    if (kind === 'transition') {
      ctx.fillStyle = b[accent];
      ctx.fillRect(0, 0, w, h);
    }
    const pad = Math.min(unit*0.031, zone.h*0.12);
    const fraction = { speaker:0.78, stat:0.83, outro:0.86, quote:0.92, captions:1 }[kind] ?? 0.94;
    const maxWidth = zone.w*fraction-2*pad;
    const face = t.font || (caption ? b.caption : lower ? b.secondary : b.primary);
    let size = unit * t.size * (kind === 'stat' ? 0.113 : lower || caption ? 0.055 : 0.074);
    const logos = kind === 'intro' ? b.logos.slice(0, 4) : kind === 'partner' ? e.partnerLogos : [];
    const logoH = logos.length ? Math.min(unit*0.13, zone.h*0.35) : 0;
    let rows, sub, small, height;
    do {
      ctx.font = size+'px series-'+face;
      rows = lines(ctx, text, maxWidth);
      small = Math.min(size*0.62, unit*0.044);
      ctx.font = small+'px series-'+b.secondary;
      sub = lines(ctx, detail, maxWidth);
      height = 2*pad + logoH + rows.length*size*1.2 + sub.length*small*1.35;
      if (height <= zone.h) break;
      size *= 0.9;
    } while (size > 1);
    ctx.font = size+'px series-'+face;
    const width = caption && rows.length === 1 ? Math.min(zone.w, ctx.measureText(rows[0]).width+2*pad) : maxWidth+2*pad;
    const position = t.anchors[aspect] || t.position;
    const [x, preferredY] = anchor(caption && reserved ? zone : frame, position, width, height);
    const y = caption && reserved ? anchor(zone,position,width,height)[1]
      : Math.max(zone.y, Math.min(preferredY+(zone.shift ?? 0), zone.y+zone.h-height));
    // Keep the animated entrance and exit inside the same free space as the card.
    if (reserved) {
      ctx.beginPath(); ctx.rect(0,zone.y,w,zone.h); ctx.clip();
    }
    const rise = effect === 'rise' ? (1-v)*unit*0.14 : 0;
    ctx.translate(x+(effect === 'slide' ? -(1-v)*unit*0.2 : 0), y+(reserved ? Math.min(rise,zone.y+zone.h-height-y) : rise));
    if (effect === 'zoom') {
      ctx.translate(width/2, height/2);
      ctx.scale(0.7+0.3*v, 0.7+0.3*v);
      ctx.translate(-width/2, -height/2);
    }
    ctx.fillStyle = t.background || b.black;
    if (kind === 'outro' || caption) {
      ctx.beginPath();
      ctx.roundRect(0, 0, width, height, kind === 'outro' ? height/2 : pad/2);
      ctx.fill();
    } else ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = b[accent];
    if (kind === 'stat' || kind === 'outro') {
      ctx.strokeStyle = b[accent];
      ctx.lineWidth = unit*0.006;
      if (kind === 'stat') ctx.strokeRect(3,3,width-6,height-6);
      else ctx.stroke();
    } else if (kind === 'intro') {
      ctx.fillRect(width*0.32, 0, width*0.36, unit*0.01);
      ctx.fillRect(width*0.32, height-unit*0.01, width*0.36, unit*0.01);
    } else if (kind === 'quote' || lower) ctx.fillRect(0, 0, unit*0.012, height);
    else if (!caption) ctx.fillRect(0, 0, width, unit*0.012);
    logos.forEach((id, i) => logo(ctx, images.get(id), pad+i*maxWidth/logos.length, pad, maxWidth/logos.length, logoH*0.92));
    ctx.textBaseline = 'middle';
    const highlighted = new Set(e.keywords.toLowerCase().split(/[,\s]+/).filter(Boolean));
    let cy = pad + logoH;
    for (const line of rows) {
      const measure = ctx.measureText(line).width;
      const fg = t.color || (kind === 'stat' ? b[accent] : b.white);
      let cx = lower ? pad : (width-Math.min(maxWidth, measure))/2;
      ctx.fillStyle = fg;
      if (caption && highlighted.size && measure <= maxWidth) {
        for (const part of line.split(/(\s+)/)) {
          ctx.fillStyle = highlighted.has(part.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) ? b.gold : fg;
          ctx.fillText(part, cx, cy+size*0.6);
          cx += ctx.measureText(part).width;
        }
      } else ctx.fillText(line, cx, cy+size*0.6, maxWidth);
      cy += size*1.2;
    }
    ctx.fillStyle = b.gold;
    ctx.font = small+'px series-'+b.secondary;
    ctx.textAlign = lower ? 'left' : 'center';
    for (const line of sub) {
      ctx.fillText(line, lower ? pad : width/2, cy+small*0.68, maxWidth);
      cy += small*1.35;
    }
    ctx.restore();
  }
  if (b.watermark !== 'off' && b.logos.length) {
    const size = unit*b.markSize;
    const [x,y] = anchor(frame, b.watermark, size, size);
    ctx.save(); ctx.globalAlpha = b.markOpacity;
    logo(ctx, images.get(b.logos[0]), x, y, size, size);
    ctx.restore();
  }
  if (guides && aspect === 'vertical' && b.templates.intro?.seriesIntro) {
    introGuide(ctx,introFrame(w,h,aspect,frame));
  } else if (guides) {
    ctx.save(); ctx.strokeStyle = '#cbf582'; ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]); ctx.strokeRect(frame.x, frame.y, frame.w, frame.h); ctx.restore();
  }
}
