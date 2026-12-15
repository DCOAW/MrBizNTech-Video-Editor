// All input times are absolute seconds in the unedited camera take.
// The renderer consumes the very same half-open frame intervals as the captions.
const check = (ok, message) => { if (!ok) throw new Error(message); };
const frame = time => Math.round(time * 30);
const validTime = (n, limit) => Number.isFinite(n) && n >= 0 && n <= limit + .05;
const filler = /^[“"‘'(]*(?:u+m+|u+h+|e+r+m+)[.,?!…“”"'’)]*$/i;

export function transcript(input) {
  const words = input?.words ?? input?.segments?.flatMap(s => s.words ?? []);
  const rows = (Array.isArray(words) ? words : []).filter(w => !w?.type || w.type === 'word');
  check(rows.length && rows.length <= 3000, 'Use word-timed JSON with 1–3000 words from Whisper or Scribe.');
  // Whisper occasionally assigns zero duration to punctuation or a word.
  // Retain the text with its neighbour without inventing a cut boundary.
  const result = [];
  let pending = '';
  for (const w of rows) {
    const text = String(w.word ?? w.text ?? '').trim();
    if (Number.isFinite(w.start) && w.start === w.end) {
      if (result.length) result.at(-1).text += (/^[.,?!]/.test(text) ? '' : ' ') + text;
      else pending += text+' ';
      continue;
    }
    result.push({start:w.start,end:w.end,text:pending+text});
    pending = '';
  }
  check(result.length,'No usable word timings. Check the transcript.');
  return result;
}

export function validateInterview(i, assets) {
  const source = assets.find(a => a.id === i.assetId && a.role === 'video' && a.hasAudio);
  check(source && source.duration <= 600, 'Choose one camera take with sound, up to 10 minutes.');
  for (const key of ['enabled','fillers','pauses','captions']) check(typeof i[key] === 'boolean','Invalid interview switch.');
  for (const key of ['title','cta']) check(typeof i[key] === 'string' && i[key].length <= 80, 'Use up to 80 characters for the interview title and CTA.');
  check([.8,1.2,1.8,2.5].includes(i.threshold), 'Choose a pause threshold.');
  check(Array.isArray(i.kept) && i.kept.length <= 4000 && i.kept.every(k => /^(word|gap)-\d{1,5}$/.test(k)), 'Invalid interview decisions.');
  for (const key of ['words','silences']) {
    const list = i[key];
    check(Array.isArray(list) && list.length <= (key === 'words' ? 3000 : 1000), 'Too many interview entries.');
    for (const [n,row] of list.entries()) {
      check(validTime(row?.start, source.duration) && validTime(row.end,source.duration) &&
        row.start >= (list[n-1]?.end ?? 0) && row.end > row.start, 'Check '+key+' timing at entry '+(n+1)+'. Use ordered source times without overlap.');
      if (key === 'words') check(typeof row.text === 'string' && row.text.trim() && row.text.length <= 100, 'Check word '+(n+1)+'.');
    }
  }
  return i;
}

export function interviewEdit(i, clip) {
  const first = clip.inSeconds;
  const length = Math.floor((clip.outSeconds-first)*30+1e-7);
  const rel = t => Math.min(length, Math.max(0, frame(t-first)));
  const choices = [], kept = new Set(i.kept);
  function offer(key, label, start, end, on) {
    const a = rel(start), b = rel(end);
    if (b > a) choices.push({ key, label, a, b, remove:on && !kept.has(key) });
  }
  i.words.forEach((w,n) => {
    if (filler.test(w.text.trim())) offer('word-'+n,w.text,w.start,w.end,i.fillers);
  });
  // Require measured quiet, even if a transcript skips a phrase. Never cut a
  // known word as silence. Leave a natural breath at both sides of the join.
  i.silences.forEach((s,n) => {
    const start = Math.max(first,s.start), end = Math.min(clip.outSeconds,s.end);
    if (end-start >= i.threshold && !i.words.some(w => w.start < end-.16 && w.end > start+.16))
      offer('gap-'+n,'Pause',start+.16,end-.16,i.pauses);
  });
  choices.sort((a,b) => a.a-b.a);
  const cuts = [];
  for (const c of choices.filter(c => c.remove)) {
    const prev = cuts.at(-1);
    if (prev && prev.b >= c.a) prev.b = Math.max(prev.b,c.b);
    else cuts.push({a:c.a,b:c.b});
  }
  const saved = cuts.reduce((sum,c)=>sum+c.b-c.a,0);
  const map = f => f - cuts.reduce((sum,c)=>sum+Math.max(0,Math.min(c.b,f)-c.a),0);
  const cues = [];
  for (const w of i.words) {
    const start = map(rel(w.start))/30, end = map(rel(w.end))/30;
    if (end <= start) continue;
    const last = cues.at(-1);
    if (last && start-last.end < .4 && end-last.start <= 2.5 && last.text.length+w.text.length < 34 &&
        last.text.split(' ').length < 5 && !/[.!?]$/.test(last.text)) {
      last.text += ' '+w.text; last.end = end;
    } else cues.push({start,end,text:w.text});
  }
  return { choices, cuts, cues, frames:length-saved, saved };
}

export function srt(cues) {
  const stamp = s => new Date(Math.round(s*1000)).toISOString().slice(11,23).replace('.',',');
  return cues.map(({start,end,text},n) => [n+1,stamp(start)+' --> '+stamp(end),text.replace(/\s+/g,' '),''].join('\n')).join('\n');
}
