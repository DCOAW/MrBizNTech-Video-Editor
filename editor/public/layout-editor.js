import {parseCaptions} from './series.mjs';
import {brandEditor} from './brand-editor.js';
import {drawContent,precisionProject,ownsCaptions,brandAssets} from './brand-draw.mjs';
import {newLayout,checkLayout,dimensions,layerNames,guideNames,textAlignments,alignLayoutText,rect,guideRects,paintLayout} from './canvas-layout.mjs';
import {backgroundBytes,logoBytes} from './logo.js';
import {loadFonts,drawOverlay} from './caption-editor.js';
import {drawStudio} from './series-draw.mjs';
import {textZones} from './text-layout.mjs';
import {cameraAt} from './zoom.mjs';

export function layoutEditor({p,screen,api,saveNow,changed,notify,esc}){
  const $=s=>screen.querySelector(s), settings=p.settings;
  const originalFraming=()=>{const layout=newLayout();layout.video.fit=settings.framing;return layout;};
  let l=settings.layout??originalFraming(), selected='video',tab='Layer',platform='reels',projectInfo,library={assets:[],layouts:[]};
  let soundCues;
  let drag,activeId,poster,time=0;
  const images=new Map(),root='/api/projects/'+p.id;
  const current=()=>l.layers.find(p=>p.id===selected);
  const size=()=>dimensions(l,settings.aspect);
  const btn=(action,text)=>`<button class="secondary" data-layout-action="${action}">${text}</button>`;
  const options=(choices,value)=>Object.entries(choices).map(([k,v])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(v)}</option>`).join('');
  const sel=(key,name,choices,value)=>`<label>${name}<select data-layout="${key}">${options(choices,value)}</select></label>`;
  const field=(key,name,value,type='number',attrs='')=>`<label>${name}<input data-layout="${key}" type="${type}" value="${esc(value)}" ${type==='number'?'step="any"':''} ${attrs}></label>`;
  const toggle=(key,name,on)=>`<label class="lay-check"><input data-layout="${key}" type="checkbox" ${on?'checked':''}>${name}</label>`;
  const group=(...items)=>'<div class="lay-grid">'+items.join('')+'</div>';
  const swatch=(k,name,v)=>group(field(k,name,v,'color'),field(k,'HEX',v,'text','maxlength="7"'));
  const assetOptions=type=>Object.fromEntries([['','Choose an image'],...library.assets.filter(a=>a.type===type).map(a=>[a.id,a.name])]);
  const stageTitle='Canvas preview';
  screen.innerHTML=`<div class="section-heading"><div><h2>Canvas layout</h2><p class="description">Frame your footage and place the graphics around it.</p></div></div>
  <div class="lay-work"><section class="panel lay-stage"><div class="lay-bar"><strong>${stageTitle}</strong><span data-dims></span></div>
    <div class="lay-board"><div class="lay-frame"><canvas data-art aria-label="Canvas composition"></canvas><canvas data-guides aria-label="Drag or resize selected layer"></canvas></div></div>
    <label class="lay-clock">Preview time <input data-time type="range" min="0" max="1" step=".033333" value="0"><output>0.00s</output></label>
    <p class="field-hint" data-preview-status></p><p class="brand-warnings" data-brand-warnings role="status" hidden></p><section data-brand-timeline hidden></section></section>
    <section class="panel lay-tools"><div data-format></div><div class="lay-tabs">${['Layer','Background','Guides','Branded'].map(t=>btn('tab-'+t,t)).join('')}</div><div data-inspector></div></section></div>`;
  const art=$('[data-art]'),ui=$('[data-guides]'),video=document.createElement('video');
  const duration=()=>projectInfo?.duration??(p.clips.reduce((sum,c)=>sum+c.outSeconds-c.inSeconds,0)||10);
  const setTime=t=>{time=Math.max(0,Math.min(duration()-1/30,t));$('[data-time]').value=time;$('output').textContent=time.toFixed(2)+'s';seek();};
  const branded=brandEditor({screen,p,api,changed,esc,notify,refresh:controls,redraw:paint,layout:()=>settings.layout,time:()=>time,duration,library:()=>library,isOpen:()=>tab==='Branded',seek:setTime,canvas:ui});
  let hasFrame=false,frameCallback;
  video.className='lay-source';video.setAttribute('aria-hidden','true');screen.append(video);
  video.muted=true; video.playsInline=true;video.preload='auto';
  video.onloadedmetadata=()=>seek();video.onerror=()=>paint();video.onseeked=()=>paint();video.onloadeddata=()=>paint();
  function remember(){
    checkLayout(l);settings.layout=l;changed();dimensionsLabel();paint();
  }
  function dimensionsLabel(){
    const [w,h]=size();$('[data-dims]').textContent=w+' × '+h+(settings.layout?'':' · Original framing');
    const k=Math.min(1,600/Math.max(w,h));
    const pw=Math.max(2,Math.round(w*k)),ph=Math.max(2,Math.round(h*k));
    if(art.width!==pw||art.height!==ph)for(const c of [art,ui]){c.width=pw;c.height=ph;}
    $('.lay-frame').style.aspectRatio=w+' / '+h;
    $('.lay-frame').style.width='min(100%, '+(Math.min(520,Math.round(500*w/h)))+'px)';
  }
  function controls(){
    const labels={vertical:'9:16 · 1080 × 1920',landscape:'16:9 · 1920 × 1080',portrait:'4:5 · 1080 × 1350',square:'1:1 · 1080 × 1080',custom:'Custom dimensions'};
    $('[data-format]').innerHTML=sel('format','Output canvas',labels,l.custom?'custom':settings.aspect)
      +(l.custom?group(field('cw','Width (px)',l.custom[0]),field('ch','Height (px)',l.custom[1])):'')
      +sel('preset','Starting layout',{'':'Choose layout…',dny:'DNY landscape to vertical',compact:'DNY compact advertising',full:'Full canvas',...Object.fromEntries((library.layouts??[]).map(s=>[s.id,s.name]))},'')
      +`<div class="lay-actions">${btn('save','Save as preset')}${btn('reset','Reset layout')}</div>`;
    screen.querySelectorAll('.lay-tabs button').forEach(el=>el.setAttribute('aria-pressed',el.textContent===tab));
    $('[data-format]').hidden=tab==='Branded';
    branded.timeline();
    if(tab==='Branded'){loadAssets();$('[data-inspector]').innerHTML=branded.html();dimensionsLabel();paint();return;}
    const p=current(),v=l.video,g=l.guides[platform],[w,h]=size(),box=rect(p,w,h);
    let html='';
    if(tab==='Layer'){
      html=sel('layer','Selected layer',Object.fromEntries(l.layers.map(p=>[p.id,layerNames[p.id]])),selected)
        +group(toggle('visible','Visible',p.visible),toggle('locked','Lock layer',p.locked))
        +`<fieldset ${p.locked?'disabled':''}>`
        +group(...['x','y','w','h'].map((k,i)=>field(k,['X (px)','Y (px)','Width (px)','Height (px)'][i],box[k])))
        +group(sel('align','Align layer box to canvas',{'':'Choose…',left:'Left',cx:'Center horizontally',right:'Right',top:'Top',cy:'Center vertically',bottom:'Bottom'},''),
          sel('order','Layer order',{'':'Choose…',up:'Move forward',down:'Move backward'},''));
      if(selected==='video'){
        html+=group(sel('fit','Fit mode',{contain:'Contain',cover:'Cover',custom:'Custom stretch'},v.fit),field('scale','Scale (%)',Math.round(v.scale*100)),
          toggle('ratio','Lock aspect ratio',v.lockRatio),toggle('flip','Horizontal flip',v.flip))
          +'<details><summary>Source crop</summary>'+group(...Object.keys(v.crop).map(k=>field('crop-'+k,k+' (%)',+(v.crop[k]*100).toFixed(2))))+'</details>'+btn('reset-video','Reset positioning');
      }else if(!['top','bottom'].includes(selected)){
        html+=`<label>Layer text<textarea maxlength="200" data-layout="text">${esc(p.text)}</textarea></label>`
          +sel('textAlign','Text alignment',textAlignments,p.textAlign??'left')
          +'<p class="field-hint">Align text within this layer without moving or resizing its box.</p>'
          +sel('allTextAlign','Align all unlocked layout text',{'':'Choose…',...textAlignments},'')
          +swatch('ink','Text color',p.color);
        if(selected==='lower')html+=toggle('captionRegion','Place styled captions in this region',l.captionRegion);
        if(['headline','lower'].includes(selected))html+=sel('captionAlign','Caption alignment in this region',{'':'Use caption style',...textAlignments},p.captionAlign??'');
        if(selected==='logo')html+=sel('logo','Logo asset',assetOptions('logos'),p.assetId)+upload('logos','Upload logo','.png,.webp,.svg');
      }
      html+='</fieldset>'+group(toggle('snap','Snap to guides',l.snap),toggle('centers','Center guides',l.centers),toggle('bands','Section guides',l.bands));
    }else if(tab==='Background'){
      const b=l.bg;
      html=sel('codec','Export format',{mp4:'MP4 · H.264',mov:'MOV · Animation with alpha'},l.codec)
        +sel('bg','Background',{solid:'Solid color',gradient:'Two-color gradient',image:'Uploaded image',blur:'Blurred footage',transparent:'Transparent (MOV)'},b.type)
        +field('opacity','Background opacity (%)',Math.round(b.opacity*100));
      if(['solid','gradient'].includes(b.type))html+=swatch('color','First color',b.color);
      if(b.type==='gradient')html+=swatch('second','Second color',b.second)+field('angle','Direction (degrees)',b.angle);
      if(b.type==='image')html+=sel('image','Background image',assetOptions('backgrounds'),b.assetId)+upload('backgrounds','Upload background','.jpg,.jpeg,.png,.webp');
    }else{
      html=sel('platform','Platform guide',guideNames,platform)
        +group(toggle('ui','Interface obstructions',g.ui),toggle('crop','Feed / profile crop',g.crop))
        +group(...['top','bottom','left','right'].map(k=>field('margin-'+k,k+' (%)',+(g[k]*100).toFixed(2))))
        +field('crop-ratio','Feed crop width ÷ height',+g.ratio.toFixed(5))
        +'<p class="field-hint">Adjustable design guides. Platform interfaces and crops vary. Guides appear only here.</p>';
    }
    $('[data-inspector]').innerHTML=html;dimensionsLabel();paint();
  }
  function upload(type,label,accept){return `<label class="secondary lay-upload">${label}<input type="file" data-layout-file="${type}" accept="${accept}"></label>`;}
  function loadImage(id,url){
    if(!id||images.has(id))return;
    images.set(id,null);const img=new Image();img.onload=()=>{images.set(id,img);paint();};img.src=url;
  }
  function seek(){
    const seg=projectInfo?.segments.findLast(s=>s.timelineStart<=time);
    const cut=projectInfo?.broll.find(c=>time>=c.start&&time<c.end);
    const clip=cut??seg??p.clips[0];if(!clip)return;
    let offset=time-(seg?.timelineStart??0);
    for(const {a,b} of projectInfo?.interview?.cuts??[])if(offset>=a/30)offset+=(b-a)/30;
    const when=cut?cut.sourceStart+time-cut.start:(seg?.sourceStart??clip.inSeconds??0)+offset;
    if(activeId!==clip.assetId){
      activeId=clip.assetId;poster='poster-'+activeId;loadImage(poster,root+'/assets/'+activeId+'/thumbnail');
      if(frameCallback!=null)video.cancelVideoFrameCallback(frameCallback);
      hasFrame=false;
      video.src=root+'/assets/'+activeId+'?preview';
      if(video.requestVideoFrameCallback)frameCallback=video.requestVideoFrameCallback(()=>{
        hasFrame=true;paint();
      });
    }
    if(video.readyState>=1&&Math.abs(video.currentTime-when)>.015)video.currentTime=Math.max(0,when);
    paint();
  }
  const layer=document.createElement('canvas');
  function paint(){
    if(!screen.isConnected)return;
    const ctx=art.getContext('2d'),w=art.width,h=art.height;
    const src=video.readyState>=2&&video.videoWidth&&(hasFrame||!video.requestVideoFrameCallback)?video:images.get(poster);
    $('[data-preview-status]').textContent=!p.clips.length?'Add footage in the Footage tab to preview it here.':!src?'Loading footage…':src===video?'':'Source thumbnail · video preview unavailable or loading.';
    const seg=projectInfo?.segments.findLast(s=>s.timelineStart<=time),cut=projectInfo?.broll.find(c=>time>=c.start&&time<c.end);
    const move=!cut&&settings.zoom?.events?.find(e=>e.enabled!==false&&time>=e.start&&time<e.end);
    paintLayout(ctx,l,images,src,(cut??seg??p.clips[0])?.flipHorizontal,move?cameraAt(move,time):null);
    const studio=projectInfo?.graphics,track=p.captionTrack,overlays=projectInfo?.overlays??[];
    const ownership=ownsCaptions(settings.branded,p.episode?.number??studio?.episode.number);
    const zones=textZones(w,h,settings.aspect,track,studio,overlays,l);
    if(precisionProject(settings))for(const item of overlays)if(time>=item.start&&time<item.end)drawOverlay(ctx,item,zones.get(item),time);
    if(studio){
      if(layer.width!==w)layer.width=w;if(layer.height!==h)layer.height=h;
      const model={...studio,brand:track?.logo.id?{...studio.brand,watermark:'off'}:studio.brand,
        scenes:ownership||track?.enabled&&track.cues.length?studio.scenes.filter(s=>s.kind!=='captions'):studio.scenes};
      drawStudio(layer.getContext('2d'),model,settings.aspect,time,images,false,zones);ctx.drawImage(layer,0,0);
    }
    const issues=drawContent(ctx,settings,{layout:settings.layout,time,duration:duration(),episode:p.episode?.number??studio?.episode.number,images,track,cues:soundCues??studio?.scenes?.filter(s=>s.kind==='captions'),aspect:settings.aspect},images.get(track?.logo.id));
    if(!precisionProject(settings))for(const item of overlays)if(time>=item.start&&time<item.end)drawOverlay(ctx,item,zones.get(item),time);
    guides(issues);
  }
  function guides(issues){
    const c=ui.getContext('2d'),w=ui.width,h=ui.height;c.clearRect(0,0,w,h);c.save();
    if(l.bands){c.setLineDash([3,5]);c.strokeStyle='#c7d2d399';
      for(const layer of l.layers.filter(p=>p.visible)){const r=rect(layer,w,h);c.strokeRect(r.x,r.y,r.w,r.h);}}
    if(l.centers){c.strokeStyle='#9deee377';c.setLineDash([2,4]);c.beginPath();c.moveTo(w/2,0);c.lineTo(w/2,h);c.moveTo(0,h/2);c.lineTo(w,h/2);c.stroke();}
    for(const r of guideRects(l,w,h)){
      if(r.type==='ui'){c.fillStyle='#f4864520';c.fillRect(0,0,w,r.y);c.fillRect(0,r.y+r.h,w,h-r.y-r.h);
        c.fillRect(0,r.y,r.x,r.h);c.fillRect(r.x+r.w,r.y,w-r.x-r.w,r.h);}
      c.setLineDash(r.type==='crop'?[6,4]:[]);c.strokeStyle=r.type==='crop'?'#62cfc4':'#ffa459';c.strokeRect(r.x,r.y,r.w,r.h);
    }
    branded.drawGuides(c,w,h,issues);
    if(tab==='Branded'){c.restore();return;}
    const r=rect(current(),w,h);c.setLineDash([]);c.strokeStyle='#c4f37f';c.lineWidth=2;c.strokeRect(r.x+1,r.y+1,r.w-2,r.h-2);
    if(!current().locked){c.fillStyle='#c4f37f';for(const x of [r.x,r.x+r.w])for(const y of [r.y,r.y+r.h])c.fillRect(x-4,y-4,8,8);}
    c.restore();
  }
  function geometry(k,n){
    const p=current(),[w,h]=size(),v=n/(['x','w'].includes(k)?w:h);
    if(selected==='video'&&l.video.lockRatio&&['w','h'].includes(k)){const other=k==='w'?'h':'w';p[other]*=v/p[k];}
    p[k]=v;
  }
  function apply(key,value){
    const o=current(),v=l.video,g=l.guides[platform],b=l.bg;
    if(key==='layer'){selected=value;controls();return;}
    if(key==='platform'){platform=value;controls();return;}
    if(key==='preset'){
      if(!value)return;
      const saved=library.layouts?.find(s=>s.id===value);
      l=saved?structuredClone(saved.layout):newLayout(value);settings.aspect=saved?.aspect??(value==='full'?settings.aspect:'vertical');selected='video';
    }else if(key==='format'){
      l.custom=value==='custom'?size():null;if(value!=='custom')settings.aspect=value;
    }else if(key==='cw'||key==='ch')l.custom[key==='cw'?0:1]=value;
    else if(['x','y','w','h'].includes(key))geometry(key,value);
    else if(['visible','locked','text','textAlign'].includes(key))o[key]=value;
    else if(key==='captionAlign'){if(value)o.captionAlign=value;else delete o.captionAlign;}
    else if(key==='allTextAlign'){if(!value)return;alignLayoutText(l,value);}
    else if(key==='align'){
      if(['left','cx','right'].includes(value))o.x=(1-o.w)*({left:0,cx:.5,right:1}[value]);
      else if(value)o.y=(1-o.h)*({top:0,cy:.5,bottom:1}[value]);
    }else if(key==='order'&&value){
      const i=l.layers.indexOf(o),j=i+(value==='up'?1:-1);
      if(l.layers[j]) [l.layers[i],l.layers[j]]=[l.layers[j],l.layers[i]];
    }else if(key==='logo')o.assetId=value;
    else if(key==='ink')o.color=value;
    else if(key==='fit'||key==='flip')v[key]=value;
    else if(key==='ratio')v.lockRatio=value;
    else if(key==='scale')v.scale=value/100;
    else if(key.startsWith('crop-')&&key!=='crop-ratio')v.crop[key.slice(5)]=value/100;
    else if(['snap','centers','bands','captionRegion'].includes(key))l[key]=value;
    else if(key==='codec'){l.codec=value;if(value==='mp4'&&b.type==='transparent')b.type='solid';}
    else if(key==='bg'){b.type=value;if(value==='transparent')l.codec='mov';}
    else if(['color','second','angle'].includes(key))b[key]=value;
    else if(key==='image')b.assetId=value;
    else if(key==='opacity')b.opacity=value/100;
    else if(key.startsWith('margin-'))g[key.slice(7)]=value/100;
    else if(key==='crop-ratio')g.ratio=value;
    else if(key==='ui'||key==='crop')g[key]=value;
    remember();loadAssets();controls();
  }
  function loadAssets(){for(const id of [...brandAssets(settings.branded),l.bg.assetId,...l.layers.map(p=>p.assetId),p.captionTrack?.logo.id,...(projectInfo?.graphics?.brand.logos??[]),...(projectInfo?.graphics?.episode.partnerLogos??[])])if(id)loadImage(id,'/api/series/assets/'+id);}
  screen.addEventListener('change',async e=>{
    const el=e.target,key=el.dataset.layout,type=el.dataset.layoutFile;
    if(!key&&!type)return;e.stopPropagation();const old=structuredClone(l),aspect=settings.aspect;
    try{
      if(type){
        const file=el.files[0];if(!file)return;
        const data=await (type==='logos'?logoBytes:backgroundBytes)(file);
        const asset=await api('/api/series/assets?'+new URLSearchParams({type,name:file.name}),{method:'POST',headers:{'Content-Type':'image/png'},body:data});
        library.assets.push(asset);apply(type==='logos'?'logo':'image',asset.id);
      }else apply(key,el.type==='number'?el.valueAsNumber:el.type==='checkbox'?el.checked:el.value);
    }catch(err){l=old;if(settings.layout)settings.layout=l;settings.aspect=aspect;controls();notify(err.message,true);}
  });
  screen.addEventListener('click',async e=>{
    const action=e.target.closest('[data-layout-action]')?.dataset.layoutAction;if(!action)return;
    try{
      if(action.startsWith('tab-'))tab=action.slice(4);
      if(action==='reset'){l=originalFraming();settings.layout=null;changed();selected='video';}
      if(action==='reset-video'){Object.assign(current(),newLayout().layers.find(p=>p.id==='video'));l.video=newLayout().video;remember();}
      if(action==='save'){
        const name=prompt('Layout preset name');if(!name?.trim())return;
        const row=await api('/api/series/layouts',{method:'POST',body:JSON.stringify({name,aspect:settings.aspect,layout:l})});
        (library.layouts??=[]).push(row);notify('Layout preset saved.');
      }
      controls();
    }catch(err){notify(err.message,true);}
  });
  const point=e=>{const r=ui.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];};
  ui.addEventListener('pointerdown',e=>{
    const [x,y]=point(e),old=current(),r=ui.getBoundingClientRect(),tx=10/r.width,ty=10/r.height;
    const edge=(v,a,b,t)=>Math.abs(v-a)<t?-1:Math.abs(v-b)<t?1:0;
    const ex=edge(x,old.x,old.x+old.w,tx),ey=edge(y,old.y,old.y+old.h,ty);
    const handle=ex&&ey&&!old.locked;
    const target=handle?old:[...l.layers].reverse().find(p=>p.visible&&!p.locked&&x>=p.x&&x<=p.x+p.w&&y>=p.y&&y<=p.y+p.h);
    if(!target)return;
    selected=target.id;tab='Layer';drag={x,y,box:{...target},ex:handle?ex:0,ey:handle?ey:0};ui.setPointerCapture(e.pointerId);controls();
  });
  function snap(value,axis){
    if(!l.snap)return value;
    const w=ui.width,h=ui.height,horizontal=axis==='x',extent=horizontal?w:h,dim=horizontal?'w':'h';
    const stops=[0,1,...(l.centers?[.5]:[])];
    for(const r of guideRects(l,w,h))stops.push(r[axis]/extent,(r[axis]+r[dim])/extent);
    if(l.bands)for(const p of l.layers)if(p.id!==selected&&p.visible)stops.push(p[axis],p[axis]+p[dim]);
    const nearest=stops.reduce((a,b)=>Math.abs(b-value)<Math.abs(a-value)?b:a);
    return Math.abs(nearest-value)<.014?nearest:value;
  }
  ui.addEventListener('pointermove',e=>{
    if(!drag)return;
    const [x,y]=point(e),{box,ex,ey}=drag,dx=x-drag.x,dy=y-drag.y,p=current();
    const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    if(ex||ey){
      let w=clamp(ex*(snap((ex<0?box.x:box.x+box.w)+dx,'x')-(ex<0?box.x+box.w:box.x)),.01,2);
      let h=clamp(ey*(snap((ey<0?box.y:box.y+box.h)+dy,'y')-(ey<0?box.y+box.h:box.y)),.01,2);
      if(p.id==='video'&&l.video.lockRatio){const k=clamp(Math.abs(dx/box.w)>Math.abs(dy/box.h)?w/box.w:h/box.h,.01/Math.min(box.w,box.h),2/Math.max(box.w,box.h));w=k*box.w;h=k*box.h;}
      Object.assign(p,{w,h,x:clamp(ex<0?box.x+box.w-w:box.x,-1,1),y:clamp(ey<0?box.y+box.h-h:box.y,-1,1)});
    }else{
      const move=(pos,len,axis)=>{const offsets=[0,len/2,len].map(edge=>snap(pos+edge,axis)-(pos+edge)).filter(d=>d!==0);return clamp(pos+(offsets.sort((a,b)=>Math.abs(a)-Math.abs(b))[0]??0),-1,1);};
      p.x=move(box.x+dx,box.w,'x');p.y=move(box.y+dy,box.h,'y');
    }
    paint();
  });
  ui.addEventListener('pointerup',()=>{if(drag){drag=null;remember();controls();}});
  ui.addEventListener('pointercancel',()=>{if(drag){Object.assign(current(),drag.box);drag=null;controls();}});
  $('[data-time]').oninput=e=>{time=Number(e.target.value);$('output').textContent=time.toFixed(2)+'s';seek();};
  if(settings.captionsAssetId)fetch(root+'/assets/'+settings.captionsAssetId).then(r=>r.text()).then(parseCaptions).then(cues=>{soundCues=cues;paint();}).catch(()=>{});
  loadAssets();controls();seek();loadFonts().then(paint).catch(e=>notify(e.message,true));
  api('/api/series').then(data=>{library=data;if(screen.isConnected)controls();}).catch(e=>notify(e.message,true));
  if(p.clips.length)saveNow().then(()=>api(root+'/caption-timeline',{method:'POST'})).then(info=>{
    if(!screen.isConnected)return;
    projectInfo=info;branded.timeline();$('[data-time]').max=Math.max(0,info.duration-1/30);loadAssets();seek();
  }).catch(e=>notify(e.message,true));
}
