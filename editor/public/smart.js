import {categories,motionNames,transitions,intensities,builtInStyles,variationDefaults} from './smart-options.mjs';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dict=a=>Object.fromEntries(a.map(x=>[x,x])),formats={vertical:'9:16 · Reels / Shorts',landscape:'16:9 · YouTube',portrait:'4:5 · Feed',square:'1:1 · Square'};
let token,project,data,tab='Analyze',busy=false,analysisId,filter='',category='',library=[],chosen=new Set(),selected=new Set(),generation={...variationDefaults},analysis={source:'timeline',assetIds:[],threshold:45,min:5,target:15,max:30,hookMin:3,hookTarget:5,hookMax:8,start:0,end:null,mode:'hybrid',provider:'local',force:false,transcribe:false,visual:true};
const api=async(path,body)=>{const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{'x-editor-token':token??'','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const value=await r.json();if(!r.ok)throw Error(value.error??'Request failed');return value;};
const path=()=> 'projects/'+project+'/smart', jobURL=j=>'/api/projects/'+project+'/jobs/'+j.id;
function notice(text,error=false){$('#notice').textContent=text;$('#notice').className=error?'error':'';}
const button=(a,l,id='',cls='')=>'<button type="button" data-act="'+a+'" data-id="'+esc(id)+'" class="'+cls+'">'+esc(l)+'</button>';
const opts=(d,v)=>Object.entries(d).map(([k,l])=>'<option value="'+esc(k)+'" '+(String(v)===k?'selected':'')+'>'+esc(l)+'</option>').join('');
const select=(k,l,d,v)=>'<label>'+esc(l)+'<select name="'+k+'">'+opts(d,v)+'</select></label>';
const field=(k,l,v,type='text',extra='')=>'<label>'+esc(l)+'<input name="'+k+'" type="'+type+'" value="'+esc(v??'')+'" '+extra+'></label>';
const num=(k,l,v,min,max,step='any')=>field(k,l,v,'number','min="'+min+'" max="'+max+'" step="'+step+'"');
const check=(k,l,v)=>'<label class="check"><input type="checkbox" name="'+k+'" '+(v?'checked':'')+'>'+esc(l)+'</label>';
const grid=(...a)=>'<div class="grid">'+a.join('')+'</div>',checks=(...a)=>'<div class="checks">'+a.join('')+'</div>';
const sec=n=>Number(n).toFixed(2)+'s',pct=n=>Math.round(n*100)+'%';
function read(form,base){
 const o={...base};for(const e of form.elements){if(!e.name||!Object.hasOwn(base,e.name))continue;
  if(e.type==='checkbox')o[e.name]=e.checked;else if(e.type==='number')o[e.name]=e.value===''?null:Number(e.value);else o[e.name]=e.value;}
 return o;
}
function fieldsFrom(form,base){const o=read(form,base);if(form.elements.captionOverride&&Object.hasOwn(base,'captionStyle')){const raw=form.elements.captionOverride.value.trim();o.captionStyle=raw?JSON.parse(raw):null;}for(const k of ['categories','creative','assetIds'])if(form.querySelector('[data-set="'+k+'"]'))o[k]=[...form.querySelectorAll('[data-set="'+k+'"]:checked')].map(e=>e.value);return o;}
const multi=(key,choices,values)=>checks(...Object.entries(choices).map(([k,label])=>'<label class="check"><input type="checkbox" data-set="'+key+'" value="'+esc(k)+'" '+(values.includes(k)?'checked':'')+'>'+esc(label)+'</label>'));
function analysisView(){
 return '<section><h2>Analyze saved footage</h2><p>Local analysis uses real transcript and visual boundaries. Select an external provider only if you want to send candidate transcript excerpts for ranking. No complete video is sent.</p><form id="analysis-form">'+grid(select('source','Analyze',{'timeline':'Edited master timeline','sources':'Selected source clips'},analysis.source),select('mode','Analysis mode',dict(['hybrid','speech','visual','highlights','fixed','hooks','narrative']),analysis.mode),select('provider','Provider',{local:'Local · no API key',openai:'OpenAI'+(data.providers.openai?'':' · not configured'),gemini:'Gemini'+(data.providers.gemini?'':' · not configured')},analysis.provider),num('threshold','Duration threshold (s)',analysis.threshold,0,7200))+
 '<h3>Source clips (when selecting sources)</h3>'+multi('assetIds',Object.fromEntries(data.project.assets.map(a=>[a.id,a.name+' · '+sec(a.duration)])),analysis.assetIds)+
 grid(num('start','Range start (s)',analysis.start,0,7200),num('end','Range end (blank = full)',analysis.end,0,7200),num('min','Min clip (s)',analysis.min,5,300),num('target','Target clip (s)',analysis.target,5,300),num('max','Max clip (s)',analysis.max,5,300),num('hookMin','Min hook (s)',analysis.hookMin,1,30),num('hookTarget','Target hook (s)',analysis.hookTarget,1,30),num('hookMax','Max hook (s)',analysis.hookMax,1,30))+
 checks(check('force','Analyze shorter ranges',analysis.force),check('transcribe','Try local Whisper if captions unavailable',analysis.transcribe),check('visual','Scan visual activity',analysis.visual))+'<div class="row">'+button('analyze','Analyze footage','','primary')+button('cancel-analysis','Cancel analysis')+'</div></form></section>'+resultsView();
}
function activeAnalysis(){return data.analyses.find(a=>a.id===analysisId)??data.analyses.at(-1);}
function resultsView(){
 const a=activeAnalysis();if(!a)return '<section><h2>Discovery results</h2><p>Analyze a timeline or source to get candidate clips and hooks.</p></section>';
 const items=a.results.flatMap(r=>[...r.hooks.map(h=>({...h,kind:'Hook'})),...r.clips.map(h=>({...h,kind:'Clip'}))]);
 const filtered=items.filter(h=>(!category||h.category===category)&&[h.transcript,h.title,h.category].join(' ').toLowerCase().includes(filter.toLowerCase()));
 return '<section><div class="tools"><h2>Discovery results</h2><span class="tag">'+esc(a.provider)+' ranking · '+items.length+' candidates</span></div>'+
 (a.masterId!==data.masterId?'<p class="error">These results use an earlier saved revision. Reanalyze to include recent edits.</p>':'')+
 grid(select('analysis','Analysis revision',Object.fromEntries(data.analyses.map(r=>[r.id,r.createdAt.slice(0,19).replace('T',' ')+' · '+r.options.mode+' · '+r.masterId.slice(0,8)])),a.id),field('filter','Search transcripts',filter),select('category','Category',{'':'All categories',...dict(categories)},category))+
 a.warnings.concat(a.results.map(r=>r.warning).filter(Boolean)).map(w=>'<p class="error">'+esc(w)+'</p>').join('')+
 '<p>Scores are heuristic estimates, not promised engagement. Review context and low-confidence cuts.</p><div class="row">'+button('to-generate','Generate with selected hooks','','primary')+'<span>'+chosen.size+' selected</span></div><div class="smart-grid">'+filtered.slice(0,250).map(h=>candidateCard(h)).join('')+'</div></section>';
}
const candidateCard=h=>'<article class="candidate '+(chosen.has(h.id)?'selected':'')+'"><div class="row"><span class="tag">'+esc(h.kind??h.category)+'</span><span class="score">'+pct(h.attention)+' attention</span></div><blockquote>'+esc(h.transcript||h.title)+'</blockquote><div class="meta">'+esc(h.category)+' · '+sec(h.start)+'–'+sec(h.end)+' · '+sec(h.duration)+' · '+esc(h.ref.kind)+'</div><p>Boundary '+pct(h.boundaryConfidence)+' · Clarity '+pct(h.clarity)+' · '+esc(h.reason)+'</p><div class="row">'+button('choose-hook',chosen.has(h.id)?'Selected ✓':'Select',h.id)+button('save-clip','Save to library',h.id)+button('clip','Create clip',h.id)+'</div></article>';
function effectFields(o){
 return grid(select('motion','Camera motion',dict(motionNames),o.motion),num('peak','Peak scale (%)',o.peak,101,130,1),num('speed','Motion speed (s)',o.speed,.1,2),select('easing','Easing',dict(['linear','ease-in','ease-out','ease-in-out cubic']),o.easing),num('focusX','Focus X (0–1)',o.focusX,0,1),num('focusY','Focus Y (0–1)',o.focusY,0,1),select('transition','Hook → body',transitions,o.transition),num('transitionSeconds','Transition (s)',o.transitionSeconds,.15,1),select('endTransition','End fade',{none:'None',black:'Black',white:'White'},o.endTransition),num('endSeconds','End fade (s)',o.endSeconds,.15,1),select('audioIntensity','Sound intensity',dict(intensities),o.audioIntensity),select('soundId','Sound asset',{'':'None',...Object.fromEntries(data.sounds.map(s=>[s.id,s.name+(s.license?' · licensed':' · needs license')]))},o.soundId),num('soundVolume','Sound gain',o.soundVolume,0,.5),num('soundStart','Sound start (s)',o.soundStart,0,30),num('soundDuration','Sound length (s)',o.soundDuration,.05,3),field('soundLicense','License / ownership',o.soundLicense),field('headline','Optional hook headline',o.headline),field('captionOverride','Hook caption style override (JSON)',o.captionStyle?JSON.stringify(o.captionStyle):''))+
 checks(check('autoSound','Use licensed Brand Kit sound automatically',o.autoSound),check('outro','Keep master outro',o.outro));
}
function generateView(){
 const a=activeAnalysis(),o=generation;
 return '<section><h2>Generate hook variations</h2><p>Every version references the selected saved master. Controlled testing keeps body, branding and effects consistent. Creative exploration varies only selected effects.</p><form id="generation-form">'+
 grid(select('analysis','Analysis',Object.fromEntries(data.analyses.map(r=>[r.id,r.createdAt.slice(0,19).replace('T',' ')+' · '+r.masterId.slice(0,8)])),a?.id),select('style','Editing style',dict([...Object.keys(builtInStyles),...data.presets.map(p=>p.name)]),o.style),num('count','Variations (1–20)',o.count,1,20,1),select('strategy','Experiment',{controlled:'Controlled hook test',creative:'Creative exploration'},o.strategy),select('repeat','Repeated hook handling',{cold:'Cold open · retain body',seamless:'Extract original occurrence',condensed:'Condensed replay',recommend:'Continuity recommendation'},o.repeat),select('durationPreset','Hook duration preset',{'custom':'Custom / adaptive','1,2,3':'1–3 s','3,4,5':'3–5 s','5,6,8':'5–8 s','8,10,12':'8–12 s'},'custom'),num('min','Minimum hook (s)',o.min,1,30),num('target','Target hook (s)',o.target,1,30),num('max','Maximum hook (s)',o.max,1,30),num('maxDuration','Maximum final duration (optional)',o.maxDuration,1,7200),select('format','Default export format',formats,o.format),select('quality','Quality',{draft:'Draft',final:'Final'},o.quality))+
 checks(check('control','Include unmodified control',o.control),check('unique','Require unique nonoverlapping hooks',o.unique),check('trimBody','Explicitly permit body trimming',o.trimBody))+
 '<h3>Categories (none = all)</h3>'+multi('categories',dict(categories),o.categories)+'<h3>Creative variables</h3>'+multi('creative',dict(['motion','transition','sound']),o.creative)+
 '<details open><summary>Motion, transitions, sound and headline</summary>'+effectFields(o)+'</details><p>'+chosen.size+' manually selected candidates; with none selected, ranked hooks are used.</p><div class="row">'+button('generate','Generate variations','','primary')+button('clear-hooks','Clear selected hooks')+'</div>'+
 '<div class="row">'+button('defaults','Save project defaults')+button('series-defaults','Save series defaults')+button('kit-defaults','Save Brand Kit defaults')+button('save-style','Save / duplicate style')+button('export-style','Export style JSON')+button('import-style','Import style JSON')+button('license-sound','Record sound license')+'</div></form></section>';
}
function jobsFor(v){return data.jobs.filter(j=>j.variationId===v.id).reverse();}
function jobCard(j){return '<div class="job"><p>'+esc(j.format)+' · r'+j.revision+' · '+esc(j.preview?'Preview '+j.preview:'Export')+' · '+esc(j.stage||j.status)+' '+Math.round((j.progress??0)*100)+'%</p>'+
 (['running','queued'].includes(j.status)?'<progress max="1" value="'+(j.progress??0)+'"></progress>'+button('cancel-job','Cancel',j.id):'')+
 (j.error?'<p class="error">'+esc(j.error)+'</p>':'')+(j.warnings??[]).map(w=>'<p class="error">'+esc(w)+'</p>').join('')+
 (['failed','cancelled'].includes(j.status)?button('retry','Retry pinned revision',j.id):'')+
 (j.status==='completed'?'<div class="row"><a href="'+jobURL(j)+'/video?download">MP4 ↓</a><a href="'+jobURL(j)+'/thumbnail">Thumbnail ↓</a>'+(j.output?.captions?'<a href="'+jobURL(j)+'/captions">SRT ↓</a>':'')+'</div>':'')+'</div>';}
function reviewCard(v){
 const jobs=jobsFor(v),latest=jobs.find(j=>j.status==='completed'&&j.revision===v.revision),a=activeAnalysis(),available=data.analyses.filter(a=>a.masterId===v.masterId).flatMap(a=>a.results.flatMap(r=>r.hooks)),sound=data.sounds.find(s=>s.id===v.config.soundId);
 return '<article class="variation '+(selected.has(v.id)?'selected':'')+'"><div class="tools"><label class="check"><input type="checkbox" data-select="'+v.id+'" '+(selected.has(v.id)?'checked':'')+'><strong>'+esc(v.name)+'</strong></label><span class="tag">'+esc(v.status)+(v.locked?' · locked':'')+'</span></div>'+
 (latest?'<video controls playsinline preload="metadata" poster="'+jobURL(latest)+'/thumbnail" src="'+jobURL(latest)+'/video"></video>':'<div class="notice-box">Render a preview to compare playback.</div>')+
 '<h3>'+esc(v.hook?.transcript||v.hook?.title||'Original master · control')+'</h3><p>'+esc(v.hook?.category||v.kind)+' · '+(v.hook?sec(v.hook.start)+'–'+sec(v.hook.end)+' · '+pct(v.hook.attention)+' attention':'')+'</p>'+
 '<p>'+esc(v.config.motion)+' · '+esc(transitions[v.config.transition])+' · '+esc(sound?.name??'No sound effect')+'</p><p>Revision '+v.revision+' · '+(v.linked?'Linked':'Detached')+' · master '+esc(v.masterId.slice(0,8))+(v.masterId!==data.masterId?' (older)':'')+(latest?' · '+sec(latest.duration):'')+'</p>'+
 '<div class="row">'+button('approve','Approve',v.id)+button('reject','Reject',v.id)+button('preview-one','Preview',v.id)+button('export-one','Export',v.id)+button('lock',v.locked?'Unlock':'Lock',v.id)+button('duplicate','Duplicate',v.id)+'</div>'+
 '<details><summary>Edit variation</summary><form data-variation="'+v.id+'">'+field('name','Name',v.name)+
 select('hookId','Replace hook',{'':'Keep current',...Object.fromEntries(available.map(h=>[h.id,sec(h.start)+' · '+h.title]))},'')+
 (v.hook?grid(num('trimStart','Trim start',v.hook.start,v.hook.start,v.hook.end),num('trimEnd','Trim end',v.hook.end,v.hook.start,v.hook.end)):'')+
 effectFields(v.config)+select('repeat','Body strategy',{cold:'Cold open',seamless:'Extract',condensed:'Condense',recommend:'Continuity recommendation'},v.config.repeat)+
 '<h3>Lock components during regeneration</h3>'+multi('locks',dict(['hook','motion','peak','speed','focusX','focusY','easing','transition','transitionSeconds','endTransition','endSeconds','soundId','soundVolume','soundStart','soundDuration','headline','captionStyle','repeat','outro']),v.locks)+
 '<div class="row">'+button('edit','Save edits',v.id,'primary')+button('regenerate','Regenerate unlocked effects',v.id)+button(v.linked?'detach':'link',v.linked?'Detach':'Link',v.id)+button('sync','Sync latest master',v.id)+button('delete','Delete',v.id,'danger')+'</div>'+
 (v.historyRevisions.length?select('restoreRevision','Restore previous revision',dict(v.historyRevisions.map(String)),v.historyRevisions.at(-1))+button('restore','Restore',v.id):'')+'</form></details>'+
 '<details><summary>Performance · '+v.performance.length+' records</summary><form data-metrics="'+v.id+'">'+grid(field('platform','Platform',''),field('date','Published date','','date'),...Object.entries({views:'Views',retention3:'3s retention (%)',watchTime:'Avg watch (s)',completion:'Completion (%)',shares:'Shares',saves:'Saves',engagement:'Engagement',ctr:'CTR (%)'}).map(([k,l])=>num(k,l,null,0,1e12)))+button('performance','Record metrics',v.id)+'</form></details>'+jobs.slice(0,6).map(jobCard).join('')+'</article>';
}
function reviewView(){return '<section><div class="tools"><h2>Review &amp; compare</h2><a href="/api/'+path()+'-manifest">JSON manifest ↓</a></div><p>Preview actual encoded openings side-by-side. Approve before full export. Older jobs retain their pinned revisions.</p><form id="delivery-form">'+grid(select('preview','Comparison length',{3:'First 3 seconds',5:'First 5 seconds',10:'First 10 seconds',hook:'Hook only'},'5'),select('quality','Export quality',{draft:'Draft',final:'Final'},generation.quality))+multi('formats',formats,[generation.format])+'<div class="row">'+button('refresh','Refresh jobs')+button('select-all','Select all')+button('preview','Preview selected')+button('batch-approve','Approve selected')+button('batch-reject','Reject selected')+button('batch-delete','Delete selected')+button('export','Export selected','','primary')+button('export-approved','Export all approved')+'</div></form></section><div class="smart-grid">'+data.variations.map(reviewCard).join('')+'</div>';}
function libraryView(){return '<section><h2>Smart Clip Library</h2><p>Library entries reference original footage; media is not copied. Open the originating project for reuse and exports.</p>'+field('libraryFilter','Search library',filter)+'<div class="smart-grid">'+library.filter(h=>[h.title,h.transcript,h.tags,h.category,h.projectName].join(' ').toLowerCase().includes(filter.toLowerCase())).map(h=>'<article class="candidate"><span class="tag">'+esc(h.projectName)+'</span><blockquote>'+esc(h.transcript||h.title)+'</blockquote><p>'+esc(h.category)+' · '+sec(h.start)+'–'+sec(h.end)+' · '+esc(h.tags)+'</p><div class="row">'+(h.projectId===project?button('clip','Create clip',h.id)+button('favorite',h.favorite?'★ Favorite':'☆ Favorite',h.id)+button('tag','Tag / rate',h.id)+button('remove-clip','Remove',h.id):'<a href="/smart?project='+esc(h.projectId)+'">Open source project</a>')+'</div></article>').join('')+'</div></section>';}
function render(){if(!data)return;$('#tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));$('#workspace').innerHTML=({Analyze:analysisView,Generate:generateView,Review:reviewView,Library:libraryView}[tab])();status();}
function status(){const scan=data?.scan,jobs=data?.jobs??[];$('#status').innerHTML=(scan?'<div class="notice-box">'+esc(scan.stage)+(scan.error?' · '+esc(scan.error):'')+'</div>':'')+(jobs.some(j=>['queued','running'].includes(j.status))?'<div class="notice-box">'+jobs.filter(j=>['queued','running'].includes(j.status)).length+' render jobs active / queued</div>':'');}
async function refresh(full=true){data=await api(path());if(tab==='Library')library=(await api('smart/library')).items;if(full)render();else status();}
async function open(id){project=id;chosen.clear();selected.clear();analysisId=null;filter='';category='';history.replaceState(null,'','/smart?project='+id);$('#editor-link').href='/?project='+id;$('#series-link').href='/studio?project='+id;await refresh(false);generation={...data.preferences};render();}
function saveForms(){const a=$('#analysis-form'),g=$('#generation-form');if(a)analysis=fieldsFrom(a,analysis);if(g)generation=fieldsFrom(g,generation);}
async function switchTab(name){saveForms();tab=name;filter='';if(name==='Library')library=(await api('smart/library')).items;render();}
function delivery(ids,preview){const f=$('#delivery-form'),formats=[...f.querySelectorAll('[data-set="formats"]:checked')].map(e=>e.value),p=f.elements.preview.value;return {op:'render',ids,formats,quality:preview?'draft':f.elements.quality.value,...(preview?{preview:p==='hook'?'hook':Number(p)}:{})};}
function download(value,name){const u=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
async function action(act,id){
 saveForms();const v=data.variations.find(v=>v.id===id),a=activeAnalysis(),f=v&&document.querySelector('[data-variation="'+id+'"]');
 let payload;
 if(act==='refresh'){await refresh();return;}
 if(act==='analyze')payload={op:act,options:analysis};else if(act==='cancel-analysis')payload={op:act};
 else if(act==='choose-hook'){chosen.has(id)?chosen.delete(id):chosen.add(id);render();return;}
 else if(act==='clear-hooks'){chosen.clear();render();return;}
 else if(act==='to-generate'){await switchTab('Generate');return;}
 else if(act==='select-all'){selected=new Set(data.variations.map(v=>v.id));render();return;}
 else if(act==='save-clip')payload={op:'library',id};
 else if(act==='remove-clip')payload={op:'library',id,remove:true};
 else if(act==='favorite')payload={op:'library',id,favorite:!library.find(h=>h.id===id)?.favorite};
 else if(act==='tag'){const h=library.find(h=>h.id===id),tags=prompt('Search tags',h.tags);if(tags===null)return;const rating=prompt('Rating (0–5)',h.rating);if(rating===null)return;payload={op:'library',id,tags,rating:Number(rating)};}
 else if(act==='generate'){if(!a)throw Error('Analyze a master first.');payload={op:'generate',masterId:a.masterId,ids:[...chosen],options:generation};}
 else if(act==='clip')payload={op:'clip',id,options:generation};
 else if(['defaults','series-defaults','kit-defaults'].includes(act))payload={op:'save-defaults',scope:act==='defaults'?'project':act.split('-')[0],options:generation};
 else if(act==='license-sound'){if(!generation.soundId)throw Error('Select a sound asset first.');const sound=data.sounds.find(s=>s.id===generation.soundId),license=prompt('Sound license or ownership',sound?.license??generation.soundLicense);if(!license)return;const category=prompt('Sound category (e.g. Whoosh, Impact, Chime)',sound?.category??'');if(category===null)return;await api('series/sound-license',{id:generation.soundId,license,category});generation.soundLicense=license;await refresh();return;}
 else if(act==='save-style'){const name=prompt('Style name',generation.style+' copy');if(!name)return;await api('series/hook-presets',{name,options:{...generation,style:name}});await refresh();return;}
 else if(act==='export-style'){download({name:generation.style,options:generation},'hook-style.json');return;}
 else if(act==='import-style'){const input=document.createElement('input');input.type='file';input.accept='.json';input.onchange=async()=>{try{const p=JSON.parse(await input.files[0].text());await api('series/hook-presets',p);await refresh();notice('Preset imported');}catch(e){notice(e.message,true);}};input.click();return;}
 else if(act==='cancel-job'){await api('projects/'+project+'/jobs/'+id+'/cancel',{});await refresh();return;}
 else if(act==='retry')payload={op:'render',retry:id};
 else if(['preview','preview-one','export','export-one','export-approved'].includes(act))payload=delivery(act.endsWith('-one')?[id]:act==='export-approved'?data.variations.filter(v=>v.status==='approved').map(v=>v.id):[...selected],act.startsWith('preview'));
 else if(['approve','reject','batch-approve','batch-reject'].includes(act))payload={op:'approve',ids:act.startsWith('batch')?[...selected]:[id],status:act.endsWith('approve')?'approved':'rejected'};
 else if(['delete','batch-delete'].includes(act)){if(!confirm('Delete selected variation configurations? Completed exports remain.'))return;payload={op:'delete',ids:act==='delete'?[id]:[...selected]};}
 else if(['lock','duplicate','link','detach','restore','sync'].includes(act)){
  payload={op:act,id,revision:v.revision,locked:!v.locked};if(act==='restore')payload.revision=Number(f.elements.restoreRevision.value);
  // Sync can explicitly use a replacement from the current analysis if timing changed.
  if(act==='sync'&&a?.masterId===data.masterId&&v.masterId!==data.masterId&&chosen.size===1)payload.hookId=[...chosen][0];

 }
 else if(['edit','regenerate'].includes(act)){
  const o=fieldsFrom(f,v.config);if(act==='regenerate'){const preset=builtInStyles[v.config.style]??builtInStyles['Clean Executive'];Object.assign(o,preset);if(o.strategy==='creative')o.motion=motionNames[(motionNames.indexOf(v.config.motion)+1)%motionNames.length];}
  payload={op:act,id,revision:v.revision,name:f.elements.name.value,options:o,hookId:f.elements.hookId.value,locks:[...f.querySelectorAll('[data-set="locks"]:checked')].map(e=>e.value)};
  if(v.hook&&!payload.hookId&&(+f.elements.trimStart.value!==v.hook.start||+f.elements.trimEnd.value!==v.hook.end))payload.trim={start:+f.elements.trimStart.value,end:+f.elements.trimEnd.value};
 }else if(act==='performance'){const m=document.querySelector('[data-metrics="'+id+'"]');payload={op:act,id,...Object.fromEntries([...m.elements].filter(e=>e.name&&e.value!=='').map(e=>[e.name,e.type==='number'?Number(e.value):e.value]))};}
 if(!payload)return;
 const reply=await api(path(),payload);
 if(['generate','clip'].includes(act))tab='Review';
 await refresh();notice(reply.errors?.length?reply.errors.map(e=>e.error).join(' · '):'Saved',!!reply.errors?.length);
}
document.addEventListener('submit',e=>e.preventDefault());
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||busy)return;busy=true;try{if(b.dataset.tab)await switchTab(b.dataset.tab);else if(b.dataset.act)await action(b.dataset.act,b.dataset.id);}catch(err){notice(err.message,true);}finally{busy=false;}});
document.addEventListener('change',async e=>{const t=e.target;if(t.id==='project'){try{await open(t.value);}catch(err){notice(err.message,true);}return;}
 if(t.dataset.select){t.checked?selected.add(t.dataset.select):selected.delete(t.dataset.select);t.closest('article').classList.toggle('selected',t.checked);return;}
 if(t.name==='analysis'){saveForms();analysisId=t.value;chosen.clear();render();}
 if(t.name==='category'){category=t.value;render();}
 if(t.name==='filter'||t.name==='libraryFilter'){saveForms();filter=t.value;render();}
 if(t.name==='style'&&t.closest('#generation-form')){saveForms();const style=t.value;generation={...generation,...(builtInStyles[style]??data.presets.find(p=>p.name===style)?.options),style};render();}
 if(t.name==='durationPreset'&&t.value!=='custom'){saveForms();const [min,target,max]=t.value.split(',').map(Number);Object.assign(generation,{min,target,max});render();}
});
(async()=>{try{token=(await api('status')).token;const ps=(await api('projects')).projects;$('#project').innerHTML=opts(Object.fromEntries(ps.map(p=>[p.id,p.name])),new URLSearchParams(location.search).get('project'));if(!ps.length){$('#workspace').innerHTML='<section><h2>No saved project yet</h2><a href="/">Create a project in Editor</a></section>';return;}await open($('#project').value);setInterval(async()=>{if(busy||!data)return;const running=data.scan?.status==='running'||data.jobs.some(j=>['queued','running'].includes(j.status));if(!running)return;try{const old=data.scan?.status,oldJobs=data.jobs.map(j=>j.status).join();await refresh(false);if(old!==data.scan?.status||oldJobs!==data.jobs.map(j=>j.status).join()){if(!document.activeElement?.matches('input,textarea,select')&&![...document.querySelectorAll('video')].some(v=>!v.paused)&&!document.querySelector('details[open]')){saveForms();render();}}}catch(e){notice(e.message,true);}},1500);}catch(e){notice(e.message,true);}})();
