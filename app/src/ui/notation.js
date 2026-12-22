/** Shared VexFlow notation for the partitur and the cantus editor. */
const tenorTreble = {name:'treble',bottom:23,octaveShift:-1,annotation:'8vb'};
export const CLEFS = [
  { name: 'treble', bottom: 30, octaveShift: 0 },
  { name: 'treble', bottom: 30, octaveShift: 0 },
  tenorTreble,
  { name: 'bass', bottom: 18, octaveShift: 0 },
  { name: 'treble', bottom: 30, octaveShift: 0 },
];

// The clef is a display preference. Neither sounding pitch nor solver input changes.
export function bindTenorClef(svg, stave, lang) {
  const isOctaveTreble = CLEFS[2] === tenorTreble;
  const title = isOctaveTreble
    ? (lang === 'de' ? 'Tenor im Bassschlüssel anzeigen' : 'Show tenor in bass clef')
    : (lang === 'de' ? 'Tenor im oktavierten Violinschlüssel anzeigen' : 'Show tenor in octave treble clef');
  const target = svgElement('rect', {
    x: stave.getX() + 3,
    y: stave.getYForLine(0) - (isOctaveTreble ? 15 : 4),
    width: 32,
    height: isOctaveTreble ? 91 : 48,
    rx: 4,
    class: 'tenor-clef',
    role: 'button',
    tabindex: 0,
    'aria-label': title,
  });
  target.append(svgElement('title',{},title));
  target.onpointerdown = e => e.stopPropagation();
  target.onclick = e => {
    e.stopPropagation();
    CLEFS[2] = CLEFS[2] === tenorTreble ? CLEFS[3] : tenorTreble;
    document.dispatchEvent(new Event('tenorclefchange'));
  };
  target.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); target.onclick(e); }
  };
  svg.append(target);
}

const DURATIONS = { whole: 'w', half: 'h', quarter: 'q', eighth: '8' };
const ACCIDENTALS = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };

export function createStave(x, y, width, clef, signature, showTime) {
  const { Stave, Barline } = globalThis.Vex.Flow;
  const stave = new Stave(x, y, width);
  if (clef) stave.addClef(clef.name, 'default', clef.annotation);
  else stave.setBegBarType(Barline.type.NONE);
  if (signature) stave.addKeySignature(signature);
  if (showTime) stave.addTimeSignature(typeof showTime === 'string' ? showTime : '4/4');
  return stave;
}

export function createStaveNote(clef, event, pitch, accidental) {
  const { StaveNote, Accidental, Dot } = globalThis.Vex.Flow;
  const key = pitch ? `${pitch.step}/${pitch.octave}` : 'r/4';
  const duration = DURATIONS[event.type] + (event.dot ? 'd' : '') + (event.isRest ? 'r' : '');
  const note = new StaveNote({ keys: [key], clef: clef.name, octave_shift: clef.octaveShift, duration, auto_stem: true });
  if (event.dot) Dot.buildAndAttach([note]);
  if (accidental != null) note.addModifier(new Accidental(ACCIDENTALS[accidental]), 0);
  return note;
}

export function createNotationSurface(container, width, height) {
  const { Renderer } = globalThis.Vex.Flow;
  const renderer = new Renderer(container, Renderer.Backends.SVG).resize(width, height);
  const context = renderer.getContext();
  context.setFillStyle('#242822');
  context.setStrokeStyle('#242822');
  return { context, svg: container.querySelector('svg') };
}

export function formatVoices(voices, staves, context, options = {}) {
  const { Formatter } = globalThis.Vex.Flow;
  const noteStart = Math.max(...staves.map(stave => stave.getNoteStartX()));
  staves.forEach(stave => stave.setNoteStartX(noteStart));
  if (options.alignRightWidth && staves.length) {
    const stave = staves[0];
    const endX = typeof stave.getNoteEndX === 'function' ? stave.getNoteEndX() : stave.getX() + stave.getWidth();
    const avail = endX - noteStart - 10;
    const targetW = Math.max(24, options.alignRightWidth);
    const shift = Math.max(0, avail - targetW);
    if (shift > 0) staves.forEach(s => s.setNoteStartX(noteStart + shift));
  }
  const formatter = new Formatter();
  voices.forEach(voice => formatter.joinVoices([voice]));
  formatter.formatToStave(voices, staves[0], { context });
  voices.forEach((voice, i) => voice.draw(context, staves[i]));
}

export function svgElement(tag, attributes = {}, text = '') {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text) element.textContent = text;
  return element;
}
