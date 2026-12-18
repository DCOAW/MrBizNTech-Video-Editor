import {captionBox} from './caption-studio.mjs';
import {rect} from './canvas-layout.mjs';
import { introFrame } from './series-intro.mjs';

export function safeZone(w, h, aspect) {
  const [x, top, bottom] = { vertical: [0.1, 0.12, 0.21], portrait: [0.08, 0.09, 0.15],
    landscape: [0.06, 0.08, 0.1], square: [0.08, 0.08, 0.12] }[aspect];
  return { x: w*x, y: h*top, w: w*(1-2*x), h: h*(1-top-bottom) };
}

// Reserve one band for the entire lifetime of each overlapping title. Using
// the configured line limit prevents jumps between short and long phrases.
export function textZones(width, height, aspect, track, studio, overlays = [], layout = null) {
  const zones = new Map();
  const scenes = studio?.scenes ?? [];
  const styled = track?.enabled && track.cues.length;
  const cues = styled ? track.cues.filter(c=>!c.hidden) : scenes.filter(s => s.kind === 'captions');
  if (!cues.length) return zones;
  const zone = safeZone(width, height, aspect);
  const unit = Math.min(width,height)/1080;
  const style = styled ? track.style : studio.brand.templates.captions;
  const position = styled ? style.position : style.anchors[aspect] || style.position;
  const top = position.startsWith('top');
  const bottom = position.startsWith('bottom');
  const region=styled && captionBox(track,layout);
  if(region && region.visible===false)return zones;
  const bounds=region?rect(region,width,height):zone;
  const band = region ? bounds.h : styled ? (style.size*1.22*style.lines + 2*style.padding)*unit : zone.h*0.35;
  const gap = (18 + (styled ? style.outline + 3*style.shadow : 0))*unit;
  const start = bounds.y + (bounds.h-band)*(top ? 0 : bottom ? 1 : position === 'lower-left' ? .68 : .5);
  const end = start+band;
  const extra = top && styled ? height*(track.overlayOffset ?? 0)/100 : 0;
  const finish = zone.y+zone.h;
  for (const item of [...overlays,...scenes]) {
    if (item.kind === 'captions') continue;
    const conflicts = cues.filter(c => c.start < item.end && c.end > item.start);
    if (!conflicts.length) continue;
    const template = studio?.brand.templates[item.kind];
    const anchor = template?.anchors[aspect] || template?.position || 'top';
    const below = region ? finish-end > start-zone.y : top || (!bottom && position !== 'lower-left' && (anchor.startsWith('bottom') || anchor === 'lower-left'));
    // Cap the extra shift before sacrificing the space needed for a readable title.
    const shift = Math.min(extra, Math.max(0,finish-end-gap-180*unit));
    const y = below ? Math.max(zone.y,end+gap+shift) : zone.y;
    const h = (below ? finish : Math.min(finish,start-gap))-y;
    zones.set(item, { ...zone, y, h, shift });
    if (!styled) for (const cue of conflicts) zones.set(cue,{ ...zone, y:start, h:band });
  }
  // In the stacked intro, divide the bottom Studio caption band between speech
  // and the website. Styled editor captions keep their explicitly chosen position.
  const intro = studio?.brand.templates.intro?.seriesIntro;
  if (!styled && intro) {
    const frame = introFrame(width,height,aspect,zone);
    const withFooter = bottom && intro.footer && (intro.website.trim() || studio.episode.cta.trim());
    for (const scene of scenes.filter(s => s.kind === 'intro' && zones.has(s))) {
      const capTop = Math.max(start,frame.y), capEnd = Math.min(end,frame.y+frame.h);
      const footerH = withFooter ? Math.min((capEnd-capTop)*.32,Math.min(width,height)*.08) : 0;
      const split = capEnd-footerH;
      if (footerH) zones.get(scene).footer = { y:split, h:footerH };
      for (const cue of cues.filter(c => c.start < scene.end && c.end > scene.start)) {
        zones.set(cue,{ ...frame, y:capTop, h:split-capTop-(footerH ? gap : 0) });
      }
    }
  }
  return zones;
}

// Shared by the FFmpeg filters and the combined preview. Unreserved overlays
// keep their original metrics. Fit the whole block before limiting motion.
export function overlayBox(item, width, height, longest, zone) {
  const {appearance:a, lines} = item;
  const preferred = a.size === null
    ? Math.round(Math.min(width*(item.style === 'Headline' ? .035 : .029), height*.068))
    : Math.round(a.size*Math.min(width,height)/1080);
  let fontSize = Math.max(1, Math.min(preferred, Math.floor(width*.85/longest)));
  const margin = Math.ceil(width*.05);
  while (true) {
    const pad = a.padding === 'none' ? 0 : Math.ceil(fontSize*(a.legacy ? .5 : a.padding ? .10 : .45));
    const leading = Math.ceil(fontSize*1.28);
    const inset = zone ? pad + Math.ceil(fontSize*.18) : 0;
    const min = zone ? Math.ceil(zone.y)+inset : 0;
    const max = zone ? Math.floor(zone.y+zone.h)-inset-leading*lines.length : height;
    if (max>=min || fontSize===1) {
      const top = Math.max(min, Math.min(max,Math.round(height*.13)));
      return { fontSize, pad, margin, leading, top, min, max };
    }
    fontSize--;
  }
}
