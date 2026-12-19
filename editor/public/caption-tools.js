import {captionBox,shiftCue,splitCue,mergeCues,editedText,suggestKeywords,validateStyle,placements} from './caption-studio.mjs';
import {overlayBox} from './text-layout.mjs';
import {guideRects} from './canvas-layout.mjs';
import {activeAt,worldBox} from './brand-layers.mjs';

export function captionTools({screen,track,p,esc,changed,report,list,styleFields,paint,preview,time,duration,validate,canvas,artwork}){
  const $=s=>screen.querySelector(s),checked=new Set(),past=[],future=[];
  let current=null,scope='global',lastKey='',suggestions=[],drag,wordRange=null;
  const byId=id=>track.cues.find(c=>c.id===id);
  const targets=()=>track.cues.filter(c=>checked.has(c.id));
  const cue=()=>byId(current)??track.cues[0];
  const affected=()=>targets().length?targets():cue()?[cue()]:[];
  const activeStyle=()=>scope==='global'?track.style:{...track.style,...affected()[0]?.style};
  const btn=(k,label)=>'<button type="button" class="secondary" data-cst="'+k+'">'+label+'</button>';
  const opts=(o,val)=>Object.entries(o).map(([k,v])=>'<option value="'+esc(k)+'" '+(k===val?'selected':'')+'>'+esc(v)+'</option>').join('');
  const state=()=>JSON.stringify({enabled:track.enabled,style:track.style,cues:track.cues,box:track.box,placement:track.placement,transcript:track.transcript,overlayOffset:track.overlayOffset});
  function checkpoint(key=''){
    if(key&&key===lastKey)return;lastKey=key;
    past.push(state());future.length=0;
    while(past.length>1&&(past.length>50||past.reduce((n,s)=>n+s.length,0)>8e6))past.shift();
  }
  function restore(json){for(const k of ['placement','box','transcript'])delete track[k];Object.assign(track,JSON.parse(json));lastKey='';suggestions=[];wordRange=null;}
  function update(){list();styleFields();sync();paint();changed();}
  function transaction(fn){
    const before=state();try{fn();validate();}catch(e){restore(before);throw e;}
    past.push(before);while(past.length>1&&(past.length>50||past.reduce((n,s)=>n+s.length,0)>8e6))past.shift();
    future.length=0;lastKey='';update();
  }
  function applyStyle(patch){
    validateStyle(patch);
    if(scope==='global')Object.assign(track.style,patch);
    else {const rows=affected();if(!rows.length)throw Error('Select a caption first.');for(const c of rows)c.style={...c.style,...patch};}
  }
  function setCurrent(id){
    if(current===id)return;
    current=id;
    if(scope==='segment'&&!checked.size)styleFields();
  }
  screen.addEventListener('focusin',e=>{if(e.target.dataset.cue)setCurrent(e.target.closest('article').dataset.id);});
  screen.addEventListener('focusout',()=>{lastKey='';});
  function init(){
    const tools=$('#caption-commands');
    tools.innerHTML='<div class="cap-actions">'+btn('undo','Undo')+btn('redo','Redo')+btn('select','Select all')+btn('deselect','Clear selection')+'<span data-count></span></div>'+
      '<details><summary>Edit selected captions</summary><div class="cap-actions">'+btn('split','Split at cursor')+btn('merge','Merge adjacent')+btn('hide','Hide / show')+btn('reset','Reset segment styling')+'</div><label>Nudge seconds<input data-nudge type="number" step=".033333" min=".001" value="0.10"></label><div class="cap-actions">'+btn('earlier','Nudge earlier')+btn('later','Nudge later')+'</div><div class="cap-grid"><label>Find<input data-find type="search"></label><label>Replace with<input data-replace></label></div><div class="cap-actions">'+btn('find','Find next')+btn('replace','Replace matches')+'</div></details>'+
      '<details><summary>Keyword emphasis</summary><p class="field-hint">Select words in a caption or review transcript suggestions.</p><div class="cap-grid"><label>Word color<input data-m-color type="color" value="#FAAF3C"></label><label>Highlight background<input data-m-bg type="color" value="#4A3525"></label></div><div class="cap-actions">'+
      ['bold','italic','background','animate','custom color'].map(k=>'<label><input data-mark="'+k+'" type="checkbox" '+(k==='bold'?'checked':'')+'> '+k+'</label>').join('')+'</div><div class="cap-actions">'+btn('mark','Style selected words')+btn('unmark','Remove emphasis')+btn('suggest','Suggest keywords')+'</div><div data-suggestions></div></details>';
    $('#caption-placement').innerHTML='<label>Caption bounding box<select data-place>'+opts(placements,track.placement??'inherit')+'</select></label><label class="check-label"><input type="checkbox" data-handles>Edit box in preview</label><div class="cap-grid">'+['x','y','w','h'].map((k,i)=>'<label>'+['X','Y','Width','Height'][i]+' (%)<input type="number" step=".1" data-box="'+k+'"></label>').join('')+'</div><p data-collision role="status" class="field-hint"></p>';
  }
  function bounding(){
    const layout=p.settings.layout,brand=p.settings.branded;
    const owner=brand?.layers.find(l=>l.kind==='captions'&&activeAt(l,time(),p.episode?.number));
    const inherited=!track.placement||track.placement==='inherit';
    const b=inherited&&owner?worldBox(brand,owner,layout):captionBox(track,layout);
    if(b){
      const w=Math.min(1,Math.max(.025,b.w)),h=Math.min(1,Math.max(.025,b.h));
      return {x:Math.min(1-w,Math.max(0,b.x)),y:Math.min(1-h,Math.max(0,b.y)),w,h};
    }
    // Initial edit handles for a legacy anchor. First movement opts into a box.
    const pos=track.style.position;return {x:.1,y:pos.startsWith('top')?.13:pos.startsWith('bottom')?.65:.42,w:.8,h:.16};
  }
  function sync(){
    const count=$('[data-count]');if(!count)return;
    for(const id of checked)if(!byId(id))checked.delete(id);
    count.textContent=checked.size+' selected';$('[data-place]').value=track.placement??'inherit';
    const b=bounding();screen.querySelectorAll('[data-box]').forEach(el=>{if(document.activeElement!==el)el.value=+(b[el.dataset.box]*100).toFixed(2);});
    for(const el of screen.querySelectorAll('[data-cselect]'))el.checked=checked.has(el.closest('article').dataset.id);
  }
  function scopeHtml(){return '<label class="field">Apply style to<select data-scope>'+opts({global:'Global caption style',segment:'Selected captions'},scope)+'</select></label>';}
  function mark(){
    return {color:$('[data-mark="custom color"]').checked?$('[data-m-color]').value:null,background:$('[data-mark=background]').checked?$('[data-m-bg]').value:null,bold:$('[data-mark=bold]').checked,italic:$('[data-mark=italic]').checked,animate:$('[data-mark=animate]').checked};
  }
  function setMark(c,from,to,remove=false){
    c.marks=[...(c.marks??[]).flatMap(m=>m.to<=from||m.from>=to?[m]:[...(m.from<from?[{...m,to:from}]:[]),...(m.to>to?[{...m,from:to}]:[])]),...(remove?[]:[{from,to,...mark()}])];
  }
  function capture(e){
    const el=e.target;if(el.dataset.cue!=='text')return;
    current=el.closest('article').dataset.id;
    const ranges=[...el.value.matchAll(/\S+/gu)],a=el.selectionStart,b=el.selectionEnd;
    const hits=ranges.map((v,i)=>v.index<b&&v.index+v[0].length>a?i:-1).filter(i=>i>=0);
    wordRange={id:current,from:hits[0],to:hits.length?hits.at(-1)+1:null,split:ranges.filter(v=>v.index<a).length};
  }
  for(const evt of ['select','keyup','pointerup','focusout'])screen.addEventListener(evt,capture);
  function renderSuggestions(){
    $('[data-suggestions]').innerHTML=suggestions.map((s,i)=>'<div class="cap-actions"><span>'+esc(s.label)+'</span>'+btn('accept-'+i,'Apply')+btn('dismiss-'+i,'Dismiss')+'</div>').join('')||(suggestions.length?'':'No pending suggestions.');
  }
  function perform(key){
    const rows=affected(),c=cue();
    if(key==='undo'||key==='redo'){
      const [from,to]=key==='undo'?[past,future]:[future,past];if(from.length){to.push(state());restore(from.pop());update();renderSuggestions();}return;
    }
    if(key==='select'||key==='deselect'){checked.clear();if(key==='select')track.cues.forEach(c=>checked.add(c.id));sync();styleFields();return;}
    if(key==='find'||key==='replace'){
      const needle=$('[data-find]').value;if(!needle)throw Error('Enter the text to find.');
      const matching=(checked.size?targets():track.cues).filter(c=>c.text.includes(needle));if(!matching.length)throw Error('No matching captions.');
      if(key==='replace')transaction(()=>matching.forEach(c=>editedText(c,c.text.split(needle).join($('[data-replace]').value))));
      else {const next=matching[(matching.findIndex(v=>v.id===current)+1)%matching.length];current=next.id;preview(next.start);const el=screen.querySelector('article[data-id="'+next.id+'"] textarea');el.scrollIntoView({block:'nearest'});el.focus({preventScroll:true});}
      return;
    }
    if(key==='suggest'){suggestions=(checked.size?targets():track.cues).flatMap(c=>suggestKeywords(c).map(m=>({...m,id:c.id,source:c.text}))).slice(0,100);renderSuggestions();return;}
    if(key.startsWith('accept-')||key.startsWith('dismiss-')){
      const i=Number(key.split('-')[1]),s=suggestions[i],target=byId(s.id);
      if(key.startsWith('accept-')&&target?.text===s.source)transaction(()=>setMark(target,s.from,s.to));
      suggestions.splice(i,1);renderSuggestions();return;
    }
    if(!c)throw Error('Add or import captions first.');
    if(key==='mark'||key==='unmark'){
      const r=wordRange;if(!r||r.from==null||!byId(r.id))throw Error('Select a word or phrase in a caption.');
      transaction(()=>setMark(byId(r.id),r.from,r.to,key==='unmark'));return;
    }
    const index=track.cues.indexOf(c);
    if(key==='split'){transaction(()=>track.cues.splice(index,1,...splitCue(c,wordRange?.id===c.id?wordRange.split:0,time())));return;}
    if(key==='merge'){
      const items=checked.size?targets():track.cues.slice(index,index+2);
      if(items.length<2||items.some((v,i)=>track.cues.indexOf(v)!==track.cues.indexOf(items[0])+i))throw Error('Select adjacent captions to merge.');
      transaction(()=>track.cues.splice(track.cues.indexOf(items[0]),items.length,items.reduce(mergeCues)));return;
    }
    if(key==='hide'){const hide=rows.some(c=>!c.hidden);transaction(()=>rows.forEach(c=>c.hidden=hide));return;}
    if(key==='reset'){transaction(()=>rows.forEach(c=>{delete c.style;delete c.marks;}));return;}
    if(key==='earlier'||key==='later'){
      const n=$('[data-nudge]').valueAsNumber;if(!(n>0))throw Error('Enter a positive nudge interval.');
      transaction(()=>{rows.forEach(c=>shiftCue(c,key==='earlier'?-n:n));if(rows.some(c=>c.end>duration()+.001))throw Error('Nudge would pass the end of the video.');});
    }
  }
  screen.addEventListener('click',e=>{const b=e.target.closest('[data-cst]');if(!b)return;try{perform(b.dataset.cst);}catch(err){report(err.message,true);}});
  screen.addEventListener('change',e=>{
    const el=e.target;
    if(el.hasAttribute('data-cselect')){current=el.closest('article').dataset.id;el.checked?checked.add(current):checked.delete(current);sync();if(scope==='segment')styleFields();}
    if(el.hasAttribute('data-scope')){scope=el.value;styleFields();}
    if(el.hasAttribute('data-handles'))paint();
    if(el.hasAttribute('data-place')||el.hasAttribute('data-box')){
      try{transaction(()=>{if(el.hasAttribute('data-box')){track.box={...bounding(),[el.dataset.box]:el.valueAsNumber/100};track.placement='custom';}else{if(el.value==='custom')track.box={...bounding()};track.placement=el.value;}});}catch(err){sync();report(err.message,true);}
    }
  });
  const point=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  canvas.addEventListener('pointerdown',e=>{
    if(!$('[data-handles]').checked)return;const [x,y]=point(e),b=bounding(),r=canvas.getBoundingClientRect();
    const resize=Math.abs(x-b.x-b.w)<14/r.width&&Math.abs(y-b.y-b.h)<14/r.height;
    if(!resize&&(x<b.x||x>b.x+b.w||y<b.y||y>b.y+b.h))return;
    checkpoint();drag={x,y,b:{...b},resize};canvas.setPointerCapture(e.pointerId);e.preventDefault();
  });
  canvas.addEventListener('pointermove',e=>{if(!drag)return;const [x,y]=point(e),{b}=drag,dx=x-drag.x,dy=y-drag.y,clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
    track.box=drag.resize?{x:b.x,y:b.y,w:clamp(b.w+dx,.025,1-b.x),h:clamp(b.h+dy,.025,1-b.y)}:{w:b.w,h:b.h,x:clamp(b.x+dx,0,1-b.w),y:clamp(b.y+dy,0,1-b.h)};
    track.placement='custom';sync();paint();
  });
  for(const evt of ['pointercancel','pointerup'])canvas.addEventListener(evt,()=>{if(drag){drag=null;lastKey='';changed();}});
  function guides(ctx,t,w,h,overlays,zones){
    const box=bounding(),b={x:box.x*w,y:box.y*h,w:box.w*w,h:box.h*h},warnings=[];
    const touches=r=>box.x<r.x+r.w&&box.x+box.w>r.x&&box.y<r.y+r.h&&box.y+box.h>r.y;
    const layout=p.settings.layout,s=p.settings.branded;
    for(const l of s?.layers??[])if(l.kind!=='captions'&&activeAt(l,t,p.episode?.number)&&touches(worldBox(s,l,layout)))warnings.push(l.name);
    for(const l of layout?.layers??[])if(l.visible&&(l.assetId||l.text)&&touches(l))warnings.push(l.id);
    for(const item of overlays)if(t>=item.start&&t<item.end){
      const g=overlayBox(item,w,h,item.longest,zones.get(item));
      if(touches({x:g.margin/w,y:(g.top-g.pad)/h,w:1-2*g.margin/w,h:(g.leading*item.lines.length+2*g.pad)/h}))warnings.push('timed text overlay');
    }
    if(track.logo.id){const img=artwork.get(track.logo.id),z={vertical:[.1,.12,.21],portrait:[.08,.09,.15],landscape:[.06,.08,.10],square:[.08,.08,.12]}[p.settings.aspect],lw=track.logo.size/100,lh=lw*w/h*(img?img.height/img.width:1),pos=track.logo.position;
      const r={x:z[0]+(1-2*z[0]-lw)*(pos.endsWith('left')?0:pos.endsWith('right')?1:.5),y:z[1]+(1-z[1]-z[2]-lh)*(pos.startsWith('top')?0:pos.startsWith('bottom')?1:.5),w:lw,h:lh};if(touches(r))warnings.push('brand watermark');}
    if($('#cap-guides').checked&&layout)for(const r of guideRects(layout,w,h)){ctx.save();ctx.strokeStyle='#ffaa54';ctx.setLineDash([4,4]);ctx.strokeRect(r.x,r.y,r.w,r.h);ctx.restore();if(b.x<r.x-1||b.y<r.y-1||b.x+b.w>r.x+r.w+1||b.y+b.h>r.y+r.h+1)warnings.push(r.id+' safe guide');}
    $('[data-collision]').textContent=warnings.length?'Box overlaps '+warnings.join(', ')+'.':'';
    if(!$('[data-handles]').checked)return;
    ctx.save();ctx.strokeStyle=ctx.fillStyle='#c4f37f';ctx.strokeRect(b.x,b.y,b.w,b.h);ctx.fillRect(b.x+b.w-5,b.y+b.h-5,10,10);ctx.restore();
  }
  init();return {activeStyle,scopeHtml,applyStyle,checkpoint,setCurrent,checked,sync,guides,perform,restore,targets};
}
