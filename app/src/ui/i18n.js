/**
 * Bilingual UI & Music-Theory Localization (English default / German)
 * Zero internal dependencies so the standalone bundler stays strictly acyclic.
 */

export const STORAGE_KEY = 'counterpoint_lang';

let currentLang = readStoredLang();
const listeners = new Set();

function readStoredLang() {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'en' || saved === 'de') return saved;
    }
  } catch { /* ignore storage restrictions */ }
  return 'en';
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  const next = lang === 'de' ? 'de' : 'en';
  if (next === currentLang) return currentLang;
  currentLang = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, next);
    }
  } catch { /* ignore */ }
  for (const fn of listeners) fn(currentLang);
  return currentLang;
}

export function toggleLang() {
  return setLang(currentLang === 'en' ? 'de' : 'en');
}

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const TONIC_NAMES = Object.freeze({
  en: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
  de: ['C', 'Cis', 'D', 'Es', 'E', 'F', 'Fis', 'G', 'As', 'A', 'B', 'H'],
});

export const ENSEMBLE_PRESET_LABELS = Object.freeze({
  '4v_s_cf_melange': { en: '4 Voices · Cantus in Soprano', de: '4 Stimmen · Cantus im Sopran' },
  '4v_s_chorale':    { en: '4 Voices · Chorale (Half notes)', de: '4 Stimmen · Choralbegleitung (Halbe)' },
  '4v_s_iso':        { en: '4 Voices · Isorhythmic (Cantus rhythm)', de: '4 Stimmen · Isorhythmisch (wie Cantus)' },
  '4v_s_cf_sp4':     { en: '4 Voices · with Suspensions', de: '4 Stimmen · mit Vorhalten' },
  '4v_b_cf_melange': { en: '4 Voices · Cantus in Bass', de: '4 Stimmen · Cantus im Bass' },
  '4v_t_cf_melange': { en: '4 Voices · Cantus in Tenor', de: '4 Stimmen · Cantus im Tenor' },
  '4v_a_cf_melange': { en: '4 Voices · Cantus in Alto', de: '4 Stimmen · Cantus im Alt' },
  '3v_melange':      { en: '3 Voices · Cantus in Bass', de: '3 Stimmen · Cantus im Bass' },
  '2v_sp3':          { en: '2 Voices · Species 3', de: '2 Stimmen · Spezies 3' },
  '2v_sp4':          { en: '2 Voices · Species 4', de: '2 Stimmen · Spezies 4' },
  '2v_sp5':          { en: '2 Voices · Species 5 · Florid', de: '2 Stimmen · Spezies 5 · Florid' },
  '2v_iso':          { en: '2 Voices · Isorhythmic (Cantus rhythm)', de: '2 Stimmen · Isorhythmisch (wie Cantus)' },
  '5v_grand_melange':{ en: '5 Voices · Grand Mélange (SSATB)', de: '5 Stimmen · Großer Satz (SSATB)' },
  '5v_florid':       { en: '5 Voices · Florid (SSATB)', de: '5 Stimmen · Florid (SSATB)' },
});

export const PRESET_LABELS = Object.freeze({
  soggetto_ave_maria:             { en: 'Josquin – Ave Maria … virgo serena', de: 'Josquin – Ave Maria … virgo serena' },
  soggetto_christe:               { en: 'Josquin – Christe (Missa)', de: 'Josquin – Christe (Messe)' },
  soggetto_virgo_prudentissima:   { en: 'Josquin – Virgo prudentissima', de: 'Josquin – Virgo prudentissima' },
  florid_study:                   { en: 'Florid Study in C', de: 'Floride Studie in C' },
  innsbruck_ich_muss_dich_lassen: { en: 'Heinrich Isaac – Innsbruck, ich muss dich lassen (F Major, 3/4)', de: 'Heinrich Isaac – Innsbruck, ich muss dich lassen (F-Dur, 3/4)' },
  l_homme_arme:                   { en: "L'homme armé (D Dorian, 3/4)", de: "L'homme armé (D-Dorisch, 3/4)" },
  xmas_o_du_froehliche:           { en: 'Christmas – O du fröhliche (F Major)', de: 'Weihnachten – O du fröhliche (F-Dur)' },
  xmas_es_ist_ein_ros:         { en: 'Christmas – Es ist ein Ros entsprungen (F Major)', de: 'Weihnachten – Es ist ein Ros entsprungen (F-Dur)' },
  xmas_ihr_kinderlein:         { en: 'Christmas – Ihr Kinderlein, kommet (F Major)', de: 'Weihnachten – Ihr Kinderlein, kommet (F-Dur)' },
  xmas_morgen_weihnachtsmann:  { en: 'Christmas – Morgen kommt der Weihnachtsmann (F Major)', de: 'Weihnachten – Morgen kommt der Weihnachtsmann (F-Dur)' },
  xmas_o_tannenbaum:           { en: 'Christmas – O Tannenbaum (F Major, 3/4)', de: 'Weihnachten – O Tannenbaum (F-Dur, 3/4)' },
  xmas_vom_himmel_hoch:        { en: 'Christmas – Vom Himmel hoch (F Major)', de: 'Weihnachten – Vom Himmel hoch (F-Dur)' },
  xmas_stille_nacht:           { en: 'Christmas – Silent Night (C Major, 3/4)', de: 'Weihnachten – Stille Nacht (C-Dur, 3/4)' },
  fux_d_dorian:                { en: 'Fux – D (Dorian / Minor)', de: 'Fux – D (Dorisch / Moll)' },
  fux_d_minor:                 { en: 'Fux – D Melodic Minor', de: 'Fux – D Melodisch Moll' },
  c_major_classic:             { en: 'Classic – C Major (11 bars)', de: 'Klassisch – C-Dur (11 Takte)' },
  g_major_arch:                { en: 'Arch – G Major (9 bars)', de: 'Bogenform – G-Dur (9 Takte)' },
  a_melodic_minor:             { en: 'Classic – A Melodic Minor (10 bars)', de: 'Klassisch – A Melodisch Moll (10 Takte)' },
  f_major_fux:                 { en: 'Schenker/Fux – F Major (11 bars)', de: 'Schenker/Fux – F-Dur (11 Takte)' },
  e_phrygian_fux:              { en: 'Fux – E Phrygian (10 bars)', de: 'Fux – E Phrygisch (10 Takte)' },
  g_mixolydian_fux:            { en: 'Fux – G Mixolydian (12 bars)', de: 'Fux – G Mixolydisch (12 Takte)' },
});

export const VOICE_ROLE_LABELS = Object.freeze({
  cantus: { en: 'Cantus (Fixed)', de: 'Vorgabemelodie' },
  sp1:    { en: 'Species 1 · Whole', de: 'Spezies 1 · Ganze' },
  sp2:    { en: 'Species 2 · Half', de: 'Spezies 2 · Halbe' },
  sp3:    { en: 'Species 3 · Quarter', de: 'Spezies 3 · Viertel' },
  sp4:    { en: 'Species 4 · Suspensions', de: 'Spezies 4 · Vorhalte' },
  sp5:    { en: 'Species 5 · Florid', de: 'Spezies 5 · Florid' },
  imitation: { en: 'Imitation · then florid', de: 'Imitation · danach florid' },
  iso:    { en: 'Isorhythmic · Follow cantus', de: 'Isorhythmisch · wie Cantus' },
  off:    { en: 'Off', de: 'Aus' },
});

export const VOICE_ROLE_LABELS_3_4 = Object.freeze({
  cantus: { en: 'Cantus (Fixed)', de: 'Vorgabemelodie' },
  sp1:    { en: 'Species 1 · Full bar (H.)', de: 'Spezies 1 · Volltakt (H.)' },
  sp2:    { en: 'Species 2 · Quarter (3:1)', de: 'Spezies 2 · Viertel (3:1)' },
  sp3:    { en: 'Species 3 · Quarter (like Sp. 2)', de: 'Spezies 3 · Viertel (wie Sp. 2)' },
  sp4:    { en: 'Species 4 · Suspensions (Quarter)', de: 'Spezies 4 · Vorhalte (Viertel)' },
  sp5:    { en: 'Species 5 · Florid', de: 'Spezies 5 · Florid' },
  imitation: { en: 'Imitation · then florid', de: 'Imitation · danach florid' },
  iso:    { en: 'Isorhythmic · Follow cantus', de: 'Isorhythmisch · wie Cantus' },
  off:    { en: 'Off', de: 'Aus' },
});

export function voiceRoleLabel(role, meter = '4/4', lang = currentLang) {
  const table = meter === '3/4' ? VOICE_ROLE_LABELS_3_4 : VOICE_ROLE_LABELS;
  return table[role]?.[lang] || VOICE_ROLE_LABELS[role]?.[lang] || role;
}

export const MODE_LABELS = Object.freeze({
  auto:          { en: 'Auto', de: 'Automatisch' },
  major:         { en: 'Major (Ionian)', de: 'Dur (Ionisch)' },
  melodic_minor: { en: 'Melodic Minor', de: 'Melodisch Moll' },
  dorian:        { en: 'Dorian', de: 'Dorisch' },
  phrygian:      { en: 'Phrygian', de: 'Phrygisch' },
  lydian:        { en: 'Lydian', de: 'Lydisch' },
  mixolydian:    { en: 'Mixolydian', de: 'Mixolydisch' },
  aeolian:       { en: 'Aeolian (Natural Minor)', de: 'Äolisch' },
});

export const EFFORT_LABELS = Object.freeze({
  fast:     { en: 'Fast', de: 'Schnell' },
  standard: { en: 'Standard', de: 'Standard' },
  thorough: { en: 'Thorough', de: 'Gründlich' },
  deep:     { en: 'Thorough+', de: 'Gründlich+' },
});

const VOICE_NAMES_I18N = Object.freeze({
  en: { 0: 'Soprano', 4: 'Mezzo-Soprano', 1: 'Alto', 2: 'Tenor', 3: 'Bass' },
  de: { 0: 'Sopran', 4: 'Mezzosopran', 1: 'Alt', 2: 'Tenor', 3: 'Bass' },
});

const NCT_LABELS_I18N = Object.freeze({
  en: {
    passing: 'P', neighbor: 'N', cambiata: 'Camb', dnt: 'DN',
    suspension: 'Sus.', 'suspension-ornament': 'Orn.', pdd: 'PDD', anticipation: 'Ant.', invalid_nct: '!',
  },
  de: {
    passing: 'D', neighbor: 'W', cambiata: 'Camb', dnt: 'DNT',
    suspension: 'Vorh.', 'suspension-ornament': 'Verz.', pdd: 'PDD', anticipation: 'Ant.', invalid_nct: '!',
  },
});

const SEVERITY_I18N = Object.freeze({
  en: {
    red: { label: 'Prohibited', order: 0 },
    yellow: { label: 'Exception', order: 1 },
    green: { label: 'Style note', order: 2 },
    strict: { label: 'Strict style', order: 3 },
  },
  de: {
    red: { label: 'Verboten', order: 0 },
    yellow: { label: 'Ausnahmefall', order: 1 },
    green: { label: 'Stilhinweis', order: 2 },
    strict: { label: 'Strenger Satz', order: 3 },
  },
});

const DICT = Object.freeze({
  en: {
    pageTitle: 'Counterpoint',
    appHeading: 'Counterpoint',
    langToggleTitle: 'Switch language (EN / DE)',
    cantusTitle: 'Cantus',
    presetLabel: 'Melody preset',
    customMelody: 'Custom melody',
    presetGroupMelodies: 'Melodies & Christmas Carols',
    presetGroupCantus: 'Cantus firmi',
    presetGroupSoggetti: 'Soggetti for imitation',
    editorToolbarAria: 'Notation tools',
    modeToSelect: 'Selection mode (N)',
    modeToWrite: 'Write mode (N)',
    meterLabel: 'Time signature',
    noteWhole: 'Whole (7)',
    noteHalf: 'Half (6)',
    noteQuarter: 'Quarter (5)',
    noteEighth: 'Eighth (4)',
    dotLabel: 'Dot (.)',
    restLabel: 'Rest (0)',
    tieLabel: 'Tie (T / +)',
    accFlat: 'Flat',
    accNat: 'Natural',
    accSharp: 'Sharp',
    transposeDown: 'Transpose down 1 semitone (Shift: octave)',
    transposeUp: 'Transpose up 1 semitone (Shift: octave)',
    undoLabel: 'Undo (Ctrl+Z)',
    redoLabel: 'Redo (Ctrl+Y)',
    deleteLabel: 'Delete note (Del)',
    deleteBarLabel: 'Delete bar (Ctrl+Del)',
    melodyPlay: '▷ Play melody',
    melodyStop: '■ Stop melody',
    melodyImport: 'Load file',
    melodyFileAria: 'Load melody file',
    melodyTextToggle: 'Text notation',
    melodyClear: 'Clear',
    melodyTextLabel: 'Notes as text',
    melodyTextPlaceholder: 'D4 F4 E4 D4 or C5:Q. D5:E E5:H | F5:H. E5:E D5:E',
    melodyApplyText: 'Apply to score',
    textApplied: 'Applied to score.',
    textModified: 'Text modified',
    loadedCantus: '{name} loaded as a single melody.',
    loadedFile: '{name} loaded.',
    loadedPolyphony: '{name} loaded ({voices} voices).',
    importCantusSwitchLabel: 'Copy to upper editor',
    settingsTitle: 'Ensemble',
    rangeEditTitle: 'Edit vocal range',
    rangeMinLabel: 'Low',
    rangeMaxLabel: 'High',
    rangeResetLabel: 'Reset default range',
    ensembleAria: 'Ensemble preset',
    ensembleCustom: 'Custom',
    modeLabel: 'Mode',
    tonicLabel: 'Tonic',
    tonicAuto: 'Auto',
    tonicTransposeTitle: 'Transpose melody to selected tonic',
    autoTransposeLabel: 'Adapt cantus to voice range',
    musicaFictaLabel: 'Musica Ficta (cadential leading tones & Picardy third)',
    halfBarHarmonyLabel: 'Allow additional chord changes on beat 3',
    internalRestsLabel: 'One rest within a voice (counts as a yellow finding, §18)',
    effortLabel: 'Effort',
    solveBtn: 'Generate counterpoint',
    cancelBtn: 'Cancel',
    livePreviewLabel: 'Watch search on score',
    livePreviewNoWorker: 'Live preview requires a Web Worker.',
    searchPreviewTitle: 'Live search',
    searchWaiting: 'Waiting for first intermediate state …',
    phaseSkeleton: 'Harmonic skeleton',
    phaseFlorid: 'Counterpoint elaboration',
    phaseLns: 'Fine polishing',
    phaseFoundation: 'Species 5 foundation',
    phaseProfile: 'Rule profile',
    phaseRepair: 'Final corrections',
    phaseSplice: 'Fitting around locks',
    cameraFollow: 'Follow camera',
    cameraRelease: 'Release camera',
    addBar: 'Add bar',
    outcomeSearching: 'Intermediate',
    outcomeDiscarded: 'Variant discarded',
    outcomeAccepted: 'Improvement accepted',
    resultTitle: 'Score',
    playBtn: '▶ Play',
    pauseBtn: '⏸ Pause',
    resumeBtn: '▶ Resume',
    stopBtn: 'Stop',
    closeEditorLabel: 'Close editor',
    mixerBtn: 'Mixer',
    mixerTitle: 'Mixer',
    mixerMute: 'Mute',
    mixerSolo: 'Solo',
    mixerReset: 'Reset',
    mixerVolume: 'Volume',
    paneResizeHint: 'Drag edge to resize · Double-click to reset',
    paneResizeEnsembleW: 'Resize Ensemble width',
    paneResizeCantusH: 'Resize Cantus and Score height',
    paneResizeEnsembleH: 'Resize Ensemble height',
    paneResizeScoreH: 'Resize Score height',
    paneResizePaperH: 'Resize music above rule check',
    paneCollapseEnsemble: 'Collapse Ensemble panel',
    paneExpandEnsemble: 'Expand Ensemble panel',
    tempoAria: 'Tempo',
    exportAria: 'Download score',
    dlSatb: 'MusicXML · Voices',
    dlPiano: 'MusicXML · Piano',
    dlMidi: 'MIDI',
    voiceMuteAria: 'Playback voice toggles',
    ruleHeading: 'Rule check',
    filterRulesAria: 'Filter rule diagnostics',
    thSeverity: 'Level',
    thRule: 'Rule',
    thVoices: 'Voices',
    thPosition: 'Position',
    thDiagnosis: 'Rule & Diagnosis',
    noViolations: 'Rule check reports 0 issues for this result.',
    noFilteredViolations: 'No entries for the active level filter.',
    statusStarting: 'Starting counterpoint solver …',
    statusCanceled: 'Calculation canceled by user.',
    statusNeedVoice: 'Enable at least one accompanying voice.',
    statusBestEffort: 'Search ended with rule conflicts',
    statusFewest: 'No setting without any warning was found, this one has the fewest',
    errorPrefix: 'Error: ',
    solverNoticePrefix: 'Solver notice: ',
    voiceGlobal: 'Texture / Harmony',
    barWord: 'Bar',
    barsWord: 'Bars',
    beatWord: 'Beat',
    scoreFixedLabel: 'Fixed',
    redSingular: 'violation',
    redPlural: 'violations',
    yellowSingular: 'warning (Yellow)',
    yellowPlural: 'warnings (Yellow)',
    greenSingular: 'style note',
    greenPlural: 'style notes',
    strictSingular: 'strict-style note',
    strictPlural: 'strict-style notes',
    summaryRed: 'Red',
    summaryYellow: 'Yellow',
    summaryGreen: 'Green',
    semitoneSingular: 'semitone',
    semitonePlural: 'semitones',
    extraHarmonySingular: 'additional chord change',
    extraHarmonyPlural: 'additional chord changes',
    errOverlap: 'A note already occupies that position. Choose a shorter duration or delete it first.',
    errMidiRange: 'Pitch is outside the valid MIDI range.',
    errTiePitch: 'A tie connects two notes of the same pitch.',
    errTransposeRange: 'Transposition exceeds the valid pitch range.',
    errInvalidNote: '"{token}" is not a valid note name.',
    scoreAriaSingle: 'Score, bars {first} to {last}',
    scoreAriaPreview: 'Live search, bars {first} to {last}',
    chipSpecies: 'Species {n}',
    chipFixed: 'Fixed',
    pickupAuto: 'Pickup ({len})',
  },
  de: {
    pageTitle: 'Kontrapunkt',
    appHeading: 'Kontrapunkt',
    langToggleTitle: 'Sprache wechseln (EN / DE)',
    cantusTitle: 'Cantus',
    presetLabel: 'Melodievorlage',
    customMelody: 'Eigene Melodie',
    presetGroupMelodies: 'Melodien & Weihnachtslieder',
    presetGroupCantus: 'Cantus firmi',
    presetGroupSoggetti: 'Soggetti für Imitation',
    editorToolbarAria: 'Notenwerkzeuge',
    modeToSelect: 'Auswahlmodus (N)',
    modeToWrite: 'Schreibmodus (N)',
    meterLabel: 'Taktart',
    noteWhole: 'Ganze (7)',
    noteHalf: 'Halbe (6)',
    noteQuarter: 'Viertel (5)',
    noteEighth: 'Achtel (4)',
    dotLabel: 'Punktieren (.)',
    restLabel: 'Pause (0)',
    tieLabel: 'Haltebogen (T / +)',
    accFlat: 'Erniedrigen',
    accNat: 'Auflösen',
    accSharp: 'Erhöhen',
    transposeDown: 'Halbton tiefer (Umschalt: Oktave)',
    transposeUp: 'Halbton höher (Umschalt: Oktave)',
    undoLabel: 'Rückgängig (Strg+Z)',
    redoLabel: 'Wiederholen (Strg+Y)',
    deleteLabel: 'Note löschen (Entf)',
    deleteBarLabel: 'Takt löschen (Strg+Entf)',
    melodyPlay: '▷ Melodie anhören',
    melodyStop: '■ Melodie stoppen',
    melodyImport: 'Datei laden',
    melodyFileAria: 'Melodiedatei laden',
    melodyTextToggle: 'Notentext',
    melodyClear: 'Leeren',
    melodyTextLabel: 'Noten als Text',
    melodyTextPlaceholder: 'D4 F4 E4 D4 oder C5:Q. D5:E E5:H | F5:H. E5:E D5:E',
    melodyApplyText: 'In Partitur übernehmen',
    textApplied: 'In die Partitur übernommen.',
    textModified: 'Text geändert',
    loadedCantus: '{name} als einzelne Melodie geladen.',
    loadedFile: '{name} geladen.',
    loadedPolyphony: '{name} geladen ({voices} Stimmen).',
    importCantusSwitchLabel: 'Stimme für oberen Editor',
    settingsTitle: 'Besetzung',
    rangeEditTitle: 'Stimmumfang bearbeiten',
    rangeMinLabel: 'Tiefster',
    rangeMaxLabel: 'Höchster',
    rangeResetLabel: 'Standardumfang wiederherstellen',
    ensembleAria: 'Ensemble-Vorlage',
    ensembleCustom: 'Individuell',
    modeLabel: 'Modus',
    tonicLabel: 'Grundton',
    tonicAuto: 'Automatisch',
    tonicTransposeTitle: 'Melodie in gewählten Grundton transponieren',
    autoTransposeLabel: 'Vorgabe an die Stimmlage anpassen',
    musicaFictaLabel: 'Musica Ficta (Kadenz-Leittöne & Picardische Terz)',
    halfBarHarmonyLabel: 'Zusätzliche Akkordwechsel auf Schlag 3 erlauben',
    internalRestsLabel: 'Eine Pause innerhalb einer Stimme (zählt als Gelb, §18)',
    effortLabel: 'Gründlichkeit',
    solveBtn: 'Kontrapunkt berechnen',
    cancelBtn: 'Abbrechen',
    livePreviewLabel: 'Suche im Notenbild verfolgen',
    livePreviewNoWorker: 'Die Vorschau benötigt einen Browser-Worker.',
    searchPreviewTitle: 'Suche im Notenbild',
    searchWaiting: 'Warte auf den ersten Zwischenstand …',
    phaseSkeleton: 'Harmoniegerüst',
    phaseFlorid: 'Ausarbeitung der Gegenstimmen',
    phaseLns: 'Feinpolitur',
    phaseFoundation: 'Grundsatz für Spezies 5',
    phaseProfile: 'Regelprofil',
    phaseRepair: 'Schlusskorrekturen',
    phaseSplice: 'Einpassen um die Fixierungen',
    cameraFollow: 'Kamera folgen lassen',
    cameraRelease: 'Kamera lösen',
    addBar: 'Takt hinzufügen',
    outcomeSearching: 'Zwischenstand',
    outcomeDiscarded: 'Variante verworfen',
    outcomeAccepted: 'Verbesserung übernommen',
    resultTitle: 'Partitur',
    playBtn: '▶ Anhören',
    pauseBtn: '⏸ Pause',
    resumeBtn: '▶ Weiter',
    stopBtn: 'Stopp',
    closeEditorLabel: 'Editor schließen',
    mixerBtn: 'Mixer',
    mixerTitle: 'Mixer',
    mixerMute: 'Stumm',
    mixerSolo: 'Solo',
    mixerReset: 'Zurücksetzen',
    mixerVolume: 'Lautstärke',
    paneResizeHint: 'Am Rand ziehen zum Skalieren · Doppelklick zum Zurücksetzen',
    paneResizeEnsembleW: 'Breite der Besetzung anpassen',
    paneResizeCantusH: 'Höhe von Cantus und Partitur anpassen',
    paneResizeEnsembleH: 'Höhe der Besetzung anpassen',
    paneResizeScoreH: 'Höhe der Partitur anpassen',
    paneResizePaperH: 'Höhe der Notenfläche über der Regelprüfung anpassen',
    paneCollapseEnsemble: 'Besetzung einklappen',
    paneExpandEnsemble: 'Besetzung ausklappen',
    tempoAria: 'Tempo',
    exportAria: 'Partitur herunterladen',
    dlSatb: 'MusicXML · Stimmen',
    dlPiano: 'MusicXML · Klavier',
    dlMidi: 'MIDI',
    voiceMuteAria: 'Stimmen bei der Wiedergabe',
    ruleHeading: 'Regelprüfung',
    filterRulesAria: 'Regelhinweise filtern',
    thSeverity: 'Stufe',
    thRule: 'Regel',
    thVoices: 'Stimmen',
    thPosition: 'Position',
    thDiagnosis: 'Regelname & Diagnose',
    noViolations: 'Die Regelprüfung meldet 0 Befunde für dieses Ergebnis.',
    noFilteredViolations: 'Keine Einträge für den aktiven Stufenfilter.',
    statusStarting: 'Starte Kontrapunkt-Solver …',
    statusCanceled: 'Berechnung vom Benutzer abgebrochen.',
    statusNeedVoice: 'Aktiviere mindestens eine Begleitstimme.',
    statusBestEffort: 'Suche mit Regelkonflikten beendet',
    statusFewest: 'Kein Satz ganz ohne Warnung gefunden, dies ist der mit den wenigsten',
    errorPrefix: 'Fehler: ',
    solverNoticePrefix: 'Solver-Hinweis: ',
    voiceGlobal: 'Satz / Harmonie',
    barWord: 'Takt',
    barsWord: 'Takte',
    beatWord: 'Schlag',
    scoreFixedLabel: 'Vorgabe',
    redSingular: 'Regelverstoß',
    redPlural: 'Regelverstöße',
    yellowSingular: 'Warnung (Gelb)',
    yellowPlural: 'Warnungen (Gelb)',
    greenSingular: 'Stilhinweis',
    greenPlural: 'Stilhinweise',
    strictSingular: 'Strenger-Satz-Hinweis',
    strictPlural: 'Strenger-Satz-Hinweise',
    summaryRed: 'Rot',
    summaryYellow: 'Gelb',
    summaryGreen: 'Grün',
    semitoneSingular: 'Halbton',
    semitonePlural: 'Halbtöne',
    extraHarmonySingular: 'zusätzlicher Harmoniewechsel',
    extraHarmonyPlural: 'zusätzliche Harmoniewechsel',
    errOverlap: 'Dort liegt bereits eine Note. Wähle einen kürzeren Notenwert oder lösche sie zuerst.',
    errMidiRange: 'Diese Tonhöhe liegt außerhalb des MIDI-Tonumfangs.',
    errTiePitch: 'Ein Haltebogen verbindet zwei Töne gleicher Höhe.',
    errTransposeRange: 'Transposition überschreitet den zulässigen Tonbereich.',
    errInvalidNote: '„{token}“ ist kein Notenname.',
    scoreAriaSingle: 'Partitur, Takt {first} bis {last}',
    scoreAriaPreview: 'Suchvorschau, Takt {first} bis {last}',
    chipSpecies: 'Spezies {n}',
    chipFixed: 'Vorgabe',
    pickupAuto: 'Auftakt ({len})',
  },
});

export function t(key, vars = {}, lang = currentLang) {
  const table = DICT[lang] || DICT.en;
  let str = table[key] ?? DICT.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

export function voiceName(id, lang = currentLang) {
  const map = VOICE_NAMES_I18N[lang] || VOICE_NAMES_I18N.en;
  return map[id] ?? `V${id}`;
}

export function nctLabel(type, lang = currentLang) {
  const map = NCT_LABELS_I18N[lang] || NCT_LABELS_I18N.en;
  return map[type] ?? '';
}

export function severityInfo(sev, lang = currentLang) {
  const map = SEVERITY_I18N[lang] || SEVERITY_I18N.en;
  return map[sev] ?? SEVERITY_I18N.en.green;
}

export function formatSpelling(spelling, lang = currentLang, includeOctave = true) {
  if (!spelling) return '';
  const { step, alter = 0, octave } = spelling;
  let name;
  if (lang === 'de') {
    if (step === 'B') {
      if (alter === 0) name = 'H';
      else if (alter === -1) name = 'B';
      else if (alter === -2) name = 'Bes';
      else name = `H${'is'.repeat(alter)}`;
    } else if (alter < 0) {
      const base = (step === 'E' || step === 'A') ? step : step;
      if (alter === -1) name = (step === 'E' || step === 'A') ? `${base}s` : `${base}es`;
      else name = (step === 'E' || step === 'A') ? `${base}ses` : `${base}eses`;
    } else if (alter > 0) {
      name = `${step}${'is'.repeat(alter)}`;
    } else {
      name = step;
    }
  } else {
    name = `${step}${alter < 0 ? 'b'.repeat(-alter) : '#'.repeat(alter)}`;
  }
  return includeOctave && octave != null ? `${name}${octave}` : name;
}

export function formatKeyLabel(keyCtx, lang = currentLang) {
  if (!keyCtx) return '';
  if (lang !== 'de') return keyCtx.label;
  return keyCtx.labelDe;
}

export const ARTINFUSER_RULES_EN = Object.freeze({
  // RED — Strictly Prohibited
  R06_NCT:         'Unresolved or prohibited non-chord tone',
  R08_CHORD:       'Prohibited chord or second-inversion (6/4) triad',
  R11_RANGE:       'Note outside allowed vocal range',
  R11_DISBAL_RED:  'Prolonged register imbalance (> 3 half notes)',
  R17_RHYTHM:      'Species rhythm, rest, or final-measure violation',
  R25_LEAP_RED:    'Large leap (6th/8ve) without contrary compensation / invalid leap sequence',
  R27_MEL_INT:     'Prohibited melodic interval (chromatic, aug/dim, 7th, >8ve)',
  R28_TRITONE:     'Unresolved melodic tritone within 3–4 notes',
  R31_REPEAT_RED:  'Prohibited immediate note repetition',
  R32_MOTIF_RED:   'Immediate 2-note motif repetition (SP1/4) or stepwise stagnation (5 notes)',
  R36_CHROM_RED:   'Harsh cross-relation between chord tones / chromatic clash',
  R42_PAR_5_8:     'Direct or contrary parallel fifths, octaves, or unisons (incl. d5→P5)',
  R43_BATTUTA:     'Consecutive after-beat fifths or octaves (< 1 bar apart)',
  R44_HIDDEN_OUT:  'Hidden fifth or octave between outer voices on downbeat',
  R47_SIM_2ND:     'Similar motion into a minor or unprepared major second',
  R48_START_NOTE:  'Voice entry with non-chord tone or harsh dissonance',
  R50_CROSS_RED:   'Prohibited voice crossing (non-adjacent, 2-voice, outer bars, or >1.5 bars)',
  R52_DOUBLING:    'Prohibited doubling (leading tone, suspension, or non-chord tone)',
  R53_UNISON_RED:  'Prohibited unison on downbeat or approached by similar motion',
  R54_FOURTH:      'Prohibited harmonic fourth above the bass',
  R55_TRITONE:     'Prohibited or unresolved harmonic tritone',
  R57_CADENCE:     'Required structural harmony missing (opening I, penultimate V/VII6, final I)',
  R58_AMBIGUOUS:   'Ambiguous chord onset (no chord tone on beat 1)',
  R64_SUS_RES:     'Suspension resolution disturbed by dissonance or doubled in similar motion',
  R65_SUS_CLASH:   'Suspension sounds simultaneously with its tone of resolution',
  R67_VERT_DISS:   'Prohibited vertical dissonance between voices',
  R68_DNT_UNISON:  'Double neighbor tone (DNT) resolves directly into a unison',

  // YELLOW — Medium Priority / Exceptions
  Y06_LT_RES:      'Leading tone does not resolve stepwise upward into tonic',
  Y11_DISBAL:      'Register imbalance between 1 and 1.5 bars',
  Y17_SYNC_BREAK:  'Broken syncopation in Species 4 (max. 1 per 10 bars)',
  Y17_SYNC_SERIES: 'More than one broken syncopation within 10 bars (Species 4)',
  Y17_DIVIDED:     'Whole note divided where the chord changes (Species 1 under a song)',
  Y18_SIM_START:   'Simultaneous entry of moving voices',
  Y18_REST:        'Rest within a counterpoint voice',
  Y55_TRITONE:     'Harmonic tritone in an inner voice not resolved by step',
  Y18_SP5_ENTRY:   'Unusual entry rhythm in florid voice',
  Y19_SP5_END:     'Florid final bar with shortened closing note',
  Y21_SP5_RHYTHM:  'Rhythm outside standard florid bar patterns',
  Y21_SP5_WHOLE:   'Whole note inside an interior florid measure',
  Y21_SP5_QUAVERS: 'Eighth notes outside a stepwise pair',
  Y23_SP5_REPEAT:  'Identical rhythm in adjacent measures',
  Y61_DISSONANCE:  'Dissonance neither passing tone nor prepared suspension',
  Y63_SP5_RES:     'Short or eighth-ornamented suspension resolution',
  Y66_HALF_NEIGHBOR:'Half-note neighbor tone (a non-chord tone this long may only pass on by step)',
  Y66_SP5_DOWNBEAT:'Passing or neighbor tone on a strong beat',
  Y67_NCT_CLASH:   'Harsh non-chord tone dissonance or simultaneous non-chord tone clash',
  Y68_SP5_LENGTH:  'Unusual note durations in double neighbor or cambiata',
  Y24_STEPS:       'Excessively long stepwise scalar run',
  Y25_LEAPS:       'High leap density, missing fifth compensation, or consecutive same-direction leaps',
  Y26_BAR_LEAP:    'Unprepared leap across the barline',
  Y28_TRITONE_LEN: 'Melodic tritone with prolonged or repeated target note without resolution',
  Y31_SP1_REPEAT:  'Note repetition in Species 1 or anticipation',
  Y32_MELODY:      'Melodic stagnation, motif repetition, pitch excess, or double climax',
  Y35_MEL_MINOR:   'Melodic minor degree usage (#6/♮7) or close cross-relation',
  Y39_ALL_SIM:     'All voices move in the same direction to the next chord',
  Y40_PAR_3_6:     'More than 3 consecutive parallel thirds, fourths, or sixths',
  Y43_UPBEAT_5_8:  'Close fifths/octaves on weak beat in similar motion',
  Y44_UPBEAT_OUT:  'Hidden fifths or octaves on a weak beat or approached by leaps involving an inner voice',
  Y46_DISS_MOTION: 'Successive seconds, sevenths or ninths, or similar motion into one of these intervals',
  Y50_OVERLAP:     'Voice overlap or unfavorable introduction of voice crossing',
  Y52_TRITONE_DBL: 'Doubling of a harmonic tritone tone without contrary resolution',
  Y53_UNISON_4V:   'Unison of neighbouring voices on the downbeat, or its approach',
  Y57_MOD_CAD:     'Premature cadence effect (V→I) or modulating chord progression',
  Y58_INCOMPLETE:  'Incomplete chord (missing third or root/fifth)',
  Y59_HARM_RHYTHM: 'Same harmony repeated across barline',
  Y63_SUS_PREP:    'Suspension resolving to 5th/8ve prepared from 5th/8ve, or 4th preparation (2v)',
  Y70_PDD:         'Passing dissonance on downbeat (PDD)',

  // GREEN — Aesthetic & Polyphonic Polish
  G11_EXTREME:     'Boundary pitch of vocal range',
  G11_DISBAL:      'Brief register imbalance (< 1 bar)',
  G20_SP5_MIX:     'Florid voice combined with Species 2, 3, or 4',
  G25_SP5_THIRDS:  'Two consecutive same-direction leaps of a third in Species 5',
  G25_TWO_THIRDS:  'Two consecutive same-direction leaps of a third (SP1/SP4)',
  G26_OPEN_LEAP:   'Large opening leap across the barline',
  G32_CLIMAX:      'Melodic climax pitch reached multiple times in a voice',
  G32_MOTIF_SP3:   'Immediate 2-note motif repetition in Species 3',
  G37_SIMILAR:     'Both outer voices rise or fall together into the downbeat',
  G50_CROSSING:    'Brief voice crossing between adjacent voices',
  G57_ENTRY:       'Entry on the third without syncopation',
    G57_END:         'Outer voice ending on the third or fifth',
    G57_MOD_SEQ:     'Modulating chord progression',
  G58_FULL_TRIAD:  'Triad missing full 3-voice chord tones (root, 3rd, 5th recommended)',
});

export function translateRuleTitle(code, fallbackDe = '', lang = currentLang) {
  if (lang === 'de') return fallbackDe || '';
  return ARTINFUSER_RULES_EN[code] || fallbackDe || code;
}

export function translateLocation(v, lang = currentLang) {
  if (!v) return '';
  if (lang === 'de') return v.location || '';
  if (v.step == null || v.step < 0 || v.measure == null) return 'Global';
  const beat = v.beat;
  if (beat == null) return v.location || '';
  if (!Number.isInteger(beat)) return `Bar ${v.measure}, Beat ${Math.floor(beat)} &`;
  return `Bar ${v.measure}, Beat ${beat}`;
}

const DIAGNOSTIC_RULES_EN = [
  [/muss in 3\/4 mit Pause auf Schlag 2 oder 3 einsetzen/g, 'must enter after a rest on beat 2 or 3 in 3/4'],
  [/Unvollständiger Akkord (.+?) \(Terz \+ Grundton\/Quinte erforderlich ab 3 Stimmen/g, 'Incomplete chord $1 (three or more voices require the third and either the root or the fifth'],
  [/Akkord (.+?) im vorletzten Takt sollte ab 3 Stimmen alle 3 Akkordtöne enthalten/g, 'With three or more voices, chord $1 in the penultimate bar should include all three chord tones'],
  [/Pause innerhalb der Stimme ist verboten/g, 'Rest inside voice is prohibited'],
  [/enthält keine Noten\./g, 'contains no notes.'],
  [/endet vor Stückende\./g, 'ends before the end of the piece.'],
  [/eine Ganze im Schlusstakt wird bevorzugt/g, 'a whole note in the final bar is preferred'],
  [/Schlusstakt muss eine Ganze Note sein/g, 'final measure must be a whole note'],
  [/muss ohne Pause auf Takt 1 Schlag 1 beginnen/g, 'must start on Bar 1 Beat 1 without a rest'],
  [/nur Ganze Noten erlaubt/g, 'only whole notes allowed'],
  [/muss in 3\/4 auf Schlag 2 oder 3 einsetzen/g, 'must enter on Beat 2 or 3 in 3/4'],
  [/in 3\/4 sind nur Viertelnoten erlaubt/g, 'only quarter notes are allowed in 3/4'],
  [/muss nach (?:einer halben|halber) Pause auf Schlag 3 einsetzen/g, 'must enter on Beat 3 after a half rest'],
  [/nur Halbe Noten erlaubt/g, 'only half notes allowed'],
  [/muss mit Pause beginnen/g, 'must start with a rest'],
  [/Beginn nach halber Pause auf Schlag 3 nicht empfohlen/g, 'entry after a half rest on Beat 3 is discouraged'],
  [/nur Viertelnoten bis vor dem Schlusstakt erlaubt/g, 'only quarter notes allowed before the final bar'],
  [/unzulässige Notendauer in Synkopen-Spezies/g, 'invalid note duration in syncopation species'],
  [/Synkope in Takt (\d+) unterbrochen/g, 'syncopation broken in Bar $1'],
  [/mehr als 1 Synkopen-Unterbrechung innerhalb von 10 Takten ist verboten/g, 'more than 1 syncopation break within 10 bars is prohibited'],
  [/außerhalb Stimmumfang/g, 'outside vocal range'],
  [/Grenzton (\S+) nahe am Rand des Stimmumfangs\./g, 'boundary pitch $1 near the edge of vocal range.'],
  [/Die Kombination von Spezies 5 mit Spezies 2, 3 oder 4 ist zulässig und stilistisch seltener/g, 'Combining Species 5 with Species 2, 3, or 4 is permitted though stylistically rarer'],
  [/(\d+) bewegte Stimmen setzen gleichzeitig ein/g, '$1 moving voices enter simultaneously'],
  [/Register-Disbalance \(tiefstes \+ höchstes Register gleichzeitig\) über (\S+) Viertel \(> 3 Halbe/g, 'Register imbalance (lowest + highest register simultaneously) over $1 quarters (> 3 half notes'],
  [/Kurze Register-Disbalance über (\S+) Viertel \(< 1 Takt/g, 'Brief register imbalance over $1 quarters (< 1 bar'],
  [/Register-Disbalance über (\S+) Viertel/g, 'Register imbalance over $1 quarters'],
  [/Keine gültige Harmonie zugeordnet\./g, 'No valid harmony assigned.'],
  [/Verbotener Akkord (\S+)/g, 'Prohibited chord $1'],
  [/Verminderter Dreiklang (\S+) in Grundstellung verboten/g, 'Diminished triad $1 in root position is prohibited'],
  [/Septakkord (\S+) außerhalb der 4-stimmigen Penultima nicht erlaubt/g, 'Seventh chord $1 is not allowed outside the 4-voice penultimate bar'],
  [/Eine zweite Harmonie setzt im vorletzten Takt in (\S+) erst ab Schlag (\d+) ein/g, 'A second harmony in the penultimate bar in $1 may start only from Beat $2'],
  [/Mehr als eine Harmonie in Takt (\d+) \(nur im vorletzten Takt erlaubt/g, 'More than one harmony in Bar $1 (allowed only in the penultimate bar'],
  [/Zweiter Akkord im vorletzten Takt darf in (\S+) erst ab Schlag (\d+) beginnen/g, 'Second chord in penultimate bar in $1 may start only from Beat $2'],
  [/Erster Takt muss Tonika in Grundstellung sein \(ist ([^,)]+)/g, 'First bar must be tonic in root position (found $1'],
  [/Schlusstakt muss Tonika in Grundstellung sein \(ist ([^,)]+)/g, 'Final bar must be tonic in root position (found $1'],
  [/Penultima-Akkord muss V, V6 oder VII6 sein \(ist ([^,)]+)/g, 'Penultimate chord must be V, V6, or VII6 (found $1'],
  [/Leitton fehlt im Penultima-Akkord (\S+)/g, 'Leading tone missing in penultimate chord $1'],
  [/Kein einziger Akkordton auf dem ersten Schlag der Harmonie/g, 'No chord tone on the first beat of the harmony'],
  [/Quinte im Bass erzeugt verbotenen Quartsextakkord/g, 'Fifth in the bass creates a prohibited 6/4 chord'],
  [/Basston (\S+) widerspricht der Umkehrung von (\S+)/g, 'Bass pitch $1 contradicts the inversion of $2'],
  [/Septakkord (\S+) im vorletzten Takt benötigt Grundton, Terz und Septime/g, 'Seventh chord $1 in penultimate bar requires root, third, and seventh'],
  [/Akkord (\S+) ohne alle 3 Dreiklangstöne \(§58 Empfehlung\)\./g, 'Chord $1 missing one of the 3 triad pitches (§58 recommendation).'],
  [/Zweistimmiger Penultima-Akkord (\S+) sollte mindestens 2 verschiedene Akkordtöne auf Schlag 1 enthalten/g, 'Two-voice penultimate chord $1 should have at least 2 distinct chord tones on Beat 1'],
  [/Septime (\S+) von (\S+) muss schrittweise abwärts auflösen/g, 'Seventh $1 of $2 must resolve stepwise downward'],
  [/Gleicher Akkord \(([^)]+)\) über den Taktstrich wiederholt/g, 'Same chord ($1) repeated across the barline'],
  [/Gleiche Harmoniestufe dreimal in Folge/g, 'Same harmonic degree three times in a row'],
  [/Modulierende Folge ([^ ]+ → [^ ]+) in Grundstellung in Melodisch Moll/g, 'Modulating progression $1 in root position in Melodic Minor'],
  [/Modulierende Folge ([^ ]+ → [^ ]+) in Grundstellung/g, 'Modulating progression $1 in root position'],
  [/Vorzeitige Schlusswirkung durch V→I mit Oktave der Außenstimmen auf Takt-Eins/g, 'Premature cadence effect from V→I with outer-voice octave on downbeat'],
  [/erster Ton \(([^)]+)\) muss ein Akkordton sein/g, 'first note ($1) must be a chord tone'],
  [/Beginn mit Terz statt Grundton\/Quinte nur im Ausnahmefall/g, 'starting on the 3rd instead of root/5th is exceptional'],
  [/\(Außenstimme\): sollte auf dem Grundton schließen/g, '(outer voice): should close on the tonic root'],
  [/Note darf nicht gleichzeitig über zwei Taktstriche gebunden sein/g, 'note may not be tied across two barlines simultaneously'],
  [/harmoniefremde Note (\S+) nicht regelkonform ein-\/ausgeführt/g, 'non-chord tone $1 not properly approached or left'],
  [/aufsteigende Ganzton-PDD auf Takt-Eins ist verboten/g, 'ascending whole-tone PDD on downbeat is prohibited'],
  [/aufsteigende Ganzton-PDD zwischen verschiedenen Harmonien/g, 'ascending whole-tone PDD between different harmonies'],
  [/Durchgangsdissonanz auf Takt-Eins/g, 'passing dissonance on downbeat'],
  [/Antizipation vor dem Schlusstakt/g, 'anticipation before the final bar'],
  [/kurze oder mit Achteln verzierte Vorhaltsauflösung/g, 'short or eighth-ornamented suspension resolution'],
  [/Durchgangs- oder Wechselnote auf der schweren Zählzeit/g, 'passing or neighbor tone on a strong beat'],
  [/Dauer der Töne in Doppelwechselnote oder Cambiata/g, 'note durations in double neighbor or cambiata'],
  [/Leitton (\S+) darf als letzte Note des vorletzten Taktes keine harmoniefremde Note sein/g, 'leading tone $1 may not be a non-chord tone on the last note of the penultimate bar'],
  [/leiterfremder Ton/g, 'non-diatonic pitch'],
  [/unmittelbare Tonwiederholung (\S+) verboten/g, 'immediate note repetition $1 prohibited'],
  [/mehr als eine Tonwiederholung innerhalb von 10 Noten/g, 'more than one note repetition within 10 notes'],
  [/Tonwiederholung sollte möglichst vermieden werden/g, 'note repetition should be avoided if possible'],
  [/chromatischer Halbton/g, 'chromatic half step'],
  [/übermäßiges\/vermindertes melodisches Intervall/g, 'augmented/diminished melodic interval'],
  [/verbotener Sprung/g, 'prohibited leap'],
  [/Oktavsprung vom\/zum Leitton verboten/g, 'octave leap from/to leading tone prohibited'],
  [/großer Anfangssprung über den Taktstrich/g, 'large opening leap across the barline'],
  [/unvorbereiteter Sprung über den Taktstrich/g, 'unprepared leap across barline'],
  [/Leitton (\S+) löst sich nach Tonika nicht schrittweise aufwärts auf/g, 'leading tone $1 does not resolve stepwise upward to tonic'],
  [/unmittelbar neben VII♮ in Melodisch Moll/g, 'immediately adjacent to ♮7 in Melodic Minor'],
  [/Akkordton VI# \(([^)]+)\) außerhalb aufsteigender Stufenbewegung/g, 'chord tone #6 ($1) outside ascending stepwise motion'],
  [/Akkordton VII♮ \(([^)]+)\) außerhalb absteigender Stufenbewegung/g, 'chord tone ♮7 ($1) outside descending stepwise motion'],
  [/alterierte und nicht-alterierte Form derselben Stufe \(Akkordtöne\) zu dicht im selben Takt/g, 'altered and unaltered form of the same degree (chord tones) too close in the same bar'],
  [/alterierte und nicht-alterierte Form derselben Stufe ohne ausreichenden Abstand/g, 'altered and unaltered form of the same degree without sufficient separation'],
  [/mehr als (\d+) Schritte in gleicher Richtung/g, 'more than $1 steps in the same direction'],
  [/mehr als (\d+) Stufenbewegungen in Folge/g, 'more than $1 consecutive steps'],
  [/zu hohe Sprungdichte \((\d+) Sprünge in (\d+) Noten/g, 'excessive leap density ($1 leaps in $2 notes'],
  [/mehr als (\d+) aufeinanderfolgende Sprünge \((\d+) Sprünge in Folge/g, 'more than $1 consecutive leaps ($2 leaps in a row'],
  [/mehrfacher Oktavsprung in einer Stimme/g, 'multiple octave leaps in one voice'],
  [/große Sprünge \(≥ Sexte\) zu dicht hintereinander in/g, 'large leaps (≥ 6th) too close together in'],
  [/zwei gleichgerichtete Sprünge umreißen Dissonanz\/weiten Rahmen/g, 'two same-direction leaps outline a dissonance or wide span'],
  [/zwei gleichgerichtete Terzsprünge \(([^)]+)\) nicht ausgeglichen/g, 'two same-direction leaps of a 3rd ($1) not compensated'],
  [/zwei gleichgerichtete Terzsprünge/g, 'two same-direction leaps of a 3rd'],
  [/zwei gleichgerichtete Sprünge/g, 'two same-direction leaps'],
  [/zwei aufeinanderfolgende Sext-\/Oktavsprünge/g, 'two consecutive 6th/8ve leaps'],
  [/Sext-\/Oktavsprung \(([^)]+)\) nicht sofort in Gegenrichtung verlassen/g, '6th/8ve leap ($1) not left immediately in contrary motion'],
  [/unvorbereiteter Sext-\/Oktavsprung in den Schlusston/g, 'unprepared 6th/8ve leap into the final note'],
  [/Sext-\/Oktavsprung \(([^)]+)\) nicht aus der Gegenrichtung vorbereitet/g, '6th/8ve leap ($1) not prepared from the contrary direction'],
  [/Quintsprung \(([^)]+)\) ohne unmittelbare Gegenbewegung/g, 'leap of a 5th ($1) without immediate contrary motion'],
  [/Quintsprung \(([^)]+)\) nicht ausgeglichen/g, 'leap of a 5th ($1) not compensated'],
  [/Sextsprung \(([^)]+)\) nicht schrittweise ausgeglichen/g, 'leap of a 6th ($1) not stepwise compensated'],
  [/Oktavsprung \(([^)]+)\) nicht schrittweise ausgeglichen/g, 'octave leap ($1) not stepwise compensated'],
  [/unaufgelöster melodischer Tritonusrahmen/g, 'unresolved melodic tritone outline'],
  [/melodischer Tritonus \(([^)]+)\) mit verlängerter\/wiederholter Zielnote ohne Auflösung/g, 'melodic tritone ($1) with prolonged/repeated target note without resolution'],
  [/unmittelbare 2-Ton-Motivwiederholung in (\S+) verboten/g, 'immediate 2-note motif repetition in $1 prohibited'],
  [/unmittelbare 2-Ton-Motivwiederholung/g, 'immediate 2-note motif repetition'],
  [/dreifache unmittelbare Wiederholung einer (\d+)-Ton-Gruppe/g, 'triple immediate repetition of a $1-note group'],
  [/(\d+)-Ton-Motiv dreimal auf gleicher Zählzeit wiederholt/g, '$1-note motif repeated three times on the same beat'],
  [/(\d+) Grundtöne innerhalb von (\d+) Noten in einer Außenstimme/g, '$1 tonic notes within $2 notes in an outer voice'],
  [/Stagnation – 5 aufeinanderfolgende Noten innerhalb einer Sekunde/g, 'stagnation — 5 consecutive notes within a second'],
  [/Stagnation – (\d+) Noten innerhalb einer Terz/g, 'stagnation — $1 notes within a third'],
  [/Stagnation – (\d+) Noten innerhalb einer Quarte/g, 'stagnation — $1 notes within a fourth'],
  [/derselbe Ton 5-mal innerhalb von 9 Noten/g, 'same pitch 5 times within 9 notes'],
  [/melodischer Hochpunkt (\S+) mehrfach erreicht/g, 'melodic climax $1 reached multiple times'],
  [/Gleichzeitige Tonwiederholung in allen Stimmen ist verboten/g, 'Simultaneous note repetition in all voices is prohibited'],
  [/Alle Stimmen bewegen sich in gleicher Richtung zum neuen Akkord/g, 'All voices move in the same direction to the new chord'],
  [/Leittonverdopplung auf dem ersten Schlag des Akkords verboten/g, 'Leading-tone doubling on the first beat of the chord is prohibited'],
  [/Verdoppelter Leitton am Akkordende ohne gegenläufige Auflösung/g, 'Doubled leading tone at chord end without contrary resolution'],
  [/Gleichzeitiger chromatischer Querstand zweier Akkordtöne in Melodisch Moll/g, 'Simultaneous chromatic cross-relation of two chord tones in Melodic Minor'],
  [/Naher chromatischer Querstand zweier Akkordtöne zwischen/g, 'Close chromatic cross-relation of two chord tones between'],
  [/Naher chromatischer Querstand zweier Akkordtöne in Innenstimmen/g, 'Close chromatic cross-relation of two chord tones in inner voices'],
  [/Verdopplung des Tritonustons (\S+) bei gleichzeitig klingendem Tritonus/g, 'Doubling of tritone pitch $1 while tritone sounds simultaneously'],
  [/Verdopplung eines dissonanten Vorhaltstons ist verboten/g, 'Doubling of a dissonant suspension pitch is prohibited'],
  [/Vorhalt \(([^)]+)\) klingt gleichzeitig mit seinem Auflösungston \(([^,)]+)/g, 'Suspension ($1) sounds simultaneously with its tone of resolution ($2'],
  [/Verbotene Stimmkreuzung zwischen/g, 'Prohibited voice crossing between'],
  [/Kurze Stimmkreuzung benachbarter Stimmen/g, 'Brief voice crossing of adjacent voices'],
  [/Stimmkreuzung durch gleichgerichtete Sprünge eingeführt/g, 'Voice crossing introduced by same-direction leaps'],
  [/Stimmkreuzung benachbarter Stimmen länger als 1,5 Takte/g, 'Voice crossing of adjacent voices longer than 1.5 bars'],
  [/Stimmüberlappung zwischen/g, 'Voice overlap between'],
  [/Einklang der beiden tiefsten Stimmen auf Takt-Eins/g, 'Unison between the two lowest voices on the downbeat'],
  [/Einklang auf Takt-Eins außerhalb des ersten\/letzten Taktes verboten/g, 'Unison on downbeat outside first/last bar is prohibited'],
  [/Gerade Bewegung in den Einklang auf Takt-Eins verboten/g, 'Similar motion into a unison on downbeat is prohibited'],
  [/Gerade Bewegung in den Einklang auf leichter Zählzeit/g, 'Similar motion into a unison on a weak beat'],
  [/Schiefe Bewegung in den Einklang aus einer kleinen Sekunde verboten/g, 'Oblique motion into a unison from a minor second is prohibited'],
  [/Schiefe Bewegung in den Einklang aus einer Sekunde/g, 'Oblique motion into a unison from a second'],
  [/Doppelwechselnote \(DNT\) mündet direkt in einen Einklang/g, 'Double neighbor tone (DNT) resolves directly into a unison'],
  [/Unzulässige harmonische Quarte über dem Bass/g, 'Prohibited harmonic fourth above the bass'],
  [/Harmonischer Tritonus zweier Akkordtöne in Kirchentonart verboten/g, 'Harmonic tritone between two chord tones in church mode is prohibited'],
  [/Harmonischer Tritonus zweier Akkordtöne mit dem Bass verboten/g, 'Harmonic tritone between chord tones involving the bass is prohibited'],
  [/Vertikale Dissonanz zweier Akkordtöne/g, 'Vertical dissonance between two chord tones'],
  [/Stimme beginnt mit scharfer vertikaler Dissonanz/g, 'Voice enters with harsh vertical dissonance'],
  [/Gerade Bewegung in eine kleine Sekunde verboten/g, 'Similar motion into a minor second is prohibited'],
  [/Gerade Bewegung in eine vorbereitete große Sekunde/g, 'Similar motion into a prepared major second'],
  [/Gerade Bewegung in eine unvorbereitete große Sekunde verboten/g, 'Similar motion into an unprepared major second is prohibited'],
  [/Gerade Bewegung der Außenstimmen in Septime\/None/g, 'Similar motion of outer voices into a 7th/9th'],
  [/Zwei harmoniefremde Töne dissonieren ohne Gegenbewegung/g, 'Two non-chord tones clash without contrary motion'],
  [/Harmonischer Tritonuston (\S+) \(([^)]+)\) löst sich nicht schrittweise regelgerecht auf/g, 'Harmonic tritone pitch $1 ($2) does not resolve stepwise properly'],
  [/Verbotene ([^ ]+) zwischen/g, 'Prohibited $1 between'],
  [/Verbotene Folge verminderte → reine Quinte/g, 'Prohibited diminished → perfect fifth progression'],
  [/Quinte → verminderte Quinte im 2-stimmigen Satz verboten/g, 'Perfect fifth → diminished fifth prohibited in 2-voice writing'],
  [/Verdeckte (Oktave|Quinte) der Außenstimmen auf Takt-Eins/g, 'Hidden $1 between outer voices on downbeat'],
  [/Verdeckte (Oktave|Quinte) der Außenstimmen auf leichter Zählzeit/g, 'Hidden $1 between outer voices on weak beat'],
  [/Gerade Sprungbewegung in (Oktave|Quinte) ohne gemeinsamen Ton/g, 'Similar leap into $1 without common tone'],
  [/Gerade Bewegung der Außenstimmen auf Takt-Eins \(Gegenbewegung bevorzugt/g, 'Similar motion of outer voices on downbeat (contrary motion preferred'],
  [/Mehr als 3 parallele Terzen in Folge/g, 'More than 3 consecutive parallel thirds'],
  [/Mehr als 3 parallele Quarten in Folge/g, 'More than 3 consecutive parallel fourths'],
  [/Mehr als 3 parallele Sexten in Folge/g, 'More than 3 consecutive parallel sixths'],
  [/Zwei aufeinanderfolgende Sekunden/g, 'Two consecutive seconds'],
  [/bei Stimmkreuzung/g, 'during voice crossing'],
  [/mit kleiner Sekunde/g, 'with minor second'],
  [/verboten\./g, 'prohibited.'],
  [/Aufeinanderfolgende Septimen\/Nonen zwischen den Außenstimmen/g, 'Consecutive sevenths/ninths between outer voices'],
  [/Aufeinanderfolgende scharfe Septime\/None ohne konsonierende Drittstimme/g, 'Consecutive harsh 7th/9th without consonant third voice'],
  [/Nachschlagende (Oktaven|Quinten) \(Abstand (\S+) Viertel < 1 Takt\) auf Takt-Eins/g, 'After-beat $1 (gap $2 quarters < 1 bar) on downbeat'],
  [/Nachschlagende (Oktaven|Quinten) auf gleicher (?:leichter )?Zählzeit \(Abstand (\S+) Viertel < 1 Takt/g, 'After-beat $1 on the same beat (gap $2 quarters < 1 bar'],
  [/Nahe (Oktaven|Quinten) auf gleicher leichter Zählzeit/g, 'Close $1 on the same weak beat'],
  [/Mehr als zwei parallele Akkorde in Ganzen Noten ohne Gegenbewegung/g, 'More than two parallel whole-note chords without contrary motion'],
  [/Vorhaltsvorbereitung als harmonische Quarte über dem Bass im zweistimmigen Satz/g, 'Suspension prepared as a harmonic fourth above the bass in two-voice writing'],
  [/Vorhalt löst sich in (Oktave|Quinte) auf nach Vorbereitung aus (Oktave|Quinte)/g, 'Suspension resolves into $1 after preparation from $2'],
  [/Vorhaltsauflösung \(([^)]+)\) verdoppelt (\S+) durch gerade Bewegung in die Oktave\/Prime/g, 'Suspension resolution ($1) doubles $2 by similar motion into an octave/unison'],
  [/unüblicher Einsatzrhythmus in Spezies 5/g, 'unusual entry rhythm in Species 5'],
  [/Ganze im Binnentakt gleichzeitig mit ganzen Noten in allen Stimmen/g, 'whole note in interior bar while all voices hold whole notes'],
  [/Ganze im Binnentakt als Ausnahme/g, 'whole note in interior bar as exception'],
  [/Taktform außerhalb der vorgesehenen Rhythmen/g, 'bar rhythm outside standard florid patterns'],
  [/gleicher Rhythmus in zwei benachbarten Takten/g, 'identical rhythm in two adjacent bars'],
  [/Achtel paarweise auf leichter Zählzeit und mit schrittweiser Ein- und Ausführung führen/g, 'use eighth notes in stepwise pairs on weak subdivisions'],
  [/\bund\b/g, 'and'],
  [/\bSopran\b/g, 'Soprano'],
  [/\bAlt\b/g, 'Alto'],
  [/\bBariton\b/g, 'Baritone'],
  [/\bOktaven\b/g, 'octaves'],
  [/\bQuinten\b/g, 'fifths'],
  [/\bOktave\b/g, 'octave'],
  [/\bQuinte\b/g, 'fifth'],
  [/\bTakt\b/g, 'Bar'],
  [/\bTakte\b/g, 'Bars'],
  [/\bSchlag\b/g, 'Beat'],
  // Solver progress phrases & parser diagnostics
  [/^Suche Harmoniegerüst für Spezies 5/g, 'Searching harmonic skeleton for Species 5'],
  [/^Spezies 5 · Rhythmus und Stimmführung/g, 'Species 5 · Rhythm and voice leading'],
  [/^Spezies 5 · Verbessere Stimmführung/g, 'Species 5 · Refining voice leading'],
  [/^Spezies 5 · Alternatives Harmoniegerüst (\d+) von (\d+)/g, 'Species 5 · Alternate harmonic skeleton $1 of $2'],
  [/^Spezies 5 fertig · Rot: (\d+) · Gelb: (\d+)/g, 'Species 5 complete · Red: $1 · Yellow: $2'],
  [/^Harmoniesuche für Vorgabemelodie/g, 'Searching harmonies for fixed melody'],
  [/^Begleitstimmen · Ebene/g, 'Accompaniment search · Tier'],
  [/^Vorgabemelodie · Feinpolitur/g, 'Fixed melody · Fine polishing'],
  [/^Suche Harmoniegerüst/g, 'Searching harmonic skeleton'],
  [/^Wähle Rhythmen & Ausarbeitung/g, 'Selecting rhythms & elaboration'],
  [/^Optimiere Stimmführung/g, 'Optimizing voice leading'],
  [/^Erstelle Kontrapunkt/g, 'Generating counterpoint'],
  [/^Fertigstellung/g, 'Finalizing score'],
  [/^Abgebrochen\./g, 'Canceled.'],
  [/^Imitation: Einsätze mit der ganzen Melodie/g, 'Imitation: entries with the whole melody'],
  [/^Imitation: Einsätze mit dem Anfang der Melodie/g, 'Imitation: entries with the beginning of the melody'],
  [/^Zu dieser Melodie und Besetzung wurde keine echte Imitation gefunden.*/g, 'No true imitation was found for this melody and these voices, so there is no setting. A shorter soggetto, fewer imitating voices or more effort may help.'],
  [/^Für eine Imitation muss die Melodie mit mindestens fünf Tönen.*/g, 'For imitation the melody has to begin with at least five notes without a rest, and the last of them must not be too short.'],
  [/^„Wie Cantus“ verträgt sich nicht mit Imitation.*/g, '“Follow cantus” does not go with imitation: after the soggetto the given voice goes on freely.'],
  [/^Eingabetext ist leer\./g, 'Input text is empty.'],
  [/^Ungültige MIDI-Datei/g, 'Invalid MIDI file'],
  [/^Keine gültige Melodiespur in der MIDI-Datei gefunden\./g, 'No valid melody track found in MIDI file.'],
  [/^Zu wenige Noten in MusicXML gefunden.*/g, 'Too few notes found in MusicXML (at least 3 bars required for Cantus Firmus).'],
  [/^Die Vorgabemelodie benötigt mindestens.*/g, 'Fixed melody requires at least 3 bars in quarter or eighth grid.'],
  [/^Die Vorgabemelodie enthält keine Noten\./g, 'Fixed melody contains no notes.'],
  [/^Die Töne der Vorgabemelodie dürfen sich nicht überlappen\./g, 'Notes in the fixed melody must not overlap.'],
  [/^Dort liegt bereits eine Note\..*/g, 'A note already occupies that position. Choose a shorter duration or delete it first.'],
  [/^Transposition überschreitet den zulässigen Tonbereich\./g, 'Transposition exceeds the valid pitch range.'],
  [/Zusätzlicher Harmoniewechsel im Takt/g, 'Additional harmony change in bar'],
  [/auf Schlag/g, 'on beat'],
  [/(\d+) Halbtöne transponiert/g, 'transposed by $1 semitones'],
  [/1 Halbton transponiert/g, 'transposed by 1 semitone'],
  [/liegt außerhalb des Stimmumfangs/g, 'lies outside vocal range'],
  [/Stufe (\d+)/g, 'Tier $1'],
  [/pausiert vor dem Wiedereinsatz \(§18\)/g, 'rests before re-entering (§18)'],
  [/Fertig/g, 'Done'],
];

export function translateDiagnosticDetail(text, lang = currentLang) {
  if (!text || lang === 'de') return text || '';
  let out = String(text);
  for (const [pattern, replacement] of DIAGNOSTIC_RULES_EN) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
