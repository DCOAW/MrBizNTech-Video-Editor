import { anchors, profiles, initialZoom, validateZoom, suggestions, windowsFor,
  checkEvents, moveAt, scaleAt, limit } from './zoom.mjs';

export function zoomEditor({panel,p,track,timeline,preview,changed,esc,seek,cameraLayer}) {
  let z=p.settings.zoom ?? initialZoom(), picks=[], sample;
  const options=(items,value)=>Object.keys(items).map(k=>
    `<option ${k===value?'selected':''}>${esc(k)}</option>`).join('');
  const focus=value=>`<label class="field">Focus<select data-zoom="focus">${options(anchors,value)}</select></label>`;
  const field=(key,label,value,min,max,step=1)=>`<label class="field">${label}<input type="number" data-zoom="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const button=(key,label)=>`<button class="secondary" data-motion="${key}">${label}</button>`;
  const peak=value=>field('peak','Peak (%)',value,101,130);
  const $=selector=>panel.querySelector(selector);
  const cues=()=>track.cues.length ? track.cues : timeline()?.cues ?? [];
  const msg=text=>$('#zoom-status').textContent=text;
  function draw() {
    panel.innerHTML=`<div class="eyebrow">02 / CAMERA MOTION</div>
      <h3>Transcript zooms</h3>
      <p class="field-hint">Find hooks, numbers and key phrases in your speech. Review suggestions before applying them. You can turn styled captions off and keep the zooms.</p>
      <div class="cap-grid">
        <label class="field">Motion preset<select data-zoom="preset">${options(profiles,z.preset)}</select></label>
        ${focus(z.focus)}${peak(z.peak)}${field('spacing','Minimum spacing (s)',z.spacing,3,60)}
      </div>
      <label class="field zoom-keywords">Priority words or phrases<input data-zoom="keywords" maxlength="240" placeholder="ResetXR, opportunity, the future" value="${esc(z.keywords)}"></label>
      <p class="field-hint">Separate phrases with commas. Settings apply to new moves. Focus stays fixed in the frame.</p>
      <div class="cap-actions"><button class="primary" data-motion="find">Find best moments</button>
        ${button('add','＋ Zoom at playhead')}</div>
      <p id="zoom-status" role="status" class="field-hint"></p>
      <div id="zoom-picks"></div>
      <div class="cap-actions"><strong>${z.events.length} / ${limit} applied zooms</strong>${z.events.length?button('clear','Clear zooms'):''}</div>
      <div class="zoom-list">${z.events.map((e,i)=>`<article data-move="${i}">
        <div class="cap-actions">${button('view','View peak · '+((e.start+e.end)/2).toFixed(2)+'s')}${button('remove','Remove zoom')}</div>
        <div class="cap-grid">${field('start','Start (s)',e.start,0,7200,.01)}${field('end','End (s)',e.end,0,7200,.01)}${peak(e.peak)}${focus(e.focus)}</div>
      </article>`).join('')}</div>`;
    if (timeline()) try { checkEvents(z.events,timeline()); } catch (err) { msg(err.message); }
  }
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
    p.settings.zoom=z=validated;
    changed(); invalidate(); if (refresh) draw();
    preview(move ? (move.start+move.end)/2 : undefined);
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
      if (key==='find') return find();
      if (key==='add') return line(Number(seek.value));
      if (key==='cancel') {invalidate();preview();return;}
      if (key==='clear' && confirm('Remove all applied zooms?')) save({...z,events:[]});
      if (key==='remove') save({...z,events:z.events.filter((_,n)=>n!==i)});
      if (key==='sample' || key==='view') {
        sample=key==='sample' ? picks[Number(event.target.closest('[data-pick]').dataset.pick)].move : null;
        const move=sample ?? z.events[i];
        preview((move.start+move.end)/2);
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
    if (!key) return;
    event.stopPropagation();
    const row=input.closest('[data-move]');
    const value=input.type==='number' ? input.valueAsNumber : input.value;
    const next=structuredClone(z);
    const target=row ? next.events[row.dataset.move] : next;
    target[key]=value;
    if (key==='preset') [next.peak,next.spacing]=profiles[value];
    try {
      save(next,row ? target : null,Boolean(row) || key==='preset');
    } catch (err) {
      input.value=(row ? z.events[row.dataset.move] : z)[key];
      msg(err.message);
    }
  });
  function paint(time,cut) {
    const move=!cut && [sample,...z.events].find(e=>e && time>=e.start && time<e.end);
    const scale=move ? scaleAt(move,time) : 1;
    cameraLayer.style.transformOrigin=move ? anchors[move.focus].map(v=>100*v+'%').join(' ') : '';
    cameraLayer.style.transform=move ? 'scale('+scale+')' : '';
    return scale;
  }
  draw();
  return {paint,invalidate,line,draw};
}
