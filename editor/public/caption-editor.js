import {captionTools} from './caption-tools.js';
import {dnyStyle,extraStyle,studioPresets,animations,withIds,editedText,dropTiming,reliable} from './caption-studio.mjs';
import {drawContent,precisionProject,ownsCaptions,brandAssets} from './brand-draw.mjs';
import { dimensions,paintLayout } from './canvas-layout.mjs';
import { sectionEditor } from './section-editor.js';
import { zoomEditor } from './zoom-editor.js';
import { newCaptions, presets, regroup, anchors, validateCaptions } from './captions.mjs';
import { parseCaptions } from './series.mjs';
import { fonts } from './overlay-design.mjs';
import { drawStudio } from './series-draw.mjs';
import { safeZone, textZones, overlayBox } from './text-layout.mjs';
import { logoBytes, backgroundBytes } from './logo.js';

const options=(list,value,esc)=>Object.entries(list).map(([key,name])=>
  `<option value="${esc(key)}" ${key===value?'selected':''}>${esc(name)}</option>`).join('');
const labels=Object.fromEntries(anchors.map(key=>[key,key.replace('-',' ')]));
const faces={arial:'Arial Bold / Arimo Bold',...Object.fromEntries(Object.entries(fonts).map(([id,f])=>[id,f.label]))};
let fontLoad;
export function loadFonts() {
  return fontLoad ??= Promise.all(Object.entries({...fonts,arial:{file:'caption-face.ttf'},arialRegular:{file:'caption-regular.ttf'}}).map(async ([id,f])=>{
    const face=new FontFace('series-'+id,'url(/fonts/'+f.file+')');
    try{document.fonts.add(await face.load());}catch{throw Error('Could not load caption font '+id+'. Restore the editor font files and restart the editor.');}
  }));
}

// Match the export block and motion clock. Browser glyph metrics can differ
// slightly from drawtext, especially for legacy system fonts.
export function drawOverlay(ctx,item,zone,time) {
  const {width,height}=ctx.canvas, {appearance:a,lines}=item;
  const {fontSize,pad,margin,leading,top,min,max}=overlayBox(item,width,height,item.longest,zone);
  const m=a.motion, ramp=m && Math.min(m.seconds,(item.end-item.start)/3);
  const into=m?.enter ? Math.max(0,1-(time-item.start)/ramp) : 0;
  const out=m?.exit ? Math.max(0,1-(item.end-time)/ramp) : 0;
  const shift=i=>(m?.enter?.[i]??0)*into**2+(m?.exit?.[i]??0)*out**2;
  const y=zone ? Math.max(min,Math.min(max,top+height*shift(1))) : top+height*shift(1);
  const [fill,opacity]=a.fill?.split('@') ?? [];
  const alpha=(1-into)*(1-out);
  ctx.save();
  ctx.translate(width*shift(0),y);
  ctx.font=fontSize+'px series-'+a.font;
  function background(x,top,w,h) {
    ctx.globalAlpha=alpha*Number(opacity??1);
    ctx.fillStyle=fill.replace('0x','#');
    ctx.fillRect(x,top,w,h);
  }
  if (fill && !a.padding && !a.legacy) background(margin,-pad,width-2*margin,leading*lines.length+2*pad);
  lines.forEach((line,i)=>{
    const w=ctx.measureText(line).width;
    const x=a.align==='left'?margin+pad:a.align==='right'?width-margin-pad-w:(width-w)/2;
    if (fill && (a.padding || a.legacy)) background(x-pad,i*leading-pad,w+2*pad,leading+2*pad);
    ctx.globalAlpha=alpha;
    ctx.fillStyle=a.color.replace('0x','#');
    if (!fill) {ctx.lineWidth=Math.max(1,fontSize/12);ctx.strokeText(line,x,i*leading+fontSize);}
    ctx.fillText(line,x,i*leading+fontSize);
  });
  ctx.restore();
}

export function captionEditor({project:p,screen,api,saveNow,changed,setBusy,notify,esc,generate}) {
  const artwork=new Map();let soundCues;
  const track=p.captionTrack ??= {...newCaptions(),style:{...dnyStyle},placement:'bottom'};
  track.cues=withIds(track.cues);
  const card=p.settings.endCard ?? {enabled:false,seconds:4,logoId:'',website:'',cta:''};
  const root='/api/projects/'+p.id;
  let previewTouched=false;
  let timeline, logos=[], backgrounds=[], image, logoRequest=0, selected=0;
  const $=selector=>screen.querySelector(selector);
  const button=(key,label)=>`<button class="secondary" data-cap="${key}">${label}</button>`;
  const select=(key,label,items,value)=>`<label class="field">${label}<select data-control="${key}">${options(items,value,esc)}</select></label>`;
  const color=(key,label)=>`<label class="field">${label}<input type="color" value="${tools.activeStyle()[key]??extraStyle[key]}" data-control="${key}"></label>`;
  const range=(key,label,min,max,n)=>`<label class="field">${label}<output>${n}</output><input type="range" min="${min}" max="${max}" value="${n}" data-control="${key}"></label>`;
  const check=(key,label,value)=>`<label class="check-label"><input type="checkbox" data-control="${key}" ${value?'checked':''}> ${label}</label>`;
  screen.innerHTML=`<div class="section-heading"><div><h2>Captions, zooms & brand logo</h2>
    <p class="description">Set timing after trimming your footage. Check the words against the finished edit.</p></div>
    <span class="tag">STEP 05 / CAPTIONS</span></div>
    <div class="cap-layout"><div class="cap-tools">
      <section class="panel"><div class="eyebrow">01 / SPEECH</div>
        <div class="cap-actions"><label class="field">Audio source<select id="speech-source"><option value="camera">Camera clips</option><option value="voice">Voiceover sequence</option></select></label>
        <button class="primary" data-cap="auto">Generate captions</button></div>
        <p class="field-hint">Uses local English Whisper. First use downloads the model. Music and B-roll audio are excluded.</p>
        <div class="cap-actions">${button('file','Import SRT / VTT')}${button('add','＋ Add caption')}
        ${p.settings.captionsAssetId?button('srt','Use Sound subtitles'):''}
        ${p.episode || p.interview?.enabled ? button('existing','Use episode or interview text'):''}</div>
        <input type="file" class="file-input" id="sub-file" accept=".srt,.vtt">
        <p role="status" id="cap-status"></p>
        <div id="caption-commands"></div><div id="cap-list"><div class="cap-actions" data-cap-count></div>
          <p class="field-hint">Jump to a group by number. Times are in seconds. Move the preview slider to a gap before adding text.</p>
          <div class="cap-rows"></div></div>
      </section>
      <section class="panel" id="section-remover"></section>
      <section class="panel" id="zoom-panel"></section>
      <section class="panel"><div class="eyebrow">03 / CAPTION STYLE</div><div id="cap-style"></div></section>
      <section class="panel"><div class="eyebrow">04 / PERSISTENT BRAND LOGO</div>
        <div id="cap-logo"></div>
        <input type="file" class="file-input" id="logo-file" accept=".png,.webp,.svg">
        <div class="cap-actions">${button('upload','Upload PNG, WebP or SVG')}</div>
        <p class="field-hint">Saved in the shared brand library. A selected logo replaces the episode watermark for this project and stays visible throughout the video.</p>
      </section>
      <section class="panel"><h3>Social end card</h3>
        ${check('card.enabled','Append an end card',card.enabled)}
        <div id="card-fields" ${card.enabled?'':'hidden'}>
          ${select('card.seconds','End card duration',{'3':'3 seconds','4':'4 seconds','5':'5 seconds'},String(card.seconds))}
          ${select('card.transition','Transition to end card',{cut:'Cut',slideleft:'Slide left',wipeup:'Wipe up',circleopen:'Circle reveal'},card.transition??'cut')}
          <label class="field">Background color<input type="color" data-control="card.backgroundColor" value="${esc(card.backgroundColor??'#101713')}"></label>
          <div id="card-background"></div>
          <input type="file" class="file-input" id="background-file" accept=".png,.jpg,.jpeg,.webp">
          ${button('background-upload','Upload background image')}
          <div id="card-logo"></div>
          <input type="file" class="file-input" id="card-file" accept=".png,.webp,.svg">
          ${button('card-upload','Upload end card logo')}
          <label class="field">Website text<input data-control="card.website" maxlength="120" placeholder="onanother.world" value="${esc(card.website)}"></label>
          <label class="field">Call to action<input data-control="card.cta" maxlength="140" placeholder="Follow for the next episode" value="${esc(card.cta)}"></label>
          <p class="field-hint">The card plays after your footage with a silent audio track. Website text is visible in the video.</p>
        </div>
      </section>
    </div>
    <aside class="panel cap-preview"><div class="eyebrow">CAPTION PREVIEW</div><div id="caption-placement"></div>
      <div id="cap-frame"><div class="camera-layer"><video muted playsinline preload="auto"></video></div><canvas></canvas></div>
      <label class="field">Timeline <output id="cap-clock"></output><input id="cap-seek" type="range" min="0" max="10" value="0" step="0.033333333"></label>
      <label class="check-label"><input id="cap-guides" type="checkbox"> Safe zone</label>
      <p class="field-hint" id="cap-hint">Scrub to check captions and titles together. Generate a draft to confirm exact text edges and transitions.</p>
      <button class="primary" data-cap="render">Generate draft ↗</button>
    </aside></div>`;
  const frame=$('#cap-frame'), canvas=$('canvas'), ctx=canvas.getContext('2d'), video=$('video'), seek=$('#cap-seek');
  const layout=p.settings.layout;
  const [w,h]=layout?dimensions(layout,p.settings.aspect,'draft'):{vertical:[540,960],landscape:[960,540],portrait:[544,680],square:[540,540]}[p.settings.aspect];
  canvas.width=w; canvas.height=h;
  frame.classList.add(p.settings.aspect);
  const studioPlate=document.createElement('canvas');studioPlate.width=w;studioPlate.height=h;
  let baseCanvas,decoded=false,frameRequest;
  function sourceFrame(){
    return video.readyState>=2&&video.videoWidth&&(decoded||!video.requestVideoFrameCallback)?video:null;
  }
  if(layout){
    frame.style.aspectRatio=w+' / '+h;
    baseCanvas=document.createElement('canvas');baseCanvas.width=w;baseCanvas.height=h;
    frame.insertBefore(baseCanvas,canvas);video.style.visibility='hidden';
    video.addEventListener('seeked',paint);video.addEventListener('loadeddata',paint);
    for(const id of [layout.bg.assetId,...layout.layers.map(p=>p.assetId)].filter(Boolean)){
      const img=new Image();img.onload=()=>{artwork.set(id,img);paint();};img.src='/api/series/assets/'+id;
    }
  }
  video.classList.toggle('cover',p.settings.framing==='cover');
  const zoom=zoomEditor({panel:$('#zoom-panel'),p,track,timeline:()=>timeline,preview,changed,esc,seek,cameraLayer:$('.camera-layer'),sourceFrame});
  function report(message,error=false) {
    if (!screen.isConnected) return;
    $('#cap-status').textContent=message; $('#cap-status').classList.toggle('error-text',error);
  }
  const tools=captionTools({screen,track,p,esc,changed,report,list,styleFields,paint,preview,time:()=>Number(seek.value),duration:()=>timeline?.duration??7200,validate:()=>validateCaptions(track,logos),canvas,artwork});
  function savedLooks(){try{return JSON.parse(localStorage.getItem('herk-caption-presets')||'{}');}catch{return {};}}
  function styleFields() {
    const s={...extraStyle,...tools.activeStyle()};
    const looks={...presets,...studioPresets,...savedLooks()};
    const match=Object.keys(looks).find(name=>Object.keys(s).every(k=>(looks[name][k]??extraStyle[k])===s[k]));
    $('#cap-style').innerHTML=`
      <div class="cap-actions">${check('enabled','Use styled captions',track.enabled)}
      ${check('uppercase','Uppercase',s.uppercase)}${check('highlight','Highlight spoken word',s.highlight)}</div>
      <p class="field-hint">Synchronized highlights use verified word intervals. Imported segment-only subtitles support keyword styling and entrance animations.</p>
      <div class="cap-grid">
        ${tools.scopeHtml()}<label class="field">Template<select id="cap-preset"><option value="">Choose a look</option>${options(Object.fromEntries(Object.keys(looks).map(k=>[k,k])),match,esc)}</select></label>
        ${select('font','Caption font',faces,s.font)}
        ${select('position','Anchor for inherited placement',labels,s.position)}
        ${select('align','Alignment',{left:'Left',center:'Center',right:'Right'},s.align)}
        <div id="cap-spacing" ${s.position.startsWith('top')?'':'hidden'}>
          ${range('overlayOffset','Intro & overlay offset (%)',0,25,track.overlayOffset??0)}
          <p class="field-hint">At 0, titles automatically clear the top captions. Add space as a percentage of frame height. The safe zone limits the shift.</p>
        </div>
        ${range('weight','Font weight',100,900,s.weight)}${color('keyword','Keyword color')}${range('spacing','Letter spacing',-2,18,s.spacing)}
        ${select('leading','Line spacing',Object.fromEntries([.9,1,1.12,1.22,1.35,1.5,1.75,2,s.leading].map(n=>[n,n+'×'])),String(s.leading))}
        ${range('maxWidth','Maximum width (px at 1080)',50,1920,s.maxWidth)}${range('radius','Background corner radius',0,90,s.radius)}
        ${select('animation','Caption animation',animations,s.animation)}
        <label>Animation duration (s)<input type="number" data-control="motionDuration" min=".03" max="2" step=".01" value="${s.motionDuration}"></label>
        <label>Intensity (0–1)<input type="number" data-control="intensity" min="0" max="1" step=".05" value="${s.intensity}"></label>
        ${range('size','Font size',24,130,s.size)}${range('lines','Maximum lines',1,3,s.lines)}
        ${color('color','Text color')}${color('accent','Active word color')}
        ${color('background','Background color')}${range('opacity','Background opacity %',0,100,s.opacity)}
        ${range('padding','Background padding',0,40,s.padding)}${range('outline','Outline',0,10,s.outline)}
        ${range('shadow','Shadow',0,12,s.shadow)}${range('words','Words per group',1,12,s.words)}
      </div>
      <div class="cap-actions">${button('group','Regroup words')}${button('save','Save style')}${button('load','Use saved style')}</div>
      <p class="field-hint">Set opacity to zero for clear text backgrounds. Group size applies on generation or regrouping. Name a preset to reuse it in this browser. Word grouping needs measured word intervals or a manual split.</p>`;
  }
  function logoFields() {
    $('#card-background').innerHTML=select('card.backgroundId','Background image',{'':'Use solid color',...Object.fromEntries(backgrounds.map(a=>[a.id,a.name]))},card.backgroundId??'');
    $('#card-logo').innerHTML=select('card.logoId','End card logo',{'':'Choose a logo',...Object.fromEntries(logos.map(a=>[a.id,a.name]))},card.logoId);
    const l=track.logo;
    $('#cap-logo').innerHTML=`<div class="cap-grid">
      ${select('logo.id','Brand logo',{'':'Use project default',...Object.fromEntries(logos.map(a=>[a.id,a.name]))},l.id)}
      ${select('logo.position','Logo position',labels,l.position)}
      ${range('logo.size','Logo width %',4,40,l.size)}${range('logo.opacity','Logo opacity %',1,100,l.opacity)}</div>`;
  }
  function list() {
    zoom.invalidate();
    const rows=$('.cap-rows'),top=rows.scrollTop;
    const existing=new Map([...rows.children].map(row=>[row.dataset.id,row]));
    $('[data-cap-count]').innerHTML='<strong>'+track.cues.length+' caption groups</strong>'+(track.cues.length?button('clear','Clear captions'):'');
    const ids=new Set(track.cues.map(c=>c.id));for(const [id,row] of existing)if(!ids.has(id))row.remove();
    track.cues.forEach((c,i)=>{
      let row=existing.get(c.id);
      if(!row){
        row=document.createElement('article');row.dataset.id=c.id;
        row.innerHTML='<div class="cap-actions">'+button('jump','Jump')+['start','end'].map(k=>'<label>'+k+' (s)<input type="number" min="0" step=".001" data-cue="'+k+'"></label>').join('')+'<button class="icon-button" data-cap="remove" aria-label="Remove caption">×</button></div><textarea rows="2" data-cue="text" maxlength="250"></textarea><div class="cap-actions"><label><input type="checkbox" data-cselect> Select</label><small data-cmeta></small>'+button('zoom','＋ Zoom this line')+'</div>';
      }
      if(rows.children[i]!==row)rows.insertBefore(row,rows.children[i]??null);
      row.dataset.row=i;row.querySelector('[data-cap=jump]').textContent='▷ '+(i+1);
      row.querySelector('textarea').setAttribute('aria-label','Caption '+(i+1));
      for(const k of ['text','start','end']){const el=row.querySelector('[data-cue='+k+']'),v=String(c[k]);if(el.value!==v)el.value=v;}
      row.querySelector('[data-cmeta]').textContent=[c.hidden?'Hidden':'',c.style?'Override':'',reliable(c)?'Word timed':'Segment timed'].filter(Boolean).join(' · ');
    });
    rows.scrollTop=top;tools.sync();
  }
  function paint() {
    if (!screen.isConnected) return;
    ctx.clearRect(0,0,w,h);
    const time=Number(seek.value), aspect=p.settings.aspect;
    if(layout){
      const seg=timeline?.segments.findLast(s=>s.timelineStart<=time),cut=timeline?.broll.find(c=>time>=c.start&&time<c.end);
      const camera=zoom.camera(time,cut);
      const asset=(cut??seg)?.assetId,poster='source-'+asset;
      if(asset&&!artwork.has(poster)){artwork.set(poster,null);const img=new Image();img.onload=()=>{artwork.set(poster,img);paint();};img.src=root+'/assets/'+asset+'/thumbnail';}
      paintLayout(baseCanvas.getContext('2d'),layout,artwork,sourceFrame()??artwork.get(poster),(cut??seg)?.flipHorizontal,camera);
    }
    const studio=timeline?.graphics, overlays=timeline?.overlays ?? [];
    const zones=textZones(w,h,aspect,track,studio,overlays,layout);
    const ownership=ownsCaptions(p.settings.branded,p.episode?.number??studio?.episode.number);
    if(precisionProject(p.settings))for(const item of overlays)if(time>=item.start&&time<item.end)drawOverlay(ctx,item,zones.get(item),time);
    if (studio) {
      const scenes=ownership||track.enabled && track.cues.length ? studio.scenes.filter(s=>s.kind!=='captions') : studio.scenes;
      const brand=track.logo.id ? {...studio.brand,watermark:'off'} : studio.brand;
      drawStudio(studioPlate.getContext('2d'),{...studio,scenes,brand},aspect,time,artwork,false,zones);ctx.drawImage(studioPlate,0,0);
    }
    drawContent(ctx,p.settings,{layout,time,duration:timeline?.duration??10,episode:p.episode?.number??studio?.episode.number,images:artwork,track,cues:soundCues??studio?.scenes.filter(s=>s.kind==='captions'),aspect},image);
    if(!precisionProject(p.settings))for (const item of overlays) {
      if (time>=item.start && time<item.end) drawOverlay(ctx,item,zones.get(item),time);
    }
    tools.guides(ctx,time,w,h,overlays,zones);
    if ($('#cap-guides').checked) {
      const zone=safeZone(w,h,p.settings.aspect);
      ctx.save(); ctx.strokeStyle='#cbf582';ctx.setLineDash([6,5]);ctx.strokeRect(zone.x,zone.y,zone.w,zone.h);ctx.restore();
    }
  }
  async function loadLogo() {
    const request=++logoRequest;
    image=null;paint();
    if (!track.logo.id) return;
    const next=new Image(); next.src='/api/series/assets/'+track.logo.id;
    await next.decode();
    if (request===logoRequest) {image=next;artwork.set(track.logo.id,next);paint();}
  }
  function preview(time) {
    if (!screen.isConnected) return;
    if (time!=null) {seek.value=time;previewTouched=true;}
    const t=Number(seek.value);
    const cut=timeline?.broll.find(b=>t>=b.start && t<b.end);
    const scale=zoom.paint(t,cut);
    $('#cap-clock').textContent=t.toFixed(2)+'s · '+Math.round(scale*100)+'%';
    const segment=timeline?.segments.findLast(s=>t>=s.timelineStart);
    video.classList.toggle('mirrored',Boolean((cut ?? segment)?.flipHorizontal));
    video.classList.toggle('cover',Boolean(cut) || p.settings.framing==='cover');
    if (segment) {
      let offset=t-segment.timelineStart;
      for (const {a,b} of timeline.interview?.cuts??[]) if (offset>=a/30) offset+=(b-a)/30;
      const src=root+'/assets/'+(cut??segment).assetId+'?preview';
      if(video.getAttribute('src')!==src){
        if(frameRequest!=null)video.cancelVideoFrameCallback(frameRequest);
        decoded=false;video.src=src;
        if(video.requestVideoFrameCallback)frameRequest=video.requestVideoFrameCallback(()=>{decoded=true;paint();zoom.paintFocus();});
      }
      video.currentTime=Math.max(0,cut ? cut.sourceStart+t-cut.start : segment.sourceStart+offset);
    }
    paint();
  }
  video.onerror=()=>{ if(screen.isConnected) $('#cap-hint').textContent='Camera preview unavailable for this codec. Check the generated draft.'; };
  function replace(cues,source=true) {
    if (!screen.isConnected) return;
    if (!cues?.length) throw new Error('No caption text found.');
    validateCaptions({...track,cues},logos);
    tools.checkpoint();track.cues=withIds(cues);if(source)track.transcript=cues.map(c=>c.text).join('\n');track.enabled=true; selected=0;
    list();styleFields();preview(cues[0].start+.02);changed();
    report('Review the words and times before rendering.');
  }
  function confirmReplace() { return !track.cues.length || confirm('Replace the current caption groups?'); }
  async function busy(work) {
    setBusy(true);
    try { await work(); } finally { setBusy(false); }
  }
  function fail(e) {report(e.message,true);notify(e.message,true);}
  async function action(key,index) {
    const cues=track.cues;
    switch(key) {
      case 'zoom': {
        const c=cues[index];
        zoom.line((c.start+c.end)/2);
        report('Zoom added. Adjust timing and framing in Camera motion.');
        return;
      }
      case 'render': return generate();
      case 'background-upload': return $('#background-file').click();
      case 'card-upload': return $('#card-file').click();
      case 'upload': return $('#logo-file').click();
      case 'file': return $('#sub-file').click();
      case 'jump': selected=index;tools.setCurrent(cues[index].id);preview(cues[index].start+.02);return;
      case 'auto':
        if (!confirmReplace()) return;
        return busy(async()=>{
          await saveNow();
          report('Transcribing locally… This may take several minutes.');
          const data=await api(root+'/auto-captions',{method:'POST',body:JSON.stringify({source:$('#speech-source').value,words:track.style.words})});
          replace(data.cues);
        });
      case 'existing':
        if (confirmReplace()) return busy(async()=>{
          await saveNow();
          replace((await api(root+'/caption-timeline',{method:'POST'})).cues);
        });
        return;
      case 'srt':
        if (confirmReplace()) {
          const response=await fetch(root+'/assets/'+p.settings.captionsAssetId);
          if (!response.ok) throw new Error('Could not read the selected SRT.');
          replace(parseCaptions(await response.text()));
        }
        return;
      case 'save':
        {const name=prompt('Caption preset name','My DNY captions')?.trim();if(!name)return;
        const style=tools.activeStyle();localStorage.setItem('herk-caption-presets',JSON.stringify({...savedLooks(),['Saved · '+name]:style}));
        localStorage.setItem('herk-caption-style',JSON.stringify(style));styleFields();notify('Caption preset saved.');return;}
      case 'load': {
        const style=JSON.parse(localStorage.getItem('herk-caption-style'));
        if (!style) throw new Error('Save a style first.');
        validateCaptions({...newCaptions(),style},[]);
        tools.checkpoint();tools.applyStyle(style);styleFields();paint();changed();return;
      }
      case 'group':
        if (confirmReplace()) {
          const batches=[];for(const c of cues){const limit=c.style?.words??track.style.words;if(batches.at(-1)?.limit!==limit)batches.push({limit,rows:[]});batches.at(-1).rows.push(c);}
          replace(batches.flatMap(b=>regroup(b.rows,b.limit)),false);
        };
        return;
      case 'add': {
        const t=Number(seek.value), hit=cues.find(c=>t>=c.start && t<c.end);
        const start=hit?.end??t;
        const end=Math.min(start+2,cues.find(c=>c.start>=start)?.start??Infinity,timeline?.duration??7200);
        if (end-start<.033) throw new Error('Move the timeline to a gap of at least one frame.');
        tools.checkpoint();const cue={id:crypto.randomUUID(),start,end,text:'New caption'};tools.setCurrent(cue.id);
        cues.push(cue);cues.sort((a,b)=>a.start-b.start);
        selected=cues.indexOf(cue);track.enabled=true;list();styleFields();preview(start+.01);
        const input=$('[data-row="'+selected+'"] textarea'), rows=$('.cap-rows');
        const row=input.closest('article'), offset=row.getBoundingClientRect().top-rows.getBoundingClientRect().top;
        if (offset<0 || offset+row.offsetHeight>rows.clientHeight) rows.scrollTop+=offset;
        input.focus({preventScroll:true});input.select();
        changed();return;
      }
      case 'clear': if(!confirm('Clear all styled captions from this project?'))return; tools.checkpoint();cues.length=0;break;
      case 'remove': tools.checkpoint();cues.splice(index,1);break;
    }
    list();styleFields();paint();changed();
  }
  screen.addEventListener('click',event=>{
    const b=event.target.closest('[data-cap]');
    if (!b) return;
    event.stopPropagation();
    action(b.dataset.cap,Number(b.closest('[data-row]')?.dataset.row)).catch(fail);
  });
  screen.addEventListener('input',event=>{
    event.stopPropagation();
    const el=event.target, {control,cue}=el.dataset;
    if (el===seek || el.id==='cap-guides') {if (el===seek) previewTouched=true;preview();return;}
    if (cue) {
      zoom.invalidate();
      selected=Number(el.closest('[data-row]').dataset.row);
      const c=track.cues[selected];
      tools.setCurrent(c.id);tools.checkpoint(c.id+'-'+cue);
      if(cue==='text')editedText(c,el.value);else{c[cue]=Number(el.value);if(!reliable(c))dropTiming(c);}
      el.closest('article').querySelector('[data-cmeta]').textContent=reliable(c)?'Word timed':'Segment timed';
      if (Number(seek.value)<c.start || Number(seek.value)>=c.end) preview(c.start+.02);
    } else if (control) {
      if(!control.startsWith('card.')&&!control.startsWith('logo.'))tools.checkpoint('style-'+control);
      const value=el.type==='checkbox'?el.checked:el.type==='range'||el.type==='number'||control==='leading'?Number(el.value):el.value;
      if (el.type==='range') el.previousElementSibling.textContent=value;
      if (control.startsWith('card.')) {
        card[control.slice(5)]=control==='card.seconds'?Number(value):value;
        p.settings.endCard=card;
        $('#card-fields').hidden=!card.enabled;
      } else if (control.startsWith('logo.')) {
        track.logo[control.slice(5)]=value;
        if (control==='logo.id') loadLogo().catch(fail);
      } else if (control==='enabled') track.enabled=value;
      else if (control==='overlayOffset') track.overlayOffset=value;
      else {
        try{tools.applyStyle({[control]:value});}catch(err){report(err.message,true);return;}
        if (control==='position') {if(screen.querySelector('[data-scope]').value==='global')track.placement='inherit';tools.sync();$('#cap-spacing').hidden=!value.startsWith('top');}
        $('#cap-preset').value='';
      }
    } else if (el.id==='cap-preset' && el.value) {
      tools.checkpoint();tools.applyStyle({...extraStyle,...({...presets,...studioPresets,...savedLooks()})[el.value]});styleFields();
    } else return;
    changed();paint();
  });
  screen.addEventListener('change',event=>{
    event.stopPropagation();
    const el=event.target,file=el.files?.[0];
    if (!file) return;
    el.value='';
    busy(async()=>{
      if (el.id==='background-file') {
        const asset=await api('/api/series/assets?'+new URLSearchParams({type:'backgrounds',name:file.name}),
          {method:'POST',headers:{'Content-Type':'image/png'},body:await backgroundBytes(file)});
        backgrounds.push(asset);
        card.backgroundId=asset.id;
        p.settings.endCard=card;
        logoFields();changed();
      } else if (el.id==='logo-file' || el.id==='card-file') {
        const asset=await api('/api/series/assets?'+new URLSearchParams({type:'logos',name:file.name}),
          {method:'POST',headers:{'Content-Type':'image/png'},body:await logoBytes(file)});
        logos.push(asset);
        if (el.id==='card-file') {card.logoId=asset.id;p.settings.endCard=card;}
        else track.logo.id=asset.id;
        logoFields();changed();await loadLogo();
      } else if (confirmReplace()) {
        if (file.size>2000000) throw new Error('Use a subtitle file under 2 MB.');
        replace(parseCaptions(await file.text()));
      }
    }).catch(fail);
  });
  sectionEditor({panel:$('#section-remover'),p,api,saveNow,changed,setBusy,preview,playhead:()=>Number(seek.value),timeline:()=>timeline,
    cues:()=>track.cues.length?track.cues:(timeline?.cues??[]),source:()=>$('#speech-source').value,esc});
  list();styleFields();logoFields();preview();
  if(p.settings.captionsAssetId)fetch(root+'/assets/'+p.settings.captionsAssetId).then(r=>r.text()).then(parseCaptions).then(cues=>{soundCues=cues;paint();}).catch(()=>{});
  loadFonts().then(paint).catch(fail);
  loadLogo().catch(fail);
  api('/api/series').then(data=>{
    if(!screen.isConnected) return;
    backgrounds=[...new Map([...data.assets.filter(a=>a.type==='backgrounds'),...backgrounds].map(a=>[a.id,a])).values()];
    logos=[...new Map([...data.assets.filter(a=>a.type==='logos'),...logos].map(a=>[a.id,a])).values()];
    logoFields();
  }).catch(fail);
  if(p.clips.length) saveNow().then(()=>api(root+'/caption-timeline',{method:'POST'})).then(result=>{
    if(!screen.isConnected)return;
    timeline=result;zoom.draw();seek.max=Math.max(0,result.duration-.001);
    preview(previewTouched ? undefined : track.cues[0]?.start+.02 || 0);
    const studio=result.graphics;
    for (const id of new Set([...brandAssets(p.settings.branded),...(studio?.brand.logos.slice(0,4)??[]),...(studio?.episode.partnerLogos??[])])) {
      const asset=new Image(); asset.src='/api/series/assets/'+id;
      asset.decode().then(()=>{artwork.set(id,asset);paint();}).catch(fail);
    }
  }).catch(e=>report(e.message,true));
}
