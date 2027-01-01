import { interviewEdit, validateInterview, transcript } from './interview.mjs';

export function interviewPanel(p, esc) {
  const [clip] = p.clips, i = p.interview;
  const a = p.assets.find(a => a.id === clip?.assetId);
  const canScan = p.clips.length === 1 && a?.hasAudio && a.duration <= 600;
  const button = (key,text) => `<button class="secondary" data-street="${key}">${text}</button>`;
  const reset = i?.enabled ? button('off','Turn off') : '';
  const header = '<div><div class="eyebrow">QUICK EDIT</div><h3>Street interview</h3></div>';
  const panel = (actions,body) => `<section class="panel street"><div class="broll-heading">${header}${actions}</div>${body}</section>`;
  if (!canScan) return panel(reset,'<p class="field-hint">Use one guest clip with sound up to 10 minutes for pause cleanup, filler cuts, captions and a guest cover.</p>');
  if (!i?.enabled || i.assetId !== a.id) return panel(button('on','Set up interview →')+reset,
    '<p class="field-hint">Keep the camera on your guest. Tighten speech and add captions, an opening question and a closing CTA.</p>');
  const edit = interviewEdit(i,clip);
  const toggle = (key,label) => `<label><input type="checkbox" data-quick="${key}" ${i[key]?'checked':''}> ${label}</label>`;
  const field = (key,label) => `<label class="field">${label}<input data-quick="${key}" maxlength="80" value="${esc(i[key])}"></label>`;
  return panel(reset,`
    <p class="field-hint">Uses the guest’s original audio and clean cuts. Interview graphics replace regular captions and episode cards for this edit. Turn off to restore them.</p>
    <div class="street-fields">${field('title','Opening question & cover')}${field('cta','Closing call to action')}</div>
    <div class="street-actions">${button('transcribe','Transcribe & scan')}${button('import','Import timed JSON')}${button('scan','Scan pauses only')}
      <input class="file-input" type="file" id="street-file" accept=".json"></div>
    <p class="field-hint" id="scan-status" role="status">Local English Whisper requires openai-whisper on PATH and downloads its model on first use. Or import Whisper / Scribe word JSON. Pause scans use FFmpeg.</p>
    <div class="street-actions">${toggle('fillers','Remove um, uh, erm')}${toggle('pauses','Shorten pauses')}${toggle('captions','Standard captions')}
      <label>Pause length <select data-quick="threshold">${[.8,1.2,1.8,2.5].map(t=>`<option value="${t}" ${i.threshold===t?'selected':''}>${t}s+</option>`).join('')}</select></label></div>
    <div class="street-results"><strong>${edit.cuts.length} cut${edit.cuts.length===1?'':'s'} · ${(edit.saved/30).toFixed(2)}s saved · ${(edit.frames/30).toFixed(2)}s edited</strong>
    <p class="field-hint">${i.words.length ? i.words.length+' words · '+edit.cues.length+' caption groups' : 'Transcribe or import words for fillers and captions.'} ${i.scanned ? i.silences.length+' quiet intervals detected.' : 'Pauses have not been scanned.'}</p>
    <div class="cut-choices">${edit.choices.length ? `<details open><summary>Review cuts · uncheck to keep</summary><div class="street-list">${edit.choices.map(c => {
      const start = clip.inSeconds+c.a/30;
      return `<div><label><input type="checkbox" data-cut="${c.key}" ${c.remove?'checked':''}> ${esc(c.label)} · ${start.toFixed(2)}–${(clip.inSeconds+c.b/30).toFixed(2)}s</label>
        <button class="secondary" data-street="listen" data-time="${start}">Listen</button></div>`;
    }).join('')}</div></details>` : ''}
    </div>
    ${i.words.length?`<details><summary>Correct transcript · original time</summary><div class="street-list">${i.words.map((w,n)=>`<label class="field">${w.start.toFixed(2)}s<input data-word="${n}" maxlength="100" value="${esc(w.text)}"></label>`).join('')}</div></details>`:''}
    </div><div class="street-actions"><button class="primary" data-action="render">Render interview →</button><button class="secondary" data-step="2">Frame & quality</button></div>`);
}

export async function streetAction(action, {p, button, file, api, saveNow, setBusy, notify, changed, renderFootage}) {
  const [clip] = p.clips, i = p.interview;
  if (action === 'on') {
    if (i?.assetId === clip.assetId) i.enabled = true;
    else {
      if (i && !confirm('Replace the previous interview settings and transcript with this take?')) return;
      p.interview = {enabled:true,assetId:clip.assetId,fillers:true,pauses:true,captions:false,threshold:1.2,
        title:(p.episode?.title || p.name).slice(0,80),cta:p.episode?.cta?.slice(0,80) || 'Follow @MrBizNTech',
        words:[],silences:[],kept:[],scanned:false};
    }
  } else if (action === 'off') i.enabled = false;
  else if (action === 'listen') {
    const video = document.querySelector('#source-video');
    document.querySelector('#source-name').textContent = 'Original take · listen in context';
    video.src = '/api/projects/'+p.id+'/assets/'+i.assetId+'?preview';
    document.querySelector('#source-dialog').showModal();
    video.currentTime = Math.max(0,Number(button.dataset.time)-.7);
    await video.play(); return;
  } else if (action === 'import') {
    document.querySelector('#street-file').click(); return;
  } else {
    const replace = action !== 'scan';
    if (replace && i.words.length && !confirm('Replace transcript corrections and filler decisions?')) return;
    setBusy(true);
    try {
      await saveNow();
      document.querySelector('#scan-status').textContent = action === 'transcribe' ? 'Transcribing locally and scanning pauses… This can take several minutes.' : 'Reading timing…';
      if (file && file.size > 10000000) throw new Error('Use a JSON file under 10 MB.');
      const data = file ? {words:transcript(JSON.parse(await file.text()))} :
        await api('/api/projects/'+p.id+'/interview-scan',{method:'POST',body:JSON.stringify({assetId:i.assetId,transcribe:replace})});
      const next = { ...i,...data,scanned:i.scanned || !!data.silences,
        captions:replace || i.captions, kept:i.kept.filter(k=>!replace || !k.startsWith('word-')) };
      p.interview = validateInterview(next,p.assets);
      notify('Timing ready. Review the suggested cuts before rendering.');
    } finally { setBusy(false); renderFootage(); }
  }
  changed(); renderFootage();
}
