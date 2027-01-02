import { defaultKeySigAlter, sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { barLabel, timeBounds, barStepsFor } from '../theory/meter.js';
import { spellPitch } from '../theory/key.js';
import { buildVoiceTrack } from '../theory/score.js';
import { formatSpelling, getLang, t } from './i18n.js';
import { CLEFS, bindTenorClef, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';
import { createMarqueeDrag, createBeatGuide, adjacentPick, hitAnchor, nearestGrid, pickAt, paintPicks, togglePick, getStaffClipboard,
  barSpan, extendByBeat, keyboardBarRange, revealBarRange, nearestMeasure, selectsWholeBars, selectStepRangeFromMarquee, setStaffClipboard } from './staffInteraction.js';
import {
  EDITOR_QUARTER, EDITOR_DURATIONS, changePickup, changeDraftMeter, clearDraftRange, detectAutoPickup, draftBarSteps, draftFromPitches,
  editTie, endStep, extractDraftRange, formatPickupLength, insertDraftBar, isWholeNoteCantus, noteAtPosition, noteAtStep,
  extractDraftBars, planBarPaste, pasteDraftRange, removeDraftBars, shiftDraftRangeDiatonic, staffPosition, tieBoundary, transposeDraft,
  editPickedEvents, overwriteEvent, pickedClip, transposeDraftRange, writtenPitch, writeDraftEvent,
} from './melodyDraft.js';

const LEFT = 14;
const HEADER = 55;
const SIGNATURES = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#'];
const KEYS = { '1': 'whole', '2': 'half', '3': 'quarter', '4': 'eighth', '5': 'quarter', '6': 'half', '7': 'whole' };

const HAND_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"></path><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"></path><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"></path><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path></svg>';
const PENCIL_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path></svg>';

function clefForMelody(draft, voiceId) {
  if (voiceId === 2) return CLEFS[2];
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
  const topPadding = Math.max(6, (top - clef.bottom - 8) * 5 - 8);
  const rowHeight = topPadding + 97 + Math.max(0, (clef.bottom - bottom) * 5 - 10, clef.annotation ? 16 : 0);
  const totalMeasures = draft.measures + 1;
  const track = buildVoiceTrack(voiceId, 'melody', draft.notes, totalMeasures, EDITOR_QUARTER, meterId);
  const measures = sliceVoiceIntoMeasures(track, totalMeasures, EDITOR_QUARTER, meterId).map((events, index) => ({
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
      if (voiceId === 2 && column === 0) bindTenorClef(svg,stave,getLang());
      const placeholder = bar.index === draft.measures;
      const baseline = stave.getYForLine(4);
      const stepHeight = stave.getSpacingBetweenLines() / 2;
      const left = stave.getNoteStartX();
      const right = x + barWidth;
      const pitchY = position => baseline - (position - clef.bottom) * stepHeight;
      let offset = 0;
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
        anchors.push({ step: beat, x: center, y: position == null ? (tick.getYs()[0] ?? baseline - 20) : pitchY(position), event });
        if (event.isRest) continue;
        if (event.tieStop) new StaveTie({ first_note: previousNote, last_note: tick }).setContext(context).draw();
        if (event.tieStart && column === system.measures.length - 1) new StaveTie({ first_note: tick }).setContext(context).draw();
        previousNote = tick;
      }
      const lastStep = barSteps;
      anchors.push({ step: lastStep, x: Math.max(right - 10, anchors.at(-1).x + 5) });
      const stepX = Array.from({ length: barSteps }, (_, step) => {
        if (step >= lastStep) return right-4;
        if (step <= anchors[0].step) return anchors[0].x;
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
      for (let beat = 0; beat < barSteps; beat += EDITOR_QUARTER) {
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
  const removeBar = document.getElementById('melodyRemoveBar');
  const clear = document.getElementById('melodyClear');
  const past = [];
  const future = [];
  let draft = draftFromPitches([]);
  let voiceId = 0;
  let clef = CLEFS[voiceId];
  let keyCtx = null;
  let vocalRanges = VOCAL_RANGES;
  let mode = 'select';
  let step = 0;
  let selStart = null;
  let selEnd = null;
  let selAnchor = null;
  let picks = [];
  const guide = createBeatGuide();
  let value = 'quarter';
  let dotted = false;
  let alter = 0;
  let inputAlter = null;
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
    picks = [];
    selStart = null;
    selEnd = null;
    selAnchor = null;
  }

  function toEditableDraft(next) {
    if (!next || (!next.pickupSteps && !next.finalSteps)) return next;
    const { pickupSteps: _p, finalSteps: _f, ...plain } = next;
    return plain;
  }

  function setRange(start, end, anchor = start) {
    const minStep = 0;
    const maxStep = draft.measures * editorBar();
    const lo = Math.max(minStep, Math.min(maxStep, Math.min(start, end)));
    const hi = Math.max(minStep, Math.min(maxStep, Math.max(start, end)));
    if (hi <= lo) {
      clearRange();
      return;
    }
    picks = [];
    selStart = lo;
    selEnd = hi;
    selAnchor = Math.max(minStep, Math.min(maxStep, anchor));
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
    modeToggle.innerHTML = isSelect ? HAND_ICON_SVG : PENCIL_ICON_SVG;
    modeToggle.setAttribute('aria-pressed', String(!isSelect));
    const label = isSelect ? t('modeToWrite') : t('modeToSelect');
    modeToggle.setAttribute('aria-label', label);
    modeToggle.setAttribute('title', label);
    staff.dataset.mode = mode;
  }

  function setMode(nextMode) {
    guide.hide();
    inputAlter = null;
    clearRange();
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
    if (picks.length) {
      for (const cell of geometry.cells) paintPicks(geometry.rangeLayer,cell.anchors,picks,voiceId,cell.measure*bar,1);
      return;
    }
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
    if (mode === 'write') return;
    const lengthSelected = note?.durationSteps ?? (picks.at(-1)?.rest ? selEnd-selStart : null);
    if (!lengthSelected) return;
    for (const [name, length] of Object.entries(EDITOR_DURATIONS)) {
      if (lengthSelected === length || (supportsDot(name) && lengthSelected === 1.5 * length)) {
        value = name;
        dotted = lengthSelected !== length;
        break;
      }
    }
    if (note) alter = writtenPitch(note, keyCtx).alter;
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
    if (hasRange() || mode === 'select') {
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
    if (mode === 'write') {
      guide.show(geometry.svg,cell.stepX,cell.baseline,step%bar,0,bar);
    }
    if (mode === 'write' && keyboardPosition != null) showGhost(cell, step % bar, keyboardPosition);
    else geometry.ghost.setAttribute('visibility', 'hidden');

    const note = selectedNote();
    if (picks.length === 1 && picks[0].rest) {
      readout.textContent = formatBeatPos(step,bar) + (getLang()==='de' ? ' · Pause' : ' · Rest');
    } else if (picks.length > 1) {
      readout.textContent = picks.length + (getLang()==='de' ? ' ausgewählt' : ' selected');
    } else if (hasRange()) {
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
    const autoPickup = draft.pickupSteps || detectAutoPickup(draft).pickupSteps || 0;
    if (autoPickup > 0) {
      readout.textContent += ` · ${t('pickupAuto', { len: formatPickupLength(autoPickup) })}`;
    }

    staff.dataset.position = String(step);
    durations.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.noteValue === value)));
    accidentals.forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.accidental) === (mode === 'write' ? inputAlter : alter))));
    dot.disabled = !supportsDot(value);
    dot.setAttribute('aria-pressed', String(dotted));
    tie.disabled = !note || picks.length>1 || (mode === 'select' && !picks.length);
    tie.setAttribute('aria-pressed', String(Boolean(note && tieBoundary(note, step, draft.meter) != null)));
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    remove.disabled = !hasRange() && (mode === 'select' || !note);
    removeBar.disabled = !hasRange() && measureAtCursor() >= draft.measures;
    clear.disabled = !draft.measures;
  }

  function showGhost(cell, offset, position) {
    geometry.ghost.setAttribute('cx', cell.stepX[offset]);
    geometry.ghost.setAttribute('cy', cell.pitchY(position));
    geometry.ghost.removeAttribute('visibility');
  }

  document.addEventListener('tenorclefchange', () => { if (voiceId === 2) render(); });

  function render() {
    if (voiceId === 2) clef = CLEFS[2];
    geometry = drawEditorScore(staff, draft, voiceId, clef, keyCtx, vocalRanges);
    paint();
  }

  function select(at, updateTools = true, keepRange = false) {
    step = Math.max(0, Math.min((draft.measures + 1) * editorBar() - 1, at));
    if (!keepRange) clearRange();
    keyboardPosition = undefined;
    if (updateTools) syncTools();
    reportError('');
    paint();
  }

  function replace(next, at, nextClef) {
    draft = toEditableDraft(next);
    clef = nextClef;
    step = Math.max(0, Math.min((draft.measures + 1) * editorBar() - 1, at));
    keyboardPosition = undefined;
    reportError('');
    // The change handler supplies the draft's key and ranges in one redraw.
    const previousGeometry = geometry;
    onChange(draft);
    if (geometry === previousGeometry) render();
  }

  function commit(next, at = step, nextClef = clef, preserveRange = false) {
    past.push({ draft, step, clef, selStart, selEnd, selAnchor, picks });
    if (past.length > 100) past.shift();
    future.length = 0;
    if (!preserveRange) clearRange();
    replace(next, at, nextClef);
  }

  function traverse(from, to) {
    const previous = from.pop();
    if (!previous) return;
    to.push({ draft, step, clef, selStart, selEnd, selAnchor, picks });
    picks = previous.picks ?? [];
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

  function setValue(next, useDot = false) {
    const withDot = supportsDot(next) && useDot;
    const length = EDITOR_DURATIONS[next] * (withDot ? 1.5 : 1);
    value = next;
    dotted = withDot;
    if (mode === 'select' && picks.length) modifyPicks('duration',length);
    else paint();
  }

  function modifyPicks(action, amount) {
    const next = editPickedEvents(draft,picks,action,amount,keyCtx);
    commit(next,step,clefForMelody(next,voiceId),true);
    if (action === 'delete') clearRange();
    if (action === 'duration') {
      picks = picks.map(p => ({...p,end:p.rest ? p.start+amount : endStep(noteAtStep(next.notes,p.start))}));
      selEnd = picks.at(-1).end;
    }
    paint();
    return true;
  }

  function writePitch(pitch, advancing = true) {
    const note = mode === 'select' ? selectedNote() : null;
    const at = note?.startStep ?? step;
    const length = note?.durationSteps ?? duration();
    const next = overwriteEvent(draft, at, length, pitch);
    inputAlter = null;
    commit(next, advancing ? at + length : at);
  }

  function insertRest() {
    if (picks.length) return modifyPicks('delete');
    if (mode === 'select' && !hasRange()) return;
    if (mode === 'write') {
      commit(overwriteEvent(draft,step,duration(),null),step+duration());
      return;
    }
    commit(clearDraftRange(draft,selStart,selEnd),selStart);
  }

  function erase(backward = false) {
    if (mode === 'select' && !hasRange()) return;
    if (picks.length) return modifyPicks('delete');
    if (hasRange()) {
      const target = selStart;
      commit(clearDraftRange(draft, selStart, selEnd), target);
      return;
    }
    const note = selectedNote() ?? (backward ? draft.notes.findLast(item => endStep(item) <= step) : null);
    if (note) commit(writeDraftEvent(draft, note.startStep, note.durationSteps, null), note.startStep);
  }

  function toggleTie() {
    if (tie.disabled) return;
    if (selectedNote()) commit(editTie(draft, step, duration()));
  }

  function copySelection() {
    if (picks.length) {
      const copied = pickedClip(draft,picks);
      setStaffClipboard(copied.clip);
      return copied;
    }
    const range = effectiveRange();
    if (!range) return null;
    const clip = selectsWholeBars(draft, selStart, selEnd, picks)
      ? extractDraftBars(draft, ...range) : extractDraftRange(draft, ...range);
    setStaffClipboard(clip);
    return { range, clip };
  }

  function cutSelection() {
    const copied = copySelection();
    if (!copied) return;
    if (copied.clip.barCount) return deleteSelectedMeasures();
    if (picks.length) return modifyPicks('delete');
    const [lo, hi] = copied.range;
    commit(clearDraftRange(draft, lo, hi), lo);
  }

  function pasteAtCursor(clip = getStaffClipboard(), cursor = hasRange() ? selStart : step, duplicate = false) {
    if (!clip) return;
    const plan = clip.barCount ? planBarPaste([draft], cursor, clip, duplicate) : null;
    const target = plan?.target ?? cursor;
    const base = plan?.insert ? insertDraftBar(draft, plan.at, plan.insert) : draft;
    const next = pasteDraftRange(base, target, clip);
    commit(next,target);
    setRange(target,plan?.end ?? target+clip.lengthSteps);
    paint();
  }

  function repeatSelection() {
    const range = effectiveRange();
    if (!range) return;
    if (selectsWholeBars(draft, selStart, selEnd, picks)) {
      return pasteAtCursor(extractDraftBars(draft, ...range), selEnd, true);
    }
    const copied = picks.length ? pickedClip(draft,picks) : {range,clip:extractDraftRange(draft,...range)};
    const at = copied.range[1];
    commit(pasteDraftRange(draft,at,copied.clip),at);
    setRange(at,at+copied.clip.lengthSteps);
    paint();
  }

  function transposeRangeOrNote(semitones) {
    if (picks.length) return modifyPicks('transpose',semitones);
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
    if (picks.length) return modifyPicks('diatonic',diatonicSteps);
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
    const hitNote = hitAnchor(cell.anchors,x,y);
    const lo = 0;
    const hi = editorBar();
    const offset = nearestGrid(cell.stepX,x,lo,hi);
    return { cell, offset, position, hitNote, lo, hi };
  }

  function choose(items) {
    const item = items.at(-1);
    if (!item) { clearRange(); paint(); return; }
    setRange(item.start,item.end);
    picks = items;
    select(item.start,true,true);
  }

  const marquee = createMarqueeDrag({
    element: staff,
    getSvg: () => geometry?.svg,
    shouldDrag: event => mode === 'select' || event.shiftKey,
    onDragSelect: (rect, _event, isLive) => {
      if (mode === 'write') setMode('select');
      const bar = editorBar();
      const res = selectStepRangeFromMarquee(geometry.cells, rect, bar, draft.measures);
      if (res) {
        const row = geometry.cells.filter(c => rect.y1 >= c.rowTop && rect.y1 < c.rowTop+c.rowHeight && c.measure < draft.measures);
        const anchor = res.isWholeBars && row.length ? nearestMeasure(row,rect.x1)*bar : res.startStep;
        setRange(res.startStep, res.endStep, anchor);
        step = res.startStep;
        if (!isLive) syncTools();
        paint();
        return res.isWholeBars;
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
        const {cell,offset,hitNote,lo,hi} = target;
        const base = cell.measure * bar;
        const additive = event.ctrlKey || event.metaKey;
        if (mode === 'write' && !event.shiftKey && !additive) {
          select(base+offset,false);
          const letter = (target.position%7+7)%7;
          writePitch(noteAtPosition(target.position,inputAlter ?? defaultKeySigAlter(letter,keyCtx?.fifths ?? 0)));
          return;
        }
        if (mode === 'write') setMode('select');
        if (cell.measure >= draft.measures) { select(base,false); return; }
        if (event.shiftKey && selectsWholeBars(draft, selStart, selEnd, picks)) {
          const span = barSpan(Math.floor(selAnchor / bar), cell.measure, bar);
          setRange(span.startStep, span.endStep, selAnchor);
          select(base, true, true);
          return;
        }
        const item = hitNote && pickAt(draft,voiceId,base+hitNote.step,hitNote.event);
        if (item && !event.shiftKey) {
          choose(togglePick(picks,item,additive));
        } else {
          const start = item?.start ?? base+lo;
          const end = item?.end ?? base+hi;
          const anchor = event.shiftKey ? (selAnchor ?? step) : start;
          setRange(Math.min(anchor,start), Math.max(anchor+1,end,event.shiftKey ? selEnd ?? 0 : 0),anchor);
          select(start,false,true);
        }
      });
    },
  });

  staff.addEventListener('pointermove', event => {
    const target = mode === 'write' && !marquee.isDragging() && !event.shiftKey && !event.ctrlKey && !event.metaKey && hit(event);
    geometry.ghost.setAttribute('visibility','hidden');
    if (!target) { guide.hide(); return; }
    const {cell,offset,lo,hi,position} = target;
    guide.show(geometry.svg,cell.stepX,cell.baseline,offset,lo,hi,cell.pitchY(position));
  });
  staff.addEventListener('pointerleave', () => guide.hide());

  staff.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    const modKey = event.metaKey || event.ctrlKey;

    const range = keyboardBarRange(event, draft, step, selAnchor, selStart, selEnd);
    if (range) {
      event.preventDefault();
      setRange(range.from, range.to, range.anchor);
      select(range.step, true, true);
      revealBarRange(staff, range);
      return;
    }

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
          setRange(0, draft.measures * editorBar(), 0);
          step = 0;
          paint();
        }, false);
        return;
      }
      if (key === 'c') {
        event.preventDefault();
        act(copySelection, false);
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
      else if (key === 'delete' || key === 'backspace') {
        if (selectsWholeBars(draft, selStart, selEnd, picks)) deleteSelectedMeasures();
        else erase(key === 'backspace');
      }
      else if (key === 'home' || key === 'end') {
        select(key === 'home' ? 0 : draft.measures * bar);
      } else if (key === 'arrowleft' || key === 'arrowright') {
        const delta = key === 'arrowleft' ? -1 : 1;
        if (event.shiftKey) {
          const anchor = selAnchor ?? step;
          const next = extendByBeat(draft, anchor, selStart, selEnd, delta);
          setRange(Math.min(anchor, next), Math.max(anchor, next), anchor);
          select(next, true, true);
        } else {
          if (mode === 'select') {
            const item = adjacentPick(geometry.cells,draft,voiceId,bar,1,step,delta);
            if (item) choose([item]);
          } else select(step + delta,false);
        }
      } else if (key === 'arrowup' || key === 'arrowdown') {
        const dir = key === 'arrowup' ? 1 : -1;
        if (mode === 'select' && (hasRange() || selectedNote())) {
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
        if (mode === 'write' && !(lang==='de' && (key==='b'||key==='h'))) {
          effectiveAlter = inputAlter ?? defaultKeySigAlter(letter,keyCtx?.fifths ?? 0);
        }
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
    if (picks.length) modifyPicks('accidental',accidental);
    if (mode === 'write') inputAlter = inputAlter === accidental ? null : accidental;
    else alter = accidental;
    paint();
  }));
  dot.addEventListener('click', () => act(() => setValue(value, !dotted)));
  rest.addEventListener('click', () => act(insertRest));
  tie.addEventListener('click', () => act(toggleTie));
  remove.addEventListener('click', () => act(() => erase()));
  removeBar.addEventListener('click', () => act(deleteSelectedMeasures));
  clear.addEventListener('click', () => act(() => commit(draftFromPitches([], draft.meter || '4/4'), 0, CLEFS[voiceId])));
  undo.addEventListener('click', () => act(() => traverse(past, future)));
  redo.addEventListener('click', () => act(() => traverse(future, past)));

  let width = staff.clientWidth;
  new ResizeObserver(() => {
    if (width === staff.clientWidth) return;
    width = staff.clientWidth;
    render();
  }).observe(staff);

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
    hasSelection() {
      return picks.length > 0 || hasRange() || (mode === 'write' && Boolean(selectedNote()));
    },
    transposeSelection(semitones) {
      let moved = false;
      act(() => {
        if (picks.length || hasRange() || (mode === 'write' && selectedNote())) {
          moved = transposeRangeOrNote(semitones);
        }
      }, false);
      return moved;
    },
    transpose(semitones, targetKeyCtx = null) {
      act(() => {
        const next = transposeDraft(draft, semitones, targetKeyCtx);
        if (targetKeyCtx) keyCtx = targetKeyCtx;
        commit(next, step, clefForMelody(next, voiceId));
      }, false);
    },
    setContext(nextKeyCtx, nextRanges) {
      keyCtx = nextKeyCtx;
      vocalRanges = nextRanges || VOCAL_RANGES;
      render();
    },
    setVoice(id) { if (id !== voiceId) clearRange(); voiceId = id; clef = clefForMelody(draft, id); render(); },
    setPlayback(at) { playbackStep = at; mark(geometry.playback, at, 22); },
    refreshLocale() { if (voiceId === 2) render(); else if (geometry) paint(); },
    getMode() { return mode; },
  };
}
