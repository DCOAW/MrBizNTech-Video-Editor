import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

function findFace(macName,winName,fallback){
  const candidates=['/System/Library/Fonts/Supplemental','/Library/Fonts'].map(dir=>join(dir,macName));
  if(process.platform==='win32'&&process.env.WINDIR)candidates.push(join(process.env.WINDIR,'Fonts',winName));
  return candidates.find(path=>existsSync(path))??fileURLToPath(new URL('../caption-fonts/'+fallback,import.meta.url));
}
export const captionFace=findFace('Arial Bold.ttf','arialbd.ttf','Arimo-Bold.ttf');
export const captionRegular=findFace('Arial.ttf','arial.ttf','Arimo-Regular.ttf');

// Opt in with a local font file whose license permits use in this editor.
export const trajan=process.env.HERK_TRAJAN_FONT&&existsSync(process.env.HERK_TRAJAN_FONT)?process.env.HERK_TRAJAN_FONT:null;
export const headlineFace=trajan??fileURLToPath(new URL('../caption-fonts/EBGaramond-Bold.ttf',import.meta.url));
