/**
 * Main Browser UI Controller for the Artinfuser Mixed Species Counterpoint Generator
 * Supports GitHub Pages (ES Module Worker) AND local standalone file:// execution.
 */
import { VOICE_NAMES_DE, VOCAL_RANGES } from '../theory/constants.js';
import { pitchName, buildKeyContext } from '../theory/key.js';
import {
  PRESET_CANTUS_FIRMI,
  parseABCCantus,
  parseMidiBufferCantus,
} from '../io/parsers.js';
import { exportMusicXML, exportMidiBytes } from '../io/musicxml.js';
import { solveCounterpoint } from '../solver/solver.js';
import { CounterpointAudioPlayer } from './audioPlayer.js';
import { initMelodyEditor } from './melodyEditor.js';
import { draftFromPitches, EDITOR_BAR, formatMelodyDraft, isWholeNoteCantus, makeMelodyInput, parseMelodyDraft } from './melodyDraft.js';
import { renderScore, SEVERITIES } from './scoreRenderer.js';

export const ENSEMBLE_PRESETS = [
  { id: '4v_s_cf_melange', label: '4 Stimmen · Cantus im Sopran', roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { id: '4v_s_cf_sp4',     label: '4 Stimmen · mit Vorhalten', roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { id: '4v_b_cf_melange', label: '4 Stimmen · Cantus im Bass', roles: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { id: '4v_t_cf_melange', label: '4 Stimmen · Cantus im Tenor', roles: { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' } },
  { id: '4v_a_cf_melange', label: '4 Stimmen · Cantus im Alt', roles: { 0: 'sp4', 1: 'cantus', 2: 'sp3', 3: 'sp1' } },
  { id: '3v_melange',      label: '3 Stimmen · Cantus im Bass', roles: { 0: 'sp3', 1: 'off', 2: 'sp2', 3: 'cantus' } },
  { id: '2v_sp3',          label: '2 Stimmen · Spezies 3', roles: { 0: 'sp3', 1: 'off', 2: 'off', 3: 'cantus' } },
  { id: '2v_sp4',          label: '2 Stimmen · Spezies 4', roles: { 0: 'sp4', 1: 'off', 2: 'cantus', 3: 'off' } },
  { id: '2v_sp5',          label: '2 Stimmen · Spezies 5 · Florid', roles: { 0: 'sp5', 1: 'off', 2: 'off', 3: 'cantus' } },
];

const VOICE_ROLES = {
  cantus: 'Vorgabemelodie', sp1: 'Spezies 1 · Ganze', sp2: 'Spezies 2 · Halbe',
  sp3: 'Spezies 3 · Viertel', sp4: 'Spezies 4 · Vorhalte', sp5: 'Spezies 5 · Florid', off: 'Aus',
};

const FLORID_EXAMPLE = {
  id: 'florid_study', name: 'Floride Studie in C', suggestedMode: 'major',
  text: 'C5:Q. D5:E E5:H~ | E5:Q D5:H. | F5:H A5:H | D5:W | C5:W',
};

const player = new CounterpointAudioPlayer();
let worker = null;
let currentRunId = 0;
let isSolving = false;
let cancelMainThread = false;
let lastResult = null;
let scoreView;
let lastPlaybackStep = -1;
let followPlayback = false;
let focusedIssue = null;
let pendingPreview = null;
let previewAnimation = 0;
let previewSystems = [];
const mutedVoices = new Set();
const visibleSeverities = new Set(['red', 'yellow', 'green']);

function initWorker() {
  try {
    if (window.__INLINE_SOLVER_WORKER_BLOB_URL__) {
      worker = new Worker(window.__INLINE_SOLVER_WORKER_BLOB_URL__);
    } else if (location.protocol !== 'file:') {
      worker = new Worker(new URL('../worker/solver.worker.js', import.meta.url), { type: 'module' });
    }
    if (worker) {
      worker.onmessage = handleWorkerMessage;
      worker.onerror = () => {
        worker.terminate();
        worker = null;
        updatePreviewControl();
      };
    }
  } catch {
    worker = null;
  }
}

export function initApp() {
  initWorker();
  updatePreviewControl();

  const presetSelect = document.getElementById('cfPresetSelect');
  const ensembleSelect = document.getElementById('ensemblePresetSelect');
  const melodyInput = document.getElementById('melodyTextInput');
  const melodyFile = document.getElementById('melodyFileInput');
  const melodySummary = document.getElementById('melodySummary');
  const melodyPlay = document.getElementById('melodyPlay');
  const importStatus = document.getElementById('melodyImportStatus');
  const textPanel = document.getElementById('melodyTextPanel');
  const textToggle = document.getElementById('melodyTextToggle');
  const textStatus = document.getElementById('melodyTextStatus');
  const halfBarHarmony = document.getElementById('halfBarHarmonyCheck');
  const modeSelect = document.getElementById('modeSelect');
  const tonicSelect = document.getElementById('tonicSelect');
  const effortSelect = document.getElementById('effortSelect');
  const autoTransposeCheck = document.getElementById('autoTransposeCheck');
  const solveBtn = document.getElementById('solveBtn');
  const playBtn = document.getElementById('playBtn');
  const stopAudioBtn = document.getElementById('stopAudioBtn');
  const followPlaybackBtn = document.getElementById('followPlaybackBtn');
  const bpmSlider = document.getElementById('bpmSlider');
  const bpmLabel = document.getElementById('bpmLabel');

  const floridPresets = document.createElement('optgroup');
  floridPresets.label = 'Floride Melodien';
  floridPresets.append(new Option(FLORID_EXAMPLE.name, FLORID_EXAMPLE.id));
  const cantusPresets = document.createElement('optgroup');
  cantusPresets.label = 'Cantus firmi';
  for (const preset of PRESET_CANTUS_FIRMI) cantusPresets.append(new Option(preset.name, preset.id));
  presetSelect.append(floridPresets, cantusPresets);
  ensembleSelect.add(new Option('Individuell', ''));
  for (const preset of ENSEMBLE_PRESETS) ensembleSelect.add(new Option(preset.label, preset.id));
  ensembleSelect.value = ENSEMBLE_PRESETS[0].id;

  let textDirty = false;
  let melodyPlaying = false;
  const editor = initMelodyEditor(draft => {
    if (melodyPlaying) player.stop();
    const cantus = isWholeNoteCantus(draft);
    const rhythm = cantus ? 'Cantus firmus' : '4/4';
    melodySummary.textContent = draft.measures
      ? `${draft.measures} ${draft.measures === 1 ? 'Takt' : 'Takte'} · ${draft.notes.length} ${draft.notes.length === 1 ? 'Note' : 'Noten'} · ${rhythm}`
      : 'Leere Partitur · 4/4';
    document.getElementById('halfBarHarmonyOption').hidden = cantus || !draft.notes.length;
    melodyPlay.disabled = !draft.notes.length;
    presetSelect.value = '';
    if (!textDirty) {
      melodyInput.value = formatMelodyDraft(draft);
      textStatus.textContent = '';
    }
    importStatus.hidden = true;
  });

  function applyPreset(id) {
    const preset = id === FLORID_EXAMPLE.id ? FLORID_EXAMPLE : PRESET_CANTUS_FIRMI.find(item => item.id === id);
    if (!preset) return;
    textDirty = false;
    editor.load(preset.text ? parseMelodyDraft(preset.text) : draftFromPitches(preset.pitches));
    modeSelect.value = preset.suggestedMode ?? 'auto';
    tonicSelect.value = 'auto';
    presetSelect.value = id;
  }

  const voiceSetup = document.getElementById('voiceSetup');
  const voiceSelects = [0, 1, 2, 3].map(id => {
    const row = document.createElement('div');
    row.className = 'voice-row';
    row.innerHTML = `<div class="voice-heading"><label class="voice-name" for="voiceRole_${id}">${VOICE_NAMES_DE[id]}</label><span class="range-badge" id="voiceBadge_${id}"></span></div>`;
    const select = document.createElement('select');
    select.id = `voiceRole_${id}`;
    select.setAttribute('aria-describedby', `voiceBadge_${id}`);
    for (const [role, label] of Object.entries(VOICE_ROLES)) select.add(new Option(label, role));
    select.value = ENSEMBLE_PRESETS[0].roles[id];
    row.append(select);
    voiceSetup.append(row);
    return select;
  });
  let lastCantusVoice = 0;

  // Smart mutual-exclusion when user assigns 'cantus' to any of Soprano / Alto / Tenor / Bass!
  voiceSelects.forEach((sel, vId) => {
    sel.addEventListener('change', () => {
      const previousVoice = lastCantusVoice;
      if (sel.value === 'cantus') {
        voiceSelects.forEach((otherSel, oId) => {
          if (oId !== vId && otherSel.value === 'cantus') {
            otherSel.value = 'sp1';
          }
        });
        lastCantusVoice = vId;
      } else if (!voiceSelects.some(s => s.value === 'cantus')) {
        // Ensure at least one voice remains Cantus Firmus
        voiceSelects[lastCantusVoice].value = 'cantus';
      }
      ensembleSelect.value = '';
      if (previousVoice !== lastCantusVoice) editor.setVoice(lastCantusVoice);
      updateVoiceRangeHints();
    });
  });

  ensembleSelect.addEventListener('change', () => {
    const ep = ENSEMBLE_PRESETS.find(x => x.id === ensembleSelect.value);
    if (!ep) return;
    for (let v = 0; v < 4; v++) {
      voiceSelects[v].value = ep.roles[v];
      if (ep.roles[v] === 'cantus') lastCantusVoice = v;
    }
    editor.setVoice(lastCantusVoice);
    updateVoiceRangeHints();
  });

  presetSelect.addEventListener('change', () => applyPreset(presetSelect.value));

  function showText(open) {
    textPanel.hidden = !open;
    textToggle.setAttribute('aria-expanded', String(open));
    if (open) melodyInput.focus();
  }

  function applyText() {
    const draft = parseMelodyDraft(melodyInput.value);
    textDirty = false;
    editor.load(draft);
    textStatus.className = 'muted';
    textStatus.textContent = 'In die Partitur übernommen.';
  }

  textToggle.addEventListener('click', () => showText(textPanel.hidden));
  melodyInput.addEventListener('input', () => {
    textDirty = true;
    textStatus.className = 'muted';
    textStatus.textContent = 'Text geändert';
  });
  document.getElementById('melodyApplyText').addEventListener('click', () => {
    try { applyText(); } catch (error) {
      textStatus.className = 'status-error';
      textStatus.textContent = error.message;
    }
  });

  document.getElementById('melodyImport').addEventListener('click', () => melodyFile.click());
  melodyFile.addEventListener('change', async () => {
    const file = melodyFile.files?.[0];
    if (!file) return;
    try {
      const isMidi = /\.(?:mid|midi)$/i.test(file.name);
      const isAbc = /\.abc$/i.test(file.name);
      const contents = isMidi ? await file.arrayBuffer() : await file.text();
      if (melodyFile.files?.[0] !== file) return;
      const draft = isMidi ? draftFromPitches(parseMidiBufferCantus(contents))
        : isAbc ? draftFromPitches(parseABCCantus(contents)) : parseMelodyDraft(contents);
      textDirty = false;
      editor.load(draft);
      modeSelect.value = 'auto';
      tonicSelect.value = 'auto';
      importStatus.hidden = false;
      importStatus.className = 'editor-help muted';
      importStatus.textContent = isMidi || isAbc ? `${file.name} als Cantus firmus geladen.` : `${file.name} geladen.`;
    } catch (error) {
      importStatus.hidden = false;
      importStatus.className = 'editor-help status-error';
      importStatus.textContent = error.message;
    } finally {
      if (melodyFile.files?.[0] === file) melodyFile.value = '';
    }
  });

  melodyPlay.addEventListener('click', () => {
    if (melodyPlaying) { player.stop(); return; }
    const { measures, stepsPerQuarter, notes } = editor.draft;
    player.play({ totalSteps: measures * EDITOR_BAR, stepsPerQuarter, activeVoiceIds: [lastCantusVoice],
      voices: { [lastCantusVoice]: { role: 'melody', notes } } }, Number(bpmSlider.value), {
      onStepChange: step => {
        editor.setPlayback(step);
        if (step < 0) {
          melodyPlaying = false;
          melodyPlay.textContent = '▷ Melodie anhören';
        }
      },
    });
    melodyPlaying = true;
    melodyPlay.textContent = '■ Melodie stoppen';
    playBtn.disabled = !lastResult;
    stopAudioBtn.disabled = true;
  });

  bpmSlider.addEventListener('input', () => {
    bpmLabel.textContent = `${bpmSlider.value} BPM`;
  });

  playBtn.addEventListener('click', () => {
    if (!lastResult) return;
    playBtn.disabled = true;
    stopAudioBtn.disabled = false;
    player.play(lastResult.piece, parseInt(bpmSlider.value, 10), {
      mutedVoices,
      onStepChange: (step) => {
        lastPlaybackStep = step;
        scoreView?.setPlayback(step, followPlayback);
      },
      onEnded: () => {
        playBtn.disabled = false;
        stopAudioBtn.disabled = true;
      },
    });
  });

  stopAudioBtn.addEventListener('click', () => {
    player.stop();
    playBtn.disabled = false;
    stopAudioBtn.disabled = true;
  });

  followPlaybackBtn.addEventListener('click', () => {
    followPlayback = !followPlayback;
    followPlaybackBtn.setAttribute('aria-pressed', String(followPlayback));
    if (followPlayback) scoreView?.setPlayback(lastPlaybackStep, true);
  });

  document.getElementById('dlSatbBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(lastResult.xmlSatb, 'counterpoint_satb.musicxml', 'application/vnd.recordare.musicxml+xml');
  });
  document.getElementById('dlPianoBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(lastResult.xmlPiano, 'counterpoint_piano.musicxml', 'application/vnd.recordare.musicxml+xml');
  });
  document.getElementById('dlMidiBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(lastResult.midiBytes, 'counterpoint.mid', 'audio/midi');
  });

  solveBtn.addEventListener('click', async () => {
    if (isSolving) {
      cancelSolve();
      return;
    }

    let input;
    try {
      if (textDirty) applyText();
      input = makeMelodyInput(editor.draft, halfBarHarmony.checked);
    } catch (err) {
      if (textDirty) {
        showText(true);
        textStatus.className = 'status-error';
        textStatus.textContent = err.message;
      }
      setStatus(err.message, 'error');
      return;
    }

    const voiceRoles = {};
    for (let v = 0; v < 4; v++) voiceRoles[v] = voiceSelects[v].value;
    const activeCount = Object.values(voiceRoles).filter(r => r !== 'off').length;
    if (activeCount < 2) {
      setStatus('Aktiviere mindestens eine Begleitstimme.', 'error');
      return;
    }

    player.stop();
    playBtn.disabled = !lastResult;
    stopAudioBtn.disabled = true;
    const payload = {
      ...input,
      voiceRoles,
      mode: modeSelect.value,
      tonic: tonicSelect.value === 'auto' ? 'auto' : parseInt(tonicSelect.value, 10),
      autoTransposeCf: autoTransposeCheck.checked,
      effort: effortSelect.value,
      bpm: parseInt(bpmSlider.value, 10),
    };

    startSolve(payload);
  });

  // Initial setup
  for (const id of ['badgeRed', 'badgeYellow', 'badgeGreen']) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.addEventListener('click', () => {
      const sev = btn.dataset.sev;
      if (visibleSeverities.has(sev)) visibleSeverities.delete(sev);
      else visibleSeverities.add(sev);
      btn.setAttribute('aria-pressed', String(visibleSeverities.has(sev)));
      if (lastResult) renderViolationTable(lastResult.piece, lastResult.validation);
    });
  }
  applyPreset(FLORID_EXAMPLE.id);
  updateVoiceRangeHints();
  const scoreContainer = document.getElementById('scoreContainer');
  let scoreWidth;
  new ResizeObserver(() => {
    if (!lastResult || !scoreContainer.clientWidth || scoreWidth === scoreContainer.clientWidth) return;
    scoreWidth = scoreContainer.clientWidth;
    updateScore();
  }).observe(scoreContainer);
}

function updateVoiceRangeHints() {
  const dummy = buildKeyContext(0, 'major');
  for (let v = 0; v < 4; v++) {
    const selection = document.getElementById(`voiceRole_${v}`);
    const badge = document.getElementById(`voiceBadge_${v}`);
    const range = VOCAL_RANGES[v];
    const fixed = selection.value === 'cantus';
    selection.closest('.voice-row').dataset.fixed = String(fixed);
    badge.textContent = `${pitchName(range.min, dummy)}–${pitchName(range.max, dummy)}`;
    badge.className = fixed ? 'range-badge cf-active' : 'range-badge';
  }
}

function startSolve(payload) {
  isSolving = true;
  cancelMainThread = false;
  currentRunId++;
  const runId = currentRunId;

  const solveBtn = document.getElementById('solveBtn');
  solveBtn.textContent = 'Abbrechen';
  solveBtn.classList.add('btn-cancel');
  setProgress(5, 'Starte Kontrapunkt-Solver …');

  payload.livePreview = Boolean(worker && document.getElementById('livePreviewCheck').checked);
  updatePreviewControl();
  if (payload.livePreview) {
    document.getElementById('searchPreview').hidden = false;
    document.getElementById('searchPreviewCaption').textContent = 'Warte auf den ersten Zwischenstand …';
    setResultVisible(false);
  }

  if (worker) {
    const activeWorker = worker;
    activeWorker.onerror = () => {
      if (worker !== activeWorker) return;
      activeWorker.terminate();
      worker = null;
      clearSearchPreview();
      updatePreviewControl();
      if (isSolving && runId === currentRunId) runOnMainThread(runId, payload);
    };
    worker.postMessage({ type: 'solve', runId, payload });
  } else {
    // Fallback async execution on main thread (e.g. strict file:// browser policies)
    runOnMainThread(runId, payload);
  }
}

function cancelSolve() {
  cancelMainThread = true;
  currentRunId++;
  if (worker) {
    worker.terminate();
    worker = null;
    initWorker();
  }
  finishSolvingUI();
  setStatus('Berechnung vom Benutzer abgebrochen.', 'warn');
}

async function runOnMainThread(runId, payload) {
  try {
    const result = await solveCounterpoint({
      ...payload,
      shouldCancel: () => cancelMainThread || runId !== currentRunId,
      onProgress: (info) => {
        if (runId === currentRunId) setProgress(info.percent, info.message);
      },
    });
    if (runId !== currentRunId) return;

    const nctByVoice = {};
    for (const [vId, arr] of result.validation.nctMap.entries()) nctByVoice[vId] = arr;

    const data = {
      piece: {
        ...result.piece,
        harmonies: result.piece.harmonies.map(h => ({
          index: h.index,
          startStep: h.startStep,
          endStep: h.endStep,
          label: h.chord.label,
        })),
        keyCtx: result.keyCtx,
      },
      validation: {
        ...result.validation,
        nctByVoice,
      },
      cantusTranspositionSemitones: result.cantusTranspositionSemitones,
      fallbackTier: result.fallbackTier || 'strict',
      musicalityPenalty: result.musicalityPenalty ?? 0,
      elapsedMs: result.elapsedMs,
      xmlSatb: exportMusicXML(result.piece, 'satb'),
      xmlPiano: exportMusicXML(result.piece, 'piano'),
      midiBytes: exportMidiBytes(result.piece, payload.bpm || 96),
    };
    presentResult(data);
  } catch (err) {
    if (runId === currentRunId) {
      finishSolvingUI();
      setStatus(`Fehler: ${err.message}`, 'error');
    }
  }
}

function handleWorkerMessage(event) {
  const msg = event.data || {};
  if (!isSolving || msg.runId !== currentRunId) return;

  if (msg.type === 'progress') {
    setProgress(msg.info.percent, msg.info.message);
  } else if (msg.type === 'preview') {
    queueSearchPreview(msg.frame);
  } else if (msg.type === 'result') {
    presentResult(msg.data);
  } else if (msg.type === 'error') {
    finishSolvingUI();
    setStatus(`Solver-Hinweis: ${msg.error}`, 'error');
  }
}

function finishSolvingUI() {
  isSolving = false;
  clearSearchPreview();
  updatePreviewControl();
  const solveBtn = document.getElementById('solveBtn');
  solveBtn.textContent = 'Kontrapunkt berechnen';
  solveBtn.classList.remove('btn-cancel');
  document.getElementById('progressWrap').hidden = true;
}

function updatePreviewControl() {
  document.getElementById('livePreviewCheck').disabled = !worker || isSolving;
  document.getElementById('livePreviewOption').title = worker ? '' : 'Die Vorschau benötigt einen Browser-Worker.';
}

function setResultVisible(visible) {
  document.getElementById('resultSection').hidden = !visible;
  document.getElementById('resultJump').hidden = !visible;
}

function clearSearchPreview() {
  const section = document.getElementById('searchPreview');
  if (section.hidden) return;
  cancelAnimationFrame(previewAnimation);
  previewAnimation = 0;
  pendingPreview = null;
  previewSystems = [];
  section.hidden = true;
  const score = document.getElementById('searchPreviewScore');
  score.hidden = true;
  score.replaceChildren();
  setResultVisible(Boolean(lastResult));
}

function queueSearchPreview(frame) {
  if (document.getElementById('searchPreview').hidden) return;
  pendingPreview = frame;
  if (previewAnimation) return;
  previewAnimation = requestAnimationFrame(() => {
    previewAnimation = 0;
    const { piece, phase, outcome, focus } = pendingPreview;
    const phases = { skeleton: 'Harmoniegerüst', florid: 'Ausarbeitung der Gegenstimmen', lns: 'Feinpolitur' };
    const outcomes = { searching: 'Zwischenstand', discarded: 'Variante verworfen', accepted: 'Verbesserung übernommen' };
    const first = focus[0] + 1;
    const last = focus[1] + 1;
    const position = first === last ? `Takt ${first}` : `Takte ${first}–${last}`;
    document.getElementById('searchPreviewCaption').textContent = `${phases[phase]} · ${outcomes[outcome]} · ${position}`;
    const score = document.getElementById('searchPreviewScore');
    score.hidden = false;
    previewSystems = renderScore(score, piece, null, null, { focus, outcome, systems: previewSystems });
    pendingPreview = null;
  });
}

function setProgress(percent, text) {
  const bar = document.getElementById('progressBarFill');
  const box = document.getElementById('progressWrap');
  box.hidden = false;
  bar.style.width = `${Math.max(4, Math.min(100, percent))}%`;
  setStatus(text, 'info');
}

function setStatus(text, kind = 'info') {
  const statusEl = document.getElementById('statusBanner');
  statusEl.hidden = false;
  statusEl.textContent = text;
  statusEl.className = `status-banner status-${kind}`;
}

const issueRows = new Map();

function selectIssue(issue, scrollTable = false) {
  focusedIssue = issue;
  scoreView?.showIssue(issue);
  for (const [v, row] of issueRows.entries()) {
    const active = v === issue;
    row.classList.toggle('rule-row-active', active);
    if (active && scrollTable) row.scrollIntoView({ block: 'nearest' });
  }
}

function updateScore() {
  const { piece, validation } = lastResult;
  scoreView = renderScore(document.getElementById('scoreContainer'), piece, validation, issue => selectIssue(issue, true));
  scoreView.setPlayback(lastPlaybackStep, followPlayback);
  scoreView.showIssue(focusedIssue, false);
}

function presentResult(data) {
  finishSolvingUI();
  player.stop();
  lastResult = data;
  focusedIssue = null;
  mutedVoices.clear();

  const { piece, validation, cantusTranspositionSemitones, elapsedMs, fallbackTier } = data;
  const florid = piece.activeVoiceIds.some(id => piece.voices[id].role === 'sp5');
  const melody = piece.activeVoiceIds.some(id => piece.voices[id].role === 'melody');
  const shiftTxt = cantusTranspositionSemitones !== 0
    ? ` · ${melody ? 'Melodie' : 'Cantus'} ${cantusTranspositionSemitones > 0 ? '+' : '−'}${Math.abs(cantusTranspositionSemitones)} Halbtöne`
    : '';

  let summary;
  let bannerKind;
  if (validation.redCount > 0) {
    const conflicts = `${validation.redCount} Regelkonflikt${validation.redCount === 1 ? '' : 'e'}`;
    if (fallbackTier === 'best_effort') {
      summary = florid ? `Spezies 5 · Suche ohne 0-Rot-Ergebnis · ${conflicts}` : `Bestmöglicher Kontrapunkt (streng 0-Rot nicht lösbar: ${conflicts})`;
    } else {
      summary = `Ergebnis mit ${validation.redCount} Regelverst${validation.redCount === 1 ? 'oß' : 'ößen'}`;
    }
    bannerKind = 'warn';
  } else if (validation.yellowCount > 0) {
    summary = fallbackTier === 'expanded'
      ? `0 harte Verstöße · ${validation.yellowCount} ${validation.yellowCount === 1 ? 'gelbe Regelwarnung' : 'gelbe Regelwarnungen'}, ${validation.greenCount} Stil · erweiterter Suchraum`
      : `0 harte Verstöße · ${validation.yellowCount} ${validation.yellowCount === 1 ? 'gelbe Regelwarnung' : 'gelbe Regelwarnungen'}, ${validation.greenCount} ${validation.greenCount === 1 ? 'Stilhinweis' : 'Stilhinweise'}`;
    bannerKind = 'warn';
  } else if (validation.greenCount > 0) {
    summary = fallbackTier === 'expanded'
      ? `Ergebnis ohne Regelverstöße & Ausnahmefälle (${validation.greenCount} ${validation.greenCount === 1 ? 'Stilhinweis' : 'Stilhinweise'} · erweiterter Suchraum)`
      : `Ergebnis ohne Regelverstöße & Ausnahmefälle (${validation.greenCount} ${validation.greenCount === 1 ? 'Stilhinweis' : 'Stilhinweise'})`;
    bannerKind = 'success';
  } else {
    summary = fallbackTier === 'expanded'
      ? 'Makelloses Ergebnis: 0 Rot, 0 Gelb, 0 Grün (erweiterter Suchraum)'
      : 'Makelloses Ergebnis: 0 Rot, 0 Gelb, 0 Grün';
    bannerKind = 'success';
  }
  const exceptions = validation.styleExceptions ?? [];
  const inputWarnings = validation.inputWarnings ?? [];
  if (exceptions.length) {
    summary = `Freier Harmonierhythmus · ${exceptions.length} ${exceptions.length === 1 ? 'zusätzlicher Harmoniewechsel' : 'zusätzliche Harmoniewechsel'} · Rot ${validation.redCount} · Gelb ${validation.yellowCount}`;
    bannerKind = 'warn';
  } else if (inputWarnings.length && !validation.redCount) {
    summary = `Begleitung · Rot 0 · Gelb ${validation.yellowCount} · ${inputWarnings.length} ${inputWarnings.length === 1 ? 'Hinweis' : 'Hinweise'} zur Vorgabe`;
    bannerKind = 'warn';
  }
  setStatus(`${summary} · ${(elapsedMs / 1000).toFixed(2)} s`, bannerKind);

  setResultVisible(true);
  document.getElementById('resultKey').textContent = `${piece.keyCtx.labelDe}${shiftTxt}`;
  document.getElementById('playBtn').disabled = false;
  document.getElementById('stopAudioBtn').disabled = true;

  const muteBar = document.getElementById('voiceMuteBar');
  muteBar.replaceChildren();
  for (const vId of piece.activeVoiceIds) {
    const role = piece.voices[vId].role;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'btn-sm voice-chip';
    chip.textContent = `${VOICE_NAMES_DE[vId]} · ${role === 'cantus' ? 'Cantus' : role === 'melody' ? 'Vorgabe' : `Spezies ${role.slice(2)}`}`;
    chip.setAttribute('aria-pressed', 'true');
    chip.addEventListener('click', () => {
      if (mutedVoices.has(vId)) {
        mutedVoices.delete(vId);
        chip.classList.remove('muted');
      } else {
        mutedVoices.add(vId);
        chip.classList.add('muted');
      }
      chip.setAttribute('aria-pressed', String(!mutedVoices.has(vId)));
    });
    muteBar.appendChild(chip);
  }

  updateScore();

  document.getElementById('badgeRed').textContent = `${validation.redCount} ${validation.redCount === 1 ? 'Regelverstoß' : 'Regelverstöße'}`;
  document.getElementById('badgeYellow').textContent = `${validation.yellowCount} ${validation.yellowCount === 1 ? 'Warnung (Gelb)' : 'Warnungen (Gelb)'}`;
  document.getElementById('badgeGreen').textContent = `${validation.greenCount} ${validation.greenCount === 1 ? 'Stilhinweis' : 'Stilhinweise'}`;

  visibleSeverities.clear();
  visibleSeverities.add('red');
  visibleSeverities.add('yellow');
  visibleSeverities.add('green');
  for (const id of ['badgeRed', 'badgeYellow', 'badgeGreen']) {
    document.getElementById(id)?.setAttribute('aria-pressed', 'true');
  }
  renderViolationTable(piece, validation);
  renderMelodyWarnings(validation);
}

function renderMelodyWarnings({ inputWarnings = [], styleExceptions = [] }) {
  const warnings = [...inputWarnings, ...styleExceptions];
  document.getElementById('melodyWarnings').hidden = warnings.length === 0;
  document.getElementById('melodyWarningSummary').textContent = `${warnings.length} ${warnings.length === 1 ? 'Hinweis' : 'Hinweise'} zur Vorgabe oder Harmonisierung`;
  document.getElementById('melodyWarningList').replaceChildren(...warnings.map(warning => {
    const item = document.createElement('li');
    item.textContent = `${warning.location} · ${warning.detail}`;
    return item;
  }));
}

function formatViolationVoices(voices = []) {
  if (!voices || voices.length === 0) return 'Satz / Harmonie';
  return voices.map(id => VOICE_NAMES_DE[id] || `V${id}`).join(' / ');
}

function renderViolationTable(piece, validation) {
  const tbody = document.getElementById('violationTableBody');
  tbody.replaceChildren();
  issueRows.clear();
  const visible = validation.violations.filter(v => visibleSeverities.has(v.severity));
  if (validation.violations.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="5" class="rule-empty">Keine Regelhinweise – alle Artinfuser-Kriterien (§§1–71) erfüllt.</td>';
    tbody.appendChild(tr);
  } else if (visible.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="5" class="muted">Keine Einträge für den aktiven Stufenfilter.</td>';
    tbody.appendChild(tr);
  } else {
    const sorted = [...visible].sort((a, b) => SEVERITIES[a.severity].order - SEVERITIES[b.severity].order || (a.step ?? 0) - (b.step ?? 0));
    for (const v of sorted) {
      const row = tbody.insertRow();
      issueRows.set(v, row);
      const tag = document.createElement('span');
      tag.className = `sev-tag severity-${v.severity}`;
      tag.textContent = SEVERITIES[v.severity].label;
      row.insertCell().append(tag);
      row.insertCell().textContent = v.sec;
      const voicesCell = row.insertCell();
      voicesCell.className = 'rule-voices';
      voicesCell.textContent = formatViolationVoices(v.voices);
      const location = row.insertCell();
      if (v.step != null && v.step >= 0 && v.step < piece.totalSteps) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'rule-position';
        jump.textContent = v.location;
        jump.addEventListener('click', () => selectIssue(v, false));
        location.append(jump);
      } else {
        location.textContent = v.location;
      }
      const diagCell = row.insertCell();
      if (v.title) {
        const titleEl = document.createElement('span');
        titleEl.className = 'rule-title';
        titleEl.textContent = v.title;
        diagCell.append(titleEl);
      }
      const detailEl = document.createElement('span');
      detailEl.className = 'rule-detail';
      detailEl.textContent = v.detail;
      diagCell.append(detailEl);
    }
  }
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

