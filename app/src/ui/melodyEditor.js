import { defaultKeySigAlter, sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { barLabel, timeBounds, barStepsFor } from '../theory/meter.js';
import { spellPitch } from '../theory/key.js';
import { buildVoiceTrack } from '../theory/score.js';
import { formatSpelling, getLang, t } from './i18n.js';
import { CLEFS, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';
import { createMarqueeDrag, getStaffClipboard, selectStepRangeFromMarquee, setStaffClipboard } from './staffInteraction.js';
import {
  EDITOR_QUARTER, EDITOR_DURATIONS, changePickup, changeDraftMeter, clearDraftRange, draftBarSteps, draftFromPitches,
  editTie, endStep, extractDraftRange, insertDraftBar, isWholeNoteCantus, noteAtPosition, noteAtStep, noteLabel,
  pasteDraftRange, removeDraftBars, shiftDraftRangeDiatonic, staffPosition, tieBoundary, transposeDraft,
  transposeDraftRange, writtenPitch, writeDraftEvent,
} from './melodyDraft.js';

const LEFT = 14;
const HEADER = 55;
const SIGNATURES = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#'];
const KEYS = { '1': 'whole', '2': 'half', '3': 'quarter', '4': 'eighth' };

const HAND_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"></path><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"></path><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"></path><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path></svg>';
const PENCIL_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path></svg>';

function clefForMelody(draft, voiceId) {
  const barSteps = draftBarSteps(draft);
  const preferred = CLEFS[voiceId];
  const alternate = CLEFS[preferred.name === 'treble' ? 3 : 0];
  const ledgerCost = clef => draft.notes.reduce((cost, note) => {
    const position = staffPosition(writtenPitch(note));
    const distance = Math.max(0, clef.bottom - position - 1, position - clef.bottom - 9);
    return cost + distance * note.durationSteps;
  }, 0);
  return ledgerCost(alternate) + barSteps < ledgerCost(preferred) ? alternate : preferred;
}

function drawEditorScore(staff, draft, voiceId, clef, keyCtx = null, vocalRanges = VOCAL_RANGES) {
  const { StaveTie, Voice } = globalThis.Vex.Flow;
  const meterId = draft.meter || '4/4';
  const barSteps = barStepsFor(meterId, EDITOR_QUARTER);
  const fifths = keyCtx?.fifths ?? 0;
  const sig = SIGNATURES[fifths + 6] || 'C';
  const headerW = HEADER + Math.abs(fifths) * 11;
  const range = (vocalRanges || VOCAL_RANGES)[voiceId];
  const positions = draft.notes.map(note => staffPosition(writtenPitch(note, keyCtx)));
  const voiceMatches = clef.name === CLEFS[voiceId].name;
  const bottom = Math.min(clef.bottom - 2, voiceMatches ? staffPosition(spellPitch(range.min, keyCtx)) : clef.bottom, ...positions) - 1;
  const top = Math.max(clef.bottom + 10, voiceMatches ? staffPosition(spellPitch(range.max, keyCtx)) : clef.bottom, ...positions) + 1;
  const topPadding = Math.max(0, (top - clef.bottom - 8) * 5 - 8);
  const rowHeight = topPadding + 97 + Math.max(0, (clef.bottom - bottom) * 5 - 10);
  const totalMeasures = draft.measures + 1;
  const track = buildVoiceTrack(voiceId, 'melody', draft.notes, totalMeasures, EDITOR_QUARTER, meterId);
  const measures = sliceVoiceIntoMeasures(track, totalMeasures, EDITOR_QUARTER, meterId, draft).map((events, index) => ({
    events, index, width: Math.max(124, 54 + events.length * 22),
  }));
  const width = Math.max(staff.clientWidth, ...measures.map(bar => bar.width + headerW + 2 * LEFT));
  const rows = [];
  let row;
  for (const bar of measures) {
    if (!row || row.used + bar.width > width - 2 * LEFT) {
      row = { used: headerW, measures: [] };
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
  const rangeLayer = svgElement('g', { class: 'editor-range-layer' });
  const caret = svgElement('line', { class: 'editor-caret' });
  const playback = svgElement('rect', { rx: 4, class: 'editor-playback', visibility: 'hidden' });
  svg.prepend(rangeLayer, selection, playback);

  const cells = [];
  for (const [rowIndex, system] of rows.entries()) {
    const rowTop = rowIndex * rowHeight;
    const evenly = Math.max(0, Math.min(42, (width - 2 * LEFT - system.used) / system.measures.length));
    let x = LEFT;
    let previousNote;
    for (const [column, bar] of system.measures.entries()) {
      const barWidth = bar.width + evenly + (column === 0 ? headerW : 0);
      const stave = createStave(
        x, rowTop + topPadding, barWidth,
        column === 0 ? clef : null,
        column === 0 && sig !== 'C' ? sig : null,
        bar.index === 0 ? meterId : null
      ).setContext(context).draw();
      const placeholder = bar.index === draft.measures;
      const baseline = stave.getYForLine(4);
      const stepHeight = stave.getSpacingBetweenLines() / 2;
      const left = stave.getNoteStartX();
      const right = x + barWidth;
      const pitchY = position => baseline - (position - clef.bottom) * stepHeight;
      let offset = !bar.index ? timeBounds(draft).start : 0;
      const alterations = new Map();
      const drawn = bar.events.map(event => {
        const spelling = event.isRest ? null : writtenPitch(draft.notes[event.noteIndex], keyCtx);
        const position = spelling ? staffPosition(spelling) : null;
        const defaultAlt = spelling ? defaultKeySigAlter(spelling.letterIdx, fifths) : 0;
        const accidental = spelling && !event.tieStop && (alterations.get(position) ?? defaultAlt) !== spelling.alter ? spelling.alter : null;
        if (accidental != null) alterations.set(position, accidental);
        const tick = createStaveNote(clef, event, spelling, accidental);
        if (placeholder) tick.setStyle({ fillStyle: '#9aa59f', strokeStyle: '#9aa59f' });
        const entry = { event, offset, position, tick };
        offset += event.dur;
        return entry;
      });
      formatVoices([new Voice(meterId).setStrict(false).addTickables(drawn.map(entry => entry.tick))], [stave], context);
      const anchors = [];
      for (const { event, offset: beat, position, tick } of drawn) {
        const center = tick.getAbsoluteX() + tick.getGlyphWidth() / 2;
        anchors.push({ step: beat, x: center, y: position == null ? baseline - 17 : pitchY(position), event });
        if (event.isRest) continue;
        if (event.tieStop) new StaveTie({ first_note: previousNote, last_note: tick }).setContext(context).draw();
        if (event.tieStart && column === system.measures.length - 1) new StaveTie({ first_note: tick }).setContext(context).draw();
        previousNote = tick;
      }
      anchors.push({ step: barSteps, x: Math.max(right - 10, anchors.at(-1).x + 5) });
      const stepX = Array.from({ length: barSteps }, (_, step) => {
        if (step <= anchors[0].step) return anchors[0].x;
        const upper = anchors.findIndex(anchor => anchor.step > step);
        const a = anchors[upper - 1];
        const b = anchors[upper];
        return a.x + (b.x - a.x) * (step - a.step) / (b.step - a.step);
      });
      svg.append(svgElement('text', { x: left + 6, y: baseline - 58, class: placeholder ? 'editor-measure editor-add-measure' : 'editor-measure' },
        placeholder ? '+' : barLabel(draft,bar.index,getLang())));
      if (placeholder) svg.append(svgElement('rect', {
        x: left - 3, y: baseline - 47, width: right - left - 4, height: 54, rx: 5, class: 'editor-empty',
      }));
      for (let beat = !bar.index ? timeBounds(draft).start : 0; beat < barSteps; beat += EDITOR_QUARTER) {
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
  return { svg, cells, clef, bottom, top, selection, rangeLayer, caret, ghost, playback, barSteps };
}

/** One eighth-grid score serves both whole-note and florid input. */
export function initMelodyEditor(onChange, options = {}) {
  const { onTogglePlay = null } = options;
  const staff = document.getElementById('melodyStaff');
  const readout = document.getElementById('melodySelection');
  const errorOutput = document.getElementById('melodyEditError');
  const modeToggle = document.getElementById('melodyModeToggle');
  const durations = [...document.querySelectorAll('[data-note-value]')];
  const accidentals = [...document.querySelectorAll('#melodyToolbar [data-accidental]')];
  const dot = document.getElementById('melodyDot');
  const tie = document.getElementById('melodyTie');
  const rest = document.getElementById('melodyRest');
  const undo = document.getElementById('melodyUndo');
  const redo = document.getElementById('melodyRedo');
  const remove = document.getElementById('melodyRemove');
  const clear = document.getElementById('melodyClear');
  const past = [];
  const future = [];
  let draft = draftFromPitches([]);
  let voiceId = 0;
  let clef = CLEFS[voiceId];
  let keyCtx = null;
  let vocalRanges = VOCAL_RANGES;
  let mode = 'write';
  let step = 0;
  let selStart = null;
  let selEnd = null;
  let selAnchor = null;
  let value = 'quarter';
  let dotted = false;
  let alter = 0;
  let keyboardPosition;
  let geometry;
  let playbackStep = -1;

  const editorBar = () => draftBarSteps(draft);
  const selectedNote = () => noteAtStep(draft.notes, step);
  const measureAtCursor = () => Math.floor(step / editorBar());
  const hasRange = () => selStart != null && selEnd != null && selEnd > selStart;
  const duration = () => EDITOR_DURATIONS[value] * (dotted ? 1.5 : 1);
  const supportsDot = name => name === 'half' || name === 'quarter';
  const reportError = message => {
    errorOutput.hidden = !message;
    errorOutput.textContent = message;
  };

  function clearRange() {
    selStart = null;
    selEnd = null;
    selAnchor = null;
  }

  function setRange(start, end, anchor = start) {
    const maxStep = Math.max(0, draft.measures * editorBar());
    const lo = Math.max(0, Math.min(maxStep, Math.min(start, end)));
    const hi = Math.max(0, Math.min(maxStep, Math.max(start, end)));
    if (hi <= lo) {
      clearRange();
      return;
    }
    selStart = lo;
    selEnd = hi;
    selAnchor = Math.max(0, Math.min(maxStep, anchor));
  }

  function effectiveRange() {
    const bar = editorBar();
    if (hasRange()) return [selStart, selEnd];
    const note = selectedNote();
    if (note) return [note.startStep, endStep(note)];
    const m = measureAtCursor();
    if (m < draft.measures) return [m * bar, (m + 1) * bar];
    return null;
  }

  function syncModeButton() {
    if (!modeToggle) return;
    const isSelect = mode === 'select';
    modeToggle.innerHTML = isSelect ? PENCIL_ICON_SVG : HAND_ICON_SVG;
    modeToggle.setAttribute('aria-pressed', String(isSelect));
    const label = isSelect ? t('modeToWrite') : t('modeToSelect');
    modeToggle.setAttribute('aria-label', label);
    modeToggle.setAttribute('title', label);
    staff.dataset.mode = mode;
  }

  function setMode(nextMode) {
    mode = nextMode === 'select' ? 'select' : 'write';
    keyboardPosition = undefined;
    if (mode === 'select') geometry?.ghost?.setAttribute('visibility', 'hidden');
    syncModeButton();
    paint();
  }

  function paintRangeSelection() {
    if (!geometry?.rangeLayer) return;
    geometry.rangeLayer.replaceChildren();
    if (!hasRange()) return;
    const bar = editorBar();
    for (const cell of geometry.cells) {
      if (cell.measure >= draft.measures) continue;
      const barStart = cell.measure * bar;
      const barEnd = barStart + bar;
      if (selEnd <= barStart || selStart >= barEnd) continue;
      const s = Math.max(selStart, barStart) - barStart;
      const e = Math.min(selEnd, barEnd) - barStart;
      const x1 = s === 0 ? cell.left + 2 : cell.stepX[s] - 9;
      const x2 = e === bar ? cell.right - 2 : cell.stepX[e] - 9;
      geometry.rangeLayer.append(svgElement('rect', {
        x: x1,
        y: cell.baseline - 48,
        width: Math.max(14, x2 - x1),
        height: 54,
        rx: 4,
        class: 'editor-range-selection',
      }));
    }
  }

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
    alter = writtenPitch(note, keyCtx).alter;
  }

  function mark(element, at, size) {
    const bar = editorBar();
    const cell = geometry.cells[Math.floor(at / bar)];
    if (!cell) { element.setAttribute('visibility', 'hidden'); return; }
    element.removeAttribute('visibility');
    element.setAttribute('x', cell.stepX[at % bar] - size / 2);
    element.setAttribute('y', cell.baseline - 48);
    element.setAttribute('width', size);
    element.setAttribute('height', 54);
  }

  function formatBeatPos(stepPos, bar) {
    const barNum = barLabel(draft,Math.floor(stepPos / bar),getLang());
    const beat = (stepPos % bar) / EDITOR_QUARTER;
    const beatStr = `${Math.floor(beat) + 1}${beat % 1 ? ' +' : ''}`;
    return `${barNum} · ${t('beatWord')} ${beatStr}`;
  }

  function paint() {
    syncModeButton();
    const bar = editorBar();
    const cell = geometry.cells[measureAtCursor()];
    const x = cell.stepX[step % bar];
    const { caret } = geometry;

    paintRangeSelection();
    if (hasRange()) {
      geometry.selection.setAttribute('visibility', 'hidden');
      caret.setAttribute('visibility', 'hidden');
    } else {
      mark(geometry.selection, step, 19);
      if (mode === 'write') {
        caret.removeAttribute('visibility');
        caret.setAttribute('x1', x - 10);
        caret.setAttribute('x2', x - 10);
        caret.setAttribute('y1', cell.baseline - 44);
        caret.setAttribute('y2', cell.baseline + 4);
      } else {
        caret.setAttribute('visibility', 'hidden');
      }
    }

    mark(geometry.playback, playbackStep, 22);
    if (mode === 'write' && keyboardPosition != null) showGhost(cell, step % bar, keyboardPosition);
    else geometry.ghost.setAttribute('visibility', 'hidden');

    const note = selectedNote();
    if (hasRange()) {
      if (selStart % bar === 0 && selEnd % bar === 0) {
        const m1 = selStart / bar;
        const m2 = selEnd / bar - 1;
        readout.textContent = m1 === m2 ? `${barLabel(draft,m1,getLang())}` : `${barLabel(draft,m1,getLang())}–${barLabel(draft,m2,getLang())}`;
      } else {
        readout.textContent = `${formatBeatPos(selStart, bar)} – ${formatBeatPos(selEnd - 1, bar)}`;
      }
    } else {
      const beat = (step % bar) / EDITOR_QUARTER;
      const beatStr = `${Math.floor(beat) + 1}${beat % 1 ? ' +' : ''}`;
      readout.textContent = note
        ? `${barLabel(draft,measureAtCursor(),getLang())} · ${t('beatWord')} ${beatStr} · ${formatSpelling(writtenPitch(note, keyCtx))}`
        : `${barLabel(draft,measureAtCursor(),getLang())} · ${t('beatWord')} ${beatStr}`;
    }

    staff.dataset.position = String(step);
    durations.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.noteValue === value)));
    accidentals.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.accidental) === alter)));
    dot.disabled = !supportsDot(value);
    dot.setAttribute('aria-pressed', String(dotted));
    tie.disabled = !note;
    tie.setAttribute('aria-pressed', String(Boolean(note && tieBoundary(note, step, draft.meter) != null)));
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    remove.disabled = !note && !hasRange();
    clear.disabled = !draft.measures;
  }

  function showGhost(cell, offset, position) {
    geometry.ghost.setAttribute('cx', cell.stepX[offset]);
    geometry.ghost.setAttribute('cy', cell.pitchY(position));
    geometry.ghost.removeAttribute('visibility');
  }

  function render() {
    geometry = drawEditorScore(staff, draft, voiceId, clef, keyCtx, vocalRanges);
    paint();
  }

  function select(at, updateTools = true, keepRange = false) {
    step = Math.max(timeBounds(draft).start, Math.min((draft.measures + 1) * editorBar() - 1, at));
    if (!keepRange) clearRange();
    keyboardPosition = undefined;
    if (updateTools) syncTools();
    reportError('');
    paint();
  }

  function replace(next, at, nextClef) {
    draft = next;
    clef = nextClef;
    step = Math.max(timeBounds(draft).start, Math.min((draft.measures + 1) * editorBar() - 1, at));
    keyboardPosition = undefined;
    reportError('');
    render();
    onChange(draft);
  }

  function commit(next, at = step, nextClef = clef, preserveRange = false) {
    past.push({ draft, step, clef, selStart, selEnd, selAnchor });
    if (past.length > 100) past.shift();
    future.length = 0;
    if (!preserveRange) clearRange();
    replace(next, at, nextClef);
  }

  function traverse(from, to) {
    const previous = from.pop();
    if (!previous) return;
    to.push({ draft, step, clef, selStart, selEnd, selAnchor });
    selStart = previous.selStart ?? null;
    selEnd = previous.selEnd ?? null;
    selAnchor = previous.selAnchor ?? null;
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
    if (hasRange()) {
      const target = selStart;
      commit(clearDraftRange(draft, selStart, selEnd), target);
      return;
    }
    const note = selectedNote();
    const at = note?.startStep ?? step;
    const length = note?.durationSteps ?? duration();
    const next = writeDraftEvent(draft, at, length, null);
    if (!note && next.measures === draft.measures) select(at + length, false);
    else commit(next, at + length);
  }

  function erase(backward = false) {
    if (hasRange()) {
      const target = selStart;
      commit(clearDraftRange(draft, selStart, selEnd), target);
      return;
    }
    const note = selectedNote() ?? (backward ? draft.notes.findLast(item => endStep(item) <= step) : null);
    if (note) commit(writeDraftEvent(draft, note.startStep, note.durationSteps, null), note.startStep);
  }

  function toggleTie() {
    if (selectedNote()) commit(editTie(draft, step, duration()));
  }

  function copySelection() {
    const range = effectiveRange();
    if (!range) return null;
    const clip = extractDraftRange(draft, range[0], range[1]);
    setStaffClipboard(clip);
    return { range, clip };
  }

  function cutSelection() {
    const copied = copySelection();
    if (!copied) return;
    const [lo, hi] = copied.range;
    commit(clearDraftRange(draft, lo, hi), lo);
  }

  function pasteAtCursor() {
    const clip = getStaffClipboard();
    if (!clip) return;
    const bar = editorBar();
    const target = hasRange()
      ? (selEnd < draft.measures * bar ? selStart : selStart)
      : step;
    const next = pasteDraftRange(draft, target, clip);
    setRange(target, target + clip.lengthSteps);
    commit(next, target, clef, true);
  }

  function repeatSelection() {
    const range = effectiveRange();
    if (!range) return;
    const [lo, hi] = range;
    const clip = extractDraftRange(draft, lo, hi);
    const next = pasteDraftRange(draft, hi, clip);
    setRange(hi, hi + clip.lengthSteps);
    commit(next, hi, clef, true);
  }

  function transposeRangeOrNote(semitones) {
    if (hasRange()) {
      const [lo, hi] = [selStart, selEnd];
      const next = transposeDraftRange(draft, lo, hi, semitones, keyCtx);
      commit(next, lo, clefForMelody(next, voiceId), true);
      return true;
    }
    const note = selectedNote();
    if (!note) return false;
    const next = transposeDraftRange(draft, note.startStep, endStep(note), semitones, keyCtx);
    commit(next, note.startStep, clefForMelody(next, voiceId));
    return true;
  }

  function shiftDiatonicRangeOrNote(diatonicSteps) {
    const range = hasRange()
      ? [selStart, selEnd]
      : (selectedNote() ? [selectedNote().startStep, endStep(selectedNote())] : null);
    if (!range) return false;
    const next = shiftDraftRangeDiatonic(draft, range[0], range[1], diatonicSteps, keyCtx);
    commit(next, range[0], clefForMelody(next, voiceId), hasRange());
    return true;
  }

  function deleteSelectedMeasures() {
    const bar = editorBar();
    if (hasRange()) {
      const m1 = Math.floor(selStart / bar);
      const m2 = Math.floor((selEnd - 1) / bar);
      commit(removeDraftBars(draft, m1, m2), Math.max(0, Math.min(m1, draft.measures - 1) * bar));
    } else if (measureAtCursor() < draft.measures) {
      const m = measureAtCursor();
      commit(removeDraftBars(draft, m, m), Math.max(0, Math.min(m, draft.measures - 2) * bar));
    }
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
    const bounds = timeBounds(draft);
    if (!cell.measure) offset = Math.max(bounds.start, offset);
    if (draft.finalSteps && cell.measure === draft.measures-1) offset = Math.min(draft.finalSteps-1,offset);
    return { cell, offset, position, hitNote };
  }

  const marquee = createMarqueeDrag({
    element: staff,
    getSvg: () => geometry?.svg,
    shouldDrag: event => mode === 'select' || event.shiftKey,
    onDragSelect: (rect, _event, isLive) => {
      const bar = editorBar();
      const res = selectStepRangeFromMarquee(geometry.cells, rect, bar, draft.measures);
      if (res) {
        setRange(res.startStep, res.endStep);
        step = res.startStep;
        if (!isLive) syncTools();
        paint();
      } else if (!isLive) {
        clearRange();
        paint();
      }
    },
    onClick: (event) => {
      const target = hit(event);
      if (!target) {
        if (mode === 'select') {
          clearRange();
          paint();
        }
        return;
      }
      const bar = editorBar();
      act(() => {
        if (mode === 'select') {
          if (target.cell.measure >= draft.measures) {
            clearRange();
            select(target.cell.measure * bar, false);
            return;
          }
          const clickedNote = target.hitNote ? noteAtStep(draft.notes, target.cell.measure * bar + target.hitNote.step) : null;
          const spanStart = clickedNote ? clickedNote.startStep : target.cell.measure * bar;
          const spanEnd = clickedNote ? endStep(clickedNote) : (target.cell.measure + 1) * bar;
          if (event.shiftKey && selAnchor != null) {
            const anchorEnd = hasRange() ? selEnd : selAnchor + bar;
            setRange(Math.min(selAnchor, spanStart), Math.max(anchorEnd, spanEnd), selAnchor);
            select(spanStart, Boolean(clickedNote), true);
          } else {
            setRange(spanStart, spanEnd, spanStart);
            select(spanStart, Boolean(clickedNote), true);
          }
        } else {
          if (event.shiftKey && target.cell.measure < draft.measures) {
            const anchor = selAnchor ?? step;
            const clickedAt = target.cell.measure * bar + target.offset;
            const clickedNote = noteAtStep(draft.notes, clickedAt);
            const lo = Math.min(anchor, clickedAt);
            const hi = Math.max(anchor + 1, clickedNote ? endStep(clickedNote) : clickedAt + 1);
            setRange(lo, hi, anchor);
            select(clickedAt, Boolean(target.hitNote), true);
          } else {
            select(target.cell.measure * bar + target.offset, Boolean(target.hitNote));
            if (!target.hitNote) writePitch(noteAtPosition(target.position, alter));
          }
        }
      });
    },
  });

  staff.addEventListener('pointermove', event => {
    if (marquee.isDragging() || mode === 'select') {
      geometry.ghost.setAttribute('visibility', 'hidden');
      return;
    }
    const target = hit(event);
    if (target && !target.hitNote) showGhost(target.cell, target.offset, target.position);
    else geometry.ghost.setAttribute('visibility', 'hidden');
  });
  staff.addEventListener('pointerleave', () => geometry.ghost.setAttribute('visibility', 'hidden'));

  staff.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    const modKey = event.metaKey || event.ctrlKey;

    if (modKey) {
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) traverse(future, past);
        else traverse(past, future);
        return;
      }
      if (key === 'a') {
        event.preventDefault();
        act(() => {
          const bounds = timeBounds(draft);
          setRange(bounds.start, bounds.end, bounds.start);
          step = bounds.start;
          paint();
        }, false);
        return;
      }
      if (key === 'c') {
        event.preventDefault();
        act(() => copySelection(), false);
        return;
      }
      if (key === 'x') {
        event.preventDefault();
        act(() => cutSelection(), false);
        return;
      }
      if (key === 'v') {
        event.preventDefault();
        act(() => pasteAtCursor(), false);
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        act(() => repeatSelection(), false);
        return;
      }
      if (key === 'b') {
        event.preventDefault();
        act(() => {
          const measure = measureAtCursor();
          commit(insertDraftBar(draft, measure), measure * editorBar());
        }, false);
        return;
      }
      if (key === 'arrowup' || key === 'arrowdown') {
        event.preventDefault();
        act(() => transposeRangeOrNote(key === 'arrowup' ? 12 : -12), false);
        return;
      }
      if (key === 'arrowleft' || key === 'arrowright') {
        event.preventDefault();
        const bar = editorBar();
        act(() => select(step + (key === 'arrowleft' ? -bar : bar)), false);
        return;
      }
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        act(() => deleteSelectedMeasures(), false);
        return;
      }
      return;
    }

    if (event.altKey && event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
      event.preventDefault();
      act(() => shiftDiatonicRangeOrNote(key === 'arrowup' ? 1 : -1), false);
      return;
    }

    if (key === ' ') {
      event.preventDefault();
      onTogglePlay?.();
      return;
    }
    if (key === 'n' && !event.altKey) {
      event.preventDefault();
      act(() => setMode(mode === 'write' ? 'select' : 'write'), false);
      return;
    }
    if (key === 'escape') {
      event.preventDefault();
      act(() => {
        if (mode === 'write') setMode('select');
        else {
          clearRange();
          paint();
        }
      }, false);
      return;
    }
    if (key === 'insert' && !event.altKey) {
      event.preventDefault();
      act(() => {
        const measure = measureAtCursor();
        commit(insertDraftBar(draft, measure), measure * editorBar());
      }, false);
      return;
    }
    if (key === 'r' && hasRange()) {
      event.preventDefault();
      act(() => repeatSelection(), false);
      return;
    }

    if (event.altKey || !(KEYS[key] || /^[a-hr.t0+]$/.test(key)
      || ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'enter', 'delete', 'backspace', 'home', 'end'].includes(key))) return;
    event.preventDefault();
    act(() => {
      const bar = editorBar();
      const activeRange = (vocalRanges || VOCAL_RANGES)[voiceId];
      const note = selectedNote() ?? draft.notes.findLast(item => endStep(item) <= step);
      const position = keyboardPosition ?? staffPosition(note ? writtenPitch(note, keyCtx) : spellPitch(Math.round((activeRange.min + activeRange.max) / 2), keyCtx));
      if (KEYS[key]) setValue(KEYS[key]);
      else if (key === '.') setValue(value, !dotted);
      else if (key === '0' || key === 'r') insertRest();
      else if (key === 't' || key === '+') toggleTie();
      else if (key === 'delete' || key === 'backspace') erase(key === 'backspace');
      else if (key === 'home' || key === 'end') {
        const targetStep = key === 'home' ? 0 : draft.measures * bar;
        if (event.shiftKey) {
          const anchor = selAnchor ?? step;
          setRange(Math.min(anchor, targetStep), Math.max(anchor, targetStep), anchor);
          select(targetStep, true, true);
        } else {
          select(targetStep);
        }
      } else if (key === 'arrowleft' || key === 'arrowright') {
        const delta = key === 'arrowleft' ? -1 : 1;
        if (event.shiftKey) {
          const anchor = selAnchor ?? step;
          const next = Math.max(0, Math.min(draft.measures * bar, (hasRange() ? (delta > 0 ? selEnd : selStart) : step) + delta * EDITOR_QUARTER));
          setRange(Math.min(anchor, next), Math.max(anchor, next), anchor);
          select(next, true, true);
        } else {
          select(step + delta);
        }
      } else if (key === 'arrowup' || key === 'arrowdown') {
        const dir = key === 'arrowup' ? 1 : -1;
        if (hasRange() || selectedNote()) {
          transposeRangeOrNote(dir);
        } else {
          const nextPosition = position + dir;
          if (nextPosition >= geometry.bottom && nextPosition <= geometry.top) { keyboardPosition = nextPosition; paint(); }
        }
      } else if (key === 'enter') {
        if (mode === 'write') writePitch(noteAtPosition(position, alter));
      } else {
        const lang = getLang();
        if (lang === 'en' && key === 'h') return;
        let effectiveAlter = alter;
        let letterKey = key;
        if (lang === 'de') {
          if (key === 'h') {
            letterKey = 'b';
            effectiveAlter = 0;
          } else if (key === 'b') {
            letterKey = 'b';
            effectiveAlter = -1;
          }
        }
        const letter = 'cdefgab'.indexOf(letterKey);
        if (letter < 0) return;
        const nearest = 7 * Math.round((position - letter) / 7) + letter;
        writePitch(noteAtPosition(nearest, effectiveAlter));
      }
    }, false);
  });

  if (modeToggle) {
    modeToggle.addEventListener('click', () => act(() => setMode(mode === 'write' ? 'select' : 'write')));
  }
  for (const button of durations) button.addEventListener('click', () => act(() => setValue(button.dataset.noteValue)));
  for (const button of accidentals) button.addEventListener('click', () => act(() => {
    const accidental = Number(button.dataset.accidental);
    const note = selectedNote();
    if (note) writePitch(noteAtPosition(staffPosition(writtenPitch(note, keyCtx)), accidental), false);
    alter = accidental;
    paint();
  }));
  dot.addEventListener('click', () => act(() => setValue(value, !dotted)));
  rest.addEventListener('click', () => act(insertRest));
  tie.addEventListener('click', () => act(toggleTie));
  remove.addEventListener('click', () => act(() => erase()));
  clear.addEventListener('click', () => act(() => commit(draftFromPitches([], draft.meter || '4/4'), 0, CLEFS[voiceId])));
  undo.addEventListener('click', () => act(() => traverse(past, future)));
  redo.addEventListener('click', () => act(() => traverse(future, past)));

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
    setPickup(length) {
      act(() => {
        const next = changePickup(draft, length);
        if (next !== draft) {
          value = length % 2 ? 'eighth' : 'quarter';
          dotted = false;
          commit(next, timeBounds(next).start);
        }
      }, false);
    },
    setMeter(nextMeter) {
      act(() => {
        const next = changeDraftMeter(draft, nextMeter);
        if (next !== draft) commit(next, 0, clefForMelody(next, voiceId));
      }, false);
    },
    transpose(semitones, targetKeyCtx = null) {
      act(() => {
        const next = transposeDraft(draft, semitones, targetKeyCtx);
        if (targetKeyCtx) keyCtx = targetKeyCtx;
        commit(next, step, clefForMelody(next, voiceId));
      }, false);
    },
    setKey(nextKeyCtx) {
      if (keyCtx?.fifths === nextKeyCtx?.fifths && keyCtx?.root === nextKeyCtx?.root) return;
      keyCtx = nextKeyCtx;
      render();
    },
    setVocalRanges(nextRanges) {
      vocalRanges = nextRanges || VOCAL_RANGES;
      render();
    },
    setVoice(id) { voiceId = id; clef = clefForMelody(draft, id); render(); },
    setPlayback(at) { playbackStep = at; mark(geometry.playback, at, 22); },
    refreshLocale() { paint(); },
    getMode() { return mode; },
  };
}
