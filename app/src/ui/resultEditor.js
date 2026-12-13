/**
 * Interactive Live Score Editor for Solved / Imported Counterpoint Results (Task 11)
 * Reuses shared marquee selection & clipboard from staffInteraction.js and draft helpers from melodyDraft.js.
 */
import { defaultKeySigAlter } from '../io/musicxml.js';
import { assertLocks, intersects, lockWindow, toggleLock } from '../theory/locks.js';
import { buildKeyContext, spellPitch } from '../theory/key.js';
import { barStepsFor, timeBounds, shortBars, barLabel, resolveMeter } from '../theory/meter.js';
import { buildPiece } from '../theory/score.js';
import { reviseScore, inferHarmonies } from '../theory/checkedScore.js';
import { formatSpelling, getLang, t } from './i18n.js';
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

export function reconcileEditedHarmonies(piece, editedMeasures = []) {
  return inferHarmonies(piece,editedMeasures);
}

export function applyVoiceNotesToPiece(piece, voiceId, nextNotes, editedMeasures = [], bpm = 96, extras = {}) {
  const voices = {...piece.voices,[voiceId]:{ role:piece.voices[voiceId].role,notes:nextNotes }};
  return reviseScore({ ...extrasMetadata(extras), piece }, {voices}, bpm);
}

// Never spread an editor result: that would invoke every download getter.
function extrasMetadata({locks,revision, imported, uncertain, notices, elapsedMs, cantusTranspositionSemitones}) {
  return {locks,revision,imported,uncertain,notices,elapsedMs,cantusTranspositionSemitones};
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
      ...n,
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
      : { role: tr.role, notes: tr.notes.map(n => ({ ...n, startStep: n.startStep * 2, durationSteps: n.durationSteps * 2 })) };
  }
  const liftedHarmonies = (piece.harmonies || []).map(h => ({
    ...h,
    startStep: h.startStep * 2,
    endStep: h.endStep * 2,

  }));
  const liftedPiece = buildPiece({
    measures: piece.measures,
    keyCtx,
    voices: liftedVoices,
    ...shortBars(piece,2),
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
  const lockButton=document.getElementById('selectionLock');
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
      ...shortBars(piece,scale),
      stepsPerQuarter: EDITOR_QUARTER,
      meter: piece.meter || '4/4',
      keyCtx,
      notes: tr.notes.map(n => ({
        pitch: n.pitch,
        ...(n.spelling ? { spelling:n.spelling } : {}),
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
    if (!draft) return;
    const {start,end} = timeBounds(draft);
    const lo = Math.max(start, Math.min(end, Math.min(a, b)));
    const hi = Math.max(start, Math.min(end, Math.max(a, b)));
    if (hi <= lo) { clearRange(); return; }
    selStart = lo;
    selEnd = hi;
    selAnchor = Math.max(start, Math.min(end, anchor));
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

  function selectionLock() {
    const draft=getPieceDraft();
    if (!draft) return null;
    const span=effectiveRange();
    if (!span) return null;
    const bounds=timeBounds(draft);
    return lockWindow(draft,activeVoiceId,Math.max(span[0],bounds.start),Math.min(span[1],bounds.end));
  }

  lockButton.onclick=()=>act(()=>{
    const cur=getResult(), span=selectionLock();
    if (!cur || !span) return;
    const next=reviseScore(cur,{},getBpm());
    next.locks=toggleLock(cur.locks,span);
    past.push({data:cur,voiceId:activeVoiceId,step,selStart,selEnd,selAnchor});
    if (past.length>80) past.shift();
    future.length=0;
    errorMsg='';
    onApplyResult(next);
    paint();
  });

  function paint() {
    const scoreView = getScoreView();
    const res = getResult();
    const playing = isPlaying();
    const span=selectionLock();
    const locked=span && res.locks.some(l=>intersects(l,span));
    lockButton.disabled=playing || !span;
    lockButton.setAttribute('aria-pressed',String(!!locked));
    lockButton.textContent=(getLang()==='de' ? (locked?'Fixierung lösen':'Auswahl fixieren') :
      (locked?'Unlock selection':'Lock selection'))+(res?.locks?.length?' · '+res.locks.length:'');
    container.dataset.playing = playing ? 'true' : 'false';
    container.dataset.mode = activeVoiceId != null && !playing ? mode : '';

    const isSelect = mode === 'select';
    if (modeToggle) {
      modeToggle.innerHTML = isSelect ? PENCIL_ICON_SVG : HAND_ICON_SVG;
      modeToggle.setAttribute('aria-pressed', String(!isSelect));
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
            readout.textContent = m1 === m2 ? `${barLabel(draft,m1,getLang())}` : `${barLabel(draft,m1,getLang())}–${barLabel(draft,m2,getLang())}`;
          } else {
            readout.textContent = `${barLabel(draft,mCur,getLang())} · ${t('beatWord')} ${beatStr}`;
          }
        } else {
          readout.textContent = note
            ? `${barLabel(draft,mCur,getLang())} · ${t('beatWord')} ${beatStr} · ${formatSpelling(spellPitch(note.pitch, draft.keyCtx))}`
            : `${barLabel(draft,mCur,getLang())} · ${t('beatWord')} ${beatStr}`;
        }
      }
    }

    if (readout && mode==='write' && !errorMsg)
      readout.textContent=(getLang()==='de'?'Schreibmodus':'Write mode')+' · '+readout.textContent;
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
    step = Math.max(timeBounds(getPieceDraft()).start,nextStep);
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
    const nextData = applyVoiceDraftEighthNotes(curResult, activeVoiceId, nextDraft.notes, affectedMeasures, getBpm());
    assertLocks(curResult.piece,nextData.piece,curResult.locks);
    past.push({ data: curResult, voiceId: activeVoiceId, step, selStart, selEnd, selAnchor });
    if (past.length > 80) past.shift();
    future.length = 0;
    if (!keepRange) clearRange();
    step = Math.max(timeBounds(nextDraft).start, Math.min(timeBounds(nextDraft).end - 1,nextStep));
    keyboardPosition = null;
    errorMsg = '';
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
    const {start, end:maxStep} = timeBounds(draft);
    const target = Math.max(start, atOverride ?? (hasRange() ? selStart : step));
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
      const targetVoice = sv.hitTest(svg,{x:rect.x1,y:rect.y1})?.voiceId ?? hit?.voiceId;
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
      // Pointer capture retargets pointerup to the enclosing div.
      const svg = activeDragSvg ?? event.target?.closest?.('svg');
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
          const prev=draft.notes.findLast(n=>endStep(n)<=edStep);
          const spanStart=clickedNote?.startStep ?? Math.max(timeBounds(draft).start,hit.measure*bar,prev?endStep(prev):0);
          const spanEnd = clickedNote ? endStep(clickedNote) : Math.min(timeBounds(draft).end,(hit.measure+1)*bar,
            draft.notes.find(n=>n.startStep>edStep)?.startStep ?? Infinity);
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
          const previous=clickedNote && (clickedNote.spelling ?? spellPitch(clickedNote.pitch,draft.keyCtx));
          const accidental=previous && staffPosition(previous)===hit.position ? previous.alter :
            defaultKeySigAlter((hit.position%7+7)%7,draft.keyCtx.fifths);
          const target=noteAtPosition(hit.position,accidental);
          if (!clickedNote || clickedNote.pitch!==target.pitch || staffPosition(previous)!==hit.position)
            writePitch(target,false);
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
        act(() => {
          const bounds = timeBounds(draft);
          setRange(bounds.start, bounds.end, bounds.start);
          step = bounds.start;
          paint();
        });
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
        step = Math.max(timeBounds(draft).start, Math.min(timeBounds(draft).end - 1, step + (key === 'arrowleft' ? -bar : bar)));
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
        step = key === 'home' ? timeBounds(draft).start : Math.max(timeBounds(draft).start, timeBounds(draft).end - EDITOR_QUARTER);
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
          step = Math.max(timeBounds(draft).start, Math.min(timeBounds(draft).end - 1, step + delta));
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
    open() {
      const p = getResult()?.piece;
      if (!p || isPlaying()) return;
      openDrawerFor(activeVoiceId ?? p.activeVoiceIds[0], activeVoiceId == null ? 0 : step);
      container.focus({preventScroll:true});
    },
    commitResult(nextData) {
      assertLocks(getResult().piece,nextData.piece,getResult().locks);
      errorMsg='';
      if (activeVoiceId==null) openDrawerFor(getResult().piece.activeVoiceIds[0],0);
      past.push({data:getResult(), voiceId:activeVoiceId, step, selStart, selEnd, selAnchor});
      if (past.length>80) past.shift();
      future.length=0;
      const origin = p => timeBounds(p).start * EDITOR_QUARTER / (p.stepsPerQuarter ?? 1);
      const offset = Math.max(0,step - origin(getResult().piece));
      step = origin(nextData.piece) + offset;
      if (!nextData.piece.activeVoiceIds.includes(activeVoiceId)) activeVoiceId=nextData.piece.activeVoiceIds[0];
      clearRange();
      onApplyResult(nextData);
      paint();
    },
    close: closeDrawer,
    clearHistory() { past.length = 0; future.length = 0; },
    isOpen() { return drawer.classList.contains('open'); },
  };
}
