import { sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { spellPitch } from '../theory/key.js';
import { buildVoiceTrack } from '../theory/score.js';
import { CLEFS, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';
import {
  EDITOR_BAR, EDITOR_QUARTER, EDITOR_DURATIONS, draftFromPitches, editTie, endStep, insertDraftBar,
  isWholeNoteCantus, noteAtPosition, noteAtStep, noteLabel, removeDraftBar, staffPosition, tieBoundary, writtenPitch, writeDraftEvent,
} from './melodyDraft.js';

const LEFT = 14;
const HEADER = 55;
const KEYS = { '1': 'whole', '2': 'half', '3': 'quarter', '4': 'eighth' };

function clefForMelody(draft, voiceId) {
  const preferred = CLEFS[voiceId];
  const alternate = CLEFS[preferred.name === 'treble' ? 3 : 0];
  const ledgerCost = clef => draft.notes.reduce((cost, note) => {
    const position = staffPosition(writtenPitch(note));
    const distance = Math.max(0, clef.bottom - position - 1, position - clef.bottom - 9);
    return cost + distance * note.durationSteps;
  }, 0);
  return ledgerCost(alternate) + EDITOR_BAR < ledgerCost(preferred) ? alternate : preferred;
}

function drawEditorScore(staff, draft, voiceId, clef) {
  const { StaveTie, Voice } = globalThis.Vex.Flow;
  const range = VOCAL_RANGES[voiceId];
  const positions = draft.notes.map(note => staffPosition(writtenPitch(note)));
  const voiceMatches = clef.name === CLEFS[voiceId].name;
  const bottom = Math.min(clef.bottom - 2, voiceMatches ? staffPosition(spellPitch(range.min)) : clef.bottom, ...positions) - 1;
  const top = Math.max(clef.bottom + 10, voiceMatches ? staffPosition(spellPitch(range.max)) : clef.bottom, ...positions) + 1;
  const topPadding = Math.max(0, (top - clef.bottom - 8) * 5 - 8);
  const rowHeight = topPadding + 97 + Math.max(0, (clef.bottom - bottom) * 5 - 10);
  const totalMeasures = draft.measures + 1;
  const track = buildVoiceTrack(voiceId, 'melody', draft.notes, totalMeasures, EDITOR_QUARTER);
  const measures = sliceVoiceIntoMeasures(track, totalMeasures).map((events, index) => ({
    events, index, width: Math.max(124, 54 + events.length * 22),
  }));
  const width = Math.max(staff.clientWidth, ...measures.map(bar => bar.width + HEADER + 2 * LEFT));
  const rows = [];
  let row;
  for (const bar of measures) {
    if (!row || row.used + bar.width > width - 2 * LEFT) {
      row = { used: HEADER, measures: [] };
      rows.push(row);
    }
    row.used += bar.width;
    row.measures.push(bar);
  }

  staff.replaceChildren();
  const { context, svg } = createNotationSurface(staff, width, rowHeight * rows.length + 8);
  svg.setAttribute('aria-hidden', 'true');
  staff.dataset.clef = clef.name;
  const selection = svgElement('rect', { rx: 5, class: 'editor-selection' });
  const caret = svgElement('line', { class: 'editor-caret' });
  const playback = svgElement('rect', { rx: 4, class: 'editor-playback', visibility: 'hidden' });
  svg.prepend(selection, playback);

  const cells = [];
  for (const [rowIndex, system] of rows.entries()) {
    const rowTop = rowIndex * rowHeight;
    const evenly = Math.max(0, Math.min(42, (width - 2 * LEFT - system.used) / system.measures.length));
    let x = LEFT;
    let previousNote;
    for (const [column, bar] of system.measures.entries()) {
      const barWidth = bar.width + evenly + (column === 0 ? HEADER : 0);
      const stave = createStave(x, rowTop + topPadding, barWidth, column === 0 ? clef : null, null, bar.index === 0)
        .setContext(context).draw();
      const placeholder = bar.index === draft.measures;
      const baseline = stave.getYForLine(4);
      const stepHeight = stave.getSpacingBetweenLines() / 2;
      const left = stave.getNoteStartX();
      const right = x + barWidth;
      const pitchY = position => baseline - (position - clef.bottom) * stepHeight;
      let offset = 0;
      const alterations = new Map();
      const drawn = bar.events.map(event => {
        const spelling = event.isRest ? null : writtenPitch(draft.notes[event.noteIndex]);
        const position = spelling ? staffPosition(spelling) : null;
        const accidental = spelling && !event.tieStop && (alterations.get(position) ?? 0) !== spelling.alter ? spelling.alter : null;
        if (accidental != null) alterations.set(position, accidental);
        const tick = createStaveNote(clef, event, spelling, accidental);
        if (placeholder) tick.setStyle({ fillStyle: '#9aa59f', strokeStyle: '#9aa59f' });
        const entry = { event, offset, position, tick };
        offset += event.dur;
        return entry;
      });
      formatVoices([new Voice('4/4').addTickables(drawn.map(entry => entry.tick))], [stave], context);
      const anchors = [];
      for (const { event, offset: beat, position, tick } of drawn) {
        const center = tick.getAbsoluteX() + tick.getGlyphWidth() / 2;
        anchors.push({ step: beat, x: center, y: position == null ? baseline - 17 : pitchY(position), event });
        if (event.isRest) continue;
        if (event.tieStop) new StaveTie({ first_note: previousNote, last_note: tick }).setContext(context).draw();
        if (event.tieStart && column === system.measures.length - 1) new StaveTie({ first_note: tick }).setContext(context).draw();
        previousNote = tick;
      }
      anchors.push({ step: EDITOR_BAR, x: Math.max(right - 10, anchors.at(-1).x + 5) });
      const stepX = Array.from({ length: EDITOR_BAR }, (_, step) => {
        const upper = anchors.findIndex(anchor => anchor.step > step);
        const a = anchors[upper - 1];
        const b = anchors[upper];
        return a.x + (b.x - a.x) * (step - a.step) / (b.step - a.step);
      });
      svg.append(svgElement('text', { x: left + 6, y: baseline - 58, class: placeholder ? 'editor-measure editor-add-measure' : 'editor-measure' },
        placeholder ? '+' : String(bar.index + 1)));
      if (placeholder) svg.append(svgElement('rect', {
        x: left - 3, y: baseline - 47, width: right - left - 4, height: 54, rx: 5, class: 'editor-empty',
      }));
      for (let beat = 0; beat < EDITOR_BAR; beat += EDITOR_QUARTER) {
        const mark = stepX[beat];
        svg.append(svgElement('line', { x1: mark, x2: mark, y1: baseline + 9, y2: baseline + 12, class: 'editor-beat' }));
      }
      cells.push({ measure: bar.index, left: left - 4, right, rowTop, rowHeight, stepX, baseline, stepHeight, pitchY, anchors,
        hasNotes: drawn.some(entry => !entry.event.isRest) });
      x = right;
    }
  }
  const ghost = svgElement('ellipse', { rx: 6, ry: 4.2, class: 'editor-ghost', visibility: 'hidden' });
  svg.append(caret, ghost);
  return { svg, cells, clef, bottom, top, selection, caret, ghost, playback };
}

/** One eighth-grid score serves both whole-note and florid input. */
export function initMelodyEditor(onChange) {
  const staff = document.getElementById('melodyStaff');
  const readout = document.getElementById('melodySelection');
  const errorOutput = document.getElementById('melodyEditError');
  const durations = [...document.querySelectorAll('[data-note-value]')];
  const accidentals = [...document.querySelectorAll('#melodyToolbar [data-accidental]')];
  const dot = document.getElementById('melodyDot');
  const tie = document.getElementById('melodyTie');
  const rest = document.getElementById('melodyRest');
  const undo = document.getElementById('melodyUndo');
  const redo = document.getElementById('melodyRedo');
  const remove = document.getElementById('melodyRemove');
  const clear = document.getElementById('melodyClear');
  const insertBar = document.getElementById('melodyInsertBar');
  const removeBar = document.getElementById('melodyRemoveBar');
  const past = [];
  const future = [];
  let draft = draftFromPitches([]);
  let voiceId = 0;
  let clef = CLEFS[voiceId];
  let step = 0;
  let value = 'quarter';
  let dotted = false;
  let alter = 0;
  let keyboardPosition;
  let geometry;
  let playbackStep = -1;

  const selectedNote = () => noteAtStep(draft.notes, step);
  const measureAtCursor = () => Math.floor(step / EDITOR_BAR);
  const duration = () => EDITOR_DURATIONS[value] * (dotted ? 1.5 : 1);
  const supportsDot = name => name === 'half' || name === 'quarter';
  const reportError = message => {
    errorOutput.hidden = !message;
    errorOutput.textContent = message;
  };

  function syncTools() {
    const note = selectedNote();
    if (!note) return;
    for (const [name, length] of Object.entries(EDITOR_DURATIONS)) {
      if (note.durationSteps === length || (supportsDot(name) && note.durationSteps === 1.5 * length)) {
        value = name;
        dotted = note.durationSteps !== length;
        break;
      }
    }
    alter = writtenPitch(note).alter;
  }

  function mark(element, at, size) {
    const cell = geometry.cells[Math.floor(at / EDITOR_BAR)];
    if (!cell) { element.setAttribute('visibility', 'hidden'); return; }
    element.removeAttribute('visibility');
    element.setAttribute('x', cell.stepX[at % EDITOR_BAR] - size / 2);
    element.setAttribute('y', cell.baseline - 48);
    element.setAttribute('width', size);
    element.setAttribute('height', 54);
  }

  function paint() {
    const cell = geometry.cells[measureAtCursor()];
    const x = cell.stepX[step % EDITOR_BAR];
    mark(geometry.selection, step, 19);
    const { caret } = geometry;
    caret.setAttribute('x1', x - 10);
    caret.setAttribute('x2', x - 10);
    caret.setAttribute('y1', cell.baseline - 44);
    caret.setAttribute('y2', cell.baseline + 4);
    mark(geometry.playback, playbackStep, 22);
    if (keyboardPosition != null) showGhost(cell, step % EDITOR_BAR, keyboardPosition);
    else geometry.ghost.setAttribute('visibility', 'hidden');

    const note = selectedNote();
    const beat = step % EDITOR_BAR / EDITOR_QUARTER;
    readout.textContent = `Takt ${measureAtCursor() + 1} · Schlag ${Math.floor(beat) + 1}${beat % 1 ? ' +' : ''} · ${note ? noteLabel(note) : 'Einfügemarke'}`;
    staff.dataset.position = String(step);
    durations.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.noteValue === value)));
    accidentals.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.accidental) === alter)));
    dot.disabled = !supportsDot(value);
    dot.setAttribute('aria-pressed', String(dotted));
    tie.disabled = !note;
    tie.setAttribute('aria-pressed', String(Boolean(note && tieBoundary(note, step) != null)));
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    remove.disabled = !note;
    removeBar.disabled = measureAtCursor() >= draft.measures;
    clear.disabled = !draft.measures;
  }

  function showGhost(cell, offset, position) {
    geometry.ghost.setAttribute('cx', cell.stepX[offset]);
    geometry.ghost.setAttribute('cy', cell.pitchY(position));
    geometry.ghost.removeAttribute('visibility');
  }

  function render() {
    geometry = drawEditorScore(staff, draft, voiceId, clef);
    paint();
  }

  function select(at, updateTools = true) {
    step = Math.max(0, Math.min((draft.measures + 1) * EDITOR_BAR - 1, at));
    keyboardPosition = undefined;
    if (updateTools) syncTools();
    reportError('');
    paint();
  }

  function replace(next, at, nextClef) {
    draft = next;
    clef = nextClef;
    step = Math.max(0, Math.min((draft.measures + 1) * EDITOR_BAR - 1, at));
    keyboardPosition = undefined;
    reportError('');
    render();
    onChange(draft);
  }

  function commit(next, at = step, nextClef = clef) {
    past.push({ draft, step, clef });
    if (past.length > 100) past.shift();
    future.length = 0;
    replace(next, at, nextClef);
  }

  function traverse(from, to) {
    const previous = from.pop();
    if (!previous) return;
    to.push({ draft, step, clef });
    replace(previous.draft, previous.step, previous.clef);
    syncTools();
    paint();
  }

  function act(action, focus = true) {
    try { action(); } catch (error) { reportError(error.message); }
    if (focus) staff.focus({ preventScroll: true });
  }

  function setValue(next, useDot = dotted) {
    const withDot = supportsDot(next) && useDot;
    const note = selectedNote();
    const length = EDITOR_DURATIONS[next] * (withDot ? 1.5 : 1);
    const resized = note && note.durationSteps !== length ? writeDraftEvent(draft, note.startStep, length, note) : null;
    value = next;
    dotted = withDot;
    if (resized) commit(resized, note.startStep);
    else paint();
  }

  function writePitch(pitch, advancing = true) {
    const note = selectedNote();
    const at = note?.startStep ?? step;
    const length = note?.durationSteps ?? duration();
    const next = writeDraftEvent(draft, at, length, pitch);
    if (note && noteLabel(note) === noteLabel(pitch)) select(advancing ? at + length : step);
    else commit(next, advancing ? at + length : step);
  }

  function insertRest() {
    const note = selectedNote();
    const at = note?.startStep ?? step;
    const length = note?.durationSteps ?? duration();
    const next = writeDraftEvent(draft, at, length, null);
    if (!note && next.measures === draft.measures) select(at + length, false);
    else commit(next, at + length);
  }

  function erase(backward = false) {
    const note = selectedNote() ?? (backward ? draft.notes.findLast(item => endStep(item) <= step) : null);
    if (note) commit(writeDraftEvent(draft, note.startStep, note.durationSteps, null), note.startStep);
  }

  function toggleTie() {
    if (selectedNote()) commit(editTie(draft, step, duration()));
  }

  function hit(event) {
    const { svg, cells, clef, bottom, top } = geometry;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const cell = cells.find(bar => x >= bar.left && x < bar.right && y >= bar.rowTop && y < bar.rowTop + bar.rowHeight);
    if (!cell) return null;
    const position = clef.bottom + Math.round((cell.baseline - y) / cell.stepHeight);
    if (position < bottom || position > top) return null;
    const hitNote = cell.anchors.find(anchor => anchor.event && !anchor.event.isRest && Math.abs(anchor.x - x) <= 10 && Math.abs(anchor.y - y) <= 8);
    let offset = 0;
    if (hitNote) offset = hitNote.step;
    else if (cell.hasNotes || value !== 'whole') {
      offset = cell.stepX.reduce((nearest, mark, i, all) => Math.abs(mark - x) < Math.abs(all[nearest] - x) ? i : nearest, 0);
    }
    return { cell, offset, position, hitNote };
  }

  staff.addEventListener('pointermove', event => {
    const target = hit(event);
    if (target && !target.hitNote) showGhost(target.cell, target.offset, target.position);
    else geometry.ghost.setAttribute('visibility', 'hidden');
  });
  staff.addEventListener('pointerleave', () => geometry.ghost.setAttribute('visibility', 'hidden'));
  staff.addEventListener('click', event => {
    const target = hit(event);
    if (!target) return;
    act(() => {
      select(target.cell.measure * EDITOR_BAR + target.offset, Boolean(target.hitNote));
      if (!target.hitNote) writePitch(noteAtPosition(target.position, alter));
    });
  });

  staff.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) traverse(future, past);
      else traverse(past, future);
      return;
    }
    if (event.altKey || !(KEYS[key] || /^[a-hr.t0]$/.test(key)
      || ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'enter', 'delete', 'backspace', 'home', 'end'].includes(key))) return;
    event.preventDefault();
    act(() => {
      const note = selectedNote() ?? draft.notes.findLast(item => endStep(item) <= step);
      const position = keyboardPosition ?? staffPosition(note ? writtenPitch(note) : spellPitch(Math.round((VOCAL_RANGES[voiceId].min + VOCAL_RANGES[voiceId].max) / 2)));
      if (KEYS[key]) setValue(KEYS[key]);
      else if (key === '.') setValue(value, !dotted);
      else if (key === '0' || key === 'r') insertRest();
      else if (key === 't') toggleTie();
      else if (key === 'delete' || key === 'backspace') erase(key === 'backspace');
      else if (key === 'home' || key === 'end') select(key === 'home' ? 0 : draft.measures * EDITOR_BAR);
      else if (key === 'arrowleft' || key === 'arrowright') select(step + (event.shiftKey ? EDITOR_QUARTER : 1) * (key === 'arrowleft' ? -1 : 1));
      else if (key === 'arrowup' || key === 'arrowdown') {
        const nextPosition = position + (key === 'arrowup' ? 1 : -1);
        if (selectedNote()) writePitch(noteAtPosition(nextPosition, alter), false);
        else if (nextPosition >= geometry.bottom && nextPosition <= geometry.top) { keyboardPosition = nextPosition; paint(); }
      } else if (key === 'enter') writePitch(noteAtPosition(position, alter));
      else {
        const letter = 'cdefgab'.indexOf(key === 'h' ? 'b' : key);
        const nearest = 7 * Math.round((position - letter) / 7) + letter;
        writePitch(noteAtPosition(nearest, alter));
      }
    }, false);
  });

  for (const button of durations) button.addEventListener('click', () => act(() => setValue(button.dataset.noteValue)));
  for (const button of accidentals) button.addEventListener('click', () => act(() => {
    const accidental = Number(button.dataset.accidental);
    const note = selectedNote();
    if (note) writePitch(noteAtPosition(staffPosition(writtenPitch(note)), accidental), false);
    alter = accidental;
    paint();
  }));
  dot.addEventListener('click', () => act(() => setValue(value, !dotted)));
  rest.addEventListener('click', () => act(insertRest));
  tie.addEventListener('click', () => act(toggleTie));
  remove.addEventListener('click', () => act(() => erase()));
  clear.addEventListener('click', () => act(() => commit(draftFromPitches([]), 0, CLEFS[voiceId])));
  undo.addEventListener('click', () => act(() => traverse(past, future)));
  redo.addEventListener('click', () => act(() => traverse(future, past)));
  insertBar.addEventListener('click', () => act(() => {
    const measure = measureAtCursor();
    commit(insertDraftBar(draft, measure), measure * EDITOR_BAR);
  }));
  removeBar.addEventListener('click', () => act(() => commit(removeDraftBar(draft, measureAtCursor()))));

  let width = staff.clientWidth;
  new ResizeObserver(() => {
    if (width === staff.clientWidth) return;
    width = staff.clientWidth;
    render();
  }).observe(staff);
  render();

  return {
    get draft() { return draft; },
    load(next) {
      if (isWholeNoteCantus(next)) { value = 'whole'; dotted = false; }
      else { value = 'quarter'; dotted = false; }
      alter = 0;
      commit(next, 0, clefForMelody(next, voiceId));
    },
    setVoice(id) { voiceId = id; clef = clefForMelody(draft, id); render(); },
    setPlayback(at) { playbackStep = at; mark(geometry.playback, at, 22); },
  };
}
