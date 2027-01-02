/**
 * Interactive Live Score Editor for Solved / Imported Counterpoint Results (Task 11)
 * Reuses shared marquee selection & clipboard from staffInteraction.js and draft helpers from melodyDraft.js.
 */
import { defaultKeySigAlter } from '../io/musicxml.js';
import { assertLocks, intersects, lockWindow } from '../theory/locks.js';
import { buildKeyContext, spellPitch } from '../theory/key.js';
import { barStepsFor, timeBounds, shortBars, barLabel } from '../theory/meter.js';
import { reviseScore, inferHarmonies, spliceBars } from '../theory/checkedScore.js';
import { formatSpelling, getLang, t } from './i18n.js';
import {
  clearDraftRange, EDITOR_DURATIONS, EDITOR_QUARTER, editTie, endStep, extractDraftRange,
  extractDraftBars, planBarPaste, noteAtPosition, noteAtStep, pasteDraftRange, shiftDraftRangeDiatonic, staffPosition, tieBoundary,
  editPickedEvents, overwriteEvent, pickedClip, transposeDraftRange,
} from './melodyDraft.js';
import { clientToSvgPoint, createMarqueeDrag, createBeatGuide, adjacentPick, pickAt, togglePick, getStaffClipboard,
  barSpan, extendByBeat, keyboardBarRange, revealBarRange, nearestMeasure, selectsWholeBars, selectStepRangeFromMarquee, setStaffClipboard } from './staffInteraction.js';

const HAND_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2"></path><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2"></path><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"></path><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"></path></svg>';
const PENCIL_ICON_SVG = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
const KEYS = { '1': 'whole', '2': 'half', '3': 'quarter', '4': 'eighth', '5': 'quarter', '6': 'half', '7': 'whole' };

function hydrateKeyCtx(rawKeyCtx) {
  return buildKeyContext(rawKeyCtx.root, rawKeyCtx.mode, { musicaFicta: Boolean(rawKeyCtx.musicaFicta) });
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

// Apply simultaneous edits in one score revision. Keep quarter-resolution
// scores compact until a note actually requires eighth-note precision.
export function applyEditorDrafts(result, drafts, bpm) {
  const {piece} = result;
  const source = piece.stepsPerQuarter ?? 1;
  const measures = Math.max(piece.measures,...[...drafts.values()].map(d => d.measures));
  const quarter = source === 2 || [...drafts.values()].some(d => d.notes.some(n =>
    n.startStep % 2 || n.durationSteps % 2)) ? 2 : 1;
  const scale = quarter / source;
  const voices = {};
  for (const id of piece.activeVoiceIds) {
    const draft = drafts.get(id);
    const factor = draft ? quarter / EDITOR_QUARTER : scale;
    const notes = (draft ?? piece.voices[id]).notes.map(n => ({
      ...n,startStep:n.startStep*factor,durationSteps:n.durationSteps*factor,
    }));
    voices[id] = {role:piece.voices[id].role,notes};
  }
  const harmonies = piece.harmonies.map(h => ({
    ...h,startStep:h.startStep*scale,endStep:h.endStep*scale,
  }));
  const bar = barStepsFor(piece.meter,quarter);
  for (let m=piece.measures;m<measures && harmonies.length;m++) {
    harmonies.push({chord:harmonies.at(-1).chord,source:'sketch',startStep:m*bar,endStep:(m+1)*bar});
  }
  return reviseScore({...extrasMetadata(result),piece}, {
    voices,measures,harmonies,stepsPerQuarter:quarter,...shortBars(piece,scale),
  },bpm);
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
  let picks = [];
  const guide = createBeatGuide();
  let value = 'quarter';
  let dotted = false;
  let alter = 0;
  let inputAlter = null;
  let keyboardPosition = null;
  let errorMsg = '';

  const supportsDot = name => name === 'half' || name === 'quarter';
  const duration = () => EDITOR_DURATIONS[value] * (dotted ? 1.5 : 1);

  function getPieceDraft(id = activeVoiceId, res = getResult()) {
    if (!res?.piece || id == null) return null;
    const piece = res.piece;
    const tr = piece.voices[id];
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
    picks = [];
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
    picks = [];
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
    if (note) alter = spellPitch(note.pitch, draft.keyCtx).alter;
  }

  function selectionLocks() {
    if (!hasRange()) return [];
    const draft=getPieceDraft();
    if (!draft) return [];
    const bounds=timeBounds(draft);
    const selected=picks.length ? picks : [{voice:activeVoiceId,start:selStart,end:selEnd}];
    return selected.map(({voice,start,end})=>
      lockWindow(draft,voice,Math.max(start,bounds.start),Math.min(end,bounds.end)));
  }

  // Keep the state before an edit for undo.
  function remember(data) {
    past.push({ data, voiceId: activeVoiceId, step, selStart, selEnd, selAnchor, picks });
    if (past.length > 80) past.shift();
    future.length = 0;
  }

  // The cursor may move on into the "+" bar behind the last one. The unused rest
  // of a short final bar is skipped.
  function clampStep(draft, at, backwards = false) {
    const {bar,start,end} = timeBounds(draft);
    const next = draft.measures*bar;
    if (at >= end && at < next) return backwards ? end-1 : next;
    return Math.max(start, Math.min(next+bar-1, at));
  }

  // Bars are added or removed in every voice at once.
  function spliceMeasures(at, removed, inserted, nextStep) {
    const cur = getResult();
    const next = spliceBars(cur, at, removed, inserted, getBpm());
    remember(cur);
    clearRange();
    keyboardPosition = null;
    errorMsg = '';
    step = clampStep(getPieceDraft(activeVoiceId, next), nextStep);
    onApplyResult(next);
    paint();
  }

  function insertBar() {
    const draft = getPieceDraft();
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    // Nothing goes in front of a pickup: there the new bar becomes the first full one.
    const at = Math.max(draft.pickupSteps ? 1 : 0, Math.min(Math.floor(step/bar), draft.measures));
    spliceMeasures(at, 0, 1, at*bar);
  }

  function deleteBars() {
    const draft = getPieceDraft();
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);
    const first = Math.floor((hasRange() ? selStart : step)/bar);
    if (first >= draft.measures) return;
    const last = Math.min(draft.measures-1, hasRange() ? Math.floor((selEnd-1)/bar) : first);
    spliceMeasures(first, last-first+1, 0, first*bar);
  }

  lockButton.onclick=()=>act(()=>{
    const cur=getResult(), spans=selectionLocks();
    if (!cur || !spans.length || isPlaying()) return;
    const unlocked=spans.filter(span=>!cur.locks.some(lock=>intersects(lock,span)));
    const next=reviseScore(cur,{},getBpm());
    next.locks=unlocked.length ? [...cur.locks,...unlocked]
      : cur.locks.filter(lock=>!spans.some(span=>intersects(lock,span)));
    remember(cur);
    errorMsg='';
    onApplyResult(next);
    paint();
  });

  function paint(previewRange = false) {
    const scoreView = getScoreView();
    const res = getResult();
    const playing = isPlaying();
    const spans=selectionLocks();
    const locked=spans.length>0 && spans.every(span=>res.locks.some(lock=>intersects(lock,span)));
    lockButton.disabled=playing || !spans.length;
    lockButton.setAttribute('aria-pressed',String(!!locked));
    lockButton.textContent=(getLang()==='de' ? (locked?'Fixierung lösen':'Auswahl fixieren') :
      (locked?'Unlock selection':'Lock selection'))+(res?.locks?.length?' · '+res.locks.length:'');
    container.dataset.playing = playing ? 'true' : 'false';
    container.dataset.mode = activeVoiceId != null && !playing ? mode : '';

    const isSelect = mode === 'select';
    if (modeToggle) {
      modeToggle.innerHTML = isSelect ? HAND_ICON_SVG : PENCIL_ICON_SVG;
      modeToggle.setAttribute('aria-pressed', String(!isSelect));
      const lbl = isSelect ? t('modeToWrite') : t('modeToSelect');
      modeToggle.setAttribute('aria-label', lbl);
      modeToggle.setAttribute('title', lbl);
    }

    const draft = getPieceDraft();
    if (!draft || !res?.piece) {
      guide.hide();
      scoreView?.setEditSelection(null);
      // Keep the last line in place while the drawer slides closed.
      if (readout && !drawer.inert) readout.textContent = '';
      return;
    }

    const pieceGrid = res.piece.stepsPerQuarter ?? 1;
    const toViewStep = s => Math.floor((s * pieceGrid) / EDITOR_QUARTER);
    const wholeBars = selectsWholeBars(draft, selStart, selEnd, picks);
    scoreView?.setEditSelection(previewRange || drawer.classList.contains('open') ? {
      voiceId: activeVoiceId, picks, wholeBars, editorStep:step,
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
    if (mode === 'write' && scoreView && !playing) {
      const cell = scoreView.getCellsForVoice(activeVoiceId).find(c => c.measure === mCur);
      if (cell) {
        const lo = mCur ? 0 : timeBounds(draft).start;
        const hi = mCur===draft.measures-1 && draft.finalSteps ? draft.finalSteps : bar;
        guide.show(cell.svg,cell.editorX,cell.baseline,step%bar,lo,hi);
      }
    } else guide.hide();
    const beat = (step % bar) / EDITOR_QUARTER;
    const beatStr = `${Math.floor(beat) + 1}${beat % 1 ? ' +' : ''}`;
    if (readout) {
      if (errorMsg) {
        readout.textContent = errorMsg;
        readout.className = 'editor-status status-error';
      } else {
        readout.className = 'editor-status';
        if (picks.length===1 && picks[0].rest) {
          readout.textContent = barLabel(draft,mCur,getLang())+' · '+beatStr+(getLang()==='de' ? ' · Pause' : ' · Rest');
        } else if (picks.length>1) {
          readout.textContent = picks.length + (getLang()==='de' ? ' ausgewählt' : ' selected');
        } else if (hasRange()) {
          if (wholeBars) {
            const m1 = Math.floor(selStart / bar);
            const m2 = Math.ceil(selEnd / bar) - 1;
            readout.textContent = m1 === m2 ? `${barLabel(draft,m1,getLang())}` : `${barLabel(draft,m1,getLang())}–${barLabel(draft,m2,getLang())}`;
            readout.textContent += getLang() === 'de' ? ' · Kopieren und Löschen in allen Stimmen' : ' · Copy and delete across all voices';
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
    accidentals.forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.seAccidental) === (mode === 'write' ? inputAlter : alter))));
    dotBtn.disabled = !supportsDot(value);
    dotBtn.setAttribute('aria-pressed', String(dotted));
    tieBtn.disabled = !note || picks.length>1 || (mode === 'select' && !picks.length);
    tieBtn.setAttribute('aria-pressed', String(Boolean(note && tieBoundary(note, step, draft.meter) != null)));
    undoBtn.disabled = !past.length;
    redoBtn.disabled = !future.length;
    deleteBtn.disabled = !hasRange() && (mode === 'select' || !note);
  }

  function setDrawerOpen(open) {
    drawer.classList.toggle('open', open);
    drawer.inert = !open;
    drawer.setAttribute('aria-hidden', String(!open));
    document.getElementById('editScoreBtn').setAttribute('aria-expanded', String(open));
  }

  function openDrawerFor(voiceId, nextStep) {
    activeVoiceId = voiceId;
    step = Math.max(timeBounds(getPieceDraft()).start,nextStep);
    setDrawerOpen(true);
    syncToolsFromSelection();
    paint();
  }

  // Follow keyboard navigation inside the paper without scrolling the menus away.
  function revealPosition(bar) {
    const measure = Math.floor(step / bar);
    const system = getScoreView()?.getSystems().find(s => measure >= s.firstMeasure && measure <= s.lastMeasure);
    const row = system?.voiceRows.find(r => r.voiceId === activeVoiceId);
    if (!row || container.scrollHeight <= container.clientHeight) return;
    const area = container.getBoundingClientRect();
    const line = system.svg.getBoundingClientRect();
    const fits = line.height <= container.clientHeight;
    const offset = line.top - area.top - container.clientTop;
    const top = offset + (fits ? 0 : row.rowTop);
    const bottom = offset + (fits ? line.height : row.rowBottom);
    if (top < 0) container.scrollTop += top;
    else if (bottom > container.clientHeight) container.scrollTop += bottom - container.clientHeight;
  }

  function closeDrawer() {
    guide.hide();
    mode = 'select';
    inputAlter = null;
    if (drawer.contains(document.activeElement)) container.focus({ preventScroll: true });
    setDrawerOpen(false);
    activeVoiceId = null;
    clearRange();
    keyboardPosition = null;
    errorMsg = '';
    paint();
  }

  // `base` differs from the current result when a bar was appended for this edit.
  function commitNotes(nextDraft, nextStep = step, keepRange = false, base = getResult()) {
    const curResult = getResult();
    if (!curResult) return;
    const drafts = nextDraft instanceof Map ? nextDraft : new Map([[activeVoiceId,nextDraft]]);
    const nextData = applyEditorDrafts(base,drafts,getBpm());
    assertLocks(base.piece,nextData.piece,base.locks);
    remember(curResult);
    if (!keepRange) clearRange();
    step = clampStep(getPieceDraft(activeVoiceId, nextData), nextStep);
    keyboardPosition = null;
    errorMsg = '';
    onApplyResult(nextData);
    syncToolsFromSelection();
    paint();
  }

  function traverse(from, to) {
    const prev = from.pop();
    if (!prev) return;
    to.push({ data: getResult(), voiceId: activeVoiceId, step, selStart, selEnd, selAnchor, picks });
    activeVoiceId = prev.voiceId;
    step = prev.step;
    picks = prev.picks ?? [];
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
      errorMsg = '';
      fn();
      if (drawer.classList.contains('open')) container.focus({preventScroll:true});
    } catch (err) {
      errorMsg = err?.message || String(err);
      paint();
    }
  }

  function modifyPicks(action, amount) {
    const drafts = new Map();
    for (const id of new Set(picks.map(item => item.voice))) {
      const draft = getPieceDraft(id);
      drafts.set(id,editPickedEvents(draft,picks.filter(p => p.voice===id),action,amount,draft.keyCtx));
    }
    commitNotes(drafts,step,true);
    if (action === 'delete') clearRange();
    if (action === 'duration') {
      picks = picks.map(p => ({...p,end:p.rest ? p.start+amount : endStep(noteAtStep(drafts.get(p.voice).notes,p.start))}));
      selEnd = picks.at(-1).end;
      syncToolsFromSelection();
    }
    paint();
    return true;
  }

  function writePitch(pitchObj, advancing = true) {
    let draft = getPieceDraft();
    if (!draft) return;
    const note = mode === 'select' ? noteAtStep(draft.notes,step) : null;
    const at = note?.startStep ?? step;
    const len = note?.durationSteps ?? duration();
    // Writing into the "+" bar appends it first.
    let base = getResult();
    if (at >= timeBounds(draft).end) {
      base = spliceBars(base, base.piece.measures, 0, 1, getBpm());
      draft = getPieceDraft(activeVoiceId, base);
    }
    const next = overwriteEvent(draft,at,len,pitchObj);
    inputAlter = null;
    commitNotes(next,advancing ? at+len : at, false, base);
  }

  function setValue(next, useDot = false) {
    value = next;
    dotted = supportsDot(next) && useDot;
    if (mode === 'select' && picks.length) modifyPicks('duration',duration());
    else paint();
  }

  function insertRest(erase = false) {
    if (mode === 'select' && !hasRange()) return;
    if (picks.length) return modifyPicks('delete');
    const draft = getPieceDraft();
    if (!draft) return;
    if (mode === 'write' && !erase) {
      writePitch(null);
      return;
    }
    if (hasRange()) {
      commitNotes(clearDraftRange(draft,selStart,selEnd),selStart);
      return;
    }
    const note = noteAtStep(draft.notes,step);
    if (note) commitNotes(clearDraftRange(draft,note.startStep,endStep(note)),note.startStep);
  }

  function toggleTie() {
    if (tieBtn.disabled) return;
    const draft = getPieceDraft();
    if (!draft || !noteAtStep(draft.notes, step)) return;
    const nextDraft = editTie(draft, step, duration());
    commitNotes(nextDraft,step);
  }

  function transposeRangeOrNote(semitones) {
    if (picks.length) return modifyPicks('transpose',semitones);
    const draft = getPieceDraft();
    if (!draft) return false;
    const range = hasRange()
      ? [selStart, selEnd]
      : (noteAtStep(draft.notes, step) ? [noteAtStep(draft.notes, step).startStep, endStep(noteAtStep(draft.notes, step))] : null);
    if (!range) return false;
    const nextDraft = transposeDraftRange(draft, range[0], range[1], semitones, draft.keyCtx);
    commitNotes(nextDraft, range[0], hasRange());
    return true;
  }

  function shiftDiatonicRangeOrNote(diatonicSteps) {
    if (picks.length) return modifyPicks('diatonic',diatonicSteps);
    const draft = getPieceDraft();
    if (!draft) return false;
    const range = hasRange()
      ? [selStart, selEnd]
      : (noteAtStep(draft.notes, step) ? [noteAtStep(draft.notes, step).startStep, endStep(noteAtStep(draft.notes, step))] : null);
    if (!range) return false;
    const nextDraft = shiftDraftRangeDiatonic(draft, range[0], range[1], diatonicSteps, draft.keyCtx);
    commitNotes(nextDraft, range[0], hasRange());
    return true;
  }

  function selectionClip() {
    const draft = getPieceDraft();
    if (!draft) return null;
    if (!picks.length) {
      const range = effectiveRange();
      if (selectsWholeBars(draft, selStart, selEnd, picks)) {
        const tracks = getResult().piece.activeVoiceIds.map(voiceId => ({
          voiceId, ...extractDraftBars(getPieceDraft(voiceId), ...range),
        }));
        return {range, clip: { ...tracks.find(track => track.voiceId === activeVoiceId), tracks }};
      }
      return range && {range,clip:extractDraftRange(draft,...range)};
    }
    const start = Math.min(...picks.map(p => p.start));
    const end = Math.max(...picks.map(p => p.end));
    const ids = getResult().piece.activeVoiceIds;
    const tracks = [...new Set(picks.map(p => p.voice))].map(id => {
      const part = pickedClip(getPieceDraft(id),picks.filter(p => p.voice===id));
      return {offset:ids.indexOf(id)-ids.indexOf(activeVoiceId),delay:part.range[0]-start,...part.clip};
    });
    const main = tracks.find(track => track.offset===0);
    return {range:[start,end],clip:tracks.length===1 ? main : {...main,tracks}};
  }

  function copySelection() {
    const copied = selectionClip();
    if (copied) setStaffClipboard(copied.clip);
    return copied;
  }

  function repeatSelection() {
    const copied = selectionClip();
    if (copied) pasteAtCursor(copied.clip,copied.range[1]);
  }

  function pasteAtCursor(clipOverride = null, atOverride = null) {
    const clip = clipOverride || getStaffClipboard();
    if (!clip) return;
    const ids = getResult().piece.activeVoiceIds;
    const cursor = atOverride ?? (hasRange() ? selStart : step);
    const plan = clip.barCount ? planBarPaste(ids.map(id => getPieceDraft(id)), cursor, clip, atOverride != null) : null;
    const base = plan?.insert ? spliceBars(getResult(), plan.at, 0, plan.insert, getBpm()) : getResult();
    const target = plan?.target ?? cursor;
    const drafts = new Map();
    let end = plan?.end ?? target;
    for (const track of clip.tracks ?? [clip]) {
      const id = track.voiceId ?? ids[ids.indexOf(activeVoiceId)+(track.offset ?? 0)];
      if (!ids.includes(id)) throw new RangeError(getLang()==='de' ? 'Die Auswahl passt nicht in diese Stimmen.' : 'The selection does not fit these voices.');
      const at = target+(track.delay ?? 0);
      drafts.set(id,pasteDraftRange(getPieceDraft(id,base),at,track));
      end = Math.max(end,at+track.lengthSteps);
    }
    commitNotes(drafts,target,false,base);
    setRange(target,end);
    paint();
  }

  function setMode(next) {
    mode = next;
    guide.hide();
    inputAlter = null;
    clearRange();
    keyboardPosition = null;
    paint();
  }

  function choose(items) {
    const item = items.at(-1);
    if (!item) { clearRange(); paint(); return; }
    activeVoiceId = item.voice;
    setRange(item.start,item.end);
    picks = items;
    openDrawerFor(item.voice,item.start);
  }

  const marquee = createMarqueeDrag({
    element: container,
    getSvg: event => event.target.closest?.('svg'),
    shouldDrag: event => !isPlaying() && (mode === 'select' || event.shiftKey),
    onDragSelect: (rect, event, isLive, svg) => {
      if (mode === 'write') setMode('select');
      const sv = getScoreView();
      const res = getResult();
      if (!sv || !res?.piece) return;
      const origin = sv.hitTest(svg,{x:rect.x1,y:rect.y1});
      if (!origin || origin.measure >= res.piece.measures) return;
      const targetVoice = origin.voiceId;
      const pieceGrid = res.piece.stepsPerQuarter ?? 1;
      const scale = EDITOR_QUARTER / pieceGrid;
      const barGrid = sv.getBarSteps();
      // Each system has its own SVG coordinate space. Pointer capture keeps
      // delivering events to the container even after crossing a system break.
      const systems = sv.getSystems();
      const dest = systems.find(sys => event.clientY < sys.svg.getBoundingClientRect().bottom) ?? systems.at(-1);
      let range;
      if (dest.svg !== svg) {
        const pt = clientToSvgPoint(dest.svg, event.clientX, event.clientY);
        if (!pt) return;
        const last = Math.min(res.piece.measures - 1, nearestMeasure(dest.measures, pt.x));
        range = barSpan(origin.measure, last, barGrid);
      } else {
        range = selectStepRangeFromMarquee(sv.getCellsForVoice(targetVoice, svg), rect, barGrid, res.piece.measures);
      }
      if (range) {
        activeVoiceId = targetVoice;
        // Opening the drawer during a drag would move the music under the pointer.
        if (!isLive) setDrawerOpen(true);
        setRange(range.startStep * scale, range.endStep * scale,
          range.isWholeBars ? origin.measure * barGrid * scale : range.startStep * scale);
        step = selStart;
        if (!isLive) syncToolsFromSelection();
        paint(isLive);
        return range.isWholeBars;
      } else if (!isLive) {
        clearRange();
        paint();
      }
    },
    onClick: (event, svg) => {
      const sv = getScoreView();
      const res = getResult();
      if (!sv || !res?.piece) return;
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
      const bar = barStepsFor(res.piece.meter,EDITOR_QUARTER);
      const base = hit.measure*bar;
      act(() => {
        const sameVoice = activeVoiceId === hit.voiceId;
        activeVoiceId = hit.voiceId;
        const additive = event.ctrlKey || event.metaKey;
        const writing = mode === 'write' && !additive && !event.shiftKey;
        // Clicking into the "+" bar adds it; in write mode the note below does.
        if (hit.measure >= res.piece.measures && !writing) {
          spliceMeasures(res.piece.measures, 0, 1, base);
          setRange(base, base+bar);
          openDrawerFor(hit.voiceId, base);
          return;
        }
        const draft = getPieceDraft();
        if (writing) {
          clearRange();
          openDrawerFor(hit.voiceId,base+hit.editorOffset);
          const accidental = inputAlter ?? defaultKeySigAlter((hit.position%7+7)%7,draft.keyCtx.fifths);
          writePitch(noteAtPosition(hit.position,accidental),false);
          return;
        }
        if (mode === 'write') setMode('select');
        if (event.shiftKey && selectsWholeBars(draft, selStart, selEnd, picks)) {
          const span = barSpan(Math.floor(selAnchor / bar), hit.measure, bar);
          setRange(span.startStep, span.endStep, selAnchor);
          openDrawerFor(hit.voiceId, base);
          return;
        }
        const item = hit.hitNote && pickAt(draft,hit.voiceId,base+hit.hitNote.step*scale,hit.hitNote.event,scale);
        if (item && !event.shiftKey) {
          choose(togglePick(picks,item,additive));
        } else {
          const start = item?.start ?? base+hit.lo;
          const end = item?.end ?? base+hit.hi;
          const extend = sameVoice && event.shiftKey;
          const anchor = extend ? (selAnchor ?? step) : start;
          setRange(Math.min(anchor,start), Math.max(anchor+1,end,extend ? selEnd ?? 0 : 0),anchor);
          openDrawerFor(hit.voiceId,start);
        }
      });
    },
  });

  container.addEventListener('pointermove', event => {
    const svg = event.target.closest?.('svg');
    if (!svg || isPlaying() || mode !== 'write' || marquee.isDragging() || event.ctrlKey || event.metaKey || event.shiftKey) {
      guide.hide();
      return;
    }
    const hit = getScoreView()?.hitTest(svg,clientToSvgPoint(svg,event.clientX,event.clientY));
    if (!hit) { guide.hide(); return; }
    const {voiceRow,cell,editorOffset,lo,hi,position} = hit;
    guide.show(svg,cell.editorX,voiceRow.baseline,editorOffset,lo,hi,voiceRow.pitchY(position));
  });
  container.addEventListener('pointerleave', () => guide.hide());

  container.addEventListener('keydown', event => {
    if (event.key === ' ') {
      if (!getResult() || event.target !== container || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat) onTogglePlay?.();
      return;
    }
    if (!drawer.classList.contains('open') || activeVoiceId == null || isPlaying()) return;
    const key = event.key.toLowerCase();
    const modKey = event.metaKey || event.ctrlKey;
    const draft = getPieceDraft();
    if (!draft) return;
    const bar = barStepsFor(draft.meter, EDITOR_QUARTER);

    const range = keyboardBarRange(event, draft, step, selAnchor, selStart, selEnd);
    if (range) {
      event.preventDefault();
      setRange(range.from, range.to, range.anchor);
      openDrawerFor(activeVoiceId, range.step);
      revealBarRange(container, range);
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
          const bounds = timeBounds(draft);
          setRange(bounds.start, bounds.end, bounds.start);
          step = bounds.start;
          paint();
        });
        return;
      }
      if (key === 'c') { event.preventDefault(); act(copySelection); return; }
      if (key === 'x') {
        event.preventDefault();
        act(() => {
          const copied = copySelection();
          if (copied?.clip.barCount) return deleteBars();
          if (picks.length) return modifyPicks('delete');
          if (copied) commitNotes(clearDraftRange(draft, copied.range[0], copied.range[1]), copied.range[0]);
        });
        return;
      }
      if (key === 'v') { event.preventDefault(); act(() => pasteAtCursor()); return; }
      if (key === 'd') {
        event.preventDefault();
        act(repeatSelection);
        return;
      }
      if (key === 'arrowup' || key === 'arrowdown') {
        event.preventDefault();
        act(() => transposeRangeOrNote(key === 'arrowup' ? 12 : -12));
        return;
      }
      if (key === 'b') { event.preventDefault(); act(insertBar); return; }
      if (key === 'delete' || key === 'backspace') { event.preventDefault(); act(deleteBars); return; }
      if (key === 'arrowleft' || key === 'arrowright') {
        event.preventDefault();
        clearRange();
        step = clampStep(draft, step + (key === 'arrowleft' ? -bar : bar), key === 'arrowleft');
        syncToolsFromSelection();
        paint();
        revealPosition(bar);
        return;
      }
      return;
    }

    if (event.altKey && event.shiftKey && (key === 'arrowup' || key === 'arrowdown')) {
      event.preventDefault();
      act(() => shiftDiatonicRangeOrNote(key === 'arrowup' ? 1 : -1));
      return;
    }

    if (key === 'insert' && !event.altKey) { event.preventDefault(); act(insertBar); return; }
    if (key === 'n' && !event.altKey) {
      event.preventDefault();
      setMode(mode === 'write' ? 'select' : 'write');
      keyboardPosition = null;
      paint();
      return;
    }
    if (key === 'escape') {
      event.preventDefault();
      if (mode === 'write') setMode('select');
      else if (hasRange()) { clearRange(); paint(); }
      else closeDrawer();
      return;
    }
    if (key === 'r' && hasRange()) {
      event.preventDefault();
      act(repeatSelection);
      return;
    }

    if (event.altKey || !(KEYS[key] || /^[a-hr.t0+]$/.test(key)
      || ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'enter', 'delete', 'backspace', 'home', 'end'].includes(key))) return;

    event.preventDefault();
    const previousStep = step;
    act(() => {
      const curNote = noteAtStep(draft.notes, step);
      const pos = keyboardPosition ?? staffPosition(spellPitch(curNote?.pitch ?? 60, draft.keyCtx));
      if (KEYS[key]) setValue(KEYS[key]);
      else if (key === '.') setValue(value, !dotted);
      else if (key === '0' || key === 'r') insertRest();
      else if (key === 't' || key === '+') toggleTie();
      else if (key === 'delete' || key === 'backspace') {
        if (selectsWholeBars(draft, selStart, selEnd, picks)) deleteBars();
        else insertRest(true);
      }
      else if (key === 'home' || key === 'end') {
        clearRange();
        step = key === 'home' ? timeBounds(draft).start : Math.max(timeBounds(draft).start, timeBounds(draft).end - EDITOR_QUARTER);
        syncToolsFromSelection();
        paint();
      } else if (key === 'arrowleft' || key === 'arrowright') {
        const delta = key === 'arrowleft' ? -1 : 1;
        if (event.shiftKey) {
          const anchor = selAnchor ?? step;
          const next = extendByBeat(draft, anchor, selStart, selEnd, delta);
          setRange(Math.min(anchor, next), Math.max(anchor, next), anchor);
          step = next;
          syncToolsFromSelection();
          paint();
        } else if (mode === 'select') {
          const cells = getScoreView().getCellsForVoice(activeVoiceId);
          const scale = EDITOR_QUARTER/(getResult().piece.stepsPerQuarter ?? 1);
          const item = adjacentPick(cells,draft,activeVoiceId,bar,scale,step,delta);
          if (item) choose([item]);
        } else {
          clearRange();
          step = clampStep(draft, step + delta, delta < 0);
          syncToolsFromSelection();
          paint();
        }
      } else if (key === 'arrowup' || key === 'arrowdown') {
        const dir = key === 'arrowup' ? 1 : -1;
        if (mode === 'select' && (hasRange() || curNote)) transposeRangeOrNote(dir);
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
        if (mode === 'write' && !(lang==='de' && (key==='b'||key==='h'))) {
          effAlter = inputAlter ?? defaultKeySigAlter(letter,draft.keyCtx.fifths);
        }
        writePitch(noteAtPosition(nearest, effAlter));
      }
    });
    if (step !== previousStep || key === 'home' || key === 'end') revealPosition(bar);
  });

  modeToggle?.addEventListener('click', () => {
    setMode(mode === 'write' ? 'select' : 'write');
    keyboardPosition = null;
    paint();
    container.focus({ preventScroll: true });
  });
  durations.forEach(btn => btn.addEventListener('click', () => act(() => setValue(btn.dataset.seNoteValue))));
  accidentals.forEach(btn => btn.addEventListener('click', () => act(() => {
    const acc = Number(btn.dataset.seAccidental);
    if (picks.length) modifyPicks('accidental',acc);
    if (mode === 'write') inputAlter = inputAlter === acc ? null : acc;
    else alter = acc;
    paint();
  })));
  dotBtn?.addEventListener('click', () => act(() => setValue(value, !dotted)));
  restBtn?.addEventListener('click', () => act(insertRest));
  tieBtn?.addEventListener('click', () => act(toggleTie));
  trDownBtn?.addEventListener('click', ev => act(() => transposeRangeOrNote(ev.shiftKey ? -12 : -1)));
  trUpBtn?.addEventListener('click', ev => act(() => transposeRangeOrNote(ev.shiftKey ? 12 : 1)));
  undoBtn?.addEventListener('click', () => traverse(past, future));
  redoBtn?.addEventListener('click', () => traverse(future, past));
  deleteBtn?.addEventListener('click', () => act(() => insertRest(true)));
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
      remember(getResult());
      const origin = p => timeBounds(p).start * EDITOR_QUARTER / (p.stepsPerQuarter ?? 1);
      const offset = Math.max(0,step - origin(getResult().piece));
      step = origin(nextData.piece) + offset;
      if (!nextData.piece.activeVoiceIds.includes(activeVoiceId)) activeVoiceId=nextData.piece.activeVoiceIds[0];
      clearRange();
      onApplyResult(nextData);
      paint();
    },
    close: closeDrawer,
    addBar() {
      const piece = getResult()?.piece;
      if (!piece || isPlaying()) return;
      act(() => {
        activeVoiceId ??= piece.activeVoiceIds[0];
        const at = piece.measures*barStepsFor(piece.meter, EDITOR_QUARTER);
        spliceMeasures(piece.measures, 0, 1, at);
        openDrawerFor(activeVoiceId, at);
      });
    },
    clearHistory() { past.length = 0; future.length = 0; },
    isOpen() { return drawer.classList.contains('open'); },
  };
}
