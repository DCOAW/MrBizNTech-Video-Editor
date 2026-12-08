import { fonts, validateDesign, resolveOverlayDesign } from './overlay-design.mjs';

export const defaults = Object.freeze({
  aspect: 'vertical', quality: 'draft', framing: 'contain', mode: 'join', targetSeconds: 60,
  transition: 'cut', transitionSeconds: 0.4, originalVolume: 1, voiceVolume: 1,
  musicVolume: 0.15, voiceStart: 0, duckMusic: true, musicFade: 1.5,
  voiceAssetId: null, musicAssetId: null, voiceSequence: null, musicSequence: null, captionsAssetId: null, instructions: '', overlays: null,
});

function number(value, name, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return value;
}

export function validateSettings(input = {}) {
  const s = { ...defaults };
  for (const key of Object.keys(defaults)) if (Object.hasOwn(input, key)) s[key] = input[key];
  for (const [key, values] of Object.entries({ aspect: ['vertical', 'landscape', 'square'], quality: ['draft', 'final'],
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
  if (text.trim()) notes.push('Only the supported transition and audio phrases above affect this draft. Other creative directions remain notes; scene understanding, automatic captions and beat detection are not included.');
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

export function outputDimensions({ aspect, quality }) {
  const size = quality === 'final' ? 1080 : 540;
  return aspect === 'vertical' ? [size, size * 16 / 9] : aspect === 'landscape' ? [size * 16 / 9, size] : [size, size];
}

export function planOverlay(overlay) {
  const headline = [...overlay.text].length <= 36;
  const appearance = resolveOverlayDesign(overlay.design, headline);
  const font = appearance.legacy ? (headline ? 'Sans:style=Bold' : 'Serif') : fonts[appearance.font].label;
  return { ...overlay, lines: overlayLines(overlay.text), style: appearance.label, font, appearance };
}

export function buildPlan(project) {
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
    return { assetId: asset.id, name: asset.name, sourceStart: start, sourceEnd: Math.min(end, asset.duration), duration: Math.min(end, asset.duration) - start };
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
  return { overlays, settings: s, segments, duration, transitionSeconds: transition, width, height, fps: 30,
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
