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
