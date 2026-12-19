import {variationOptions} from './smart-options.mjs';
import {validatePreferences} from './production-validation.mjs';
import {resolveTopics} from './brand-layers.mjs';
import {roles} from './brand-layers.mjs';
import {brandAssets} from './brand-draw.mjs';
import { cutPlan, survivingWords } from './sections.mjs';
import { validateCaptions } from './captions.mjs';
import { interviewEdit, validateInterview } from './interview.mjs';
import { fonts } from './overlay-design.mjs';
import { checkEvents } from './zoom.mjs';
import { palette, positions, formats, styles, motions, easings, names, resolveBrand, compileScenes, newKit, newEpisode } from './series.mjs';
import { buildPlan } from './plan.mjs';

export function check(valid, message) { if (!valid) throw new Error(message); }
const range = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const string = (s, max) => typeof s === 'string' && s.length <= max;
const color = s => string(s, 7) && /^#[a-f0-9]{6}$/i.test(s);
const font = s => string(s, 32) && Object.hasOwn(fonts, s);
const array = (a, n) => Array.isArray(a) && a.length <= n;
const plain = o => o && Object.getPrototypeOf(o) === Object.prototype;
const ref = (assets, id, type) => assets.some(a => a.id === id && a.type === type);
function validateTemplates(templates, partial) {
  check(plain(templates) && (partial || Object.keys(names).every(k => Object.hasOwn(templates, k))), 'Incomplete motion template set.');
  for (const [key, t] of Object.entries(templates)) {
    check(Object.hasOwn(names, key) && plain(t) && typeof t.enabled === 'boolean' && string(t.text, 400) &&
      range(t.start, 0, 7200) && range(t.duration, 0.1, 7200) && range(t.speed, 0, 5) &&
      range(t.opacity, 0, 1) && range(t.size, 0.25, 2) && positions.includes(t.position) &&
      (t.font === '' || font(t.font)) && (t.color === '' || color(t.color)) && (t.background === '' || color(t.background)) &&
      (t.motion === '' || motions.includes(t.motion)) && easings.includes(t.easing) && plain(t.anchors) &&
      Object.entries(t.anchors).every(([k, v]) => Object.hasOwn(formats, k) && positions.includes(v)),
    'Check timing, position, colors and motion for ' + key + '.');
    if (t.seriesIntro !== undefined) {
      const c = t.seriesIntro;
      check(key === 'intro' && plain(c) && ['badge','speaker','footer'].every(k => typeof c[k] === 'boolean')
        && string(c.prefix,24) && string(c.website,160) && Number.isInteger(c.total) && range(c.total,0,9999)
        && ['left','center','right'].includes(c.align) && range(c.width,50,100) && range(c.speakerY,40,90),
      'Check series intro labels, alignment, series length and placement.');
    }
  }
}
export function validateKit(k, assets) {
  check(plain(k) && string(k.name, 100) && k.name.trim(), 'Give the brand kit a name.');
  check(Object.keys(palette).every(key => color(k[key])), 'Choose six-digit hex colors.');
  check([k.primary, k.secondary, k.caption].every(font), 'Choose bundled fonts.');
  check([...positions, 'off'].includes(k.watermark) && range(k.markSize, 0.05, 0.4) && range(k.markOpacity, 0, 1), 'Invalid watermark.');
  check(['cut','fade','dissolve','wipeleft','slideleft'].includes(k.transition) && range(k.transitionSeconds, 0.1, 2), 'Invalid transition.');
  for (const type of ['logos', 'music', 'sounds']) {
    check(array(k[type], 40) && k[type].every(id => ref(assets, id, type)), 'Missing local ' + type + ' reference. Import assets in this workspace first.');
  }
  const roleMap=k.logoRoles??{};
  check(plain(roleMap)&&Object.keys(roleMap).length<=40&&Object.entries(roleMap).every(([id,role])=>ref(assets,id,'logos')&&roles.includes(role)),'Choose available logos and supported brand roles.');
  validateTemplates(k.templates, false);
  const kit=Object.fromEntries(Object.keys(newKit()).map(key => [key, key==='logoRoles'?roleMap:k[key]]));
  if(k.production)kit.production=validatePreferences(k.production,assets);
  if(k.hookPrefs)kit.hookPrefs=variationOptions(k.hookPrefs);
  return kit;
}

export function validateEpisode(e, store) {
  check(plain(e) && Number.isInteger(e.number) && range(e.number, 1, 9999) && string(e.title, 100) && e.title.trim(), 'Enter an episode number and title.');
  const campaign = store.campaigns.find(c => c.id === e.campaignId);
  const kit = store.kits.find(k => k.id === campaign?.kitId);
  check(kit && string(e.style, 80) && Object.hasOwn(styles, e.style), 'Choose a campaign and editing style.');
  for (const [key, value] of Object.entries(newEpisode(e.campaignId, 1))) {
    if (typeof value === 'string') check(string(e[key], ['script','transcript'].includes(key) ? 200000 : 500), 'Check episode field ' + key);
    if (typeof value === 'boolean') check(typeof e[key] === 'boolean', 'Invalid episode switch.');
  }
  if(e.hookPrefs)variationOptions(e.hookPrefs);
  for(const key of ['topic','hook','takeaway','notes'])check(e[key]===undefined||string(e[key],key==='notes'?8000:400),'Check episode '+key+'.');
  check(plain(e.overrides) && Object.keys(e.overrides).every(k => Object.hasOwn(newKit(), k) && !['templates','name'].includes(k)), 'Invalid brand override.');
  validateTemplates(e.templates, true);
  validateKit(resolveBrand(kit, e), store.assets);
  check(array(e.partnerLogos, 6) && e.partnerLogos.every(id => ref(store.assets, id, 'logos')), 'Select up to 6 partner logos.');
  check(array(e.cues, 3000), 'Use up to 3000 speech segments.');
  for (const [i, cue] of e.cues.entries()) {
    check(range(cue.start, e.cues[i - 1]?.end ?? 0, 7200) && range(cue.end, cue.start + 0.033, 7200)
      && string(cue.text, 500) && cue.text.trim(), 'Check timing and text for caption ' + (i + 1) + '. Keep segments in order without overlaps.');
  }
  check(array(e.effects, 40) && e.effects.every(f => ref(store.assets, f.id, 'sounds') && range(f.start, 0, 7200) && range(f.volume, 0, 2)), 'Check sound effect, start and volume.');
  check(array(e.rules, 40) && e.rules.every(r => Number.isInteger(r.index) && range(r.index, 0, 39) && string(r.assetId, 36) &&
    ['segment','keyword'].includes(r.type) && string(r.keyword, 120) && Number.isInteger(r.number) &&
    range(r.number, 1, 3000) && range(r.offset, -7200, 7200)), 'Check B-roll rule fields.');
  check(new Set(e.rules.map(r => r.index)).size === e.rules.length, 'Use one rule per B-roll placement.');
  return { campaign, brand: resolveBrand(kit, e), episode: e };
}

// Resolve a fresh copy at queue time. Later kit edits never change a queued job.
export function prepare(p, store) {
  const result = prepareTimeline(p, store);
  for(const id of brandAssets(result.plan.settings.branded)){
    const asset=store.assets.find(a=>a.id===id&&a.type==='logos');
    check(asset,'Choose an available branded logo.');
    if(!result.snapshot.assets.some(a=>a.id===id))result.snapshot.assets.push({...asset,shared:true,role:'logos',storageName:id});
  }
  const layout = result.plan.settings.layout;
  if (layout) {
    const refs = [[layout.bg.assetId,'backgrounds'],...layout.layers.map(l=>[l.assetId,'logos'])];
    for (const [id,type] of refs) if (id) {
      const asset = store.assets.find(a=>a.id===id && a.type===type);
      check(asset,'Choose an available layout image.');
      if (!result.snapshot.assets.some(a=>a.id===id)) result.snapshot.assets.push({...asset,shared:true,role:type,storageName:id});
    }
    check(layout.bg.type!=='image' || layout.bg.assetId,'Choose a background image in Layout.');
  }
  const events = result.plan.settings.zoom?.events;
  if (events?.length) {
    checkEvents(events,result.plan);
    result.plan.notes.push(events.length+' camera zooms on primary footage.');
  }
  const intro=result.plan.settings.introCard;
  if(intro?.enabled)for(const [id,type] of [[intro.logoId,'logos'],[intro.backgroundId,'backgrounds']])if(id){
    const a=store.assets.find(a=>a.id===id&&a.type===type);check(a,'Missing intro '+type+' asset.');
    if(!result.snapshot.assets.some(v=>v.id===id))result.snapshot.assets.push({...a,shared:true,role:type,storageName:id});
  }
  const card = result.plan.settings.endCard;
  if (card?.enabled) {
    const logo = store.assets.find(asset => asset.type === 'logos' && asset.id === card.logoId);
    check((card.version===2?(!card.logoId||logo):logo && card.website.trim() && card.cta.trim()), 'Choose a logo and enter website and CTA text for the social end card.');
    if (logo && !result.snapshot.assets.some(asset => asset.id === logo.id))
      result.snapshot.assets.push({...logo,shared:true,role:'logos',storageName:logo.id});
    if (card.backgroundId) {
      const background = store.assets.find(asset => asset.type === 'backgrounds' && asset.id === card.backgroundId);
      check(background, 'Choose an available end card background.');
      result.snapshot.assets.push({...background,shared:true,role:'backgrounds',storageName:background.id});
    }
    result.plan.exportDuration = result.plan.duration + card.seconds;
    result.plan.notes.push('Social end card adds '+card.seconds+' seconds after the edit.');
  }
  if (result.plan.settings.sections?.length) {
    const plan = result.plan;
    plan.cleanup = cutPlan(plan.settings.sections,plan.duration);
    plan.exportDuration = plan.cleanup.frames/30 + (card?.enabled ? card.seconds : 0);
    plan.notes.push(plan.cleanup.cuts.length+' section cuts · '+(plan.duration-plan.cleanup.frames/30).toFixed(2)+'s removed.');
  }
  if (!p.captionTrack) return result;
  const track = validateCaptions(p.captionTrack,store.assets);
  const { plan, snapshot } = result;
  const styled = track.enabled && track.cues.length > 0;
  if (!styled && !track.logo.id) return result;
  if (styled) {
    check(track.cues.at(-1).end <= plan.duration+.001, 'A caption ends after the edit. Check its timing in Captions.');
    plan.captionsAssetId = null;
    if (plan.studio) plan.studio.scenes = plan.studio.scenes.filter(s=>s.kind!=='captions');
    if (plan.interview) plan.interview.captions = false;
    plan.notes.push(track.cues.length+' styled captions replace other subtitle tracks.');
  }
  if (track.logo.id) {
    const asset = store.assets.find(a=>a.id===track.logo.id);
    if (!snapshot.assets.some(a=>a.id===asset.id)) snapshot.assets.push({...asset,shared:true,role:'logos',storageName:asset.id});
    if (plan.studio) plan.studio.brand.watermark='off';
    plan.notes.push('Persistent logo · '+asset.name+' · '+track.logo.position);
  }
  plan.captionTrack = structuredClone({...track,enabled:styled,cues:styled && plan.cleanup ? survivingWords(track.cues.filter(c=>!c.hidden),plan.cleanup.cuts) : styled?track.cues.filter(c=>!c.hidden):[]});
  return result;
}

export function prepareTimeline(p, store) {
  const snapshot = structuredClone({ assets: p.assets, clips: p.clips, settings: p.settings });
  if(snapshot.settings.branded)snapshot.settings.branded=resolveTopics(snapshot.settings.branded,p.captionTrack?.cues);
  const quick = p.interview?.enabled ? validateInterview(p.interview,p.assets) : null;
  if (!p.episode && !quick) return { plan: buildPlan(snapshot), snapshot };
  const studio = p.episode ? structuredClone(validateEpisode(p.episode, p.production?{...store,kits:[p.production.kit],campaigns:store.campaigns.map(c=>c.id===p.episode.campaignId?{...c,kitId:p.production.kit.id}:c)}:store)) : {
    brand:newKit(), episode:newEpisode('',1), campaign:{ name:'Street interview', credit:'' }
  };
  let edit;
  if (quick) {
    const [clip] = p.clips;
    check(p.clips.length === 1 && clip.assetId === quick.assetId,'Use the original interview take alone, or turn off Street interview in Footage.');
    edit = interviewEdit(quick,clip);
    check(edit.cuts.length <= 250,'Select at most 250 cuts per interview.');
    check(!quick.captions || edit.cues.length,'Import word timestamps or transcribe the take, or turn off interview captions.');
    const {brand:b,episode:e} = studio;
    e.cues = edit.cues;
    e.useTransition = false;
    e.title = quick.title;
    e.cta = quick.cta;
    e.style = p.episode?.style ?? 'Impact Story';
    snapshot.settings.mode = 'join';
    snapshot.settings.transition = 'cut';
    snapshot.settings.captionsAssetId = null;
    for (const t of Object.values(b.templates)) t.enabled = false;
    const set = (kind,on,position,motion,size) => Object.assign(b.templates[kind],{
      enabled:on, position, motion, size, text:'', start:0, anchors:{}, opacity:1, speed:.2
    });
    set('title',!!quick.title.trim(),'top','still',.91);
    set('captions',quick.captions,'bottom','still',1.05);
    set('outro',!!quick.cta.trim(),'top','rise',.81);
    const total = edit.frames/30;
    b.templates.title.duration = Math.min(2.4,total*(quick.cta.trim()? .5:1));
    b.templates.outro.duration = Math.min(3,total-(quick.title.trim()? b.templates.title.duration:0));
  }
  const { episode: e, brand } = studio, s = snapshot.settings;
  if (e.useTransition) {
    s.transition = brand.transition;
    s.transitionSeconds = brand.transitionSeconds;
  }
  const ids = new Set([...brand.logos, ...e.partnerLogos, ...e.effects.map(f => f.id)]);
  if (e.useMusic && brand.music.length) {
    s.musicSequence = brand.music;
    s.musicAssetId = brand.music[0];
    for (const id of brand.music) ids.add(id);
  }
  for (const a of store.assets.filter(a => ids.has(a.id))) {
    snapshot.assets.push({ ...a, shared: true, role: a.type, storageName: a.id });
  }
  for (const r of e.rules) {
    const cut = s.broll?.[r.index];
    check(cut && cut.assetId === r.assetId, 'B-roll list changed. Reassign the rule for clip ' + (r.index + 1) + '.');
    const matches = r.type === 'segment' ? e.cues : e.cues.filter(c => r.keyword.trim() && c.text.toLowerCase().includes(r.keyword.trim().toLowerCase()));
    const cue = matches[r.number - 1];
    check(cue, 'No matching transcript segment for B-roll ' + (r.index + 1) + '.');
    cut.start = cue.start + r.offset;
  }
  const plan = buildPlan(snapshot, edit?.frames);
  check(e.effects.every(f => f.start < plan.duration), 'Sound effect starts after the edit.');
  check(!e.cues.length || e.cues.at(-1).end <= plan.duration + 0.001, 'Caption ends after the edit.');
  if (brand.templates.captions.enabled && e.cues.length) plan.captionsAssetId = null;
  const scenes = compileScenes(studio, plan.duration, plan.segments);
  for (const [key,t] of Object.entries(brand.templates)) {
    if (t.enabled && !scenes.some(s => s.kind === key) && !['captions','transition','outro'].includes(key)) {
      plan.notes.push(names[key]+' has no visible segment. Check text and timing.');
    }
  }
  if (quick) {
    for (const scene of scenes) if (scene.kind === 'title' || scene.kind === 'outro') scene.detail = '';
    plan.interview = { cuts:edit.cuts, saved:edit.saved / 30, captions:quick.captions };
    plan.notes.push('Street interview · '+edit.cuts.length+' cuts · '+(edit.saved/30).toFixed(2)+'s removed. Music, B-roll and manual overlays use the edited timeline.');
  }
  plan.studio = { ...studio, scenes };
  return { snapshot, plan };
}
