// Coordinates are relative to the video, independently of preview resolution.
export function newSeriesIntro() {
  return { badge: true, prefix: 'DAY', total: 12, speaker: true, footer: true,
    website: '', align: 'left', width: 92, speakerY: 68 };
}

export function introFrame(w, h, aspect, safe) {
  if (aspect !== 'vertical') return safe;
  return { x: safe.x, y: Math.max(safe.y,h*.15), w: Math.min(safe.w,w*.74), h: h*.63 };
}

export function introGuide(ctx, frame) {
  const {width:w,height:h} = ctx.canvas;
  ctx.save();
  ctx.fillStyle = 'rgba(245,195,68,.10)';
  ctx.fillRect(frame.x,h*.33,frame.w,h*.12);
  ctx.fillStyle = 'rgba(255,133,0,.13)';
  ctx.fillRect(frame.x+frame.w,0,w-frame.x-frame.w,h);
  ctx.strokeStyle = '#8ce6d8';
  ctx.lineWidth = Math.max(1,w/320);
  ctx.setLineDash([w*.014,w*.013]);
  for (const y of [(h-w*1.25)/2,(h+w*1.25)/2]) {
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke();
  }
  ctx.strokeStyle = '#cbf582';
  ctx.strokeRect(frame.x,frame.y,frame.w,frame.h);
  ctx.restore();
}

export function drawSeriesIntro(ctx, studio, scene, template, frame, reserved, progress, motion, mark) {
  const {brand,episode} = studio, cfg = template.seriesIntro;
  const {width:w,height:h} = ctx.canvas, unit = Math.min(w,h);
  const top = Math.max(frame.y,reserved?.y ?? 0);
  const end = Math.min(frame.y+frame.h,reserved ? reserved.y+reserved.h : h);
  if (end <= top) return;
  const room = end-top;
  const footer = cfg.footer && (cfg.website.trim() || episode.cta.trim());
  const speaker = cfg.speaker && episode.speaker.trim();
  const bg = template.background || brand.black;
  const fg = template.color || brand.gold;
  const face = 'series-'+(template.font || brand.primary);
  const align = cfg.align;
  const cardWidth = frame.w*cfg.width/100;
  const left = frame.x+(frame.w-cardWidth)*({left:0,center:.5,right:1}[align]);
  // Each slot has its own clip so animation can never cross into another slot.
  function card(x,y,width,height,lines,fill,accent,center) {
    if (mark && y < mark[1]+mark[2] && y+height > mark[1] && x < mark[0]+mark[2] && x+width > mark[0]) {
      const after = mark[0]+mark[2]+unit*.012;
      const rightSpace = x+width-after, leftSpace = mark[0]-unit*.012-x;
      if (rightSpace > leftSpace) { x = after; width = rightSpace; }
      else width = leftSpace;
    }
    if (height < 1 || width < 1) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x,y,width,height); ctx.clip();
    const slide = motion === 'slide' ? (progress-1)*width*.16 : 0;
    const rise = motion === 'rise' ? (1-progress)*height*.55 : 0;
    ctx.translate(x+slide,y+rise);
    if (motion === 'zoom') {
      ctx.translate(width/2,height/2); ctx.scale(.8+progress*.2,.8+progress*.2); ctx.translate(-width/2,-height/2);
    }
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.roundRect(0,0,width,height,Math.min(height*.12,unit*.012)); ctx.fill();
    if (accent) { ctx.fillStyle = brand.orange; ctx.fillRect(0,0,unit*.011,height); }
    const pad = Math.min(width*.09,unit*.025);
    ctx.textAlign = center ? 'center' : 'left'; ctx.textBaseline = 'middle';
    const weight = lines.reduce((n,l)=>n+l.scale,0);
    let cursor = height*.1;
    for (const line of lines) {
      const lineH = height*.8*line.scale/weight;
      const size = Math.min(lineH*.93,unit*.061*line.scale*template.size);
      ctx.font = size+'px '+line.font;
      ctx.fillStyle = line.color;
      ctx.fillText(line.text,center?width/2:pad,cursor+lineH/2,width-2*pad);
      cursor += lineH;
    }
    ctx.restore();
  }
  const primary = (text,color=fg)=>({text,color,font:face,scale:1});
  const secondary = text=>({text,color:brand.white,font:'series-'+brand.secondary,scale:.70});
  const bannerH = Math.min(unit*.15,room*.20);
  const banner = [primary(scene.text)];
  if (scene.detail) banner.push(secondary(scene.detail));
  card(left,top,cardWidth,bannerH,banner,bg,false,true);
  const gap = Math.min(unit*.012,room*.02);
  if (cfg.badge) {
    const label = [cfg.prefix.trim(),String(episode.number).padStart(2,'0')+(cfg.total?'/'+cfg.total:'')].filter(Boolean).join(' ');
    const width = Math.min(cardWidth,Math.max(unit*.22,unit*.031*label.length));
    const x = left+(cardWidth-width)*({left:0,center:.5,right:1}[align]);
    card(x,top+bannerH+gap,width,Math.min(unit*.069,room*.10),[primary(label,brand.black)],brand.orange,false,true);
  }
  const footerZone = reserved?.footer;
  const footerH = Math.min(unit*.065,footerZone?.h ?? room*.11);
  const speakerEnd = footer && !footerZone ? end-footerH-gap : end;
  if (speaker) {
    const lines = [primary(episode.speaker,brand.white)];
    if (episode.role.trim()) lines.push({...secondary(episode.role),color:brand.gold});
    const height = Math.min(unit*.135,room*.17);
    const y = Math.max(top+room*.35,Math.min(speakerEnd-height,frame.y+frame.h*cfg.speakerY/100));
    card(left,y,cardWidth*.86,height,lines,bg,true,false);
  }
  if (footer) card(left,footerZone ? footerZone.y+(footerZone.h-footerH)/2 : end-footerH,
    cardWidth,footerH,[secondary(footer)],bg,false,true);
}
