import { parseTextCantus } from '../io/parsers.js';
import { spellPitch } from '../theory/key.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { CLEFS, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';

const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const WHOLE_NOTE = { type: 'whole' };
const BAR_WIDTH = 62;
const LEFT = 8;

function position(note) {
  return note.octave * 7 + note.letterIdx;
}

function noteAt(staffPosition, alter) {
  const octave = Math.floor(staffPosition / 7);
  const letterIdx = staffPosition - octave * 7;
  return { octave, letterIdx, step: LETTERS[letterIdx], alter };
}

function toMidi(note) {
  return (note.octave + 1) * 12 + NATURAL[note.letterIdx] + note.alter;
}

function noteText(note) {
  return `${note.step}${note.alter < 0 ? 'b'.repeat(-note.alter) : '#'.repeat(note.alter)}${note.octave}`;
}

function parseDraft(text) {
  if (!text.trim()) return [];
  const pitches = parseTextCantus(text, { minNotes: 1 });
  if (pitches.some(pitch => pitch < 0 || pitch > 127)) throw new Error('Die Tonhöhen müssen im MIDI-Bereich liegen.');
  const tokens = text.trim().split(/[\s,;]+/);
  return pitches.map((pitch, i) => {
    const match = tokens.length === pitches.length && /^([a-gA-G])(##|bb|#|b)?(-?\d+)$/.exec(tokens[i]);
    if (match) {
      const step = match[1].toUpperCase();
      const symbol = match[2] || '';
      const note = { step, letterIdx: LETTERS.indexOf(step), octave: Number(match[3]), alter: symbol.startsWith('b') ? -symbol.length : symbol.length };
      if (toMidi(note) === pitch) return note;
    }
    return spellPitch(pitch);
  });
}

export function initCantusEditor(onChange) {
  const scroll = document.getElementById('cantusStaff');
  const readout = document.getElementById('cantusSelection');
  const undo = document.getElementById('cantusUndo');
  const clear = document.getElementById('cantusClear');
  const remove = document.getElementById('cantusRemove');
  const insert = document.getElementById('cantusInsert');
  const accidentalButtons = document.querySelectorAll('[data-accidental]');
  const history = [];
  let notes = [];
  let voiceId = 0;
  let selection = 0;
  let insertBefore = false;
  let alter = 0;
  let keyboardPitch;
  let geometry;

  function updateReadout(hover) {
    const note = insertBefore ? null : notes[selection];
    const detail = hover ? noteText(hover) : note ? noteText(note) : 'Note setzen';
    const label = insertBefore ? `Vor Takt ${selection + 1}` : `Takt ${selection + 1}`;
    readout.textContent = `${label} · ${detail}`;
  }

  function render(follow = false) {
    const previousScroll = scroll.scrollLeft;
    scroll.replaceChildren();
    const { Voice } = globalThis.Vex.Flow;
    const clef = CLEFS[voiceId];
    const range = VOCAL_RANGES[voiceId];
    const written = notes.map(position);
    const low = Math.min(position(spellPitch(range.min)), ...written) - 1;
    const high = Math.max(position(spellPitch(range.max)), ...written) + 1;
    const staveY = Math.max(0, (high - clef.bottom - 8) * 5 - 8);
    const height = staveY + 92 + Math.max(0, (clef.bottom - low) * 5);
    const slots = notes.map((note, index) => ({ note, index }));
    if (insertBefore) slots.splice(selection, 0, { index: selection, insertion: true });
    slots.push({ index: notes.length });
    const header = 64;
    const width = Math.max(scroll.clientWidth, LEFT + header + slots.length * BAR_WIDTH + 10);
    const { context, svg } = createNotationSurface(scroll, width, height);
    svg.setAttribute('aria-hidden', 'true');
    const backdrop = svgElement('rect', { y: 5, width: BAR_WIDTH - 7, height: height - 11, rx: 5, class: 'editor-selection' });
    svg.prepend(backdrop);
    let baseline;
    let stepHeight;
    const yForPosition = pitch => baseline - (pitch - clef.bottom) * stepHeight;
    const hoverGuide = svgElement('line', { class: 'editor-hover', visibility: 'hidden' });
    const keyboardGuide = svgElement('line', { class: 'editor-hover editor-keyboard-guide', visibility: 'hidden' });
    const guidePitch = keyboardPitch ?? position(notes[selection - 1] || spellPitch(Math.round((range.min + range.max) / 2)));

    slots.forEach((slot, column) => {
      const first = column === 0;
      const measureWidth = BAR_WIDTH + (first ? header : 0);
      const x = first ? LEFT : LEFT + header + column * BAR_WIDTH;
      const stave = createStave(x, staveY, measureWidth, first ? clef : null, null, first).setContext(context).draw();
      if (first) {
        baseline = stave.getYForLine(4);
        stepHeight = stave.getSpacingBetweenLines() / 2;
      }
      slot.left = first ? x + header : x;
      slot.right = x + measureWidth;
      slot.noteX = slot.left + BAR_WIDTH / 2;
      if (slot.note) {
        const note = createStaveNote(clef, WHOLE_NOTE, slot.note, slot.note.alter || null);
        const voice = new Voice('4/4').addTickable(note);
        formatVoices([voice], [stave], context);
        slot.noteX = note.getAbsoluteX() + note.getGlyphWidth() / 2;
      }
      const active = slot.index === selection && Boolean(slot.insertion) === insertBefore;
      const number = svgElement('text', { x: slot.left + BAR_WIDTH / 2, y: 22, class: 'editor-measure' }, slot.insertion ? '+' : slot.index + 1);
      svg.append(number);
      if (!slot.note) {
        svg.append(svgElement('rect', { x: slot.left + 5, y: staveY + 32, width: BAR_WIDTH - 11, height: 56, rx: 4, class: 'editor-empty' }));
      }
      if (active) {
        backdrop.setAttribute('x', slot.left + 4);
        if (keyboardPitch != null && !slot.note) setGuide(keyboardGuide, slot.noteX, yForPosition(guidePitch));
      }
    });
    svg.append(hoverGuide, keyboardGuide);
    geometry = { svg, slots, baseline, stepHeight, low, high, yForPosition, hoverGuide };
    undo.disabled = history.length === 0;
    clear.disabled = notes.length === 0;
    remove.disabled = !notes[selection] && !insertBefore;
    insert.disabled = !notes[selection] && !insertBefore;
    insert.setAttribute('aria-pressed', String(insertBefore));
    updateReadout(keyboardPitch == null ? null : noteAt(keyboardPitch, alter));
    scroll.scrollLeft = previousScroll;
    if (follow) {
      const active = slots.find(slot => slot.index === selection && Boolean(slot.insertion) === insertBefore);
      if (active.right > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = active.right + 8 - scroll.clientWidth;
      else if (active.left < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, active.left - 10);
    }
  }

  function setGuide(element, x, y) {
    element.setAttribute('x1', x - 11);
    element.setAttribute('x2', x + 11);
    element.setAttribute('y1', y);
    element.setAttribute('y2', y);
    element.removeAttribute('visibility');
  }

  function hit(event) {
    const { svg, slots, baseline, stepHeight, low, high } = geometry;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
    const slot = slots.find(entry => x >= entry.left && x < entry.right);
    if (!slot) return null;
    const line = CLEFS[voiceId].bottom + Math.round((baseline - y) / stepHeight);
    if (line < low || line > high) return null;
    return { slot, line, y, x };
  }

  function commit(next, index) {
    history.push({ notes, selection });
    notes = next;
    selection = index;
    insertBefore = false;
    keyboardPitch = undefined;
    onChange(notes.map(noteText).join(' '));
  }

  function place(note, index, inserting = false) {
    if (toMidi(note) < 0 || toMidi(note) > 127) return;
    if (!inserting && notes[index] && noteText(note) === noteText(notes[index])) return;
    const next = [...notes];
    next.splice(index, inserting ? 0 : 1, note);
    commit(next, index === notes.length ? index + 1 : index);
  }

  function deleteNote() {
    if (insertBefore) {
      insertBefore = false;
    } else if (notes[selection]) {
      commit(notes.filter((_, i) => i !== selection), selection);
    }
  }

  function undoEdit() {
    const previous = history.pop();
    if (!previous) return;
    ({ notes, selection } = previous);
    insertBefore = false;
    keyboardPitch = undefined;
    onChange(notes.map(noteText).join(' '));
    render(true);
  }

  scroll.addEventListener('pointermove', event => {
    const result = hit(event);
    if (!result) {
      geometry.hoverGuide.setAttribute('visibility', 'hidden');
      return;
    }
    const { slot, line } = result;
    setGuide(geometry.hoverGuide, slot.noteX, geometry.yForPosition(line));
  });
  scroll.addEventListener('pointerleave', () => geometry.hoverGuide.setAttribute('visibility', 'hidden'));
  scroll.addEventListener('click', event => {
    const result = hit(event);
    if (!result) return;
    const { slot, line, x, y } = result;
    scroll.focus({ preventScroll: true });
    const hitNote = slot.note && Math.abs(x - slot.noteX) < 11 && Math.abs(y - geometry.yForPosition(position(slot.note))) < 5;
    const alreadySelected = !insertBefore && slot.index === selection;
    selection = slot.index;
    insertBefore = Boolean(slot.insertion);
    keyboardPitch = undefined;
    if (!hitNote || alreadySelected) place(noteAt(line, alter), slot.index, insertBefore);
    render(true);
  });

  scroll.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undoEdit();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Delete', 'Backspace', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    const current = insertBefore ? null : notes[selection];
    const base = current || notes[selection - 1] || spellPitch(Math.round((VOCAL_RANGES[voiceId].min + VOCAL_RANGES[voiceId].max) / 2));
    const staffPosition = keyboardPitch ?? position(base);
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        selection = Math.max(0, Math.min(notes.length, selection + (event.key === 'ArrowLeft' ? -1 : 1)));
        insertBefore = false;
        keyboardPitch = undefined;
        break;
      case 'ArrowUp':
      case 'ArrowDown': {
        const nextPitch = staffPosition + (event.key === 'ArrowUp' ? 1 : -1);
        if (nextPitch >= geometry.low && nextPitch <= geometry.high) {
          if (current) place(noteAt(nextPitch, alter), selection);
          else keyboardPitch = nextPitch;
        }
        break;
      }
      case 'Enter':
        place(noteAt(staffPosition, alter), selection, insertBefore);
        break;
      case 'Delete':
      case 'Backspace':
        deleteNote();
        break;
      case 'Escape':
        insertBefore = false;
        keyboardPitch = undefined;
        break;
    }
    render(true);
  });

  for (const button of accidentalButtons) {
    button.addEventListener('click', () => {
      alter = Number(button.dataset.accidental);
      accidentalButtons.forEach(control => control.setAttribute('aria-pressed', String(control === button)));
      scroll.focus({ preventScroll: true });
      render();
    });
  }
  undo.addEventListener('click', undoEdit);
  clear.addEventListener('click', () => {
    commit([], 0);
    render(true);
  });
  remove.addEventListener('click', () => {
    deleteNote();
    render(true);
  });
  insert.addEventListener('click', () => {
    insertBefore = !insertBefore;
    keyboardPitch = undefined;
    render(true);
    scroll.focus({ preventScroll: true });
  });

  let width = scroll.clientWidth;
  new ResizeObserver(() => {
    if (width === scroll.clientWidth) return;
    width = scroll.clientWidth;
    render();
  }).observe(scroll);

  return {
    loadText(text) {
      try {
        notes = parseDraft(text);
      } catch {
        notes = [];
      }
      history.length = 0;
      selection = 0;
      insertBefore = false;
      keyboardPitch = undefined;
      render();
      scroll.scrollLeft = 0;
    },
    setVoice(id) {
      voiceId = id;
      keyboardPitch = undefined;
      render();
    },
  };
}
