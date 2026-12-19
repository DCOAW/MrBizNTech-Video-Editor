import {validateCard} from './production-validation.mjs';
import {validateBrand} from './brand-layers.mjs';
import { checkLayout, dimensions } from './canvas-layout.mjs';
import { validateSections } from './sections.mjs';
import { validateZoom } from './zoom.mjs';
import { fonts, validateDesign, resolveOverlayDesign } from './overlay-design.mjs';

export const defaults = Object.freeze({
  aspect: 'vertical', quality: 'draft', framing: 'contain', mode: 'join', targetSeconds: 60,
  transition: 'cut', transitionSeconds: 0.4, originalVolume: 1, voiceVolume: 1,
  musicVolume: 0.15, voiceStart: 0, duckMusic: true, musicFade: 1.5,
  introCard:null, branded:null, layout: null, sections: null, endCard: null, zoom: null, broll: null, brollFirst: 0, brollEvery: 0,
  voiceAssetId: null, musicAssetId: null, voiceSequence: null, musicSequence: null, captionsAssetId: null, instructions: '', overlays: null,
});

function number(value, name, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return value;
}

export function horizontalFlip(value = false) {
  if (typeof value !== 'boolean') throw new Error('Horizontal flip must be on or off.');
  return value;
}

export function validateSettings(input = {}) {
  const s = { ...defaults };
  for (const key of Object.keys(defaults)) if (Object.hasOwn(input, key)) s[key] = input[key];
  for (const [key, values] of Object.entries({ aspect: ['vertical', 'landscape', 'square', 'portrait'], quality: ['draft', 'final'],
    framing: ['contain', 'cover'], mode: ['join', 'voiceover', 'target'], transition: ['cut', 'fade', 'dissolve', 'wipeleft', 'slideleft'] })) {
    if (!values.includes(s[key])) throw new Error(`Unsupported ${key}.`);
  }
  number(s.targetSeconds, 'Target length', 1, 7200);
  number(s.transitionSeconds, 'Transition duration', 0.1, 2);
  for (const key of ['originalVolume', 'voiceVolume', 'musicVolume']) number(s[key], key, 0, 2);
  number(s.voiceStart, 'Voiceover start', 0, 3600);
  number(s.musicFade, 'Music fade', 0, 10);
  if (typeof s.duckMusic !== 'boolean') throw new Error('Invalid music ducking setting.');
  if (typeof s.instructions !== 'string' || s.instructions.length > 4000) throw new Error('Keep edit directions under 4,000 characters.');
  for (const key of ['voiceAssetId', 'musicAssetId', 'captionsAssetId']) {
    if (s[key] !== null && (typeof s[key] !== 'string' || !/^[a-f0-9-]{36}$/.test(s[key]))) throw new Error(`Invalid ${key}.`);
  }
  for (const key of ['voiceSequence', 'musicSequence']) {
    const ids = s[key];
    if (ids !== null && (!Array.isArray(ids) || ids.length > 40 || ids.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)))) {
      throw new Error('Each audio sequence supports up to 40 valid files.');
    }
  }
  number(s.brollFirst, 'First B-roll start', 0, 7200);
  if (s.brollEvery !== 0) number(s.brollEvery, 'B-roll interval', 0.1, 7200);
  if(s.introCard)validateCard(s.introCard);
  if(s.endCard?.version===2)validateCard(s.endCard);
  else if (s.endCard != null) {
    const {enabled,seconds,logoId,website,cta} = s.endCard;
    const {transition='cut',backgroundColor='#101713',backgroundId=''} = s.endCard;
    if (!['cut','slideleft','wipeup','circleopen'].includes(transition) ||
        typeof backgroundColor!=='string' || !/^#[a-f0-9]{6}$/i.test(backgroundColor) ||
        typeof backgroundId!=='string' || (backgroundId && !/^[a-f0-9-]{36}$/.test(backgroundId)))
      throw new Error('Choose a listed end card transition, color and background image.');
    if (typeof enabled !== 'boolean' || ![3,4,5].includes(seconds) ||
        typeof logoId !== 'string' || (logoId && !/^[a-f0-9-]{36}$/.test(logoId)) ||
        typeof website !== 'string' || website.length > 120 ||
        typeof cta !== 'string' || cta.length > 140)
      throw new Error('Check the social end card settings.');
    s.endCard = {enabled,seconds,logoId,website,cta,transition,backgroundColor,backgroundId};
  }
  if (s.branded!=null)validateBrand(s.branded);
  if (s.layout != null) checkLayout(s.layout);
  if (s.sections != null) s.sections = validateSections(s.sections);
  s.zoom = validateZoom(s.zoom);
  const cuts = s.broll ?? [];
  if (!Array.isArray(cuts) || cuts.length > 40) throw new Error('Add up to 40 B-roll placements.');
  s.broll = cuts.map((cut, i) => {
    const label = `B-roll ${i + 1}`;
    if (typeof cut?.assetId !== 'string' || !/^[a-f0-9-]{36}$/.test(cut.assetId)) throw new Error(`${label} needs a video file.`);
    return {
      assetId: cut.assetId, flipHorizontal: horizontalFlip(cut.flipHorizontal),
      start: cut.start == null ? null : number(cut.start, label + ' timeline start', 0, 7200),
      sourceStart: number(cut.sourceStart ?? 0, label + ' source start', 0, 7200),
      duration: number(cut.duration, label + ' length', 0.1, 7200),
    };
  });
  const overlays = s.overlays ?? [];
  if (!Array.isArray(overlays) || overlays.length > 30) throw new Error('Add up to 30 text overlays.');
  s.overlays = overlays.map((overlay, index) => {
    const text = typeof overlay?.text === 'string' ? overlay.text.replace(/\r\n?|[\u2028\u2029]/g, '\n') : '';
    if (!text.trim() || text.split('\n').length > 3 || [...text].length > 140 || /[\x00-\x09\x0b-\x1f\x7f]/.test(text)) {
      throw new Error(`Overlay ${index + 1} needs 1–3 lines of text and up to 140 characters total.`);
    }
    const start = number(overlay.start, 'Overlay start', 0, 7200);
    const end = number(overlay.end, 'Overlay end', 0, 7200);
    if (end - start < 0.1 - 1e-8) throw new Error('Each overlay needs at least 0.1 seconds.');
    const design = validateDesign(overlay.design);
    return design ? { text, start, end, design } : { text, start, end };
  }).sort((a, b) => a.start - b.start);
  if (s.overlays.some((item, i) => i > 0 && item.start < s.overlays[i - 1].end)) {
    throw new Error('Use non-overlapping text overlay segments.');
  }
  return s;
}

export function interpretDirections(settings) {
  const s = validateSettings(settings), notes = [], applied = [];
  const text = s.instructions.toLowerCase();
  const styles = [
    ['cut', /\b(clean cuts?|hard cuts?|straight cuts?|no transitions?)\b/],
    ['fade', /\b(cross[ -]?fades?|soft fades?)\b/],
    ['dissolve', /\bdissolves?\b/], ['wipeleft', /\bwipe left\b/], ['slideleft', /\bslide left\b/],
  ].filter(([, re]) => re.test(text));
  if (styles.length === 1) { s.transition = styles[0][0]; applied.push(`Transition: ${s.transition}`); }
  else if (styles.length > 1) notes.push('Multiple transition styles mentioned. The selected transition control will be used for every join.');
  if (/\bmute (?:the )?(?:original|clip|source) audio\b/.test(text)) { s.originalVolume = 0; applied.push('Original clip audio muted'); }
  if (/\b(?:lower|quieter) music\b/.test(text)) { s.musicVolume = Math.min(s.musicVolume, 0.1); applied.push('Music lowered to at most 10%'); }
  if (text.trim()) notes.push('Only the supported transition and audio phrases above affect this draft. Other creative directions remain notes; use the Captions tab to transcribe your edit. Scene understanding and beat detection are not included.');
  return { settings: s, applied, notes };
}

function overlayLines(text) {
  if (text.includes('\n')) return text.split('\n');
  // Keep the original 24-character wrap where it fits. Widen only when
  // necessary to keep the whole message within three displayed lines.
  const characters = [...text.trim().replace(/ +/g, ' ')];
  for (let width = 24; ; width++) {
    const rest = characters.slice();
    const lines = [];
    while (rest.length > width) {
      const space = rest.lastIndexOf(' ', width);
      lines.push(rest.splice(0, space > 0 ? space : width).join(''));
      if (rest[0] === ' ') rest.shift();
    }
    if (rest.length) lines.push(rest.join(''));
    if (lines.length <= 3) return lines;
  }
}

export function outputDimensions({ aspect, quality, layout }) {
  if (layout) return dimensions(layout,aspect,quality);
  const size = quality === 'final' ? 1080 : aspect === 'portrait' ? 544 : 540;
  return aspect === 'vertical' ? [size, size * 16 / 9] : aspect === 'landscape' ? [size * 16 / 9, size] : aspect === 'portrait' ? [size, size * 1.25] : [size, size];
}

export function planOverlay(overlay) {
  const headline = [...overlay.text].length <= 36;
  const appearance = resolveOverlayDesign(overlay.design, headline);
  const font = appearance.legacy ? (headline ? 'Sans:style=Bold' : 'Serif') : fonts[appearance.font].label;
  return { ...overlay, lines: overlayLines(overlay.text), style: appearance.label, font, appearance };
}

// Use half-open frame ranges so adjacent cutaways share a clean boundary.
function planBroll(settings, assets, duration) {
  const frames = seconds => Math.round(seconds * 30);
  const end = frames(duration), fixed = [], automatic = [];
  for (const [i, cut] of settings.broll.entries()) {
    const asset = assets.get(cut.assetId);
    if (asset?.role !== 'broll') throw new Error(`Choose a valid B-roll file for placement ${i + 1}.`);
    if (cut.sourceStart + cut.duration > asset.duration + 1e-8) throw new Error(`B-roll ${i + 1} goes past its source. Reduce source in or length.`);
    const item = { ...cut, name: asset.name, auto: cut.start === null, length: frames(cut.duration) };
    if (item.auto) automatic.push(item);
    else {
      item.at = frames(cut.start);
      if (item.at + item.length > end) throw new Error(`B-roll ${i + 1} ends after the edit. Move it earlier or shorten it.`);
      fixed.push(item);
    }
  }
  fixed.sort((a, b) => a.at - b.at);
  const after = item => item.at + item.length;
  if (fixed.some((item, i) => i && item.at < after(fixed[i - 1]))) throw new Error('Manual B-roll placements overlap. Adjust their start times or lengths.');

  // Reserve manual ranges first. Work backwards to leave enough room for
  // later uploads, then spread forward in upload order or use the chosen grid.
  const every = settings.brollEvery;
  let limit = end;
  for (const item of [...automatic].reverse()) {
    item.latest = limit - item.length;
    for (let i = fixed.length - 1; i >= 0; i--) {
      const other = fixed[i];
      if (item.latest < after(other) && item.latest + item.length > other.at) item.latest = other.at - item.length;
    }
    limit = item.latest;
  }
  function nextSlot(cursor) {
    // Round each absolute timestamp once, avoiding drift on fractional intervals.
    const slot = Math.max(0, Math.floor((cursor / 30 - settings.brollFirst) / every));
    const at = frames(settings.brollFirst + slot * every);
    return at >= cursor ? at : frames(settings.brollFirst + (slot + 1) * every);
  }
  let cursor = 0;
  for (const [index, item] of automatic.entries()) {
    const gap = Math.round((item.latest - cursor) / (automatic.length - index + 1));
    item.at = every ? nextSlot(cursor) : cursor + Math.max(0, gap);
    for (const other of fixed) {
      if (item.at < after(other) && after(item) > other.at) {
        cursor = after(other);
        item.at = every ? nextSlot(cursor) : cursor;
      }
    }
    if (item.at > item.latest) throw new Error('Automatic B-roll does not fit. Shorten placements, adjust the interval or add main footage.');
    cursor = after(item);
  }
  return [...fixed, ...automatic].sort((a, b) => a.at - b.at).map(item => ({
    assetId: item.assetId, flipHorizontal: item.flipHorizontal, name: item.name, sourceStart: item.sourceStart, auto: item.auto,
    start: item.at / 30, end: after(item) / 30, duration: item.length / 30,
  }));
}

export function buildPlan(project, interviewFrames) {
  const { settings: s, applied, notes } = interpretDirections(project.settings);
  const assets = new Map(project.assets.map(a => [a.id, a]));
  const track = (id, role) => {
    if (!id) return null;
    const asset = assets.get(id);
    if (!asset || asset.role !== role) throw new Error(`Choose a valid ${role} file.`);
    return asset;
  };
  const voiceTracks = audioIds(s, 'voice').map(id => track(id, 'voiceover'));
  const musicTracks = audioIds(s, 'music').map(id => track(id, 'music'));
  const voice = voiceTracks.length ? { id: voiceTracks[0].id, duration: voiceTracks.reduce((sum, track) => sum + track.duration, 0) } : null;
  const music = musicTracks[0];
  track(s.captionsAssetId, 'captions');
  if (!project.clips.length || project.clips.length > 40) throw new Error('Choose between 1 and 40 video clips.');
  const segments = project.clips.map((clip, index) => {
    const asset = assets.get(clip.assetId);
    if (!asset || asset.role !== 'video') throw new Error(`Clip ${index + 1} is missing its video file.`);
    const start = number(clip.inSeconds, `Clip ${index + 1} start`, 0, asset.duration);
    const end = number(clip.outSeconds, `Clip ${index + 1} end`, 0, asset.duration + 0.05);
    if (end - start < 0.25) throw new Error(`Clip ${index + 1} must retain at least 0.25 seconds.`);
    return { assetId: asset.id, flipHorizontal: horizontalFlip(clip.flipHorizontal), name: asset.name, sourceStart: start, sourceEnd: Math.min(end, asset.duration), duration: Math.min(end, asset.duration) - start };
  });
  const n = segments.length, available = segments.reduce((sum, c) => sum + c.duration, 0);
  let target = s.mode === 'target' ? s.targetSeconds : null;
  if (s.mode === 'voiceover') {
    if (!voice) throw new Error('Upload and select a voiceover to fit the edit to narration.');
    target = voice.duration + s.voiceStart;
  }
  let transition = s.transition === 'cut' || n === 1 ? 0 : Math.min(s.transitionSeconds, ...segments.map(c => c.duration / 4));
  if (target) {
    transition = Math.min(transition, target / (2 * n));
    transition = Math.floor(transition * 30) / 30;
    const needed = target + transition * (n - 1);
    if (needed > available + 0.05) throw new Error(`Not enough footage for ${target.toFixed(1)} seconds with these transitions. Add clips, reduce overlap, or shorten the target. This editor does not stretch speech or repeat footage automatically.`);
    const ratio = Math.min(1, needed / available);
    for (const segment of segments) {
      segment.duration *= ratio;
      if (segment.duration < 0.25) throw new Error('Too many clips for this target length. Remove clips or choose a longer edit.');
      segment.sourceEnd = segment.sourceStart + segment.duration;
    }
    notes.push('Clips are trimmed proportionally from their selected in points, in your chosen order. This is not automatic highlight or scene selection.');
  }
  // Frame-aligned boundaries keep transitions and original audio on one clock.
  transition = Math.floor(transition * 30) / 30;
  for (const segment of segments) {
    segment.duration = Math.floor(segment.duration * 30) / 30;
    segment.sourceEnd = segment.sourceStart + segment.duration;
  }
  if (target) {
    // Spread rounding remainder over available source frames rather than truncating narration.
    const desired = Math.round(target * 30) + Math.round(transition * 30) * (n - 1);
    let remaining = desired - segments.reduce((sum, c) => sum + Math.round(c.duration * 30), 0);
    for (let i = segments.length - 1; i >= 0 && remaining > 0; i--) {
      const asset = assets.get(segments[i].assetId);
      const selectedEnd = Math.min(project.clips[i].outSeconds, asset.duration);
      const capacity = Math.floor((selectedEnd - segments[i].sourceStart) * 30 + 1e-6) - Math.round(segments[i].duration * 30);
      const extra = Math.max(0, Math.min(remaining, capacity));
      segments[i].duration += extra / 30; segments[i].sourceEnd = segments[i].sourceStart + segments[i].duration; remaining -= extra;
    }
  }
  if (interviewFrames != null) {
    if (n !== 1 || target || interviewFrames < 8 || !s.originalVolume)
      throw new Error('Interview mode needs one audible take, Join mode and at least 0.27 seconds after cuts.');
    // Preserve the source range. The selected frames occupy less timeline time.
    segments[0].duration = interviewFrames / 30;
  }
  const duration = segments.reduce((sum, c) => sum + c.duration, 0) - transition * (n - 1);
  if (duration > 7200) throw new Error('This version supports renders up to two hours. Split this project into shorter edits.');
  if (voice && s.voiceStart + voice.duration > duration + 0.08) {
    throw new Error('The voiceover would be cut off. Choose Fit voiceover, increase the target, or add more footage.');
  }
  if (voice && s.originalVolume > 0) notes.push('Original clip sound will play with the voiceover. Lower it if the two speech tracks compete.');
  if (transition && transition < s.transitionSeconds - 0.04) notes.push('Transition length was reduced to fit the shortest clip.');
  const [width, height] = outputDimensions(s);
  let cursor = 0;
  for (const segment of segments) { segment.timelineStart = cursor; cursor += segment.duration - transition; }
  const overlays = s.overlays.map(overlay => {
    if (overlay.end > duration + 1e-8) throw new Error('Text overlay ends after the video. Shorten the overlay or extend the edit.');
    return planOverlay(overlay);
  });
  const broll = planBroll(s, assets, duration);
  return { broll, overlays, settings: s, segments, duration, transitionSeconds: transition, width, height, fps: 30,
    appliedInstructions: applied, notes, voiceAssetId: voice?.id ?? null, musicAssetId: music?.id ?? null,
    voiceAssetIds: voiceTracks.map(a => a.id), musicAssetIds: musicTracks.map(a => a.id), captionsAssetId: s.captionsAssetId };
}

export function audioIds(settings, kind) {
  return settings[kind + 'Sequence'] ?? [settings[kind + 'AssetId']].filter(Boolean);
}

export function sortSceneClips(clips, assets) {
  const numbers = new Map(assets.map(asset => {
    const match = /^SC#?(\d+)(?![a-z\d])/i.exec(asset.name);
    return [asset.id, match ? Number(match[1]) : Infinity];
  }));
  return [...clips].sort((a, b) => (numbers.get(a.assetId) ?? Infinity) - (numbers.get(b.assetId) ?? Infinity));
}
