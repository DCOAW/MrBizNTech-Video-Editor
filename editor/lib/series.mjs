// Shared by the studio, planner and renderer. All times refer to the final cut.
export const styles = {
  'Founder Commentary': { accent: 'red', motion: 'rise' },
  'Impact Story': { accent: 'orange', motion: 'fade' },
  'Technology Breakdown': { accent: 'gold', motion: 'slide' },
  'Visionary Manifesto': { accent: 'gold', motion: 'zoom' },
};
export const palette = { black: '#080808', white: '#F5F5F5', red: '#ED241F', orange: '#FF8500', gold: '#F5C344' };
export const formats = { vertical: '9:16', landscape: '16:9', square: '1:1', portrait: '4:5' };
export const positions = ['top-left', 'top', 'top-right', 'center', 'lower-left', 'bottom-left', 'bottom', 'bottom-right'];
export const motions = ['rise', 'slide', 'zoom', 'fade', 'still'];
export const easings = ['linear', 'ease-out', 'smooth'];
export const names = {
  intro: 'Series logo intro', title: 'Episode title', speaker: 'Speaker lower third',
  stat: 'Statistic', quote: 'Signature quote', captions: 'Dynamic captions',
  partner: 'Impact & partner', transition: 'Branded transition', outro: 'Closing CTA',
};
export const templateDefaults = Object.fromEntries(Object.keys(names).map((key, i) => [key, {
  enabled: ['intro', 'title', 'captions', 'outro'].includes(key),
  start: [0, 2, 5, 9, 14, 0, 20, 0, 0][i], duration: [2, 3, 3, 4, 5, 2, 4, 0.7, 3][i],
  position: key === 'speaker' ? 'lower-left' : key === 'captions' ? 'bottom' : 'center',
  size: 1, opacity: 1, text: '', font: '', color: '', background: '', motion: '',
  speed: key === 'captions' ? 0.1 : 0.32, easing: 'ease-out', anchors: {},
}]));
export function newKit() {
  return { name: '12 Days of Possibilities', ...palette, primary: 'archivo', secondary: 'barlow', caption: 'sans',
    watermark: 'top-right', markSize: 0.15, markOpacity: 0.85, transition: 'fade', transitionSeconds: 0.4,
    logos: [], logoRoles:{}, music: [], sounds: [], templates: structuredClone(templateDefaults) };
}
export function newEpisode(campaignId, number) {
  return { campaignId, number, title: '', style: Object.keys(styles)[0], speaker: '', role: '', script: '', transcript: '',
    statistic: '', source: '', partner: '', impact: '', quote: '', cta: '', keywords: '', partnerLogos: [],
    overrides: {}, templates: {}, cues: [], rules: [], effects: [], useTransition: true, useMusic: true, normalize: true };
}
export function resolveBrand(kit, episode) {
  return { ...kit, ...episode.overrides, templates: { ...kit.templates, ...episode.templates } };
}

export function parseCaptions(input) {
  const clock = stamp => {
    const parts = stamp.replace(',', '.').split(':').map(Number);
    if (parts.slice(-2).some(x => x >= 60)) throw new Error('Invalid subtitle timestamp.');
    return parts.reduce((s, v) => s * 60 + v, 0);
  };
  const cues = [];
  for (const block of input.replace(/\r/g, '').trim().split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    if (/^WEBVTT/.test(lines[0]) && !block.includes('-->')) continue;
    const i = lines.findIndex(l => l.includes('-->'));
    const m = lines[i]?.match(/^((?:\d+:)?\d\d:\d\d[.,]\d{3})\s+-->\s+((?:\d+:)?\d\d:\d\d[.,]\d{3})(?:\s|$)/);
    if (!m) throw new Error('Import SRT or WebVTT with timestamped speech.');
    cues.push({ start: clock(m[1]), end: clock(m[2]), text: lines.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').trim() });
  }
  if (!cues.length) throw new Error('No caption segments found.');
  return cues;
}

export function compileScenes({ episode: e, brand, campaign }, duration, segments) {
  const scenes = [];
  const labels = {
    intro: [campaign.name, campaign.credit], title: [e.title, 'EPISODE ' + String(e.number).padStart(2, '0')],
    speaker: [e.speaker, e.role], stat: [e.statistic, e.source], quote: [e.quote ? '“'+e.quote+'”' : '', e.speaker],
    partner: [e.impact, e.partner], outro: [e.cta, campaign.name], transition: [campaign.name, ''],
  };
  for (const [kind, t] of Object.entries(brand.templates)) {
    if (!t.enabled) continue;
    function add(start, end, text, detail = '') {
      start = Math.max(0, start);
      end = Math.min(duration, end);
      if (start < end && (text || kind === 'partner' && e.partnerLogos.length)) scenes.push({ kind, start, end, text, detail });
    }
    if (kind === 'captions') {
      for (const cue of e.cues) add(cue.start, cue.end, cue.text);
    } else if (kind === 'transition') {
      for (const segment of segments.slice(1)) {
        const start = segment.timelineStart + t.start;
        add(start, start + t.duration, t.text || labels.transition[0]);
      }
    } else {
      const start = kind === 'outro' ? Math.max(0, duration - t.start - t.duration) : t.start;
      add(start, kind === 'outro' ? duration - t.start : start + t.duration, t.text || labels[kind][0], labels[kind][1]);
    }
  }
  return scenes.sort((a, b) => a.start - b.start);
}
