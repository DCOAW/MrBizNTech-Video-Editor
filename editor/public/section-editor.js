import {cutPlan, kinds, section, speechSuggestions} from './sections.mjs';

export function sectionEditor({panel,p,api,saveNow,changed,setBusy,preview,playhead,timeline,cues,source,esc}) {
  let picks=[];
  const $=s=>panel.querySelector(s);
  const btn=(key,name)=>'<button type="button" class="secondary" data-section="'+key+'">'+name+'</button>';
  panel.innerHTML=`<h3>Section remover</h3><p class="field-hint">Use times from the editor preview. Applied sections cut the picture, captions and audio together in the next draft.</p>
    <div class="cap-actions"><label class="field">From (s)<input type="number" min="0" step=".01" data-from></label>${btn('mark-start','Start at playhead')}
    <label class="field">To (s)<input type="number" min="0" step=".01" data-to></label>${btn('mark-end','End at playhead')}${btn('manual','Remove range')}</div>
    <div class="cap-actions">${btn('captions','Find from captions')}${btn('transcribe','Transcribe & find')}${btn('pauses','Scan pauses')}
    <label class="field">Minimum pause<select data-threshold><option>0.8</option><option selected>1.2</option><option>1.8</option><option>2.5</option></select></label></div>
    <p class="field-hint">Find fillers and later takes of four or more matching words. Transcription and pause scans use the Speech audio source above. Review suggestions before applying.</p>
    <div data-picks></div><div data-applied></div><p role="status" data-status></p>`;
  const msg=s=>{$('[data-status]').textContent=s;};
  const cuts=()=>p.settings.sections ?? [];
  const span=r=>(r.a/30).toFixed(2)+'–'+(r.b/30).toFixed(2)+'s';
  function draw() {
    const pending=$('[data-picks]');
    pending.innerHTML=picks.length?`<details open><summary>Suggestions · ${picks.length}</summary><div class="street-list">${picks.map((r,i)=>
      `<div data-i="${i}"><label><input type="checkbox" data-pick checked> ${kinds[r.kind]} · ${span(r)} ${esc(r.text??'')}</label>${btn('check','Go to start')}</div>`).join('')}</div>${btn('apply','Apply selected')}</details>`:'';
    $('[data-applied]').innerHTML=cuts().length?`<details open><summary>Applied sections · ${cuts().length}</summary><div class="street-list">${cuts().map((r,i)=>
      `<div data-i="${i}">${kinds[r.kind]} · ${span(r)} ${btn('view','Go to start')}${btn('undo','Restore')}</div>`).join('')}</div></details>`:'';
  }
  function add(rows) {
    const next=[...cuts()];
    for (const {a,b,kind} of rows) if (!next.some(r=>r.a===a && r.b===b)) next.push({a,b,kind});
    const {frames}=cutPlan(next,timeline().duration);
    p.settings.sections=next; changed();
    msg((frames/30).toFixed(2)+'s of video after cuts, before the end card.');
  }
  async function action(key,index) {
    if (key==='undo') {
      p.settings.sections=cuts().filter((_,i)=>i!==index); changed();draw();msg('Section restored.');return;
    }
    const plan=timeline();
    if (!plan) throw new Error('Load footage and check the edit plan first.');
    if (key==='check' || key==='view') {preview((key==='check'?picks:cuts())[index].a/30);return;}
    if (key==='mark-start' || key==='mark-end') {
      $(key==='mark-start'?'[data-from]':'[data-to]').value=playhead().toFixed(3);return;
    }
    if (key==='manual') {add([section($('[data-from]').valueAsNumber,$('[data-to]').valueAsNumber)]);draw();return;}
    if (key==='apply') {
      const chosen=[...panel.querySelectorAll('[data-pick]:checked')].map(el=>picks[Number(el.closest('[data-i]').dataset.i)]);
      if (!chosen.length) throw new Error('Select a suggestion first.');
      add(chosen); picks=picks.filter(p=>!chosen.includes(p));draw();return;
    }
    let rows;
    if (key==='captions') {
      const text=cues();
      if (!text.length) throw new Error('Import captions or use Transcribe & find.');
      rows=speechSuggestions(text);
    } else {
      const pauses=key==='pauses';
      setBusy(true); msg(pauses?'Scanning the speech track…':'Transcribing locally…');
      try {
        await saveNow();
        const data=await api('/api/projects/'+p.id+'/'+(pauses?'scan-section-pauses':'auto-captions'),{
          method:'POST',body:JSON.stringify({source:source(),words:1})});
        rows=pauses?data.silences.filter(s=>s.end-s.start>=Number($('[data-threshold]').value))
          .map(s=>section(s.start+.16,s.end-.16,'pause')):speechSuggestions(data.cues);
      } finally {setBusy(false);}
    }
    picks=picks.filter(r=>key==='pauses'?r.kind!=='pause':r.kind==='pause')
      .concat(rows.filter(r=>!cuts().some(c=>c.a<=r.a && c.b>=r.b))).sort((a,b)=>a.a-b.a);
    draw();msg(rows.length?'Review the suggestions and apply the sections you want to remove.':'No matches for this scan.');
  }
  panel.addEventListener('click',event=>{
    const el=event.target.closest('[data-section]');
    if (!el) return;
    event.stopPropagation();action(el.dataset.section,Number(el.closest('[data-i]')?.dataset.i)).catch(e=>msg(e.message));
  });
  draw();
}
