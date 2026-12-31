export function rapidControls({api,esc,state,saveNow,setBusy,notify,refreshProjects,render}){
  const dialog=document.createElement('dialog');
  dialog.id='rapid-settings';
  dialog.setAttribute('aria-label','Recording templates and watched folders');
  document.body.append(dialog);
  const $=s=>document.querySelector(s);
  let data,chosen=localStorage.getItem('rapid-template'),currentId;
  const options=(pairs,value)=>pairs.map(([key,label])=>'<option value="'+esc(key)+'"'+(key===value?' selected':'')+'>'+esc(label)+'</option>').join('');
  const choices=id=>options(data.templates.map(t=>[t.id,t.name]),id);
  const selected=()=>data.templates.find(t=>t.id===chosen)??data.templates[0];
  function choose(id){
    chosen=id;
    localStorage.setItem('rapid-template',id);
    mount();
  }
  function mount(){
    const p=state.project,nav=$('.stepper');
    if(!p||!nav||!data)return;
    if(currentId!==p.id){currentId=p.id;chosen=p.rapidTemplate||localStorage.getItem('rapid-template');}
    const t=selected();
    const bar=$('#rapid-bar')||document.createElement('section');
    bar.id='rapid-bar';
    const details=[t.captions&&'Captions',t.fillers&&'Fillers',t.pauses&&'Pauses',t.motion&&'Zooms',
      data.series.find(s=>s.id===t.campaignId)?.name].filter(Boolean);
    bar.innerHTML='<div><strong>Rapid Edit</strong><small>'+esc(details.join(' · ')||'Draft only')+'</small></div>'+
      '<select aria-label="Recording template">'+choices(t.id)+'</select>'+
      '<button class="secondary" type="button" id="rapid-config">Customize</button>'+
      (p.canUndoRapid?'<button type="button" class="secondary" id="rapid-undo">Undo rapid edit</button>':'')+
      '<button type="button" class="primary" id="rapid-run">Create review draft ↗</button>'+
      '<small role="status">'+esc(p.rapidWarnings?.join(' ')||(!p.clips.length?'Add footage to begin.':''))+'</small>';
    nav.before(bar);
    bar.querySelector('select').onchange=e=>choose(e.target.value);
    $('#rapid-config').onclick=()=>show(t);
    $('#rapid-run').onclick=()=>execute(false);
    if($('#rapid-undo'))$('#rapid-undo').onclick=()=>execute(true);
  }
  async function execute(undo){
    if(state.busy)return;
    if(!state.project.clips.length)return notify('Add footage before creating a draft.',true);
    const label=$('#rapid-bar [role=status]');
    label.textContent='Preparing draft…';
    setBusy(true);
    const timer=setInterval(async()=>{try{const status=await api('/api/rapid');if(status.stage)label.textContent=status.stage+'…';}catch{}},1300);
    try{
      await saveNow();
      const p=await api('/api/projects/'+state.project.id+'/rapid',{method:'POST',body:JSON.stringify({op:undo?'undo':'draft',id:selected().id})});
      Object.assign(state,{project:p,jobId:p.jobs.at(-1)?.id,step:undo?0:4,plan:null,revision:state.revision+1});
      render();await refreshProjects();
      notify(undo?'Previous settings restored.':'Draft queued. Check cuts and captions before final export.');
    }catch(e){label.textContent=e.message;notify(e.message,true);}
    finally{clearInterval(timer);setBusy(false);}
  }
  function show(t){
    const custom=!t.id.startsWith('starter-');
    const select=(key,label,values)=>'<label>'+label+'<select name="'+key+'">'+options(values,t[key])+'</select></label>';
    const toggle=(key,label)=>'<label class="rapid-check"><input type="checkbox" name="'+key+'" '+(t[key]?'checked':'')+'>'+label+'</label>';
    dialog.innerHTML='<form><div class="eyebrow">RAPID EDIT</div><h2>Recording templates</h2>'+
      '<label>Start from<select id="rapid-start">'+choices(t.id)+'</select></label>'+
      '<div class="rapid-grid"><label>Template name<input name="name" maxlength="70" required value="'+esc(t.name)+'"></label>'+
      select('campaignId','Series and brand',[['','Keep current branding'],...data.series.map(c=>[c.id,c.name+' · '+c.brand])])+
      select('aspect','Canvas for new layouts',[['vertical','Vertical 9:16'],['landscape','Landscape 16:9'],['portrait','Portrait 4:5'],['square','Square 1:1']])+
      select('source','Speech source',[['camera','Camera'],['voice','Voiceover']])+
      select('style','New caption style',[['','Series or default'],...data.styles.map(s=>[s,s])])+'</div>'+
      '<p>Existing captions and layouts take priority. Cuts remain editable in Captions. Review repeated takes manually.</p>'+
      '<div class="rapid-grid">'+toggle('captions','Generate or reuse captions')+toggle('motion','Transcript zooms')+
      toggle('pauses','Shorten pauses over 1.2 s')+toggle('fillers','Cut timed ums and uhs')+'</div>'+
      '<h3>Watched folder</h3><p>'+esc(data.root)+'/</p>'+
      '<label>Brand or Brand/Session<input name="folder" placeholder="DNY/AI-Sales" value="'+esc(t.folder)+'"></label>'+
      '<p>Saving a path imports existing and new videos as separate projects while the editor runs. Clear it to stop watching. Originals stay in place.</p>'+
      toggle('auto','Create a draft after each import')+
      '<div id="rapid-feedback" role="alert"></div><div class="dialog-actions"><button type="button" class="secondary" id="rapid-close">Close</button>'+
      (custom?'<button type="button" class="secondary" id="rapid-delete">Delete template</button><button type="submit" value="copy" class="secondary">Save copy</button>':'')+
      '<button class="primary" type="submit" value="save">'+(custom?'Save changes':'Save template')+'</button></div></form><div id="rapid-events"></div>';
    $('#rapid-close').onclick=()=>dialog.close();
    $('#rapid-start').onchange=e=>show(data.templates.find(x=>x.id===e.target.value));
    const form=dialog.querySelector('form');
    async function update(op,copy){
      const template=Object.fromEntries(new FormData(form));
      for(const item of form.querySelectorAll('[type=checkbox]'))template[item.name]=item.checked;
      if(template.folder&&template.auto&&template.source==='voice'&&(template.captions||template.pauses)&&op==='save'){
        $('#rapid-feedback').textContent='Automatic drafts need camera sound. Add your voiceover after import instead.';return;
      }
      try{
        const id=custom&&!copy?t.id:undefined;
        data=await api('/api/rapid',{method:'POST',body:JSON.stringify({op,id,template})});
        choose(op==='delete'?data.templates[0].id:data.templates.at(-1).id);
        dialog.close();notify(op==='delete'?'Template removed. Recordings kept.':'Recording template saved.');
      }catch(e){$('#rapid-feedback').textContent=e.message;}
    }
    form.onsubmit=e=>{e.preventDefault();update('save',e.submitter?.value==='copy');};
    if(custom)$('#rapid-delete').onclick=()=>{if(confirm('Delete this template and stop watching its folder? Files and projects will stay in place.'))update('delete');};
    events(data);
    if(!dialog.open)dialog.showModal();
  }
  function events(d){
    $('#rapid-events').innerHTML=d.errors.map(s=>'<p class="error-text">'+esc(s)+'</p>').join('')+
      d.events.map(e=>'<p>'+esc(e.name)+' · '+esc(e.status)+'</p>').join('');
  }
  async function load(){
    data=await api('/api/rapid');mount();
  }
  $('#rapid-open').onclick=async()=>{try{if(!state.busy){await load();show(selected());}}catch(e){notify(e.message,true);}};
  let last='';
  setInterval(async()=>{
    if(state.busy||!data||(!dialog.open&&!data.templates.some(t=>t.folder)))return;
    try{
      const d=await api('/api/rapid');
      if(dialog.open)events(d);
      const signature=JSON.stringify([d.events,d.errors]);
      if(signature!==last){
        last=signature;await refreshProjects();
        if(d.errors.length)notify(d.errors[0],true);
        else if(d.events.length)notify(d.events[0].name+' · '+d.events[0].status);
      }
    }catch(e){notify(e.message,true);}
  },5000);
  return {load,mount};
}
