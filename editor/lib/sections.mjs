// All decisions use the assembled edit clock, before the social end card.
const fps = 30;
export const kinds = {manual:'Manual section', filler:'Filler', pause:'Long pause', repeat:'Repeated wording'};
export function section(start,end,kind='manual') {
  return {a:Math.round(start*fps),b:Math.round(end*fps),kind};
}
export function validateSections(rows) {
  if (!Array.isArray(rows) || rows.length>250 || rows.some(r=>!r || !Object.hasOwn(kinds,r.kind)
    || !Number.isInteger(r.a) || !Number.isInteger(r.b) || r.a<0 || r.b<=r.a || r.b>7200*fps))
    throw new Error('Use up to 250 sections, each at least one frame long with valid start and end times.');
  return rows.map(({a,b,kind})=>({a,b,kind}));
}
export function cutPlan(rows,duration) {
  const end=Math.round(duration*fps), cuts=[];
  for (const {a,b} of validateSections(rows).sort((x,y)=>x.a-y.a)) {
    if (b>end) throw new Error('A section extends past the edit. Adjust it in Captions → Section remover.');
    const previous=cuts.at(-1);
    if (previous && previous.b>=a) previous.b=Math.max(previous.b,b);
    else cuts.push({a,b});
  }
  const frames=end-cuts.reduce((sum,r)=>sum+r.b-r.a,0);
  if (frames<1) throw new Error('Keep at least one frame in the edit.');
  return {cuts,frames};
}

export function speechSuggestions(cues) {
  const words=[], picks=[];
  for (const cue of cues) {
    const parts=cue.text.trim().split(/\s+/);
    parts.forEach((text,i)=>{
      const token=text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
      // A grouped subtitle without word times can only be cut at its edges.
      const start=cue.starts?.[i] ?? (i===0?cue.start:null);
      const end=cue.starts?.[i+1] ?? (i===parts.length-1?cue.end:null);
      words.push({token,text,start,end});
      if (start!=null && end!=null && /^(u+m+|u+h+|e+r+m+)$/.test(token))
        picks.push({...section(start,end,'filler'),text});
    });
  }
  const first=new Map();
  for (let i=0;i+3<words.length;i++) {
    const key=words.slice(i,i+4).map(w=>w.token).join(' ');
    const j=first.get(key);
    if (j===undefined) {first.set(key,i);continue;}
    if (i-j<4 || words[i].start==null) continue;
    let n=0;
    while (j+n<i && i+n<words.length && words[j+n].token===words[i+n].token) {
      if (n && words[i+n].start!=null && words[i+n-1].end!=null && words[i+n].start-words[i+n-1].end>1.2) break;
      n++;
    }
    while (n>=4 && words[i+n-1].end==null) n--;
    if (n<4) continue;
    picks.push({...section(words[i].start,words[i+n-1].end,'repeat'),text:words.slice(i,i+n).map(w=>w.text).join(' ')});
    i+=n-1;
  }
  return picks.filter(r=>r.b>r.a).sort((x,y)=>x.a-y.a);
}

// Keep surviving words on their original clock until the composite is cut.
export function survivingWords(cues,cuts) {
  const covered=(start,end)=>cuts.some(r=>r.a<=Math.round(start*fps) && r.b>=Math.round(end*fps));
  return cues.flatMap(c=>{
    if (covered(c.start,c.end)) return [];
    if (!c.starts) return [c];
    const words=c.text.trim().split(/\s+/);
    const keep=words.map((text,i)=>({text,i,start:c.starts[i],end:c.ends?.[i]??c.starts[i+1]??c.end}))
      .filter(w=>!covered(w.start,w.end));
    if (!keep.length) return [];
    if (keep.length===words.length) return [c];
    const marks=c.marks?.flatMap(m=>{
      const indices=keep.map((word,i)=>word.i>=m.from&&word.i<m.to?i:-1).filter(i=>i>=0);
      return indices.length?[{...m,from:indices[0],to:indices.at(-1)+1}]:[];
    });
    return [{...c,...(c.ends?{ends:keep.map(w=>w.end)}:{}),...(marks?{marks}:{}),start:keep[0].start,end:keep.at(-1).end,
      text:keep.map(w=>w.text).join(' '),starts:keep.map(w=>w.start)}];
  });
}

// Keep original subtitle text and line breaks. Compress the clock by the same
// frame intervals used for picture and audio, dropping wholly removed cues.
export function retimeSrt(input,cuts) {
  const clock=s=>s.split(/[:,.]/).map(Number).reduce((v,n,i)=>i===3?v*1000+n:v*60+n,0);
  const map=ms=>Math.round(1000*editedSeconds(ms/1000,cuts));
  const stamp=ms=>new Date(ms).toISOString().slice(11,23).replace('.',',');
  const output=[];
  for (const block of input.replace(/^\uFEFF/,'').replace(/\r/g,'').trim().split(/\n[ \t]*\n/)) {
    if (!block.trim()) continue;
    const lines=block.split('\n'), index=lines.findIndex(l=>l.includes('-->'));
    const times=lines[index]?.match(/^(\d+:\d\d:\d\d[,.]\d{3})\s*-->\s*(\d+:\d\d:\d\d[,.]\d{3})(.*)$/);
    if (!times) throw new Error('Check the timestamp format in the uploaded SRT before removing sections.');
    const a=map(clock(times[1])), b=map(clock(times[2]));
    if (b>a) output.push([output.length+1,stamp(a)+' --> '+stamp(b)+times[3],...lines.slice(index+1)].join('\n'));
  }
  return output.join('\n\n')+'\n';
}

export function editedSeconds(time,cuts){
  let removed=0,end=0;
  for(const {a,b} of [...cuts].sort((a,b)=>a.a-b.a)){
    removed+=Math.max(0,Math.min(time,b/30)-Math.max(end,a/30));end=Math.max(end,b/30);
  }
  return Math.max(0,time-removed);
}
// Inverse of editedSeconds at a cut uses the first surviving frame after it.
export function assemblySeconds(output,cuts){
  let source=output,end=0;
  for(const {a,b} of [...cuts].sort((a,b)=>a.a-b.a)){
    const start=Math.max(end,a/30);
    if(source+1e-8<start)break;
    source+=Math.max(0,b/30-start);end=Math.max(end,b/30);
  }
  return source;
}
