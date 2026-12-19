import {roles as logoRoles} from './brand-layers.mjs';
import {productionViews} from './production-ui.js';
import {studioPresets} from './caption-studio.mjs';
import { logoBytes,backgroundBytes } from './logo.js';
import { newEpisode, newKit, resolveBrand, formats, styles, names, palette, parseCaptions,
  motions, easings, positions, compileScenes } from './series.mjs';
import { newSeriesIntro } from './series-intro.mjs';
import { textZones } from './text-layout.mjs';
import { drawCaptions } from './captions.mjs';
import { drawStudio } from './series-draw.mjs';
import { fonts } from './overlay-design.mjs';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const dictionary = items => Object.fromEntries(items.map(i => [i,i]));
const options = (choices, selected) => Object.entries(choices).map(([k,v]) =>
  `<option value="${esc(k)}" ${String(selected) === k ? 'selected' : ''}>${esc(v.label ?? v)}</option>`).join('');
const list = items => Object.fromEntries(items.map(i => [i.id,i.name]));
const choose = (action, items, selected, label) => `<label>${label}<select aria-label="${esc(label)}" data-choose="${action}">${options(items, selected)}</select></label>`;
const button = (action, label, id = '', cls = '') => `<button class="${cls}" data-act="${action}" data-id="${esc(id)}">${label}</button>`;
const upload = (type,label,accept,multiple = false) => `<label class="upload">${label}<input type="file" data-file="${type}" accept="${accept}" ${multiple?'multiple':''}></label>`;
const libraryURL = id => '/api/series/assets/'+id;
const notice = (message, error = false) => {
  $('#notice').textContent = message;
  $('#notice').className = error ? 'error' : '';
};
let token, data, projects, campaign, kit, project, episode, tab = 'Campaign', kind = 'intro';
let dirty = false, busy = false, animation, fields = [], previewVersion = 0;
const view = { aspect: 'vertical', guides: true };
let referenceURL;
const selected = new Set(), images = new Map();
const kitFor = () => data.kits.find(k => k.id === campaign.kitId);
const episodes = () => projects.filter(p => p.episode?.campaignId === campaign.id).sort((a,b) => a.episode.number-b.episode.number);
const api = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
  const response = await fetch('/api/'+path, { method, headers: { 'x-editor-token': token || '' },
    body: body instanceof Blob ? body : JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
};
async function refresh() {
  data = await api('series');
  projects = (await api('projects')).projects;
}
function resetCampaign(id) {
  campaign = structuredClone(data.campaigns.find(c => c.id === id) || data.campaigns[0]);
  kit = structuredClone(kitFor());
  project = episode = null;
  dirty = false; selected.clear(); tab = 'Campaign';
}
function bind(o, key, label, type = 'text', cls = '') {
  const value = o[key] ?? '', id = fields.push({ o, key, type })-1;
  let control;
  if (type === 'area') control = `<textarea data-bind="${id}">${esc(value)}</textarea>`;
  else if (typeof type === 'object') control = `<select aria-label="${esc(label)}" data-bind="${id}">${options(type, value)}</select>`;
  else control = `<input data-bind="${id}" type="${type}" ${type === 'checkbox' ? (value ? 'checked' : '') : 'value="'+esc(value)+'"'} ${type === 'number' ? 'step="any"' : ''}>`;
  return type === 'checkbox' ? `<label class="check">${control}${label}</label>` : `<label class="${cls}">${label}${control}</label>`;
}
const num = (o,k,l) => bind(o,k,l,'number');
const toggle = (o,k,l) => bind(o,k,l,'checkbox');
const grid = (...items) => '<div class="grid">'+items.join('')+'</div>';
const saveButton = () => button('save', 'Save '+({ Campaign:'campaign', 'Brand kit':'kit', Episode:'episode' }[tab]), '', 'primary')+
  ' '+button('discard','Discard changes');
const asset = id => data.assets.find(a => a.id === id);
const assetList = type => data.assets.filter(a => a.type === type);
const status = j => !j ? 'Ready to edit' : j.status === 'running' ? j.stage+' · '+Math.round(j.progress*100)+'%' : j.status;

function queuePanel(queue) {
  const items = episodes();
  return `<section><div class="tools"><h2>${queue?'Render queue':'Episodes'} · ${items.length}</h2>
    <div class="row">${queue ? button('all','Select all')+button('batch','Render selected','','primary') :
      button('episode','＋ New episode','','primary')}</div></div>
    ${queue ? '<p>Each render freezes the current edit and kit. Retry uses your latest saved changes. Jobs run one at a time.</p>' :
      choose('attach', {'':'Choose an existing project…', ...list(projects.filter(p => !p.episode))}, '', 'Bring a project into this campaign')}
    ${items.map(p => {
      const j = p.latestJob, running = ['running','queued'].includes(j?.status);
      return `<div class="item">
        ${queue ? `<input type="checkbox" aria-label="Select episode ${p.episode.number}" data-pick="${p.id}" ${selected.has(p.id)?'checked':''}>` : ''}
        <div class="grow"><div class="eyebrow">EP ${p.episode.number} · ${p.clips} clips</div><strong>${esc(p.episode.title)}</strong>
        <p>${esc(status(j))}</p>${running?`<progress max="1" value="${j.progress}"></progress>`:''}
        ${j?.error?`<p class="error">${esc(j.error)}</p>`:''}</div>
        ${button('episode','Episode settings',p.id)}<a href="/?project=${p.id}">Editor ↗</a><a href="/smart?project=${p.id}">Hook variations ↗</a>
        ${running ? button('cancel','Cancel',p.id) : button('render',j?.status === 'failed'?'Retry':'Render',p.id)}
        ${j?.status === 'completed' ? `<a href="/api/projects/${p.id}/jobs/${j.id}/video?download">${j.output?.extension==='mov'?'MOV':'MP4'} ↓</a>` : ''}
        <a href="/api/projects/${p.id}/thumbnail" download="episode-${p.episode.number}.png">Thumbnail ↓</a></div>`;
    }).join('') || '<p>Add your first episode to begin. Each episode has its own footage, sound, captions and delivery settings.</p>'}
  </section>`;
}
const productionUI=productionViews({bind,button,choose,grid,esc,upload,list});
let coverGuides=true,importEpisodeCues=false,saveTimer,editRevision=0,autosaving=Promise.resolve();
function campaignPage() {
  return `<section><div class="tools"><h2>Campaign settings</h2>${button('new-campaign','＋ New campaign')}</div>
    ${grid(bind(campaign,'name','Campaign name'),bind(campaign,'credit','Collaboration credit'),bind(campaign,'kitId','Brand kit',list(data.kits)))}
    ${productionUI.series(campaign,data)}${saveButton()}</section>${campaign.id ? queuePanel(false):''}`;
}
function library(type, label) {
  const logo = type === 'logos';
  return `<details><summary>${label} · ${kit[type].length} selected</summary>
    <p>${logo?'First logo is the watermark. The intro uses the first four. SVG is rasterized locally.':type === 'music'?'Tracks play in the order listed.':'Choose these sounds when placing effects in an episode.'}</p>
    ${upload(type, 'Upload '+label, logo?'.png,.webp,.svg':'.mp3,.wav,.m4a,.aac,.flac,.ogg',true)}
    ${kit[type].map((id,i) => `<div class="item"><strong>${i+1}. ${esc(asset(id).name)}</strong>${logo?bind(kit.logoRoles??={},id,'Logo role',dictionary(logoRoles)):''}${i?button('earlier','Move up',type+':'+i):''}${button('remove-asset','Remove',type+':'+i)}</div>`).join('')}
    <div class="library">${assetList(type).map(a => `<article>${logo?`<img src="${libraryURL(a.id)}" alt="">`:`<audio controls preload="none" src="${libraryURL(a.id)}"></audio>`}
      <p>${esc(a.name)}</p>${!kit[type].includes(a.id) || type==='music'?button('use','＋ Use',a.id):'<small>In kit</small>'}</article>`).join('')}</div></details>`;
}
const properties = {
  ...Object.fromEntries(Object.keys(palette).map(k => [k,[k[0].toUpperCase()+k.slice(1),'color']])),
  primary: ['Primary font', fonts], secondary: ['Secondary font',fonts], caption: ['Caption font',fonts],
  watermark: ['Watermark position', dictionary(['off',...positions])], markSize: ['Watermark scale (0.05–0.4)','number'],
  markOpacity: ['Watermark opacity (0–1)','number'], transition: ['Join transition',dictionary(['cut','fade','dissolve','wipeleft','slideleft'])],
  transitionSeconds: ['Join length (0.1–2 s)','number'],
};
function kitPage() {
  return `<section>
    <div class="tools">${choose('kit',list(data.kits),kit.id,'Manage kits')}
    <div class="row">${button('new-kit','New kit')}${button('duplicate','Duplicate')}${upload('import','Import JSON','.json')}${button('export','Export JSON')}</div></div>
    ${bind(kit,'name','Kit name')}${grid(...Object.entries(properties).map(([k,args])=>bind(kit,k,...args)))}
    <p>Assign saved kits on the Campaign tab. JSON stores references to your local library.</p>
    ${saveButton()}</section>
    ${productionUI.brand(kit,data)}${library('logos','Logos')}${library('music','Music')}${library('sounds','Sound effects')}
    ${templatesPanel(kit, false)}`;
}
function introControls(t) {
  const c = t.seriesIntro;
  return choose('intro-layout', {classic:'Series logo',stack:'Branded series intro'},c?'stack':'classic','Intro layout')
    + (c ? grid(toggle(c,'badge','Show episode badge'),bind(c,'prefix','Badge label'),
      num(c,'total','Episodes in series (0 hides total)'),toggle(c,'speaker','Show speaker and role'),
      num(c,'speakerY','Speaker position (% down safe area, 40–90)'),toggle(c,'footer','Show website / CTA'),
      bind(c,'website','Website or CTA · blank uses episode CTA'),bind(c,'align','Stack alignment',dictionary(['left','center','right'])),
      num(c,'width','Stack width (% of safe area, 50–100)')) : '');
}
function templatesPanel(b, local) {
  const t = b.templates[kind], inherited = local && !episode.templates[kind];
  const stacked = kind === 'intro' && t.seriesIntro;
  const fields = [
    toggle(t,'enabled','Include in export'), ...(stacked ? [] : [bind(t,'position','Default position',dictionary(positions)),
    bind(t.anchors,view.aspect,'Position for '+formats[view.aspect],{'':'Default',...dictionary(positions)})]),
    num(t,'size','Type scale (0.25–2)'), num(t,'opacity','Opacity (0–1)'),
    bind(t,'font','Type family',{'':'Brand font', ...fonts}),
    bind(t,'motion','Animation',{'':'Editing style', ...dictionary(motions)}),
    num(t,'speed','Animation length (s)'),bind(t,'easing','Easing',dictionary(easings)),
  ];
  if (kind !== 'captions') fields.push(num(t,'start',kind === 'outro'?'Gap before end (s)':kind === 'transition'?'Delay from join (s)':'Start (s)'),num(t,'duration','Length (s)'));
  return `<div class="columns"><section><div class="eyebrow">${local?'Episode motion':'Reusable motion'}</div>
    ${choose('kind', names, kind, 'Template')}
    ${local ? button('template',inherited?'Override for this episode':'Restore kit template') : ''}
    <fieldset ${inherited?'disabled':''}>${kind === 'intro'?introControls(t):''}${kind === 'captions'?'<p>Text and timing come from the speech segments.</p>':bind(t,'text','Custom text · leave blank for metadata')}
    ${grid(...fields,bind(t,'color','Text hex · blank for brand'),bind(t,'background','Background hex · blank for brand'))}</fieldset>
    ${saveButton()}</section>
    <section class="preview"><div class="tools"><h2>Motion preview</h2>${button('play','Replay ↻')}</div>
    <canvas id="preview" aria-label="Animated brand sample"></canvas>
    ${grid(choose('aspect', formats,view.aspect,'Preview frame'),toggle(view,'guides','Safe zone'))}
    ${stacked ? upload('intro-frame','Preview over a footage still','.png,.jpg,.jpeg,.webp') : ''}
    ${stacked && view.aspect === 'vertical' ? '<p>Instagram composition guide · dashed lines show a centered 4:5 crop, amber marks the eye line, and orange reserves the right controls. These are approximate.</p>' : ''}
    <p>Missing text uses examples here. The export uses saved text only. Guides stay out of the export.</p></section></div>`;
}

function episodePage() {
  const e = episode, s = project.settings, b = resolveBrand(kitFor(),e);
  const cuts = Object.fromEntries((s.broll ?? []).map((cut,i) => [i, (i+1)+'. '+project.assets.find(a=>a.id===cut.assetId)?.name]));
  const sounds = list(b.sounds.map(asset));
  return `<section><div class="tools"><h2>Episode settings</h2><div class="row">${saveButton()}${button('open','Save & edit footage ↗')}</div></div>
    ${grid(num(e,'number','Episode number'),bind(e,'title','Episode title'),bind(e,'style','Editing style',dictionary(Object.keys(styles))))}
    ${grid(bind(s,'aspect','Export preset',formats),bind(s,'quality','Resolution',{draft:'Draft',final:'Full HD'}),bind(e,'cta','Closing call to action'))}
    <p>Styles set accent and motion. Founder uses red with a rise, Impact uses orange with a fade, Technology uses gold with a slide and Visionary uses gold with a zoom.</p>
    <p>Choose footage, B-roll, audio levels, fades, ducking and custom text in the editor. Studio templates overlay the finished timeline.</p>
    ${grid(toggle(e,'useMusic','Use kit music when available'),toggle(e,'useTransition','Use kit join transition'),toggle(e,'normalize','Normalize speech before mixing'))}
    <p>Turn off kit music or transitions to use your editor choices.</p></section>
    <details><summary>Story, research & partners</summary>
      ${grid(bind(e,'topic','Video topic'),bind(e,'hook','Opening hook'),bind(e,'takeaway','Secondary takeaway'),bind(e,'notes','Editing notes','area'))}
      ${grid(bind(e,'speaker','Speaker'),bind(e,'role','Role / affiliation'),bind(e,'quote','Signature quote'))}
      ${grid(bind(e,'script','Script','area'),bind(e,'transcript','Transcript notes','area'))}
      ${grid(bind(e,'statistic','Research statistic'),bind(e,'source','Attribution / source'),bind(e,'partner','Partner'),bind(e,'impact','Impact metrics'))}
      <h3>Partner logos</h3><div class="library">${assetList('logos').map(a=>`<article><img src="${libraryURL(a.id)}" alt=""><label class="check"><input type="checkbox" data-partner="${a.id}" ${e.partnerLogos.includes(a.id)?'checked':''}>${esc(a.name)}</label></article>`).join('')||'<p>Upload logos in Brand kit first.</p>'}</div>
    </details>
    <details><summary>Speech segments & dynamic captions · ${e.cues.length}</summary>
      <p>Import replaces these segments. Edit in finished timeline seconds. Enabled dynamic captions replace the editor’s SRT layer.</p>
      <div class="row">${upload('captions','Import SRT / WebVTT','.srt,.vtt')}${button('add-cue','＋ Segment')}</div>
      ${bind(e,'keywords','Highlight words · separate with commas')}
      ${e.cues.map((c,i)=>`<div class="item"><b>${i+1}</b>${num(c,'start','Start (s)')}${num(c,'end','End (s)')}${bind(c,'text','Speech','text','wide')}${button('remove','Remove','cues:'+i)}</div>`).join('')}
    </details>
    <details><summary>Transcript B-roll rules · ${e.rules.length}</summary>
      <p>Add B-roll in Footage. Rules replace the selected placement’s start with a segment or keyword match plus a signed offset. Other automatic and manual placements stay in the editor.</p>
      ${e.rules.map((r,i)=>`<div class="item">${bind(r,'index','Placement',cuts)}${bind(r,'type','Trigger',{keyword:'Keyword',segment:'Segment'})}
        ${bind(r,'keyword','Keyword / phrase')}${num(r,'number','Match or segment #')}${num(r,'offset','Offset (s)')}${button('remove','Remove','rules:'+i)}</div>`).join('')}
      ${button('rule','＋ Placement rule')}</details>
    <details><summary>Sound effects · ${e.effects.length}</summary>
      ${e.effects.map((f,i)=>`<div class="item">${bind(f,'id','Effect',sounds)}${num(f,'start','Start (s)')}${num(f,'volume','Gain (0–2)')}${button('remove','Remove','effects:'+i)}</div>`).join('')}
      ${button('effect','＋ Sound effect')}</details>
    <details><summary>Brand overrides · ${esc(kitFor().name)}</summary>
      <p>Unchecked properties follow the campaign. Switch on only the values you want to change.</p>
      ${grid(...Object.entries(properties).map(([key,args])=>`<div><label class="check"><input type="checkbox" data-override="${key}" ${Object.hasOwn(e.overrides,key)?'checked':''}>Override ${args[0]}</label>
        ${Object.hasOwn(e.overrides,key)?bind(e.overrides,key,...args):`<small>${esc(b[key])}</small>`}</div>`))}
    </details>
    ${templatesPanel(b,true)}`;
}

function render() {
  fields = [];
  cancelAnimationFrame(animation);
  const tabs = ['Campaign','Brand kit',...(episode?['Episode','Production']:[]),'Queue'];
  $('#studio').innerHTML = `<div class="heading"><div><div class="eyebrow">Production workspace</div><h1>${esc(campaign.name)}</h1>
    <p>${esc(campaign.credit)}</p><div class="swatches">${Object.keys(palette).map(k=>`<i data-swatch="${k}"></i>`).join('')}</div></div>
    ${choose('campaign',list(data.campaigns),campaign.id,'Active campaign')}</div>
    <nav>${tabs.map(name=>button('tab',name,name,tab === name?'active':'')).join('')}</nav>
    ${tab === 'Campaign' ? campaignPage() : tab === 'Brand kit' ? kitPage() : tab === 'Episode' ? episodePage() : tab==='Production'?productionUI.episode(project,data,coverGuides):queuePanel(true)}`;
  document.querySelectorAll('[data-swatch]').forEach(el => el.style.backgroundColor = (tab==='Brand kit'?kit:kitFor())[el.dataset.swatch]);
  play(false).catch(report);
}
let fontReady;
async function play(animate) {
  cancelAnimationFrame(animation);
  const version = ++previewVersion;
  const canvas = $('#preview');
  if (!canvas) return;
  const e = tab === 'Episode' ? structuredClone(episode) : newEpisode(campaign.id,1);
  const b = structuredClone(tab === 'Episode' ? resolveBrand(kitFor(),e) : kit);
  const t = b.templates[kind];
  const stacked = kind === 'intro' && t.seriesIntro;
  if (stacked && referenceURL) {
    canvas.style.backgroundImage = 'url('+referenceURL+')';
    canvas.style.backgroundSize = 'cover'; canvas.style.backgroundPosition = 'center';
  }
  fontReady ??= Promise.all(Object.entries({...fonts,arial:{file:'caption-face.ttf'},arialRegular:{file:'caption-regular.ttf'}}).map(async ([key,f])=>{
    const face = await new FontFace('series-'+key, 'url(/fonts/'+f.file+')').load();
    document.fonts.add(face);
  }));
  await fontReady;
  for (const id of [...b.logos.slice(0,4),...e.partnerLogos]) {
    if (images.has(id)) continue;
    const img = new Image(); img.src = libraryURL(id); await img.decode(); images.set(id,img);
  }
  if (version !== previewVersion || !canvas.isConnected) return;
  const examples = { title:'New worlds. Real possibilities.', speaker:'Dennis Campbell', role:'MrBizNTech', statistic:'12 days', source:'Campaign schedule',
    quote:'Imagine your future.', partner:'On Another World', impact:'Community spotlight', cta:'Follow the series' };
  if (!stacked || tab !== 'Episode') {
    for (const [k,v] of Object.entries(examples)) if (!e[k]) e[k] = v;
  }
  const length = Math.max(0.2,Math.min(5,kind === 'captions'?2:t.duration));
  const captions = b.templates.captions;
  const styled = stacked && tab === 'Episode' && project.captionTrack?.enabled && project.captionTrack.cues.length
    ? project.captionTrack : null;
  if (!stacked || tab !== 'Episode') e.cues = [{ start:0, end:length, text:e.cues[0]?.text || 'Real possibilities' }];
  else e.cues = e.cues.map(c=>({...c,start:c.start-t.start,end:c.end-t.start})).filter(c=>c.end>0 && c.start<length);
  b.templates = { [kind]:{ ...t, enabled:true, start:0 } };
  if (stacked && captions.enabled && !styled) b.templates.captions = captions;
  const model = { brand:b, campaign, episode:e };
  model.scenes = compileScenes(model, length, [{}, {timelineStart:0}]);
  [canvas.width, canvas.height] = { vertical:[540,960], landscape:[960,540], portrait:[544,680], square:[540,540] }[view.aspect];
  const zones = stacked ? textZones(canvas.width,canvas.height,view.aspect,styled ? {
    ...styled,cues:styled.cues.map(c=>({...c,start:c.start-t.start,end:c.end-t.start}))
  } : null,model) : undefined;
  const start = performance.now();
  function frame(now) {
    const time = animate ? (now-start)/1000 : length/2;
    const at = time>=length?length/2:time, ctx = canvas.getContext('2d');
    drawStudio(ctx, model, view.aspect, at, images, view.guides, zones);
    if (styled) drawCaptions(ctx,styled,view.aspect,at+t.start,null);
    if (animate && time < length) animation = requestAnimationFrame(frame);
  }
  frame(start);
}
function report(error) { notice(error.message, true); }
function modified(){
  dirty=true;editRevision++;notice('Unsaved changes');clearTimeout(saveTimer);
  if((tab==='Campaign'&&campaign.id)||(tab==='Brand kit'&&kit.id)||(['Production','Episode'].includes(tab)&&project?.id))
    saveTimer=setTimeout(()=>{autosaving=autosaving.then(autosave).catch(report);},1000);
}
async function autosave(){
  if(busy||!dirty)return;
  const revision=editRevision;
  if(tab==='Production'&&project.production){
    const v=project.production;
    const saved=await api('projects/'+project.id+'/production',{op:'save',revision:v.revision??0,cover:v.cover,intro:project.settings.introCard,outro:project.settings.endCard,filename:v.filename,formats:v.exports});
    v.revision=saved.production.revision;project.productionUndo=saved.productionUndo;project.updatedAt=saved.updatedAt;
  }else if(tab==='Episode'&&project?.id&&project.episode){
    const saved=await api('projects/'+project.id,{episode,name:episode.title,importEpisodeCues,episodeDelivery:{aspect:project.settings.aspect,quality:project.settings.quality}},'PATCH');
    if(revision===editRevision){importEpisodeCues=false;project.production=saved.production;}
  }else if(tab==='Brand kit'&&kit.id){
    const saved=await api('series/kits',kit);kit.revision=saved.revision;await refresh();
  }else if(tab==='Campaign'&&campaign.id){
    const saved=await api('series/campaigns',campaign);campaign.revision=saved.revision;await refresh();
  }else return;
  if(revision===editRevision){dirty=false;notice('Saved locally');}
}
async function openEpisode(id) {
  project = id ? await api('projects/'+id) : { settings: { aspect:'vertical', quality:'draft' }, assets:[] };
  const number = Math.max(0,...episodes().map(p=>p.episode.number))+1;
  episode = project.episode || newEpisode(campaign.id, number);
  if (!project.episode) episode.title = project.name || 'Day '+number;
  view.aspect = project.settings.aspect;
  tab = 'Episode'; dirty = !project.episode;
}
async function productionOp(input){
  project=await api('projects/'+project.id+'/production',input);episode=project.episode;
}
async function save() {
  clearTimeout(saveTimer);
  if(tab==='Production'&&project.production){
    const v=project.production;
    await productionOp({op:'save',revision:v.revision??0,cover:v.cover,intro:project.settings.introCard,outro:project.settings.endCard,filename:v.filename,formats:v.exports});
  } else if (tab === 'Campaign') {
    const saved = await api('series/campaigns',campaign);
    await refresh(); resetCampaign(saved.id);
  } else if (tab === 'Brand kit') {
    kit = await api('series/kits',kit);
    await refresh();
  } else if (tab === 'Episode') {
    const { aspect, quality } = project.settings;
    const newProject=!project.id;
    if (!project.id) project = await api('projects',{ name:episode.title });
    project = await api('projects/'+project.id, { name:episode.title, episode, applySeriesDefaults:newProject, importEpisodeCues, episodeDelivery:{aspect,quality} },'PATCH');
    importEpisodeCues=false;episode = project.episode;
    history.replaceState(null,'','/studio?project='+project.id);
    await refresh();
  }
  dirty = false; notice('Saved locally');
}
async function enqueue(ids) {
  const results = await api('series/batch',{ids});
  const errors = results.filter(r=>r.error);
  selected.clear(); tab = 'Queue'; await refresh();
  notice(errors.length ? errors.map(r=>r.error).join(' · ') : 'Added to render queue', !!errors.length);
}

async function files(type, items) {
  if (type === 'import') {
    if (dirty) await save();
    const input = JSON.parse(await items[0].text());
    if (![1,2].includes(input.version) || !input.kit) throw new Error('Select a Series Studio v1 kit.');
    kit = await api('series/kits',{...input.kit, id:undefined});
    await refresh(); dirty = false; notice('Imported a new kit'); return;
  }
  if (type === 'captions') {
    const cues = parseCaptions(await items[0].text());
    episode.cues = cues;importEpisodeCues=true;
    if (!episode.transcript) episode.transcript = cues.map(c=>c.text).join('\n');
  } else {
    for (const file of items) {
      const a = await api('series/assets?'+new URLSearchParams({name:file.name,type}),type==='logos'?await logoBytes(file):type==='backgrounds'?await backgroundBytes(file):file);
      data.assets.push(a);
      if(type==='backgrounds'){if(kit.production)kit.production.outroBackground=a.id;}else kit[type].push(a.id);
      modified();
    }
  }
  modified();
}
async function action(act,id) {
  if(act==='update-preset'){
    const s=data.presets.find(x=>x.id===campaign.presetId);
    await api('series/presets',{...s,...campaign.defaults});await refresh();notice('Updated reusable preset');return;
  }
  if(act==='auto-motion'){if(dirty)await save();await productionOp({op:'motion'});notice('Zooms added. Review them in the camera motion editor.');return;}
  if(act==='enable-prefs'){kit.production=structuredClone(data.kits.find(k=>k.production).production);for(const k of Object.keys(kit.production.variants))kit.production.variants[k]='';kit.production.introBackground=kit.production.outroBackground='';modified();return;}
  if(act==='copy-preset'||act==='snapshot-preset'){
    const name=prompt('Name this reusable production preset');if(!name?.trim())return;
    if(dirty)await save();
    if(act==='snapshot-preset')await api('projects/'+project.id+'/production',{op:'preset',name});
    else {const old=data.presets.find(s=>s.id===campaign.presetId);const saved=await api('series/presets',{...old,...campaign.defaults,name,id:undefined});campaign.presetId=saved.id;modified();}
    await refresh();notice('Preset saved');return;
  }
  if(act==='cover-guides'){if(dirty)await save();coverGuides=!coverGuides;return;}
  if(act==='apply-production'){
    if(project.production&&!confirm('Apply the current series layout, typography and card defaults to this episode? You can undo this change.'))return;
    if(dirty)await save();await productionOp({op:'apply'});notice('Applied series defaults');return;
  }
  if(act==='undo-production'||act==='redo-production'){if(dirty)await save();await productionOp({op:act.split('-')[0]});return;}
  if(['delivery','retry-format','cancel-format','reload-jobs'].includes(act)){
    if(dirty)await save();
    if(act==='delivery'||act==='retry-format')await productionOp({op:'batch',formats:act==='delivery'?project.production.exports:[id],filename:project.production.filename});
    if(act==='cancel-format')await api('projects/'+project.id+'/jobs/'+id+'/cancel',{});
    project=await api('projects/'+project.id);episode=project.episode;return;
  }
  if (act === 'discard') {
    dirty = false;
    location.reload();
    return;
  }
  if (act === 'save') return save();
  if (act === 'open') { await save(); location.href = '/?project='+project.id; return; }
  if (act === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version:kit.production?2:1,kit },null,2)],{type:'application/json'}));
    const a = document.createElement('a');
    a.download = 'brand-kit.json'; a.href = url; a.click(); setTimeout(()=>URL.revokeObjectURL(url),10000); return;
  }
  if (act === 'tab' && id === tab) return;
  if (['tab','episode','new-campaign','new-kit','render','cancel'].includes(act) && dirty) await save();
  switch (act) {
    case 'tab':
      tab = id;
      if (id === 'Brand kit') kit = structuredClone(kitFor());
      if(id==='Production'&&project?.id){project=await api('projects/'+project.id);episode=project.episode;}
      if (id === 'Episode' && project?.id) await openEpisode(project.id);
      if (id === 'Queue' || id === 'Campaign') await refresh();
      return;
    case 'new-campaign': campaign = { name:'New campaign', credit:'', kitId:campaign.kitId }; break;
    case 'new-kit': kit = { ...newKit(), name:'New brand kit' }; break;
    case 'duplicate': kit = { ...structuredClone(kit), id:undefined, name:kit.name+' copy' }; break;
    case 'episode': await openEpisode(id); return;
    case 'all': for (const p of episodes()) selected.add(p.id); return;
    case 'batch': return enqueue([...selected]);
    case 'render': return enqueue([id]);
    case 'cancel': await api('projects/'+id+'/jobs/'+projects.find(p=>p.id===id).latestJob.id+'/cancel',{}); await refresh(); return;
    case 'use': kit[asset(id).type].push(id); break;
    case 'earlier':
    case 'remove-asset':
    case 'remove': {
      const [key,n] = id.split(':'), arr = (act === 'remove'?episode:kit)[key];
      if (act === 'earlier') [arr[n-1],arr[n]] = [arr[n],arr[n-1]];
      else {const [removed]=arr.splice(Number(n),1);if(act==='remove-asset'&&key==='logos'&&!arr.includes(removed)&&kit.logoRoles)delete kit.logoRoles[removed];}
      break;
    }
    case 'template':
      if (episode.templates[kind]) delete episode.templates[kind];
      else episode.templates[kind] = structuredClone(kitFor().templates[kind]);
      break;
    case 'add-cue': {
      const start = episode.cues.at(-1)?.end || 0;
      episode.cues.push({start, end:start+2, text:''}); break;
    }
    case 'rule': {
      const cuts = project.settings.broll || [];
      const index = cuts.findIndex((_,i)=>!episode.rules.some(r=>r.index===i));
      if (index < 0) throw new Error('Add a B-roll placement in Footage first.');
      episode.rules.push({ index, assetId:cuts[index].assetId, type:'segment', number:1, keyword:'', offset:0 }); break;
    }
    case 'effect': {
      const sound = resolveBrand(kitFor(),episode).sounds[0];
      if (!sound) throw new Error('Add a sound effect to the active kit first.');
      episode.effects.push({ id:sound, start:0, volume:0.5 }); break;
    }
  }
  modified();
}
async function perform(fn) {
  if (busy) return;
  busy = true;
  const open = [...document.querySelectorAll('details')].map(d=>d.open);
  const previous = tab, previousProject = project?.id, scrollY = window.scrollY;
  $('#studio').inert = true;
  try {
    clearTimeout(saveTimer);await autosaving;await fn();
    render();
    if (tab === previous) {
      document.querySelectorAll('details').forEach((d,i)=>{ d.open = !!open[i]; });
      if (tab === 'Episode' && project?.id === previousProject) window.scrollTo(0,scrollY);
    }
    else window.scrollTo(0,0);
  } catch (error) { report(error); }
  finally { busy = false; $('#studio').inert = false; }
}
$('#studio').addEventListener('click', event => {
  const b = event.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'play') play(true).catch(report);
  else perform(()=>action(b.dataset.act,b.dataset.id));
});
$('#studio').addEventListener('input', ({target:el}) => {
  if (el.dataset.bind === undefined) return;
  const {o,key,type} = fields[Number(el.dataset.bind)];
  if (key === 'index') {
    o.index = Number(el.value);
    o.assetId = project.settings.broll[o.index].assetId;
  } else if (el.value === '' && Object.hasOwn(formats,key)) delete o[key];
  else if(tab==='Production' && o===project.production?.cover && type==='number' && el.value==='' && key!=='frame')o[key]=null;
  else o[key] = type === 'checkbox'?el.checked:type === 'number'?Number(el.value):el.value;
  if (o !== view) modified();
  if (key === 'aspect') { view.aspect = el.value; render(); }
  play(false).catch(report);
});
$('#studio').addEventListener('change', ({target:el}) => {
  const {choose, file, pick, partner, override} = el.dataset;
  if(el.dataset.deliveryFormat||el.dataset.kitFormat){
    const list=el.dataset.kitFormat?kit.production.formats:project.production.exports,key=el.dataset.kitFormat||el.dataset.deliveryFormat;
    if(el.checked)list.push(key);else list.splice(list.indexOf(key),1);modified();return;
  }
  if (pick) { if (el.checked) selected.add(pick); else selected.delete(pick); return; }
  if (partner) {
    episode.partnerLogos = el.checked ? [...episode.partnerLogos,partner] : episode.partnerLogos.filter(id=>id!==partner);
    modified(); play(false).catch(report); return;
  }
  if (override) {
    if (el.checked) episode.overrides[override] = kitFor()[override];
    else delete episode.overrides[override];
    modified(); perform(async()=>{}); return;
  }
  if (file === 'intro-frame' && el.files.length) {
    if (referenceURL) URL.revokeObjectURL(referenceURL);
    referenceURL = URL.createObjectURL(el.files[0]);
    play(false).catch(report); return;
  }
  if (file && el.files.length) perform(()=>files(file,[...el.files]));
  if (choose) perform(async()=>{
    if (['campaign','kit','attach'].includes(choose) && dirty) await save();
    if(choose==='variant'){if(dirty)await save();await productionOp({op:'switch',aspect:el.value});}
    if(choose==='series-preset'){
      campaign.presetId=el.value;const s=data.presets.find(p=>p.id===el.value);
      campaign.defaults=s?Object.fromEntries(['seriesLabel','cta','subtitle','zoom','format'].map(k=>[k,s[k]])):{};modified();
    }
    if(choose==='default-captions'){campaign.defaults.captionPreset=el.value;if(el.value)campaign.defaults.captionStyle={...studioPresets[el.value]};else delete campaign.defaults.captionStyle;modified();}
    if(choose==='kit-captions'){kit.production.captionPreset=el.value;kit.production.captionStyle={...studioPresets[el.value]};modified();}
    if(choose==='kit-revision'&&el.value!==''){kit={...structuredClone(data.kitHistory[kit.id][Number(el.value)]),revision:kit.revision};modified();}
    if (choose === 'campaign') resetCampaign(el.value);
    if (choose === 'kit') kit = structuredClone(data.kits.find(k=>k.id===el.value));
    if (choose === 'attach' && el.value) await openEpisode(el.value);
    if (choose === 'intro-layout') {
      const intro = (tab === 'Episode' ? episode.templates : kit.templates).intro;
      if (el.value === 'stack') intro.seriesIntro = newSeriesIntro();
      else delete intro.seriesIntro;
      modified();
    }
    if (choose === 'kind') kind = el.value;
    if (choose === 'aspect') view.aspect = el.value;
  });
});

window.addEventListener('beforeunload', e=>{ if (dirty) { e.preventDefault(); e.returnValue = ''; } });
async function boot() {
  token = (await api('status')).token;
  await refresh();
  const id = new URLSearchParams(location.search).get('project');
  const p = projects.find(p=>p.id===id);
  resetCampaign(p?.episode?.campaignId);
  if (p?.episode) await openEpisode(id);
  render();
  setInterval(async()=>{
    if(tab==='Production' && !busy&&!dirty&&project.jobs.some(j=>['queued','running'].includes(j.status))&&!$('#studio').contains(document.activeElement)){
      const id=project.id;try{const next=await api('projects/'+id);if(tab==='Production'&&project.id===id&&!busy&&!dirty){project=next;episode=next.episode;render();}}catch(error){report(error);}return;
    }
    if (tab !== 'Queue' || busy || !episodes().some(p=>['running','queued'].includes(p.latestJob?.status))) return;
    try {
      const next = (await api('projects')).projects;
      if (tab === 'Queue' && !busy) { projects = next; render(); }
    } catch (error) { report(error); }
  },1600);
}
boot().catch(report);
