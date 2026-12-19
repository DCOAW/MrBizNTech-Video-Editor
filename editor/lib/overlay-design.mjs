export const fonts = {
  editorial:{label:'Trajan Pro / EB Garamond Bold',file:'headline-face.otf'},
  sans: { label: 'Liberation Sans Bold', file: 'LiberationSans-Bold.ttf' },
  serif: { label: 'Liberation Serif', file: 'LiberationSerif-Regular.ttf' },
  archivo: { label: 'Archivo Black', file: 'ArchivoBlack-Regular.ttf' },
  dmserif: { label: 'DM Serif Display', file: 'DMSerifDisplay-Regular.ttf' },
  barlow: { label: 'Barlow Condensed Bold', file: 'BarlowCondensed-Bold.ttf' },
  space: { label: 'Space Mono Bold', file: 'SpaceMono-Bold.ttf' },
  mono: { label: 'Liberation Mono', file: 'LiberationMono-Regular.ttf' },
};
export const backgrounds = {
  ink: { label: 'Charcoal', fill: '0x101713@0.92' },
  paper: { label: 'Warm paper', fill: '0xf8edd7@0.97' },
  navy: { label: 'Midnight blue', fill: '0x122638@0.95' },
  clear: { label: 'Transparent' },
  custom: { label: 'Custom color' },
};
export const templates = {
  headline: { label: 'Headline', font: 'sans', size: 64, align: 'center', background: 'ink', color: '0xcbf582' },
  quote: { label: 'Interview quote', font: 'serif', size: 58, align: 'left', background: 'paper', color: 'white' },
  technical: { label: 'Tech note', font: 'mono', size: 46, align: 'left', background: 'navy', color: '0xb3efff' },
  hook: { label: 'Hook slide', font: 'archivo', size: 76, align: 'center', background: 'ink', color: '0xffdd70',
    motion: { seconds: 0.38, enter: [-1, 0], exit: [1, 0] } },
  softquote: { label: 'Soft quote', font: 'dmserif', size: 66, align: 'left', background: 'paper', color: 'white',
    motion: { seconds: 0.45, enter: [0, 0], exit: [0, 0] } },
  lift: { label: 'Caption lift', font: 'barlow', size: 72, align: 'center', background: 'ink', color: 'white',
    motion: { seconds: 0.32, enter: [0, 0.16], exit: [0, -0.22] } },
  signal: { label: 'Signal card', font: 'space', size: 50, align: 'right', background: 'navy', color: '0x9ff8db',
    motion: { seconds: 0.35, enter: [0.18, -0.10], exit: [-0.18, 0.10] } },
};
export const motionOptions = {
  none: { label: 'None', offset: null },
  fade: { label: 'Fade', offset: [0, 0] },
  left: { label: 'Left edge', offset: [-1, 0] },
  right: { label: 'Right edge', offset: [1, 0] },
  top: { label: 'Top edge', offset: [0, -1] },
  bottom: { label: 'Bottom edge', offset: [0, 1] },
};

export function resolveMotion(design) {
  const preset = templates[design?.template]?.motion;
  const enter = design?.enter ? motionOptions[design.enter].offset : preset?.enter;
  const exit = design?.exit ? motionOptions[design.exit].offset : preset?.exit;
  if (enter || exit) return { seconds: preset?.seconds ?? 0.35, enter, exit };
}

const alignments = ['left', 'center', 'right'];

// Missing design data is the original automatic style used by saved projects.
export function validateDesign(input) {
  if (input === undefined) return undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid overlay design.');
  const { template = 'auto', font, align, background, tint, size, padding, enter, exit } = input;
  if (template !== 'auto' && (typeof template !== 'string' || !Object.hasOwn(templates, template))) throw new Error('Choose a listed overlay template.');
  if (font !== undefined && (typeof font !== 'string' || !Object.hasOwn(fonts, font))) throw new Error('Choose a listed overlay font.');
  if (align !== undefined && !alignments.includes(align)) throw new Error('Choose left, center or right alignment.');
  if (background !== undefined && (typeof background !== 'string' || !Object.hasOwn(backgrounds, background))) throw new Error('Choose a listed overlay background.');
  if (size !== undefined && (!Number.isInteger(size) || size < 12 || size > 160)) throw new Error('Use a whole font size from 12 to 160 px.');
  if (tint !== undefined && (typeof tint !== 'string' || !/^#[0-9a-f]{6}$/i.test(tint))) throw new Error('Choose a six-digit background color.');
  if (padding !== undefined && !['tight', 'none'].includes(padding)) throw new Error('Choose a listed background padding.');
  for (const effect of [enter, exit]) {
    if (effect !== undefined && (typeof effect !== 'string' || !Object.hasOwn(motionOptions, effect))) throw new Error('Choose a listed text animation.');
  }
  return { template, font, align, background, tint, size, padding, enter, exit };
}

export function resolveOverlayDesign(design, headline) {
  const automatic = !design || design.template === 'auto';
  const base = templates[automatic ? (headline ? 'headline' : 'quote') : design.template];
  const motion = resolveMotion(design);
  const font = design?.font ?? base.font;
  const background = design?.background ?? (automatic ? 'ink' : base.background);
  let fill = backgrounds[background].fill;
  let color = background === 'paper' ? '0x251e18' : base.color;
  if (background === 'custom') {
    const hex = (design.tint ?? '#243b55').slice(1);
    const rgb = hex.match(/../g).map(part => parseInt(part, 16) / 255)
      .map(s => s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    fill = '0x' + hex;
    color = luminance > 0.179 ? 'black' : 'white';
  }
  return {
    label: automatic ? (headline ? 'Headline' : 'Editorial note') : base.label,
    font, background, align: design?.align ?? (automatic ? 'center' : base.align),
    size: design?.size ?? (automatic ? null : base.size),
    fill, color, motion, padding: design?.padding ?? (motion || base.motion ? 'tight' : undefined),
    legacy: automatic && !motion && !design?.font && !design?.align && !design?.background && !design?.size && !design?.padding,
  };
}
