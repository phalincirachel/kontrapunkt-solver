/**
 * Interactive Live Score Editor for Solved / Imported Counterpoint Results (Task 11)
 * Reuses shared marquee selection & clipboard from staffInteraction.js and draft helpers from melodyDraft.js.
 */
import { buildKeyContext, mod12, spellPitch } from '../theory/key.js';
import { barStepsFor, resolveMeter } from '../theory/meter.js';
import { buildPiece } from '../theory/score.js';
import { validatePiece } from '../validator/validator.js';
import { exportMidiBytes, exportMusicXML } from '../io/musicxml.js';
import { formatSpelling, t } from './i18n.js';
import {
  clearDraftRange, EDITOR_DURATIONS, EDITOR_QUARTER, editTie, endStep, extractDraftRange,
  noteAtPosition, noteAtStep, pasteDraftRange, shiftDraftRangeDiatonic, staffPosition, tieBoundary,
  transposeDraftRange, writeDraftEvent,
} from './melodyDraft.js';
import { clientToSvgPoint, createMarqueeDrag, getStaffClipboard, selectStepRangeFromMarquee, setStaffClipboard } from './staffInteraction.js';

const HAND_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"></path><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"></path><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"></path><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path></svg>';
const PENCIL_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
const KEYS = { '1': 'whole', '2': 'half', '3': 'quarter', '4': 'eighth' };

function hydrateKeyCtx(rawKeyCtx) {
  return buildKeyContext(rawKeyCtx.root, rawKeyCtx.mode);
}

function resolveHarmonyChord(harmony, keyCtx) {
  if (harmony.chord?.pcsSet) return harmony.chord;
  return keyCtx.chords.find(c =>
    (harmony.chord?.id && c.id === harmony.chord.id)
    || (harmony.label && c.label === harmony.label)
  ) || keyCtx.chords[0];
}

/**
 * Reconciles harmony symbols for `editedMeasures` so manual note edits re-evaluate
 * whether an existing chord still fits best or another legal degree reduces rule conflicts.
 */
export function reconcileEditedHarmonies(piece, editedMeasures = []) {
  const keyCtx = hydrateKeyCtx(piece.keyCtx);
  const meterId = resolveMeter(piece.meter).id;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(meterId, quarter);

  const hydratedHarmonies = (piece.harmonies || []).map((h, idx) => ({
    index: h.index ?? idx,
    startStep: h.startStep,
    endStep: h.endStep,
    chord: resolveHarmonyChord(h, keyCtx),
  }));

  const legalChords = keyCtx.chords.filter(c =>
    c.quality !== 'aug' && (c.quality !== 'dim' || c.inversion === 1) && c.inversion < 2
  );

  let bestPiece = buildPiece({
    measures: piece.measures,
    keyCtx,
    voices: piece.voices,
    harmonies: hydratedHarmonies,
    stepsPerQuarter: quarter,
    harmonicRhythm: piece.harmonicRhythm,
    meter: meterId,
    vocalRanges: piece.vocalRanges || null,
  });
  let bestVal = validatePiece(bestPiece);

  const uniqueMeasures = [...new Set((editedMeasures || []).filter(m => m >= 0 && m < piece.measures))];
  for (const m of uniqueMeasures) {
    const mStart = m * barSteps;
    const mEnd = mStart + barSteps;
    const mHarmonies = bestPiece.harmonies.filter(h => h.startStep >= mStart && h.startStep < mEnd);
    if (!mHarmonies.length) continue;

    // Keep tied/split chords intact on multi-harmony bars; update single-harmony bars
    if (mHarmonies.length === 1) {
      const hTarget = mHarmonies[0];
      const hIdx = bestPiece.harmonies.indexOf(hTarget);
      const isLast = m === piece.measures - 1;
      const isPenult = m === piece.measures - 2;
      const pool = legalChords.filter(c => {
        if (isLast) return c.rootDeg === 0 && c.inversion === 0 && !c.isSeventh;
        if (!isPenult && c.isSeventh) return false;
        if (c.isSeventh && piece.numVoices < 4) return false;
        return true;
      });

      const currentChord = hTarget.chord;
      const candidates = pool
        .map(c => {
          let score = 0;
          for (const vId of bestPiece.activeVoiceIds) {
            const st = bestPiece.voices[vId].atStep[mStart];
            if (st && c.pcsSet.has(mod12(st.pitch))) {
              score += (vId === bestPiece.activeVoiceIds.at(-1) && mod12(st.pitch) === c.bassPc) ? 3 : 1;
            }
          }
          if (c.id === currentChord.id) score += 0.5;
          return { c, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 7);

      for (const { c } of candidates) {
        if (c.id === bestPiece.harmonies[hIdx].chord.id) continue;
        const nextHarmonies = bestPiece.harmonies.map((h, i) => (i === hIdx ? { ...h, chord: c } : h));
        const candPiece = buildPiece({
          measures: piece.measures,
          keyCtx,
          voices: bestPiece.voices,
          harmonies: nextHarmonies,
          stepsPerQuarter: quarter,
          harmonicRhythm: piece.harmonicRhythm,
          meter: meterId,
          vocalRanges: piece.vocalRanges || null,
        });
        const candVal = validatePiece(candPiece);
        const better = candVal.redCount < bestVal.redCount
          || (candVal.redCount === bestVal.redCount && candVal.yellowCount < bestVal.yellowCount)
          || (candVal.redCount === bestVal.redCount && candVal.yellowCount === bestVal.yellowCount && candVal.totalCost < bestVal.totalCost);
        if (better) {
          bestPiece = candPiece;
          bestVal = candVal;
        }
      }
    }
  }

  return { piece: bestPiece, validation: bestVal };
}

/**
 * Applies updated notes for `voiceId` (in `piece`'s grid), reconciles affected bar harmonies,
 * re-runs `validatePiece`, and rebuilds MusicXML/MIDI export payloads.
 */
export function applyVoiceNotesToPiece(piece, voiceId, nextNotes, editedMeasures = [], bpm = 96, extras = {}) {
  const keyCtx = hydrateKeyCtx(piece.keyCtx);
  const meterId = resolveMeter(piece.meter).id;
  const quarter = piece.stepsPerQuarter ?? 1;

  const updatedVoices = {};
  for (const id of piece.activeVoiceIds) {
    const tr = piece.voices[id];
    updatedVoices[id] = id === voiceId
      ? { role: tr.role, notes: nextNotes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })) }
      : { role: tr.role, notes: tr.notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })) };
  }

  const rebuilt = buildPiece({
    measures: piece.measures,
    keyCtx,
    voices: updatedVoices,
    harmonies: (piece.harmonies || []).map(h => ({
      index: h.index,
      startStep: h.startStep,
      endStep: h.endStep,
      chord: resolveHarmonyChord(h, keyCtx),
    })),
    stepsPerQuarter: quarter,
    harmonicRhythm: piece.harmonicRhythm,
    meter: meterId,
    vocalRanges: piece.vocalRanges || null,
  });

  const { piece: finalPiece, validation } = reconcileEditedHarmonies(rebuilt, editedMeasures);
  const nctByVoice = {};
  for (const [vId, arr] of validation.nctMap.entries()) nctByVoice[vId] = arr;

  return {
    piece: {
      ...finalPiece,
      harmonies: finalPiece.harmonies.map(h => ({
        index: h.index,
        startStep: h.startStep,
        endStep: h.endStep,
        label: h.chord.label,
        rootDeg: h.chord.rootDeg,
        quality: h.chord.quality,
        inversion: h.chord.inversion,
      })),
      keyCtx: {
        root: keyCtx.root,
        mode: keyCtx.mode,
        fifths: keyCtx.fifths,
        tonicLetterIdx: keyCtx.tonicLetterIdx,
        label: keyCtx.label,
        labelDe: keyCtx.labelDe,
        pcToDegreeInfo: Array.from(keyCtx.pcToDegreeInfo.entries()),
      },
    },
    validation: {
      ...validation,
      nctByVoice,
    },
    cantusTranspositionSemitones: extras.cantusTranspositionSemitones ?? 0,
    fallbackTier: validation.redCount > 0 ? 'best_effort' : (validation.yellowCount > 0 ? 'expanded' : 'strict'),
    musicalityPenalty: extras.musicalityPenalty ?? 0,
    elapsedMs: extras.elapsedMs ?? 0,
    xmlSatb: exportMusicXML(finalPiece, 'satb'),
    xmlPiano: exportMusicXML(finalPiece, 'piano'),
    midiBytes: exportMidiBytes(finalPiece, bpm || 96),
  };
}

function applyVoiceDraftEighthNotes(resultData, voiceId, draftNotes, editedMeasures, bpm) {
  const piece = resultData.piece;
  const curQuarter = piece.stepsPerQuarter ?? 1;
  const allOddCheck = draftNotes.some(n => (n.startStep % 2) !== 0 || (n.durationSteps % 2) !== 0);
  const targetQuarter = curQuarter === 2 || allOddCheck ? 2 : 1;

  if (targetQuarter === curQuarter && curQuarter === 2) {
    return applyVoiceNotesToPiece(piece, voiceId, draftNotes, editedMeasures, bpm, resultData);
  }
  if (targetQuarter === 1 && curQuarter === 1) {
    const downNotes = draftNotes.map(n => ({
      pitch: n.pitch,
      startStep: Math.round(n.startStep / 2),
      durationSteps: Math.max(1, Math.round(n.durationSteps / 2)),
    }));
    return applyVoiceNotesToPiece(piece, voiceId, downNotes, editedMeasures, bpm, resultData);
  }
  // Lift quarter-grid piece to eighth grid cleanly before applying eighth-precision notes
  const keyCtx = hydrateKeyCtx(piece.keyCtx);
  const meterId = resolveMeter(piece.meter).id;
  const liftedVoices = {};
  for (const id of piece.activeVoiceIds) {
    const tr = piece.voices[id];
    liftedVoices[id] = id === voiceId
      ? { role: tr.role, notes: draftNotes }
      : { role: tr.role, notes: tr.notes.map(n => ({ pitch: n.pitch, startStep: n.startStep * 2, durationSteps: n.durationSteps * 2 })) };
  }
  const liftedHarmonies = (piece.harmonies || []).map(h => ({
    index: h.index,
    startStep: h.startStep * 2,
    endStep: h.endStep * 2,
    chord: resolveHarmonyChord(h, keyCtx),
  }));
  const liftedPiece = buildPiece({
    measures: piece.measures,
    keyCtx,
    voices: liftedVoices,
    harmonies: liftedHarmonies,
    stepsPerQuarter: 2,
    harmonicRhythm: piece.harmonicRhythm,
    meter: meterId,
    vocalRanges: piece.vocalRanges || null,
  });
  return applyVoiceNotesToPiece(liftedPiece, voiceId, draftNotes, editedMeasures, bpm, resultData);
}

/** Interactive score editing & playback-seek controller for `#scoreContainer` + `.score-editor-drawer`. */
export function initResultEditor({
  container,
  drawer,
  toolbar,
  readout,
  getResult,
  getScoreView,
  isPlaying,
  getBpm,
  onSeek,
  onApplyResult,
  onTogglePlay,
}) {
  const modeToggle = toolbar.querySelector('[data-se-action="mode"]');
  const durations = [...toolbar.querySelectorAll('[data-se-note-value]')];
  const accidentals = [...toolbar.querySelectorAll('[data-se-accidental]')];
  const dotBtn = toolbar.querySelector('[data-se-action="dot"]');
  const restBtn = toolbar.querySelector('[data-se-action="rest"]');
  const tieBtn = toolbar.querySelector('[data-se-action="tie"]');
  const trDownBtn = toolbar.querySelector('[data-se-action="down"]');
  const trUpBtn = toolbar.querySelector('[data-se-action="up"]');
  const undoBtn = toolbar.querySelector('[data-se-action="undo"]');
  const redoBtn = toolbar.querySelector('[data-se-action="redo"]');
  const deleteBtn = toolbar.querySelector('[data-se-action="delete"]');
  const closeBtn = toolbar.querySelector('[data-se-action="close"]');

  const past = [];
  const future = [];
  let activeVoiceId = null;
  let mode = 'select';
  let step = 0; // stored in EDITOR_QUARTER (2 per quarter) grid!
  let selStart = null;
  let selEnd = null;
  let selAnchor = null;
  let value = 'quarter';
  let dotted = false;
  let alter = 0;
  let keyboardPosition = null;
  let errorMsg = '';

  const supportsDot = name => name === 'half' || name === 'quarter';
  const duration = () => EDITOR_DURATIONS[value] * (dotted ? 1.5 : 1);

  function getPieceDraft() {
    const res = getResult();
    if (!res?.piece || activeVoiceId == null) return null;
    const piece = res.piece;
    const tr = piece.voices[activeVoiceId];
    if (!tr) return null;
    const scale = EDITOR_QUARTER / (piece.stepsPerQuarter ?? 1);
    const keyCtx = hydrateKeyCtx(piece.keyCtx);
    return {
      measures: piece.measures,
      stepsPerQuarter: EDITOR_QUARTER,
      meter: piece.meter || '4/4',
      keyCtx,
      notes: tr.notes.map(n => ({
        pitch: n.pitch,
        startStep: n.startStep * scale,
        durationSteps: n.durationSteps * scale,
      })),
    };
  }

  function hasRange() {
    return selStart != null && selEnd != null && selEnd > selStart;
  }

  function clearRange() {
    selStart = null;
    selEnd = null;
    selAnchor = null;
  }

  function setRange(a, b, anchor = a) {
    const draft = getPieceDraft();
    const maxStep = draft ? draft.measures * barStepsFor(draft.meter, EDITOR_QUARTER) : 0;
    const lo = Math.max(0, Math.min(maxStep, Math.min(a, b)));
    const hi = Math.max(0, Math.min(maxStep, Math.max(a, b)));
    if (hi <= lo) { clearRange(); return; }
    selStart = lo;
    selEnd = hi;
    selAnchor = Math.max(0, Math.min(maxStep, anchor));
  }

  function effectiveRange() {
    const draft = getPieceDraft();
    if (!draft) return null;
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    if (hasRange()) return [selStart, selEnd];
    const note = noteAtStep(draft.notes, step);
    if (note) return [note.startStep, endStep(note)];
    const m = Math.floor(step / bar);
    if (m < draft.measures) return [m * bar, (m + 1) * bar];
    return null;
  }

  function syncToolsFromSelection() {
    const draft = getPieceDraft();
    if (!draft) return;
    const note = noteAtStep(draft.notes, step);
    if (!note) return;
    for (const [name, length] of Object.entries(EDITOR_DURATIONS)) {
      if (note.durationSteps === length || (supportsDot(name) && note.durationSteps === 1.5 * length)) {
        value = name;
        dotted = note.durationSteps !== length;
        break;
      }
    }
    alter = spellPitch(note.pitch, draft.keyCtx).alter;
  }

  function paint() {
    const scoreView = getScoreView();
    const res = getResult();
    const playing = isPlaying();
    container.dataset.playing = playing ? 'true' : 'false';
    container.dataset.mode = activeVoiceId != null && !playing ? mode : '';

    const isSelect = mode === 'select';
    if (modeToggle) {
      modeToggle.innerHTML = isSelect ? PENCIL_ICON_SVG : HAND_ICON_SVG;
      modeToggle.setAttribute('aria-pressed', String(isSelect));
      const lbl = isSelect ? t('modeToWrite') : t('modeToSelect');
      modeToggle.setAttribute('aria-label', lbl);
      modeToggle.setAttribute('title', lbl);
    }

    const draft = getPieceDraft();
    if (!draft || !res?.piece) {
      scoreView?.setEditSelection(null);
      if (readout) readout.textContent = '';
      return;
    }

    const pieceGrid = res.piece.stepsPerQuarter ?? 1;
    const toViewStep = s => Math.floor((s * pieceGrid) / EDITOR_QUARTER);
    scoreView?.setEditSelection(drawer.classList.contains('open') ? {
      voiceId: activeVoiceId,
      step: toViewStep(step),
      selStart: hasRange() ? toViewStep(selStart) : null,
      selEnd: hasRange() ? Math.max(toViewStep(selStart) + 1, toViewStep(selEnd)) : null,
      mode,
      ghostStep: mode === 'write' && keyboardPosition != null ? toViewStep(step) : null,
      ghostPosition: keyboardPosition,
    } : null);

    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    const note = noteAtStep(draft.notes, step);
    const mCur = Math.floor(step / bar);
    const beat = (step % bar) / EDITOR_QUARTER;
    const beatStr = `${Math.floor(beat) + 1}${beat % 1 ? ' +' : ''}`;
    if (readout) {
      if (errorMsg) {
        readout.textContent = errorMsg;
        readout.className = 'editor-status status-error';
      } else {
        readout.className = 'editor-status';
        if (hasRange()) {
          if (selStart % bar === 0 && selEnd % bar === 0) {
            const m1 = selStart / bar;
            const m2 = selEnd / bar - 1;
            readout.textContent = m1 === m2 ? `${t('barWord')} ${m1 + 1}` : `${t('barsWord')} ${m1 + 1}–${m2 + 1}`;
          } else {
            readout.textContent = `${t('barWord')} ${mCur + 1} · ${t('beatWord')} ${beatStr}`;
          }
        } else {
          readout.textContent = note
            ? `${t('barWord')} ${mCur + 1} · ${t('beatWord')} ${beatStr} · ${formatSpelling(spellPitch(note.pitch, draft.keyCtx))}`
            : `${t('barWord')} ${mCur + 1} · ${t('beatWord')} ${beatStr}`;
        }
      }
    }

    durations.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.seNoteValue === value)));
    accidentals.forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.seAccidental) === alter)));
    dotBtn.disabled = !supportsDot(value);
    dotBtn.setAttribute('aria-pressed', String(dotted));
    tieBtn.disabled = !note;
    tieBtn.setAttribute('aria-pressed', String(Boolean(note && tieBoundary(note, step, draft.meter) != null)));
    undoBtn.disabled = !past.length;
    redoBtn.disabled = !future.length;
    deleteBtn.disabled = !note && !hasRange();
  }

  function openDrawerFor(voiceId, nextStep) {
    activeVoiceId = voiceId;
    step = nextStep;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    syncToolsFromSelection();
    paint();
  }

  function closeDrawer() {
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    activeVoiceId = null;
    clearRange();
    keyboardPosition = null;
    errorMsg = '';
    paint();
  }

  function commitNotes(nextDraft, affectedMeasures, nextStep = step, keepRange = false) {
    const curResult = getResult();
    if (!curResult) return;
    past.push({ data: curResult, voiceId: activeVoiceId, step, selStart, selEnd, selAnchor });
    if (past.length > 80) past.shift();
    future.length = 0;
    if (!keepRange) clearRange();
    step = Math.max(0, Math.min(nextDraft.measures * barStepsFor(nextDraft.meter, EDITOR_QUARTER) - 1, nextStep));
    keyboardPosition = null;
    errorMsg = '';
    const nextData = applyVoiceDraftEighthNotes(curResult, activeVoiceId, nextDraft.notes, affectedMeasures, getBpm());
    onApplyResult(nextData);
    syncToolsFromSelection();
    paint();
  }

  function traverse(from, to) {
    const prev = from.pop();
    if (!prev) return;
    to.push({ data: getResult(), voiceId: activeVoiceId, step, selStart, selEnd, selAnchor });
    activeVoiceId = prev.voiceId;
    step = prev.step;
    selStart = prev.selStart;
    selEnd = prev.selEnd;
    selAnchor = prev.selAnchor;
    errorMsg = '';
    onApplyResult(prev.data);
    syncToolsFromSelection();
    paint();
  }

  function act(fn) {
    try {
      fn();
    } catch (err) {
      errorMsg = err?.message || String(err);
      paint();
    }
  }

  function affectedBars(draft, lo, hi) {
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    const m1 = Math.floor(lo / bar);
    const m2 = Math.floor(Math.max(lo, hi - 1) / bar);
    const out = [];
    for (let m = m1; m <= m2; m++) out.push(m);
    return out;
  }

  function writePitch(pitchObj, advancing = true) {
    const draft = getPieceDraft();
    if (!draft) return;
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    const note = noteAtStep(draft.notes, step);
    const at = note?.startStep ?? step;
    const len = note?.durationSteps ?? duration();
    if (at + len > draft.measures * bar) throw new Error(t('errOverlap'));
    const nextDraft = writeDraftEvent(draft, at, len, pitchObj);
    const nextCursor = advancing ? Math.min(draft.measures * bar - 1, at + len) : step;
    commitNotes(nextDraft, affectedBars(draft, at, at + len), nextCursor);
  }

  function setValue(next, useDot = dotted) {
    const draft = getPieceDraft();
    const withDot = supportsDot(next) && useDot;
    const len = EDITOR_DURATIONS[next] * (withDot ? 1.5 : 1);
    value = next;
    dotted = withDot;
    if (!draft) return;
    const note = noteAtStep(draft.notes, step);
    if (note && note.durationSteps !== len) {
      const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
      if (note.startStep + len > draft.measures * bar) throw new Error(t('errOverlap'));
      const nextDraft = writeDraftEvent(draft, note.startStep, len, note);
      commitNotes(nextDraft, affectedBars(draft, note.startStep, Math.max(endStep(note), note.startStep + len)), note.startStep);
    } else {
      paint();
    }
  }

  function insertRest() {
    const draft = getPieceDraft();
    if (!draft) return;
    if (hasRange()) {
      const nextDraft = clearDraftRange(draft, selStart, selEnd);
      commitNotes(nextDraft, affectedBars(draft, selStart, selEnd), selStart);
      return;
    }
    const note = noteAtStep(draft.notes, step);
    if (note) {
      const nextDraft = writeDraftEvent(draft, note.startStep, note.durationSteps, null);
      commitNotes(nextDraft, affectedBars(draft, note.startStep, endStep(note)), note.startStep);
    }
  }

  function toggleTie() {
    const draft = getPieceDraft();
    if (!draft || !noteAtStep(draft.notes, step)) return;
    const nextDraft = editTie(draft, step, duration());
    const n = noteAtStep(draft.notes, step);
    commitNotes(nextDraft, affectedBars(draft, n.startStep, endStep(n) + duration()), step);
  }

  function transposeRangeOrNote(semitones) {
    const draft = getPieceDraft();
    if (!draft) return false;
    const range = hasRange()
      ? [selStart, selEnd]
      : (noteAtStep(draft.notes, step) ? [noteAtStep(draft.notes, step).startStep, endStep(noteAtStep(draft.notes, step))] : null);
    if (!range) return false;
    const nextDraft = transposeDraftRange(draft, range[0], range[1], semitones, draft.keyCtx);
    commitNotes(nextDraft, affectedBars(draft, range[0], range[1]), range[0], hasRange());
    return true;
  }

  function shiftDiatonicRangeOrNote(diatonicSteps) {
    const draft = getPieceDraft();
    if (!draft) return false;
    const range = hasRange()
      ? [selStart, selEnd]
      : (noteAtStep(draft.notes, step) ? [noteAtStep(draft.notes, step).startStep, endStep(noteAtStep(draft.notes, step))] : null);
    if (!range) return false;
    const nextDraft = shiftDraftRangeDiatonic(draft, range[0], range[1], diatonicSteps, draft.keyCtx);
    commitNotes(nextDraft, affectedBars(draft, range[0], range[1]), range[0], hasRange());
    return true;
  }

  function copySelection() {
    const draft = getPieceDraft();
    const range = effectiveRange();
    if (!draft || !range) return null;
    const clip = extractDraftRange(draft, range[0], range[1]);
    setStaffClipboard(clip);
    return { range, clip };
  }

  function pasteAtCursor(clipOverride = null, atOverride = null) {
    const draft = getPieceDraft();
    const clip = clipOverride || getStaffClipboard();
    if (!draft || !clip) return;
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    const maxStep = draft.measures * bar;
    const target = atOverride ?? (hasRange() ? selStart : step);
    if (target >= maxStep) return;
    const clipped = {
      ...clip,
      lengthSteps: Math.min(clip.lengthSteps, maxStep - target),
      notes: clip.notes.filter(n => target + n.startStep < maxStep).map(n => ({
        ...n,
        durationSteps: Math.min(n.durationSteps, maxStep - (target + n.startStep)),
      })),
    };
    const nextDraft = pasteDraftRange(draft, target, clipped);
    nextDraft.measures = draft.measures;
    setRange(target, target + clipped.lengthSteps);
    commitNotes(nextDraft, affectedBars(draft, target, target + clipped.lengthSteps), target, true);
  }

  let activeDragSvg = null;
  const marquee = createMarqueeDrag({
    element: container,
    getSvg: () => activeDragSvg || getScoreView()?.getSystems?.()?.[0]?.svg || null,
    shouldDrag: event => !isPlaying() && (mode === 'select' || event.shiftKey),
    onDragSelect: (rect, event, isLive) => {
      const sv = getScoreView();
      const res = getResult();
      if (!sv || !res?.piece) return;
      const svg = activeDragSvg || event.target?.closest?.('svg') || sv.getSystems()[0]?.svg;
      const pt1 = clientToSvgPoint(svg, event.clientX, event.clientY);
      const hit = sv.hitTest(svg, pt1);
      const targetVoice = activeVoiceId ?? hit?.voiceId;
      if (targetVoice == null) return;
      const pieceGrid = res.piece.stepsPerQuarter ?? 1;
      const scale = EDITOR_QUARTER / pieceGrid;
      const cells = sv.getCellsForVoice(targetVoice, svg);
      const barGrid = sv.getBarSteps();
      const range = selectStepRangeFromMarquee(cells, rect, barGrid, res.piece.measures);
      if (range) {
        activeVoiceId = targetVoice;
        drawer.classList.add('open');
        drawer.setAttribute('aria-hidden', 'false');
        setRange(range.startStep * scale, range.endStep * scale);
        step = range.startStep * scale;
        if (!isLive) syncToolsFromSelection();
        paint();
      } else if (!isLive) {
        clearRange();
        paint();
      }
    },
    onClick: (event) => {
      const sv = getScoreView();
      const res = getResult();
      if (!sv || !res?.piece) return;
      const svg = event.target?.closest?.('svg');
      if (!svg) return;
      const pt = clientToSvgPoint(svg, event.clientX, event.clientY);
      const hit = sv.hitTest(svg, pt);
      if (!hit) return;

      if (isPlaying()) {
        onSeek?.(hit.step);
        return;
      }

      const pieceGrid = res.piece.stepsPerQuarter ?? 1;
      const scale = EDITOR_QUARTER / pieceGrid;
      const edStep = hit.step * scale;
      const bar = barStepsFor(res.piece.meter || '4/4', EDITOR_QUARTER);

      act(() => {
        activeVoiceId = hit.voiceId;
        const draft = getPieceDraft();
        const clickedNote = hit.hitNote ? noteAtStep(draft.notes, hit.measure * bar + hit.hitNote.step * scale) : noteAtStep(draft.notes, edStep);

        if (mode === 'select') {
          const spanStart = clickedNote ? clickedNote.startStep : hit.measure * bar;
          const spanEnd = clickedNote ? endStep(clickedNote) : (hit.measure + 1) * bar;
          if (event.shiftKey && selAnchor != null) {
            const anchorEnd = hasRange() ? selEnd : selAnchor + bar;
            setRange(Math.min(selAnchor, spanStart), Math.max(anchorEnd, spanEnd), selAnchor);
          } else {
            setRange(spanStart, spanEnd, spanStart);
          }
          openDrawerFor(hit.voiceId, spanStart);
          container.focus({ preventScroll: true });
        } else {
          clearRange();
          openDrawerFor(hit.voiceId, edStep);
          container.focus({ preventScroll: true });
          if (!hit.hitNote) writePitch(noteAtPosition(hit.position, alter));
        }
      });
    },
  });

  // Ensure drag works properly across whichever system <svg> was pressed inside #scoreContainer
  container.addEventListener('pointerdown', event => {
    activeDragSvg = event.target?.closest?.('svg') || null;
    void marquee;
  }, true);

  container.addEventListener('keydown', event => {
    if (!drawer.classList.contains('open') || activeVoiceId == null || isPlaying()) return;
    const key = event.key.toLowerCase();
    const modKey = event.metaKey || event.ctrlKey;
    const draft = getPieceDraft();
    if (!draft) return;
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);

    if (modKey) {
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        if (key === 'y' || event.shiftKey) traverse(future, past);
        else traverse(past, future);
        return;
      }
      if (key === 'a') {
        event.preventDefault();
        act(() => { setRange(0, draft.measures * bar, 0); step = 0; paint(); });
        return;
      }
      if (key === 'c') { event.preventDefault(); act(() => copySelection()); return; }
      if (key === 'x') {
        event.preventDefault();
        act(() => {
          const copied = copySelection();
          if (copied) commitNotes(clearDraftRange(draft, copied.range[0], copied.range[1]), affectedBars(draft, copied.range[0], copied.range[1]), copied.range[0]);
        });
        return;
      }
      if (key === 'v') { event.preventDefault(); act(() => pasteAtCursor()); return; }
      if (key === 'd') {
        event.preventDefault();
        act(() => {
          const range = effectiveRange();
          if (!range) return;
          const clip = extractDraftRange(draft, range[0], range[1]);
          pasteAtCursor(clip, range[1]);
        });
        return;
      }
      if (key === 'arrowup' || key === 'arrowdown') {
        event.preventDefault();
        act(() => transposeRangeOrNote(key === 'arrowup' ? 12 : -12));
        return;
      }
      if (key === 'arrowleft' || key === 'arrowright') {
        event.preventDefault();
        clearRange();
        step = Math.max(0, Math.min(draft.measures * bar - 1, step + (key === 'arrowleft' ? -bar : bar)));
        syncToolsFromSelection();
        paint();
        return;
      }
      return;
    }

    if (event.altKey && event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
      event.preventDefault();
      act(() => shiftDiatonicRangeOrNote(key === 'arrowup' ? 1 : -1));
      return;
    }

    if (key === ' ') { event.preventDefault(); onTogglePlay?.(); return; }
    if (key === 'n' && !event.altKey) {
      event.preventDefault();
      mode = mode === 'write' ? 'select' : 'write';
      keyboardPosition = null;
      paint();
      return;
    }
    if (key === 'escape') {
      event.preventDefault();
      if (mode === 'write') { mode = 'select'; keyboardPosition = null; paint(); }
      else if (hasRange()) { clearRange(); paint(); }
      else closeDrawer();
      return;
    }
    if (key === 'r' && hasRange()) {
      event.preventDefault();
      act(() => {
        const range = effectiveRange();
        if (!range) return;
        const clip = extractDraftRange(draft, range[0], range[1]);
        pasteAtCursor(clip, range[1]);
      });
      return;
    }

    if (event.altKey || !(KEYS[key] || /^[a-hr.t0+]$/.test(key)
      || ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'enter', 'delete', 'backspace', 'home', 'end'].includes(key))) return;

    event.preventDefault();
    act(() => {
      const curNote = noteAtStep(draft.notes, step);
      const pos = keyboardPosition ?? staffPosition(spellPitch(curNote?.pitch ?? 60, draft.keyCtx));
      if (KEYS[key]) setValue(KEYS[key]);
      else if (key === '.') setValue(value, !dotted);
      else if (key === '0' || key === 'r') insertRest();
      else if (key === 't' || key === '+') toggleTie();
      else if (key === 'delete' || key === 'backspace') insertRest();
      else if (key === 'home' || key === 'end') {
        clearRange();
        step = key === 'home' ? 0 : Math.max(0, draft.measures * bar - EDITOR_QUARTER);
        syncToolsFromSelection();
        paint();
      } else if (key === 'arrowleft' || key === 'arrowright') {
        const delta = key === 'arrowleft' ? -1 : 1;
        if (event.shiftKey) {
          const anchor = selAnchor ?? step;
          const next = Math.max(0, Math.min(draft.measures * bar, (hasRange() ? (delta > 0 ? selEnd : selStart) : step) + delta * EDITOR_QUARTER));
          setRange(Math.min(anchor, next), Math.max(anchor, next), anchor);
          step = next;
          syncToolsFromSelection();
          paint();
        } else {
          clearRange();
          step = Math.max(0, Math.min(draft.measures * bar - 1, step + delta));
          syncToolsFromSelection();
          paint();
        }
      } else if (key === 'arrowup' || key === 'arrowdown') {
        const dir = key === 'arrowup' ? 1 : -1;
        if (hasRange() || curNote) transposeRangeOrNote(dir);
        else { keyboardPosition = pos + dir; paint(); }
      } else if (key === 'enter') {
        if (mode === 'write') writePitch(noteAtPosition(pos, alter));
      } else {
        const lang = document.documentElement.lang === 'de' ? 'de' : 'en';
        if (lang === 'en' && key === 'h') return;
        let effAlter = alter;
        let letterKey = key;
        if (lang === 'de') {
          if (key === 'h') { letterKey = 'b'; effAlter = 0; }
          else if (key === 'b') { letterKey = 'b'; effAlter = -1; }
        }
        const letter = 'cdefgab'.indexOf(letterKey);
        if (letter < 0) return;
        const nearest = 7 * Math.round((pos - letter) / 7) + letter;
        writePitch(noteAtPosition(nearest, effAlter));
      }
    });
  });

  modeToggle?.addEventListener('click', () => {
    mode = mode === 'write' ? 'select' : 'write';
    keyboardPosition = null;
    paint();
    container.focus({ preventScroll: true });
  });
  durations.forEach(btn => btn.addEventListener('click', () => act(() => setValue(btn.dataset.seNoteValue))));
  accidentals.forEach(btn => btn.addEventListener('click', () => act(() => {
    const acc = Number(btn.dataset.seAccidental);
    const draft = getPieceDraft();
    const note = draft && noteAtStep(draft.notes, step);
    if (note) writePitch(noteAtPosition(staffPosition(spellPitch(note.pitch, draft.keyCtx)), acc), false);
    alter = acc;
    paint();
  })));
  dotBtn?.addEventListener('click', () => act(() => setValue(value, !dotted)));
  restBtn?.addEventListener('click', () => act(insertRest));
  tieBtn?.addEventListener('click', () => act(toggleTie));
  trDownBtn?.addEventListener('click', ev => act(() => transposeRangeOrNote(ev.shiftKey ? -12 : -1)));
  trUpBtn?.addEventListener('click', ev => act(() => transposeRangeOrNote(ev.shiftKey ? 12 : 1)));
  undoBtn?.addEventListener('click', () => traverse(past, future));
  redoBtn?.addEventListener('click', () => traverse(future, past));
  deleteBtn?.addEventListener('click', () => act(insertRest));
  closeBtn?.addEventListener('click', () => closeDrawer());

  return {
    paint,
    close: closeDrawer,
    clearHistory() { past.length = 0; future.length = 0; },
    isOpen() { return drawer.classList.contains('open'); },
  };
}
