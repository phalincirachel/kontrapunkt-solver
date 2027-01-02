/**
 * Main Browser UI Controller for the Artinfuser Mixed Species Counterpoint Generator
 * Supports GitHub Pages (ES Module Worker) AND local standalone file:// execution.
 */
import { barLabel, timeBounds } from '../theory/meter.js';
import { fitMelodyToVoiceRange } from '../theory/score.js';
import { buildVocalRange, VOCAL_RANGES, VOICE_IDS, VOICE_NAMES } from '../theory/constants.js';
import { entryLocks } from '../theory/soggetto.js';
import { buildKeyContext, detectKey, detectKeyFromMelody, mod12, spellPitch } from '../theory/key.js';
import {
  PRESET_CANTUS_FIRMI,
  PRESET_MELODIES,
  PRESET_SOGGETTI,
} from '../io/parsers.js';
import { initPaneLayout } from './paneLayout.js';
import { initLegalDialog } from './legalDialog.js';
import { action, uiText } from './dom.js';
import { CLEFS } from './notation.js';
import { exportMidiBytes, exportMusicXML } from '../io/musicxml.js';
import { CounterpointAudioPlayer } from './audioPlayer.js';
import {
  EFFORT_LABELS,
  ENSEMBLE_PRESET_LABELS,
  MODE_LABELS,
  PRESET_LABELS,
  TONIC_NAMES,
  VOICE_ROLE_LABELS,
  voiceRoleLabel,
  formatSpelling,
  getLang,
  onLangChange,
  severityInfo,
  t,
  toggleLang,
  translateDiagnosticDetail,
  voiceName,
} from './i18n.js';
import { initMelodyEditor } from './melodyEditor.js';
import { adaptedVocalRanges, detectAutoPickup, draftFromPitches, EDITOR_QUARTER, formatMelodyDraft, isWholeNoteCantus, makeMelodyInput, melodyPlaybackPiece, parseMelodyDraft } from './melodyDraft.js';

// The score side (validator, rule menu, engraving, score editor) is larger than everything the two
// input panels need. It is fetched once cantus and ensemble are on screen.
let evaluateProfile, checkedResult, sketchScore, assertLocks, initRuleMenu, initResultEditor, renderScore,
  renderReview, renderAssignments, openChordDialog, comparisonWindow, scoreStep, renderComparison, issueWindow,
  issueText, issuePosition, closeIssuePopup;
async function loadScoreSide() {
  const [profile, checked, locks, rules, controls, resultEdit, diagnostics, renderer] = await Promise.all([
    import('../validator/ruleProfile.js'), import('../theory/checkedScore.js'), import('../theory/locks.js'),
    import('./ruleMenu.js'), import('./scoreControls.js'), import('./resultEditor.js'),
    import('./diagnostics.js'), import('./scoreRenderer.js'),
  ]);
  ({ evaluateProfile } = profile);
  ({ checkedResult, sketchScore } = checked);
  ({ assertLocks } = locks);
  ({ initRuleMenu } = rules);
  ({ renderReview, renderAssignments, openChordDialog, comparisonWindow, scoreStep, renderComparison, issueWindow } = controls);
  ({ initResultEditor } = resultEdit);
  ({ issueText, issuePosition, closeIssuePopup } = diagnostics);
  ({ renderScore } = renderer);
}

export const ENSEMBLE_PRESETS = [
  { id: '4v_s_cf_melange',  label: '4 Stimmen · Cantus im Sopran', roles: { 0: 'cantus', 4: 'off', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { id: '4v_s_chorale',     label: '4 Stimmen · Choralbegleitung (Halbe)', roles: { 0: 'cantus', 4: 'off', 1: 'sp2', 2: 'sp2', 3: 'sp2' } },
  { id: '4v_s_iso',         label: '4 Stimmen · Isorhythmisch (wie Cantus)', roles: { 0: 'cantus', 4: 'off', 1: 'iso', 2: 'iso', 3: 'iso' } },
  { id: '4v_s_cf_sp4',      label: '4 Stimmen · mit Vorhalten', roles: { 0: 'cantus', 4: 'off', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { id: '4v_b_cf_melange',  label: '4 Stimmen · Cantus im Bass', roles: { 0: 'sp3', 4: 'off', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { id: '4v_t_cf_melange',  label: '4 Stimmen · Cantus im Tenor', roles: { 0: 'sp3', 4: 'off', 1: 'sp2', 2: 'cantus', 3: 'sp1' } },
  { id: '4v_a_cf_melange',  label: '4 Stimmen · Cantus im Alt', roles: { 0: 'sp4', 4: 'off', 1: 'cantus', 2: 'sp3', 3: 'sp1' } },
  { id: '3v_melange',       label: '3 Stimmen · Cantus im Bass', roles: { 0: 'sp3', 4: 'off', 1: 'off', 2: 'sp2', 3: 'cantus' } },
  { id: '2v_sp3',           label: '2 Stimmen · Spezies 3', roles: { 0: 'sp3', 4: 'off', 1: 'off', 2: 'off', 3: 'cantus' } },
  { id: '2v_sp4',           label: '2 Stimmen · Spezies 4', roles: { 0: 'sp4', 4: 'off', 1: 'off', 2: 'cantus', 3: 'off' } },
  { id: '2v_sp5',           label: '2 Stimmen · Spezies 5 · Florid', roles: { 0: 'sp5', 4: 'off', 1: 'off', 2: 'off', 3: 'cantus' } },
  { id: '2v_iso',           label: '2 Stimmen · Isorhythmisch (wie Cantus)', roles: { 0: 'cantus', 4: 'off', 1: 'iso', 2: 'off', 3: 'off' } },
  { id: '5v_grand_melange', label: '5 Stimmen · Großer Satz (SSATB)', roles: { 0: 'cantus', 4: 'sp2', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { id: '5v_florid',        label: '5 Stimmen · Florid (SSATB)', roles: { 0: 'cantus', 4: 'sp2', 1: 'sp5', 2: 'sp3', 3: 'sp1' } },
];

const OFFERED_MELODIES = PRESET_MELODIES.filter(preset => !preset.disabled);
const VOICE_ROLE_KEYS = ['cantus', 'sp1', 'sp2', 'sp3', 'sp4', 'sp5', 'imitation', 'iso', 'off'];

const player = new CounterpointAudioPlayer();
let worker = null;
let workerFailed = false;
let currentRunId = 0;
let isSolving = false;
let cancelMainThread = false;
let lastResult = null;
let comparison = null;
let activeSearch = null;
let playReview = null;
let lastAdaptedRanges = VOCAL_RANGES;
const customVocalRanges = {};
let openRangeVoiceId = null;
let scoreView;
let resultEditor = null;
let importedPolyphonyTracks = null;
let lastPlaybackStep = -1;
let followCamera = true;
let playbackActive = false;
let lastPreviewFrame = null;
let scoreWidth;
// Rebuilds the untouched score below the input; assigned once the app is running.
let refreshSketch = () => {};
let scoreReady = Promise.resolve();
let focusedIssue = null;
let ruleMenu, showReference = false;
let pendingPreview = null;
let previewAnimation = 0;
let previewSystems = [];
let melodyPlayingState = false;
const mutedVoices = new Set();
const soloVoices = new Set();
const voiceVolumes = new Map();
const visibleSeverities = new Set(['red', 'yellow', 'green', 'strict']);

const TRANSPORT_ICONS = Object.freeze({
  playOutline: '<svg class="btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4.2 2.8v10.4L12.8 8Z"/></svg>',
  play: '<svg class="btn-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M4 2.8v10.4L13 8Z"/></svg>',
  pause: '<svg class="btn-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><rect x="3.5" y="2.8" width="3.2" height="10.4" rx="0.6"/><rect x="9.3" y="2.8" width="3.2" height="10.4" rx="0.6"/></svg>',
  stop: '<svg class="btn-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><rect x="3.4" y="3.4" width="9.2" height="9.2" rx="1"/></svg>',
});

function setTransportButton(btn, iconKey, label) {
  if (!btn) return;
  btn.innerHTML = `${TRANSPORT_ICONS[iconKey] || ''}<span class="btn-label"></span>`;
  btn.querySelector('.btn-label').textContent = label;
}

const SOLVE_TOAST_MS = 10000;
const SOLVE_TOAST_RESUME_MS = 3500;
let solveToastTimer = 0;
let solveToastPaused = false;

function localizeSolveToast() {
  const title = document.getElementById('solveToastTitle');
  const text = document.getElementById('solveToastText');
  const close = document.getElementById('solveToastClose');
  if (title) title.textContent = uiText('Kontrapunkt erstellt', 'Counterpoint created');
  if (text) text.textContent = uiText(
    'Wenn dir das Ergebnis gefällt, gib mir gerne einen Kaffee aus.',
    'If you enjoy the result, feel free to buy me a coffee.');
  if (close) {
    const lbl = uiText('Hinweis schließen', 'Dismiss notice');
    close.setAttribute('aria-label', lbl);
    close.setAttribute('title', lbl);
  }
}

function hideSolveToast() {
  clearTimeout(solveToastTimer);
  solveToastTimer = 0;
  solveToastPaused = false;
  const toast = document.getElementById('solveToast');
  if (toast) toast.hidden = true;
}

function scheduleSolveToastHide(delayMs = SOLVE_TOAST_MS) {
  clearTimeout(solveToastTimer);
  if (solveToastPaused) return;
  solveToastTimer = setTimeout(hideSolveToast, delayMs);
}

function showSolveToast() {
  const toast = document.getElementById('solveToast');
  if (!toast) return;
  localizeSolveToast();
  clearTimeout(solveToastTimer);
  solveToastPaused = false;
  const camera = document.getElementById('cameraBtn');
  toast.dataset.aboveCamera = String(Boolean(camera && !camera.hidden));
  // Retrigger subtle entrance animation cleanly when shown back-to-back.
  if (!toast.hidden) {
    toast.hidden = true;
    void toast.offsetWidth;
  }
  toast.hidden = false;
  scheduleSolveToastHide(SOLVE_TOAST_MS);
}

let poolWorkers = [];

function canUseWorker() {
  return !workerFailed && typeof Worker !== 'undefined' &&
    (typeof window.__getSolverWorkerUrl === 'function' || location.protocol !== 'file:');
}

function spawnSolverWorker() {
  if (window.__getSolverWorkerUrl) {
    return new Worker(window.__getSolverWorkerUrl());
  }
  if (location.protocol !== 'file:') {
    return new Worker(new URL('../worker/solver.worker.js', import.meta.url), { type: 'module' });
  }
  return null;
}

function terminateWorkers() {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const helper of poolWorkers) helper.terminate();
  poolWorkers = [];
}

function initWorker() {
  if (worker || !canUseWorker()) return;
  try {
    worker = spawnSolverWorker();
    if (worker) {
      worker.onmessage = handleWorkerMessage;
      worker.onerror = () => { // before any search; startSolve() has its own answer
        workerFailed = true;
        terminateWorkers();
        updatePreviewControl();
      };
      // Attach a MessageChannel-based helper pool for multi-core Stage 2 & Fixed-Melody parallelism.
      // Under a difficult song every helper may need up to half a gigabyte. Browsers that do not tell get all six.
      const room = navigator.deviceMemory ? navigator.deviceMemory - 1 : 6;
      const poolSize = Math.min(Math.max(0, (navigator.hardwareConcurrency || 4) - 1), Math.max(0, Math.floor(room)), 6);
      if (poolSize >= 2 && typeof MessageChannel !== 'undefined') {
        try {
          const ports = [];
          for (let i = 0; i < poolSize; i++) {
            const helper = spawnSolverWorker();
            if (!helper) break;
            const ch = new MessageChannel();
            helper.postMessage({ type: 'attachHelper', port: ch.port2 }, [ch.port2]);
            poolWorkers.push(helper);
            ports.push(ch.port1);
          }
          if (ports.length >= 2) {
            worker.postMessage({ type: 'attachPool', ports }, ports);
          } else {
            for (const helper of poolWorkers) helper.terminate();
            poolWorkers = [];
          }
        } catch {
          for (const helper of poolWorkers) helper.terminate();
          poolWorkers = [];
        }
      }
    }
  } catch {
    workerFailed = true;
    terminateWorkers();
  }
}

/** Starts the search workers while nobody needs them, so that no search has to wait for that. */
function prepareWorkers() {
  const whenIdle = window.requestIdleCallback ?? (run => setTimeout(run, 200));
  whenIdle(initWorker, { timeout: 1500 });
}

export function initApp() {
  const refreshProfile = () => {
    focusedIssue = null;
    if (lastResult) refreshLocalizedResult(lastResult);
  };
  const paneLayout = initPaneLayout({
    onResize() {
      const pop = document.getElementById('mixerPopover');
      if (pop && !pop.hidden) positionMixerPopover(pop);
    },
  });
  const legalDialog = initLegalDialog();
  const startRuleMenu = () => {
    ruleMenu = initRuleMenu(()=>{
      if (isSolving) cancelSolve();
      clearComparison();
      showReference=false;
      refreshProfile();
    },triggerDownload,()=>lastResult?.reference);
    ruleMenu.localize();
  };
  document.getElementById('referenceBtn').onclick = () => {
    if (Object.keys(ruleMenu.current()).length) { showReference=!showReference; refreshProfile(); }
    else ruleMenu.open();
  };
  updatePreviewControl();

  const presetSelect = document.getElementById('cfPresetSelect');
  const ensembleSelect = document.getElementById('ensemblePresetSelect');
  const melodyInput = document.getElementById('melodyTextInput');
  const melodyFile = document.getElementById('melodyFileInput');
  const melodyPlay = document.getElementById('melodyPlay');
  const importStatus = document.getElementById('melodyImportStatus');
  const textPanel = document.getElementById('melodyTextPanel');
  const textToggle = document.getElementById('melodyTextToggle');
  const textStatus = document.getElementById('melodyTextStatus');
  const halfBarHarmony = document.getElementById('halfBarHarmonyCheck');
  const modeSelect = document.getElementById('modeSelect');
  const tonicSelect = document.getElementById('tonicSelect');
  const tonicTransposeBtn = document.getElementById('tonicTransposeBtn');
  const meterSelect = document.getElementById('meterSelect');
  const melodyTransposeDown = document.getElementById('melodyTransposeDown');
  const melodyTransposeUp = document.getElementById('melodyTransposeUp');
  const effortSelect = document.getElementById('effortSelect');
  const autoTransposeCheck = document.getElementById('autoTransposeCheck');
  const internalRestsCheck = document.getElementById('internalRestsCheck');
  const musicaFictaCheck = document.getElementById('musicaFictaCheck');
  const solveBtn = document.getElementById('solveBtn');
  const playBtn = document.getElementById('playBtn');
  const pauseAudioBtn = document.getElementById('pauseAudioBtn');
  const stopAudioBtn = document.getElementById('stopAudioBtn');
  const mixerBtn = document.getElementById('mixerBtn');
  const mixerPopover = document.getElementById('mixerPopover');
  const bpmSlider = document.getElementById('bpmSlider');
  const bpmLabel = document.getElementById('bpmLabel');
  const langToggleBtn = document.getElementById('langToggleBtn');
  const importVoiceSwitch = document.getElementById('importVoiceSwitch');
  const importVoiceSelect = document.getElementById('importVoiceSelect');

  const floridPresets = document.createElement('optgroup');
  floridPresets.label = t('presetGroupMelodies');
  for (const preset of OFFERED_MELODIES) {
    floridPresets.append(new Option(PRESET_LABELS[preset.id]?.[getLang()] || preset.name, preset.id));
  }
  const cantusPresets = document.createElement('optgroup');
  cantusPresets.label = t('presetGroupCantus');
  for (const preset of PRESET_CANTUS_FIRMI) {
    cantusPresets.append(new Option(PRESET_LABELS[preset.id]?.[getLang()] || preset.name, preset.id));
  }
  const soggettoPresets = document.createElement('optgroup');
  soggettoPresets.label = t('presetGroupSoggetti');
  for (const preset of PRESET_SOGGETTI) soggettoPresets.append(new Option(PRESET_LABELS[preset.id]?.[getLang()] || preset.name, preset.id));
  presetSelect.append(cantusPresets, floridPresets, soggettoPresets);
  ensembleSelect.add(new Option(t('ensembleCustom'), ''));
  for (const preset of ENSEMBLE_PRESETS) {
    ensembleSelect.add(new Option(ENSEMBLE_PRESET_LABELS[preset.id]?.[getLang()] || preset.label, preset.id));
  }
  ensembleSelect.value = ENSEMBLE_PRESETS[0].id;

  let textDirty = false;
  let lastCantusVoice = 0;

  function resolvePreviewKeyCtx(draft) {
    if (!draft?.notes?.length) return null;
    const mode = modeSelect.value;
    const tonic = tonicSelect.value === 'auto' ? 'auto' : parseInt(tonicSelect.value, 10);
    const musicaFicta = musicaFictaCheck ? musicaFictaCheck.checked : true;
    if (isWholeNoteCantus(draft)) {
      return detectKey(draft.notes.map(note => note.pitch), mode, tonic, { musicaFicta });
    }
    return detectKeyFromMelody(draft.notes, draft.measures, EDITOR_QUARTER, mode, tonic, draft.meter || '4/4', { musicaFicta });
  }

  const computeAdaptedVocalRanges = (draft, cantusId) => adaptedVocalRanges(draft?.notes, cantusId, customVocalRanges, autoTransposeCheck.checked);

  const syncEditorContext = (draft) => {
    const meterId = draft.meter || '4/4';
    meterSelect.value = meterId;
    updateVoiceRoleLabels(meterId);
    const keyCtx = resolvePreviewKeyCtx(draft);
    const adaptedRanges = computeAdaptedVocalRanges(draft, lastCantusVoice);
    lastAdaptedRanges = adaptedRanges || VOCAL_RANGES;
    editor.setContext(keyCtx, lastAdaptedRanges);
    tonicTransposeBtn.disabled = tonicSelect.value === 'auto' || !draft.notes.length;
    melodyTransposeDown.disabled = !draft.notes.length;
    melodyTransposeUp.disabled = !draft.notes.length;
    updateVoiceRangeHints(lastAdaptedRanges);
    refreshSketch();
  };

  const editor = initMelodyEditor(draft => {
    if (melodyPlayingState) player.stop();
    const cantus = isWholeNoteCantus(draft);
    document.getElementById('halfBarHarmonyOption').hidden = cantus || !draft.notes.length;
    melodyPlay.disabled = !draft.notes.length;
    presetSelect.value = '';
    if (!textDirty) {
      melodyInput.value = formatMelodyDraft(draft);
      textStatus.textContent = '';
    }
    importStatus.hidden = true;
    syncEditorContext(draft);
  }, {
    onTogglePlay: () => {
      if (editor.draft.notes.length) melodyPlay.click();
    },
  });

  function applyPreset(id) {
    const soggetto = PRESET_SOGGETTI.find(item => item.id === id), preset = soggetto ?? OFFERED_MELODIES.find(item => item.id === id) ?? PRESET_CANTUS_FIRMI.find(item => item.id === id);
    if (!preset) return;
    textDirty = false;
    importedPolyphonyTracks = null;
    if (importVoiceSwitch) importVoiceSwitch.hidden = true;
    modeSelect.value = preset.suggestedMode ?? 'auto';
    tonicSelect.value = preset.suggestedTonic != null ? String(preset.suggestedTonic) : 'auto';
    halfBarHarmony.checked = preset.suggestedHarmonicRhythm === 'half-bars';
    if (preset.suggestedHarmonicRhythm === 'half-bars' && voiceSelects[3].value === 'sp1') {
      const chorale = ENSEMBLE_PRESETS.find(x => x.id === '4v_s_chorale');
      if (chorale) {
        ensembleSelect.value = chorale.id;
        for (const v of VOICE_IDS) voiceSelects[v].value = chorale.roles[v] ?? 'off';
        lastCantusVoice = 0;
        editor.setVoice(0);
      }
    }
    if (soggetto) { // its own voice begins, the others imitate it
      const active = VOICE_IDS.filter(v => voiceSelects[v].value !== 'off').length > 1 ? v => voiceSelects[v].value !== 'off' : v => v !== 4;
      for (const v of VOICE_IDS) voiceSelects[v].value = v === soggetto.lead ? 'cantus' : active(v) ? 'imitation' : 'off';
      ensembleSelect.value = '';
      lastCantusVoice = soggetto.lead;
      editor.setVoice(soggetto.lead);
    }
    editor.load(preset.text ? parseMelodyDraft(preset.text) : draftFromPitches(preset.pitches, preset.meter || '4/4'));
    presetSelect.value = id;
  }

  meterSelect.addEventListener('change', () => {
    editor.setMeter(meterSelect.value);
    meterSelect.value = editor.draft.meter || '4/4';
  });

  const handleTransposeSemitones = (semitones) => {
    if (!editor.draft.notes.length || !semitones) return;
    if (editor.hasSelection()) {
      editor.transposeSelection(semitones);
      return;
    }
    const currentKey = resolvePreviewKeyCtx(editor.draft);
    const effectiveMode = modeSelect.value === 'auto' ? (currentKey?.mode ?? 'major') : modeSelect.value;
    let nextRoot;
    if (tonicSelect.value !== 'auto') {
      nextRoot = mod12(parseInt(tonicSelect.value, 10) + semitones);
      tonicSelect.value = String(nextRoot);
    } else if (currentKey) {
      nextRoot = mod12(currentKey.root + semitones);
    }
    const targetKey = nextRoot != null ? buildKeyContext(nextRoot, effectiveMode) : null;
    editor.transpose(semitones, targetKey);
  };

  melodyTransposeDown.addEventListener('click', event => handleTransposeSemitones(event.shiftKey ? -12 : -1));
  melodyTransposeUp.addEventListener('click', event => handleTransposeSemitones(event.shiftKey ? 12 : 1));

  tonicTransposeBtn.addEventListener('click', () => {
    if (tonicSelect.value === 'auto' || !editor.draft.notes.length) return;
    const targetRoot = parseInt(tonicSelect.value, 10);
    const mode = modeSelect.value;
    const detected = isWholeNoteCantus(editor.draft)
      ? detectKey(editor.draft.notes.map(n => n.pitch), mode, 'auto')
      : detectKeyFromMelody(editor.draft.notes, editor.draft.measures, EDITOR_QUARTER, mode, 'auto', editor.draft.meter || '4/4');
    const rawDelta = mod12(targetRoot - detected.root);
    if (rawDelta === 0) {
      syncEditorContext(editor.draft);
      return;
    }
    const semitones = rawDelta > 6 ? rawDelta - 12 : rawDelta;
    const targetKey = buildKeyContext(targetRoot, mode === 'auto' ? detected.mode : mode);
    editor.transpose(semitones, targetKey);
  });

  modeSelect.addEventListener('change', () => syncEditorContext(editor.draft));
  tonicSelect.addEventListener('change', () => syncEditorContext(editor.draft));
  autoTransposeCheck.addEventListener('change', () => syncEditorContext(editor.draft));

  const voiceSetup = document.getElementById('voiceSetup');
  const voiceSelects = {};
  document.addEventListener('tenorclefchange', () => { if (lastResult) updateScore(); });
  const voicePopovers = {};

  function updateVoiceRoleLabels(meterId = meterSelect.value) {
    const lang = getLang();
    for (const v of VOICE_IDS) {
      const sel = voiceSelects[v];
      if (!sel) continue;
      for (const opt of sel.options) {
        opt.textContent = voiceRoleLabel(opt.value, meterId, lang);
      }
    }
  }

  function pitchLabelForMidi(midi) {
    return formatSpelling(spellPitch(midi, buildKeyContext(0, 'major')), getLang());
  }

  function renderRangePopover(vId) {
    const pop = voicePopovers[vId];
    if (!pop) return;
    if (openRangeVoiceId !== vId) {
      pop.hidden = true;
      document.getElementById(`voiceBadge_${vId}`)?.setAttribute('aria-expanded', 'false');
      return;
    }
    const r = customVocalRanges[vId] || lastAdaptedRanges[vId] || VOCAL_RANGES[vId];
    const badge = document.getElementById(`voiceBadge_${vId}`);
    badge?.setAttribute('aria-expanded', 'true');
    pop.hidden = false;
    pop.replaceChildren();

    const makeRow = (labelKey, val, isMin) => {
      const line = document.createElement('div');
      line.className = 'range-popover-row';
      const lbl = document.createElement('label');
      lbl.textContent = t(labelKey);
      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'range-popover-step';
      down.textContent = '−';
      const sel = document.createElement('select');
      for (let m = 36; m <= 96; m++) {
        sel.add(new Option(pitchLabelForMidi(m), String(m)));
      }
      sel.value = String(val);
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'range-popover-step';
      up.textContent = '+';

      const applyMidi = (target) => {
        const clamped = Math.max(36, Math.min(96, target));
        const nextMin = isMin ? Math.min(clamped, r.max - 12) : r.min;
        const nextMax = isMin ? r.max : Math.max(clamped, r.min + 12);
        customVocalRanges[vId] = buildVocalRange(nextMin, nextMax, VOICE_NAMES[vId]);
        syncEditorContext(editor.draft);
        renderRangePopover(vId);
      };
      sel.addEventListener('change', () => applyMidi(parseInt(sel.value, 10)));
      down.addEventListener('click', () => applyMidi(val - 1));
      up.addEventListener('click', () => applyMidi(val + 1));
      line.append(lbl, down, sel, up);
      return line;
    };

    const actions = document.createElement('div');
    actions.className = 'range-popover-actions';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn-sm icon-action-btn';
    resetBtn.innerHTML = '<svg class="tool-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
    resetBtn.title = t('rangeResetLabel');
    resetBtn.setAttribute('aria-label', t('rangeResetLabel'));
    resetBtn.disabled = !customVocalRanges[vId];
    resetBtn.addEventListener('click', () => {
      delete customVocalRanges[vId];
      syncEditorContext(editor.draft);
      renderRangePopover(vId);
    });
    const closePopBtn = document.createElement('button');
    closePopBtn.type = 'button';
    closePopBtn.className = 'btn-sm';
    closePopBtn.textContent = '×';
    closePopBtn.setAttribute('aria-label', t('closeEditorLabel'));
    closePopBtn.addEventListener('click', () => {
      openRangeVoiceId = null;
      renderRangePopover(vId);
    });
    actions.append(resetBtn, closePopBtn);
    pop.append(makeRow('rangeMinLabel', r.min, true), makeRow('rangeMaxLabel', r.max, false), actions);
  }

  for (const id of VOICE_IDS) {
    const row = document.createElement('div');
    row.className = 'voice-row';
    row.innerHTML = `<div class="voice-heading"><label class="voice-name" id="voiceLabel_${id}" for="voiceRole_${id}">${voiceName(id)}</label><button type="button" class="range-badge range-badge-btn" id="voiceBadge_${id}" aria-expanded="false"></button></div>`;
    const select = document.createElement('select');
    select.id = `voiceRole_${id}`;
    select.setAttribute('aria-describedby', `voiceBadge_${id}`);
    for (const role of VOICE_ROLE_KEYS) select.add(new Option(VOICE_ROLE_LABELS[role][getLang()], role));
    select.value = ENSEMBLE_PRESETS[0].roles[id] ?? 'off';
    const popover = document.createElement('div');
    popover.className = 'range-popover';
    popover.id = `voiceRangePop_${id}`;
    popover.hidden = true;
    const activate = document.createElement('button');
    activate.type = 'button';
    activate.className = 'voice-activate';
    activate.addEventListener('click', () => {
      select.value = 'sp2';
      select.dispatchEvent(new Event('change'));
      select.focus({preventScroll: true});
    });
    row.append(activate, select, popover);
    voiceSetup.append(row);
    voiceSelects[id] = select;
    voicePopovers[id] = popover;

    const badgeBtn = document.getElementById(`voiceBadge_${id}`);
    badgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const prev = openRangeVoiceId;
      openRangeVoiceId = prev === id ? null : id;
      if (prev != null && prev !== id) renderRangePopover(prev);
      renderRangePopover(id);
    });
  }

  // Mutual-exclusion when user assigns 'cantus' across all 5 voice slots!
  for (const vId of VOICE_IDS) {
    const sel = voiceSelects[vId];
    sel.addEventListener('change', () => {
      const previousVoice = lastCantusVoice;
      if (sel.value === 'cantus') {
        const imitates = VOICE_IDS.some(oId => voiceSelects[oId].value === 'imitation');
        for (const oId of VOICE_IDS) {
          if (oId !== vId && voiceSelects[oId].value === 'cantus') {
            voiceSelects[oId].value = imitates ? 'imitation' : 'sp1';
          }
        }
        lastCantusVoice = vId;
      }
      // Never undo a deliberate "Off" choice or silently change another part.
      updateVoiceRangeHints(lastAdaptedRanges);
      if (sel.value === 'off' && openRangeVoiceId === vId) {
        openRangeVoiceId = null;
        renderRangePopover(vId);
      }
      ensembleSelect.value = '';
      if (previousVoice !== lastCantusVoice) editor.setVoice(lastCantusVoice);
      syncEditorContext(editor.draft);
    });
  }

  ensembleSelect.addEventListener('change', () => {
    const ep = ENSEMBLE_PRESETS.find(x => x.id === ensembleSelect.value);
    if (!ep) return;
    for (const v of VOICE_IDS) {
      voiceSelects[v].value = ep.roles[v] ?? 'off';
      if (voiceSelects[v].value === 'cantus') lastCantusVoice = v;
    }
    if (openRangeVoiceId != null && voiceSelects[openRangeVoiceId].value === 'off') {
      const closing = openRangeVoiceId;
      openRangeVoiceId = null;
      renderRangePopover(closing);
    }
    editor.setVoice(lastCantusVoice);
    syncEditorContext(editor.draft);
  });

  presetSelect.addEventListener('change', () => applyPreset(presetSelect.value));

  function showText(open) {
    textPanel.hidden = !open;
    textToggle.setAttribute('aria-expanded', String(open));
    if (open) melodyInput.focus();
  }

  function applyText() {
    const draft = detectAutoPickup(parseMelodyDraft(melodyInput.value));
    textDirty = false;
    editor.load(draft);
    textStatus.className = 'muted';
    textStatus.textContent = t('textApplied');
  }

  textToggle.addEventListener('click', () => showText(textPanel.hidden));
  melodyInput.addEventListener('input', () => {
    textDirty = true;
    if (isSolving) cancelSolve();
    textStatus.className = 'muted';
    textStatus.textContent = t('textModified');
  });
  document.getElementById('melodyApplyText').addEventListener('click', () => {
    try { applyText(); } catch (error) {
      textStatus.className = 'status-error';
      textStatus.textContent = error.message;
    }
  });

  document.getElementById('melodyImport').addEventListener('click', () => melodyFile.click());
  if (importVoiceSelect) {
    importVoiceSelect.addEventListener('change', () => {
      const idx = parseInt(importVoiceSelect.value, 10);
      const track = importedPolyphonyTracks?.[idx];
      if (!track) return;
      for (const v of VOICE_IDS) {
        if (voiceSelects[v].value === 'cantus') voiceSelects[v].value = 'sp1';
      }
      if (voiceSelects[track.voiceId]) {
        voiceSelects[track.voiceId].value = 'cantus';
        lastCantusVoice = track.voiceId;
        editor.setVoice(track.voiceId);
      }
      editor.load(track.draft);
    });
  }
  function canReplaceResult() {
    if (lastResult?.locks.length) return confirm(uiText(
      'Den aktuellen Satz und alle Fixierungen ersetzen?',
      'Replace the current score and all locks?'));
    return !lastResult?.revision || confirm(uiText('Die bearbeitete Partitur ersetzen?','Replace the edited score?'));
  }
  function clearFileResult() {
    if (isSolving) cancelSolve();
    hideSolveToast();
    clearComparison();
    player.stop();
    closeIssuePopup?.();
    resultEditor?.close();
    resultEditor?.clearHistory();
    lastResult = scoreView = focusedIssue = null;
    refreshSketch();
    setStatus('', 'info');
  }
  melodyFile.addEventListener('change', async () => {
    const file = melodyFile.files?.[0];
    if (!file) return;
    try {
      const isMidi = /\.(?:mid|midi)$/i.test(file.name);
      const isAbc = /\.abc$/i.test(file.name);
      const isMusicXml = /\.(?:xml|musicxml|mxl)$/i.test(file.name);
      if (isMusicXml || isMidi || isAbc) {
        const buffer = isAbc ? await file.text() : await file.arrayBuffer();
        const { importMidi, importAbc } = await import('../io/timedImport.js');
        const { importMusicXML } = await import('../io/musicxmlImport.js');
        await scoreReady;
        const loadFile = opts => isMidi ? importMidi(buffer,opts) : isAbc ? importAbc(buffer,opts) : importMusicXML(buffer,file.name,opts);
        if (melodyFile.files?.[0] !== file) return;
        let imported;
        try {
          imported = await loadFile();
        } catch (e) {
          if (!e.tracks) throw e;
          const list = e.tracks.map((name,i)=>(i+1)+' · '+name).join('\n');
          const answer = prompt(uiText('Bis zu fünf Spuren wählen, mit Komma trennen','Select up to five tracks, separated by commas')+'\n'+list);
          if (!answer) return;
          const tracks = answer.split(',').map(n=>Number(n.trim())-1);
          if (tracks.some(t=>!e.tracks[t]) || new Set(tracks).size!==tracks.length) throw new Error(uiText('Ungültige Spurauswahl','Invalid track selection'));
          imported = await loadFile({tracks});
        }
        if (melodyFile.files?.[0] !== file || !canReplaceResult()) return;
        if (isSolving) cancelSolve();
        textDirty = false;
        if (imported.kind === 'melody') {
          clearFileResult();
          importedPolyphonyTracks = null;
          if (importVoiceSwitch) importVoiceSwitch.hidden = true;
          modeSelect.value = 'auto';
          tonicSelect.value = 'auto';
          editor.load(detectAutoPickup(imported.draft));
          importStatus.hidden = false;
          importStatus.className = 'editor-help muted';
          importStatus.textContent = t('loadedCantus', { name: file.name });
        } else {
          importedPolyphonyTracks = imported.importedTracks;
          const activePiece = imported.data.piece;
          ensembleSelect.value = '';
          for (const v of VOICE_IDS) {
            const role = activePiece.voices[v]?.role || 'off';
            voiceSelects[v].value = role === 'melody' ? 'cantus' : role;
          }
          lastCantusVoice = imported.cantusVoiceId ?? imported.importedTracks[0].voiceId;
          voiceSelects[lastCantusVoice].value = 'cantus';
          editor.setVoice(lastCantusVoice);
          modeSelect.value = activePiece.keyCtx.mode;
          tonicSelect.value = String(activePiece.keyCtx.root);
          editor.load(imported.cantusDraft);
          if (importVoiceSwitch && importVoiceSelect) {
            importVoiceSelect.replaceChildren();
            imported.importedTracks.forEach((tr, idx) => {
              importVoiceSelect.add(new Option(tr.name, String(idx)));
            });
            const defIdx = imported.importedTracks.findIndex(tr => tr.voiceId === imported.cantusVoiceId);
            importVoiceSelect.value = String(Math.max(0, defIdx));
            importVoiceSwitch.hidden = false;
          }
          presentResult(imported.data);
          importStatus.hidden = false;
          importStatus.className = 'editor-help muted';
          importStatus.textContent = t('loadedPolyphony', { name: file.name, voices: imported.importedTracks.length });
        }
        if (imported.notices?.length) importStatus.textContent += ' · ' + imported.notices.join(' ');
      } else {
        const contents = await file.text();
        if (melodyFile.files?.[0] !== file) return;
        const draft = detectAutoPickup(parseMelodyDraft(contents));
        if (!canReplaceResult()) return;
        clearFileResult();
        textDirty = false;
        importedPolyphonyTracks = null;
        if (importVoiceSwitch) importVoiceSwitch.hidden = true;
        modeSelect.value = 'auto';
        tonicSelect.value = 'auto';
        editor.load(draft);
        importStatus.hidden = false;
        importStatus.className = 'editor-help muted';
        importStatus.textContent = t('loadedFile', { name: file.name });
      }
    } catch (error) {
      importStatus.hidden = false;
      importStatus.className = 'editor-help status-error';
      importStatus.textContent = translateDiagnosticDetail(error.message);
    } finally {
      if (melodyFile.files?.[0] === file) melodyFile.value = '';
    }
  });

  melodyPlay.addEventListener('click', () => {
    if (melodyPlayingState) { player.stop(); return; }
    player.stop();
    player.play(melodyPlaybackPiece(editor.draft, lastCantusVoice), Number(bpmSlider.value), {
      onStepChange: step => {
        editor.setPlayback(step);
        if (step < 0) {
          melodyPlayingState = false;
          setTransportButton(melodyPlay, 'playOutline', t('melodyPlay'));
        }
      },
    });
    melodyPlayingState = true;
    playbackActive = false;
    syncFollowButtons();
    setTransportButton(melodyPlay, 'stop', t('melodyStop'));
    playBtn.disabled = !lastResult;
    pauseAudioBtn.disabled = true;
    setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
    stopAudioBtn.disabled = true;
  });

  const TEMPO_DRAG_INTERVAL_MS = 45;
  let lastTempoApplyAt = 0;
  let pendingTempoTimer = 0;
  const applyLiveTempo = (immediate = false) => {
    const bpm = parseInt(bpmSlider.value, 10) || 96;
    bpmLabel.textContent = `${bpm} BPM`;
    clearTimeout(pendingTempoTimer);
    pendingTempoTimer = 0;
    if (!player.isPlaying && !player.isPaused) {
      player.setTempo(bpm);
      return;
    }
    const nowMs = performance.now();
    const wait = immediate ? 0 : TEMPO_DRAG_INTERVAL_MS - (nowMs - lastTempoApplyAt);
    if (wait <= 0) {
      lastTempoApplyAt = nowMs;
      player.setTempo(bpm);
    } else {
      pendingTempoTimer = setTimeout(() => {
        pendingTempoTimer = 0;
        lastTempoApplyAt = performance.now();
        player.setTempo(parseInt(bpmSlider.value, 10) || 96);
      }, wait);
    }
  };
  bpmSlider.addEventListener('input', () => applyLiveTempo(false));
  bpmSlider.addEventListener('change', () => applyLiveTempo(true));

  const startResultPlayback = (startAtStep = 0, piece = lastResult?.piece, endStep) => {
    if (!lastResult) return;
    if (player.isPlaying || player.isPaused) player.stop();
    const displayed = lastResult.piece;
    playBtn.disabled = true;
    pauseAudioBtn.disabled = false;
    setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
    stopAudioBtn.disabled = false;
    playbackActive = true;
    syncFollowButtons();
    player.play(piece, parseInt(bpmSlider.value, 10), {
      startStep: startAtStep,
      ...(endStep == null ? {} : {rangeStart:startAtStep,endStep}),
      mutedVoices,
      getVoiceGain: effectiveVoiceGain,
      onStepChange: (step) => {
        lastPlaybackStep = scoreStep(step,piece,displayed);
        if (step < 0) {
          comparisonPlaying(null);
          playbackActive = false;
          syncFollowButtons();
        }
        scoreView?.setPlayback(lastPlaybackStep, followCamera);
        resultEditor?.paint();
      },
      onEnded: () => {
        playbackActive = false;
        syncFollowButtons();
        playBtn.disabled = false;
        pauseAudioBtn.disabled = true;
        setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
        stopAudioBtn.disabled = true;
        resultEditor?.paint();
      },
    });
    resultEditor?.paint();
  };

  playReview=(step,endStep,piece)=>{
    startResultPlayback(step,piece,endStep);
  };

  playBtn.addEventListener('click', () => {
    if (!lastResult) return;
    if (player.isPaused) {
      player.resume();
      playbackActive = true;
      syncFollowButtons();
      playBtn.disabled = true;
      pauseAudioBtn.disabled = false;
      setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
      stopAudioBtn.disabled = false;
      resultEditor?.paint();
    } else {
      startResultPlayback(0);
    }
  });

  pauseAudioBtn.addEventListener('click', () => {
    if (!lastResult) return;
    if (player.isPlaying) {
      player.pause();
      playbackActive = false;
      syncFollowButtons();
      setTransportButton(pauseAudioBtn, 'play', t('resumeBtn'));
      playBtn.disabled = false;
      resultEditor?.paint();
    } else if (player.isPaused) {
      player.resume();
      playbackActive = true;
      syncFollowButtons();
      setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
      playBtn.disabled = true;
      resultEditor?.paint();
    }
  });

  stopAudioBtn.addEventListener('click', () => {
    player.stop();
    playbackActive = false;
    syncFollowButtons();
    playBtn.disabled = false;
    pauseAudioBtn.disabled = true;
    setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
    stopAudioBtn.disabled = true;
    resultEditor?.paint();
  });

  mixerBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    if (!lastResult) return;
    const willOpen = mixerPopover.hidden;
    setMixerOpen(willOpen);
    if (willOpen) renderMixer(lastResult.piece);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!mixerPopover.hidden && !event.target.closest('#mixerWrap')) setMixerOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !mixerPopover.hidden) {
      setMixerOpen(false);
      mixerBtn.focus({ preventScroll: true });
    }
  });
  window.addEventListener('resize', () => {
    if (!mixerPopover.hidden) positionMixerPopover(mixerPopover);
  });
  window.addEventListener('scroll', () => {
    if (!mixerPopover.hidden) positionMixerPopover(mixerPopover);
  }, true);

  // One unified camera toggle controls following during both search and playback, visible only while active.
  document.getElementById('cameraBtn').addEventListener('click', () => {
    followCamera = !followCamera;
    syncFollowButtons();
    if (followCamera) {
      if (!document.getElementById('searchPreview').hidden && lastPreviewFrame) {
        queueSearchPreview(lastPreviewFrame);
      } else if (playbackActive) {
        scoreView?.setPlayback(lastPlaybackStep, true);
      }
    }
  });

  const startResultEditor = () => { resultEditor = initResultEditor({
    container: document.getElementById('scoreContainer'),
    drawer: document.getElementById('scoreEditorDrawer'),
    toolbar: document.getElementById('scoreEditorToolbar'),
    readout: document.getElementById('scoreEditorStatus'),
    getResult: () => lastResult,
    getScoreView: () => scoreView,
    isPlaying: () => player.isPlaying,
    getBpm: () => parseInt(bpmSlider.value, 10) || 96,
    onSeek: (step) => {
      if (player.isPlaying) player.seek(scoreStep(step,lastResult.piece,player.lastPiece));
      else startResultPlayback(step);
    },
    onApplyResult: (nextData) => {
      if (isSolving) cancelSolve();
      clearComparison();
      player.stop();
      resetTransport();
      focusedIssue = null;
      lastResult = nextData;
      refreshLocalizedResult(nextData);
    },
    onTogglePlay: () => {
      if (player.isPlaying) pauseAudioBtn.click();
      else playBtn.click();
    },
  }); };

  const repairBtn=document.getElementById('lockedRepairBtn');
  const repairStatus=document.getElementById('repairStatus');
  const composeBtn=document.getElementById('recomposeBtn');
  const composeLabel=()=>uiText('Mit Fixierungen neu berechnen','Recompose with locks');
  const repairLabel=()=>uiText('Satz punktuell verbessern','Improve score locally');
  let stopped=false, rejectJob;
  repairBtn.onclick=()=>search(false);
  composeBtn.onclick=()=>search(true);
  async function search(full) {
    const button=full?composeBtn:repairBtn;
    if (activeSearch) {
      if (activeSearch!==button) return;
      stopped=true;
      rejectJob?.(new Error('Cancelled'));
      return;
    }
    if (!lastResult || isSolving) return;
    clearComparison();
    player.stop();
    resetTransport();
    const cur=lastResult, profile=ruleMenu.current();
    const settings=JSON.stringify(profile);
    const stale=()=>lastResult!==cur || isSolving || JSON.stringify(ruleMenu.current())!==settings;
    activeSearch=button;
    const other=full?repairBtn:composeBtn;
    other.disabled=true;
    button.textContent=uiText('Abbrechen','Cancel');
    repairStatus.textContent=uiText('Suche läuft …','Searching …');
    const live=document.getElementById('livePreviewCheck').checked;
    const watch=live ? queueSearchPreview : null;
    if (live) showSearchPreview(full?'recompose':'repair');
    let job=null;
    try {
      if (full) {
        const payload={piece:cur.piece,locks:[...cur.locks,...entryLocks(cur.piece)],effort:effortSelect.value,profile,livePreview:live};
        const progress=n=>{
          if (stale()) rejectJob?.(new Error('Cancelled'));
          else repairStatus.textContent=uiText('Komponiere … ','Composing … ')+n+' %';
        };
        if (canUseWorker()) {
          try { job = spawnSolverWorker(); } catch { /* Use the main thread below. */ }
        }
        let result;
        if (job) {
          result = await new Promise((resolve,reject)=>{
            rejectJob=reject;
            job.onerror=()=>reject(new Error('Worker error'));
            job.onmessage=({data})=>{
              if (data.type==='progress') progress(data.percent);
              else if (data.type==='preview') { if (!stopped && !stale()) watch?.(data.frame); }
              else if (data.type==='result') resolve(data.data);
              else reject(new Error(data.error));
            };
            job.postMessage({type:'recompose',payload});
          });
        } else {
          const { recompose } = await import('../solver/recompose.js');
          if (stopped || stale()) return;
          result = await recompose({...payload,onProgress:progress,onPreview:watch,shouldCancel:()=>stopped || stale()});
        }
        if (stopped || stale()) return;
        // Bring the score back before it is engraved again.
        clearSearchPreview();
        if (!result) {
          repairStatus.textContent=uiText('Keine gleichwertige oder bessere neue Fassung gefunden.','No new version of equal or better quality found.');
          return;
        }
        assertLocks(cur.piece,result.piece,cur.locks);
        const next=checkedResult(result.piece,cur,Number(bpmSlider.value),result.reference);
        next.musicalityPenalty=result.music;
        if (isUnwritten(cur)) {
          showReference=false;
          resultEditor.commitResult(next);
          repairStatus.textContent=uiText('Neu komponiert · Fixierungen erhalten','Recomposed · Locks preserved');
        } else {
          stageComparison(next,'compose');
          repairStatus.textContent=uiText('Fassung B ist bereit. Fixierungen erhalten.','Version B is ready. Locks preserved.');
        }
        showSolveToast();
        return;
      }
      const { repairScore } = await import('../solver/repair.js');
      if (stopped || stale()) return;
      const r=await repairScore(cur.piece,{
        dissonance:true,locks:[...cur.locks,...entryLocks(cur.piece)],profile,
        budget:({fast:500,standard:1500,thorough:3500,deep:6500})[effortSelect.value]??1500,
        shouldCancel:()=>stopped || stale(),
        onProgress:count=>{repairStatus.textContent=count+uiText(' Varianten geprüft',' alternatives checked');},
        onPreview:watch,
      });
      if (stopped || stale()) return;
      clearSearchPreview();
      if (r.changed) {
        const next=checkedResult(r.piece,cur,parseInt(bpmSlider.value,10)||96,r.reference);
        next.musicalityPenalty=r.music;
        stageComparison(next,'repair');
      }
      const summary=v=>[v.validation.redCount,v.validation.yellowCount,v.validation.greenCount,v.texture.length].join('/');
      repairStatus.textContent=r.changed
        ? ruleMenu.label()+' · '+uiText('Rot/Gelb/Grün/Überlagerungen ','Red/yellow/green/overlaps ')+summary(r.before)+' → '+summary(r)
        : uiText('Keine bessere Variante gefunden.','No better variant found.');
    } catch(e) {
      if (!stale()) repairStatus.textContent=e.message;
    } finally {
      if (stopped) repairStatus.textContent=uiText('Abgebrochen.','Cancelled.');
      job?.terminate();
      rejectJob=null;
      activeSearch=null;
      clearSearchPreview();
      repairBtn.disabled=false;
      updateRecomposeControl(lastResult);
      composeBtn.textContent=composeLabel();
      stopped=false;
      repairBtn.textContent=repairLabel();
    }
  };
  document.getElementById('editScoreBtn').addEventListener('click',()=>{player.stop();resultEditor.open();});
  document.getElementById('dlSatbBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(exportMusicXML(lastResult.piece,'satb',CLEFS[2].name), 'counterpoint_satb.musicxml', 'application/vnd.recordare.musicxml+xml');
  });
  document.getElementById('dlPianoBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(lastResult.xmlPiano, 'counterpoint_piano.musicxml', 'application/vnd.recordare.musicxml+xml');
  });
  document.getElementById('dlMidiBtn').addEventListener('click', () => {
    if (!lastResult) return;
    triggerDownload(exportMidiBytes(lastResult.piece, Number(bpmSlider.value)), 'counterpoint.mid', 'audio/midi');
  });

  const inputSignature = () => JSON.stringify([editor.draft, textDirty && melodyInput.value,
    VOICE_IDS.map(id=>voiceSelects[id].value), modeSelect.value, tonicSelect.value,
    musicaFictaCheck?.checked, autoTransposeCheck.checked, halfBarHarmony.checked, internalRestsCheck.checked,
    computeAdaptedVocalRanges(editor.draft,lastCantusVoice)]);
  let solvingInput;
  solveBtn.addEventListener('click', async () => {
    if (isSolving) {
      cancelSolve();
      return;
    }
    if (!ruleMenu) {
      await scoreReady;
      if (isSolving || !ruleMenu) return;
    }

    let input;
    try {
      if (textDirty) applyText();
      const autoDraft = detectAutoPickup(editor.draft);
      if (autoDraft !== editor.draft) {
        const keepPreset = presetSelect.value;
        editor.load(autoDraft);
        if (keepPreset) presetSelect.value = keepPreset;
      }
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
    for (const v of VOICE_IDS) voiceRoles[v] = voiceSelects[v].value;
    if (!Object.values(voiceRoles).includes('cantus')) {
      setStatus(uiText('Bitte einer Stimme die Vorgabe zuweisen.','Assign the input melody to a voice.'),'error');
      voiceSelects[lastCantusVoice].focus();
      return;
    }
    const activeCount = Object.values(voiceRoles).filter(r => r !== 'off').length;
    if (activeCount < 2) {
      setStatus(t('statusNeedVoice'), 'error');
      return;
    }

    player.stop();
    playBtn.disabled = !lastResult;
    pauseAudioBtn.disabled = true;
    setTransportButton(pauseAudioBtn, 'pause', t('pauseBtn'));
    stopAudioBtn.disabled = true;
    const adaptedRanges = computeAdaptedVocalRanges(editor.draft, lastCantusVoice);
    const payload = {
      ...input,
      voiceRoles,
      ...(adaptedRanges ? { vocalRanges: adaptedRanges } : {}),
      mode: modeSelect.value,
      tonic: tonicSelect.value === 'auto' ? 'auto' : parseInt(tonicSelect.value, 10),
      musicaFicta: musicaFictaCheck ? musicaFictaCheck.checked : true,
      autoTransposeCf: autoTransposeCheck.checked,
      ...(internalRestsCheck.checked ? { allowInternalRests: true } : {}),
      effort: effortSelect.value,
      ruleProfile: ruleMenu.current(),
      bpm: parseInt(bpmSlider.value, 10),
    };

    if (canReplaceResult()) {
      solvingInput=inputSignature();
      startSolve(payload);
    }
  });

  function applyI18n() {
    const lang = getLang();
    document.documentElement.lang = lang;
    ruleMenu?.localize();
    document.title = t('pageTitle');
    document.getElementById('appTitle').textContent = t('appHeading');
    document.getElementById('coffeeMessage').textContent = uiText(
      'Die App ist kostenlos. Wenn du bei ihrer Erhaltung helfen möchtest, gib mir gerne einen Kaffee aus.',
      'This app is free. If you’d like to help keep it running, you can buy me a coffee.');
    localizeSolveToast();
    legalDialog.localize();
    langToggleBtn.setAttribute('aria-label', t('langToggleTitle'));
    langToggleBtn.setAttribute('title', t('langToggleTitle'));
    for (const span of langToggleBtn.querySelectorAll('.lang-opt')) {
      span.classList.toggle('active', span.dataset.lang === lang);
    }

    document.getElementById('melodyTitle').textContent = t('cantusTitle');
    document.getElementById('presetLabel').textContent = t('presetLabel');
    presetSelect.options[0].textContent = t('customMelody');
    floridPresets.label = t('presetGroupMelodies');
    cantusPresets.label = t('presetGroupCantus');
    soggettoPresets.label = t('presetGroupSoggetti');
    for (const opt of presetSelect.querySelectorAll('option[value]')) {
      if (PRESET_LABELS[opt.value]) opt.textContent = PRESET_LABELS[opt.value][lang];
    }
    if (document.getElementById('importVoiceSwitchLabel')) {
      document.getElementById('importVoiceSwitchLabel').textContent = t('importCantusSwitchLabel');
    }

    document.getElementById('melodyToolbar').setAttribute('aria-label', t('editorToolbarAria'));
    meterSelect.setAttribute('aria-label', t('meterLabel'));
    meterSelect.setAttribute('title', t('meterLabel'));

    const valKeys = { whole: 'noteWhole', half: 'noteHalf', quarter: 'noteQuarter', eighth: 'noteEighth' };
    for (const btn of document.querySelectorAll('[data-note-value], [data-se-note-value]')) {
      const lbl = t(valKeys[btn.dataset.noteValue ?? btn.dataset.seNoteValue]);
      btn.setAttribute('aria-label', lbl);
      btn.setAttribute('title', lbl);
    }
    const dotBtn = document.getElementById('melodyDot');
    dotBtn.setAttribute('aria-label', t('dotLabel'));
    dotBtn.setAttribute('title', t('dotLabel'));
    const restBtn = document.getElementById('melodyRest');
    restBtn.setAttribute('aria-label', t('restLabel'));
    restBtn.setAttribute('title', t('restLabel'));
    const tieBtn = document.getElementById('melodyTie');
    tieBtn.setAttribute('aria-label', t('tieLabel'));
    tieBtn.setAttribute('title', t('tieLabel'));
    const accKeys = { '-1': 'accFlat', '0': 'accNat', '1': 'accSharp' };
    for (const btn of document.querySelectorAll('#melodyToolbar [data-accidental]')) {
      const lbl = t(accKeys[btn.dataset.accidental]);
      btn.setAttribute('aria-label', lbl);
      btn.setAttribute('title', lbl);
    }
    melodyTransposeDown.setAttribute('aria-label', t('transposeDown'));
    melodyTransposeDown.setAttribute('title', t('transposeDown'));
    melodyTransposeUp.setAttribute('aria-label', t('transposeUp'));
    melodyTransposeUp.setAttribute('title', t('transposeUp'));
    document.getElementById('melodyUndo').setAttribute('aria-label', t('undoLabel'));
    document.getElementById('melodyUndo').setAttribute('title', t('undoLabel'));
    document.getElementById('melodyRedo').setAttribute('aria-label', t('redoLabel'));
    document.getElementById('melodyRedo').setAttribute('title', t('redoLabel'));
    document.getElementById('melodyRemove').setAttribute('aria-label', t('deleteLabel'));
    document.getElementById('melodyRemove').setAttribute('title', t('deleteLabel'));
    document.getElementById('melodyRemoveBar').setAttribute('aria-label', t('deleteBarLabel'));
    document.getElementById('melodyRemoveBar').setAttribute('title', t('deleteBarLabel'));

    setTransportButton(melodyPlay, melodyPlayingState ? 'stop' : 'playOutline', t(melodyPlayingState ? 'melodyStop' : 'melodyPlay'));
    document.getElementById('melodyImport').textContent = t('melodyImport');
    melodyFile.setAttribute('aria-label', t('melodyFileAria'));
    textToggle.textContent = t('melodyTextToggle');
    document.getElementById('melodyClear').textContent = t('melodyClear');
    document.getElementById('melodyTextLabel').textContent = t('melodyTextLabel');
    melodyInput.placeholder = t('melodyTextPlaceholder');
    document.getElementById('melodyApplyText').textContent = t('melodyApplyText');

    document.getElementById('settingsTitle').textContent = t('settingsTitle');
    ensembleSelect.setAttribute('aria-label', t('ensembleAria'));
    ensembleSelect.options[0].textContent = t('ensembleCustom');
    for (let i = 1; i < ensembleSelect.options.length; i++) {
      const opt = ensembleSelect.options[i];
      if (ENSEMBLE_PRESET_LABELS[opt.value]) opt.textContent = ENSEMBLE_PRESET_LABELS[opt.value][lang];
    }
    for (const v of VOICE_IDS) {
      const lblEl = document.getElementById(`voiceLabel_${v}`);
      if (lblEl) lblEl.textContent = voiceName(v, lang);
      if (openRangeVoiceId === v) renderRangePopover(v);
    }
    updateVoiceRoleLabels(meterSelect.value);
    document.getElementById('modeLabel').textContent = t('modeLabel');
    for (const opt of modeSelect.options) {
      if (MODE_LABELS[opt.value]) opt.textContent = MODE_LABELS[opt.value][lang];
    }
    document.getElementById('tonicLabel').textContent = t('tonicLabel');
    for (const opt of tonicSelect.options) {
      if (opt.value === 'auto') opt.textContent = t('tonicAuto');
      else {
        const idx = parseInt(opt.value, 10);
        if (TONIC_NAMES[lang]?.[idx]) opt.textContent = TONIC_NAMES[lang][idx];
      }
    }
    tonicTransposeBtn.setAttribute('aria-label', t('tonicTransposeTitle'));
    tonicTransposeBtn.setAttribute('title', t('tonicTransposeTitle'));
    document.getElementById('autoTransposeLabel').textContent = t('autoTransposeLabel');
    const fictaLbl = document.getElementById('musicaFictaLabel');
    if (fictaLbl) fictaLbl.textContent = t('musicaFictaLabel');
    for (const key of ['halfBarHarmonyLabel', 'internalRestsLabel']) document.getElementById(key).textContent = t(key);
    document.getElementById('effortLabel').textContent = t('effortLabel');
    for (const opt of effortSelect.options) {
      if (EFFORT_LABELS[opt.value]) opt.textContent = EFFORT_LABELS[opt.value][lang];
    }
    solveBtn.textContent = t(isSolving ? 'cancelBtn' : 'solveBtn');
    document.getElementById('livePreviewLabel').textContent = t('livePreviewLabel');
    updatePreviewControl();

    document.getElementById('searchPreviewTitle').textContent = t('searchPreviewTitle');
    document.getElementById('resultTitle').textContent = t('resultTitle');
    setTransportButton(playBtn, 'play', t('playBtn'));
    setTransportButton(pauseAudioBtn, player.isPaused ? 'play' : 'pause', t(player.isPaused ? 'resumeBtn' : 'pauseBtn'));
    stopAudioBtn.textContent = t('stopBtn');
    document.getElementById('mixerBtnLabel').textContent = t('mixerBtn');
    mixerPopover.setAttribute('aria-label', t('mixerTitle'));
    syncFollowButtons();
    const seClose = document.querySelector('[data-se-action="close"]');
    if (seClose) {
      seClose.setAttribute('aria-label', t('closeEditorLabel'));
      seClose.setAttribute('title', t('closeEditorLabel'));
    }
    resultEditor?.paint();
    bpmSlider.setAttribute('aria-label', t('tempoAria'));
    document.getElementById('exportGroup').setAttribute('aria-label', t('exportAria'));
    document.getElementById('exportIcon').setAttribute('title', t('exportAria'));
    document.getElementById('dlSatbBtn').textContent = t('dlSatb');
    document.getElementById('dlPianoBtn').textContent = t('dlPiano');
    repairBtn.textContent=activeSearch===repairBtn?t('cancelBtn'):repairLabel();
    composeBtn.textContent=activeSearch===composeBtn?t('cancelBtn'):composeLabel();
    document.getElementById('editScoreBtn').textContent = uiText('Bearbeiten','Edit');
    document.getElementById('dlMidiBtn').textContent = t('dlMidi');
    document.getElementById('ruleHeading').textContent = t('ruleHeading');
    document.getElementById('rulePillsGroup').setAttribute('aria-label', t('filterRulesAria'));
    document.getElementById('thSeverity').textContent = t('thSeverity');
    document.getElementById('thVoices').textContent = t('thVoices');
    document.getElementById('thPosition').textContent = t('thPosition');
    document.getElementById('thDiagnosis').textContent = lang === 'de' ? 'Hinweis' : 'Details';

    updateVoiceRangeHints(lastAdaptedRanges);
    paneLayout.refreshLocale(t);
    editor.refreshLocale();
    if (lastResult) refreshLocalizedResult(lastResult);
  }

  langToggleBtn.addEventListener('click', () => toggleLang());
  onLangChange(() => applyI18n());

  musicaFictaCheck?.addEventListener('change', () => syncEditorContext(editor.draft));

  // Until something is written in the score, it mirrors the melody and ensemble.
  function buildSketch() {
    const draft = detectAutoPickup(editor.draft);
    const roles = {};
    for (const v of VOICE_IDS) roles[v] = voiceSelects[v].value;
    const ids = VOICE_IDS.filter(v => roles[v] !== 'off');
    if (!ids.length) return null;
    const musicaFicta = musicaFictaCheck ? musicaFictaCheck.checked : true;
    const keyCtx = resolvePreviewKeyCtx(draft) ?? buildKeyContext(
      tonicSelect.value === 'auto' ? 0 : Number(tonicSelect.value),
      modeSelect.value === 'auto' ? 'major' : modeSelect.value, { musicaFicta });
    const ranges = computeAdaptedVocalRanges(editor.draft, lastCantusVoice);
    const whole = isWholeNoteCantus(draft);
    const voices = {};
    let shift = 0;
    for (const v of ids) {
      if (roles[v] !== 'cantus') {
        voices[v] = { role: roles[v] === 'imitation' ? 'sp5' : roles[v], notes: [] };
        continue;
      }
      const fit = fitMelodyToVoiceRange(draft.notes, v, autoTransposeCheck.checked, roles, ranges ?? VOCAL_RANGES);
      shift = fit.shiftSemitones;
      voices[v] = { role: whole ? 'cantus' : 'melody', notes: fit.notes.map(note => note.spelling
        ? { ...note, spelling: { ...note.spelling, octave: note.spelling.octave + shift / 12 } } : note) };
    }
    const next = sketchScore({
      measures: draft.measures || 4,
      meter: draft.meter || '4/4',
      stepsPerQuarter: EDITOR_QUARTER,
      pickupSteps: draft.pickupSteps,
      finalSteps: draft.finalSteps,
      harmonicRhythm: whole ? undefined : halfBarHarmony.checked ? 'half-bars' : 'strict',
      keyCtx, voices, vocalRanges: ranges,
    }, Number(bpmSlider.value));
    next.cantusTranspositionSemitones = shift;
    return next;
  }

  let sketchSignature = '';
  function refreshInputScore() {
    if (isSolving && solvingInput !== inputSignature()) { cancelSolve(); return; }
    if (isSolving || activeSearch || (lastResult && !lastResult.sketch)) return;
    let next;
    try { next = buildSketch(); } catch (err) { console.error('Sketch failed:', err); return; }
    if (!next) return;
    const { piece } = next;
    const signature = JSON.stringify([piece.measures, piece.meter, piece.pickupSteps, piece.finalSteps,
      piece.keyCtx.root, piece.keyCtx.mode, piece.keyCtx.musicaFicta, piece.vocalRanges, piece.harmonicRhythm,
      piece.activeVoiceIds.map(id => [id, piece.voices[id].role,
        piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps, n.spelling?.step])])]);
    if (lastResult && signature === sketchSignature) return;
    sketchSignature = signature;
    const voicesChanged = lastResult && String(lastResult.piece.activeVoiceIds) !== String(piece.activeVoiceIds);
    if (playbackActive) player.stop();
    closeIssuePopup();
    if (voicesChanged) resultEditor.close();
    resultEditor.clearHistory();
    lastResult = next;
    showReference = false;
    focusedIssue = null;
    resetTransport();
    refreshLocalizedResult(next);
  }
  for (const check of [halfBarHarmony, internalRestsCheck]) check.addEventListener('change', () => refreshSketch());

  // Initial setup
  const solveToastEl = document.getElementById('solveToast');
  document.getElementById('solveToastClose')?.addEventListener('click', hideSolveToast);
  if (solveToastEl) {
    const pauseToast = () => { solveToastPaused = true; clearTimeout(solveToastTimer); };
    const resumeToast = () => {
      if (solveToastEl.hidden) return;
      if (solveToastEl.matches(':hover') || solveToastEl.contains(document.activeElement)) return;
      solveToastPaused = false;
      scheduleSolveToastHide(SOLVE_TOAST_RESUME_MS);
    };
    solveToastEl.addEventListener('pointerenter', pauseToast);
    solveToastEl.addEventListener('focusin', pauseToast);
    solveToastEl.addEventListener('pointerleave', resumeToast);
    solveToastEl.addEventListener('focusout', () => setTimeout(resumeToast, 0));
  }
  for (const id of ['badgeRed', 'badgeYellow', 'badgeGreen', 'badgeStrict']) {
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
  applyI18n();
  applyPreset(OFFERED_MELODIES[0].id);
  const scoreContainer = document.getElementById('scoreContainer');
  // Toolbars wrap and the editor opens above the independently scrolling music.
  new ResizeObserver(([entry]) => {
    scoreContainer.style.setProperty('--tools-height', Math.ceil(entry.contentRect.height) + 'px');
  }).observe(document.getElementById('scoreTools'));
  new ResizeObserver(() => {
    if (!lastResult || !scoreContainer.clientWidth || scoreWidth === scoreContainer.clientWidth) return;
    updateScore();
  }).observe(scoreContainer);
  const main = document.querySelector('main');
  main.removeAttribute('aria-busy');
  delete main.dataset.starting;
  // Let the two input panels paint first. An early edit or solve may already have supplied a score.
  scoreReady = new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
    .then(loadScoreSide)
    .then(() => {
      startRuleMenu();
      startResultEditor();
      refreshSketch = refreshInputScore;
      if (!lastResult) refreshSketch();
    })
    .catch(error => {
      console.error(error);
      setStatus(uiText('Die Partitur konnte nicht geladen werden. Bitte lade die Seite neu.',
        'The score could not be loaded. Please reload the page.'), 'error');
    });
  scoreReady.then(prepareWorkers);
}

function resetTransport() {
  document.getElementById('playBtn').disabled = false;
  const pauseBtn = document.getElementById('pauseAudioBtn');
  pauseBtn.disabled = true;
  setTransportButton(pauseBtn, 'pause', t('pauseBtn'));
  document.getElementById('stopAudioBtn').disabled = true;
}

function syncFollowButtons() {
  const searching = !document.getElementById('searchPreview').hidden;
  const camera = document.getElementById('cameraBtn');
  camera.hidden = !(searching || playbackActive);
  camera.setAttribute('aria-pressed', String(followCamera));
  camera.textContent = t(followCamera ? 'cameraRelease' : 'cameraFollow');
  const toast = document.getElementById('solveToast');
  if (toast) toast.dataset.aboveCamera = String(!camera.hidden);
}

function effectiveVoiceGain(vId) {
  if (mutedVoices.has(vId)) return 0;
  if (soloVoices.size > 0 && !soloVoices.has(vId)) return 0;
  return (voiceVolumes.get(vId) ?? 100) / 100;
}

function syncAudioGains(piece) {
  if (!piece || player.lastPiece !== piece) return;
  for (const vId of piece.activeVoiceIds) {
    player.setVoiceGain(vId, effectiveVoiceGain(vId));
  }
}

function positionMixerPopover(popover) {
  const btn = document.getElementById('mixerBtn');
  if (!btn || popover.hidden) return;
  const btnRect = btn.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
  // Measure at full natural width so no channel strip is ever clipped or scrolled.
  popover.style.left = '8px';
  popover.style.top = '8px';
  const popRect = popover.getBoundingClientRect();
  const left = Math.max(8, Math.min(btnRect.left, viewportWidth - popRect.width - 8));
  const spaceBelow = viewportHeight - btnRect.bottom - 10;
  const top = (spaceBelow >= popRect.height || btnRect.top < popRect.height + 10)
    ? Math.max(8, Math.min(btnRect.bottom + 6, viewportHeight - popRect.height - 8))
    : Math.max(8, btnRect.top - popRect.height - 6);
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function setMixerOpen(open) {
  const popover = document.getElementById('mixerPopover');
  const btn = document.getElementById('mixerBtn');
  popover.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) {
    popover.style.left = '';
    popover.style.top = '';
  }
}

function updateMixerButton(piece) {
  const badge = document.getElementById('mixerBadge');
  if (!piece) {
    badge.hidden = true;
    return;
  }
  const activeIds = piece.activeVoiceIds;
  const silentCount = activeIds.filter(id => effectiveVoiceGain(id) === 0).length;
  const altered = silentCount > 0 || activeIds.some(id => (voiceVolumes.get(id) ?? 100) !== 100);
  badge.hidden = !altered;
  badge.textContent = soloVoices.size > 0 ? `S${soloVoices.size}` : silentCount > 0 ? `−${silentCount}` : '•';
}

function renderMixer(piece) {
  const popover = document.getElementById('mixerPopover');
  if (!piece) {
    setMixerOpen(false);
    updateMixerButton(null);
    return;
  }
  const lang = getLang();
  const activeIds = piece.activeVoiceIds;
  // Prune stale mute/solo flags for voices no longer active in this piece.
  for (const id of [...mutedVoices]) if (!activeIds.includes(id)) mutedVoices.delete(id);
  for (const id of [...soloVoices]) if (!activeIds.includes(id)) soloVoices.delete(id);
  updateMixerButton(piece);
  if (popover.hidden) return;

  const head = document.createElement('div');
  head.className = 'mixer-head';
  const title = document.createElement('strong');
  title.textContent = t('mixerTitle');
  const headActions = document.createElement('div');
  headActions.className = 'mixer-head-actions';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn-sm';
  resetBtn.textContent = t('mixerReset');
  const isModified = () =>
    mutedVoices.size > 0 || soloVoices.size > 0 || activeIds.some(id => (voiceVolumes.get(id) ?? 100) !== 100);
  resetBtn.disabled = !isModified();
  resetBtn.addEventListener('click', () => {
    mutedVoices.clear();
    soloVoices.clear();
    for (const id of activeIds) voiceVolumes.set(id, 100);
    syncAudioGains(piece);
    renderMixer(piece);
  });
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn-sm';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', t('closeEditorLabel'));
  closeBtn.addEventListener('click', () => setMixerOpen(false));
  headActions.append(resetBtn, closeBtn);
  head.append(title, headActions);

  const strips = document.createElement('div');
  strips.className = 'mixer-strips';
  const stripUpdaters = [];
  const refreshAllStrips = () => {
    syncAudioGains(piece);
    updateMixerButton(piece);
    resetBtn.disabled = !isModified();
    for (const fn of stripUpdaters) fn();
  };

  for (const vId of activeIds) {
    const name = voiceName(vId, lang);
    const strip = document.createElement('div');
    strip.className = 'mixer-strip';
    const label = document.createElement('span');
    label.className = 'mixer-strip-name';
    label.textContent = name;
    label.title = name;

    const ms = document.createElement('div');
    ms.className = 'mixer-ms';
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'mixer-toggle';
    muteBtn.dataset.kind = 'mute';
    muteBtn.textContent = 'M';
    muteBtn.title = `${name} · ${t('mixerMute')}`;
    muteBtn.setAttribute('aria-label', `${name} · ${t('mixerMute')}`);
    const soloBtn = document.createElement('button');
    soloBtn.type = 'button';
    soloBtn.className = 'mixer-toggle';
    soloBtn.dataset.kind = 'solo';
    soloBtn.textContent = 'S';
    soloBtn.title = `${name} · ${t('mixerSolo')}`;
    soloBtn.setAttribute('aria-label', `${name} · ${t('mixerSolo')}`);
    ms.append(muteBtn, soloBtn);

    const faderWrap = document.createElement('div');
    faderWrap.className = 'mixer-fader-wrap';
    const fader = document.createElement('input');
    fader.type = 'range';
    fader.className = 'mixer-fader';
    fader.min = '0';
    fader.max = '100';
    fader.step = '5';
    fader.value = String(voiceVolumes.get(vId) ?? 100);
    fader.setAttribute('aria-label', `${name} · ${t('mixerVolume')}`);
    faderWrap.append(fader);

    const volReadout = document.createElement('span');
    volReadout.className = 'mixer-vol';

    const syncStrip = () => {
      const muted = mutedVoices.has(vId);
      const soloed = soloVoices.has(vId);
      const vol = voiceVolumes.get(vId) ?? 100;
      muteBtn.setAttribute('aria-pressed', String(muted));
      soloBtn.setAttribute('aria-pressed', String(soloed));
      fader.value = String(vol);
      volReadout.textContent = `${vol}%`;
      strip.dataset.silent = String(effectiveVoiceGain(vId) === 0);
    };
    stripUpdaters.push(syncStrip);

    muteBtn.addEventListener('click', () => {
      if (mutedVoices.has(vId)) mutedVoices.delete(vId);
      else {
        mutedVoices.add(vId);
        soloVoices.delete(vId);
      }
      refreshAllStrips();
    });
    soloBtn.addEventListener('click', () => {
      if (soloVoices.has(vId)) soloVoices.delete(vId);
      else {
        soloVoices.add(vId);
        mutedVoices.delete(vId);
      }
      refreshAllStrips();
    });
    fader.addEventListener('input', () => {
      voiceVolumes.set(vId, Number(fader.value));
      refreshAllStrips();
    });

    syncStrip();
    strip.append(label, ms, faderWrap, volReadout);
    strips.append(strip);
  }

  popover.replaceChildren(head, strips);
  positionMixerPopover(popover);
}

function updateVoiceRangeHints(ranges = VOCAL_RANGES) {
  const lang = getLang();
  const dummy = buildKeyContext(0, 'major');
  for (const v of VOICE_IDS) {
    const selection = document.getElementById(`voiceRole_${v}`);
    const badge = document.getElementById(`voiceBadge_${v}`);
    const range = ranges[v] || VOCAL_RANGES[v];
    const row = selection.closest('.voice-row');
    const fixed = selection.value === 'cantus';
    const isOff = selection.value === 'off';
    row.dataset.fixed = String(fixed);
    row.dataset.off = String(isOff);
    row.querySelector('.voice-activate').setAttribute('aria-label',
      uiText(`${voiceName(v, lang)} aktivieren`, `Activate ${voiceName(v, lang)}`));
    badge.textContent = `${formatSpelling(spellPitch(range.min, dummy), lang)}–${formatSpelling(spellPitch(range.max, dummy), lang)}`;
    badge.className = fixed ? 'range-badge range-badge-btn cf-active' : 'range-badge range-badge-btn';
    badge.title = t('rangeEditTitle');
    badge.setAttribute('aria-label', `${voiceName(v, lang)}: ${badge.textContent} · ${t('rangeEditTitle')}`);
  }
}


function startSolve(payload) {
  hideSolveToast();
  clearComparison();
  initWorker();
  isSolving = true;
  cancelMainThread = false;
  currentRunId++;
  const runId = currentRunId;

  const solveBtn = document.getElementById('solveBtn');
  solveBtn.textContent = t('cancelBtn');
  solveBtn.classList.add('btn-cancel');
  setProgress(5, t('statusStarting'));

  payload.livePreview = Boolean(worker && document.getElementById('livePreviewCheck').checked);
  updatePreviewControl();
  if (payload.livePreview) showSearchPreview('solve');

  if (worker) {
    const activeWorker = worker;
    activeWorker.onerror = () => {
      if (worker !== activeWorker) return;
      workerFailed = true;
      terminateWorkers();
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
  terminateWorkers();
  finishSolvingUI();
  refreshSketch();
  setStatus(t('statusCanceled'), 'warn');
  prepareWorkers();
}

async function runOnMainThread(runId, payload) {
  try {
    const { solveCounterpoint } = await import('../solver/solver.js');
    if (runId !== currentRunId) return;
    const result = await solveCounterpoint({
      ...payload,
      shouldCancel: () => cancelMainThread || runId !== currentRunId,
      onProgress: (info) => {
        if (runId === currentRunId) setProgress(info.percent, info.message);
      },
    });
    if (runId !== currentRunId) return;

    presentSolve(result);
  } catch (err) {
    if (runId === currentRunId) {
      finishSolvingUI();
      refreshSketch();
      setStatus(`${t('errorPrefix')}${translateDiagnosticDetail(err.message)}`, 'error');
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
    presentSolve(msg.data);
  } else if (msg.type === 'error') {
    finishSolvingUI();
    refreshSketch();
    setStatus(`${t('solverNoticePrefix')}${translateDiagnosticDetail(msg.error)}`, 'error');
  }
}

function finishSolvingUI() {
  isSolving = false;
  clearSearchPreview();
  updatePreviewControl();
  const solveBtn = document.getElementById('solveBtn');
  solveBtn.textContent = t('solveBtn');
  solveBtn.classList.remove('btn-cancel');
  document.getElementById('progressWrap').hidden = true;
}

function updatePreviewControl() {
  const available = canUseWorker();
  document.getElementById('livePreviewCheck').disabled = !available || isSolving;
  document.getElementById('livePreviewOption').title = available ? '' : t('livePreviewNoWorker');
}

// The search is shown inside the score window, in place of the score.
function showSearchPreview(kind) {
  document.getElementById('resultSection').removeAttribute('aria-busy');
  setMixerOpen(false);
  lastPreviewFrame = null;
  previewSystems = [];
  document.getElementById('searchPreview').hidden = false;
  document.getElementById('searchPreviewCaption').textContent = t('searchWaiting');
  document.getElementById('resultSection').dataset.search = kind;
  syncFollowButtons();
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
  lastPreviewFrame = null;
  delete document.getElementById('resultSection').dataset.search;
  syncFollowButtons();
}

function queueSearchPreview(frame) {
  if (document.getElementById('searchPreview').hidden) return;
  pendingPreview = lastPreviewFrame = frame;
  if (previewAnimation) return;
  previewAnimation = requestAnimationFrame(() => {
    previewAnimation = 0;
    const { piece, phase, outcome, focus, foundation } = pendingPreview;
    const phaseKeys = { skeleton: 'phaseSkeleton', florid: 'phaseFlorid', lns: 'phaseLns', profile: 'phaseProfile', repair: 'phaseRepair', splice: 'phaseSplice' };
    const outcomeKeys = { searching: 'outcomeSearching', discarded: 'outcomeDiscarded', accepted: 'outcomeAccepted' };
    const first = barLabel(piece, focus[0], getLang());
    const last = barLabel(piece, focus[1], getLang());
    const stage = (foundation ? t('phaseFoundation') + ' · ' : '') + t(phaseKeys[phase] || phase);
    const position = piece.pickupSteps && !focus[0] && !focus[1] ? first : first === last ? `${t('barWord')} ${first}` : `${t('barsWord')} ${first}–${last}`;
    document.getElementById('searchPreviewCaption').textContent = `${stage} · ${t(outcomeKeys[outcome] || outcome)} · ${position}`;
    const score = document.getElementById('searchPreviewScore');
    score.hidden = false;
    previewSystems = renderScore(score, piece, null, null, { focus, outcome, follow: followCamera, systems: previewSystems });
    pendingPreview = null;
  });
}

function setProgress(percent, text) {
  const bar = document.getElementById('progressBarFill');
  const box = document.getElementById('progressWrap');
  box.hidden = false;
  bar.style.width = `${Math.max(4, Math.min(100, percent))}%`;
  setStatus(translateDiagnosticDetail(text), 'info');
}

function setStatus(text, kind = 'info') {
  const statusEl = document.getElementById('statusBanner');
  statusEl.hidden = false;
  statusEl.textContent = text;
  statusEl.className = `status-banner status-${kind}`;
}

const issueRows = new Map();

function selectIssue(issue, scrollTable = false) {
  if (focusedIssue === issue && !scrollTable) issue = null;
  focusedIssue = issue;
  scoreView?.showIssue(issue);
  for (const [v, row] of issueRows.entries()) {
    const active = v === issue;
    row.classList.toggle('rule-row-active', active);
    if (active && scrollTable) row.scrollIntoView({ block: 'nearest' });
  }
}

// While only the given melody is there, rule findings and guessed chords are noise.
function isUnwritten({ piece, imported }) {
  return !imported && piece.activeVoiceIds.every(id =>
    ['cantus', 'melody'].includes(piece.voices[id].role) || !piece.voices[id].notes.length);
}

function updateScore() {
  const { piece, validation } = lastResult;
  const blank = isUnwritten(lastResult);
  const container = document.getElementById('scoreContainer');
  // A score engraved while hidden is engraved again as soon as it has a width.
  scoreWidth = container.clientWidth;
  try {
    scoreView = renderScore(container, blank ? { ...piece, harmonies: [] } : piece, blank ? null : validation, issue => {
      visibleSeverities.add(issue.severity);
      document.querySelector('[data-sev="'+issue.severity+'"]')?.setAttribute('aria-pressed','true');
      renderViolationTable(piece,validation);
      selectIssue(issue,true);
    }, null, ruleMenu.open, step=>{
      player.stop();
      openChordDialog(lastResult,step,next=>resultEditor.commitResult(next));
    },lastResult.locks,()=>resultEditor.addBar());
    scoreView.setPlayback(lastPlaybackStep, followCamera && playbackActive);
    scoreView.showIssue(focusedIssue, false);
  } catch (err) {
    console.error('Score rendering failed:', err);
    setStatus(`${t('errorPrefix')}${err?.message || String(err)}`, 'error');
  }
  resultEditor?.paint();
}

function updateRecomposeControl(data) {
  const hint = document.getElementById('recomposeHint');
  const button = document.getElementById('recomposeBtn');
  const piece = data?.piece;
  const hasLocks = Boolean(data?.locks?.length);
  const given = piece?.activeVoiceIds.filter(id=>['melody','cantus'].includes(piece.voices[id].role)) ?? [];
  const supported = piece && piece.measures>=3 && piece.activeVoiceIds.length>=2 && given.length===1;
  const hasMelody = supported && piece.voices[given[0]].notes.length>0;
  const written = supported && piece.activeVoiceIds.some(id=>id!==given[0] && piece.voices[id].notes.length);
  // Without locks there is nothing to lose only while no other part is written.
  const ready = hasMelody && (hasLocks || (!written && !data.sketch));
  button.disabled = !ready;
  hint.textContent = !supported
    ? uiText('Erfordert mindestens drei Takte, eine Vorgabestimme und eine weitere Stimme.',
      'Requires at least three bars, one given voice and at least one other voice.')
    : !hasMelody ? uiText('Die Vorgabestimme braucht Noten.', 'The given voice needs notes.')
    : ready ? ''
    : data.sketch ? ''
    : uiText('Noten auswählen und fixieren.', 'Select and lock notes.');
  hint.hidden = !hint.textContent;
}

function refreshLocalizedResult(data) {
  document.getElementById('resultSection').removeAttribute('aria-busy');
  document.getElementById('repairStatus').textContent='';
  const custom = Object.keys(ruleMenu.current()).length>0;
  data.validation = evaluateProfile(data.reference,showReference ? null : ruleMenu.current());
  const { piece, validation, elapsedMs, fallbackTier } = data;
  const blank = isUnwritten(data);
  document.getElementById('resultSection').toggleAttribute('data-blank', blank);
  const toggle = document.getElementById('referenceBtn');
  const label = showReference ? uiText('Referenz','Reference') : ruleMenu.label();
  toggle.textContent = custom ? label + ' · ' + (showReference ? uiText('Persönlich anzeigen','View custom') : uiText('Referenz anzeigen','View reference'))
    : uiText('Regeln · Standard','Rules · Default');

  const exceptions = validation.styleExceptions ?? [];
  const summary = [
    custom ? label : uiText('Standardregeln', 'Default rules'),
    ...['red','yellow','green'].map((level,i)=>{
      const count = validation[level+'Count'];
      const points = custom && count ? ' ('+validation[level+'Cost']+' '+uiText('Pkt.','pts')+')' : '';
      return count+' '+t(['summaryRed','summaryYellow','summaryGreen'][i])+points;
    }),
  ];
  if (exceptions.length) summary.push(`${exceptions.length} ${t(exceptions.length === 1 ? 'extraHarmonySingular' : 'extraHarmonyPlural')}`);
  if (data.extraDissonanceCheck) summary.push(uiText('inkl. zusätzlicher Dissonanzprüfung','includes an additional dissonance check'));
  const checked = data.imported || data.revision>0;
  if (!checked && EFFORT_LABELS[data.effort]) summary.unshift(EFFORT_LABELS[data.effort][getLang()]);
  if (!checked && data.dissonanceRetry) {
    const remaining = validation.violations.some(v => v.code === 'Y61_DISSONANCE' && v.severity === 'yellow');
    summary.push(remaining
      ? uiText('Trotz zusätzlicher Suche bleibt eine Dissonanzwarnung', 'A dissonance warning remains after the additional search')
      : uiText('zweiter Suchlauf mit Dissonanzprüfung','second search with dissonance checks'));
  }
  if (checked) summary.unshift(uiText('Geprüft','Checked'));
  if (!checked && fallbackTier === 'best_effort') summary.push(t('statusBestEffort'));
  else if (!checked && !custom && validation.yellowCount > (data.entryReport?.rest ? 1 : 0)) summary.push(t('statusFewest')); // the rest was asked for
  if (!checked) summary.push(`${(elapsedMs / 1000).toFixed(2)} s`);
  if (blank) document.getElementById('statusBanner').hidden = true;
  else setStatus(summary.join(' · '), validation.redCount || validation.yellowCount || exceptions.length ? 'warn' : 'success');

  updateRecomposeControl(data);
  document.getElementById('lockedRepairBtn').hidden = !data.locks?.length;
  renderMixer(piece);

  renderAssignments(data,next=>resultEditor.commitResult(next));
  renderReview(data,issue=>selectIssue(issue),next=>resultEditor.commitResult(next),playReview);
  if (comparison) renderComparison(comparison,audition,decideComparison);
  updateScore();

  document.getElementById('badgeRed').textContent = `${validation.redCount} ${t(validation.redCount === 1 ? 'redSingular' : 'redPlural')}`;
  document.getElementById('badgeYellow').textContent = `${validation.yellowCount} ${t(validation.yellowCount === 1 ? 'yellowSingular' : 'yellowPlural')}`;
  document.getElementById('badgeGreen').textContent = `${validation.greenCount} ${t(validation.greenCount === 1 ? 'greenSingular' : 'greenPlural')}`;
  const strictBadge = document.getElementById('badgeStrict');
  if (strictBadge) {
    const strictCount = validation.strictNotes?.length ?? 0;
    strictBadge.textContent = `${strictCount} ${t(strictCount === 1 ? 'strictSingular' : 'strictPlural')}`;
  }

  renderViolationTable(piece, validation);
}

// A remains the only editable and exportable score until the listener accepts B.
function clearComparison() {
  if (!comparison) return;
  if (comparison.playing) { player.stop(); resetTransport(); }
  comparison=null;
  renderComparison(null);
  document.getElementById('repairStatus').textContent='';
}

function comparisonPlaying(piece) {
  if (!comparison || comparison.playing===piece) return;
  comparison.playing=piece;
  const [a,b]=comparison.buttons;
  a.setAttribute('aria-pressed',String(piece===comparison.base.piece));
  b.setAttribute('aria-pressed',String(piece===comparison.next.piece));
}

function stageComparison(next,kind,motif) {
  const base=lastResult;
  comparison={base,next,kind,motif,revision:base.revision,settings:JSON.stringify(ruleMenu.current()),
    window:comparisonWindow(base.piece,next.piece,motif)};
  renderComparison(comparison,audition,decideComparison);
}

function currentComparison(state) {
  return comparison===state && !isSolving && !activeSearch && state.base===lastResult &&
    state.revision===lastResult.revision && state.settings===JSON.stringify(ruleMenu.current());
}

function audition(state,piece) {
  if (!currentComparison(state)) return;
  const a=state.base.piece;
  const {start,end}=timeBounds(piece);
  const from=state.full ? start : Math.max(start,scoreStep(state.window.from,a,piece));
  const until=state.full ? end : Math.min(end,scoreStep(state.window.until,a,piece));
  if (until<=from) return;
  playReview(from,until,piece);
  comparisonPlaying(piece);
}

function decideComparison(state,useB) {
  if (!currentComparison(state)) return;
  player.stop();
  resetTransport();
  if (useB) {
    // commitResult rechecks all locks, keeps one undo step and clears the preview.
    resultEditor.commitResult(state.next);
  } else clearComparison();
  document.getElementById('scoreContainer').focus({preventScroll:true});
}

function presentSolve(result) {
  const bpm=Number(document.getElementById('bpmSlider').value);
  const base=checkedResult(result.piece,result,bpm);
  base.effort = result.effort;
  base.entryReport = result.entryReport;
  base.dissonanceRetry = result.dissonanceRetry;
  const foundDissonance = v=>v.violations.some(x=>x.code.startsWith('Y61_'));
  base.extraDissonanceCheck=!result.dissonanceRetry && foundDissonance(base.reference) && !foundDissonance(result.reference ?? result.validation);
  presentResult(base);
  showSolveToast();
}

function presentResult(data) {
  clearComparison();
  finishSolvingUI();
  player.stop();
  resultEditor?.clearHistory();
  resultEditor?.close();
  lastResult = data;
  showReference = false;
  focusedIssue = null;
  mutedVoices.clear();
  soloVoices.clear();
  setMixerOpen(false);

  resetTransport();

  visibleSeverities.clear();
  visibleSeverities.add('red');
  visibleSeverities.add('yellow');
  visibleSeverities.add('green');
  visibleSeverities.add('strict');
  for (const id of ['badgeRed', 'badgeYellow', 'badgeGreen', 'badgeStrict']) {
    document.getElementById(id)?.setAttribute('aria-pressed', 'true');
  }
  refreshLocalizedResult(data);
}

function formatViolationVoices(voices = []) {
  if (!voices || voices.length === 0) return t('voiceGlobal');
  return voices.map(id => voiceName(id)).join(' / ');
}

function renderViolationTable(piece, validation) {
  const lang = getLang();
  const tbody = document.getElementById('violationTableBody');
  tbody.replaceChildren();
  issueRows.clear();
  const allEntries = [...validation.violations, ...(validation.strictNotes ?? [])];
  const visible = allEntries.filter(v => visibleSeverities.has(v.severity));
  if (allEntries.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'rule-empty';
    td.textContent = t('noViolations');
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else if (visible.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'muted';
    td.textContent = t('noFilteredViolations');
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    const sorted = [...visible].sort((a, b) => severityInfo(a.severity, lang).order - severityInfo(b.severity, lang).order || (a.step ?? 0) - (b.step ?? 0));
    for (const v of sorted) {
      const row = tbody.insertRow();
      issueRows.set(v, row);
      const tag = document.createElement('span');
      tag.className = `sev-tag severity-${v.severity}`;
      tag.textContent = severityInfo(v.severity, lang).label;
      row.insertCell().append(tag);
      const voicesCell = row.insertCell();
      voicesCell.className = 'rule-voices';
      voicesCell.textContent = formatViolationVoices(v.voices);
      const location = row.insertCell();
      if (v.step != null && v.step >= 0 && v.step < piece.totalSteps) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'rule-position';
        jump.textContent = issuePosition(piece, v, lang);
        jump.addEventListener('click', () => selectIssue(v, false));
        location.append(jump);
        const [from,until]=issueWindow(piece,validation,v);
        if (until>from) {
          const listen=action('',()=>{
            if (focusedIssue!==v) selectIssue(v,false);
            playReview(from,until);
          });
          listen.className='rule-listen';
          listen.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
            <path d="M3 9h4l5-4v14l-5-4H3zM16 8.5a5 5 0 0 1 0 7M19 5.5a9.25 9.25 0 0 1 0 13"/>
          </svg>`;
          listen.setAttribute('aria-label',uiText('Anhören bei ','Listen at ')+jump.textContent+' · '+voicesCell.textContent);
          location.append(listen);
        }
      } else {
        location.textContent = issuePosition(piece, v, lang);
      }
      const diagCell = row.insertCell();
      const detailEl = document.createElement('span');
      detailEl.className = 'rule-detail';
      detailEl.textContent = issueText(piece, v, lang);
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

