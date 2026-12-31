import { rapidControls } from './rapid.js';
import { layoutEditor } from './layout-editor.js';
import { captionEditor } from './caption-editor.js';
import { interviewPanel, streetAction } from './interview.js';
import { clearStylePreview, designerMarkup, refreshStylePreview } from './overlay-designer.js';

let designerIndex = 0;
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const state = { project: null, projects: [], step: 0, token: '', tools: null, busy: false, plan: null, jobId: null, dirty: false, revision: 0 };
let saveTimer, saveChain = Promise.resolve(), toastTimer, currentUpload, reviewSignature = '', polling = false;
const duration = seconds => { const n = Math.max(0, Number(seconds) || 0); return n >= 60 ? `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}` : `${n.toFixed(1)}s`; };
const size = bytes => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
const selected = (a, b) => a === b ? ' selected' : '';
const assetURL = id => `/api/projects/${state.project.id}/assets/${id}`;
function notify(message, error = false) {
  clearTimeout(toastTimer); const toast = $('#toast'); toast.textContent = message; toast.className = error ? 'error' : ''; toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 10000 : 5000);
}
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', 'X-Editor-Token': state.token, ...options.headers } });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || 'The request failed.'); return data;
}
function changed() { state.dirty = true; state.revision++; state.plan = null; $('#save-status').textContent = 'Unsaved changes'; renderPlan(); clearTimeout(saveTimer); saveTimer = setTimeout(() => saveNow().catch(e => notify(e.message, true)), 700); }
async function saveNow() {
  clearTimeout(saveTimer);
  if (!state.project || !state.dirty) { await saveChain; return; }
  const id = state.project.id, revision = state.revision;
  const overlays = state.project.settings.overlays ?? [];
  const invalid = overlays.findIndex(({ text }) => text.split(/\r\n|[\n\r\u2028\u2029]/).length > 3 || [...text].length > 140);
  if (invalid >= 0) throw new Error(`Overlay ${invalid + 1} exceeds the limit. Use up to 3 lines and 140 characters total.`);
  const payload = JSON.stringify({ productionRevision:state.project.production?.revision, captionTrack:state.project.captionTrack, interview:state.project.interview, clips: state.project.clips, settings: { ...state.project.settings, overlays: overlays.filter(item => item.text.trim()) } });
  $('#save-status').textContent = 'Saving…';
  saveChain = saveChain.catch(() => {}).then(() => api(`/api/projects/${id}`, { method: 'PATCH', body: payload }));
  try {
    const saved=await saveChain;
    if(saved.production && state.project?.id===id && revision===state.revision){
      if(state.project.production?.active!==saved.production.active){
        state.project.settings=saved.settings;state.project.captionTrack=saved.captionTrack;
      }
      state.project.production=saved.production;
    }
  }
  catch (error) {
    if (state.project?.id === id && revision === state.revision) $('#save-status').textContent = 'Unsaved changes';
    throw error;
  }
  if (state.project?.id === id && revision === state.revision) { state.dirty = false; $('#save-status').textContent = 'All changes saved'; }
}
async function refreshProjects() { state.projects = (await api('/api/projects')).projects; renderSidebar(); }
function renderSidebar() {
  $('#project-count').textContent = state.projects.length;
  const disabled = state.busy ? 'disabled' : '';
  $('#projects').innerHTML = state.projects.length ? state.projects.map(p => `
    <div class="project-row">
      <button class="project-link ${state.project?.id === p.id ? 'active' : ''}" data-project="${p.id}" ${disabled}>
        <strong>${escape(p.name)}</strong>
        <small>${p.clips} clip${p.clips === 1 ? '' : 's'} · ${p.latestJob ? escape(p.latestJob.status) : 'In progress'}</small>
      </button>
      <button class="icon-button delete-project" data-delete="${p.id}" title="Delete project" aria-label="Delete project ${escape(p.name)}" ${disabled}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
        </svg>
      </button>
    </div>`).join('') : '<p class="empty-projects">Your next story starts<br>with a new project.</p>';
}
async function openProject(id) {
  await saveNow(); designerIndex = 0; state.project = await api(`/api/projects/${id}`); state.dirty = false; state.revision++;
  state.plan = null; state.jobId = state.project.jobs.at(-1)?.id ?? null; state.step = 0; reviewSignature = '';
  $('#series-link').href = '/studio?project=' + id;
  $('#smart-link').href = '/smart?project=' + id;
  history.replaceState(null, '', '/?project=' + id);
  localStorage.setItem('mrbizntech-project', id); $('#save-status').textContent = 'All changes saved'; render();
}
function setBusy(busy) {
  state.busy = busy; $('#main').setAttribute('aria-busy', String(busy));
  for (const element of document.querySelectorAll('#main button, #main input, #main select, #main textarea, #projects button, #new-project')) element.disabled = busy;
}
function footer(text, nextLabel = 'Continue', nextStep = state.step + 1) {
  return `<div class="step-footer"><p>${text}</p><div class="buttons">${state.step ? `<button class="secondary" data-step="${state.step - 1}">← Back</button>` : ''}<button class="primary" data-step="${nextStep}">${nextLabel} →</button></div></div>`;
}
function render() {
  clearStylePreview();
  renderSidebar(); $('#breadcrumb').textContent = state.project?.name.toUpperCase() ?? 'WORKSPACE';
  if (!state.project) {
    $('#main').innerHTML = `<section class="welcome"><div class="eyebrow">YOUR FOOTAGE. YOUR PERSPECTIVE.</div><h1>From raw moments<br>to <span>a finished story.</span></h1><p class="description">Bring your clips, add your voice, and shape the rhythm. One workspace for the stories only you can tell.</p><button class="primary" data-action="new">Start your first project ↗</button><div class="welcome-grid"><div class="panel"><span class="num">01 / COLLECT</span><h3>Bring it all together.</h3><p>Upload your raw footage. Choose the sequence and the moments to keep.</p></div><div class="panel"><span class="num">02 / SHAPE</span><h3>Find your rhythm.</h3><p>Add narration and music. Set the length, framing and transitions.</p></div><div class="panel"><span class="num">03 / SHARE</span><h3>Make the final cut.</h3><p>Render a draft, review it, then download your finished MP4.</p></div></div><div class="welcome-footer">BUILT FOR YOUR VOICE · MRBIZNTECH</div></section>`;
    setBusy(state.busy); return;
  }
  $('#main').innerHTML = `<div class="project-header"><div><div class="eyebrow">YOUR NEXT STORY</div><h1>${escape(state.project.name)}</h1><p class="description">Collect the moments. Make every cut count.</p></div><span class="project-id">PROJECT / ${state.project.id.slice(0, 8).toUpperCase()}</span></div><nav class="stepper" aria-label="Editing steps">${[[0,'Footage'],[1,'Sound'],[2,'Edit'],[5,'Layout'],[3,'Captions'],[4,'Review']].map(([i,name],order) => `<button class="step ${state.step === i ? 'active' : ''}" data-step="${i}" ${state.step === i ? 'aria-current="step"' : ''}><span>${order + 1}</span>${name}</button>`).join('')}</nav><section id="screen"></section>`;
  rapid.mount();
  if (state.project.episode) {
    const link = document.createElement('a');
    link.href = '/studio?project=' + state.project.id;
    link.className = 'secondary';
    link.textContent = 'Episode ' + state.project.episode.number + ' · Brand, captions & export ↗';
    $('.project-header').append(link);
  }
  if (state.step === 0) renderFootage(); if (state.step === 1) renderSound(); if (state.step === 2) renderEdit(); if (state.step === 4) renderReview(true);
  if (state.step === 5) layoutEditor({p:state.project,screen:$('#screen'),api,saveNow,changed,notify,esc:escape});
  if (state.step === 3) captionEditor({project:state.project, screen:$('#screen'),api,saveNow,changed,setBusy,notify,esc:escape,generate});
  setBusy(state.busy);
}
function brollPanel({ assets, settings }) {
  const cuts = settings.broll ?? [];
  const sources = assets.filter(a => a.role === 'broll');
  const interval = !!settings.brollEvery;
  return `<section class="panel broll">
    <div class="broll-heading"><div><div class="eyebrow">OPTIONAL · ${cuts.length} / 40</div><h3>B-roll cutaways</h3></div>
      <button class="secondary" data-action="browse" data-role="broll">Add B-roll ＋</button>
      <input class="file-input" type="file" id="broll-files" data-role="broll" multiple accept=".mp4,.mov,.mkv,.webm,.m4v" aria-label="Upload B-roll clips">
    </div>
    <p class="field-hint">Cover the picture with a full-frame crop. Your main audio and edit length stay the same.</p>
    ${cuts.some(c => c.start == null) ? `<div class="broll-schedule">
      <label class="field">Automatic placement<select data-broll="schedule">
        <option value="spread">Spread across edit</option><option value="interval"${selected(interval, true)}>Regular intervals</option>
      </select></label>
      ${interval ? `<label class="field">First at (s)<input type="number" min="0" step="0.1" data-setting="brollFirst" value="${settings.brollFirst ?? 0}"></label>
        <label class="field">Every (s)<input type="number" min="0.1" step="0.1" data-setting="brollEvery" value="${settings.brollEvery}"></label>` : ''}
      <p class="field-hint">Auto follows upload order and skips manual slots. Check times in Edit → Preview edit plan.</p>
    </div>` : ''}
    ${cuts.map((cut, i) => {
      const a = sources.find(a => a.id === cut.assetId);
      const field = (key, label, min) => `<label class="field">${label}<input type="number" aria-label="B-roll ${i+1} ${label}" min="${min}" step="0.01" data-broll="${key}" data-index="${i}" value="${cut[key]}"></label>`;
      return `<article class="broll-row">
        <button class="broll-source" data-action="preview" data-id="${a.id}" aria-label="Preview B-roll ${i+1}">
          <img class="${cut.flipHorizontal?'mirrored':''}" src="${assetURL(a.id)}/thumbnail" alt="" loading="lazy"><span>${escape(a.name)}<small>▷ Preview · ${duration(a.duration)}</small></span>
        </button>
        <div class="broll-fields">
          ${flipControl('broll',i,cut.flipHorizontal)}
          <label class="field">Placement<select aria-label="B-roll ${i+1} placement" data-broll="mode" data-index="${i}">
            <option value="auto">Auto</option><option value="manual"${selected(cut.start != null, true)}>Manual</option>
          </select></label>
          ${cut.start != null ? field('start', 'Timeline (s)', 0) : ''}
          ${field('sourceStart', 'Source in (s)', 0)}${field('duration', 'Length (s)', 0.1)}
        </div>
        <button class="icon-button" data-action="broll-remove" data-index="${i}" aria-label="Remove B-roll ${i+1}" title="Remove placement">×</button>
      </article>`;
    }).join('')}
    ${sources.length ? `<details class="source-shelf"><summary>Reuse a B-roll source</summary>${sources.map(a => `<button class="secondary" data-action="broll-add" data-id="${a.id}">＋ ${escape(a.name)}</button>`).join('')}</details>` : ''}
  </section>`;
}

function flipControl(kind, index, flipped) {
  const label = kind === 'clip' ? 'Clip' : 'B-roll';
  return `<label class="check-label flip-control"><input type="checkbox" data-flip="${kind}" data-index="${index}" aria-label="${label} ${index+1} flip horizontally" ${flipped?'checked':''}>Flip horizontally</label>`;
}

function renderFootage() {
  const p = state.project, total = p.clips.reduce((sum, c) => sum + c.outSeconds - c.inSeconds, 0), used = new Set(p.clips.map(c => c.assetId));
  const unused = p.assets.filter(a => a.role === 'video' && !used.has(a.id));
  $('#screen').innerHTML = `<div class="section-heading"><div><h2>Start with the raw moments.</h2><p class="description">Add your clips, then arrange the story in your own order.</p></div><span class="tag">STEP 01 / FOOTAGE</span></div>
    <div class="drop-zone" id="video-drop"><div class="upload-symbol" aria-hidden="true">↥</div><div><h3>Drop your footage here</h3><p>MP4, MOV, WebM, MKV · up to ${size(state.maxUploadBytes)} per file<br>Batch uploads · maximum 40 clips<br>Name clips SC01-intro, SC02-demo, SC10-outro to sort by scene on upload</p></div><button class="secondary" data-action="browse" data-role="video">Browse files ＋</button><input class="file-input" type="file" id="video-files" data-role="video" multiple accept=".mp4,.mov,.mkv,.webm,.m4v" aria-label="Upload video clips"></div>
    <div class="sequence-top"><h3>YOUR SEQUENCE <span> / ${p.clips.length} clips</span></h3><span>${duration(total)} selected before transitions</span></div>
    <div class="clip-list" id="clip-list">${p.clips.length ? p.clips.map((clip, i) => {
      const a = p.assets.find(a => a.id === clip.assetId);
      return `<article class="clip" draggable="true" data-index="${i}"><span class="clip-number" title="Drag to reorder">${String(i + 1).padStart(2, '0')}</span><img class="${clip.flipHorizontal?'mirrored':''}" src="${assetURL(a.id)}/thumbnail" alt="" loading="lazy"><div class="clip-name"><strong>${escape(a.name)}</strong><small>${duration(a.duration)} · ${a.width} × ${a.height} · ${a.hasAudio ? 'With audio' : 'Silent'}</small>${flipControl('clip',i,clip.flipHorizontal)}</div><div class="clip-trims"><label>IN / SEC<input type="number" min="0" step="0.1" max="${a.duration}" value="${Number(clip.inSeconds.toFixed(3))}" data-trim="inSeconds" data-index="${i}" aria-label="Clip ${i + 1} start seconds"></label><label>OUT / SEC<input type="number" min="0.25" step="0.1" max="${a.duration}" value="${Number(clip.outSeconds.toFixed(3))}" data-trim="outSeconds" data-index="${i}" aria-label="Clip ${i + 1} end seconds"></label></div><div class="clip-actions"><button class="icon-button" data-action="preview" data-id="${a.id}" aria-label="Preview clip ${i + 1}" title="Preview">▷</button><button class="icon-button" data-action="up" data-index="${i}" aria-label="Move clip ${i + 1} up" title="Move up">↑</button><button class="icon-button" data-action="down" data-index="${i}" aria-label="Move clip ${i + 1} down" title="Move down">↓</button><button class="icon-button" data-action="remove" data-index="${i}" aria-label="Remove clip ${i + 1} from sequence" title="Remove from sequence">×</button></div></article>`;
    }).join('') : '<div class="sequence-empty">Your sequence is a blank canvas.<br>Upload a few clips to get started.</div>'}</div>
    ${unused.length ? `<details class="source-shelf"><summary>${unused.length} source file(s) outside this sequence</summary>${unused.map(a => `<button class="secondary" data-action="restore" data-id="${a.id}">＋ ${escape(a.name)}</button>`).join('')}</details>` : ''}
    ${interviewPanel(p,escape)}
    ${brollPanel(p)}
    ${footer('Drag clips or use the arrows. Removing a clip keeps its source file.', 'Add sound', 1)}`;
}
function trackOptions(role, setting) {
  return `<select data-setting="${setting}" aria-label="Selected ${role} track"><option value="">None</option>${state.project.assets.filter(a => a.role === role).map(a => `<option value="${a.id}"${selected(state.project.settings[setting], a.id)}>${escape(a.name)}</option>`).join('')}</select>`;
}
function range(key, label) {
  const value = Math.round(state.project.settings[key] * 100);
  return `<label class="field"><span class="range-label">${label}<output id="${key}-out">${value}%</output></span><input type="range" min="0" max="100" value="${value}" data-setting="${key}" data-volume="true" aria-label="${label}"></label>`;
}
function renderSound() {
  const s = state.project.settings;
  const card = (role, key, num, title, description) => {
    const kind = role === 'voiceover' ? 'voice' : 'music';
    const ids = s[kind + 'Sequence'] ?? [s[key]].filter(Boolean);
    const rows = ids.map((id, index) => {
      const a = state.project.assets.find(asset => asset.id === id);
      if (!a) return '';
      const controls = [['up', '↑'], ['down', '↓'], ['remove', '×']].map(([action, label]) =>
        `<button class="icon-button" data-action="audio-${action}" data-kind="${kind}" data-index="${index}" aria-label="${action} ${title} ${index + 1}">${label}</button>`).join('');
      return `<li><div class="track-file">${escape(a.name)} · ${duration(a.duration)}</div><audio src="${assetURL(id)}" controls preload="none"></audio>${controls}</li>`;
    }).join('');
    const available = state.project.assets.filter(a => a.role === role && !ids.includes(a.id));
    return `<div class="panel sound-card"><h3>${title}</h3><p>${description} Files play in the order shown.</p>
      ${rows ? `<ol>${rows}</ol>` : '<p>No files in sequence.</p>'}
      ${available.map(a => `<button class="secondary" data-action="audio-add" data-kind="${kind}" data-id="${a.id}">Add ${escape(a.name)}</button>`).join('')}
      <button class="secondary" data-action="browse" data-role="${role}">Upload ${title.toLowerCase()} files ＋</button>
      <input class="file-input" type="file" id="${role}-files" data-role="${role}" multiple accept="audio/*,.mp4,.mov,.webm" aria-label="Upload ${title}"></div>`;
  };
  $('#screen').innerHTML = `<div class="section-heading"><div><h2>Give the story its sound.</h2><p class="description">Layer narration and music, or let the original moments speak.</p></div><span class="tag">STEP 02 / SOUND</span></div><div class="sound-grid">${card('voiceover', 'voiceAssetId', '01', 'Voiceover', 'Add your recorded narration. You can fit the visual sequence to its length in the next step.')}${card('music', 'musicAssetId', '02', 'Background music', 'Choose a track you can use. Short tracks loop to cover the edit, with a soft fade at each end.')}</div>
    <div class="panel sound-settings"><div>${range('originalVolume', 'Original clip sound')}<p class="field-hint">Use 0% to mute camera audio.</p></div><div>${range('voiceVolume', 'Voiceover level')}<label class="field">Voiceover starts at / seconds<input type="number" min="0" max="3600" step="0.1" value="${s.voiceStart}" data-setting="voiceStart"></label></div><div>${range('musicVolume', 'Music level')}<label class="check-label"><input type="checkbox" data-setting="duckMusic" ${s.duckMusic ? 'checked' : ''}>Lower music under voice and original sound</label></div></div>
    <div class="panel caption-card"><div><h3>Have a caption file?</h3><p>Optional SRT subtitles must already match the finished edit’s timing. Use Captions to transcribe audio or style these subtitles.</p>${trackOptions('captions', 'captionsAssetId')}</div><button class="secondary" data-action="browse" data-role="captions">Upload SRT ＋</button><input class="file-input" id="captions-files" type="file" data-role="captions" accept=".srt" aria-label="Upload SRT captions"></div>${footer('You can add or replace tracks later. Existing drafts keep their original mix.', 'Shape the edit', 2)}`;
}
function updateStylePreview(animate = false) {
  const panel = document.querySelector('.overlay-designer[open]');
  const settings = state.project.settings;
  refreshStylePreview(panel, panel && settings.overlays[Number(panel.dataset.index)], settings, state.token, animate);
}
function street(action, button, file) {
  return streetAction(action,{p:state.project, button, file, api, saveNow, setBusy, notify, changed, renderFootage});
}
function renderEdit() {
  const s = state.project.settings;
  const selectField = (key, label, options, hint = '') => `<label class="field">${label}<select data-setting="${key}">${options.map(([value, name]) => `<option value="${value}"${selected(s[key], value)}>${name}</option>`).join('')}</select>${hint ? `<span class="field-hint">${hint}</span>` : ''}</label>`;
  $('#screen').innerHTML = `<div class="section-heading"><div><h2>Make it feel like you.</h2><p class="description">Set the pace, choose the frame, and shape the joins.</p></div><span class="tag">STEP 03 / EDIT</span></div>${state.project.interview?.enabled ? '<p class="plan-note">Street interview is on. Uses clean cuts, guest audio and interview captions. Manage cuts and titles under Footage.</p>' : ''}<div class="edit-layout"><div><div class="panel"><div class="eyebrow">THE FOUNDATIONS</div><div class="form-grid">
    ${selectField('mode', 'Assembly mode', [['join', 'Join selected clips'], ['voiceover', 'Fit voiceover'], ['target', 'Fit target length']], 'Fit modes trim each clip proportionally, in order. They do not pick highlights automatically.')}
    <label class="field">Target length / seconds<input type="number" min="1" max="7200" step="0.1" value="${s.targetSeconds}" data-setting="targetSeconds"><span class="field-hint">Used only in Fit target length mode.</span></label>
    ${selectField('aspect', 'Output frame', [['vertical', 'Vertical · 9:16'], ['landscape', 'Landscape · 16:9'], ['square', 'Square · 1:1'], ['portrait', 'Portrait · 4:5']])}
    ${selectField('framing', 'Frame treatment', [['contain', 'Fit entire frame · add borders'], ['cover', 'Fill frame · center crop']], 'Center crop may remove people or action near the edges.')}
    ${selectField('transition', 'Between clips', [['cut', 'Clean cut'], ['fade', 'Soft crossfade'], ['dissolve', 'Dissolve'], ['wipeleft', 'Wipe left'], ['slideleft', 'Slide left']])}
    <label class="field">Transition overlap / seconds<input type="number" min="0.1" max="2" step="0.1" value="${s.transitionSeconds}" data-setting="transitionSeconds"><span class="field-hint">Shortened automatically for short clips. Crossfades overlap clip sound too.</span></label>
    ${selectField('quality', 'Render quality', [['draft', 'Draft · 540p / 30fps'], ['final', 'Full HD · 1080p / 30fps']])}
    <label class="field">Music fade / seconds<input type="number" min="0" max="10" step="0.1" value="${s.musicFade}" data-setting="musicFade"></label></div></div>
    <div class="panel directions-panel"><div class="eyebrow">A LITTLE DIRECTION</div><label class="field">Transition and sound notes<textarea data-setting="instructions" maxlength="4000" placeholder="Soft crossfades. Mute original audio. Lower music.">${escape(s.instructions)}</textarea></label><div class="note-chips">${['Clean cuts', 'Soft crossfades', 'Wipe left', 'Mute original audio', 'Lower music'].map(note => `<button class="note-chip" data-action="note" data-note="${note}">${note} ＋</button>`).join('')}</div><p class="field-hint">The supported phrases above apply to every join or the overall mix. Other creative directions are saved as notes. Scene matching, beat detection and free-form AI editing are not part of this version.</p></div>
    <div class="panel directions-panel"><h3>Text overlays</h3><p class="field-hint" id="overlay-help">Press Return for a new line. Use up to 3 lines and 140 characters per overlay. Set times in seconds on the finished video. Preview spacing and adjust the intro offset in Captions.</p>
    ${(s.overlays ?? []).map((item, i) => `<div class="directions-panel">
      <label class="field">Overlay ${i + 1} text<textarea rows="3" aria-describedby="overlay-help" data-overlay="text" data-index="${i}">\n${escape(item.text)}</textarea></label>
      <div class="form-grid"><label class="field">Start (seconds)<input type="number" min="0" step="0.01" data-overlay="start" data-index="${i}" value="${item.start}"></label>
      <label class="field">End (seconds)<input type="number" min="0" step="0.01" data-overlay="end" data-index="${i}" value="${item.end}"></label></div>
      ${designerMarkup(item, i, designerIndex === i)}
      <button class="secondary" data-action="remove-overlay" data-index="${i}">Remove overlay ${i + 1}</button></div>`).join('')}
    <button class="secondary" data-action="add-overlay">Add text overlay ＋</button></div></div><aside class="panel plan-panel" id="plan-panel"></aside></div><div class="step-footer"><p>Review the plan, then generate a draft. You can revise and render another version.</p><div class="buttons"><button class="secondary" data-step="3">Captions, zooms & logo →</button><button class="primary" data-action="render">Generate draft ↗</button></div></div>`;
  renderPlan();
  updateStylePreview();
}
function renderPlan() {
  const el = $('#plan-panel'); if (!el) return;
  const p = state.plan;
  el.innerHTML = `<div class="eyebrow">BEFORE THE FIRST CUT</div><h3>Your edit at a glance.</h3>${p ? `<div class="plan-metrics"><div class="plan-metric"><strong>${duration(p.exportDuration ?? p.duration)}</strong><small>PLANNED LENGTH</small></div><div class="plan-metric"><strong>${p.segments.length}</strong><small>CLIPS IN ORDER</small></div></div><div class="plan-list"><div><span>Canvas</span><span>${p.width} × ${p.height}</span></div><div><span>Transitions</span><span>${escape(p.settings.transition)}${p.transitionSeconds ? ` / ${p.transitionSeconds.toFixed(2)}s` : ''}</span></div><div><span>Voiceover</span><span>${p.voiceAssetId ? 'Included' : 'None'}</span></div><div><span>Music</span><span>${p.musicAssetId ? 'Included' : 'None'}</span></div><div><span>Captions</span><span>${p.captionTrack?.enabled ? p.captionTrack.cues.length+' styled groups' : p.interview?.captions ? 'Interview' : p.captionsAssetId ? 'Supplied SRT' : 'None'}</span></div></div>${p.studio && !p.interview ? `<p class="plan-note">${escape(p.studio.campaign.name)} · Episode ${p.studio.episode.number} · ${p.studio.scenes.length} branded segments · ${p.studio.episode.effects.length} sound effects</p>` : ''}${(p.broll ?? []).map(cut => `<p class="plan-note">B-roll · ${cut.auto ? 'Auto' : 'Manual'} · ${cut.start.toFixed(2)}–${cut.end.toFixed(2)}s<br>${escape(cut.name)}</p>`).join('')}${(p.overlays ?? []).map(item => `<p class="plan-note"><span class="overlay-lines">${escape(item.lines.join('\n'))}</span> ${duration(item.start)}–${duration(item.end)} · ${escape(item.style)} (${escape(item.font.split(':')[0])})</p>`).join('')}${p.appliedInstructions.map(n => `<p class="plan-note">${escape(n)}</p>`).join('')}${p.notes.map(n => `<p class="plan-note">${escape(n)}</p>`).join('')}` : '<div class="plan-empty">Check the timing, track choices and transition settings before generating a draft.</div>'}<button class="secondary" data-action="plan">${p ? 'Refresh' : 'Preview'} edit plan ↗</button>`;
}
function renderReview(force = false) {
  if (state.step !== 4 || !$('#screen')) return;
  const jobs = state.project.jobs, job = jobs.find(j => j.id === state.jobId) ?? jobs.at(-1);
  if (job) state.jobId = job.id;
  const signature = `${job?.id}:${job?.status}:${job?.progress}:${job?.stage}:${jobs.length}`;
  if (!force && signature === reviewSignature) return; reviewSignature = signature;
  let content;
  if (!job) content = '<div class="render-symbol">▷</div><h3>Your first draft is waiting.</h3><p>Finish your footage, sound and edit settings, then generate a version to review here.</p><button class="primary" data-step="2">Set up your edit →</button>';
  else if (job.status === 'completed') content = `<video src="/api/projects/${state.project.id}/jobs/${job.id}/video" controls playsinline preload="metadata" aria-label="Rendered video draft"></video>`;
  else if (['queued', 'running'].includes(job.status)) content = `<div class="render-symbol">↗</div><h3>${escape(job.stage)}</h3><p>Your settings are saved for this version. Keep the editor server running until the render finishes.</p><progress max="100" value="${Math.round((job.progress || 0) * 100)}" aria-label="Render progress"></progress><p>${Math.round((job.progress || 0) * 100)}% · ${job.status === 'queued' ? 'Waiting for the render worker' : 'Building your draft'}</p><button class="secondary" data-action="cancel-render" data-id="${job.id}">Cancel render</button>`;
  else content = `<div class="render-symbol">${job.status === 'cancelled' ? 'Ⅱ' : '!'}</div><h3>${escape(job.stage)}</h3><p class="${job.status === 'failed' ? 'error-text' : 'muted'}">${job.status === 'failed' ? 'The draft could not finish. Check the details, adjust the project and try again.' : 'Your source files and existing versions are still available.'}</p>${job.error ? `<details class="error-details"><summary>Render details</summary><pre>${escape(job.error)}</pre></details>` : ''}<button class="primary" data-step="2">Return to edit →</button>`;
  $('#screen').innerHTML = `<div class="section-heading"><div><h2>The story, coming together.</h2><p class="description">Watch the draft. Check the sound. Make it yours.</p></div><span class="tag">STEP 06 / REVIEW</span></div><div class="review-layout"><div><div class="review-player ${job?.status === 'completed' ? 'playable' : ''}">${content}</div>${job?.status === 'completed' ? `<div class="review-actions"><a class="primary" href="/api/projects/${state.project.id}/jobs/${job.id}/video?download">Download ${job.output?.extension==='mov'?'MOV':'MP4'} ↓</a><button class="secondary" data-step="2">Revise edit</button>${job.plan.interview ? `<a class="secondary" href="/api/projects/${state.project.id}/jobs/${job.id}/thumbnail">Cover PNG ↓</a>` : ''}${job.plan.captionsAssetId || job.plan.interview?.captions || job.plan.captionTrack?.enabled ? `<a class="secondary" href="/api/projects/${state.project.id}/jobs/${job.id}/captions?download">Caption file ↓</a>` : ''}</div><p class="muted">${duration(job.output.duration)} · ${job.output.width} × ${job.output.height} · Check speech, transitions and framing before sharing.</p>` : ''}</div><aside class="versions"><h3>DRAFT HISTORY / ${jobs.length}</h3>${[...jobs].reverse().map(j => `<button class="version ${job?.id === j.id ? 'active' : ''}" data-action="version" data-id="${j.id}"><span class="job-state">${escape(j.status)}</span><strong>${escape(j.name || 'Version '+j.version)}</strong><small>${escape(new Date(j.createdAt).toLocaleString())}</small><small>${j.plan ? duration(j.plan.exportDuration ?? j.plan.duration)+' · '+escape(j.plan.settings.aspect) : 'Check episode settings'}</small></button>`).join('') || '<p class="muted">Each render creates a new version.</p>'}${job ? `<div class="cap-actions"><button class="secondary" data-action="rename-version" data-id="${job.id}">Rename version</button>${['completed','failed','cancelled'].includes(job.status)?`<button class="secondary" data-action="delete-version" data-id="${job.id}">Delete version</button>`:''}</div>` : ''}</aside></div>${footer('Change a track or setting to make another version. Earlier drafts stay available.', 'Back to footage', 0)}`;
  setBusy(state.busy);
}
async function previewPlan() { await saveNow(); state.plan = await api(`/api/projects/${state.project.id}/plan`, { method: 'POST' }); renderPlan(); return state.plan; }
async function generate() {
  setBusy(true);
  try {
    await previewPlan(); const p = await api(`/api/projects/${state.project.id}/jobs`, { method: 'POST' });
    state.project.jobs = p.jobs; state.jobId = p.jobs.at(-1).id; state.step = 4; render(); await refreshProjects();
  } catch (e) { notify(e.message, true); } finally { setBusy(false); }
}
function uploadFile(file, role) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest(); currentUpload = xhr;
    xhr.open('POST', `/api/projects/${state.project.id}/assets?${new URLSearchParams({ role, name: file.name })}`);
    xhr.setRequestHeader('X-Editor-Token', state.token); xhr.setRequestHeader('Content-Type', 'application/octet-stream'); xhr.responseType = 'json';
    xhr.upload.onprogress = e => { if (e.lengthComputable) { $('#upload-meter').value = Math.round(100 * e.loaded / e.total); $('#upload-detail').textContent = `${size(e.loaded)} / ${size(e.total)}`; } };
    xhr.upload.onload = () => { $('#upload-detail').textContent = 'Checking the file and preparing its preview…'; };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.response) : reject(new Error(xhr.response?.error || 'Upload failed. The server may have stopped.'));
    xhr.onerror = () => reject(new Error('Upload connection lost. Check the editor server and try the file again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled. Completed files have been kept.')); xhr.send(file);
  });
}
async function upload(files, role) {
  if (!state.project || state.busy || !files.length) return;
  if (role === 'broll' && (state.project.settings.broll?.length ?? 0) + files.length > 40) {
    notify('Add up to 40 B-roll placements. Choose a smaller batch.', true); return;
  }
  if (role === 'video' && state.project.clips.length + files.length > 40) { notify('A sequence supports up to 40 clips. Choose a smaller batch.', true); return; }
  await saveNow(); setBusy(true); $('#upload-progress').hidden = false;
  try {
    for (let i = 0; i < files.length; i++) {
      if (files[i].size > (role === 'captions' ? 2_000_000 : state.maxUploadBytes)) throw new Error(`${files[i].name} exceeds the upload limit.`);
      $('#upload-label').textContent = `Uploading ${i + 1} of ${files.length}: ${files[i].name}`; $('#upload-meter').value = 0;
      state.project = await uploadFile(files[i], role);
    }
    state.plan = null; notify(`${files.length} file${files.length > 1 ? 's' : ''} added. Your originals are unchanged.`);
  } catch (e) { notify(e.message, true); state.project = await api(`/api/projects/${state.project.id}`); }
  finally { currentUpload = null; $('#upload-progress').hidden = true; setBusy(false); render(); await refreshProjects(); }
}

$('#new-project').addEventListener('click', () => { $('#project-dialog').showModal(); $('#project-name').focus(); });
$('#close-dialog').addEventListener('click', () => $('#project-dialog').close());
$('#project-form').addEventListener('submit', async e => {
  e.preventDefault(); const button = e.submitter || $('#project-form button[type="submit"]'); button.disabled = true;
  try { await saveNow(); const p = await api('/api/projects', { method: 'POST', body: JSON.stringify({ name: $('#project-name').value }) }); $('#project-dialog').close(); $('#project-form').reset(); await refreshProjects(); await openProject(p.id); }
  catch (error) { notify(error.message, true); } finally { button.disabled = false; }
});
const deleteDialog = $('#delete-dialog');
const confirmDelete = $('#confirm-delete');
function askToDelete(p) {
  const counts = [p.id.slice(0, 8).toUpperCase(), p.uploads+' upload'+(p.uploads === 1 ? '' : 's'),
    p.drafts+' draft'+(p.drafts === 1 ? '' : 's')];
  if (p.episode) counts.push('Also removes episode '+p.episode.number+' from Series Studio');
  deleteDialog.dataset.id = p.id;
  $('#delete-name').textContent = p.name;
  $('#delete-summary').textContent = counts.join(' · ');
  $('#delete-error').hidden = true;
  deleteDialog.showModal();
}
$('#keep-project').addEventListener('click', () => deleteDialog.close());
deleteDialog.addEventListener('cancel', event => { if (confirmDelete.disabled) event.preventDefault(); });
confirmDelete.addEventListener('click', async () => {
  const id = deleteDialog.dataset.id;
  const current = state.project?.id === id;
  if (state.busy || !id) return;
  setBusy(true);
  confirmDelete.disabled = $('#keep-project').disabled = true;
  confirmDelete.textContent = 'Deleting…';
  $('#delete-error').hidden = true;
  try {
    // The user can discard even an incomplete, unsavable edit. Finish any
    // in-flight write first, without forcing another save of that project.
    if (current) {
      clearTimeout(saveTimer);
      await saveChain.catch(() => {});
    }
    await api('/api/projects/'+id, { method: 'DELETE' });
    deleteDialog.close();
    state.projects = state.projects.filter(p => p.id !== id);
    if (localStorage.getItem('mrbizntech-project') === id) localStorage.removeItem('mrbizntech-project');
    if (current) {
      state.project = state.plan = state.jobId = null;
      state.dirty = false;
      state.revision++;
      state.step = 0;
      reviewSignature = '';
      saveChain = Promise.resolve();
      $('#series-link').href = '/studio';
      $('#smart-link').href = '/smart';
      $('#save-status').textContent = '';
      history.replaceState(null, '', '/');
      render();
    } else renderSidebar();
    notify('Project permanently deleted.');
  } catch (error) {
    $('#delete-error').textContent = error.message;
    $('#delete-error').hidden = false;
    if (current && state.dirty) saveNow().catch(e => notify(e.message, true));
  } finally {
    setBusy(false);
    confirmDelete.disabled = $('#keep-project').disabled = false;
    confirmDelete.textContent = 'Delete permanently';
  }
});
$('#projects').addEventListener('click', async e => {
  const button = e.target.closest('button');
  if (!button || state.busy) return;
  if (button.dataset.delete) {
    const p = state.projects.find(p => p.id === button.dataset.delete);
    if (p) askToDelete(p);
    return;
  }
  if (button.dataset.project) {
    setBusy(true);
    try { await openProject(button.dataset.project); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  }
});
$('#cancel-upload').addEventListener('click', () => currentUpload?.abort());
$('#close-source').addEventListener('click', () => $('#source-dialog').close());
$('#source-dialog').addEventListener('close', () => { $('#source-video').pause(); $('#source-video').removeAttribute('src'); $('#source-video').load(); });
$('#main').addEventListener('click', async e => {
  const button = e.target.closest('button'); if (!button || state.busy) return;
  try {
    if (button.dataset.street) { await street(button.dataset.street,button); return; }
    if (button.dataset.step !== undefined) { state.step = Number(button.dataset.step); reviewSignature = ''; render(); return; }
    if (button.dataset.template) {
      designerIndex = Number(button.dataset.index);
      state.project.settings.overlays[designerIndex].design = { template: button.dataset.template };
      changed(); renderEdit();
      document.querySelector(`.overlay-designer[open] [data-template="${button.dataset.template}"]`)?.focus();
      return;
    }
    const action = button.dataset.action;
    if (action === 'new') { $('#new-project').click(); return; }
    if (action === 'browse') { $(`#${button.dataset.role}-files`).click(); return; }
    if (action === 'broll-add' || action === 'broll-remove') {
      const cuts = state.project.settings.broll ??= [];
      if (action === 'broll-remove') cuts.splice(Number(button.dataset.index), 1);
      else {
        if (cuts.length >= 40) throw new Error('Add up to 40 B-roll placements.');
        const a = state.project.assets.find(a => a.id === button.dataset.id);
        cuts.push({ assetId: a.id, sourceStart: 0, start: null, duration: Math.min(3, Math.floor(a.duration * 1000) / 1000) });
      }
      changed(); renderFootage(); return;
    }
    if (action?.startsWith('audio-')) {
      const kind = button.dataset.kind;
      const settings = state.project.settings;
      const ids = [...(settings[kind + 'Sequence'] ?? [settings[kind + 'AssetId']].filter(Boolean))];
      const index = Number(button.dataset.index);
      if (action === 'audio-add') {
        if (ids.length >= 40) throw new Error('This audio sequence already has 40 files.');
        ids.push(button.dataset.id);
      } else if (action === 'audio-remove') ids.splice(index, 1);
      else {
        const other = index + (action === 'audio-up' ? -1 : 1);
        if (other < 0 || other >= ids.length) return;
        [ids[index], ids[other]] = [ids[other], ids[index]];
      }
      settings[kind + 'Sequence'] = ids;
      settings[kind + 'AssetId'] = ids[0] ?? null;
      changed(); renderSound(); return;
    }
    if (action === 'add-overlay' || action === 'remove-overlay') {
      const overlays = state.project.settings.overlays ??= [];
      if (action === 'add-overlay') {
        if (overlays.length >= 30) throw new Error('Add up to 30 text overlays.');
        const start = Math.max(0, ...overlays.map(item => item.end));
        designerIndex = overlays.length;
        overlays.push({ text: '', start, end: start + 2 });
        state.plan = null;
      } else {
        const removed = Number(button.dataset.index);
        overlays.splice(removed, 1);
        if (designerIndex >= removed) designerIndex = Math.max(0, designerIndex - 1);
        changed();
      }
      renderEdit();
      if (action === 'add-overlay') document.querySelectorAll('[data-overlay="text"]')[overlays.length - 1]?.focus();
      return;
    }
    if (action === 'motion-preview') { updateStylePreview(true); return; }
    if (action === 'plan') { await previewPlan(); return; }
    if (action === 'render') { await generate(); return; }
    if (action === 'rename-version' || action === 'delete-version') {
      const projectId = state.project.id;
      const job = state.project.jobs.find(item => item.id === button.dataset.id);
      const label = job.name || 'Version '+job.version;
      let options;
      if (action === 'rename-version') {
        const name = prompt('Name this version (1–80 characters)',label);
        if (name === null) return;
        options = {method:'PATCH',body:JSON.stringify({name})};
      } else {
        if (!confirm('Permanently delete “'+label+'” and its render files? Your project and source uploads stay available.')) return;
        options = {method:'DELETE'};
      }
      const result = await api('/api/projects/'+projectId+'/jobs/'+job.id,options);
      if (state.project?.id===projectId) {
        state.project.jobs=result.jobs;
        renderReview(true);
      }
      await refreshProjects(); return;
    }
    if (action === 'version') { state.jobId = button.dataset.id; renderReview(true); return; }
    if (action === 'cancel-render') { await api(`/api/projects/${state.project.id}/jobs/${button.dataset.id}/cancel`, { method: 'POST' }); notify('Cancellation requested.'); return; }
    if (action === 'preview') { const a = state.project.assets.find(a => a.id === button.dataset.id); $('#source-name').textContent = a.name; $('#source-video').classList.toggle('mirrored',Boolean(button.closest('article')?.querySelector('[data-flip]')?.checked)); $('#source-video').src = assetURL(a.id)+'?preview'; $('#source-dialog').showModal(); return; }
    if (action === 'note') { state.project.settings.instructions = `${state.project.settings.instructions}${state.project.settings.instructions ? '\n' : ''}${button.dataset.note}.`; changed(); renderEdit(); return; }
    const clips = state.project.clips, index = Number(button.dataset.index);
    if (action === 'remove') clips.splice(index, 1);
    else if (action === 'up' && index > 0) [clips[index - 1], clips[index]] = [clips[index], clips[index - 1]];
    else if (action === 'down' && index < clips.length - 1) [clips[index + 1], clips[index]] = [clips[index], clips[index + 1]];
    else if (action === 'restore') { const a = state.project.assets.find(a => a.id === button.dataset.id); if (clips.length >= 40) throw new Error('The sequence already has 40 clips.'); clips.push({ assetId: a.id, inSeconds: 0, outSeconds: a.duration }); }
    else return;
    changed(); renderFootage();
  } catch (error) { notify(error.message, true); }
});
$('#main').addEventListener('toggle', e => {
  const panel = e.target;
  if (!panel.matches('.overlay-designer') || !panel.isConnected) return;
  if (panel.open) { designerIndex = Number(panel.dataset.index); updateStylePreview(); }
  else if (!document.querySelector('.overlay-designer[open]')) { designerIndex = -1; clearStylePreview(); }
}, true);
$('#main').addEventListener('input', e => {
  if (state.busy) return;
  const {flip,index} = e.target.dataset;
  if (flip) {
    const placement = flip === 'clip' ? state.project.clips[index] : state.project.settings.broll[index];
    placement.flipHorizontal = e.target.checked;
    e.target.closest('article').querySelector('img').classList.toggle('mirrored',placement.flipHorizontal);
    changed();
    return;
  }
  const { quick, cut, word } = e.target.dataset;
  const i = state.project.interview;
  if (quick || cut || word !== undefined) {
    if (word !== undefined) {
      if (!e.target.value.trim()) return;
      i.words[Number(word)].text = e.target.value;
    } else if (quick) {
      i[quick] = e.target.type === 'checkbox' ? e.target.checked : quick === 'threshold' ? Number(e.target.value) : e.target.value;
    } else {
      if (e.target.checked) {
        if (!(cut.startsWith('word-') ? i.fillers : i.pauses)) {
          e.target.checked = false;
          notify('Enable this type of cut above before selecting individual cuts.'); return;
        }
        i.kept = i.kept.filter(k=>k!==cut);
      } else i.kept.push(cut);
    }
    changed();
    if (cut || ['fillers','pauses','threshold','captions'].includes(quick)) {
      const top = $('.street-list')?.scrollTop;
      renderFootage();
      if (top && $('.street-list')) $('.street-list').scrollTop = top;
    }
    return;
  }
  const field = e.target.dataset.broll;
  if (field && !state.busy) {
    const settings = state.project.settings;
    const cut = settings.broll[Number(e.target.dataset.index)];
    if (field === 'schedule') settings.brollEvery = e.target.value === 'interval' ? 10 : 0;
    else if (field === 'mode') cut.start = e.target.value === 'manual' ? 0 : null;
    else cut[field] = Number(e.target.value);
    changed();
    if (field === 'schedule' || field === 'mode') renderFootage();
    return;
  }
  const setting = e.target.dataset.design;
  if (setting && !state.busy) {
    const item = state.project.settings.overlays[Number(e.target.dataset.index)];
    const design = item.design ??= { template: 'auto' };
    if (e.target.value === '') delete design[setting];
    else design[setting] = setting === 'size' ? Number(e.target.value) : e.target.value;
    if (setting === 'background') e.target.closest('.design-fields').querySelector('.custom-tint').hidden = design.background !== 'custom';
    changed(); updateStylePreview(); return;
  }
  const overlayField = e.target.dataset.overlay;
  if (overlayField && !state.busy) {
    const overlay = state.project.settings.overlays[Number(e.target.dataset.index)];
    overlay[overlayField] = overlayField === 'text' ? e.target.value : Number(e.target.value);
    if (Number(e.target.dataset.index) === designerIndex) updateStylePreview();
    changed();
    return;
  }
  const key = e.target.dataset.setting; if (!key || state.busy) return;
  let value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (e.target.type === 'number' || e.target.type === 'range') value = Number(value);
  if (key === 'brollEvery' && !value) value = null; // Zero is reserved for spread mode.
  if (e.target.dataset.volume) { value /= 100; const out = $(`#${key}-out`); if (out) out.value = `${Math.round(value * 100)}%`; }
  if (key.endsWith('AssetId') && !value) value = null;
  if(key==='aspect' && state.project.settings.layout) state.project.settings.layout.custom=null;
  state.project.settings[key] = value; changed();
  if (key === 'aspect' || key === 'quality') updateStylePreview();
  if (key.endsWith('AssetId') && state.step === 1) renderSound();
});
$('#main').addEventListener('change', e => {
  if (e.target.id === 'street-file') {
    if (e.target.files.length) street('load',null,e.target.files[0]).catch(err=>notify(err.message,true));
    return;
  }
  if (e.target.dataset.word !== undefined) {
    const n = e.target.dataset.word;
    if (!e.target.value.trim()) e.target.value = state.project.interview.words[Number(n)].text;
    const next = document.createElement('template');
    next.innerHTML = interviewPanel(state.project,escape);
    for (const selector of ['.street-results strong','.cut-choices']) {
      const update = next.content.querySelector(selector);
      if (update) $(selector).replaceWith(update);
    }
    return;
  }
  if (e.target.type === 'file') { upload([...e.target.files], e.target.dataset.role).catch(error => { setBusy(false); notify(error.message, true); }); return; }
  if (e.target.dataset.trim) { state.project.clips[Number(e.target.dataset.index)][e.target.dataset.trim] = Number(e.target.value); changed(); if (state.project.interview?.enabled) renderFootage(); }
});
$('#main').addEventListener('dragstart', e => { const clip = e.target.closest('.clip'); if (clip && !state.busy) { e.dataTransfer.setData('text/x-clip-index', clip.dataset.index); clip.classList.add('dragging'); } });
$('#main').addEventListener('dragend', e => e.target.closest('.clip')?.classList.remove('dragging'));
$('#main').addEventListener('dragover', e => { if (e.target.closest('#video-drop, .clip-list')) { e.preventDefault(); e.target.closest('#video-drop')?.classList.add('dragover'); } });
$('#main').addEventListener('dragleave', e => e.target.closest('#video-drop')?.classList.remove('dragover'));
$('#main').addEventListener('drop', e => {
  const zone = e.target.closest('#video-drop'), row = e.target.closest('.clip');
  if (zone) { e.preventDefault(); zone.classList.remove('dragover'); upload([...e.dataTransfer.files], 'video').catch(error => notify(error.message, true)); }
  else if (row && !state.busy) { e.preventDefault(); const raw = e.dataTransfer.getData('text/x-clip-index'); if (!/^\d+$/.test(raw)) return; const from = Number(raw), to = Number(row.dataset.index); if (from >= state.project.clips.length) return; const [clip] = state.project.clips.splice(from, 1); state.project.clips.splice(to, 0, clip); changed(); renderFootage(); }
});
window.addEventListener('beforeunload', e => { if (state.dirty || state.busy) { e.preventDefault(); e.returnValue = ''; } });
setInterval(async () => {
  if (!state.project || polling || state.busy || !state.project.jobs.some(j => ['running', 'queued'].includes(j.status))) return;
  polling = true; const id = state.project.id;
  try { const p = await api(`/api/projects/${id}`); if (state.project?.id === id) { state.project.jobs = p.jobs; renderReview(); } }
  catch {} finally { polling = false; }
}, 1500);

const rapid=rapidControls({api,esc:escape,state,saveNow,setBusy,notify,refreshProjects,render});
async function boot() {
  const status = await api('/api/status'); Object.assign(state, { token: status.token, tools: status.tools, maxUploadBytes: status.maxUploadBytes });
  if (!status.tools.ffmpeg.ok || !status.tools.ffprobe.ok) { $('#system-notice').hidden = false; $('#system-notice').textContent = 'Rendering needs FFmpeg and ffprobe. On your Mac, run “brew install ffmpeg” in Terminal, then restart this editor. You can still create projects and adjust settings.'; }
  await rapid.load().catch(e=>notify(e.message,true));
  await refreshProjects(); const id = new URLSearchParams(location.search).get('project') || localStorage.getItem('mrbizntech-project');
  if (id && state.projects.some(p => p.id === id)) {
    const initialStep=new URLSearchParams(location.search).get('step');
    await openProject(id);
    if(initialStep==='5'){state.step=5;render();}
  }else render();
}
boot().catch(error => { $('#main').innerHTML = `<div class="panel"><h2>The workspace could not load.</h2><p class="error-text">${escape(error.message)}</p><p class="muted">Check the editor terminal, then refresh this page.</p></div>`; });
