import {profiles} from './zoom.mjs';
import {formats} from './series.mjs';
import {guideNames} from './canvas-layout.mjs';
import {ctaStyles,motions} from './brand-layers.mjs';
import {studioPresets} from './caption-studio.mjs';
const names=items=>Object.fromEntries(items.map(v=>[v,v]));
export function productionViews({bind,button,choose,grid,esc,upload,list}){
  function series(c,data){
    const selected=data.presets.find(s=>s.id===c.presetId),d=c.defaults??={};
    return choose('series-preset',{'':'Classic Series Studio',...list(data.presets)},c.presetId,'Production preset')+
      (selected?'<details open><summary>Series defaults</summary>'+grid(bind(d,'seriesLabel','Series label'),bind(d,'cta','Default CTA'),bind(d,'subtitle','CTA supporting line'),bind(d,'zoom','Camera motion',names(Object.keys(profiles))),bind(d,'format','Starting format',formats),
        choose('default-captions',{'':'Brand caption style',...names(Object.keys(studioPresets))},d.captionPreset,'Caption style'),bind(d,'musicId','Default music',{'':'Brand kit',...list(data.assets.filter(a=>a.type==='music'))}))+'<p>Saved episodes keep their own settings. Apply an updated template from the episode’s Production tab.</p>'+button('copy-preset','Duplicate series defaults as preset')+' '+button('update-preset','Save defaults to selected preset')+'</details>':'');
  }
  function brand(k,data){
    const v=k.production;if(!v)return button('enable-prefs','Add production preferences');
    const logos={'':'Unassigned',...list(data.assets.filter(a=>k.logos.includes(a.id)))},backgrounds={'':'None',...list(data.assets.filter(a=>a.type==='backgrounds'))};
    return '<details open><summary>Production identity · revision '+esc(k.revision||1)+'</summary>'+grid(bind(v,'website','Website'),bind(v,'tagline','Tagline'),bind(v,'gray','Neutral gray','color'),bind(v.gradient,0,'Gradient start','color'),bind(v.gradient,1,'Gradient end','color'),
      ...Object.keys(v.variants).map(key=>bind(v.variants,key,key+' logo',logos)),bind(v,'logoPosition','Logo alignment',names(['top-left','top-right'])),bind(v,'ctaStyle','Default CTA style',ctaStyles),bind(v,'animation','Layer entrance',names(motions)),bind(v,'safeGuide','Default safe zone',guideNames),
      choose('kit-captions',names(Object.keys(studioPresets)),v.captionPreset||'Custom','Caption typography'),bind(v.captionStyle,'keyword','Keyword color','color'),
      bind(v,'introBackground','Intro background',backgrounds),bind(v,'outroBackground','Outro background',backgrounds))+
      upload('backgrounds','Upload card background','.png,.jpg,.jpeg,.webp')+'<p>Upload official marks in Logos, then assign the variants above. Available headline and caption faces: '+esc(data.faces.headline)+' · '+esc(data.faces.caption)+'.</p>'+
      formatChecks(v.formats,'kit-format')+choose('kit-revision',{'':'Current revision',...Object.fromEntries((data.kitHistory?.[k.id]||[]).map((r,i)=>[i,'Revision '+(r.revision||1)]))},'','Restore saved kit settings')+'</details>';
  }
  function formatChecks(items,attr){
    return '<div class="row">'+Object.entries(formats).map(([id,label])=>'<label class="check"><input type="checkbox" data-'+attr+'="'+id+'" '+(items.includes(id)?'checked':'')+'>'+label+'</label>').join('')+'</div>';
  }
  function card(c,label,assets){
    const options=t=>({'':'None',...list(assets.filter(a=>a.type===t))});
    return '<details><summary>'+label+'</summary>'+grid(bind(c,'enabled','Use '+label,'checkbox'),bind(c,'seconds','Seconds','number'),bind(c,'headline','Headline','area'),bind(c,'cta','CTA','area'),bind(c,'website','Website'),bind(c,'tagline','Tagline'),bind(c,'qr','QR destination URL'),
      bind(c,'logoId','Logo',options('logos')),bind(c,'backgroundId','Image',options('backgrounds')),bind(c,'backgroundColor','Background','color'),bind(c,'gradient','Two-color gradient','checkbox'),bind(c,'second','Gradient end','color'),bind(c,'accent','Accent','color'),bind(c,'entrance','Entrance',names(['fade','none'])),bind(c,'exit','Exit',names(['fade','none'])))+'</details>';
  }
  function episode(p,data,guide){
    const v=p.production;
    if(!v)return '<section><h2>Production setup</h2><p>Select a production preset under Campaign, then apply it to this episode.</p>'+button('apply-production','Apply series defaults')+'</section>';
    const base='/api/projects/'+p.id,stamp='&rev='+encodeURIComponent(p.updatedAt||Date.now()),cover=base+'/cover?aspect='+v.active;
    const previewLink=(path,title)=>'<a target="_blank" rel="noopener" href="'+path+'">'+title+'</a>';
    return '<section><div class="tools"><h2>'+esc(v.spec.name)+'</h2>'+button('save','Save changes','','primary')+'</div><p>'+esc(v.kit.name)+' · kit revision '+esc(v.kitRevision)+' · preset revision '+esc(v.presetRevision)+'</p>'+
      grid(choose('variant',formats,v.active,'Active layout'),'<a href="/?project='+p.id+'&step=5">Adjust layout, captions and camera motion ↗</a>')+
      '<div class="row">'+button('apply-production','Apply latest series defaults')+button('snapshot-preset','Save as reusable preset')+' '+button('auto-motion','Add transcript-assisted zooms')+
      (p.productionUndo?button('undo-production','Undo production change'):'')+(p.productionRedo?button('redo-production','Redo production change'):'')+'</div></section>'+
      '<section><h2>Intro &amp; outro</h2>'+card(p.settings.introCard,'Intro',data.assets)+card(p.settings.endCard,'Outro',data.assets)+
      '<div class="row">'+['intro','outro'].map(k=>previewLink(base+'/production-card?which='+k+'&aspect='+v.active+stamp,'Preview saved '+k)).join('')+'</div></section>'+
      '<section><h2>Branded covers</h2>'+grid(bind(v.cover,'assetId','Source video',{'':'First clip',...list(p.assets.filter(a=>a.role==='video'))}),bind(v.cover,'frame','Source time (seconds)','number'),
      bind(v.cover,'headline','Cover headline'),bind(v.cover,'cta','Cover CTA'),bind(v.cover,'logoId','Cover logo',{'':'Layout logo',...list(data.assets.filter(a=>a.type==='logos'))}))+
      '<details><summary>Position overrides · fraction of frame (0–1)</summary>'+grid(...['x','y','ctaX','ctaY','logoX','logoY'].map((k,i)=>bind(v.cover,k,['Headline X','Headline Y','CTA X','CTA Y','Logo X','Logo Y'][i],'number')))+'</details>'+
      (p.clips.length?'<div class="tools"><h3>Format previews</h3>'+button('cover-guides',guide?'Hide crop guides':'Show crop guides')+'</div><div class="covers">'+Object.entries(formats).map(([a,label])=>'<figure><img loading="lazy" alt="'+label+' cover" src="'+base+'/cover?aspect='+a+'&kind=jpeg'+(guide?'&guides':'')+stamp+'"><figcaption>'+label+'</figcaption></figure>').join('')+'</div><div class="row">'+['png','jpeg'].map(k=>previewLink(cover+'&kind='+k+'&download','Download '+k.toUpperCase()+' · '+formats[v.active])).join('')+'</div>':'<p>Upload source footage in the editor to preview and export covers.</p>')+'</section>'+
      '<section><h2>Delivery</h2>'+bind(v,'filename','Export filename prefix')+formatChecks(v.exports,'delivery-format')+button('delivery','Queue selected formats','','primary')+' '+button('reload-jobs','Refresh progress')+
      [...p.jobs].reverse().filter(j=>j.format).map(j=>'<div class="item"><b>'+esc(formats[j.format])+'</b> '+esc(j.stage)+' · '+Math.round(j.progress*100)+'% '+esc(j.error||'')+
      (j.status==='completed'?'<a href="'+base+'/jobs/'+j.id+'/video?download">Download video</a>':['queued','running'].includes(j.status)?button('cancel-format','Cancel',j.id):button('retry-format','Retry',j.format))+'</div>').join('')+'</section>';
  }
  return {series,brand,episode};
}
