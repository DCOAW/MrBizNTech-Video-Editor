import {easings} from './zoom.mjs';
import {emptyStudio,newLayer,newGroup,kinds,sections,roles,ctaStyles,motions,arrangements,setArrangement,brandExample,groupPreset,insertPreset,resolveTopics,phaseSpec,worldBox,parentBox,relative,nested,sectionBox,validateBrand,activeAt} from './brand-layers.mjs';
import {fonts} from './overlay-design.mjs';
import {guideRects,textAlignments} from './canvas-layout.mjs';
import {logoBytes} from './logo.js';

const labels=list=>Object.fromEntries(list.map(k=>[k,k]));
const choices=(list,selected,esc)=>Object.entries(list).map(([id,name])=>'<option value="'+esc(id)+'" '+(id===String(selected)?'selected':'')+'>'+esc(name)+'</option>').join('');
export function brandEditor({screen,p,api,changed,esc,notify,refresh,redraw,layout,time,duration,library,isOpen,seek,canvas}){
  let selected='',groupMode=false,groupId='',drag=null;
  const state=()=>p.settings.branded??emptyStudio();
  const current=()=>state().layers.find(l=>l.id===selected);
  const group=()=>state().groups.find(g=>g.id===groupId);
  const target=()=>groupMode?group():current();
  const root=()=>screen.querySelector('[data-inspector]');
  const btn=(act,label)=>'<button type="button" class="secondary" data-brand-action="'+act+'">'+label+'</button>';
  const sel=(k,label,items,v)=>'<label>'+label+'<select data-brand="'+k+'">'+choices(items,v,esc)+'</select></label>';
  const field=(k,label,v,type='number')=>'<label>'+label+'<input data-brand="'+k+'" type="'+type+'" '+(type==='number'?'step="any"':'')+' value="'+esc(v??'')+'"></label>';
  const area=(k,label,v)=>'<label>'+label+'<textarea rows="2" data-brand="'+k+'">'+esc(v)+'</textarea></label>';
  const toggle=(k,label,v)=>'<label class="lay-check"><input type="checkbox" data-brand="'+k+'" '+(v?'checked':'')+'>'+label+'</label>';
  const grid=(...s)=>'<div class="lay-grid">'+s.join('')+'</div>';
  const actions=(...s)=>'<div class="brand-actions">'+s.join('')+'</div>';
  const detail=(label,content)=>'<details data-bdetail="'+label+'"><summary>'+label+'</summary>'+content+'</details>';
  function remember(s=state()){p.settings.branded=validateBrand(s);changed();}
  function pick(l){selected=l?.id??'';groupMode=false;groupId=l?.group??groupId;}
  function coords(o){
    return grid(...Object.entries(o.box).map(([k,v])=>field('box.'+k,{x:'X (%)',y:'Y (%)',w:'Width (%)',h:'Height (%)'}[k],+(v*100).toFixed(3))));
  }
  function timing(l){
    const names={still:'None',fade:'Fade',rise:'Rise (legacy)',slide:'Slide (legacy)',zoom:'Zoom (legacy)',...Object.fromEntries(motions.slice(5).map(m=>[m,m[0].toUpperCase()+m.slice(1)]))};
    const curves={legacy:'Original ease-out',...labels(Object.keys(easings))};
    const edge=(key,label)=>grid(sel(key,label,names,l[key]),field(key+'Duration',label+' duration (s)',l[key+'Duration']??l.motionSeconds),field(key+'Delay',label+' delay (s)',l[key+'Delay']??0),sel(key+'Ease',label+' easing',curves,l[key+'Ease']??'legacy'))+btn('preview-'+key,'Preview '+label.toLowerCase());
    const cues=(p.captionTrack?.cues??[]).filter(c=>c.id),choices={'':'Manual timestamps',...Object.fromEntries(cues.map(c=>[c.id,c.start.toFixed(2)+' s · '+c.text.slice(0,55)]))};
    const links=['headline','topic'].includes(l.kind)?grid(sel('firstCue','Transcript start',choices,l.transcriptLink?.first??''),sel('lastCue','Through transcript segment',choices,l.transcriptLink?.last??'')):'';
    const span=resolveTopics({layers:[l]},cues).layers[0];
    return grid(field('start','Start (s)',span.start),field('end','End (s) · blank for full video',span.end),field('duration','Display duration (s)',+((span.end??duration())-span.start).toFixed(3)),field('track','Track name',l.track,'text'),field('opacity','Layer opacity (0–1)',l.opacity))+links+edge('enter','Entrance')+edge('exit','Exit')+btn('stop-preview','Stop preview');
  }
  function textStyle(l){
    const s=l.style,num=(k,label)=>field('style.'+k,label,s[k]),color=(k,label)=>field('style.'+k,label,s[k],'color');
    return detail('Typography',grid(sel('style.font','Font family',Object.fromEntries(Object.entries(fonts).map(([k,v])=>[k,v.label])),s.font),num('weight','Weight (100–900)'),num('size','Font size (px at 1080)'),num('spacing','Letter spacing (px)'),num('leading','Line spacing (×)'),color('color','Text color'),num('maxWidth','Maximum width (%)'),num('lines','Maximum lines'),toggle('style.wrap','Wrap text',s.wrap),toggle('style.autoFit','Auto-fit size',s.autoFit)))
      +detail('Line and phrase styles',l.overrides.map((r,i)=>'<fieldset class="brand-rule"><legend>Override '+(i+1)+'</legend>'+grid(field('rule.'+i+'.line','Line (0 for any)',r.line),field('rule.'+i+'.phrase','Exact phrase',r.phrase,'text'),field('rule.'+i+'.color','Color',r.color??s.color,'color'),field('rule.'+i+'.weight','Weight',r.weight??s.weight))+btn('remove-rule-'+i,'Remove override')+'</fieldset>').join('')+actions(btn('add-rule','Add line override'),btn('phrase','Style selected phrase')))
      +detail('Panel, border and effects',grid(color('background','Background'),num('backgroundOpacity','Background opacity (0–1)'),num('padding','Padding (px)'),num('radius','Corner radius'),num('border','Border width'),color('borderColor','Border color'),num('stroke','Text stroke'),color('strokeColor','Stroke color'),num('shadow','Drop shadow'),color('shadowColor','Shadow color'),color('accent','First accent'),color('second','Second accent')));
  }
  function roleOf(id){
    const lib=library(),campaign=lib.campaigns?.find(c=>c.id===p.episode?.campaignId);
    const kit=lib.kits?.find(k=>k.id===campaign?.kitId)??lib.kits?.find(k=>k.logoRoles?.[id]);
    return kit?.logoRoles?.[id];
  }
  function inspector(l,s){
    if(!l)return '';
    const groupOptions={'':'Ungrouped',...Object.fromEntries(s.groups.map(g=>[g.id,g.name]))};
    const logo=l.kind==='logo',shape=['gradient','divider','panel'].includes(l.kind);
    return '<h3>'+esc(l.name)+'</h3>'+grid(toggle('visible','Visible',l.visible),toggle('locked','Lock layer',l.locked))
      +'<fieldset '+(l.locked?'disabled':'')+'>'+field('name','Layer name',l.name,'text')
      +(!logo&&!shape&&l.kind!=='captions'?area('text',l.kind==='cta'?'CTA headline':'Text',l.text):'')
      +(!logo&&!shape&&l.kind!=='captions'?sel('style.align','Text alignment',textAlignments,l.style.align):'')
      +(l.kind==='captions'?sel('captionAlign','Caption alignment',{'':'Use caption style',...textAlignments},l.captionAlign??''):'')
      +(l.kind==='cta'?sel('ctaStyle','CTA style',ctaStyles,l.ctaStyle)+area('subtitle','Supporting line',l.subtitle)+field('url','Website URL',l.url,'text')+(l.ctaStyle==='icon'?field('icon','Icon or symbol',l.icon,'text'):''):'')
      +(logo?sel('assetId','Logo asset',{'':'Select asset',...Object.fromEntries(library().assets.filter(a=>a.type==='logos').map(a=>[a.id,a.name+(roleOf(a.id)?' · '+roleOf(a.id):'')]))},l.assetId)
        +'<label class="secondary lay-upload">Upload logo<input type="file" accept=".png,.webp,.svg" data-brand-file></label>'
        +grid(sel('role','Brand role',labels(roles),l.role),toggle('lockRatio','Lock box ratio',l.lockRatio))+field('episodes','Episode numbers · blank for all',l.episodes.join(', '),'text'):'')
      +detail('Placement and group',grid(sel('section','Move to section',sections,l.group?s.groups.find(g=>g.id===l.group).section:l.section),sel('group','Group membership',groupOptions,l.group))+coords(l)+sel('safe','Align to active safe guides',{'':'Choose…',left:'Left',right:'Right',top:'Top',bottom:'Bottom',center:'Center'},''))
      +detail('Timing and motion',timing(l))+(!logo&&l.kind!=='captions'?textStyle(l):'')
      +actions(btn('back','Move backward'),btn('front','Move forward'),btn('duplicate','Duplicate'),btn('delete','Delete layer'))+'</fieldset>';
  }
  function groups(s){
    const g=group(), options=Object.fromEntries(s.groups.map(g=>[g.id,g.name]));
    return sel('groupId','Component groups',{'':'Select group',...options},groupId)+actions(btn('new-group','New group'),...(g?[btn('edit-group','Edit group'),btn('save-group','Save group as preset')]:[]))
      +(groupMode&&g?'<h3>'+esc(g.name)+'</h3>'+field('groupName','Group name',g.name,'text')+sel('groupSection','Group section',sections,g.section)+coords(g)+actions(btn('ungroup','Dissolve group'),btn('done-group','Back to layer')):'')
      +sel('restore','Saved components',{'':'Insert saved group…',...Object.fromEntries((library().brandGroups??[]).map(row=>[row.id,row.name]))},'');
  }
  function html(){
    const s=state();if(!current()&&s.layers.length)pick(s.layers.at(-1));
    return '<div class="brand-inspector"><h3>Branded content studio</h3>'
      +sel('arrange','Arrangement',{'':'Choose arrangement…',...arrangements},'')
      +grid(sel('new','Layer type',kinds,'headline'),btn('add','Add layer'))
      +'<div class="brand-stack" aria-label="Layer stack">'+s.layers.slice().reverse().map(l=>'<button type="button" data-brand-pick="'+l.id+'" aria-pressed="'+(!groupMode&&l.id===selected)+'"><strong>'+esc(l.name)+'</strong><small>'+esc(l.locked?'Locked':!l.visible?'Hidden':l.track)+'</small></button>').join('')+'</div>'
      +actions(btn('example','Insert DNY header and footer'))
      +detail('Reusable components',groups(s))+(!groupMode?inspector(current(),s):'')+'</div>';
  }
  function timeline(){
    const host=screen.querySelector('[data-brand-timeline]');host.hidden=!isOpen();if(!isOpen())return;
    const s=resolveTopics(state(),p.captionTrack?.cues),d=Math.max(.033,duration());
    host.innerHTML='<h3>Overlay timeline</h3>'+s.layers.map(l=>{
      return '<button data-brand-track="'+l.id+'" title="'+esc(l.name)+'"><span>'+esc(l.track)+'</span><span class="brand-lane"><i></i></span><small>'+l.start.toFixed(2)+'–'+(l.end??d).toFixed(2)+'s</small></button>';
    }).join('');
    host.querySelectorAll('.brand-lane i').forEach((bar,i)=>{
      const l=s.layers[i],left=Math.min(100,l.start/d*100);
      bar.style.left=left+'%';bar.style.width=Math.max(0,Math.min(d,l.end??d)/d*100-left)+'%';
    });
    host.style.setProperty('--playhead',Math.min(100,time()/d*100)+'%');
  }
  function drawGuides(c,w,h,issues){
    const el=screen.querySelector('[data-brand-warnings]');el.hidden=!isOpen()||!issues.length;
    el.textContent=issues.slice(0,6).join(' ');if(!isOpen())return;
    const host=screen.querySelector('[data-brand-timeline]');host.style.setProperty('--playhead',Math.min(100,time()/Math.max(.033,duration())*100)+'%');
    const b=selectedBox();if(!b)return;
    c.save();c.lineWidth=2;c.strokeStyle='#bff57c';c.setLineDash([5,3]);c.strokeRect(b.x*w,b.y*h,b.w*w,b.h*h);
    if(!target()?.locked){c.fillStyle=c.strokeStyle;c.fillRect((b.x+b.w)*w-4,(b.y+b.h)*h-4,8,8);}c.restore();
  }
  function selectedBox(){return groupMode&&group()?nested(sectionBox(group().section,layout()),group().box):current()?worldBox(state(),current(),layout()):null;}
  function resetView(){
    const opened=[...root().querySelectorAll('details[open]')].map(el=>el.dataset.bdetail);
    refresh();root().querySelectorAll('details').forEach(el=>{el.open=opened.includes(el.dataset.bdetail)||(groupMode&&el.dataset.bdetail==='Reusable components');});
  }
  function change(key,val,s){
    const l=current(),g=group(),obj=target();
    if(key==='new')return;
    if(key==='arrange'){if(val){setArrangement(s,val);pick(s.layers.find(l=>l.kind==='headline'));}return;}
    if(key==='groupId'){groupId=val;groupMode=!!val;return;}
    if(key==='restore'){const row=library().brandGroups?.find(x=>x.id===val);if(row)pick(insertPreset(s,row.preset));return;}
    if(key==='groupName'){g.name=val;return;}if(key==='groupSection'){g.section=val;return;}
    if(key.startsWith('box.')){
      const side=key.slice(4),n=val/100;
      if(!groupMode&&l.kind==='logo'&&l.lockRatio&&['w','h'].includes(side)){const other=side==='w'?'h':'w';obj.box[other]*=n/obj.box[side];}
      obj.box[side]=n;return;
    }
    if(!l||l.locked&&key!=='locked')return;
    if(key==='safe'&&val){
      const [w,h]=[canvas.width,canvas.height], guides=layout()?guideRects(layout(),w,h):[],b=worldBox(s,l,layout());
      const x=Math.max(0,...guides.map(r=>r.x/w)),y=Math.max(0,...guides.map(r=>r.y/h));
      const right=Math.min(1,...guides.map(r=>(r.x+r.w)/w)),bottom=Math.min(1,...guides.map(r=>(r.y+r.h)/h));
      if(val==='left')b.x=x;if(val==='right')b.x=right-b.w;if(val==='top')b.y=y;if(val==='bottom')b.y=bottom-b.h;
      if(val==='center'){b.x=(x+right-b.w)/2;b.y=(y+bottom-b.h)/2;}
      l.box=relative(b,parentBox(s,l,layout()));return;
    }
    if(key==='group'){const b=worldBox(s,l,layout());l.group=val;groupId=val;l.box=relative(b,parentBox(s,l,layout()));return;}
    if(key==='section'){l.section=val;l.group='';l.box={x:0,y:0,w:1,h:1};return;}
    if(key==='captionAlign'){if(val)l.captionAlign=val;else delete l.captionAlign;return;}
    if(key==='assetId'){l.assetId=val;l.role=roleOf(val)??l.role;return;}
    if(key==='episodes'){l.episodes=val.trim()?val.split(',').map(v=>Number(v.trim())):[];return;}
    if(key==='firstCue'||key==='lastCue'){
      if(!val){delete l.transcriptLink;return;}
      const link={first:val,last:val,...l.transcriptLink,[key==='firstCue'?'first':'last']:val};
      const cues=p.captionTrack.cues,a=cues.find(c=>c.id===link.first),b=cues.find(c=>c.id===link.last);
      if(!a||!b||b.start<a.start){if(key==='firstCue')link.last=val;else throw Error('Choose an ending caption after the first.');}
      l.transcriptLink=link;const resolved=resolveTopics({layers:[l]},cues).layers[0];l.start=resolved.start;l.end=resolved.end;return;
    }
    if(['start','end','duration'].includes(key))delete l.transcriptLink;
    if(key==='duration'){l.end=l.start+val;return;}
    if(key==='end'){l.end=val===''?null:Number(val);return;}
    if(key.startsWith('rule.')){const [,i,k]=key.split('.');l.overrides[i][k]=val;return;}
    if(key.startsWith('style.'))l.style[key.slice(6)]=val;else l[key]=val;
  }
  screen.addEventListener('input',e=>{
    const key=e.target.dataset.brand,l=current();
    if(!l||l.locked||!['text','subtitle','url','icon'].includes(key))return;
    if(e.target.value.length>{text:2000,subtitle:450,url:250,icon:16}[key])return;
    l[key]=e.target.value;remember();redraw();
  });
  screen.addEventListener('change',async e=>{
    const el=e.target,key=el.dataset.brand,file=el.files?.[0];if(!key&&!el.hasAttribute('data-brand-file'))return;
    e.stopPropagation();
    if(['text','subtitle','url','icon'].includes(key)&&current()?.[key]===el.value)return;
    const s=state(),before=structuredClone(s);
    try{
      if(!key){if(!file)return;const layer=current();const asset=await api('/api/series/assets?'+new URLSearchParams({type:'logos',name:file.name}),{method:'POST',headers:{'Content-Type':'image/png'},body:await logoBytes(file)});library().assets.push(asset);layer.assetId=asset.id;}
      else if(key==='new')return;
      else change(key,el.type==='checkbox'?el.checked:el.type==='number'&&key!=='end'?el.valueAsNumber:el.value,s);
      if(key!=='groupId')remember(s);resetView();
    }catch(err){p.settings.branded=before;resetView();notify(err.message,true);}
  });
  let selection='',animationFrame=0;
  screen.addEventListener('select',e=>{if(e.target.dataset.brand==='text')selection=e.target.value.slice(e.target.selectionStart,e.target.selectionEnd);});
  screen.addEventListener('click',async e=>{
    const button=e.target.closest('button');if(!button)return;
    const {brandAction:a,brandPick,brandTrack}=button.dataset,s=state();
    if(brandPick||brandTrack){const l=s.layers.find(l=>l.id===(brandPick||brandTrack));pick(l);if(brandTrack)seek(resolveTopics({layers:[l]},p.captionTrack?.cues).layers[0].start);resetView();return;}
    if(!a)return;
    const l=current(),g=group(),before=structuredClone(s);
    try{
      if(a==='stop-preview'){cancelAnimationFrame(animationFrame);return;}
      if(a==='preview-enter'||a==='preview-exit'){
        cancelAnimationFrame(animationFrame);const side=a.slice(8),span=resolveTopics({layers:[l]},p.captionTrack?.cues).layers[0],end=Math.min(duration(),span.end??duration());
        const spec=phaseSpec(span,side,span.start,end),window=spec.delay+spec.duration+.15;
        const start=side==='enter'?span.start:Math.max(span.start,end-window),until=side==='enter'?Math.min(end,start+window):end,now=performance.now();
        function tick(t){if(!screen.isConnected||!isOpen())return;const v=start+(t-now)/1000;seek(Math.min(v,until));if(v<until)animationFrame=requestAnimationFrame(tick);}
        animationFrame=requestAnimationFrame(tick);return;
      }
      if(a==='add'){
        const type=root().querySelector('[data-brand=new]').value;
        const section={series:'header',headline:'header',speaker:'lower',lower:'lower',topic:'upper',cta:'cta',captions:'lower',logo:'header'}[type]??'free';
        const layer=newLayer(type,section);if(groupMode&&g)layer.group=g.id;
        s.layers.push(layer);pick(layer);
      }else if(a==='example')pick(insertPreset(s,brandExample()));
      else if(a==='new-group'){const group=newGroup('Header group','header');s.groups.push(group);groupId=group.id;groupMode=true;}
      else if(a==='edit-group')groupMode=true;
      else if(a==='done-group')groupMode=false;
      else if(a==='save-group'){const row=await api('/api/series/brand-groups',{method:'POST',body:JSON.stringify({preset:groupPreset(s,g.id)})});(library().brandGroups??=[]).push(row);notify('Group saved to workspace.');}
      else if(a==='ungroup'){
        for(const l of s.layers.filter(l=>l.group===g.id)){const b=worldBox(s,l,layout());l.section='free';l.box=b;l.group='';}
        s.groups.splice(s.groups.indexOf(g),1);groupId='';groupMode=false;
      }else if(l&&!l.locked){
        const i=s.layers.indexOf(l);
        if(a==='duplicate'){const copy={...structuredClone(l),id:crypto.randomUUID(),name:l.name.slice(0,90)+' copy'};s.layers.splice(i+1,0,copy);pick(copy);}
        if(a==='delete'){s.layers.splice(i,1);pick(s.layers[Math.min(i,s.layers.length-1)]);}
        if(a==='front'||a==='back'){const j=i+(a==='front'?1:-1);if(s.layers[j])[s.layers[i],s.layers[j]]=[s.layers[j],s.layers[i]];}
        if(a==='add-rule')l.overrides.push({line:1,phrase:'',color:'#ffa630',weight:700});
        if(a==='phrase'){if(!selection||!l.text.includes(selection))throw Error('Select a phrase in the Text field first.');l.overrides.push({line:0,phrase:selection,color:'#ffa630',weight:700});}
        if(a.startsWith('remove-rule-'))l.overrides.splice(Number(a.slice(12)),1);
      }
      remember(s);resetView();
    }catch(err){p.settings.branded=before;resetView();notify(err.message,true);}
  });
  const point=e=>{const b=canvas.getBoundingClientRect();return [(e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height];};
  for(const event of ['pointerdown','pointermove','pointerup','pointercancel'])canvas.addEventListener(event,e=>{
    if(!isOpen())return;e.stopImmediatePropagation();
    const [x,y]=point(e),s=state();
    if(event==='pointerdown'){
      let b=selectedBox();const r=canvas.getBoundingClientRect();
      const resize=b&&Math.abs(x-b.x-b.w)<12/r.width&&Math.abs(y-b.y-b.h)<12/r.height;
      if(!resize&&!groupMode){const hit=s.layers.slice().reverse().find(l=>{const b=worldBox(s,l,layout());return activeAt(l,time(),p.episode?.number)&&!l.locked&&x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h;});if(!hit)return;pick(hit);b=selectedBox();}
      const obj=target();if(!b||!obj||obj.locked||(!resize&&(x<b.x||y<b.y||x>b.x+b.w||y>b.y+b.h)))return;
      drag={x,y,b,resize,old:{...obj.box},parent:groupMode?sectionBox(obj.section,layout()):parentBox(s,obj,layout())};canvas.setPointerCapture(e.pointerId);resetView();
    }else if(drag&&event==='pointermove'){
      const obj=target(),{b,parent}=drag,box={...b},dx=x-drag.x,dy=y-drag.y;
      if(drag.resize){box.w=Math.max(.006,b.w+dx);box.h=!groupMode&&obj.kind==='logo'&&obj.lockRatio?box.w*b.h/b.w:Math.max(.006,b.h+dy);}
      else{box.x+=dx;box.y+=dy;}
      const local=relative(box,parent);if(local.w<=32&&local.h<=32&&Math.abs(local.x)<=16&&Math.abs(local.y)<=16)obj.box=local;
      redraw();
    }else if(drag){if(event==='pointercancel')target().box=drag.old;else remember();drag=null;resetView();}
  },true);
  return {html,timeline,drawGuides};
}
