// The browser's image decoder flattens SVG to a transparent bitmap. Never
// insert uploaded markup into the DOM or serve active SVG from the editor.
export async function logoBytes(file) {
  if (file.size > 16*1024**2) throw new Error('Logo limit is 16 MB.');
  if (!/\.svg$/i.test(file.name)) return file;
  const img = new Image(), url = URL.createObjectURL(new Blob([file], { type:'image/svg+xml' }));
  try {
    img.src = url; await img.decode();
    const canvas = document.createElement('canvas');
    const scale = 1600/Math.max(img.naturalWidth,img.naturalHeight);
    canvas.width = Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height = Math.max(1,Math.round(img.naturalHeight*scale));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('SVG conversion failed.'))));
  } finally { URL.revokeObjectURL(url); }
}
