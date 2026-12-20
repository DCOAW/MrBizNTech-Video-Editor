import {variationOptions} from './smart-options.mjs';
import {dnyKit,dnyId,initialPresets} from './production.mjs';
import {validateSpec} from './production-validation.mjs';
import {validateBrand} from './brand-layers.mjs';
import { checkLayout,sizes } from './canvas-layout.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { newKit } from './series.mjs';
import { check, validateKit } from './series-plan.mjs';
import { normalizeLogo } from './series-render.mjs';
import { probe } from './media.mjs';

export async function openStudio(dataDir, atomic) {
  const dir = join(dataDir, 'brand-assets'), path = join(dataDir, 'studio.json');
  await mkdir(dir, { recursive: true });
  let data;
  try { data = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const kit = { ...newKit(), id: randomUUID() };
    data = { kits: [kit], campaigns: [{ id: randomUUID(), kitId: kit.id, name: kit.name,
      credit: 'On Another World × MrBizNTech' }], assets: [] };
    await atomic(path, data);
  }
  if((data.version??1)>2)throw Error('This Series Studio library needs a newer editor.');
  if(!data.version||data.version<2){
    if(!data.kits.some(k=>k.id===dnyId))data.kits.push(dnyKit());
    data.presets=structuredClone(initialPresets);data.version=2;data.kitHistory={};
    await atomic(path,data);
  }
  let pending = Promise.resolve();
  function write(fn) {
    const update = pending.catch(() => {}).then(async () => {
      const draft = structuredClone(data);
      const item = fn(draft);
      await atomic(path, draft);
      data = draft;
      return item;
    });
    pending = update;
    return update;
  }
  function save(kind, input) {
    return write(draft => {
      if(kind==='hook-presets'){
        check(typeof input.name==='string'&&input.name.trim()&&input.name.length<=100,'Enter a style preset name.');
        const presets=draft.hookPresets??=[],index=presets.findIndex(v=>v.id===input.id);
        check(!input.id||index>=0,'Unknown hook style.');
        const item={id:input.id||randomUUID(),name:input.name.trim(),options:variationOptions(input.options)};
        if(index>=0)presets[index]=item;else presets.push(item);return item;
      }
      if(kind==='sound-license'){
        const asset=draft.assets.find(a=>a.type==='sounds'&&a.id===input.id);
        check(asset&&typeof input.license==='string'&&input.license.trim()&&input.license.length<=300,'Enter sound ownership or licensing information.');
        check(typeof input.category==='string'&&input.category.length<=80,'Choose a sound category.');
        Object.assign(asset,{license:input.license,category:input.category});return asset;
      }
      if(kind==='presets'){
        validateSpec(input);const index=draft.presets.findIndex(v=>v.id===input.id);
        check(!input.id||index>=0,'Unknown production preset.');
        check(index<0||input.revision===draft.presets[index].revision,'Preset changed in another window. Reload before saving.');
        const item={...input,id:input.id||randomUUID(),revision:(draft.presets[index]?.revision??0)+1};
        if(index===-1)draft.presets.push(item);else draft.presets[index]=item;return item;
      }
      if(kind==='brand-groups'){
        const preset=validateBrand(input.preset);
        check(preset.groups.length===1&&preset.layers.length&&preset.layers.every(l=>l.group===preset.groups[0].id&&(!l.assetId||draft.assets.some(a=>a.type==='logos'&&a.id===l.assetId))),'Select a group with available logo assets.');
        const item={id:randomUUID(),name:preset.groups[0].name,preset};
        (draft.brandGroups??=[]).push(item);return item;
      }
      if(kind==='layouts'){
        check(typeof input.name==='string' && input.name.trim() && input.name.length<=100 && Object.hasOwn(sizes,input.aspect),'Enter a preset name and valid aspect.');
        const item={id:randomUUID(),name:input.name.trim(),aspect:input.aspect,layout:checkLayout(input.layout)};
        (draft.layouts??=[]).push(item);
        return item;
      }
      check(kind === 'kits' || kind === 'campaigns', 'Choose kits or campaigns.');
      const list = draft[kind], index = list.findIndex(x => x.id === input.id);
      check(!input.id || index >= 0, 'Record not found.');
      const id = input.id || randomUUID();
      let item;
      if (kind === 'kits'){
        const prev=list[index];
        check(!prev||!input.revision||prev.revision===input.revision,'Kit changed in another window. Reload before saving.');
        item={...validateKit(input,draft.assets),id,revision:(prev?.revision??0)+1};
        if(prev){const h=(draft.kitHistory[id]??=[]);h.push(prev);if(h.length>20)h.shift();}
      }
      else {
        const { name, credit, kitId } = input;
        check(index<0||(list[index].revision??0)===(input.revision??0),'Campaign changed in another window. Reload before saving.');
        check(typeof name === 'string' && name.trim() && name.length <= 100 && typeof credit === 'string' &&
          credit.length <= 150 && draft.kits.some(k => k.id === kitId), 'Enter campaign name, credit and kit.');
        const presetId=input.presetId??'';
        check(!presetId||draft.presets.some(s=>s.id===presetId),'Choose an available production preset.');
        item={id,name,credit,kitId,presetId,revision:(list[index]?.revision??0)+1,defaults:validateSpec(input.defaults??{},true),...(input.hookPrefs?{hookPrefs:variationOptions(input.hookPrefs)}:{})};
      }
      if (index >= 0) list[index] = item;
      else list.push(item);
      return item;
    });
  }
  async function upload(req, params) {
    const name = params.get('name') || '', type = params.get('type');
    const isLogo = type === 'logos';
    const isImage = isLogo || type === 'backgrounds';
    check(name && name.length <= 240 && (isImage || ['music','sounds'].includes(type)), 'Choose a supported library file.');
    const ext = extname(name).toLowerCase();
    check(isImage ? (isLogo ? ['.svg','.png','.webp'] : ['.png','.jpg','.jpeg','.webp']).includes(ext) : ['.mp3','.m4a','.wav','.ogg','.flac','.aac'].includes(ext), 'Unsupported library format.');
    const id = randomUUID(), file = join(dir, id);
    try {
      let bytes = 0;
      const incoming = async function* () {
        for await (const chunk of req) {
          bytes += chunk.length;
          check(bytes <= (isImage ? 16 : 256)*1024**2, 'Image limit is 16 MB. Audio limit is 256 MB.');
          yield chunk;
        }
      };
      await writeFile(file, incoming(), { flag: 'wx' });
      let duration;
      if (isImage) await writeFile(file, await normalizeLogo(await readFile(file)));
      else {
        const meta = await probe(file);
        check(meta.hasAudio, 'This file has no audio track.');
        duration = meta.duration;
      }
      return await write(draft => {
        const asset = { id, name, type, duration };
        draft.assets.push(asset);
        return asset;
      });
    } catch (error) { await rm(file, { force: true }); throw error; }
  }
  return { get data() { return data; }, save, upload, dir };
}
