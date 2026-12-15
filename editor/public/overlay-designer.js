import { backgrounds, fonts, motionOptions, resolveMotion, templates } from './overlay-design.mjs';

const templateNames = { auto: 'Automatic', ...Object.fromEntries(Object.entries(templates).map(([key, t]) => [key, t.label])) };
const alignments = { left: 'Left', center: 'Center', right: 'Right' };
let timer, pending, imageURL;

export function clearStylePreview() {
  clearTimeout(timer);
  pending?.abort();
  if (imageURL) URL.revokeObjectURL(imageURL);
  imageURL = null;
}

export function designerMarkup(item, index, open) {
  const design = item.design ?? {};
  const select = (name, label, choices) => `<label class="field">${label}<select aria-label="${label}" data-design="${name}" data-index="${index}">
    <option value="">Use template</option>${Object.entries(choices).map(([key, value]) =>
      `<option value="${key}" ${design[name] === key ? 'selected' : ''}>${value.label ?? value}</option>`).join('')}</select></label>`;
  return `<details class="overlay-designer" name="overlay-style" data-index="${index}" ${open ? 'open' : ''}>
    <summary>Style overlay ${index + 1}</summary>
    <fieldset class="template-picker"><legend>Text design template</legend><div class="template-grid">
      ${Object.entries(templateNames).map(([key, label]) => `<button type="button" class="template-card template-${key}" data-template="${key}" data-index="${index}"
        aria-label="${label} template" aria-pressed="${(design.template ?? 'auto') === key}">
        <span class="template-example" aria-hidden="true"></span><span>${label}</span></button>`).join('')}
    </div></fieldset>
    <p class="field-hint design-hint">Choosing a template resets its font, size, alignment, background, padding and motion.</p>
    <div class="design-fields">
      ${select('align', 'Text alignment', alignments)}${select('font', 'Font', fonts)}
      <label class="field">Font size (Full HD px)<input type="number" data-design="size" data-index="${index}" min="12" max="160" step="1" value="${design.size ?? ''}" placeholder="Use template"></label>
      ${select('background', 'Text background', backgrounds)}
      ${select('padding', 'Background padding', { tight: 'Tight around each line', none: 'No padding' })}
      ${select('enter', 'Text in', motionOptions)}${select('exit', 'Text out', motionOptions)}
      <label class="field custom-tint" ${design.background === 'custom' ? '' : 'hidden'}>Background color<input type="color" data-design="tint" data-index="${index}" value="${design.tint ?? '#243b55'}"></label>
    </div>
    <figure class="style-preview"><figcaption>Style preview <small>Top of frame · neutral backdrop</small></figcaption>
      <p class="preview-status" role="status"></p><img alt="Rendered overlay style" hidden>
      <video aria-label="Animated overlay preview" playsinline muted controls hidden></video>
      <button type="button" class="secondary motion-play" data-action="motion-preview" hidden>Preview animation</button></figure>
  </details>`;
}

export function refreshStylePreview(panel, item, settings, token, animate = false) {
  clearStylePreview();
  if (!panel?.open || !item) return;
  const text = item.text.replace(/\r\n?|[\u2028\u2029]/g, '\n');
  for (const sample of panel.querySelectorAll('.template-example')) sample.textContent = text;
  panel.classList.toggle('auto-note', [...text].length > 36);
  const status = panel.querySelector('.preview-status'), img = panel.querySelector('.style-preview img');
  const video = panel.querySelector('.style-preview video');
  panel.querySelector('.motion-play').hidden = !resolveMotion(item.design);
  video.pause();
  video.hidden = true;
  video.removeAttribute('src');
  video.load();
  img.hidden = true;
  img.removeAttribute('src');
  status.hidden = false;
  if (!text.trim()) { status.textContent = 'Type overlay text to see your design.'; return; }
  if (text.split('\n').length > 3 || [...text].length > 140) {
    status.textContent = 'Use up to three lines and 140 characters to preview.'; return;
  }
  status.textContent = animate ? 'Preparing motion preview…' : 'Updating preview…';
  const controller = new AbortController();
  pending = controller;
  const body = JSON.stringify({ text, design: item.design, aspect: settings.aspect, quality: settings.quality, animate, duration: animate ? item.end - item.start : 1 });
  timer = setTimeout(async () => {
    try {
      const response = await fetch('/api/overlay-preview', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'X-Editor-Token': token }, body });
      if (!response.ok) throw new Error((await response.json()).error);
      const blob = await response.blob();
      if (controller.signal.aborted || !panel.isConnected || !panel.open) return;
      imageURL = URL.createObjectURL(blob);
      const media = animate ? video : img;
      media.src = imageURL; media.hidden = false; status.hidden = true;
      if (animate) await video.play().catch(() => {}); // Native controls remain available if autoplay is blocked.
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = 'Preview unavailable. ' + error.message;
    }
  }, animate ? 0 : 300);
}
