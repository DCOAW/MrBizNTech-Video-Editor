import {editedSeconds,assemblySeconds} from './sections.mjs';
import {fitSource,paintSource} from './canvas-layout.mjs';
import {reliable} from './caption-studio.mjs';
import { anchors, profiles, initialZoom, validateZoom, suggestions, windowsFor,
  checkEvents, moveAt, cameraAt, precise, shiftMove, easings, limit } from './zoom.mjs';

export function zoomEditor({panel,p,track,timeline,preview,changed,esc,seek,cameraLayer,sourceFrame}) {
  let selected=0,snap='Captions',phrase=null,drag=null,playing=0;
  const screen=panel.parentElement.parentElement,video=cameraLayer.querySelector('video');
  let z=p.settings.zoom ?? initialZoom(), picks=[], sample;
  const options=(items,value)=>Object.keys(items).map(k=>
    `<option ${k===value?'selected':''}>${esc(k)}</option>`).join('');
  const focus=value=>`<label class="field">Focus<select data-zoom="focus">${options(anchors,value)}</select></label>`;
  const field=(key,label,value,min,max,step=1)=>`<label class="field">${label}<input type="number" data-zoom="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const button=(key,label)=>`<button class="secondary" data-motion="${key}">${label}</button>`;
  const peak=value=>field('peak','Peak (%)',value,101,130);
  const $=selector=>panel.querySelector(selector);
  const cues=()=>track.cues.length ? track.cues : timeline()?.cues ?? [];
  const peakOf=e=>e.peakTime??(e.start+e.end)/2;
  const round=t=>Math.round(t*30)/30;
  const cuts=()=>p.settings.sections??[];
  const clock=()=>Math.max(1/30,timeline()?.duration||Number(seek.max)||1);
  const posters=new Map();
  function graph(e){
    const pts=Array.from({length:61},(_,i)=>i+','+(27-(cameraAt(e,e.start+(e.end-e.start)*i/60).scale-1)*76).toFixed(2));
    return '<svg viewBox="0 0 60 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="'+pts.join(' ')+'"/></svg>';
  }
  const msg=text=>$('#zoom-status').textContent=text;
  function draw() {
    panel.innerHTML=`<div class="eyebrow">02 / CAMERA MOTION</div>
      <h3>Precision camera motion</h3>
      <p class="field-hint">Find hooks, numbers and key phrases in your speech. Review suggestions before applying them. You can turn styled captions off and keep the zooms.</p>
      <div class="cap-grid">
        <label class="field">Motion preset<select data-zoom="preset">${options(profiles,z.preset)}</select></label>
        ${focus(z.focus)}${peak(z.peak)}${field('spacing','Minimum spacing (s)',z.spacing,3,60)}
      </div>
      <label class="field zoom-keywords">Priority words or phrases<input data-zoom="keywords" maxlength="240" placeholder="ResetXR, opportunity, the future" value="${esc(z.keywords)}"></label>
      <p class="field-hint">Separate phrases with commas. Settings apply to new moves. Face presets are manual framing guides.</p>
      <div class="cap-actions"><button class="primary" data-motion="find">Find best moments</button>
        ${button('add','＋ Zoom at playhead')}${button('phrase','Zoom transcript selection')}</div>
      <div class="motion-toolbar">${button('play-all','Preview all motion')}${button('stop','Stop preview')}<label>Snap to<select data-snap>${options({'Off':0,'Captions':0,'Transcript selection':0},snap)}</select></label></div>
      <div class="motion-rail" aria-label="Camera timeline">${z.events.map((e,i)=>`<div tabindex="0" role="group" aria-label="Zoom ${i+1}" data-block="${i}" class="motion-block ${e.enabled===false?'muted':''}">${graph(e)}<i data-grip="start"></i><b data-grip="peak"></b><i data-grip="end"></i></div>`).join('')}</div>
      <p class="field-hint">Drag a block, its edges or its peak marker. Times use the assembled footage clock. Playback skips removed sections.</p>
      <div class="focus-monitor"><canvas data-focus-view width="360" height="202" aria-label="Pick a focus point on the source frame"></canvas><span data-focus-label></span></div>
      <p id="zoom-status" role="status" class="field-hint"></p>
      <div id="zoom-picks"></div>
      <div class="cap-actions"><strong>${z.events.length} / ${limit} applied zooms</strong>${z.events.length?button('clear','Clear zooms'):''}</div>
      <div class="zoom-list">${z.events.map((e,i)=>`<article data-move="${i}">
        <div class="cap-actions">${button('view','View peak · '+peakOf(e).toFixed(2)+'s')}${button('focus','Set focus on source')}${button('play','Preview sequence')}${button('duplicate','Duplicate')}${button('remove','Remove zoom')}</div>
        <div class="cap-grid">${field('start','Start (s)',e.start,0,7200,.01)}${field('end','End (s)',e.end,0,7200,.01)}${peak(e.peak)}${focus(e.focus)}${precisionFields(e)}</div><small>Output ${editedSeconds(e.start,cuts()).toFixed(2)}–${editedSeconds(e.end,cuts()).toFixed(2)} s</small>
      </article>`).join('')}</div>`;
    for(const el of panel.querySelectorAll('[data-block]')){
      const e=precise(z.events[el.dataset.block]);el.style.left=100*e.start/clock()+'%';el.style.width=100*(e.end-e.start)/clock()+'%';
      el.querySelector('b').style.left=100*(e.peakTime-e.start)/(e.end-e.start)+'%';
    }
    paintFocus();
    if (timeline()) try { checkEvents(z.events,timeline()); } catch (err) { msg(err.message); }
  }
  function precisionFields(raw){
    const e=precise(raw),select=(key,label)=>`<label>${label}<select data-zoom="${key}">${options(easings,e[key])}</select></label>`;
    const toggle=(key,label)=>`<label><input type="checkbox" data-zoom="${key}" ${e[key]?'checked':''}> ${label}</label>`;
    return field('peakTime','Peak time (s)',e.peakTime,e.start,e.end,.01)+field('hold','Peak hold (s)',e.hold,0,e.end-e.start,.01)
      +field('initial','Initial scale (%)',e.initial,100,130)+field('final','End scale (%)',e.final,100,130)
      +field('x','Focus X',e.x,0,1,.01)+field('y','Focus Y',e.y,0,1,.01)
      +select('easeIn','Zoom-in easing')+select('easeOut','Zoom-out easing')+toggle('pan','Pan to end point')
      +field('panX','End focus X',e.panX,0,1,.01)+field('panY','End focus Y',e.panY,0,1,.01)+toggle('enabled','Enabled');
  }
  function paintFocus(){
    const c=$('[data-focus-view]');if(!c)return;
    const ctx=c.getContext('2d'),e=z.events[Math.min(selected,z.events.length-1)],v=p.settings.layout?.video;
    const asset=timeline()?.segments.findLast(s=>s.timelineStart<=Number(seek.value))?.assetId??p.clips[0]?.assetId;
    if(asset&&!posters.has(asset)){const img=new Image();posters.set(asset,img);img.onload=paintFocus;img.src='/api/projects/'+p.id+'/assets/'+asset+'/thumbnail';}
    const src=sourceFrame()??posters.get(asset);
    const vw=src?.videoWidth||src?.naturalWidth,vh=src?.videoHeight||src?.naturalHeight;
    if(vw&&vh){
      const lay=p.settings.layout,box=lay?.layers.find(l=>l.id==='video'),out=cameraLayer.parentElement;
      const g=fitSource(vw,vh,{x:0,y:0,w:Math.max(2,out.clientWidth*(box?.w??1)),h:Math.max(2,out.clientHeight*(box?.h??1))},v?.fit??(p.settings.framing==='cover'?'cover':'contain'),v?.crop,v?.scale??1);
      c.height=Math.max(1,Math.min(720,Math.round(c.width*g.h/g.w)));
      paintSource(ctx,src,{...g,x:0,y:0,w:c.width,h:c.height},video.classList.contains('mirrored')!==Boolean(v?.flip));
    }else ctx.clearRect(0,0,c.width,c.height);
    if(e){const {x,y}=precise(e);ctx.strokeStyle='#bcf57c';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x*c.width,y*c.height,8,0,Math.PI*2);ctx.stroke();}
    $('[data-focus-label]').textContent=e?'Manual focus · sequence '+(Math.min(selected,z.events.length-1)+1):'Add a sequence to place its focus.';
  }
  video.addEventListener('seeked',paintFocus);video.addEventListener('loadeddata',paintFocus);
  function invalidate() {
    const reset=sample;
    picks=[]; sample=null;
    if (reset) preview();
    $('#zoom-picks').replaceChildren();
    msg('');
  }
  function save(next,move,refresh=true) {
    const validated=validateZoom(next);
    if (move) checkEvents([move],timeline());
    if(move)selected=validated.events.findIndex(e=>e.start===move.start&&e.end===move.end);
    selected=Math.max(0,Math.min(selected,validated.events.length-1));p.settings.zoom=z=validated;
    changed(); invalidate(); if (refresh) draw();
    preview(move ? peakOf(move) : undefined);
  }
  function line(time) {
    if (!timeline()) throw new Error('Load a camera clip first.');
    if (z.events.length>=limit) throw new Error('Remove an existing zoom before adding another.');
    const move=moveAt(time,z,windowsFor(timeline()));
    if (!move) throw new Error('Choose at least half a second of camera footage away from B-roll and transitions.');
    save({...z,events:[...z.events,move]},move);
    msg('Zoom added. Scrub the preview to check framing.');
  }
  function find() {
    invalidate(); preview();
    if (!timeline()) return msg('Load a camera clip first.');
    if (!cues().length) return msg('Generate, import or type captions in Speech first.');
    if (z.events.length>=limit) return msg('Remove an existing zoom before adding another.');
    picks=suggestions(cues(),z,timeline());
    if (!picks.length) return msg('No new matches. Try a priority phrase, shorter spacing or a manual zoom.');
    msg('Review the checked moments. Select Peak and scrub the timeline to preview. Only applied zooms appear in the draft.');
    $('#zoom-picks').innerHTML=`<div class="zoom-list">${picks.map(({move,text,reasons},i)=>`
      <article data-pick="${i}">
        <label class="check-label"><input type="checkbox" checked><span>${esc(text)}</span></label>
        <div class="cap-actions">${button('sample','Peak · '+((move.start+move.end)/2).toFixed(2)+'s')}<span>${reasons.join(' · ')}</span></div>
      </article>`).join('')}</div><div class="cap-actions">${button('apply','Apply selected')}${button('cancel','Dismiss')}</div>`;
  }
  panel.addEventListener('click',event=>{
    const key=event.target.closest('[data-motion]')?.dataset.motion;
    if (!key) return;
    event.stopPropagation();
    const i=Number(event.target.closest('[data-move]')?.dataset.move);
    try {
      if(key==='stop'){cancelAnimationFrame(playing);return;}
      if(key==='play'||key==='play-all'){const e=z.events[i];play(key==='play'?e.start:0,key==='play'?e.end:clock());return;}
      if(key==='focus'){selected=i;preview(peakOf(z.events[i]));paintFocus();$('[data-focus-view]').scrollIntoView({block:'center'});return;}
      if(key==='duplicate'){
        const e=z.events[i],slots=windowsFor(timeline());
        const points=[e.end,...slots.map(s=>s.start),...z.events.map(m=>m.end)].sort((a,b)=>(a<e.end)-(b<e.end)||a-b);
        for(const start of points){const copy=shiftMove(e,start-e.start);if(!slots.some(s=>start>=s.start&&copy.end<=s.end)||z.events.some(m=>m.enabled!==false&&copy.start<m.end&&copy.end>m.start))continue;
          save({...z,events:[...z.events,copy]},copy);return;}
        throw Error('Make room for a second sequence in uninterrupted footage.');
      }
      if(key==='phrase'){
        const span=selectionSpan();if(!span)throw Error('Select words in a caption or check transcript rows first.');
        const slot=windowsFor(timeline()).find(s=>s.start<=span.start&&span.end<=s.end);if(!slot)throw Error('Choose a phrase within one camera clip.');
        const start=Math.max(slot.start,Math.min(span.start,slot.end-.5)),end=Math.min(slot.end,Math.max(start+.5,span.end));
        const move=precise({start,end,peak:z.peak,focus:z.focus});save({...z,events:[...z.events,move]},move);return;
      }
      if (key==='find') return find();
      if (key==='add') return line(Number(seek.value));
      if (key==='cancel') {invalidate();preview();return;}
      if (key==='clear' && confirm('Remove all applied zooms?')) save({...z,events:[]});
      if (key==='remove') save({...z,events:z.events.filter((_,n)=>n!==i)});
      if (key==='sample' || key==='view') {
        sample=key==='sample' ? picks[Number(event.target.closest('[data-pick]').dataset.pick)].move : null;
        const move=sample ?? z.events[i];
        preview(peakOf(move));
      }
      if (key==='apply') {
        const selected=picks.filter((_,n)=>$(`[data-pick="${n}"] input`).checked).map(c=>c.move);
        if (!selected.length) return msg('Select a moment first.');
        save({...z,events:[...z.events,...selected]},selected[0]);
        msg('Selection applied. Adjust each move below or scrub the preview.');
      }
    } catch (err) { msg(err.message); }
  });
  panel.addEventListener('change',event=>{
    const input=event.target, key=input.dataset.zoom;
    if(input.hasAttribute('data-snap')){snap=input.value;return;}
    if (!key) return;
    event.stopPropagation();
    const row=input.closest('[data-move]');
    const value=input.type==='checkbox'?input.checked:input.type==='number' ? input.valueAsNumber : input.value;
    const next=structuredClone(z);
    const target=row ? next.events[row.dataset.move]=precise(next.events[row.dataset.move]) : next;
    if(row&&key==='focus'){[target.x,target.y]=anchors[value];}
    if(row&&['x','y'].includes(key))target.focus='Custom focus point';
    target[key]=value;
    if (key==='preset'&&value!=='Custom') [next.peak,next.spacing]=profiles[value];
    try {
      save(next,row ? target : null,Boolean(row) || key==='preset');
    } catch (err) {
      const original=row?precise(z.events[row.dataset.move]):z;
      if(input.type==='checkbox')input.checked=original[key];else input.value=original[key];
      msg(err.message);
    }
  });
  function selectionSpan(){
    const ids=[...screen.querySelectorAll('[data-cselect]:checked')].map(el=>el.closest('article').dataset.id);
    const rows=track.cues.filter(c=>ids.includes(c.id));if(rows.length)return {start:rows[0].start,end:rows.at(-1).end};
    const c=track.cues.find(c=>c.id===phrase?.id);if(!c||c.text!==phrase.source)return null;
    return reliable(c)?{start:c.starts[phrase.first],end:c.ends[phrase.last]}:{start:c.start,end:c.end};
  }
  screen.addEventListener('select',e=>{
    const el=e.target;if(el.dataset.cue!=='text'||el.selectionStart===el.selectionEnd)return;
    const hits=[...el.value.matchAll(/\S+/g)].map((m,i)=>m.index<el.selectionEnd&&m.index+m[0].length>el.selectionStart?i:-1).filter(i=>i>=0);
    if(hits.length)phrase={id:el.closest('article').dataset.id,first:hits[0],last:hits.at(-1),source:el.value};
  });
  function play(a,b){
    cancelAnimationFrame(playing);const began=performance.now(),output=editedSeconds(a,cuts());let previous=began;
    function tick(now){if(!panel.isConnected)return;if(now-previous<1000/30){playing=requestAnimationFrame(tick);return;}const t=assemblySeconds(output+(now-began)/1000,cuts());previous=now;
      preview(Math.min(b,t));if(t<b)playing=requestAnimationFrame(tick);}
    playing=requestAnimationFrame(tick);
  }
  panel.addEventListener('pointerdown',e=>{
    const block=e.target.closest('[data-block]');
    if(e.target.hasAttribute('data-focus-view')){
      const old=z.events[selected];if(!old)return;
      const b=e.target.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(1,v));
      const move={...precise(old),focus:'Custom focus point',x:clamp((e.clientX-b.left)/b.width),y:clamp((e.clientY-b.top)/b.height)};
      const events=z.events.slice();events[selected]=move;save({...z,events},move);return;
    }
    if(!block)return;selected=Number(block.dataset.block);
    drag={block,index:selected,raw:precise(z.events[selected]),x:e.clientX,grip:e.target.dataset.grip??'move',width:block.parentElement.clientWidth};
    block.setPointerCapture(e.pointerId);e.preventDefault();
  });
  function snapped(t){
    const selected=selectionSpan(),points=snap==='Captions'?cues().flatMap(c=>[c.start,c.end]):snap==='Transcript selection'&&selected?[selected.start,selected.end]:[];
    const near=points.reduce((best,n)=>Math.abs(n-t)<Math.abs(best-t)?n:best,Infinity);
    return Math.abs(near-t)<=Math.min(.45,8*clock()/drag.width)?near:round(t);
  }
  panel.addEventListener('pointermove',e=>{
    if(!drag)return;const {block,raw,x,width,grip}=drag,delta=(e.clientX-x)*clock()/width;
    let move={...raw};
    if(grip==='move')move=shiftMove(raw,snapped(raw.start+delta)-raw.start);
    else{const key=grip==='peak'?'peakTime':grip;move[key]=snapped(raw[key]+delta);}
    const next={...z,events:z.events.map((m,i)=>i===drag.index?move:m)};
    try{validateZoom(next);checkEvents([move],timeline());}catch(err){msg(err.message);return;}
    drag.move=move;block.style.left=100*move.start/clock()+'%';block.style.width=100*(move.end-move.start)/clock()+'%';
    block.querySelector('b').style.left=100*(move.peakTime-move.start)/(move.end-move.start)+'%';block.querySelector('svg').outerHTML=graph(move);
    sample=move;preview(grip==='start'?move.start:grip==='end'?move.end-.033:move.peakTime);msg('Start '+move.start.toFixed(2)+' · Peak '+move.peakTime.toFixed(2)+' · End '+move.end.toFixed(2)+' s');
  });
  panel.addEventListener('pointerup',()=>{if(!drag)return;const {move,index}=drag;drag=null;sample=null;
    if(move){const events=z.events.slice();events[index]=move;save({...z,events},move);}else{preview(peakOf(z.events[index]));paintFocus();}});
  panel.addEventListener('pointercancel',()=>{drag=null;sample=null;draw();preview();});
  function camera(time,cut){
    const move=!cut&&[sample,...z.events].find(e=>e&&e.enabled!==false&&time>=e.start&&time<e.end);
    return move?cameraAt(move,time):null;
  }
  function paint(time,cut){
    const view=camera(time,cut);
    cameraLayer.style.transformOrigin=view?view.x*100+'% '+view.y*100+'%':'';
    cameraLayer.style.transform=view?'scale('+view.scale+')':'';
    return view?.scale??1;
  }
  draw();return {paint,camera,paintFocus,invalidate,line,draw};
}
