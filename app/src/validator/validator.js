/**
 * FROZEN ARTINFUSER COUNTERPOINT VALIDATOR (§§1–71, Species 1–4, 2–4 Voices, Any CF Voice)
 *
 * IMPORTANT ARCHITECTURAL GUARANTEE:
 * This module is the independent, immutable ground-truth evaluator ("Oracle").
 * Every rule carries its exact Artinfuser section (§), severity ('red' | 'yellow' | 'green'),
 * penalty weight, measure/beat location, and human-readable German explanation.
 *
 *  - 'red'    = Prohibited / High Priority (Artinfuser Red) -> Solver target is STRICTLY 0!
 *  - 'yellow' = Not recommended / Medium Priority (Artinfuser Yellow) -> Minimized heavily
 *  - 'green'  = Style & Polyphonic Quality (Artinfuser Green) -> Aesthetic optimization
 */
import { harmonicLeapException } from '../theory/barLeap.js';
import { VOCAL_RANGES, getVoiceRegister, VOICE_NAMES_DE } from '../theory/constants.js';
import { resolveMeter } from '../theory/meter.js';
import { floridEntriesForMeter, floridWholeForMeter, floridRhythmsForMeasure, measureRhythm, rhythmKey } from '../theory/floridRhythm.js';
import { mod12, analyzeInterval, diatonicPos, getIntervalLookup, pitchName, expectedTritoneResolutionPcs, modulatingProgression, isPitchAllowedForChord } from '../theory/key.js';
import { ensurePieceHarmonies, classifyAllVoiceNotes, isChordTonePitch, isChordToneAtStep, isFloridRole, knownVoice } from './nct.js';
import { heldPastBar, isChoraleSong, isSongLine, notesHeldOverBars, phraseEndNotes } from '../theory/phrase.js';
import { createDissonanceJudge, movesAsOne } from '../theory/dissonance.js';
import { quotedPassages, singsAlone } from '../theory/soggetto.js';

// Rules that already report a vertical clash; Y61 stays silent on the same step.
const VERTICAL_CLASH_RULES = new Set(['R06_NCT', 'R47_SIM_2ND', 'R54_FOURTH', 'R55_TRITONE', 'R67_VERT_DISS',
  'Y46_DISS_MOTION', 'Y66_SP5_DOWNBEAT', 'Y67_NCT_CLASH', 'Y70_PDD']);
const DISSONANCE_KINDS = {
  parallel: 'Zwei Dissonanzen folgen in gerader Bewegung aufeinander',
  leap: 'Eine Dissonanz wird im Sprung erreicht',
  attack: 'Zwei Stimmen schlagen eine Dissonanz gleichzeitig an',
  loose: 'Eine Dissonanz ist weder als Durchgang oder Wechselnote noch als vorbereiteter Vorhalt geführt',
  harsh: 'Ein Vorhalt reibt sich als kleine Sekunde oder None',
};
const DISSONANCE_ORDER = Object.keys(DISSONANCE_KINDS);

export const ARTINFUSER_RULES = Object.freeze({
  // RED — Strictly Prohibited (Core Contrapuntal & Harmonic Laws)
  R06_NCT:        { sec: '§6/§66-70', severity: 'red',    cost: 10000, title: 'Unaufgelöste oder unzulässige harmoniefremde Note' },
  R08_CHORD:      { sec: '§8/§56',    severity: 'red',    cost: 10000, title: 'Unzulässiger Akkord oder Quartsextakkord (6/4)' },
  R11_RANGE:      { sec: '§11',       severity: 'red',    cost: 10000, title: 'Ton außerhalb des zulässigen Stimmumfangs' },
  R11_DISBAL_RED: { sec: '§11',       severity: 'yellow', cost: 260,   title: 'Dauerhafte Register-Disbalance (> 3 Halbe)' },
  R17_RHYTHM:     { sec: '§17-§19',   severity: 'red',    cost: 10000, title: 'Rhythmus-, Pausen- oder Schlusstakt-Verstoß der Spezies' },
  R25_LEAP_RED:   { sec: '§25',       severity: 'red',    cost: 10000, title: 'Großer Sprung (6/8) ohne Gegenbewegung / unzulässige Sprungkette' },
  R27_MEL_INT:    { sec: '§27',       severity: 'red',    cost: 10000, title: 'Verbotenes melodisches Intervall (Chromatik, überm./verm., 7, >8)' },
  R28_TRITONE:    { sec: '§28',       severity: 'red',    cost: 10000, title: 'Unaufgelöster melodischer Tritonus in 3–4 Tönen' },
  R31_REPEAT_RED: { sec: '§31',       severity: 'red',    cost: 10000, title: 'Unmittelbare Tonwiederholung' },
  R32_MOTIF_RED:  { sec: '§32A/D',    severity: 'yellow', cost: 280,   title: 'Unmittelbare 2-Ton-Wiederholung (SP1/4) oder Sekund-Stagnation (5 Töne)' },
  R36_CHROM_RED:  { sec: '§36',       severity: 'red',    cost: 10000, title: 'Harter Querstand zweier Akkordtöne / chromatischer Konflikt' },
  R42_PAR_5_8:    { sec: '§42',       severity: 'red',    cost: 10000, title: 'Offene oder gegenläufige Quint-/Oktav-/Prim-Parallelen (inkl. d5→P5)' },
  R43_BATTUTA:    { sec: '§43',       severity: 'red',    cost: 10000, title: 'Nachschlagende Quinten/Oktaven (< 1 Takt Abstand)' },
  R44_HIDDEN_OUT: { sec: '§44',       severity: 'red',    cost: 10000, title: 'Verdeckte Quinten/Oktaven der Außenstimmen auf Takt-Eins' },
  R47_SIM_2ND:    { sec: '§47A',      severity: 'red',    cost: 10000, title: 'Gerade Bewegung in eine kleine oder unvorbereitete große Sekunde' },
  R48_START_NOTE: { sec: '§5/§48',    severity: 'red',    cost: 10000, title: 'Stimmeinsatz mit harmoniefremdem Ton oder scharfer Dissonanz' },
  R50_CROSS_RED:  { sec: '§50',       severity: 'red',    cost: 10000, title: 'Verbotene Stimmkreuzung (nicht-benachbart, 2-stimmig, Randtakt oder >1.5 Takte)' },
  R52_DOUBLING:   { sec: '§52',       severity: 'red',    cost: 10000, title: 'Verbotene Verdopplung (Leitton, Vorhalt oder harmoniefremder Ton)' },
  R53_UNISON_RED: { sec: '§53',       severity: 'red',    cost: 10000, title: 'Unzulässiger Einklang auf Takt-Eins oder durch gerade Bewegung' },
  R54_FOURTH:     { sec: '§54',       severity: 'red',    cost: 10000, title: 'Unzulässige harmonische Quarte über dem Bass' },
  R55_TRITONE:    { sec: '§55',       severity: 'red',    cost: 10000, title: 'Verbotener oder unaufgelöster harmonischer Tritonus' },
  R57_CADENCE:    { sec: '§57',       severity: 'red',    cost: 10000, title: 'Pflichtharmonie verletzt (Anfang I, Penultima V/VII6, Schluss I)' },
  R58_AMBIGUOUS:  { sec: '§58',       severity: 'red',    cost: 10000, title: 'Mehrdeutiger Akkordbeginn (kein Akkordton auf Zählzeit 1)' },
  R64_SUS_RES:    { sec: '§64',       severity: 'red',    cost: 10000, title: 'Vorhaltsauflösung gestört oder durch gerade Bewegung verdoppelt' },
  R65_SUS_CLASH:  { sec: '§65',       severity: 'red',    cost: 10000, title: 'Vorhalt klingt unzulässig gleichzeitig mit seinem Auflösungston' },
  R67_VERT_DISS:  { sec: '§46-47/§67',severity: 'red',    cost: 10000, title: 'Unzulässige oder scharfe vertikale Dissonanz zwischen Stimmen' },
  R68_DNT_UNISON: { sec: '§68',       severity: 'red',    cost: 10000, title: 'Doppelwechselnote (DNT) mündet direkt in einen Einklang' },

  // YELLOW — Medium Priority / Genuine Voice-Leading & Harmonic Weaknesses
  Y06_LT_RES:     { sec: '§6/§30',    severity: 'yellow', cost: 420, title: 'Leitton löst sich beim Übergang nach I nicht schrittweise aufwärts auf' },
  Y11_DISBAL:     { sec: '§11',       severity: 'green',  cost: 24,  title: 'Register-Disbalance zwischen 1 und 1,5 Takten' },
  Y17_SYNC_BREAK: { sec: '§17',       severity: 'green',  cost: 26,  title: 'Unterbrochene Synkope in Spezies 4 (max. 1 pro 10 Takte empfohlen)' },
  Y18_SIM_START:  { sec: '§18',       severity: 'green',  cost: 24,  title: 'Gleichzeitiger Einsatz bewegter Stimmen' },
  Y18_REST:       { sec: '§18',       severity: 'yellow', cost: 300, title: 'Binnenpause in einer Gegenstimme' },
  Y18_SP5_ENTRY:  { sec: '§18/§22',   severity: 'yellow', cost: 260, title: 'Unüblicher Einsatz einer floriden Stimme' },
  Y19_SP5_END:    { sec: '§19',       severity: 'yellow', cost: 300, title: 'Florider Schlusstakt mit verkürztem Schlusston' },
  Y21_SP5_RHYTHM: { sec: '§21',       severity: 'yellow', cost: 380, title: 'Rhythmus außerhalb der floriden Regelmuster' },
  Y21_SP5_WHOLE:  { sec: '§21',       severity: 'green',  cost: 24,  title: 'Ganze Note im floriden Binnentakt' },
  Y21_SP5_QUAVERS:{ sec: '§21/§25',   severity: 'yellow', cost: 360, title: 'Achtel außerhalb eines schrittweise geführten Paars' },
  Y23_SP5_REPEAT: { sec: '§23A',      severity: 'green',  cost: 26,  title: 'Gleicher Rhythmus in benachbarten Takten' },
  Y61_DISSONANCE: { sec: '§61-§67',   severity: 'yellow', cost: 340, title: 'Dissonanz weder Durchgang noch vorbereiteter Vorhalt' },
  Y63_SP5_RES:    { sec: '§63/§64',   severity: 'yellow', cost: 260, title: 'Kurze oder mit Achteln verzierte Vorhaltsauflösung' },
  Y66_HALF_NEIGHBOR:{ sec: '§66',     severity: 'yellow', cost: 320, title: 'Wechselnote als halbe Note (nur Durchgang als Halbe)' },
  Y66_SP5_DOWNBEAT:{ sec: '§66',      severity: 'yellow', cost: 320, title: 'Durchgangs- oder Wechselnote auf der schweren Zählzeit' },
  Y67_NCT_CLASH:  { sec: '§67',       severity: 'yellow', cost: 340, title: 'Dissonanzballung oder reibender harmoniefremder Ton' },
  Y68_SP5_LENGTH: { sec: '§68/§69',   severity: 'yellow', cost: 260, title: 'Unübliche Notenlängen in Doppelwechselnote oder Cambiata' },
  Y24_STEPS:      { sec: '§24',       severity: 'green',  cost: 24,  title: 'Übermäßig lange Stufenkette in einer Richtung' },
  Y25_LEAPS:      { sec: '§25/§27',   severity: 'yellow', cost: 300, title: 'Sprungdichte, fehlende Quint-Kompensation, Sprunghäufung oder gleichgerichtete Sprünge' },
  Y26_BAR_LEAP:   { sec: '§26',       severity: 'yellow', cost: 240, title: 'Unvorbereiteter Sprung über den Taktstrich' },
  Y28_TRITONE_LEN:{ sec: '§28C',      severity: 'yellow', cost: 300, title: 'Melodischer Tritonus mit verlängerter oder wiederholter Zielnote ohne Auflösung' },
  Y31_SP1_REPEAT: { sec: '§31',       severity: 'yellow', cost: 220, title: 'Tonwiederholung in Spezies 1 oder Antizipation' },
  Y32_MELODY:     { sec: '§32',       severity: 'yellow', cost: 280, title: 'Melodische Stagnation, Motivwiederholung, Tonhäufung oder Doppel-Klimax' },
  Y35_MEL_MINOR:  { sec: '§34-§36',   severity: 'yellow', cost: 360, title: 'Melodisch-Moll-Stufenführung (VI#/VII♮) oder naher Querstand' },
  Y39_ALL_SIM:    { sec: '§39',       severity: 'yellow', cost: 280, title: 'Alle Stimmen bewegen sich gleichgerichtet zum nächsten Akkord' },
  Y40_PAR_3_6:    { sec: '§40',       severity: 'green',  cost: 26,  title: 'Mehr als 3 parallele Terzen, Quarten oder Sexten in Folge' },
  Y43_UPBEAT_5_8: { sec: '§43',       severity: 'yellow', cost: 380, title: 'Nahe Quinten/Oktaven auf leichter Zählzeit in gerader Bewegung' },
  Y44_UPBEAT_OUT: { sec: '§44-§45',   severity: 'yellow', cost: 280, title: 'Verdeckte Quinten/Oktaven (Außenstimmen auf Upbeat oder Innenstimmen mit Sprüngen)' },
  Y46_DISS_MOTION:{ sec: '§46-§47',   severity: 'yellow', cost: 340, title: 'Aufeinanderfolgende 2/7/9 oder gerade Bewegung in 2/7/9' },
  Y50_OVERLAP:    { sec: '§50-§51',   severity: 'yellow', cost: 300, title: 'Stimmüberlappung oder ungünstige Einführung einer Stimmkreuzung' },
  Y52_TRITONE_DBL:{ sec: '§52',       severity: 'yellow', cost: 280, title: 'Verdopplung eines harmonischen Tritonustons ohne Gegenauflösung' },
  // The tie is what makes species 4: allowed to break again, but only for want of anything better.
  Y17_SYNC_SERIES:{ sec: '§17',       severity: 'yellow', cost: 1100, title: 'Mehr als eine unterbrochene Synkope in zehn Takten (Spezies 4)' },
  Y17_DIVIDED:    { sec: '§17',       severity: 'yellow', cost: 600, title: 'Ganze Note am Akkordwechsel geteilt (Spezies 1 unter einem Lied)' },
  Y55_TRITONE:    { sec: '§55',       severity: 'yellow', cost: 320, title: 'Harmonischer Tritonus in einer Mittelstimme nicht schrittweise aufgelöst' },
  Y53_UNISON_4V:  { sec: '§53',       severity: 'yellow', cost: 220, title: 'Einklang benachbarter Stimmen auf Takt-Eins oder der Weg dorthin' },
  Y57_MOD_CAD:    { sec: '§57',       severity: 'yellow', cost: 360, title: 'Vorzeitige Kadenzwirkung (V→I) oder modulierende Akkordfolge' },
  Y58_INCOMPLETE: { sec: '§58',       severity: 'yellow', cost: 320, title: 'Unvollständiger Akkord (fehlende Terz oder Grundton/Quinte)' },
  Y59_HARM_RHYTHM:{ sec: '§59',       severity: 'yellow', cost: 300, title: 'Gleiche Harmonie über den Taktstrich wiederholt' },
  Y63_SUS_PREP:   { sec: '§54/§63',   severity: 'yellow', cost: 260, title: 'Vorhalt in Quinte/Oktave aus Quinte/Oktave oder Quart-Vorbereitung (2-st.)' },
  Y70_PDD:        { sec: '§70',       severity: 'yellow', cost: 380, title: 'Durchgangsdissonanz auf Takt-Eins (PDD)' },

  // GREEN — Aesthetic & Polyphonic Polish
  G11_EXTREME:    { sec: '§11',       severity: 'green',  cost: 22,  title: 'Grenzton des Stimmumfangs' },
  G11_DISBAL:     { sec: '§11 Fn.7',  severity: 'green',  cost: 20,  title: 'Kurze Register-Disbalance (< 1 Takt)' },
  G20_SP5_MIX:    { sec: '§20',       severity: 'green',  cost: 18,  title: 'Floride Stimme mit Spezies 2, 3 oder 4 kombiniert' },
  G25_SP5_THIRDS: { sec: '§25',       severity: 'green',  cost: 22,  title: 'Zwei gleichgerichtete Terzsprünge in Spezies 5' },
  G25_TWO_THIRDS: { sec: '§25',       severity: 'green',  cost: 22,  title: 'Zwei gleichgerichtete Terzsprünge in Folge (SP1/SP4)' },
  G26_OPEN_LEAP:  { sec: '§26',       severity: 'green',  cost: 28,  title: 'Großer Anfangssprung über den Taktstrich' },
  G32_CLIMAX:     { sec: '§32',       severity: 'green',  cost: 24,  title: 'Melodischer Hochpunkt innerhalb einer Stimme mehrfach erreicht' },
  G32_MOTIF_SP3:  { sec: '§32Aa',     severity: 'green',  cost: 26,  title: 'Unmittelbare 2-Ton-Motivwiederholung in Spezies 3' },
  G37_SIMILAR:    { sec: '§37-§39',   severity: 'green',  cost: 18,  title: 'Gerade Bewegung der Außenstimmen (Gegen-/Seitenbewegung bevorzugt)' },
  G50_CROSSING:   { sec: '§50',       severity: 'green',  cost: 35,  title: 'Kurze Stimmkreuzung benachbarter Stimmen' },
  G57_ENTRY:      { sec: '§57A',      severity: 'green',  cost: 30,  title: 'Einsatz mit der Terz ohne Synkope' },
  G57_END:        { sec: '§57A',      severity: 'green',  cost: 30,  title: 'Schluss einer Außenstimme auf Terz oder Quinte' },
  G57_MOD_SEQ:    { sec: '§57',       severity: 'green',  cost: 30,  title: 'Akkordfolge mit Modulationswirkung' },
  G58_FULL_TRIAD: { sec: '§58',       severity: 'green',  cost: 30,  title: 'Dreiklang ohne alle 3 Akkordtöne (Grundton, Terz, Quinte empfohlen)' },
});

export const SUBRULE_OVERRIDES = Object.freeze({
  'R25_LEAP_RED.compensation': { severity: 'yellow', cost: 340 },
  'R28_TRITONE.inner':         { severity: 'yellow', cost: 300 },
  'R31_REPEAT_RED.voice':      { severity: 'yellow', cost: 300 },
  'R43_BATTUTA.inner':         { severity: 'yellow', cost: 300 },
  'R44_HIDDEN_OUT.step':       { severity: 'yellow', cost: 260 },
  'R68_DNT_UNISON.multi':      { severity: 'yellow', cost: 260 },
  'Y25_LEAPS.fifth':           { severity: 'green',  cost: 26 },
  'Y26_BAR_LEAP.small':        { severity: 'green',  cost: 24 },
  'Y32_MELODY.stagnation':     { severity: 'green',  cost: 28 },
  'Y32_MELODY.tonic':          { severity: 'green',  cost: 24 },
  'Y32_MELODY.frequency':      { severity: 'green',  cost: 26 },
  'Y57_MOD_CAD.cadence':       { severity: 'green',  cost: 28 },
  'G58_FULL_TRIAD.fifth':      { severity: 'green',  cost: 16 },
  'Y59_HARM_RHYTHM.soft':      { severity: 'green',  cost: 28 },
  'Y61_DISSONANCE.harsh':      { severity: 'green',  cost: 30 },
  'Y31_SP1_REPEAT.single':     { severity: 'green',  cost: 60 },
  'Y44_UPBEAT_OUT.inner':      { severity: 'green',  cost: 40 },
  'Y53_UNISON_4V.allowed':     { severity: 'green',  cost: 60 },
  'Y53_UNISON_4V.oblique':     { severity: 'green',  cost: 40 },
  'R52_DOUBLING.upper':        { severity: 'green',  cost: 90 },
  'Y35_MEL_MINOR.chordTone':   { severity: 'green',  cost: 60 },
});

/**
 * Rules about a single line that are suspended for the notes of a soggetto which several voices sing note for note, where the user
 * has asked for imitation (agreed on 2027-01-02: what Josquin does in his subjects is allowed there, and shown in blue). In 78 of
 * them he repeats tones in 59 (§31), sets short notes otherwise than §21 in 24 and circles on a few tones in 14 (§32D). Rarer
 * things, as a tritone in the line, stay warnings, and so does everything that sounds between voices.
 */
const SUSPENDED = new Set(['Y21_SP5_RHYTHM', 'Y21_SP5_QUAVERS', 'R31_REPEAT_RED', 'Y31_SP1_REPEAT', 'R32_MOTIF_RED.stagnation', 'Y63_SP5_RES']);

/**
 * What the rules grant with a green mark only: "as seldom as possible" (§31), "in difficult cases" (§53B), "if this is
 * needed" (§53A, footnote 32), or as a wish (§35, §45). The checker reports it in green, as the rules say. A search that
 * is `sparing` does without: to it these count as warnings.
 */
export const SPARED = new Set(['Y31_SP1_REPEAT.single', 'Y35_MEL_MINOR.chordTone', 'Y44_UPBEAT_OUT.inner',
  'Y53_UNISON_4V.allowed', 'Y53_UNISON_4V.oblique']);

function formatLoc(step, quarter, barSteps) {
  if (step == null || step < 0) return 'Global';
  const bar = Math.floor(step / barSteps) + 1;
  const beat = (step % barSteps) / quarter + 1;
  if (!Number.isInteger(beat)) return `Takt ${bar}, Schlag ${Math.floor(beat)} und`;
  return `Takt ${bar}, Schlag ${beat}`;
}

/**
 * Validates a complete `CounterpointPiece` against all Artinfuser rules (§§1–71).
 */
export function validatePiece(piece, {
  fromStep = 0,
  scoreFromStep = 0,
  splitStep = null,
  throughStep = piece.totalSteps,
  includeStrictNotes = true,
  includeInputWarnings = true,
  skipDetails = false,
  collectViolations = true,
  frontierStep = null,
  maxRedCount = Infinity,
  // Only for the search: called with the running tally after every finding; `true` ends the check there.
  stopWhen = null,
  // Y61 is judged for the analyzer, the editor and recomposition. Fresh generation
  // searches without it: there it traded dissonances for other findings. The ear (ear.js)
  // weighs them there, below every red and yellow finding.
  dissonance = false,
  // Only for the search: how much more than others a green finding counts (rule id -> factor).
  emphasis = null,
  // Only for the search on unfinished scores: findings that later notes can still heal are left out.
  undecided = null,
  // Only for the search: without the freedoms that the rules grant sparingly (SPARED), nor those of five voices in §50 and §52.
  sparing = false,
} = {}) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const half = 2 * quarter;
  const meterObj = resolveMeter(piece.meter);
  const qPerBar = meterObj.quartersPerBar;
  const barSteps = qPerBar * quarter;
  const isThreeFour = meterObj.id === '3/4';
  const vocalRanges = piece.vocalRanges || VOCAL_RANGES;
  const violations = [];
  const styleExceptions = [];
  const tally = {
    redCount: 0, yellowCount: 0, greenCount: 0, redCost: 0, yellowCost: 0, greenCost: 0,
    frontierPendingReds: 0, beforeSplitRuleCost: 0, aborted: false, emphasisCost: 0,
  };
  const clashSteps = new Set();
  const passages = piece.plannedEntries ? quotedPassages(piece) : [], suspended = [];
  /** Whether this finding is about the notes of the soggetto itself and one of those that are suspended there. */
  const isSuspended = (code, id, step, voiceIds) => (SUSPENDED.has(code) || SUSPENDED.has(id)) && voiceIds.length === 1
    && passages.some(({ voice, startStep, endStep }) => voice === voiceIds[0] && step >= startStep - startStep % barSteps && step < endStep);
  let record = null;
  const addV = (code, step, detail, voiceIds = [], subrule = null, fromStepArg = null) => {
    if (scoreFromStep > 0 && step != null && step < scoreFromStep) return;
    record?.push([code, step, detail, voiceIds, subrule, fromStepArg]);
    if (tally.aborted || undecided?.(code, subrule, step, voiceIds)) return;
    const def = ARTINFUSER_RULES[code];
    if (!def) throw new Error(`Unknown rule code: ${code}`);
    if (VERTICAL_CLASH_RULES.has(code)) clashSteps.add(step);
    const id = subrule ? code + '.' + subrule : code, spared = sparing && SPARED.has(id);
    if (passages.length && isSuspended(code, id, step, voiceIds)) {
      if (!suspended.some(x => x.id === id && x.step === step && x.voices[0] === voiceIds[0])) suspended.push({ id, sec: def.sec, title: def.title, step, voices: voiceIds });
      return;
    }
    const subDef = subrule && !spared ? SUBRULE_OVERRIDES[id] : null;
    const sev = subDef?.severity ?? def.severity;
    const costVal = subDef?.cost ?? def.cost;
    if (sev === 'red') {
      tally.redCount++;
      tally.redCost += costVal;
      const isPending = frontierStep != null && step >= frontierStep && (code === 'R06_NCT' || code === 'R55_TRITONE' || code === 'R57_CADENCE');
      if (isPending) tally.frontierPendingReds++;
      if (splitStep != null && step != null && step < splitStep) {
        tally.beforeSplitRuleCost += isPending ? 400 : costVal;
      }
      if (tally.redCount > maxRedCount) {
        tally.aborted = true;
        return;
      }
    } else if (sev === 'yellow') {
      tally.yellowCount++;
      tally.yellowCost += costVal;
      if (splitStep != null && step != null && step < splitStep) {
        tally.beforeSplitRuleCost += costVal * 2.4 + 140;
      }
    } else {
      tally.greenCount++;
      tally.greenCost += costVal;
      if (emphasis) tally.emphasisCost += costVal * (emphasis[id] ?? 0);
      if (splitStep != null && step != null && step < splitStep) {
        tally.beforeSplitRuleCost += costVal * 0.25;
      }
    }
    if (stopWhen?.(tally)) {
      tally.aborted = true;
      return;
    }
    if (!collectViolations) return;
    if (skipDetails) {
      violations.push({
        code,
        ruleId: subrule ? code + '.' + subrule : undefined,
        fromStep: fromStepArg,
        severity: sev,
        cost: costVal,
        step,
        measure: step != null && step >= 0 ? Math.floor(step / barSteps) + 1 : null,
        voices: voiceIds,
      });
    } else {
      violations.push({
        code,
        ...(subrule ? {ruleId:code+'.'+subrule} : {}),
        ...(fromStepArg != null ? {fromStep: fromStepArg} : {}),
        sec: def.sec,
        severity: sev,
        cost: costVal,
        title: def.title,
        step,
        measure: step != null && step >= 0 ? Math.floor(step / barSteps) + 1 : null,
        beat: step != null && step >= 0 ? (step % barSteps) / quarter + 1 : null,
        location: formatLoc(step, quarter, barSteps),
        voices: voiceIds,
        detail,
      });
    }
  };

  const { measures, totalSteps, keyCtx, voices, activeVoiceIds, numVoices } = piece;
  const ivLookup = getIntervalLookup(keyCtx);
  const hasSpeciesFive = activeVoiceIds.some(id => voices[id].role === 'sp5');
  const melodyId = activeVoiceIds.find(id => voices[id].role === 'melody');
  const fixedMelody = voices[melodyId];
  const hasCantus = activeVoiceIds.some(id=>voices[id].role==='cantus');
  const actualStart = piece.pickupSteps ? barSteps-piece.pickupSteps : 0;
  const actualEnd = piece.finalSteps ? totalSteps-barSteps+piece.finalSteps : totalSteps;
  const hasFloridVoice = hasSpeciesFive || fixedMelody != null;
  // A supplied song (not a whole-note cantus firmus) may hold chords and cadence where it breathes.
  const songLine = Boolean(fixedMelody && isSongLine(fixedMelody.notes, barSteps));
  const phraseEndSteps = new Set(songLine ? phraseEndNotes(fixedMelody.notes, barSteps, quarter).map(n => n.startStep) : []);
  const choraleSong = !piece.foundation && isChoraleSong(songLine, activeVoiceIds.filter(id => id !== melodyId).map(id => voices[id].role));
  // Under a melody note tied over the barline a chord may begin with that note and last as long.
  const heldBars = songLine ? notesHeldOverBars(fixedMelody.notes, measures, barSteps) : [];
  const tieSteps = new Set(heldBars.flatMap(note => note ? [note.startStep, note.endStep] : []));
  // A song may itself sing the seventh of the closing dominant, then that chord is allowed in fewer than four voices (§8).
  const singsSeventh = ({ chord, startStep, endStep }) => songLine && fixedMelody.notes.some(note =>
    note.startStep < endStep && note.endStep > startStep && mod12(note.pitch) === chord.seventhPc);
  const complete = throughStep === totalSteps;
  const harmonyAtStep = ensurePieceHarmonies(piece);
  const harmonies = piece.harmonies && piece.harmonies.length > 0
    ? piece.harmonies
    : extractDistinctHarmonies(harmonyAtStep);
  const nctMap = classifyAllVoiceNotes(piece, harmonyAtStep, { fromStep });

  const ctx = {
    piece, fromStep, scoreFromStep, splitStep, throughStep, skipDetails, dissonance, sparing, quarter, half, meterObj, qPerBar, barSteps,
    isThreeFour, vocalRanges, styleExceptions, clashSteps, addV, tally, measures, totalSteps, keyCtx, voices, activeVoiceIds,
    numVoices, ivLookup, hasSpeciesFive, melodyId, fixedMelody, hasCantus, actualStart, actualEnd, hasFloridVoice, songLine,
    phraseEndSteps, choraleSong, heldBars, tieSteps, singsSeventh, complete, harmonyAtStep, harmonies, nctMap,
    lookedAround: false,
  };
  // A voice, or a pair of voices, that has not changed since the last score yields the same findings again.
  // `partner` is the analysis of the second voice of a pair. A check that had to look at further voices
  // sets `lookedAround`; then nothing is kept.
  ctx.repeatOrCheck = (known, partner, run) => {
    if (known && known.partner === partner && known.activeVoiceIds === activeVoiceIds && known.scoreFromStep === scoreFromStep
      && known.throughStep === throughStep && known.choraleSong === choraleSong) {
      for (const [code, step, detail, voiceIds, subrule, from] of known.findings) addV(code, step, detail, voiceIds, subrule, from);
      return known;
    }
    const findings = record = [];
    ctx.lookedAround = false;
    run();
    record = null;
    return ctx.lookedAround ? null : { partner, activeVoiceIds, scoreFromStep, throughStep, choraleSong, findings };
  };
  if (stopWhen) {
    // Cheap and often decisive, so they come first here. The vertical checks must not know of it.
    checkVoicePairs(ctx);
    clashSteps.clear();
  }
  for (const check of CHECKS) {
    if (tally.aborted) break;
    if (!stopWhen || check !== checkVoicePairs) check(ctx);
  }

  // Non-blocking "strict style" annotations: musically valid turns that ultra-strict style would avoid.
  const strictNotes = complete && includeStrictNotes && !tally.aborted
    ? [...collectStrictStyleNotes(piece, harmonies, nctMap, quarter, barSteps, qPerBar), ...suspended.map(({ id, sec, title, step, voices: voiceIds }) => ({
      code: 'S_SOGGETTO', suspended: id, sec, severity: 'strict', cost: 0, title, step, measure: Math.floor(step / barSteps) + 1, beat: (step % barSteps) / quarter + 1,
      location: formatLoc(step, quarter, barSteps), voices: voiceIds, detail: `${title}: im Soggetto ausgesetzt (${sec}).` }))]
    : [];
  const { redCount, yellowCount, greenCount, redCost, yellowCost, greenCost, frontierPendingReds, beforeSplitRuleCost, aborted } = tally;
  return {
    ...(aborted ? { aborted } : {}),
    validStrict: !aborted && redCount === 0 && styleExceptions.length === 0,
    redCount,
    yellowCount,
    greenCount,
    redCost,
    yellowCost,
    greenCost,
    frontierPendingReds,
    beforeSplitRuleCost,
    ...(emphasis ? { emphasisCost: tally.emphasisCost } : {}),
    totalCost: redCost + yellowCost + greenCost,
    violations,
    strictNotes,
    strictNoteCount: strictNotes.length,
    nctMap,
    ...(fixedMelody ? { solverRedCount: redCount, solverYellowCost: yellowCost, styleExceptions,
      inputWarnings: complete && includeInputWarnings && !aborted ? collectMelodyWarnings(piece, fixedMelody, quarter, barSteps) : [] } : {}),
  };
}

/** §11, §17–§20: rhythm of the species, entries, last measure and vocal ranges. */
function checkRhythm(ctx) {
  const { piece, fromStep, throughStep, quarter, half, barSteps, isThreeFour, vocalRanges, addV, measures, keyCtx,
    voices, activeVoiceIds, hasSpeciesFive, fixedMelody, hasCantus, actualStart, actualEnd, songLine,
    complete, harmonyAtStep, harmonies } = ctx;

  const nonWholeEntries = [];
  // Under a song a whole note may divide where a second chord begins within the bar (§17): a way out, reported as one.
  const atBarOrChord = step => step % barSteps === 0 || step >= actualEnd || harmonyAtStep[step]?.startStep === step;
  const followsChords = note => songLine && atBarOrChord(note.startStep) && atBarOrChord(note.endStep);
  const dividesAtChord = note => followsChords(note)
    && Math.floor(note.startStep / barSteps) === Math.floor((note.endStep - 1) / barSteps);

  // Never in a finished score: the notes from which species 5 is still to be written. Their values are not heard.
  const isFramework = vId => Boolean(piece.foundation) && piece.foundation.includes(vId);

  for (const vId of activeVoiceIds) {
    const track = voices[vId];
    const role = track.role;
    const notes = track.notes;
    const vName = VOICE_NAMES_DE[vId];
    const range = vocalRanges[vId];

    if (role === 'melody') continue;
    if (notes.length === 0) {
      if (complete) addV('R17_RHYTHM', 0, `${vName} enthält keine Noten.`, [vId]);
      continue;
    }

    // §18 No interior rests after first entry, and must reach end of piece. The text marks a further rest yellow. Only
    // the one breath that was planned (rest.js) counts as such; every other gap is a broken rhythm.
    for (let i = 0; i < notes.length - 1; i++) {
      const start = notes[i].endStep, end = notes[i + 1].startStep;
      if (start === end) continue;
      const rest = piece.plannedRest;
      if (rest?.voice === vId && rest.startStep === start && rest.endStep === end &&
          role !== 'cantus' && role !== 'melody' && start >= barSteps && end < (measures - 2) * barSteps &&
          end - start >= quarter && end - start <= barSteps && !(start % quarter) && !(end % quarter)) {
        addV('Y18_REST', start, `${vName} pausiert vor dem Wiedereinsatz (§18).`, [vId]);
      } else {
        addV('R17_RHYTHM', start, `${vName}: Pause innerhalb der Stimme ist verboten (§18).`, [vId]);
      }
    }
    if (complete && notes[notes.length - 1].endStep !== actualEnd) {
      addV('R17_RHYTHM', notes[notes.length - 1].endStep, `${vName}: endet vor Stückende.`, [vId]);
    }

    // §19 Last measure must be a single whole note (or match fixedMelody final-bar cadential split / complementary finalSteps)
    const lastBarStart = (measures - 1) * barSteps;
    const finalBarLen = piece.finalSteps || barSteps;
    const lastHarmony = harmonies[harmonies.length - 1];
    const songFinalSplitStep = (fixedMelody && lastHarmony && lastHarmony.startStep > lastBarStart && lastHarmony.startStep < actualEnd)
      ? lastHarmony.startStep
      : null;
    const lastNote = notes[notes.length - 1];
    const validSongFinal = songFinalSplitStep != null && lastNote.startStep === songFinalSplitStep && lastNote.endStep === actualEnd;
    const validIsoFinal = role === 'iso' && lastNote.endStep === actualEnd
      && (!fixedMelody || lastNote.startStep === fixedMelody.notes.at(-1)?.startStep || lastNote.startStep === lastBarStart);
    if (complete && !validSongFinal && !validIsoFinal && (lastNote.startStep !== lastBarStart || lastNote.durationSteps !== finalBarLen)) {
      if (role === 'sp5') {
        addV('Y19_SP5_END', lastBarStart, `${vName}: eine Ganze im Schlusstakt wird bevorzugt (§19).`, [vId]);
      } else {
        addV('R17_RHYTHM', lastBarStart, `${vName}: Schlusstakt muss eine Ganze Note sein (§19).`, [vId]);
      }
    }

    // §18 First measure entry & §17 Species rhythmic limitations
    const first = notes[0];
    const hasPickup = Boolean(piece.pickupSteps);
    const isPickupSpan = sp => hasPickup && sp.startStep === actualStart && sp.endStep === barSteps;
    if (role === 'cantus' || role === 'sp1') {
      if (hasCantus && first.startStep !== actualStart && !(hasPickup && first.startStep === barSteps)) {
        addV('R17_RHYTHM', actualStart, `${vName} (${role}): muss ohne Pause auf Takt 1 Schlag 1 beginnen (§18).`, [vId]);
      }
      for (const sp of notes) {
        if (isPickupSpan(sp)) continue;
        if (sp === lastNote && complete && sp.startStep === lastBarStart && sp.durationSteps === finalBarLen) continue;
        if (songFinalSplitStep != null && role === 'sp1' && sp.startStep === lastBarStart && sp.endStep === songFinalSplitStep) continue;
        if (sp.durationSteps !== barSteps || (sp.startStep % barSteps) !== 0) {
          if (role === 'sp1' && (isFramework(vId) ? followsChords(sp) : dividesAtChord(sp))) {
            if (sp.startStep % barSteps !== 0 && !(validSongFinal && sp === lastNote) && !isFramework(vId)) addV('Y17_DIVIDED', sp.startStep, `${vName} (SP1): Ganze Note am Akkordwechsel geteilt (§17).`, [vId]);
            continue;
          }
          addV('R17_RHYTHM', sp.startStep, `${vName} (${role}): nur Ganze Noten erlaubt (§17).`, [vId]);
        }
      }
    } else if (role === 'sp2') {
      nonWholeEntries.push({ vId, role, startStep: first.startStep });
      if (isThreeFour) {
        const entryBeat = first.startStep % barSteps;
        if (hasCantus && !isPickupSpan(first) && entryBeat !== quarter && entryBeat !== 2 * quarter) {
          addV('R17_RHYTHM', first.startStep, `${vName} (SP2): muss in 3/4 auf Schlag 2 oder 3 einsetzen (§18).`, [vId]);
        }
        for (let i = 0; i < notes.length - 1; i++) {
          const sp = notes[i];
          if (isPickupSpan(sp)) continue;
          if (songFinalSplitStep != null && sp.startStep === lastBarStart && sp.endStep === songFinalSplitStep) continue;
          const penultBarStart = (measures - 2) * barSteps;
          const isPenultLeadingTie = sp.crossesBarline
            && sp.startStep === penultBarStart - quarter
            && sp.durationSteps === 2 * quarter
            && keyCtx.hasLeadingTone
            && notes[i + 1]
            && mod12(notes[i + 1].pitch) === keyCtx.leadingTonePc;
          if (isPenultLeadingTie) continue;
          if (sp.durationSteps !== quarter || (sp.startStep % quarter) !== 0) {
            addV('R17_RHYTHM', sp.startStep, `${vName} (SP2): in 3/4 sind nur Viertelnoten erlaubt (§17).`, [vId]);
          }
        }
      } else {
        if (hasCantus && !isPickupSpan(first) && (first.startStep % barSteps) !== half) {
          addV('R17_RHYTHM', first.startStep, `${vName} (SP2): muss nach einer halben Pause auf Schlag 3 einsetzen (§18).`, [vId]);
        }
        for (let i = 0; i < notes.length - 1; i++) {
          const sp = notes[i];
          if (isPickupSpan(sp)) continue;
          if (songFinalSplitStep != null && sp.startStep === lastBarStart && sp.endStep === songFinalSplitStep) continue;
          const penultBarStart = (measures - 2) * barSteps;
          const isPenultLeadingTie = sp.crossesBarline
            && sp.startStep === penultBarStart - half
            && sp.durationSteps === barSteps
            && keyCtx.hasLeadingTone
            && notes[i + 1]
            && mod12(notes[i + 1].pitch) === keyCtx.leadingTonePc;
          if (isPenultLeadingTie) continue;
          if (sp.durationSteps !== half || (sp.startStep % half) !== 0) {
            addV('R17_RHYTHM', sp.startStep, `${vName} (SP2): nur Halbe Noten erlaubt (§17).`, [vId]);
          }
        }
      }
    } else if (role === 'sp3') {
      nonWholeEntries.push({ vId, role, startStep: first.startStep });
      const entryBeat = first.startStep % barSteps;
      if (hasCantus && !isPickupSpan(first) && entryBeat === 0) {
        addV('R17_RHYTHM', first.startStep, `${vName} (SP3): muss mit Pause beginnen (§18).`, [vId]);
      } else if (hasCantus && !isPickupSpan(first) && !isThreeFour && entryBeat === half) {
        addV('Y18_SIM_START', first.startStep, `${vName} (SP3): Beginn nach halber Pause auf Schlag 3 nicht empfohlen (§18*).`, [vId]);
      }
      for (let i = 0; i < notes.length - 1; i++) {
        if (isPickupSpan(notes[i])) continue;
        if (songFinalSplitStep != null && notes[i].startStep === lastBarStart && notes[i].endStep === songFinalSplitStep) continue;
        if (notes[i].durationSteps !== quarter || notes[i].startStep % quarter !== 0) {
          addV('R17_RHYTHM', notes[i].startStep, `${vName} (SP3): nur Viertelnoten bis vor dem Schlusstakt erlaubt (§17).`, [vId]);
        }
      }
    } else if (role === 'sp4') {
      nonWholeEntries.push({ vId, role, startStep: first.startStep });
      const entryOffset = first.startStep % barSteps;
      if (hasCantus && !isPickupSpan(first) && (isThreeFour ? (entryOffset !== quarter && entryOffset !== 2 * quarter) : entryOffset !== half)) {
        addV('R17_RHYTHM', first.startStep, isThreeFour
          ? `${vName} (SP4): muss in 3/4 mit Pause auf Schlag 2 oder 3 einsetzen (§17/§18).`
          : `${vName} (SP4): muss nach halber Pause auf Schlag 3 einsetzen (§17/§18).`, [vId]);
      }
      // Check syncopations in interior measures (bars 1 .. measures-2)
      const brokenBars = [];
      const firstFullSyncBar = Math.floor(first.startStep / barSteps) + 1;
      for (let m = firstFullSyncBar; m <= measures - 2 && m * barSteps < throughStep; m++) {
        const st = track.atStep[m * barSteps];
        if (!st || !st.isTiedAcrossBar) {
          brokenBars.push(m);
        }
      }
      for (const sp of notes.slice(0, -1)) {
        if (isPickupSpan(sp)) continue;
        if (songFinalSplitStep != null && sp.startStep === lastBarStart && sp.endStep === songFinalSplitStep) continue;
        const inBar = sp.startStep % barSteps;
        const measIdx = Math.floor(sp.startStep / barSteps);
        const okSync = isThreeFour
          ? (inBar === 2 * quarter && (sp.durationSteps === 2 * quarter || sp.durationSteps === 3 * quarter))
          : (inBar === half && sp.durationSteps === barSteps);
        const okNonSync = isThreeFour
          ? (sp.startStep % quarter === 0 && (sp.durationSteps === quarter
            || (measIdx === measures - 2 && inBar === quarter && sp.durationSteps === 2 * quarter)))
          : (sp.startStep % half === 0 && sp.durationSteps === half);
        if (!okSync && !okNonSync) {
          addV('R17_RHYTHM', sp.startStep, `${vName} (SP4): unzulässige Notendauer in Synkopen-Spezies (§17).`, [vId]);
        }
      }
      for (let bIdx = 0; bIdx < brokenBars.length; bIdx++) {
        const m = brokenBars[bIdx];
        addV('Y17_SYNC_BREAK', m * barSteps, `${vName} (SP4): Synkope in Takt ${m + 1} unterbrochen (§17).`, [vId]);
        if (bIdx > 0 && (m - brokenBars[bIdx - 1]) < 10) {
          addV('Y17_SYNC_SERIES', m * barSteps, `${vName} (SP4): mehr als 1 Synkopen-Unterbrechung innerhalb von 10 Takten sollte vermieden werden (§17).`, [vId]);
        }
      }
    }

    if (role === 'iso') {
      // "Like the cantus": every note begins with one of the given line and lasts until the next one.
      const refTrack = fixedMelody || voices[activeVoiceIds.find(id => voices[id].role === 'cantus')];
      const struck = step => refTrack ? Boolean(refTrack.atStep[step]?.isOnset) : step % barSteps === 0;
      for (const sp of notes) {
        if (sp.startStep !== actualStart && !struck(sp.startStep)) {
          addV('R17_RHYTHM', sp.startStep, `${vName} (ISO): Einsatz ohne neue Note der gegebenen Stimme (§17).`, [vId]);
          continue;
        }
        for (let step = sp.startStep + 1; step < sp.endStep; step++) {
          if (!struck(step) || sp.startStep === actualStart && !refTrack?.atStep[step - 1]) continue;
          addV('R17_RHYTHM', step, `${vName} (ISO): hält aus, während die gegebene Stimme weitergeht (§17).`, [vId]);
          break;
        }
      }
    }

    if (role === 'sp5') {
      nonWholeEntries.push({ vId, role, startStep: first.startStep });
      checkFloridRhythm(piece, track, quarter, barSteps, addV, throughStep);
    }

    // §11 Vocal range & boundary register checks (skip range RED on user's fixed CF if they forced out-of-range pitch)
    if (role !== 'cantus') {
      for (const sp of notes) {
        if (sp.pitch < range.min || sp.pitch > range.max) {
          addV('R11_RANGE', sp.startStep, `${vName}: ${pitchName(sp.pitch, keyCtx)} außerhalb Stimmumfang (${pitchName(range.min, keyCtx)}–${pitchName(range.max, keyCtx)}).`, [vId]);
        } else if (sp.pitch <= range.min + 1 || sp.pitch >= range.max - 1) {
          addV('G11_EXTREME', sp.startStep, `${vName}: Grenzton ${pitchName(sp.pitch, keyCtx)} nahe am Rand des Stimmumfangs.`, [vId]);
        }
      }
    }
  }

  if (hasSpeciesFive && activeVoiceIds.some(id => ['sp2', 'sp3', 'sp4'].includes(voices[id].role))) {
    addV('G20_SP5_MIX', null, 'Die Kombination von Spezies 5 mit Spezies 2, 3 oder 4 ist zulässig und stilistisch seltener (§20).', activeVoiceIds.filter(id => voices[id].role !== 'cantus'));
  }

  // §18 Simultaneous voice entries (Footnote 8: up to two SP2/SP4 voices may start simultaneously)
  if (fromStep === 0) {
    const byEntryStep = new Map();
    for (const e of nonWholeEntries) {
      if (!byEntryStep.has(e.startStep)) byEntryStep.set(e.startStep, []);
      byEntryStep.get(e.startStep).push(e);
    }
    for (const [step, list] of byEntryStep.entries()) {
      if (list.length >= 2) {
        const twoSp2Or4 = list.length === 2 && list.every(x => x.role === 'sp2' || x.role === 'sp4');
        if (!twoSp2Or4) {
          addV('Y18_SIM_START', step, `${list.length} bewegte Stimmen setzen gleichzeitig ein (§18).`, list.map(x => x.vId));
        }
      }
    }
  }
}

/** §11: no voice stays low while another one stays high. */
function checkRegisters(ctx) {
  const { fromStep, throughStep, quarter, barSteps, vocalRanges, addV, voices, activeVoiceIds } = ctx;

  let disbalRun = 0;
  let disbalStart = 0;
  let disbalVoices = [];
  const flushDisbal = () => {
    const quarterDuration = disbalRun / quarter;
    if (disbalRun > 6 * quarter) {
      addV('R11_DISBAL_RED', disbalStart, `Register-Disbalance (tiefstes + höchstes Register gleichzeitig) über ${quarterDuration} Viertel (> 3 Halbe, §11).`, disbalVoices);
    } else if (disbalRun >= barSteps) {
      addV('Y11_DISBAL', disbalStart, `Register-Disbalance über ${quarterDuration} Viertel (§11 Fn. 7).`, disbalVoices);
    } else if (disbalRun >= 1) {
      addV('G11_DISBAL', disbalStart, `Kurze Register-Disbalance über ${quarterDuration} Viertel (< 1 Takt, §11 Fn. 7).`, disbalVoices);
    }
    disbalRun = 0;
    disbalVoices = [];
  };
  for (let s = fromStep; s < throughStep; s++) {
    let hasLow = false;
    let hasHigh = false;
    for (let vi = 0; vi < activeVoiceIds.length; vi++) {
      const vId = activeVoiceIds[vi];
      const st = voices[vId].atStep[s];
      if (!st) continue;
      const reg = getVoiceRegister(vId, st.pitch, vocalRanges);
      if (reg === 0) hasLow = true;
      else if (reg === 2) hasHigh = true;
    }
    if (hasLow && hasHigh) {
      if (disbalRun === 0) {
        disbalStart = s;
        disbalVoices = [];
        for (let vi = 0; vi < activeVoiceIds.length; vi++) {
          const vId = activeVoiceIds[vi];
          const st = voices[vId].atStep[s];
          if (!st) continue;
          const reg = getVoiceRegister(vId, st.pitch, vocalRanges);
          if (reg === 0) disbalVoices.push(vId);
        }
        for (let vi = 0; vi < activeVoiceIds.length; vi++) {
          const vId = activeVoiceIds[vi];
          const st = voices[vId].atStep[s];
          if (!st) continue;
          const reg = getVoiceRegister(vId, st.pitch, vocalRanges);
          if (reg === 2) disbalVoices.push(vId);
        }
      }
      disbalRun++;
    } else if (disbalRun > 0) {
      flushDisbal();
    }
  }
  if (disbalRun > 0) flushDisbal();
}

/** §8, §56–§60: allowed and obligatory chords, completeness and harmonic rhythm. */
function checkHarmony(ctx) {
  const { piece, fromStep, scoreFromStep, splitStep, throughStep, skipDetails, quarter, half, meterObj, barSteps,
    isThreeFour, styleExceptions, addV, tally, measures, keyCtx, voices, activeVoiceIds, numVoices, melodyId,
    fixedMelody, hasCantus, actualStart, actualEnd, hasFloridVoice, songLine, phraseEndSteps, heldBars, tieSteps,
    singsSeventh, harmonies, nctMap } = ctx;

  const lastMeasureStart = (measures - 1) * barSteps;
  const finalBarSplit = Boolean(fixedMelody && harmonies.length >= 2 && harmonies.at(-1)?.startStep > lastMeasureStart && harmonies.at(-1)?.endStep === actualEnd);
  const allowedPenultSplits = meterObj.penultSplitQuarters.map(q => q * quarter);

  for (let hIdx = 0; hIdx < harmonies.length; hIdx++) {
    if (tally.aborted) return;
    const h = harmonies[hIdx];
    if (h.endStep <= fromStep || h.endStep < scoreFromStep) continue;
    if (h.startStep >= throughStep) break;
    const chord = h.chord;
    const isFirst = piece.pickupSteps ? h.startStep === barSteps : hIdx === 0;
    const isLast = fixedMelody ? h.endStep === actualEnd : hIdx === harmonies.length - 1;
    const isPenult = fixedMelody ? (finalBarSplit ? hIdx === harmonies.length - 2 : h.endStep === lastMeasureStart) : hIdx === harmonies.length - 2;

    if (!chord) {
      addV('R08_CHORD', h.startStep, 'Keine gültige Harmonie zugeordnet.');
      continue;
    }

    // §8 Allowed chord qualities & §56 No second inversion
    if (chord.inversion === 2 || chord.quality === 'aug') {
      addV('R08_CHORD', h.startStep, `Verbotener Akkord ${chord.label} (§8/§56).`);
    }
    if (chord.quality === 'dim' && chord.inversion === 0) {
      // §8 exc: root dim allowed only if tritone notes with bass never sound simultaneously; in 4v §57 exc if sus -> LT in bass
      addV('R08_CHORD', h.startStep, `Verminderter Dreiklang ${chord.label} in Grundstellung verboten (§8).`);
    }
    if (chord.isSeventh && !(isPenult && (numVoices >= 4 || singsSeventh(h)) && chord.rootDeg === 4)) {
      addV('R08_CHORD', h.startStep, `Septakkord ${chord.label} außerhalb der 4-stimmigen Penultima nicht erlaubt (§8 Fn. 6).`);
    }
    if (chord.isMusicaFicta) {
      if (chord.fictaRole === 'cadence' && !isPenult) {
        addV('R08_CHORD', h.startStep, `Musica-Ficta-Kadenzakkord ${chord.label} ist nur in der Penultima zulässig.`);
      } else if (chord.fictaRole === 'final' && !isLast) {
        addV('R08_CHORD', h.startStep, `Picardische Terz (${chord.label}) ist nur im Schlussakkord zulässig.`);
      }
    }

    // Verify only 1 harmony per measure except penultimate measure (§57/§59)
    const hStartMeas = Math.floor(h.startStep / barSteps);
    const hEndMeas = Math.floor((h.endStep - 1) / barSteps);
    const harmonyOffset = h.startStep % barSteps;
    const staysInBar = hEndMeas === hStartMeas || (hEndMeas === hStartMeas + 1 && Boolean(heldBars[hEndMeas]));
    const withTiedNote = staysInBar && tieSteps.has(h.startStep);
    if (hasFloridVoice && harmonyOffset !== 0 && h.startStep !== actualStart && !withTiedNote) {
      const previous = harmonies[hIdx - 1];
      const heldIn = Boolean(heldBars[hStartMeas]) && previous?.startStep < hStartMeas * barSteps;
      const firstInBar = previous?.endStep === h.startStep && (previous.startStep === hStartMeas * barSteps || heldIn);
      const penultimateSplit = hStartMeas === measures - 2 && allowedPenultSplits.includes(harmonyOffset);
      const songFinalSplit = finalBarSplit && hStartMeas === measures - 1 && firstInBar && allowedPenultSplits.includes(harmonyOffset);
      const suspensionSplit = activeVoiceIds.some(id => {
        const held = voices[id].atStep[h.startStep - 1];
        const analysis = held && nctMap.get(id)[held.noteIndex];
        return analysis?.consonantHarmonyChange && voices[id].notes[analysis.resSpanIndex]?.startStep === h.startStep;
      });
      if (!firstInBar || (!penultimateSplit && !songFinalSplit && !suspensionSplit) || !staysInBar) {
        if (fixedMelody && piece.harmonicRhythm === 'half-bars' && firstInBar && staysInBar
          && (harmonyOffset === half || (isThreeFour && allowedPenultSplits.includes(harmonyOffset)))
          && hStartMeas !== measures - 1) {
          if (scoreFromStep === 0 || h.startStep >= scoreFromStep) {
            if (splitStep != null && h.startStep < splitStep) tally.beforeSplitRuleCost += 800;
            styleExceptions.push(skipDetails
              ? { code: 'R57_CADENCE', step: h.startStep }
              : { code: 'R57_CADENCE', step: h.startStep, location: formatLoc(h.startStep, quarter, barSteps),
                  detail: `Zweite Harmonie auf Schlag ${harmonyOffset / quarter + 1} außerhalb der Penultima (§57/§59).` });
          }
        } else {
          addV('R57_CADENCE', h.startStep, `Eine zweite Harmonie setzt im vorletzten Takt in ${meterObj.id} erst ab Schlag ${meterObj.penultSplitQuarters[0] + 1} ein (§57).`, [], 'split');
        }
      }
    } else if (!hasFloridVoice && hStartMeas === hEndMeas && harmonyOffset && h.startStep !== actualStart) {
      if (hStartMeas !== measures - 2) {
        addV('Y59_HARM_RHYTHM', h.startStep, `Mehr als eine Harmonie in Takt ${hStartMeas + 1} (nur im vorletzten Takt erlaubt, §57/§59).`);
      } else if (!allowedPenultSplits.includes(harmonyOffset)) {
        addV('R57_CADENCE', h.startStep, `Zweiter Akkord im vorletzten Takt darf in ${meterObj.id} erst ab Schlag ${meterObj.penultSplitQuarters[0] + 1} beginnen (§57).`, [], 'split');
      }
    }

    // §57A First and last harmonies must be Tonic in root position
    if (isFirst && hasCantus && (chord.rootDeg !== 0 || chord.inversion !== 0)) {
      addV('R57_CADENCE', h.startStep, `Erster Takt muss Tonika in Grundstellung sein (ist ${chord.label}, §57A).`, [], 'first');
    }
    if (isLast && (chord.rootDeg !== 0 || chord.inversion !== 0)) {
      addV('R57_CADENCE', h.startStep, `Schlusstakt muss Tonika in Grundstellung sein (ist ${chord.label}, §57A).`, [], 'last');
    }

    // §57B Penultimate harmony must be V (root or 6) or VII6 (or consonant root-pos vii in Phrygian where v° is diminished)
    if (isPenult) {
      const validV = chord.rootDeg === 4 && (chord.inversion === 0 || chord.inversion === 1);
      const validVII = chord.rootDeg === 6 && (chord.inversion === 1 || (keyCtx.mode === 'phrygian' && chord.quality !== 'dim'));
      if (!validV && !validVII) {
        addV('R57_CADENCE', h.startStep, `Penultima-Akkord muss V, V6 oder VII6 sein (ist ${chord.label}, §57B).`, [], 'penult');
      } else if (keyCtx.hasLeadingTone) {
        // Check leading tone presence in penultimate harmony (unless V->I bass motion per §57 fn 40:
        // then it may be omitted, but in minor not replaced by the natural seventh)
        let hasLT = false, replaced = false;
        for (let s = h.startStep; s < h.endStep; s++) {
          for (const vId of activeVoiceIds) {
            const st = voices[vId].atStep[s];
            if (st && keyCtx.isMinor && mod12(st.pitch) === keyCtx.natural7Pc && voices[vId].role !== 'cantus' && voices[vId].role !== 'melody'
              && isChordToneAtStep(nctMap.get(vId)[st.noteIndex], s)) replaced = true;
            if (st && mod12(st.pitch) === keyCtx.leadingTonePc) {
              // §6 p. 6: LT at end of penultimate cannot be a non-chord tone
              const nct = nctMap.get(vId)[st.noteIndex];
              if (isChordToneAtStep(nct, s) || (s === h.endStep - 1 && isChordTonePitch(st.pitch, h))) {
                hasLT = true;
              }
            }
          }
        }
        if (!hasLT) {
          const lowestId = activeVoiceIds[activeVoiceIds.length - 1];
          const bassPenult = voices[lowestId].atStep[h.startStep]?.pitch;
          const bassFinal = voices[lowestId].atStep[harmonies[hIdx + 1]?.startStep]?.pitch;
          const vToIBass = validV && chord.inversion === 0
            && bassPenult != null && bassFinal != null
            && mod12(bassPenult) === chord.rootPc && mod12(bassFinal) === keyCtx.root;
          if (!vToIBass || replaced) {
            addV('R57_CADENCE', h.startStep, `Leitton fehlt im Penultima-Akkord ${chord.label} (§57B).`, [], 'penult');
          }
        }
      }
    }

    // §58 Chord completeness & §58 Ambiguous chord start
    let soundingCount = 0;
    let hasArticulatedChordToneOnBeat1 = false;
    let anyDirectChordTone = false;
    let effPcMask = 0;
    let chordVoiceCount = 0;
    let lowestCtPitch = Infinity;
    let lowestOverallId = -1;
    let lowestOverallSt = null;
    let lowestOverallNct = null;

    for (let vi = 0; vi < activeVoiceIds.length; vi++) {
      const vId = activeVoiceIds[vi];
      const st = voices[vId].atStep[h.startStep];
      if (!st) continue;
      soundingCount++;
      const nct = nctMap.get(vId)[st.noteIndex];
      if (lowestOverallSt === null || st.pitch < lowestOverallSt.pitch) {
        lowestOverallId = vId;
        lowestOverallSt = st;
        lowestOverallNct = nct;
      }
      if (isChordToneAtStep(nct, h.startStep)) {
        anyDirectChordTone = true;
        chordVoiceCount++;
        if (st.pitch < lowestCtPitch) lowestCtPitch = st.pitch;
        effPcMask |= 1 << mod12(st.pitch);
        if (hasFloridVoice ? st.isOnset : !st.isTiedAcrossBar) hasArticulatedChordToneOnBeat1 = true;
      } else if (nct?.type === 'suspension' && nct.resPitch != null) {
        effPcMask |= 1 << mod12(nct.resPitch); // §58 fn 42
      } else if (nct?.type === 'pdd') {
        const nextSp = voices[vId].notes[st.noteIndex + 1];
        if (nextSp) effPcMask |= 1 << mod12(nextSp.pitch);
      }
    }

    // Exception agreed for imitation: as long as the given line sings alone there is no chord that could be ambiguous.
    if ((fixedMelody || soundingCount > 0) && !hasArticulatedChordToneOnBeat1 && !(soundingCount === 1 && singsAlone(piece, h.startStep))) {
      // Allow only if at least one voice holds a chord tone in first bar or only 1 sounding voice
      if (hasFloridVoice || !anyDirectChordTone) {
        addV('R58_AMBIGUOUS', h.startStep, 'Kein einziger Akkordton auf dem ersten Schlag der Harmonie (§58).');
      }
    }

    // Verify lowest sounding non-suspension/non-PDD note on beat 1 matches chord.bassPc!
    const bassResolution = lowestOverallNct?.type === 'suspension' ? lowestOverallNct.resPitch : null;
    const fixedBassSounds = melodyId != null && lowestOverallId === melodyId && melodyId === activeVoiceIds.at(-1);
    const hasFixedBassTone = fixedBassSounds && isChordToneAtStep(lowestOverallNct, h.startStep);
    if (chordVoiceCount >= 2 || (fixedMelody && bassResolution != null && chordVoiceCount > 0) || hasFixedBassTone) {
      const effectiveBassPc = mod12(bassResolution ?? lowestCtPitch);
      if (effectiveBassPc !== chord.bassPc) {
        if (effectiveBassPc === chord.fifthPc) {
          addV('R08_CHORD', h.startStep, `Quinte im Bass erzeugt verbotenen Quartsextakkord (${chord.label}, §54/§56).`, [lowestOverallId]);
        } else {
          addV('R08_CHORD', h.startStep, `Basston ${pitchName(lowestOverallSt.pitch, keyCtx)} widerspricht der Umkehrung von ${chord.label} (§8).`, [lowestOverallId]);
        }
      }
    }

    if (!isFirst && !isLast && soundingCount >= 3) {
      const hasThird = (effPcMask & (1 << chord.thirdPc)) !== 0;
      const hasRoot = (effPcMask & (1 << chord.rootPc)) !== 0;
      const hasFifth = (effPcMask & (1 << chord.fifthPc)) !== 0;
      const hasSeventh = chord.isSeventh && chord.seventhPc != null && ((effPcMask & (1 << chord.seventhPc)) !== 0 || singsSeventh(h));
      if (!hasThird || (!hasRoot && !hasFifth)) {
        addV('Y58_INCOMPLETE', h.startStep, `Unvollständiger Akkord ${chord.label} (Terz + Grundton/Quinte erforderlich ab 3 Stimmen, §58).`, [], 'inner');
      } else if (isPenult && !chord.isSeventh && (!hasRoot || !hasThird || !hasFifth)) {
        addV('Y58_INCOMPLETE', h.startStep, `Akkord ${chord.label} im vorletzten Takt sollte ab 3 Stimmen alle 3 Akkordtöne enthalten (§58).`, [], 'penult');
      } else if (isPenult && chord.isSeventh && (!hasRoot || !hasThird || !hasSeventh)) {
        addV('Y58_INCOMPLETE', h.startStep, `Septakkord ${chord.label} im vorletzten Takt benötigt Grundton, Terz und Septime (§58).`, [], 'penult');
      } else if (!chord.isSeventh && (!hasRoot || !hasFifth)) {
        // The fifth is the first note to give up: without the root the chord turns ambiguous.
        addV('G58_FULL_TRIAD', h.startStep, `Akkord ${chord.label} ohne alle 3 Dreiklangstöne (${hasRoot ? 'Quinte' : 'Grundton'} fehlt, §58 Empfehlung).`, [], hasRoot ? 'fifth' : 'root');
      }
    } else if (isPenult && soundingCount === 2 && (effPcMask & (effPcMask - 1)) === 0) {
      // §58 p. 49 [GREEN]: In 2 voices, penultimate chord should have at least 2 distinct chord tones on beat 1
      addV('G58_FULL_TRIAD', h.startStep, `Zweistimmiger Penultima-Akkord ${chord.label} sollte mindestens 2 verschiedene Akkordtöne auf Schlag 1 enthalten (§58).`, [], 'duet');
    }

    // §8 Fn. 6: In V7 (4v penultimate), the chord 7th (degree IV) must resolve stepwise down to degree III in next harmony!
    if (chord.isSeventh && chord.seventhPc != null && hIdx + 1 < harmonies.length) {
      const nextH = harmonies[hIdx + 1];
      for (const vId of activeVoiceIds) {
        const endSt = voices[vId].atStep[h.endStep - 1];
        const nextSt = voices[vId].atStep[h.endStep];
        if (!endSt || !nextSt) continue;
        if (mod12(endSt.pitch) === chord.seventhPc && isChordToneAtStep(nctMap.get(vId)[endSt.noteIndex], h.endStep - 1)) {
          const diff = nextSt.pitch - endSt.pitch;
          const resolvesDownStep = (diff === -1 || diff === -2) && nextH?.chord?.pcsSet?.has(mod12(nextSt.pitch));
          if (!resolvesDownStep) {
            addV('R55_TRITONE', h.endStep, `${VOICE_NAMES_DE[vId]}: Septime ${pitchName(endSt.pitch, keyCtx)} von ${chord.label} muss schrittweise abwärts auflösen (§8/§55).`, [vId]);
          }
        }
      }
    }

    // §59 Harmonic rhythm & §57 Modulation/False cadence checks with previous harmony
    if (hIdx > 0) {
      const prevH = harmonies[hIdx - 1];
      if (prevH?.chord) {
        const fromPickupBar = Boolean(piece.pickupSteps && prevH.startStep < barSteps);
        const sameRoot = prevH.chord.rootPc === chord.rootPc && prevH.chord.quality === chord.quality;
        const crossesBar = Math.floor(prevH.startStep / barSteps) !== Math.floor(h.startStep / barSteps);
        if (sameRoot && crossesBar && !fromPickupBar && songLine) {
          let first = hIdx - 1;
          while (first > 0 && harmonies[first - 1].chord?.rootPc === chord.rootPc && harmonies[first - 1].chord?.quality === chord.quality) first--;
          const heldFrom = Math.max(harmonies[first].startStep, piece.pickupSteps ? barSteps : 0);
          if (Math.floor(h.startStep / barSteps) - Math.floor(heldFrom / barSteps) >= 2) {
            addV('Y59_HARM_RHYTHM', h.startStep, `Gleiche Harmonie (${chord.label}) über drei Takte gehalten (§59).`, [], 'soft');
          }
        } else if (sameRoot && crossesBar && !fromPickupBar) {
          if (prevH.chord.inversion === chord.inversion) {
            addV('Y59_HARM_RHYTHM', h.startStep, `Gleicher Akkord (${chord.label}) über den Taktstrich wiederholt (§59).`, [], fixedMelody ? 'soft' : 'repeat');
          } else if (hIdx >= 2 && harmonies[hIdx - 2]?.chord?.rootPc === chord.rootPc) {
            addV('Y59_HARM_RHYTHM', h.startStep, `Gleiche Harmoniestufe dreimal in Folge (${chord.label}, §59).`, [], 'soft');
          }
        }

        const modulation = modulatingProgression(prevH.chord, chord, keyCtx);
        if (modulation === 'A') {
          addV('Y57_MOD_CAD', h.startStep, 'Modulierende Folge IV → bVII in Grundstellung in Melodisch Moll (§57A).', [], 'mod');
        } else if (modulation === 'B') {
          addV('G57_MOD_SEQ', h.startStep, 'Modulierende Folge bVII → III in Grundstellung in Melodisch Moll (§57B).');
        } else if (modulation === 'C') {
          addV('G57_MOD_SEQ', h.startStep, 'Modulierende Folge ii° → III in Grundstellung (§57C).');
        }

        // §57 Premature authentic V -> I cadence before the end (never flag anacrusis V -> bar-1 I)
        if (
          !isLast &&
          !fromPickupBar &&
          (harmonyOffset === 0) &&
          prevH.chord.rootDeg === 4 && prevH.chord.inversion === 0 &&
          chord.rootDeg === 0 && chord.inversion === 0 &&
          activeVoiceIds.length >= 2
        ) {
          const topId = activeVoiceIds[0];
          const botId = activeVoiceIds[activeVoiceIds.length - 1];
          const topSt = voices[topId].atStep[h.startStep];
          const botSt = voices[botId].atStep[h.startStep];
          const prevBotSt = h.startStep > 0 ? voices[botId].atStep[h.startStep - 1] : null;
          if (
            !phraseEndSteps.has(h.startStep) &&
            topSt?.isOnset && botSt?.isOnset &&
            mod12(topSt.pitch) === keyCtx.root && mod12(botSt.pitch) === keyCtx.root &&
            (!prevBotSt || mod12(prevBotSt.pitch) === prevH.chord.rootPc)
          ) {
            addV('Y57_MOD_CAD', h.startStep, 'Vorzeitige Schlusswirkung durch V→I mit Oktave der Außenstimmen auf Takt-Eins (§57).', [topId, botId], 'cadence');
          }
        }
      }
    }
  }
}

/** §57A: first and last note of every voice. */
function checkOuterTones(ctx) {
  const { addV, keyCtx, voices, activeVoiceIds, choraleSong, complete, harmonyAtStep, nctMap } = ctx;

  if (activeVoiceIds.length >= 2) {
    const topVoiceId = activeVoiceIds[0];
    const botVoiceId = activeVoiceIds[activeVoiceIds.length - 1];
    for (const vId of activeVoiceIds) {
      const notes = voices[vId].notes;
      if (notes.length === 0) continue;
      const role = voices[vId].role;
      const first = notes[0];
      const last = notes[notes.length - 1];
      const firstNct = nctMap.get(vId)[0];

      // §5 First note of every voice must be a chord tone!
      const chromaticInput = role === 'melody' && !keyCtx.allowedPcs.has(mod12(first.pitch));
      if (!chromaticInput && firstNct?.type !== 'chord' && firstNct?.type !== 'suspension') {
        addV('R48_START_NOTE', first.startStep, `${VOICE_NAMES_DE[vId]}: erster Ton (${pitchName(first.pitch, keyCtx)}) muss ein Akkordton sein (§5).`, [vId]);
      }

      if (role !== 'cantus' && role !== 'melody') {
        // §57Aa First note I or V (or III if syncopation / difficult case)
        const hFirst = harmonyAtStep[first.startStep];
        if (hFirst?.chord?.rootDeg === 0) {
          const pc1 = mod12(first.pitch);
          const isIorV = pc1 === keyCtx.root || pc1 === hFirst.chord.fifthPc;
          const isIII = pc1 === hFirst.chord.thirdPc;
          if (!isIorV && !(first.crossesBarline && isIII)) {
            // Chorale parts of a song start as one chord, so one of them carries the third.
            if (isIII && !choraleSong) {
              addV('G57_ENTRY', first.startStep, `${VOICE_NAMES_DE[vId]}: Beginn mit Terz statt Grundton/Quinte nur im Ausnahmefall (§57A Fn. 38).`, [vId]);
            }
          }
        }

        // §57Ab Outer voices should end on degree I
        if (complete && (vId === topVoiceId || vId === botVoiceId)) {
          if (mod12(last.pitch) !== keyCtx.root) {
            addV(['thirdPc','fifthPc'].some(pc=>mod12(last.pitch)===harmonyAtStep[last.startStep]?.chord[pc])
              ? 'G57_END' : 'Y57_MOD_CAD', last.startStep, `${VOICE_NAMES_DE[vId]} (Außenstimme): sollte auf dem Grundton schließen (§57A).`, [vId]);
          }
        }
      }
    }
  }
}

/** §6, §24–§36, §61–§71: every voice by itself. */
function checkMelodies(ctx) {
  const { piece, fromStep, scoreFromStep, tally, keyCtx, voices, activeVoiceIds, melodyId, choraleSong, harmonyAtStep, nctMap } = ctx;

  for (const vId of activeVoiceIds) {
    if (tally.aborted) return;
    const { role, notes } = voices[vId];
    const voice = {
      vId, role, notes, ncts: nctMap.get(vId), vName: VOICE_NAMES_DE[vId], isMelody: role === 'melody',
      // Chorale parts of a song are chord parts: narrow ranges and common tones are good writing there.
      homophonic: choraleSong && vId !== melodyId,
      // The search judges only the latest bars; findings before this note would be dropped by addV.
      firstScored: scoreFromStep > 0 ? firstNoteFrom(notes, scoreFromStep) : 0,
    };
    // A given line is not judged as a melody, but its notes have to belong to their chords as well (§6).
    if (role === 'cantus' || role === 'melody') {
      checkNonChordTones(ctx, voice);
      continue;
    }
    const checkLine = () => {
      checkNonChordTones(ctx, voice);
      Object.assign(voice, measureLine(ctx, voice));
      if (keyCtx.isMinor) checkMelodicMinor(ctx, voice);
      for (const check of LINE_CHECKS) {
        if (tally.aborted) {
          ctx.lookedAround = true; // not all has been heard, so nothing of it may be kept
          return;
        }
        check(ctx, voice);
      }
    };
    if (isFloridRole(role)) checkLine();
    else {
      const known = knownVoice(piece, harmonyAtStep, vId, fromStep);
      known.line = ctx.repeatOrCheck(known.line, null, checkLine);
    }
  }
}

function firstNoteFrom(notes, step) {
  let i = notes.length;
  while (i > 0 && notes[i - 1].startStep >= step) i--;
  return i;
}

/** §27, §31, §26, §6: every step of a line. Returns its intervals and leaps for the checks of longer passages. */
function measureLine(ctx, voice) {
  const { barSteps, addV, measures, keyCtx, voices, activeVoiceIds, numVoices, ivLookup, choraleSong, harmonyAtStep } = ctx;
  const { vId, role, notes, homophonic, ncts, vName, firstScored } = voice;

  const leapFlags = []; // per transition i -> i+1
  const rootMotions = []; // chorale bass moving from root to root
  const intervals = [];

  for (let i = 0; i < notes.length - 1; i++) {
    const a = notes[i];
    const b = notes[i + 1];
    const iv = ivLookup(a.pitch, b.pitch);
    intervals.push(iv);

    const hA = harmonyAtStep[a.startStep];
    const hB = harmonyAtStep[b.startStep];
    const isLeap = iv.genericInterval >= 3;
    // From root to root the bass of a chorale setting carries the harmony; that is no melodic leap (§25).
    const rootMotion = homophonic && vId === activeVoiceIds.at(-1) && hA?.chord && hB?.chord && hA !== hB
      && mod12(a.pitch) === hA.chord.rootPc && mod12(b.pitch) === hB.chord.rootPc;
    leapFlags.push(isLeap && !rootMotion);
    rootMotions.push(rootMotion);

    if (i + 1 < firstScored) continue;

    // §4 / §27Ba Non-diatonic pitch check (allowing active Musica Ficta cadential/Picardy chord tones)
    const aLastBar = Math.floor(a.startStep / barSteps) === measures - 1;
    const bLastBar = Math.floor(b.startStep / barSteps) === measures - 1;
    const aOk = isPitchAllowedForChord(mod12(a.pitch), keyCtx, hA?.chord, aLastBar)
      || (a.endStep > a.startStep + 1 && isPitchAllowedForChord(mod12(a.pitch), keyCtx, harmonyAtStep[a.endStep - 1]?.chord, Math.floor((a.endStep - 1) / barSteps) === measures - 1));
    const bOk = isPitchAllowedForChord(mod12(b.pitch), keyCtx, hB?.chord, bLastBar)
      || (b.endStep > b.startStep + 1 && isPitchAllowedForChord(mod12(b.pitch), keyCtx, harmonyAtStep[b.endStep - 1]?.chord, Math.floor((b.endStep - 1) / barSteps) === measures - 1));
    if (!aOk || !bOk) {
      addV('R27_MEL_INT', b.startStep, `${vName}: leiterfremder Ton (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §27B).`, [vId]);
    }

    // §31 Immediate note repeat: RED in 2v or 3x hammering (all voices together stays RED separately); YELLOW in >=3v single voice!
    if (a.pitch === b.pitch) {
      if (ncts[i]?.type === 'anticipation') {
        // Already logged as Y31_SP1_REPEAT
      } else if (role === 'sp1') {
        // One repeat within ten consecutive whole notes is allowed; the two halves of a divided bar are none.
        let recentRepeats = 0;
        for (let k = Math.max(0, i - 8); k < i; k++) {
          if (notes[k].pitch === notes[k + 1].pitch) recentRepeats++;
        }
        const fills = note => (note.startStep % barSteps === 0 || note === notes[0]) && (note.endStep % barSteps === 0 || note === notes.at(-1));
        if (recentRepeats >= 1) {
          addV('R31_REPEAT_RED', b.startStep, `${vName} (SP1): mehr als eine Tonwiederholung innerhalb von 10 Noten (§31).`, [vId], numVoices >= 3 ? 'voice' : 'all');
        } else {
          addV('Y31_SP1_REPEAT', b.startStep, `${vName} (SP1): Tonwiederholung sollte möglichst vermieden werden (§31).`, [vId], fills(a) && fills(b) ? 'single' : 'other');
        }
      } else if (role === 'iso') {
        if (hA !== hB) {
          const tripleAcrossHarm = i > 0 && notes[i - 1].pitch === a.pitch && harmonyAtStep[notes[i - 1].startStep] !== hA;
          if (tripleAcrossHarm) {
            addV('R31_REPEAT_RED', b.startStep, `${vName} (ISO): dreifache Tonwiederholung über Harmoniewechsel (${pitchName(b.pitch, keyCtx)}, §31).`, [vId], numVoices >= 3 ? 'voice' : 'all');
          } else if (!choraleSong) {
            addV('Y31_SP1_REPEAT', b.startStep, `${vName} (ISO): Tonwiederholung über Harmoniewechsel (${pitchName(b.pitch, keyCtx)}, §31).`, [vId], 'other');
          }
        }
      } else {
        const tripleRepeat = i > 0 && notes[i - 1].pitch === a.pitch;
        const hardRepeat = numVoices === 2 || tripleRepeat;
        // Chorale setting of a song: a common tone may be held for up to a bar.
        if (!choraleSong) addV('R31_REPEAT_RED', b.startStep, `${vName} (${role.toUpperCase()}): unmittelbare Tonwiederholung ${pitchName(b.pitch, keyCtx)} (§31).`, [vId], hardRepeat ? 'all' : 'voice');
        else if (heldPastBar(notes, i, b.pitch, b.startStep + b.durationSteps, barSteps)) {
          addV('R31_REPEAT_RED', b.startStep, `${vName}: derselbe Ton ${pitchName(b.pitch, keyCtx)} liegt länger als einen Takt (§31).`, [vId], 'voice');
        }
      }
    }

    // §27 Melodic intervals between two consecutive notes
    if (a.pitch !== b.pitch) {
      const isAllowedIIIToVIISharpToI =
        keyCtx.isMinor &&
        iv.genericInterval === 4 && iv.quality === 'diminished' && iv.semiSigned < 0 &&
        mod12(a.pitch) === keyCtx.baseScalePcs[2] &&
        mod12(b.pitch) === keyCtx.raised7Pc &&
        i + 2 < notes.length &&
        mod12(notes[i + 2].pitch) === keyCtx.root &&
        notes[i + 2].pitch - b.pitch === 1;

      if (iv.isChromaticSameDegree) {
        addV('R27_MEL_INT', b.startStep, `${vName}: chromatischer Halbton (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §27Ba).`, [vId]);
      } else if (iv.isAugOrDim && !isAllowedIIIToVIISharpToI) {
        addV('R27_MEL_INT', b.startStep, `${vName}: übermäßiges/vermindertes melodisches Intervall (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §27Bb).`, [vId]);
      } else if (iv.genericInterval === 7 || iv.semiAbs > 12 || (iv.semiAbs === 6)) {
        addV('R27_MEL_INT', b.startStep, `${vName}: verbotener Sprung (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §27Bc-e).`, [vId]);
      } else if (
        iv.semiAbs === 12 &&
        keyCtx.hasLeadingTone &&
        (mod12(a.pitch) === keyCtx.leadingTonePc || mod12(b.pitch) === keyCtx.leadingTonePc)
      ) {
        addV('R27_MEL_INT', b.startStep, `${vName}: Oktavsprung vom/zum Leitton verboten (§27Bf).`, [vId]);
      }
    }

    // §26 Leaps across measure boundary
    if (isLeap && (b.startStep % barSteps === 0) && a.endStep === b.startStep) {
      const hA = harmonyAtStep[b.startStep - 1];
      const hB = harmonyAtStep[b.startStep];
      const exempt = harmonicLeapException(hA?.chord, hB?.chord);
      if (!exempt) {
        if (i === 0) {
          // Opening note of voice (no preceding motion): 3rd/4th allowed cleanly; 5th+ is a green hint
          if (iv.genericInterval >= 5) {
            addV('G26_OPEN_LEAP', b.startStep,
              `${vName}: großer Anfangssprung über den Taktstrich (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §26).`, [vId], null, a.startStep);
          }
        } else {
          const prevDir = Math.sign(notes[i].pitch - notes[i - 1].pitch);
          const currDir = Math.sign(b.pitch - a.pitch);
          const preparedOpposite = prevDir !== 0 && prevDir === -currDir;
          const isBassVoice = vId === activeVoiceIds[activeVoiceIds.length - 1];
          if (!preparedOpposite && !(homophonic && isBassVoice)) {
            const barLeapSub = (iv.genericInterval >= 5 && !isBassVoice) ? 'large' : 'small';
            addV('Y26_BAR_LEAP', b.startStep,
              `${vName}: unvorbereiteter Sprung über den Taktstrich (${pitchName(a.pitch, keyCtx)}→${pitchName(b.pitch, keyCtx)}, §26).`, [vId], barLeapSub, a.startStep);
          }
        }
      }
    }

    // §6 Leading tone resolution at end of V/VII/III -> I (including Musica Ficta subsemitonium!)
    const hEndA = harmonyAtStep[a.endStep - 1];
    const activeLtPc = hEndA?.chord?.usesFictaLeadingTone
      ? keyCtx.fictaRaised7Pc
      : (keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null);
    if (activeLtPc != null && mod12(a.pitch) === activeLtPc && ncts[i]?.type === 'chord') {
      const hStartB = harmonyAtStep[b.startStep];
      if (
        hEndA && hStartB && hEndA !== hStartB &&
        (hEndA.chord.rootDeg === 4 || hEndA.chord.rootDeg === 6 || hEndA.chord.rootDeg === 2) &&
        hStartB.chord.rootDeg === 0
      ) {
        const resolvesUpToTonic = (b.pitch - a.pitch === 1) && mod12(b.pitch) === keyCtx.root;
        // §6 Exc. 2 (p. 5): If chord ends with two leading tones and another voice resolves stepwise up to tonic, this one may go stepwise down to a chord tone
        const resolvesDownStepToCT = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim && ncts[i + 1]?.type === 'chord';
        if (resolvesDownStepToCT) ctx.lookedAround = true;
        const otherLtResolvesUp = resolvesDownStepToCT && activeVoiceIds.some(oId => {
          if (oId === vId) return false;
          const oSt = voices[oId].atStep[a.endStep - 1];
          const oNext = voices[oId].atStep[b.startStep];
          return oSt && oNext && mod12(oSt.pitch) === activeLtPc
            && (oNext.pitch - oSt.pitch === 1) && mod12(oNext.pitch) === keyCtx.root;
        });
        if (!resolvesUpToTonic && !otherLtResolvesUp) {
          addV('Y06_LT_RES', b.startStep, `${vName}: Leitton ${pitchName(a.pitch, keyCtx)} löst sich nach Tonika nicht schrittweise aufwärts auf (§6).`, [vId]);
        }
      }
    }

    // §34 & §35 Melodic minor VI# / VII natural rules
    if (keyCtx.isMinor) {
      const pcA = mod12(a.pitch);
      const pcB = mod12(b.pitch);
      if (
        (pcA === keyCtx.raised6Pc && pcB === keyCtx.natural7Pc) ||
        (pcA === keyCtx.natural7Pc && pcB === keyCtx.raised6Pc)
      ) {
        addV('Y35_MEL_MINOR', b.startStep, `${vName}: VI# unmittelbar neben VII♮ in Melodisch Moll (§34).`, [vId], 'relation');
      }
    }
  }

  return { leapFlags, rootMotions, intervals };
}

/** §6, §61–§71: non-chord tones of one voice. */
function checkNonChordTones(ctx, voice) {
  const { fromStep, throughStep, half, barSteps, addV, measures, keyCtx } = ctx;
  const { vId, role, notes, ncts, vName, isMelody } = voice;

  const penultEndStep = (measures - 1) * barSteps;
  for (let i = 0; i < notes.length; i++) {
    const sp = notes[i];
    if (sp.endStep <= fromStep) continue;
    if (sp.startStep >= throughStep) break;
    const info = ncts[i];
    if (!isMelody && (info?.tiedTwoBars || (role === 'sp5' && Math.floor((sp.endStep - 1) / barSteps) - Math.floor(sp.startStep / barSteps) > 1))) {
      addV('R17_RHYTHM', sp.startStep, `${vName}: Note darf nicht gleichzeitig über zwei Taktstriche gebunden sein (§61/§64 Fn.43).`, [vId]);
    }
    if (info?.type === 'invalid_nct') {
      if (!isMelody || keyCtx.allowedPcs.has(mod12(sp.pitch))) {
        addV('R06_NCT', sp.startStep, `${vName}: harmoniefremde Note ${pitchName(sp.pitch, keyCtx)} nicht regelkonform ein-/ausgeführt (§6/§66–70).`, [vId], 'unresolved');
      }
    } else if (info?.type === 'pdd') {
      if (info.illegalAscendingPdd && role !== 'sp5') {
        addV('R06_NCT', sp.startStep, `${vName}: aufsteigende Ganzton-PDD auf Takt-Eins ist verboten (§70).`, [vId], 'pdd');
      } else if (info.illegalAscendingPdd) {
        addV('Y70_PDD', sp.startStep, `${vName}: aufsteigende Ganzton-PDD zwischen verschiedenen Harmonien (§70).`, [vId]);
      } else {
        addV('Y70_PDD', sp.startStep, `${vName}: Durchgangsdissonanz auf Takt-Eins (${pitchName(sp.pitch, keyCtx)}, §70).`, [vId]);
      }
    } else if (info?.type === 'anticipation' && !info.interiorMelody) {
      addV('Y31_SP1_REPEAT', sp.startStep, `${vName}: Antizipation vor dem Schlusstakt (§31).`, [vId], 'anticipation');
    }
    if (isFloridRole(role) && info?.unusualResolution) {
      addV('Y63_SP5_RES', info.susStep, `${vName}: kurze oder mit Achteln verzierte Vorhaltsauflösung (§63/§64).`, [vId]);
    }
    if (isFloridRole(role) && info?.downbeatException) {
      addV('Y66_SP5_DOWNBEAT', sp.startStep, `${vName}: Durchgangs- oder Wechselnote auf der schweren Zählzeit (§66).`, [vId]);
    } else if (!isMelody && info?.type === 'neighbor' && sp.durationSteps >= half) {
      addV('Y66_HALF_NEIGHBOR', sp.startStep, `${vName}: Wechselnote ${pitchName(sp.pitch, keyCtx)} als halbe Note (so lang nur im Durchgang, §66).`, [vId]);
    }
    if (isFloridRole(role) && info?.unusualFigureLengths) {
      addV('Y68_SP5_LENGTH', sp.startStep, `${vName}: Dauer der Töne in Doppelwechselnote oder Cambiata (§68/§69).`, [vId]);
    }
    // §6 p. 6: VII in major / VII# in melodic minor cannot be a non-chord tone if it is the last note in penultimate measure
    if (
      keyCtx.hasLeadingTone &&
      sp.endStep === penultEndStep &&
      mod12(sp.pitch) === keyCtx.leadingTonePc &&
      info?.type !== 'chord'
    ) {
      addV('Y06_LT_RES', sp.startStep, `${vName}: Leitton ${pitchName(sp.pitch, keyCtx)} darf als letzte Note des vorletzten Taktes keine harmoniefremde Note sein (§6).`, [vId]);
    }
  }
}

/** §35A/B, §36A: the two forms of the sixth and seventh degree within one voice. */
function checkMelodicMinor(ctx, voice) {
  const { addV, keyCtx, harmonyAtStep } = ctx;
  const { vId, notes, ncts, vName } = voice;

  for (let i = 0; i < notes.length; i++) {
    const sp = notes[i];
    const pc = mod12(sp.pitch);
    const isCT = isChordToneAtStep(ncts[i], sp.startStep);

    if (isCT && pc === keyCtx.raised6Pc && i + 1 < notes.length) {
      // §35A VI# as chord tone should be in ascending stepwise movement
      const upNext = notes[i + 1].pitch - sp.pitch;
      const upPrev = i > 0 ? sp.pitch - notes[i - 1].pitch : 1;
      if (upNext <= 0 || upNext > 2 || upPrev <= 0 || upPrev > 2) {
        addV('Y35_MEL_MINOR', sp.startStep, `${vName}: Akkordton VI# (${pitchName(sp.pitch, keyCtx)}) außerhalb aufsteigender Stufenbewegung (§35A).`, [vId], 'chordTone');
      }
    }
    if (isCT && pc === keyCtx.natural7Pc && i + 1 < notes.length) {
      // §35B VII natural as chord tone should be in descending stepwise movement
      const dnNext = notes[i + 1].pitch - sp.pitch;
      const dnPrev = i > 0 ? sp.pitch - notes[i - 1].pitch : -1;
      if (dnNext >= 0 || dnNext < -2 || dnPrev >= 0 || dnPrev < -2) {
        addV('Y35_MEL_MINOR', sp.startStep, `${vName}: Akkordton VII♮ (${pitchName(sp.pitch, keyCtx)}) außerhalb absteigender Stufenbewegung (§35B).`, [vId], 'chordTone');
      }
    }

    // §36A Close positioning of altered & unaltered VI or VII in same voice (need >= 2 other notes OR another intervening chord between!)
    if (i + 2 < notes.length) {
      const j = i + 2;
      const pcJ = mod12(notes[j].pitch);
      const conflict6 = (pc === keyCtx.natural6Pc && pcJ === keyCtx.raised6Pc) || (pc === keyCtx.raised6Pc && pcJ === keyCtx.natural6Pc);
      const conflict7 = (pc === keyCtx.natural7Pc && pcJ === keyCtx.raised7Pc) || (pc === keyCtx.raised7Pc && pcJ === keyCtx.natural7Pc);
      if (conflict6 || conflict7) {
        const hI = harmonyAtStep[sp.startStep];
        const hJ = harmonyAtStep[notes[j].startStep];
        const noInterveningChord = !hI || !hJ || Math.abs(hJ.index - hI.index) <= 1;
        if (noInterveningChord) {
          const bothCT = isCT && isChordToneAtStep(ncts[j], notes[j].startStep);
          if (bothCT && hI === hJ) {
            addV('R36_CHROM_RED', notes[j].startStep, `${vName}: alterierte und nicht-alterierte Form derselben Stufe (Akkordtöne) zu dicht im selben Takt (§36A).`, [vId]);
          } else {
            addV('Y35_MEL_MINOR', notes[j].startStep, `${vName}: alterierte und nicht-alterierte Form derselben Stufe ohne ausreichenden Abstand (§36A).`, [vId], 'relation');
          }
        }
      }
    }
  }
}

/** §24, §25: long runs of steps, crowded and successive leaps. */
function checkMotionDensity(ctx, voice) {
  const { addV } = ctx;
  const { vId, role, notes, vName, leapFlags, intervals } = voice;

  // §24 Excessive stepwise movement
  let uniStepCount = 0;
  let uniStepDir = 0;
  let anyStepCount = 0;
  const maxUniSteps = role === 'sp3' ? 9 : 7;
  const maxAnySteps = role === 'sp2' ? 14 : (role === 'sp1' || role === 'sp4' ? 10 : 999);

  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i];
    if (iv.genericInterval === 2) {
      anyStepCount++;
      const d = Math.sign(iv.semiSigned);
      if (d === uniStepDir) uniStepCount++;
      else { uniStepDir = d; uniStepCount = 1; }
      if (uniStepCount === maxUniSteps + 1) {
        addV('Y24_STEPS', notes[i + 1].startStep, `${vName}: mehr als ${maxUniSteps} Schritte in gleicher Richtung (§24.1).`, [vId]);
      }
      if (anyStepCount === maxAnySteps + 1) {
        addV('Y24_STEPS', notes[i + 1].startStep, `${vName}: mehr als ${maxAnySteps} Stufenbewegungen in Folge (§24.2).`, [vId]);
      }
    } else {
      uniStepCount = 0;
      uniStepDir = 0;
      anyStepCount = 0;
    }
  }

  // §25 Leaps: density, consecutive leaps, unidirectional leaps, 5th/6th/8ve immediate opposite motion & compensation
  const maxLeaps10 = (role === 'sp2' || role === 'sp3') ? 6 : 8;
  const maxLeaps15 = (role === 'sp2' || role === 'sp3') ? 8 : 10;
  let inDense10 = false;
  if (leapFlags.length >= 9) {
    let c10 = 0;
    for (let k = 0; k < 9; k++) if (leapFlags[k]) c10++;
    for (let i = 0; i + 9 <= leapFlags.length; i++) {
      if (i > 0) {
        if (leapFlags[i - 1]) c10--;
        if (leapFlags[i + 8]) c10++;
      }
      if (c10 > maxLeaps10) {
        if (!inDense10) {
          addV('Y25_LEAPS', notes[i + 9].startStep, `${vName}: zu hohe Sprungdichte (${c10} Sprünge in 10 Noten, §25).`, [vId], 'density');
          inDense10 = true;
        }
      } else {
        inDense10 = false;
      }
    }
  }
  let inDense15 = false;
  if (leapFlags.length >= 14) {
    let c15 = 0;
    for (let k = 0; k < 14; k++) if (leapFlags[k]) c15++;
    for (let i = 0; i + 14 <= leapFlags.length; i++) {
      if (i > 0) {
        if (leapFlags[i - 1]) c15--;
        if (leapFlags[i + 13]) c15++;
      }
      if (c15 > maxLeaps15) {
        if (!inDense15) {
          addV('Y25_LEAPS', notes[i + 14].startStep, `${vName}: zu hohe Sprungdichte (${c15} Sprünge in 15 Noten, §25).`, [vId], 'density');
          inDense15 = true;
        }
      } else {
        inDense15 = false;
      }
    }
  }

  // §25 Consecutive leaps (> 2 consecutive leaps, ignoring up to 1 third in SP2/3 or up to 2 thirds in SP1/4)
  const allowedIgnoredThirds = (role === 'sp1' || role === 'sp4') ? 2 : 1;
  const maxConsecutiveLeaps = role === 'sp5' ? 3 : 2;
  let leapRunStart = -1;
  const checkLeapRun = (startIdx, endIdxExclusive) => {
    const runLen = endIdxExclusive - startIdx;
    if (runLen <= maxConsecutiveLeaps) return;
    let thirdsInRun = 0;
    for (let k = startIdx; k < endIdxExclusive; k++) {
      if (intervals[k].genericInterval === 3) thirdsInRun++;
    }
    const effectiveLeaps = runLen - Math.min(thirdsInRun, allowedIgnoredThirds);
    if (effectiveLeaps > maxConsecutiveLeaps) {
      addV('Y25_LEAPS', notes[endIdxExclusive].startStep, `${vName}: mehr als ${maxConsecutiveLeaps} aufeinanderfolgende Sprünge (${runLen} Sprünge in Folge, §25).`, [vId], 'series');
    }
  };
  for (let i = 0; i <= intervals.length; i++) {
    const isL = i < intervals.length && leapFlags[i];
    if (isL) {
      if (leapRunStart < 0) leapRunStart = i;
    } else if (leapRunStart >= 0) {
      checkLeapRun(leapRunStart, i);
      leapRunStart = -1;
    }
  }
}

/** §25, §27, §28D: preparation, resolution and compensation of every leap. */
function checkLeaps(ctx, voice) {
  const { quarter, addV, keyCtx, activeVoiceIds, harmonyAtStep } = ctx;
  const { vId, role, notes, vName, intervals, firstScored } = voice;

  let octaveLeapCount = 0;
  let lastBigLeapIdx = -99;
  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i];
    if (iv.genericInterval < 3) continue;
    const leapDir = Math.sign(iv.semiSigned);

    // §27 p. 23 [YELLOW]: Do not abuse octave leaps or cluster large leaps (>= 6th) closely (especially in SP2/SP3)
    if (iv.semiAbs === 12) {
      octaveLeapCount++;
      if (octaveLeapCount >= 2) {
        addV('Y25_LEAPS', notes[i + 1].startStep, `${vName}: mehrfacher Oktavsprung in einer Stimme (§27).`, [vId], 'large');
      }
    }
    if (iv.genericInterval >= 6 && (role === 'sp2' || role === 'sp3')) {
      if (i - lastBigLeapIdx <= 3 && i - lastBigLeapIdx > 1) {
        addV('Y25_LEAPS', notes[i + 1].startStep, `${vName}: große Sprünge (≥ Sexte) zu dicht hintereinander in ${role.toUpperCase()} (§27).`, [vId], 'large');
      }
      lastBigLeapIdx = i;
    }
    if (i + 2 < firstScored) continue;

    // Two consecutive leaps check (§25 & §28D)
    if (i + 1 < intervals.length && intervals[i + 1].genericInterval >= 3) {
      const iv2 = intervals[i + 1];
      const sameDir = Math.sign(iv2.semiSigned) === leapDir;
      if (sameDir) {
        const prevSameDirLeap = i > 0 && intervals[i - 1].genericInterval >= 3 && Math.sign(intervals[i - 1].semiSigned) === leapDir;
        const nextSameDirLeap = (i + 2 < intervals.length) && intervals[i + 2].genericInterval >= 3 && Math.sign(intervals[i + 2].semiSigned) === leapDir;
        const twoThirdsInSp1Or4 = (role === 'sp1' || role === 'sp4' || role === 'sp5') && iv.genericInterval === 3 && iv2.genericInterval === 3 && !prevSameDirLeap && !nextSameDirLeap;
        const totalSpan = Math.abs(notes[i + 2].pitch - notes[i].pitch);
        if (!twoThirdsInSp1Or4) {
          if (totalSpan >= 10 || totalSpan === 6) {
            addV('R25_LEAP_RED', notes[i + 2].startStep, `${vName}: zwei gleichgerichtete Sprünge umreißen Dissonanz/weiten Rahmen (§25).`, [vId], 'span');
          } else {
            addV('Y25_LEAPS', notes[i + 2].startStep, `${vName}: zwei gleichgerichtete Sprünge (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}→${pitchName(notes[i + 2].pitch, keyCtx)}, §25).`, [vId], 'series');
          }
        } else {
          // §25 p. 19 [GREEN]: 2 unidirectional 3rds allowed in SP1/SP4, avoiding increases quality; also needs 5th-like compensation (§25.2)!
          addV(role === 'sp5' ? 'G25_SP5_THIRDS' : 'G25_TWO_THIRDS', notes[i + 2].startStep, `${vName}: zwei gleichgerichtete Terzsprünge (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}→${pitchName(notes[i + 2].pitch, keyCtx)}, §25).`, [vId]);
          if (!isLeapSequenceCompensated(notes, intervals, i, i + 2, 5, keyCtx, role === 'sp4', quarter)) {
            addV('Y25_LEAPS', notes[i + 2].startStep, `${vName}: zwei gleichgerichtete Terzsprünge (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}→${pitchName(notes[i + 2].pitch, keyCtx)}) nicht ausgeglichen (§25).`, [vId], 'series');
          }
        }
      } else if (iv.genericInterval >= 6 && iv2.genericInterval >= 6) {
        // §28D: Two consecutive 6th or 8ve leaps (even in opposite directions) only allowed in difficult cases
        addV('Y25_LEAPS', notes[i + 2].startStep, `${vName}: zwei aufeinanderfolgende Sext-/Oktavsprünge (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}→${pitchName(notes[i + 2].pitch, keyCtx)}, §28D).`, [vId], 'sixths');
      }
    }

    // §25 p. 20 Exc. 3: Quarter-note neighbor immediately before or after a leap
    const hasQuarterNeighborBefore = i >= 2
      && (role === 'sp5' ? notes[i - 1].durationSteps <= quarter : notes[i - 1].durationSteps === quarter)
      && intervals[i - 1].genericInterval === 2
      && notes[i - 2].pitch === notes[i].pitch;
    const hasQuarterNeighborAfter = (i + 2 < intervals.length)
      && (role === 'sp5' ? notes[i + 2].durationSteps <= quarter : notes[i + 2].durationSteps === quarter)
      && intervals[i + 1].genericInterval === 2
      && notes[i + 3].pitch === notes[i + 1].pitch;

    const oppBefore = i > 0 && (
      Math.sign(intervals[i - 1].semiSigned) === -leapDir ||
      (hasQuarterNeighborBefore && (i < 3 || Math.sign(intervals[i - 3].semiSigned) === -leapDir))
    );
    const oppAfterImmediate = (i + 1 < intervals.length) && (
      Math.sign(intervals[i + 1].semiSigned) === -leapDir ||
      (hasQuarterNeighborAfter && (i + 3 >= intervals.length || Math.sign(intervals[i + 3].semiSigned) === -leapDir))
    );

    // §25 6th and 8ve leaps: immediate opposite motion in upper voices stays RED; Bass 6th/8ve & 10/14-note window compensation become YELLOW!
    const isBassVoice = vId === activeVoiceIds[activeVoiceIds.length - 1];
    if (iv.genericInterval >= 6 && role !== 'sp4') {
      const isFinalLeap = i === intervals.length - 1;
      if (!isFinalLeap && !oppAfterImmediate) {
        addV('R25_LEAP_RED', notes[i + 1].startStep, `${vName}: Sext-/Oktavsprung (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}) nicht sofort in Gegenrichtung verlassen (§25).`, [vId], isBassVoice ? 'compensation' : 'resolution');
      } else if (isFinalLeap && !oppBefore) {
        addV('R25_LEAP_RED', notes[i + 1].startStep, `${vName}: unvorbereiteter Sext-/Oktavsprung in den Schlusston (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}, §25).`, [vId], isBassVoice ? 'compensation' : 'preparation');
      }
      if (i > 0 && !oppBefore && !isFinalLeap) {
        addV('R25_LEAP_RED', notes[i + 1].startStep, `${vName}: Sext-/Oktavsprung (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}) nicht aus der Gegenrichtung vorbereitet (§25).`, [vId], isBassVoice ? 'compensation' : 'preparation');
      }
    } else if (iv.genericInterval === 5 && role !== 'sp4') {
      const isFinalLeap = i === intervals.length - 1;
      const hFrom = harmonyAtStep[notes[i].startStep]?.chord;
      const hTo = harmonyAtStep[notes[i + 1].startStep]?.chord;
      const functionalBassFifth = isBassVoice && hFrom && hTo && hFrom !== hTo
        && hFrom.inversion === 0 && hTo.inversion === 0
        && mod12(notes[i].pitch) === hFrom.rootPc && mod12(notes[i + 1].pitch) === hTo.rootPc;
      const isBassFinalCadence = isFinalLeap && isBassVoice;
      const oppAfterOneNote = (i + 2 < intervals.length) && Math.sign(intervals[i + 2].semiSigned) === -leapDir;
      const ok5thMotion = oppAfterImmediate
        || (oppBefore && (oppAfterOneNote || isFinalLeap))
        || (i === 0 && oppAfterOneNote)
        || isBassFinalCadence
        || functionalBassFifth;
      if (!ok5thMotion) {
        addV('Y25_LEAPS', notes[i + 1].startStep, `${vName}: Quintsprung (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}) ohne unmittelbare Gegenbewegung (§25).`, [vId], 'fifth');
      }
    }

    // §25.2-4 Leap compensation within window (5th -> GREEN, exempt functional Bass 5ths; 6th/8ve window -> YELLOW)
    if (iv.genericInterval >= 5) {
      const biggerAdjacentLeap =
        (i > 0 && intervals[i - 1].semiAbs > iv.semiAbs) ||
        (i + 1 < intervals.length && intervals[i + 1].semiAbs > iv.semiAbs);
      if (!biggerAdjacentLeap) {
        const hFrom = harmonyAtStep[notes[i].startStep]?.chord;
        const hTo = harmonyAtStep[notes[i + 1].startStep]?.chord;
        const functionalBassFifth = iv.genericInterval === 5 && isBassVoice && hFrom && hTo && hFrom !== hTo
          && hFrom.inversion === 0 && hTo.inversion === 0
          && mod12(notes[i].pitch) === hFrom.rootPc && mod12(notes[i + 1].pitch) === hTo.rootPc;
        const isBassFinalCadence5th = iv.genericInterval === 5 && i === intervals.length - 1 && isBassVoice;
        if (!isBassFinalCadence5th && !functionalBassFifth && !isLeapSequenceCompensated(notes, intervals, i, i + 1, iv.genericInterval, keyCtx, role === 'sp4', quarter)) {
          if (iv.genericInterval >= 6) {
            addV('R25_LEAP_RED', notes[i + 1].startStep, `${vName}: ${iv.genericInterval === 6 ? 'Sext' : 'Oktav'}sprung (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}) nicht schrittweise ausgeglichen (§25.${iv.genericInterval === 6 ? '3' : '4'}).`, [vId], 'compensation');
          } else {
            addV('Y25_LEAPS', notes[i + 1].startStep, `${vName}: Quintsprung (${pitchName(notes[i].pitch, keyCtx)}→${pitchName(notes[i + 1].pitch, keyCtx)}) nicht ausgeglichen (§25.2).`, [vId], 'fifth');
          }
        }
      }
    }
  }
}

/** §28: melodic tritone outlined in 3 or 4 consecutive notes at contour turning points. */
function checkMelodicTritones(ctx, voice) {
  const { barSteps, addV, keyCtx, activeVoiceIds, numVoices } = ctx;
  const { vId, notes, vName, firstScored } = voice;

  for (const winLen of [3, 4]) {
    for (let i = Math.max(0, firstScored - winLen + 1); i + winLen <= notes.length; i++) {
      const pFirst = notes[i].pitch;
      const pLast = notes[i + winLen - 1].pitch;
      if (Math.abs(pLast - pFirst) !== 6) continue;

      // Check monotonic OR extreme-turning-point tritone outline inside 3–4 consecutive notes (§28A)
      const monoDir = Math.sign(pLast - pFirst);
      const loTri = Math.min(pFirst, pLast);
      const hiTri = Math.max(pFirst, pLast);
      let isMono = true;
      let isStrictExtrema = true;
      for (let k = i; k < i + winLen - 1; k++) {
        const d = Math.sign(notes[k + 1].pitch - notes[k].pitch);
        if (d !== monoDir) isMono = false;
      }
      for (let k = i + 1; k < i + winLen - 1; k++) {
        if (notes[k].pitch <= loTri || notes[k].pitch >= hiTri) {
          isStrictExtrema = false;
          break;
        }
      }
      if (!isMono && !isStrictExtrema) continue;

      const prevIv28 = i > 0 ? analyzeInterval(notes[i - 1].pitch, pFirst, keyCtx) : null;
      const nextIv28 = (i + winLen < notes.length) ? analyzeInterval(pLast, notes[i + winLen].pitch, keyCtx) : null;
      const prevSameStep = prevIv28 !== null
        && Math.sign(pFirst - notes[i - 1].pitch) === monoDir
        && prevIv28.genericInterval === 2 && !prevIv28.isAugOrDim;
      const nextSameStep = nextIv28 !== null
        && Math.sign(notes[i + winLen].pitch - pLast) === monoDir
        && nextIv28.genericInterval === 2 && !nextIv28.isAugOrDim;

      // §28B & §28C resolution check for both tritone notes
      const targetFirst = expectedTritoneResolutionPcs(mod12(pFirst), keyCtx);
      const targetLast = expectedTritoneResolutionPcs(mod12(pLast), keyCtx);
      const firstPreparedOrResolved = targetFirst.length > 0 && i > 0
        && targetFirst.includes(mod12(notes[i - 1].pitch))
        && Math.abs(pFirst - notes[i - 1].pitch) <= 2;
      const lastResolved = targetLast.length > 0 && (i + winLen < notes.length)
        && targetLast.includes(mod12(notes[i + winLen].pitch))
        && Math.abs(notes[i + winLen].pitch - pLast) <= 2;
      const bothResolvedByTable = firstPreparedOrResolved && lastResolved;

      // §28C: last tritone note is longer than previous OR repeated inside the same measure
      const lastSp = notes[i + winLen - 1];
      const prevToLastSp = notes[i + winLen - 2];
      const lastIsLonger = lastSp.durationSteps > prevToLastSp.durationSteps;
      const lastBar = Math.floor(lastSp.startStep / barSteps);
      let lastRepeatedInBar = false;
      for (let k = i + winLen; k < notes.length && Math.floor(notes[k].startStep / barSteps) === lastBar; k++) {
        if (notes[k].pitch === pLast) { lastRepeatedInBar = true; break; }
      }

      if (!prevSameStep && !nextSameStep) {
        // §28B: Allowed if surrounded by opposite motion AND both tritone notes resolve properly per Major/Minor table
        const oppBefore = i > 0 && Math.sign(pFirst - notes[i - 1].pitch) === -monoDir;
        const oppAfter = (i + winLen < notes.length) && Math.sign(notes[i + winLen].pitch - pLast) === -monoDir;
        if (!(oppBefore && oppAfter && bothResolvedByTable)) {
          const isOuterVoice28 = numVoices === 2 || vId === activeVoiceIds[0] || vId === activeVoiceIds[activeVoiceIds.length - 1];
          addV('R28_TRITONE', lastSp.startStep, `${vName}: unaufgelöster melodischer Tritonusrahmen (${pitchName(pFirst, keyCtx)}…${pitchName(pLast, keyCtx)}, §28A).`, [vId], isOuterVoice28 ? 'outer' : 'inner');
        }
      } else if ((lastIsLonger || lastRepeatedInBar) && !bothResolvedByTable) {
        // §28C [YELLOW]: Even with same-direction step, both tritone notes must resolve if last is longer or repeated in measure
        addV('Y28_TRITONE_LEN', lastSp.startStep, `${vName}: melodischer Tritonus (${pitchName(pFirst, keyCtx)}…${pitchName(pLast, keyCtx)}) mit verlängerter/wiederholter Zielnote ohne Auflösung (§28C).`, [vId]);
      }
    }
  }
}

/** §32A: repeated groups of two, three or four notes. */
function checkMotifs(ctx, voice) {
  const { barSteps, addV, keyCtx } = ctx;
  const { vId, role, notes, vName, rootMotions, firstScored } = voice;

  for (let i = Math.max(0, firstScored - 2); i + 3 < notes.length; i++) {
    if (
      notes[i].pitch === notes[i + 2].pitch &&
      notes[i + 1].pitch === notes[i + 3].pitch &&
      notes[i].pitch !== notes[i + 1].pitch &&
      notes[i].durationSteps === notes[i + 2].durationSteps &&
      !(rootMotions[i] && rootMotions[i + 1] && rootMotions[i + 2])
    ) {
      if (role === 'sp1' || role === 'sp4') {
        addV('R32_MOTIF_RED', notes[i + 2].startStep, `${vName}: unmittelbare 2-Ton-Motivwiederholung in ${role.toUpperCase()} verboten (§32Aa Fn. 16).`, [vId], 'repeat');
      } else if (role === 'sp2' || (role === 'sp5' && notes[i + 1].durationSteps === notes[i].durationSteps)) {
        addV('Y32_MELODY', notes[i + 2].startStep, `${vName}: unmittelbare 2-Ton-Motivwiederholung (${pitchName(notes[i].pitch, keyCtx)}–${pitchName(notes[i + 1].pitch, keyCtx)}, §32Aa).`, [vId], 'repeat');
      } else if (role === 'sp3') {
        // §32Aa Fn. 16 [GREEN-BG]: Allowed in SP3, avoiding improves quality
        addV('G32_MOTIF_SP3', notes[i + 2].startStep, `${vName} (SP3): unmittelbare 2-Ton-Motivwiederholung (${pitchName(notes[i].pitch, keyCtx)}–${pitchName(notes[i + 1].pitch, keyCtx)}, §32Aa Fn. 16).`, [vId]);
      }
    }
  }

  // §32Ab & §32Ac: 3- or 4-note fragment repeated 3 times (immediate with matching durations, or non-adjacent on same beat)
  for (const fragLen of [3, 4]) {
    const immediateMotifSigs = new Set();
    for (let i = 0; i + fragLen * 3 <= notes.length; i++) {
      let sameAll = true;
      for (let rep = 1; rep <= 2 && sameAll; rep++) {
        const off = i + rep * fragLen;
        for (let k = 0; k < fragLen; k++) {
          if (notes[i + k].pitch !== notes[off + k].pitch) { sameAll = false; break; }
          const isLastNoteOfFrag = k === fragLen - 1;
          if (!isLastNoteOfFrag && notes[i + k].durationSteps !== notes[off + k].durationSteps) { sameAll = false; break; }
        }
      }
      if (sameAll) {
        const beat = notes[i].startStep % barSteps;
        let sig = ((beat * 128 + notes[i].pitch) * 128 + notes[i + 1].pitch) * 128 + notes[i + 2].pitch;
        if (fragLen === 4) sig = sig * 128 + notes[i + 3].pitch;
        if (!immediateMotifSigs.has(sig)) {
          immediateMotifSigs.add(sig);
          addV('Y32_MELODY', notes[i + fragLen * 2].startStep, `${vName}: dreifache unmittelbare Wiederholung einer ${fragLen}-Ton-Gruppe (§32Ab).`, [vId], 'repeat');
        }
      }
    }

    // Each group that starts in a scored bar: how often has it been heard on this beat, overlaps aside?
    const groups = notes.length - fragLen + 1;
    const sigs = new Array(Math.max(0, groups));
    for (let i = 0; i < groups; i++) {
      let sig = (((notes[i].startStep % barSteps) * 128 + notes[i].pitch) * 128 + notes[i + 1].pitch) * 128 + notes[i + 2].pitch;
      if (fragLen === 4) sig = sig * 128 + notes[i + 3].pitch;
      sigs[i] = sig;
    }
    for (let i = firstScored; i < groups; i++) {
      const sig = sigs[i];
      let count = 0;
      let last = -fragLen;
      for (let k = 0; k <= i; k++) {
        if (sigs[k] !== sig || k < last + fragLen) continue;
        count++;
        last = k;
        if (count > 3) break;
      }
      if (count === 3 && last === i && !immediateMotifSigs.has(sig)) {
        addV('Y32_MELODY', notes[i].startStep, `${vName}: ${fragLen}-Ton-Motiv dreimal auf gleicher Zählzeit wiederholt (§32Ac).`, [vId], 'repeat');
      }
    }
  }
}

/** §32B–D and climax: lines that circle around few notes. */
function checkStagnation(ctx, voice) {
  const { fromStep, barSteps, addV, keyCtx, activeVoiceIds } = ctx;
  const { vId, role, notes, homophonic, vName, firstScored } = voice;

  // §32Ca & §32Cb: Many tonic notes in highest or lowest part (excluding last note!)
  if ((vId === activeVoiceIds[0] || vId === activeVoiceIds[activeVoiceIds.length - 1]) && notes.length > 1 && !homophonic) {
    const nonFinalLen = notes.length - 1;
    let inTonic6 = false;
    for (let i = Math.max(0, firstScored - 6); i + 6 <= nonFinalLen; i++) {
      let tc = 0;
      for (let k = i; k < i + 6; k++) {
        if (mod12(notes[k].pitch) === keyCtx.root) tc++;
      }
      if (tc >= 3) {
        if (!inTonic6) {
          addV('Y32_MELODY', notes[i + 5].startStep, `${vName}: ${tc} Grundtöne innerhalb von 6 Noten in einer Außenstimme (§32Ca).`, [vId], 'tonic');
          inTonic6 = true;
        }
      } else {
        inTonic6 = false;
      }
    }

    const maxTonic12 = role === 'sp4' ? 5 : 4;
    let inTonic12 = false;
    for (let i = Math.max(0, firstScored - 12); i + 12 <= nonFinalLen; i++) {
      let tc = 0;
      for (let k = i; k < i + 12; k++) {
        if (mod12(notes[k].pitch) === keyCtx.root) tc++;
      }
      if (tc >= maxTonic12) {
        if (!inTonic12) {
          addV('Y32_MELODY', notes[i + 11].startStep, `${vName}: ${tc} Grundtöne innerhalb von 12 Noten in einer Außenstimme (§32Cb).`, [vId], 'tonic');
          inTonic12 = true;
        }
      } else {
        inTonic12 = false;
      }
    }
  }

  // §32Da: 5 consecutive notes within <= 2nd interval (<= 2 semitones) -> RED!
  let inStag2 = false;
  for (let i = Math.max(0, firstScored - 5); i + 5 <= notes.length; i++) {
    let minP = notes[i].pitch;
    let maxP = minP;
    for (let k = i + 1; k < i + 5; k++) {
      const p = notes[k].pitch;
      if (p < minP) minP = p;
      else if (p > maxP) maxP = p;
    }
    if (!homophonic && maxP - minP <= 2 && !(role === 'iso' && (notes[i + 4].endStep - notes[i].startStep) < 2 * barSteps)) {
      if (!inStag2) {
        addV('R32_MOTIF_RED', notes[i + 4].startStep, `${vName}: Stagnation – 5 aufeinanderfolgende Noten innerhalb einer Sekunde (§32Da).`, [vId], 'stagnation');
        inStag2 = true;
      }
    } else {
      inStag2 = false;
    }
  }

  // §32Db: 7/8/9 notes within a 3rd (<= 4 semitones) -> YELLOW
  const stag3Len = (role === 'sp1' || role === 'sp4') ? 7 : (role === 'sp2' ? 8 : 9);
  let inStag3 = false;
  for (let i = Math.max(0, firstScored - stag3Len); i + stag3Len <= notes.length; i++) {
    let minP = notes[i].pitch;
    let maxP = minP;
    for (let k = i + 1; k < i + stag3Len; k++) {
      const p = notes[k].pitch;
      if (p < minP) minP = p;
      else if (p > maxP) maxP = p;
    }
    if (!homophonic && maxP - minP <= 4) {
      if (!inStag3) {
        addV('Y32_MELODY', notes[i + stag3Len - 1].startStep, `${vName}: Stagnation – ${stag3Len} Noten innerhalb einer Terz (§32Db).`, [vId], 'stagnation');
        inStag3 = true;
      }
    } else {
      inStag3 = false;
    }
  }

  // §32Dc: 11/12 notes within a 4th (<= 5 semitones) -> YELLOW
  const stag4Len = role === 'sp5' ? 14 : (role === 'sp3' ? 12 : 11);
  let inStag4 = false;
  for (let i = Math.max(0, firstScored - stag4Len); i + stag4Len <= notes.length; i++) {
    let minP = notes[i].pitch;
    let maxP = minP;
    for (let k = i + 1; k < i + stag4Len; k++) {
      const p = notes[k].pitch;
      if (p < minP) minP = p;
      else if (p > maxP) maxP = p;
    }
    if (!homophonic && maxP - minP <= 5) {
      if (!inStag4) {
        addV('Y32_MELODY', notes[i + stag4Len - 1].startStep, `${vName}: Stagnation – ${stag4Len} Noten innerhalb einer Quarte (§32Dc).`, [vId], 'stagnation');
        inStag4 = true;
      }
    } else {
      inStag4 = false;
    }
  }

  // §32B: Same note >= 5 times within 9 adjacent notes
  let inPitch9 = false;
  for (let i = Math.max(0, firstScored - 9); i + 9 <= notes.length; i++) {
    let hit5 = false;
    for (let a = i; a < i + 5; a++) {
      const p = notes[a].pitch;
      let cnt = 1;
      for (let b = a + 1; b < i + 9; b++) {
        if (notes[b].pitch === p) cnt++;
      }
      if (cnt >= 5) { hit5 = true; break; }
    }
    if (hit5 && !homophonic) {
      if (!inPitch9) {
        addV('Y32_MELODY', notes[i + 8].startStep, `${vName}: derselbe Ton 5-mal innerhalb von 9 Noten (§32B).`, [vId], 'frequency');
        inPitch9 = true;
      }
    } else {
      inPitch9 = false;
    }
  }

  // §32: green even in the upper voice. The cantus is explicitly exempt.
  if (fromStep === 0 && role !== 'cantus' && notes.length >= 5) {
    let maxP = -Infinity;
    let firstHit = null;
    let secondHit = null;
    for (let i = 0; i < notes.length; i++) {
      const p = notes[i].pitch;
      if (p > maxP) {
        maxP = p;
        firstHit = notes[i];
        secondHit = null;
      } else if (p === maxP && secondHit === null) {
        secondHit = notes[i];
      }
    }
    if (secondHit !== null) {
      addV('G32_CLIMAX', secondHit.startStep, `${vName}: melodischer Hochpunkt ${pitchName(maxP, keyCtx)} mehrfach erreicht (§32).`, [vId],
        vId === activeVoiceIds[0] ? 'top' : 'other', firstHit.startStep);
    }
  }
}

/** §31: all active voices repeat their note together. */
function checkCommonRepeat(ctx) {
  const { fromStep, throughStep, addV, voices, activeVoiceIds, numVoices, fixedMelody, choraleSong, harmonyAtStep } = ctx;

  if (numVoices >= 2) {
    const hasIso = activeVoiceIds.some(id => voices[id].role === 'iso');
    for (let s = Math.max(1, fromStep); s < throughStep; s++) {
      let allArticulateSamePitch = true;
      for (const vId of activeVoiceIds) {
        const prev = voices[vId].atStep[s - 1];
        const curr = voices[vId].atStep[s];
        if (!prev || !curr || !curr.isOnset || prev.pitch !== curr.pitch) {
          allArticulateSamePitch = false;
          break;
        }
      }
      if (allArticulateSamePitch) {
        const isoSyllabicRepeat = (hasIso || choraleSong) && fixedMelody
          && harmonyAtStep[s - 1] === harmonyAtStep[s]
          && fixedMelody.atStep[s]?.isOnset
          && fixedMelody.atStep[s - 1]?.pitch === fixedMelody.atStep[s]?.pitch;
        if (!isoSyllabicRepeat) {
          addV('R31_REPEAT_RED', s, 'Gleichzeitige Tonwiederholung in allen Stimmen ist verboten (§31).', activeVoiceIds, 'all');
        }
      }
    }
  }
}

/** §37–§39, §50–§55, §61–§67: what sounds together, step by step. */
function checkVerticals(ctx) {
  const { piece, fromStep, scoreFromStep, throughStep, dissonance, half, qPerBar, barSteps, clashSteps, addV, tally, measures,
    voices, activeVoiceIds, fixedMelody, complete, harmonyAtStep, nctMap } = ctx;

  // Step-by-step vertical checks (crossing duration, doubling, fourths, tritones, suspension clash, dissonances)
  const crossingRuns = new Map(); // pairKey -> { start, len }
  const nctByVoice = {};
  for (let vi = 0; vi < activeVoiceIds.length; vi++) {
    const id = activeVoiceIds[vi];
    nctByVoice[id] = nctMap.get(id);
  }
  const sounding = [];
  const dissonances = [];
  const judgeDissonance = dissonance ? createDissonanceJudge(piece, { frontier: complete ? Infinity : throughStep }) : null;

  for (let s = fromStep; s < throughStep; s++) {
    if (tally.aborted) return;
    const h = harmonyAtStep[s];
    const isBeat1 = (s % barSteps) === 0;
    const isBeat3 = qPerBar === 4 && (s % barSteps) === half;
    const isHarmonyStart = h && s === h.startStep;

    if (s > 0 && crossingRuns.size === 0 && !isBeat1 && !isBeat3 && !isHarmonyStart && !(h && s === h.endStep - 1)) {
      let anyChange = false;
      for (let vi = 0; vi < activeVoiceIds.length; vi++) {
        const trackAt = voices[activeVoiceIds[vi]].atStep;
        if (trackAt[s]?.span !== trackAt[s - 1]?.span) {
          anyChange = true;
          break;
        }
      }
      if (!anyChange) continue;
    }

    sounding.length = 0;
    for (let vi = 0; vi < activeVoiceIds.length; vi++) {
      const vId = activeVoiceIds[vi];
      const st = voices[vId].atStep[s];
      if (st) {
        const nct = nctByVoice[vId][st.noteIndex];
        sounding.push({ vId, id: vId, st, pitch: st.pitch, nct });
      }
    }
    if (sounding.length < 2) continue;
    // Before the scored bars only the length of a voice crossing matters.
    if (s < scoreFromStep && crossingRuns.size === 0 && sounding.every((item, i) => i === 0 || item.pitch <= sounding[i - 1].pitch)) continue;

    const measureIdx = Math.floor(s / barSteps);

    // Actual lowest sounding note at step `s`
    let actualBass = sounding[0];
    let anySoundingOnset = actualBass.st.isOnset;
    for (let i = 1; i < sounding.length; i++) {
      const cur = sounding[i];
      if (cur.st.isOnset) anySoundingOnset = true;
      if (cur.pitch < actualBass.pitch || (cur.pitch === actualBass.pitch && cur.vId > actualBass.vId)) {
        actualBass = cur;
      }
    }
    // §61-§67 by sounding intervals alone: the chord label cannot excuse a dissonance.
    if (judgeDissonance && anySoundingOnset) {
      let worst = null;
      for (let i = 0; i < sounding.length; i++) {
        for (let j = i + 1; j < sounding.length; j++) {
          const fault = judgeDissonance(sounding[i], sounding[j], s, actualBass.pitch, { labels: nctMap, harmony: h });
          if (fault && (!worst || DISSONANCE_ORDER.indexOf(fault.kind) < DISSONANCE_ORDER.indexOf(worst.kind))) worst = fault;
        }
      }
      if (worst) dissonances.push({ ...worst, step: s });
    }
    const releasedPitch = fixedMelody && s > 0 && !fixedMelody.atStep[s] ? fixedMelody.atStep[s - 1]?.pitch : null;
    const melodyRelease = releasedPitch != null && releasedPitch < actualBass.pitch && activeVoiceIds.every(id => {
      const previous = voices[id].atStep[s - 1];
      return !previous || previous.pitch >= releasedPitch;
    });

    // §39 All voices moving in similar direction to first beat of next harmony (in >= 3 voices)
    if (isHarmonyStart && s > 0 && sounding.length >= 3) {
      let allMoved = true;
      let commonDir = 0;
      for (const item of sounding) {
        const prev = voices[item.vId].atStep[s - 1];
        if (!prev || !item.st.isOnset || item.pitch === prev.pitch) {
          allMoved = false;
          break;
        }
        const d = Math.sign(item.pitch - prev.pitch);
        if (commonDir === 0) commonDir = d;
        else if (d !== commonDir) {
          allMoved = false;
          break;
        }
      }
      const isFinalCadence = measureIdx === measures - 1;
      const isSixthChord = h?.chord?.inversion === 1;
      if (allMoved && !isFinalCadence && !isSixthChord) {
        addV('Y39_ALL_SIM', s, 'Alle Stimmen bewegen sich in gleicher Richtung zum neuen Akkord (§39).', sounding.map(x => x.vId));
      }
    }

    const at = {
      s, h, isBeat1, isBeat3, isHarmonyStart, measureIdx, sounding, actualBass, anySoundingOnset, melodyRelease, crossingRuns,
    };
    checkDoublings(ctx, at);
    for (let idxU = 0; idxU < activeVoiceIds.length; idxU++) {
      for (let idxL = idxU + 1; idxL < activeVoiceIds.length; idxL++) checkPairAtStep(ctx, at, idxU, idxL);
    }
    if (sounding.length >= 3) checkClashes(ctx, at);
  }

  for (const fault of dissonances) {
    if (clashSteps.has(fault.step)) continue;
    addV('Y61_DISSONANCE', fault.step,
      `${DISSONANCE_KINDS[fault.kind]} (${fault.voices.map(id => VOICE_NAMES_DE[id]).join('/')}, §61–§67).`,
      fault.voices, fault.kind);
  }
}

const CHROMATIC_CLASHES = new WeakMap();

/** For every pitch class the set (as bits) of those that form a false relation with it in this key (§36B). */
function chromaticClashes(keyCtx) {
  let table = CHROMATIC_CLASHES.get(keyCtx);
  if (!table) {
    table = new Array(12).fill(0);
    const pair = (a, b) => {
      if (a == null || b == null) return;
      table[a] |= 1 << b;
      table[b] |= 1 << a;
    };
    if (keyCtx.isMinor) {
      pair(keyCtx.natural6Pc, keyCtx.raised6Pc);
      pair(keyCtx.natural7Pc, keyCtx.raised7Pc);
    }
    if (keyCtx.musicaFicta) {
      pair(keyCtx.natural7Pc, keyCtx.fictaRaised7Pc);
      pair(keyCtx.baseScalePcs[2], keyCtx.fictaPicardyPc);
    }
    CHROMATIC_CLASHES.set(keyCtx, table);
  }
  return table;
}

/** §52, §65, §36B: doubled leading tones, tritone tones and suspensions; false relations. */
function checkDoublings(ctx, at) {
  const { sparing, barSteps, addV, totalSteps, keyCtx, voices, activeVoiceIds, numVoices, harmonyAtStep, nctMap } = ctx;
  const { s, h, isHarmonyStart, sounding, actualBass, anySoundingOnset } = at;

  // §52 Leading tone doubling & Suspension doubling & §65 Suspension resolution clash & §36B Simultaneous false relation
  const activeChordLtPc = h?.chord?.usesFictaLeadingTone
    ? keyCtx.fictaRaised7Pc
    : (keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null);
  if (activeChordLtPc != null && h?.chord && (isHarmonyStart || s === h.endStep - 1)) {
    // §6 Table: VII/VII# is NOT a leading tone when current chord is III and next chord is not I
    const nextHAtEnd = h.endStep < totalSteps ? harmonyAtStep[h.endStep] : null;
    const isNotLtInIII = h.chord.rootDeg === 2 && nextHAtEnd?.chord?.rootDeg !== 0;
    const ltHolders = isNotLtInIII ? [] : sounding.filter(x => mod12(x.pitch) === activeChordLtPc && isChordToneAtStep(x.nct, s));
    if (ltHolders.length >= 2 && numVoices >= 5 && !sparing && !ltHolders.some(x => x.vId === actualBass.vId)) {
      // §52 Exc.: free from five voices on, as long as the bass has none of the two
      addV('R52_DOUBLING', s, 'Leittonverdopplung zweier Oberstimmen (§52).', ltHolders.map(x => x.vId), 'upper');
    } else if (ltHolders.length >= 2) {
      const allSp1 = activeVoiceIds.every(v => voices[v].role === 'cantus' || voices[v].role === 'sp1');
      if (isHarmonyStart && !allSp1) {
        addV('R52_DOUBLING', s, 'Leittonverdopplung auf dem ersten Schlag des Akkords verboten (§52).', ltHolders.map(x => x.vId), 'leading');
      } else if (h && s === h.endStep - 1) {
        // §52: at chord end, two LTs must resolve stepwise in opposite directions!
        const dirs = ltHolders.map(x => {
          const nextSp = voices[x.vId].notes[x.st.noteIndex + 1];
          if (!nextSp) return 0;
          const diff = nextSp.pitch - x.pitch;
          return Math.abs(diff) <= 2 ? Math.sign(diff) : 0;
        });
        if (!(dirs.includes(1) && dirs.includes(-1))) {
          addV('R52_DOUBLING', s, 'Verdoppelter Leitton am Akkordende ohne gegenläufige Auflösung (§52).', ltHolders.map(x => x.vId), 'leading');
        }
      }
    }
  }

  // §36B Simultaneous & close-proximity cross-voice false chromatic relation (Melodic Minor & Musica Ficta)
  if (keyCtx.isMinor || keyCtx.musicaFicta) {
    const clashesWith = chromaticClashes(keyCtx);
    const isChromaticClash = (pcA, pcB) => (clashesWith[pcA] & (1 << pcB)) !== 0;
    for (let i = 0; i < sounding.length; i++) {
      if (clashesWith[mod12(sounding[i].pitch)] === 0) continue;
      for (let j = i + 1; j < sounding.length; j++) {
        const a = sounding[i];
        const b = sounding[j];
        if (isChromaticClash(mod12(a.pitch), mod12(b.pitch)) && isChordToneAtStep(a.nct, s) && isChordToneAtStep(b.nct, s) && (a.st.isOnset || b.st.isOnset)) {
          addV('R36_CHROM_RED', s, 'Gleichzeitiger chromatischer Querstand zweier Akkordtöne (§36B).', [a.vId, b.vId]);
        }
      }
    }
    // Close-proximity (< 1 measure, no intervening harmony) cross-voice false relation of two chord tones (§36B p. 29)
    for (const cur of sounding) {
      if (!cur.st.isOnset || !isChordToneAtStep(cur.nct, s)) continue;
      const pcCur = mod12(cur.pitch);
      if (clashesWith[pcCur] === 0) continue;
      for (const oId of activeVoiceIds) {
        if (oId === cur.vId) continue;
        for (let back = 1; back < barSteps && s - back >= 0; back++) {
          const oPrev = voices[oId].atStep[s - back];
          if (!oPrev) continue;
          const oNct = nctMap.get(oId)[oPrev.noteIndex];
          if (!isChordToneAtStep(oNct, s - back)) continue;
          const oNow = voices[oId].atStep[s];
          if (oNow && mod12(oNow.pitch) === mod12(oPrev.pitch)) break;
          if (isChromaticClash(pcCur, mod12(oPrev.pitch))) {
            const hPrev = harmonyAtStep[s - back];
            const interveningHarmony = h && hPrev && Math.abs(h.index - hPrev.index) > 1;
            if (!interveningHarmony) {
              const isOuterPair = (cur.vId === activeVoiceIds[0] && oId === activeVoiceIds[activeVoiceIds.length - 1])
                || (oId === activeVoiceIds[0] && cur.vId === activeVoiceIds[activeVoiceIds.length - 1]);
              if (numVoices === 2 || isOuterPair) {
                addV('Y35_MEL_MINOR', s, `Naher chromatischer Querstand zweier Akkordtöne zwischen ${VOICE_NAMES_DE[oId]} und ${VOICE_NAMES_DE[cur.vId]} (§36B).`, [oId, cur.vId], 'relation');
              } else {
                addV('Y35_MEL_MINOR', s, `Naher chromatischer Querstand zweier Akkordtöne in Innenstimmen (${VOICE_NAMES_DE[oId]}/${VOICE_NAMES_DE[cur.vId]}, §36B).`, [oId, cur.vId], 'relation');
              }
            }
            break;
          }
        }
      }
    }
  }

  // §52 p. 42: Doubling of any note of a harmonic tritone is prohibited (Yellow) if both notes of tritone are chord tones
  let heard = 0, doubled = 0;
  if (!keyCtx.isAncient && sounding.length >= 3 && (anySoundingOnset || isHarmonyStart)) {
    for (const x of sounding) {
      if (!isChordToneAtStep(x.nct, s)) continue;
      const bit = 1 << mod12(x.pitch);
      doubled |= heard & bit;
      heard |= bit;
    }
  }
  if (doubled & ((heard << 6) | (heard >> 6))) {
    const ctHolders = sounding.filter(x => isChordToneAtStep(x.nct, s));
    const byPc = new Map();
    for (const x of ctHolders) {
      const pc = mod12(x.pitch);
      if (!byPc.has(pc)) byPc.set(pc, []);
      byPc.get(pc).push(x);
    }
    for (const [pcA, listA] of byPc.entries()) {
      if (listA.length < 2) continue;
      const tritonePc = mod12(pcA + 6);
      if (!byPc.has(tritonePc)) continue;
      const anyNewOnset = listA.some(x => x.st.isOnset) || byPc.get(tritonePc).some(x => x.st.isOnset);
      if (!anyNewOnset && !isHarmonyStart) continue;
      // §52 Exc. 3: Allowed if doubled notes resolve stepwise in opposite directions and downward one is prepared by step
      let excOk = false;
      if (listA.length === 2) {
        const [x1, x2] = listA;
        const n1 = voices[x1.vId].notes[x1.st.noteIndex + 1];
        const n2 = voices[x2.vId].notes[x2.st.noteIndex + 1];
        if (n1 && n2) {
          const d1 = n1.pitch - x1.pitch;
          const d2 = n2.pitch - x2.pitch;
          if (Math.abs(d1) >= 1 && Math.abs(d1) <= 2 && Math.abs(d2) >= 1 && Math.abs(d2) <= 2 && Math.sign(d1) === -Math.sign(d2)) {
            const dnHolder = d1 < 0 ? x1 : x2;
            const prevSp = voices[dnHolder.vId].notes[dnHolder.st.noteIndex - 1];
            if (prevSp && Math.abs(dnHolder.pitch - prevSp.pitch) <= 2 && prevSp.pitch !== dnHolder.pitch) {
              excOk = true;
            }
          }
        }
      }
      if (!excOk) {
        addV('Y52_TRITONE_DBL', s, `Verdopplung des Tritonustons ${pitchName(listA[0].pitch, keyCtx)} bei gleichzeitig klingendem Tritonus (§52).`, listA.map(x => x.vId));
      }
    }
  }

  // §52 & §65 Active dissonant suspensions at step `s` (ENTIRE dissonant duration incl. beat 2 per §65 Fn. 44!)
  for (const susItem of sounding) {
    if (susItem.nct?.type === 'suspension' && susItem.nct.isDissonantSuspension && s >= susItem.nct.susStep) {
      const resPc = mod12(susItem.nct.resPitch);
      const susPc = mod12(susItem.pitch);

      for (const other of sounding) {
        if (other.vId === susItem.vId) continue;
        // Only trigger once per offending note (at susStep or when `other` starts a new note during suspension)
        const relevantBeat = (s === susItem.nct.susStep) || other.st.isOnset;
        if (!relevantBeat) continue;

        // §52 Doubling a suspension tone is prohibited on any beat during suspension
        if (mod12(other.pitch) === susPc) {
          addV('R52_DOUBLING', s, 'Verdopplung eines dissonanten Vorhaltstons ist verboten (§52).', [susItem.vId, other.vId], 'suspension');
        }
        // §65 Fn. 44: Suspension sounding simultaneously with its resolution pitch class is prohibited on ANY beat!
        if (mod12(other.pitch) === resPc) {
          const resBelowSus = other.pitch < susItem.pitch;
          const distGreater2nd = (susItem.pitch - other.pitch) > 2;
          const resInBass = other.vId === actualBass.vId;
          const hasVoiceBetween = sounding.some(m => m.pitch > other.pitch && m.pitch < susItem.pitch && isChordToneAtStep(m.nct, s));
          const allowedBassExc = resBelowSus && resInBass && distGreater2nd;
          const allowed4vInnerExc = numVoices >= 4 && resBelowSus && distGreater2nd && hasVoiceBetween;
          if (!allowedBassExc && !allowed4vInnerExc) {
            addV('R65_SUS_CLASH', s, `Vorhalt (${pitchName(susItem.pitch, keyCtx)}) klingt gleichzeitig mit seinem Auflösungston (${pitchName(other.pitch, keyCtx)}, §65 Fn. 44).`, [susItem.vId, other.vId]);
          }
        }
      }
    }
  }
}

/** §46–§55, §67, §68: two voices at one moment. */
function checkPairAtStep(ctx, at, idxU, idxL) {
  const { addV, keyCtx, voices, activeVoiceIds, nctMap } = ctx;
  const { s, h, isHarmonyStart, actualBass, melodyRelease, crossingRuns } = at;

  const uId = activeVoiceIds[idxU];
  const lId = activeVoiceIds[idxL];
  const uSt = voices[uId].atStep[s];
  const lSt = voices[lId].atStep[s];
  const pairKey = (uId << 3) | lId;
  const isAdjacentPair = idxL === idxU + 1;

  if (!uSt || !lSt) {
    crossingRuns.delete(pairKey);
    return;
  }

  checkCrossing(ctx, at, uId, lId, uSt, lSt, pairKey, isAdjacentPair);

  checkOverlap(ctx, at, uId, lId, uSt, lSt, isAdjacentPair);

  checkUnison(ctx, at, uId, lId, idxU, idxL, uSt, lSt, isAdjacentPair);

  // Vertical interval check when at least one of the two voices has an onset (or harmony changes)
  if (!uSt.isOnset && !lSt.isOnset && !isHarmonyStart && !melodyRelease) return;

  const loPitch = Math.min(uSt.pitch, lSt.pitch);
  const hiPitch = Math.max(uSt.pitch, lSt.pitch);
  const semiMod = mod12(hiPitch - loPitch);
  const uNct = nctMap.get(uId)[uSt.noteIndex];
  const lNct = nctMap.get(lId)[lSt.noteIndex];
  const uIsCT = isChordToneAtStep(uNct, s);
  const lIsCT = isChordToneAtStep(lNct, s);
  const bothChordTones = uIsCT && lIsCT;
  const involvesActualBass = loPitch === actualBass.pitch;
  const uActiveSus = uNct?.type === 'suspension' && uNct.isDissonantSuspension && s >= uNct.susStep;
  const lActiveSus = lNct?.type === 'suspension' && lNct.isDissonantSuspension && s >= lNct.susStep;

  checkForeignDoubling(ctx, at, uId, lId, uSt, lSt, semiMod, uNct, lNct, uIsCT, lIsCT, uActiveSus, lActiveSus);

  checkFourth(ctx, at, uId, lId, semiMod, uNct, lNct, uActiveSus, lActiveSus, involvesActualBass);

  // §55 Harmonic tritone (`semiMod === 6`) — prohibited in ancient modes (§55B, except Musica Ficta cadential #vii°6) and with bass (§55A)
  if (semiMod === 6 && bothChordTones) {
    if (involvesActualBass) {
      addV('R55_TRITONE', s, `Harmonischer Tritonus zweier Akkordtöne mit dem Bass verboten (§55A).`, [uId, lId]);
    } else if (keyCtx.isAncient && !h?.chord?.isMusicaFicta) {
      addV('R55_TRITONE', s, `Harmonischer Tritonus zweier Akkordtöne in Kirchentonart verboten (§55B).`, [uId, lId]);
    }
  }

  checkForeignPair(ctx, at, uId, lId, uSt, lSt, semiMod, uIsCT, lIsCT, uActiveSus, lActiveSus, involvesActualBass);

  checkSecond(ctx, at, uId, lId, idxU, idxL, uSt, lSt, loPitch, hiPitch, semiMod, uNct, lNct, uIsCT, lIsCT, bothChordTones);
}

/** §50 Voice crossing */
function checkCrossing(ctx, at, uId, lId, uSt, lSt, pairKey, isAdjacentPair) {
  const { sparing, numVoices, measures, hasFloridVoice, addV, voices, barSteps, half } = ctx;
  const { measureIdx, isBeat1, s, crossingRuns } = at;
  // §50 Voice crossing
  if (lSt.pitch > uSt.pitch) {
    if (!isAdjacentPair || numVoices === 2 || ((numVoices < 5 || sparing) && (measureIdx === 0 || measureIdx === measures - 1))) {
      if (uSt.isOnset || lSt.isOnset || (hasFloridVoice && isBeat1)) {
        addV('R50_CROSS_RED', s, `Verbotene Stimmkreuzung zwischen ${VOICE_NAMES_DE[uId]} und ${VOICE_NAMES_DE[lId]} (§50).`, [uId, lId]);
      }
    } else {
      const cur = crossingRuns.get(pairKey) || { start: s, len: 0 };
      cur.len += 1;
      crossingRuns.set(pairKey, cur);
      if (cur.len === 1) {
        addV('G50_CROSSING', s, `Kurze Stimmkreuzung benachbarter Stimmen (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §50).`, [uId, lId]);
        // §51 Voice crossing arrangement: should not happen during similar motion unless at least one voice moves stepwise (Fn. 28)
        if (s > 0) {
          const prevU = voices[uId].atStep[s - 1];
          const prevL = voices[lId].atStep[s - 1];
          if (prevU && prevL) {
            const dU = uSt.pitch - prevU.pitch;
            const dL = lSt.pitch - prevL.pitch;
            if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL) && Math.abs(dU) > 2 && Math.abs(dL) > 2) {
              addV('Y50_OVERLAP', s, `Stimmkreuzung durch gleichgerichtete Sprünge eingeführt (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §51).`, [uId, lId]);
            }
          }
        }
      }
      // §50 Exc.: up to two and a half measures from five voices on
      const longer = numVoices >= 5 && !sparing, longest = (longer ? 2 : 1) * barSteps + half;
      if (cur.len === longest + 1) {
        addV('R50_CROSS_RED', s, `Stimmkreuzung benachbarter Stimmen länger als ${longer ? '2,5' : '1,5'} Takte (§50).`, [uId, lId]);
      }
    }
  } else {
    crossingRuns.delete(pairKey);
  }
}

/** §50 Voice overlapping */
function checkOverlap(ctx, at, uId, lId, uSt, lSt, isAdjacentPair) {
  const { voices, numVoices, addV } = ctx;
  const { s } = at;
  // §50 Voice overlapping: when both voices move together in similar motion and pass/touch where the other voice was!
  // Includes leaving unison in similar motion (e.g. F4/F4 -> G4/C5 where G4 > F4)!
  // §50 Exc. 1: In 4+ voices between adjacent voices, gapless touching (`===`) is allowed; strict crossing past (`>`/`<`) is still overlapping!
  if (s > 0 && uSt.isOnset && lSt.isOnset) {
    const prevU = voices[uId].atStep[s - 1];
    const prevL = voices[lId].atStep[s - 1];
    if (prevU && prevL) {
      const dU = uSt.pitch - prevU.pitch;
      const dL = lSt.pitch - prevL.pitch;
      if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
        const normalOrder = prevU.pitch >= prevL.pitch && uSt.pitch >= lSt.pitch;
        const crossedOrder = prevL.pitch > prevU.pitch && lSt.pitch > uSt.pitch;
        if (normalOrder || crossedOrder) {
          const hiPrev = normalOrder ? prevU.pitch : prevL.pitch;
          const loPrev = normalOrder ? prevL.pitch : prevU.pitch;
          const hiCurr = normalOrder ? uSt.pitch : lSt.pitch;
          const loCurr = normalOrder ? lSt.pitch : uSt.pitch;
          const strictOverlap = loCurr > hiPrev || hiCurr < loPrev;
          const touchOverlap = !strictOverlap && (loCurr === hiPrev || hiCurr === loPrev);
          if (strictOverlap || (touchOverlap && !(numVoices >= 4 && isAdjacentPair))) {
            // §50 Exc.: Starting from 5 voices and above, voice overlapping is allowed between adjacent voices
            if (!(numVoices >= 5 && isAdjacentPair)) {
              addV('Y50_OVERLAP', s, `Stimmüberlappung zwischen ${VOICE_NAMES_DE[uId]} und ${VOICE_NAMES_DE[lId]} (§50).`, [uId, lId]);
            }
          }
        }
      }
    }
  }
}

/** §53 Unisons on the downbeat and the way into them, §68 after a double neighbour */
function checkUnison(ctx, at, uId, lId, idxU, idxL, uSt, lSt, isAdjacentPair) {
  const { measures, activeVoiceIds, numVoices, addV, voices, nctMap } = ctx;
  const { isBeat1, measureIdx, s } = at;
  // §53 Unison checks (downbeat unison: RED in 2v or outer voices; YELLOW in >=3v adjacent inner voices!)
  if (uSt.pitch === lSt.pitch && (uSt.isOnset || lSt.isOnset || isBeat1)) {
    const isFirstOrLastBar = measureIdx === 0 || measureIdx === measures - 1;
    if (isBeat1 && !isFirstOrLastBar) {
      const isOuterUnison = idxU === 0 && idxL === activeVoiceIds.length - 1;
      if (isAdjacentPair && !isOuterUnison && (numVoices >= 5 || (numVoices === 4 && idxL === numVoices - 1))) {
        // §53A Exc.: free from five voices on; in four voices between the two lowest ones
        addV('Y53_UNISON_4V', s, `Einklang auf Takt-Eins (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §53A).`, [uId, lId], 'allowed');
      } else if (numVoices >= 3 && !isOuterUnison && isAdjacentPair) {
        addV('Y53_UNISON_4V', s, `Einklang benachbarter Stimmen auf Takt-Eins (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §53).`, [uId, lId], 'downbeat');
      } else {
        addV('R53_UNISON_RED', s, `Einklang auf Takt-Eins außerhalb des ersten/letzten Taktes verboten (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §53A).`, [uId, lId], 'downbeat');
      }
    }
    if (s > 0) {
      const prevU = voices[uId].atStep[s - 1];
      const prevL = voices[lId].atStep[s - 1];
      if (prevU && prevL && prevU.pitch !== prevL.pitch) {
        const dU = uSt.pitch - prevU.pitch;
        const dL = lSt.pitch - prevL.pitch;
        if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
          const higherDelta = prevU.pitch >= prevL.pitch ? dU : dL;
          const allowedFinalStep = measureIdx === measures - 1 && isBeat1 && Math.abs(higherDelta) <= 2;
          if (!allowedFinalStep) {
            if (isBeat1) addV('R53_UNISON_RED', s, 'Gerade Bewegung in den Einklang auf Takt-Eins verboten (§53B).', [uId, lId], 'approach');
            else addV('Y53_UNISON_4V', s, 'Gerade Bewegung in den Einklang auf leichter Zählzeit (§53B).', [uId, lId], 'similar');
          }
        } else if ((dU === 0 || dL === 0) && Math.abs(prevU.pitch - prevL.pitch) <= 2) {
          const isMinor2 = Math.abs(prevU.pitch - prevL.pitch) === 1;
          if (isMinor2) {
            addV('R53_UNISON_RED', s, 'Schiefe Bewegung in den Einklang aus einer kleinen Sekunde verboten (§53B).', [uId, lId], 'approach');
          } else {
            addV('Y53_UNISON_4V', s, 'Schiefe Bewegung in den Einklang aus einer großen Sekunde (§53B).', [uId, lId], 'oblique');
          }
        }
      }
    }
    // §68 DNT should not be followed by unison (RED in 2v; YELLOW in >=3v)
    const prevUNct = uSt.noteIndex > 0 ? nctMap.get(uId)[uSt.noteIndex - 1] : null;
    const prevLNct = lSt.noteIndex > 0 ? nctMap.get(lId)[lSt.noteIndex - 1] : null;
    if ((uSt.isOnset && prevUNct?.type === 'dnt') || (lSt.isOnset && prevLNct?.type === 'dnt')) {
      addV('R68_DNT_UNISON', s, 'Doppelwechselnote (DNT) mündet direkt in einen Einklang (§68).', [uId, lId], numVoices === 2 ? 'duet' : 'multi');
    }
  }
}

/** §52 [RED] Octave or unison doubling of a non-chord tone */
function checkForeignDoubling(ctx, at, uId, lId, uSt, lSt, semiMod, uNct, lNct, uIsCT, lIsCT, uActiveSus, lActiveSus) {
  const { qPerBar, barSteps, half, voices, addV, keyCtx } = ctx;
  const { isHarmonyStart, s, actualBass } = at;
  // §52 [RED] Octave/unison doubling of a non-chord tone (except clean weak-beat contrary-motion upper-voice passing exchange)
  if (!uIsCT && !lIsCT && !uActiveSus && !lActiveSus && semiMod === 0 && (uSt.isOnset || lSt.isOnset || isHarmonyStart)) {
    const weakBeat = qPerBar === 4 ? ((s % barSteps) % half !== 0) : ((s % barSteps) !== 0);
    const bothPassing = uNct?.type === 'passing' && lNct?.type === 'passing';
    const neitherBass = uId !== actualBass.vId && lId !== actualBass.vId;
    const prevU = s > 0 ? voices[uId].atStep[s - 1] : null;
    const prevL = s > 0 ? voices[lId].atStep[s - 1] : null;
    const dU = prevU ? uSt.pitch - prevU.pitch : 0;
    const dL = prevL ? lSt.pitch - prevL.pitch : 0;
    const contraryOctave = uSt.pitch !== lSt.pitch && uSt.isOnset && lSt.isOnset && dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL);
    if (!(weakBeat && bothPassing && neitherBass && contraryOctave)) {
      addV('R52_DOUBLING', s, `Verdopplung eines harmoniefremden Tons (${pitchName(uSt.pitch, keyCtx)}, §52).`, [uId, lId], 'nct');
    }
  }
}

/** §54 Harmonic fourth over the actual lowest voice */
function checkFourth(ctx, at, uId, lId, semiMod, uNct, lNct, uActiveSus, lActiveSus, involvesActualBass) {
  const { measures, numVoices, singsSeventh, nctMap, voices, keyCtx, addV } = ctx;
  const { h, measureIdx, actualBass, isBeat1, melodyRelease, s } = at;
  // §54 Harmonic 4th with actual lowest sounding voice
  if (involvesActualBass && semiMod === 5) {
    const isAllowed43Sus = uActiveSus || lActiveSus;
    const isAllowedPenultV7 = h?.chord?.isSeventh && measureIdx === measures - 2 && (numVoices >= 4 || singsSeventh(h));
    const bassVId = actualBass.vId;
    const bassNct = nctMap.get(bassVId)[actualBass.st.noteIndex];
    const bassStepwisePassing = !isBeat1 && !melodyRelease && (bassNct?.type === 'passing' || bassNct?.type === 'neighbor'
      || isSurroundedBySteps(voices[bassVId].notes, actualBass.st.noteIndex, keyCtx, voices[bassVId].role === 'melody'));
    const upperNct = (uId === bassVId ? lNct : uNct);
    const upperIsValidUpbeatNct = !isBeat1 && upperNct && !isChordToneAtStep(upperNct, s) && upperNct.type !== 'invalid_nct';

    if (!isAllowed43Sus && !isAllowedPenultV7 && !bassStepwisePassing && !upperIsValidUpbeatNct) {
      addV('R54_FOURTH', s, `Unzulässige harmonische Quarte über dem Bass (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §54).`, [uId, lId]);
    }
  }
}

/** §67 [RED] Two simultaneous non-chord tones forming a tritone or bass fourth */
function checkForeignPair(ctx, at, uId, lId, uSt, lSt, semiMod, uIsCT, lIsCT, uActiveSus, lActiveSus, involvesActualBass) {
  const { voices, addV } = ctx;
  const { s } = at;
  // §67 [RED] Two simultaneous non-chord tones forming a tritone or Bass-4th without contrary motion (or Bass tritone in any motion)
  if (!uIsCT && !lIsCT && !uActiveSus && !lActiveSus && (semiMod === 6 || (semiMod === 5 && involvesActualBass))) {
    const prevU = s > 0 ? voices[uId].atStep[s - 1] : null;
    const prevL = s > 0 ? voices[lId].atStep[s - 1] : null;
    const dU = prevU ? uSt.pitch - prevU.pitch : 0;
    const dL = prevL ? lSt.pitch - prevL.pitch : 0;
    const contrary = prevU && prevL && uSt.isOnset && lSt.isOnset && dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL);
    if (!contrary || (semiMod === 6 && involvesActualBass)) {
      addV('R67_VERT_DISS', s, `Zwei harmoniefremde Töne bilden ${semiMod === 6 ? 'einen Tritonus' : 'eine Quarte über dem Bass'} (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §67).`, [uId, lId], 'chord');
    }
  }
}

/** §46-48 & §67 Seconds, sevenths and ninths */
function checkSecond(ctx, at, uId, lId, idxU, idxL, uSt, lSt, loPitch, hiPitch, semiMod, uNct, lNct, uIsCT, lIsCT, bothChordTones) {
  const { measures, numVoices, singsSeventh, addV, voices, activeVoiceIds } = ctx;
  const { h, measureIdx, s, sounding } = at;
  // §46-48 & §67 Other vertical dissonances (m2=1, M2=2, m7=10, M7=11)
  if (semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11) {
    const isAllowedPenultV7 = h?.chord?.isSeventh && measureIdx === measures - 2 && (numVoices >= 4 || singsSeventh(h)) && (semiMod === 10 || semiMod === 2);
    if (bothChordTones && !isAllowedPenultV7) {
      addV('R67_VERT_DISS', s, `Vertikale Dissonanz zweier Akkordtöne (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §67).`, [uId, lId], 'chord');
    } else {
      // §48 Voice starting on harsh m2, M7, or m9
      const rawDist = hiPitch - loPitch;
      const isHarsh = semiMod === 1 || semiMod === 11; // m2, M7, m9
      const isFirstNoteOfVoice = (uSt.isOnset && uSt.noteIndex === 0 && voices[uId].role !== 'cantus')
        || (lSt.isOnset && lSt.noteIndex === 0 && voices[lId].role !== 'cantus');
      if (!isAllowedPenultV7 && isFirstNoteOfVoice && isHarsh) {
        addV('R48_START_NOTE', s, `Stimme beginnt mit scharfer vertikaler Dissonanz (m2/M7/m9, §48).`, [uId, lId]);
      }

      // §47 Similar motion into 2nd ([RED] m2 / unprepared M2; [YELLOW] Fn. 27 prepared M2) or into 7th/9th between outer voices ([YELLOW])
      if (s > 0 && (uSt.isOnset || lSt.isOnset)) {
        const prevU = voices[uId].atStep[s - 1];
        const prevL = voices[lId].atStep[s - 1];
        if (prevU && prevL) {
          const dU = uSt.pitch - prevU.pitch;
          const dL = lSt.pitch - prevL.pitch;
          if (uSt.isOnset && lSt.isOnset && dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
            const is2nd = rawDist <= 2;
            const isOuter = idxU === 0 && idxL === activeVoiceIds.length - 1;
            if (is2nd) {
              if (rawDist === 1) {
                addV('R47_SIM_2ND', s, `Gerade Bewegung in eine kleine Sekunde verboten (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §47A).`, [uId, lId]);
              } else {
                // §47A Fn. 27: M2 acceptable in difficult cases (Yellow) ONLY if one of the two pitches sounded immediately before
                const soundedBefore = sounding.some(o => {
                  const oP = voices[o.vId].atStep[s - 1];
                  return oP && (oP.pitch === uSt.pitch || oP.pitch === lSt.pitch);
                });
                if (soundedBefore) {
                  addV('Y46_DISS_MOTION', s, `Gerade Bewegung in eine vorbereitete große Sekunde (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §47A Fn. 27).`, [uId, lId]);
                } else {
                  addV('R47_SIM_2ND', s, `Gerade Bewegung in eine unvorbereitete große Sekunde verboten (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §47A).`, [uId, lId]);
                }
              }
            } else if (isOuter && !isAllowedPenultV7) {
              addV('Y46_DISS_MOTION', s, `Gerade Bewegung der Außenstimmen in Septime/None (§47B).`, [uId, lId]);
            }
          } else if (
            !isAllowedPenultV7 &&
            !uIsCT && !lIsCT &&
            !(uNct?.type === 'suspension' && uNct.isDissonantSuspension && s >= uNct.susStep) &&
            !(lNct?.type === 'suspension' && lNct.isDissonantSuspension && s >= lNct.susStep) &&
            !(dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL))
          ) {
            // §67 Simultaneous NCTs (including oblique when one NCT is held!) require contrary motion!
            addV('R67_VERT_DISS', s, `Zwei harmoniefremde Töne dissonieren ohne Gegenbewegung (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §67).`, [uId, lId], 'chord');
          }
        }
      }
    }
  }
}

/** §67: severe (red) and moderate (yellow) clashes of non-chord tones. */
function checkClashes(ctx, at) {
  const { half, addV, keyCtx, voices } = ctx;
  const { s, isBeat3, sounding, actualBass } = at;

  const nonSusNcts = [];
  const ctItems = [];
  for (let i = 0; i < sounding.length; i++) {
    const x = sounding[i];
    if (isChordToneAtStep(x.nct, s)) {
      ctItems.push(x);
    } else if (x.nct && x.nct.type !== 'invalid_nct' && !(x.nct.type === 'suspension' && x.nct.isDissonantSuspension && s >= x.nct.susStep)) {
      nonSusNcts.push(x);
    }
  }
  const editableNcts = nonSusNcts.filter(x => voices[x.vId].role !== 'melody');
  const anyNctOnset = nonSusNcts.some(x => x.st.isOnset);
  if (nonSusNcts.length > 0 && (anyNctOnset || isBeat3)) {
    let flaggedNctStep = false;
    // Part A1 [RED]: 2+ simultaneous non-suspension NCTs creating a severe clash (m2=1, m9=13, M7=11, Bass-TT=6)
    // Passing notes in thirds, sixths or tenths are no cluster (§67 exc.); each is then judged like a single one.
    if (nonSusNcts.length >= 2 && editableNcts.length > 0 && !movesAsOne(nonSusNcts, actualBass.pitch, half)) {
      let dissPairs = 0;
      let hasSevere = false;
      let hasModerateHarsh = false;
      for (let i = 0; i < nonSusNcts.length; i++) {
        const a = nonSusNcts[i];
        for (let j = 0; j < sounding.length; j++) {
          const b = sounding[j];
          if (b.vId === a.vId) continue;
          if (!isChordToneAtStep(b.nct, s) && b.vId < a.vId) continue;
          const lo = Math.min(a.pitch, b.pitch);
          const hi = Math.max(a.pitch, b.pitch);
          const raw = hi - lo;
          const sm = mod12(raw);
          const isBass = lo === actualBass.pitch;
          if (sm === 1 || sm === 2 || sm === 6 || sm === 10 || sm === 11 || (sm === 5 && isBass)) {
            dissPairs++;
            if (raw === 1 || raw === 13 || sm === 11 || (sm === 6 && isBass)) hasSevere = true;
            else if (raw === 2) hasModerateHarsh = true;
          }
        }
      }
      if (hasSevere) {
        addV('R67_VERT_DISS', s,
          'Gleichzeitige harmoniefremde Töne erzeugen eine harte Dissonanz (m2/M7/m9/Bass-Tritonus, §67).',
          nonSusNcts.map(x => x.vId), 'cluster');
        flaggedNctStep = true;
      } else if (hasModerateHarsh || dissPairs >= 3 || (isBeat3 && dissPairs >= 2)) {
        addV('Y67_NCT_CLASH', s,
          isBeat3
            ? 'Zwei oder mehr harmoniefremde Töne gleichzeitig auf dem betonten dritten Schlag (§67).'
            : 'Gleichzeitige harmoniefremde Töne erzeugen eine Dissonanzballung (§67).',
          nonSusNcts.map(x => x.vId), 'cluster');
        flaggedNctStep = true;
      }
    }
    // Part A2 [RED / YELLOW]: Unanchored or harsh Bass NCT
    if (!flaggedNctStep && editableNcts.some(x => x.vId === actualBass.vId) && (actualBass.st.isOnset || isBeat3)) {
      let consWithCt = 0;
      let dissWithAny = 0;
      let harshBass = false;
      for (let i = 0; i < sounding.length; i++) {
        const o = sounding[i];
        if (o.vId === actualBass.vId) continue;
        const raw = o.pitch - actualBass.pitch;
        const sm = mod12(raw);
        const isDiss = sm === 1 || sm === 2 || sm === 5 || sm === 6 || sm === 10 || sm === 11;
        if (isDiss) {
          dissWithAny++;
          if (isChordToneAtStep(o.nct, s) && (raw === 1 || raw === 13 || sm === 11)) harshBass = true;
        } else if (isChordToneAtStep(o.nct, s)) {
          consWithCt++;
        }
      }
      const unanchored = ctItems.length >= 2 && consWithCt === 0;
      const isHalfBass = actualBass.st.span.durationSteps >= half;
      if (unanchored || (isHalfBass && harshBass)) {
        addV('R67_VERT_DISS', s,
          `Harmoniefremder Basston (${pitchName(actualBass.pitch, keyCtx)}) dissoniert scharf (M7/m9/m2 als Halbe) oder ohne konsonanten Halt gegen die Oberstimmen (§67).`,
          [actualBass.vId], 'bass_nct');
        flaggedNctStep = true;
      } else if (harshBass || (isHalfBass && dissWithAny >= 2)) {
        addV('Y67_NCT_CLASH', s,
          `Harmoniefremder Basston (${pitchName(actualBass.pitch, keyCtx)}) dissoniert scharf gegen die Oberstimmen (§67).`,
          [actualBass.vId], 'bass');
        flaggedNctStep = true;
      }
    }
    // Part A3 [RED / YELLOW]: Unprepared tight minor 2nd (1st) or minor 9th (13st) against a chord tone
    if (!flaggedNctStep) {
      for (let i = 0; i < nonSusNcts.length && !flaggedNctStep; i++) {
        const nctItem = nonSusNcts[i];
        const nctEditable = voices[nctItem.vId].role !== 'melody';
        for (let j = 0; j < ctItems.length; j++) {
          const ctItem = ctItems[j];
          const ctEditable = voices[ctItem.vId].role !== 'melody';
          if (!nctEditable && !ctEditable) continue;
          if (!nctItem.st.isOnset && !ctItem.st.isOnset && !isBeat3) continue;
          const raw = Math.abs(nctItem.pitch - ctItem.pitch);
          if (raw !== 1 && raw !== 13) continue;
          const overlap = Math.min(nctItem.st.span.endStep, ctItem.st.span.endStep) - s;
          const loP = Math.min(nctItem.pitch, ctItem.pitch);
          const involvesBass = loP === actualBass.pitch;
          const prevN = s > 0 ? voices[nctItem.vId].atStep[s - 1] : null;
          const prevC = s > 0 ? voices[ctItem.vId].atStep[s - 1] : null;
          const nLeapt = nctItem.st.isOnset && prevN && Math.abs(nctItem.pitch - prevN.pitch) >= 3;
          const cLeapt = ctItem.st.isOnset && prevC && Math.abs(ctItem.pitch - prevC.pitch) >= 3;
          const severeM2M9 = (nctEditable && overlap >= half)
            || (raw === 1 && (nLeapt || cLeapt) && (nctEditable || cLeapt))
            || (raw === 13 && involvesBass && (nctEditable || (ctItem.vId === actualBass.vId && ctItem.st.isOnset)));
          if (severeM2M9) {
            addV('R67_VERT_DISS', s,
              `Scharfe unvorbereitete ${raw === 1 ? 'kleine Sekunde' : 'kleine None'} (${VOICE_NAMES_DE[nctItem.vId]}: ${pitchName(nctItem.pitch, keyCtx)} gegen ${VOICE_NAMES_DE[ctItem.vId]}: ${pitchName(ctItem.pitch, keyCtx)}, §67).`,
              [nctItem.vId, ctItem.vId], 'harsh_m2');
            flaggedNctStep = true;
            break;
          } else if (nctEditable) {
            addV('Y67_NCT_CLASH', s,
              `Harmoniefremder Ton (${VOICE_NAMES_DE[nctItem.vId]}: ${pitchName(nctItem.pitch, keyCtx)}) reibt sich in ${raw === 1 ? 'kleiner Sekunde' : 'kleiner None'} an Akkordton ${pitchName(ctItem.pitch, keyCtx)} (§67).`,
              [nctItem.vId, ctItem.vId], 'harsh');
            flaggedNctStep = true;
            break;
          }
        }
      }
    }
  }
}

/** §55C: both tones of a harmonic tritone, in every harmony. */
function checkTritoneResolution(ctx) {
  const { fromStep, scoreFromStep, throughStep, addV, keyCtx, voices, activeVoiceIds, harmonies, nctMap } = ctx;

  if (!keyCtx.isAncient || keyCtx.musicaFicta) {
    for (let hIdx = 0; hIdx < harmonies.length - 1; hIdx++) {
      const h = harmonies[hIdx];
      if (!h || h.endStep <= fromStep || h.endStep < scoreFromStep) continue;
      if (h.startStep >= throughStep) break;
      const nextH = harmonies[hIdx + 1];
      if (!h.chord || !nextH?.chord) continue;
      if (keyCtx.isAncient && !h.chord.isMusicaFicta) continue;
      const reportedTritoneVoices = new Set();

      for (let idxU = 0; idxU < activeVoiceIds.length; idxU++) {
        for (let idxL = idxU + 1; idxL < activeVoiceIds.length; idxL++) {
          const uId = activeVoiceIds[idxU];
          const lId = activeVoiceIds[idxL];
          // Check if (uId, lId) formed a simultaneous chord-tone tritone at ANY step inside harmony `h`
          let uTritoneIdx = -1;
          let lTritoneIdx = -1;
          let involvesBassInBar = false;
          for (let s = h.startStep; s < h.endStep; s++) {
            const uSt = voices[uId].atStep[s];
            const lSt = voices[lId].atStep[s];
            if (!uSt || !lSt) continue;
            if (mod12(Math.abs(uSt.pitch - lSt.pitch)) !== 6) continue;
            const uNct = nctMap.get(uId)[uSt.noteIndex];
            const lNct = nctMap.get(lId)[lSt.noteIndex];
            if (!isChordToneAtStep(uNct, s) || !isChordToneAtStep(lNct, s)) continue;
            // Check whether actual lowest sounding voice is part of this tritone (already flagged by §55A!)
            let minP = Infinity;
            for (const v of activeVoiceIds) {
              const st = voices[v].atStep[s];
              if (st && st.pitch < minP) minP = st.pitch;
            }
            if (Math.min(uSt.pitch, lSt.pitch) === minP) {
              involvesBassInBar = true;
              break;
            }
            uTritoneIdx = uSt.noteIndex;
            lTritoneIdx = lSt.noteIndex;
          }
          if (involvesBassInBar || uTritoneIdx < 0) continue;

          // Check each tritone voice whose tritone note continues until the end of harmony `h` (§55C Exc. 1)
          for (const [vid, trIdx] of [[uId, uTritoneIdx], [lId, lTritoneIdx]]) {
            const endSt = voices[vid].atStep[h.endStep - 1];
            const nextSt = voices[vid].atStep[h.endStep];
            if (!endSt || !nextSt || endSt.noteIndex !== trIdx) continue;
            if (nextSt.pitch === endSt.pitch) continue; // §55C Fn. 35: sustained note into next chord needs no resolution
            const vKey = `${hIdx}:${vid}`;
            if (reportedTritoneVoices.has(vKey)) continue;
            const targets = expectedTritoneResolutionPcs(mod12(endSt.pitch), keyCtx);
            const availableTargets = targets.filter(pc => nextH.chord.pcsSet.has(pc));
            if (availableTargets.length > 0) {
              const resolved = availableTargets.includes(mod12(nextSt.pitch)) && Math.abs(nextSt.pitch - endSt.pitch) <= 2;
              if (!resolved) {
                reportedTritoneVoices.add(vKey);
                // The ear follows the resolution in the top voice; an inner voice may lead on more freely.
                addV(vid === activeVoiceIds[0] ? 'R55_TRITONE' : 'Y55_TRITONE', h.endStep, `Harmonischer Tritonuston ${pitchName(endSt.pitch, keyCtx)} (${VOICE_NAMES_DE[vid]}) löst sich nicht schrittweise regelgerecht auf (§55C).`, [uId, lId]);
              }
            }
          }
        }
      }
    }
  }
}

// Pairwise transition & sequence checks: Parallels (§42), Separated 5ths/8ves (§43), Hidden 5ths/8ves (§44-45), Consecutive 3/6 (§40), Consecutive 2/7/9 (§46), §63B Suspension 5ths
function checkVoicePairs(ctx) {
  const { piece, fromStep, tally, voices, activeVoiceIds, harmonyAtStep, nctMap } = ctx;

  for (let idxU = 0; idxU < activeVoiceIds.length; idxU++) {
    const uId = activeVoiceIds[idxU];
    const known = isFloridRole(voices[uId].role) ? null : knownVoice(piece, harmonyAtStep, uId, fromStep);
    for (let idxL = idxU + 1; idxL < activeVoiceIds.length; idxL++) {
      if (tally.aborted) return;
      const lId = activeVoiceIds[idxL];
      if (!known || isFloridRole(voices[lId].role)) {
        checkVoicePair(ctx, idxU, idxL);
        continue;
      }
      known.pairs ??= [];
      known.pairs[idxL] = ctx.repeatOrCheck(known.pairs[idxL], nctMap.get(lId), () => checkVoicePair(ctx, idxU, idxL));
    }
  }
}

function checkVoicePair(ctx, idxU, idxL) {
  const { fromStep, throughStep, barSteps, addV, totalSteps, voices, activeVoiceIds, numVoices, ivLookup, melodyId } = ctx;

  const uId = activeVoiceIds[idxU];
  const lId = activeVoiceIds[idxL];
  const uAt = voices[uId].atStep;
  const lAt = voices[lId].atStep;
  const isOuterPair = idxU === 0 && idxL === activeVoiceIds.length - 1;
  const floridPair = isFloridRole(voices[uId].role) || isFloridRole(voices[lId].role);
  const fixedPair = uId === melodyId || lId === melodyId;

  // Build distinct pitch-pair event stream across steps fromStep..throughStep-1
  const events = [];
  for (let s = fromStep; s < throughStep; s++) {
    const uSt = uAt[s];
    const lSt = lAt[s];
    if (!uSt || !lSt) {
      const held = fixedPair && events[events.length - 1];
      if (held && held.endStep == null) held.endStep = s;
      continue;
    }
    if (events.length === 0 || uSt.isOnset || lSt.isOnset) {
      const prev = events[events.length - 1];
      // Merge only if neither voice changed pitch (tie)
      if (prev && prev.uPitch === uSt.pitch && prev.lPitch === lSt.pitch && prev.endStep == null) continue;
      if (fixedPair && prev && prev.endStep == null) prev.endStep = s;
      const iv = ivLookup(Math.min(uSt.pitch, lSt.pitch), Math.max(uSt.pitch, lSt.pitch));
      events.push({
        step: s,
        uPitch: uSt.pitch,
        lPitch: lSt.pitch,
        uOnset: uSt.isOnset,
        lOnset: lSt.isOnset,
        uNoteIdx: uSt.noteIndex,
        lNoteIdx: lSt.noteIndex,
        semiAbs: Math.abs(uSt.pitch - lSt.pitch),
        semiMod: mod12(Math.abs(uSt.pitch - lSt.pitch)),
        iv,
      });
    }
  }

  let par3Count = 0;
  let par4Count = 0;
  let par6Count = 0;

  for (let eIdx = 1; eIdx < events.length; eIdx++) {
    const prev = events[eIdx - 1];
    const curr = events[eIdx];
    if (fixedPair && curr.step - prev.endStep >= barSteps) {
      par3Count = par4Count = par6Count = 0;
      continue;
    }
    const dU = curr.uPitch - prev.uPitch;
    const dL = curr.lPitch - prev.lPitch;
    const bothMoved = dU !== 0 && dL !== 0;
    const similarMotion = bothMoved && Math.sign(dU) === Math.sign(dL);
    const measureIdx = Math.floor(curr.step / barSteps);
    const onBeat1 = (curr.step % barSteps) === 0;

    const prevIsP8 = prev.semiMod === 0;
    const currIsP8 = curr.semiMod === 0;
    const prevIsP5 = prev.semiMod === 7 && prev.iv.simpleGeneric === 5;
    const currIsP5 = curr.semiMod === 7 && curr.iv.simpleGeneric === 5;
    const prevIsDim5 = prev.semiMod === 6 && prev.iv.simpleGeneric === 5;

    // §42 Consecutive 5ths, 8ves, unisons (including contrary motion and unison<->octave!)
    if ((prevIsP8 && currIsP8) || (prevIsP5 && currIsP5)) {
      const kind = currIsP8 ? 'Oktav-/Prim-Parallelen' : 'Quintparallelen';
      addV('R42_PAR_5_8', curr.step, `Verbotene ${kind} zwischen ${VOICE_NAMES_DE[uId]} und ${VOICE_NAMES_DE[lId]} (§42).`, [uId, lId], currIsP8 ? 'octaves' : 'fifths', prev.step);
    }

    // §42 Unequal fifths: d5 -> P5 prohibited! (P5 -> d5 allowed in >=3v)
    if (prevIsDim5 && currIsP5) {
      addV('R42_PAR_5_8', curr.step, `Verbotene Folge verminderte → reine Quinte (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §42).`, [uId, lId], 'unequal', prev.step);
    } else if (numVoices === 2 && prevIsP5 && curr.semiMod === 6 && curr.iv.simpleGeneric === 5) {
      addV('R42_PAR_5_8', curr.step, `Quinte → verminderte Quinte im 2-stimmigen Satz verboten (§42).`, [uId, lId], 'unequal', prev.step);
    }

    checkHiddenPerfects(ctx, prev, curr, dU, dL, similarMotion, currIsP5, currIsP8, onBeat1, measureIdx, uId, lId, isOuterPair);

    // §37 Aesthetic preference for contrary/oblique motion in outer voices on harmony changes
    if (isOuterPair && similarMotion && onBeat1) {
      addV('G37_SIMILAR', curr.step, 'Gerade Bewegung der Außenstimmen auf Takt-Eins (Gegenbewegung bevorzugt, §37).', [uId, lId]);
    }

    // §40 Consecutive parallel 3rds, 4ths or 6ths (> 3 consecutive intervals in parallel motion)
    const currIs3 = (curr.semiMod === 3 || curr.semiMod === 4) && curr.iv.simpleGeneric === 3;
    const prevIs3 = (prev.semiMod === 3 || prev.semiMod === 4) && prev.iv.simpleGeneric === 3;
    const currIs4 = curr.semiMod === 5 && curr.iv.simpleGeneric === 4;
    const prevIs4 = prev.semiMod === 5 && prev.iv.simpleGeneric === 4;
    const currIs6 = (curr.semiMod === 8 || curr.semiMod === 9) && curr.iv.simpleGeneric === 6;
    const prevIs6 = (prev.semiMod === 8 || prev.semiMod === 9) && prev.iv.simpleGeneric === 6;

    const equalDuration = !floridPair || (prev.endStep ?? curr.step) - prev.step
      === (curr.endStep ?? events[eIdx + 1]?.step ?? totalSteps) - curr.step;
    if (similarMotion && equalDuration && prevIs3 && currIs3) {
      par3Count++;
      if (par3Count === 3) { // 4th consecutive 3rd in parallel motion!
        addV('Y40_PAR_3_6', curr.step, `Mehr als 3 parallele Terzen in Folge (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §40).`, [uId, lId]);
      }
    } else {
      par3Count = 0;
    }

    if (similarMotion && equalDuration && prevIs4 && currIs4) {
      par4Count++;
      if (par4Count === 3) {
        addV('Y40_PAR_3_6', curr.step, `Mehr als 3 parallele Quarten in Folge (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §40).`, [uId, lId]);
      }
    } else {
      par4Count = 0;
    }

    if (similarMotion && equalDuration && prevIs6 && currIs6) {
      par6Count++;
      if (par6Count === 3) {
        addV('Y40_PAR_3_6', curr.step, `Mehr als 3 parallele Sexten in Folge (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §40).`, [uId, lId]);
      }
    } else {
      par6Count = 0;
    }

    checkConsecutiveDissonances(ctx, prev, curr, uId, lId, isOuterPair);

    checkSeparatedPerfects(ctx, events, eIdx, curr, currIsP5, currIsP8, onBeat1, measureIdx, uId, lId, isOuterPair);
  }
}

/** §44 & §45 Similar (hidden) motion into a fifth or octave */
function checkHiddenPerfects(ctx, prev, curr, dU, dL, similarMotion, currIsP5, currIsP8, onBeat1, measureIdx, uId, lId, isOuterPair) {
  const { harmonyAtStep, measures, addV } = ctx;
  // §44 & §45 Similar (hidden) motion to 5th or 8ve
  if (similarMotion && (currIsP5 || currIsP8) && curr.semiAbs > 0) {
    const hPrev = harmonyAtStep[curr.step - 1];
    const hCurr = harmonyAtStep[curr.step];
    const diffChord = hPrev !== hCurr;

    if (isOuterPair && diffChord) {
      const allowedFinal8ve = currIsP8 && measureIdx === measures - 1 && onBeat1 && Math.abs(dU) <= 2;
      if (!allowedFinal8ve) {
        if (onBeat1) {
          const upperStep = Math.abs(dU) <= 2;
          addV('R44_HIDDEN_OUT', curr.step, `Verdeckte ${currIsP8 ? 'Oktave' : 'Quinte'} der Außenstimmen auf Takt-Eins${upperStep ? ' (mit Oberstimmenschritt)' : ''} (§44).`, [uId, lId], upperStep ? 'step' : 'leap', prev.step);
        } else {
          addV('Y44_UPBEAT_OUT', curr.step, `Verdeckte ${currIsP8 ? 'Oktave' : 'Quinte'} der Außenstimmen auf leichter Zählzeit (§44).`, [uId, lId], 'outer', prev.step);
        }
      }
    } else if (!isOuterPair && Math.abs(dU) > 2 && Math.abs(dL) > 2) {
      // §45 Inner voices: allowed if one voice moves stepwise OR one note was in previous harmony
      const commonPrevHarmonyTone = hPrev?.chord?.pcsSet.has(mod12(curr.uPitch)) || hPrev?.chord?.pcsSet.has(mod12(curr.lPitch));
      if (!commonPrevHarmonyTone) {
        addV('Y44_UPBEAT_OUT', curr.step, `Gerade Sprungbewegung in ${currIsP8 ? 'Oktave' : 'Quinte'} ohne gemeinsamen Ton (§45).`, [uId, lId], 'inner', prev.step);
      }
    }
  }
}

/** §46 & §51Ab Consecutive seconds, sevenths and ninths */
function checkConsecutiveDissonances(ctx, prev, curr, uId, lId, isOuterPair) {
  const { addV, activeVoiceIds, voices } = ctx;
  // §46 & §51Ab Consecutive 2nds, 7ths, 9ths
  const prevIs2 = prev.semiAbs === 1 || prev.semiAbs === 2;
  const currIs2 = curr.semiAbs === 1 || curr.semiAbs === 2;
  if (prevIs2 && currIs2) {
    const involvesCrossing = (prev.lPitch > prev.uPitch) || (curr.lPitch > curr.uPitch);
    if (curr.semiAbs === 1 || involvesCrossing) {
      addV('R67_VERT_DISS', curr.step, `Zwei aufeinanderfolgende Sekunden (${involvesCrossing ? 'bei Stimmkreuzung §51Ab' : 'mit kleiner Sekunde §46A'}) verboten.`, [uId, lId], 'chord');
    } else {
      addV('Y46_DISS_MOTION', curr.step, `Zwei aufeinanderfolgende Sekunden (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §46A).`, [uId, lId]);
    }
  }
  const prevIs79 = prev.semiMod === 10 || prev.semiMod === 11 || (prev.semiAbs >= 13 && (prev.semiMod === 1 || prev.semiMod === 2));
  const currIs79 = curr.semiMod === 10 || curr.semiMod === 11 || (curr.semiAbs >= 13 && (curr.semiMod === 1 || curr.semiMod === 2));
  if (prevIs79 && currIs79) {
    if (isOuterPair) {
      addV('Y46_DISS_MOTION', curr.step, 'Aufeinanderfolgende Septimen/Nonen zwischen den Außenstimmen (§46B).', [uId, lId]);
    } else if (curr.semiMod === 11 || curr.semiAbs === 13) {
      // §46B: Harsh M7 or m9 in non-outer voices requires a 3rd voice forming a consonance with one of the notes
      ctx.lookedAround = true;
      const hasConsonant3rd = activeVoiceIds.some(oId => {
        if (oId === uId || oId === lId) return false;
        const oSt = voices[oId].atStep[curr.step];
        if (!oSt) return false;
        const mU = mod12(Math.abs(oSt.pitch - curr.uPitch));
        const mL = mod12(Math.abs(oSt.pitch - curr.lPitch));
        const cons = (m) => m === 0 || m === 3 || m === 4 || m === 7 || m === 8 || m === 9;
        return cons(mU) || cons(mL);
      });
      if (!hasConsonant3rd) {
        addV('Y46_DISS_MOTION', curr.step, 'Aufeinanderfolgende scharfe Septime/None ohne konsonierende Drittstimme (§46B).', [uId, lId]);
      }
    }
  }
}

/** §43 Fifths or octaves separated by one or more notes */
function checkSeparatedPerfects(ctx, events, eIdx, curr, currIsP5, currIsP8, onBeat1, measureIdx, uId, lId, isOuterPair) {
  const { scoreFromStep, barSteps, harmonyAtStep, measures, numVoices, half, addV, quarter, nctMap, voices, keyCtx } = ctx;
  // §43 5ths or 8ves separated by 1+ notes: gap between END of first and START of second must be >= 1 measure (4 quarters)
  // in adjacent harmonies (Artinfuser PDF p. 34: "two half notes or four quarter notes in 4/4")!
  if ((currIsP5 || currIsP8) && curr.step >= scoreFromStep) {
    for (let back = eIdx - 2; back >= 0; back--) {
      const earlier = events[back];
      const earlierEndStep = earlier.endStep ?? events[back + 1].step;
      const gapSteps = curr.step - earlierEndStep;
      if (gapSteps >= barSteps) break;

      const samePerfKind = (currIsP8 && earlier.semiMod === 0)
        || (currIsP5 && earlier.semiMod === 7 && earlier.iv.simpleGeneric === 5);
      if (!samePerfKind) continue;
      if (earlier.uPitch === curr.uPitch && earlier.lPitch === curr.lPitch) continue; // stationary ornamented 5th/8ve

      const h1 = harmonyAtStep[earlier.step];
      const h2 = harmonyAtStep[curr.step];
      const nonAdjacentHarmonies = h1 && h2 && Math.abs(h2.index - h1.index) > 1;
      if (nonAdjacentHarmonies) continue;

      const netDU = curr.uPitch - earlier.uPitch;
      const netDL = curr.lPitch - earlier.lPitch;
      const netContrary = netDU !== 0 && netDL !== 0 && Math.sign(netDU) === -Math.sign(netDL);

      if (onBeat1) {
        // §43 Bottom of p. 34: allowed on beat 1 ONLY in final cadence with contrary motion;
        // RED for outer voices in similar motion with gap <= 2 quarters (or 2v); YELLOW for inner / contrary / >= 3 quarters!
        const allowedFinalCadence = measureIdx === measures - 1 && netContrary;
        if (!allowedFinalCadence) {
          const isHardBattuta = (isOuterPair || numVoices === 2) && !netContrary && gapSteps <= half;
          addV('R43_BATTUTA', curr.step, `Nachschlagende ${currIsP8 ? 'Oktaven' : 'Quinten'} (Abstand ${gapSteps / quarter} Viertel < 1 Takt) auf Takt-Eins (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §43).`, [uId, lId], isHardBattuta ? 'outer' : 'inner', earlier.step);
          break;
        }
      } else {
        // On upbeat: check §43A-C & double-oblique exceptions (PDF pp. 34-35)
        const bothStartTogether = curr.uOnset && curr.lOnset;
        const excA = netContrary && !bothStartTogether;
        const uNct1 = nctMap.get(uId)[earlier.uNoteIdx];
        const lNct1 = nctMap.get(lId)[earlier.lNoteIdx];
        const uNct2 = nctMap.get(uId)[curr.uNoteIdx];
        const lNct2 = nctMap.get(lId)[curr.lNoteIdx];
        const anyTrueNct = !isChordToneAtStep(uNct1, earlier.step)
          || !isChordToneAtStep(lNct1, earlier.step)
          || !isChordToneAtStep(uNct2, curr.step)
          || !isChordToneAtStep(lNct2, curr.step);
        const anyUpbeatPassingCT = isUpbeatPassingChordTone(voices[uId].notes, earlier.uNoteIdx, earlier.step, keyCtx, quarter, barSteps)
          || isUpbeatPassingChordTone(voices[lId].notes, earlier.lNoteIdx, earlier.step, keyCtx, quarter, barSteps)
          || isUpbeatPassingChordTone(voices[uId].notes, curr.uNoteIdx, curr.step, keyCtx, quarter, barSteps)
          || isUpbeatPassingChordTone(voices[lId].notes, curr.lNoteIdx, curr.step, keyCtx, quarter, barSteps);
        const excB = anyTrueNct || anyUpbeatPassingCT;
        const excC = (earlier.step % barSteps) !== (curr.step % barSteps);
        const excDoubleOblique = (earlier.step % barSteps !== 0)
          && ((earlier.uOnset && !earlier.lOnset && !curr.uOnset && curr.lOnset)
            || (!earlier.uOnset && earlier.lOnset && curr.uOnset && !curr.lOnset));
        if (!excA && !excB && !excC && !excDoubleOblique) {
          if (numVoices >= 5) {
            // §43: Starting from 5 voices and above, upbeat separated 5ths/8ves are allowed without extra conditions
          } else if (numVoices >= 4) {
            // §43 Fn. 23 [YELLOW-BG]: In difficult cases allowed in 4 voices on upbeat
            addV('Y43_UPBEAT_5_8', curr.step, `Nahe ${currIsP8 ? 'Oktaven' : 'Quinten'} auf gleicher leichter Zählzeit (${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §43 Fn. 23).`, [uId, lId], null, earlier.step);
          } else {
            const isHardUpbeat = (isOuterPair || numVoices === 2) && !netContrary;
            addV('R43_BATTUTA', curr.step, `Nachschlagende ${currIsP8 ? 'Oktaven' : 'Quinten'} auf gleicher Zählzeit (Abstand ${gapSteps / quarter} Viertel < 1 Takt, ${VOICE_NAMES_DE[uId]}/${VOICE_NAMES_DE[lId]}, §43).`, [uId, lId], isHardUpbeat ? 'outer' : 'inner', earlier.step);
          }
          break;
        }
      }
    }
  }
}

// §40 p. 32: Do not move all voices with the same interval (parallel motion, e.g. 3 consecutive 6th chords)
// more than once sequentially when all voices use whole notes (unless >= 2 voices have contrary motion)
function checkParallelBlocks(ctx) {
  const { barSteps, addV, measures, voices, activeVoiceIds, numVoices, ivLookup } = ctx;

  if (numVoices >= 3 && activeVoiceIds.every(v => voices[v].role === 'cantus' || voices[v].role === 'sp1')) {
    let parAllCount = 0;
    for (let m = 1; m < measures; m++) {
      const sPrev = (m - 1) * barSteps;
      const sCurr = m * barSteps;
      let dir = 0;
      let allSameDir = true;
      let sameGenericStructure = true;
      for (let i = 0; i < activeVoiceIds.length; i++) {
        const vId = activeVoiceIds[i];
        const p0 = voices[vId].atStep[sPrev]?.pitch;
        const p1 = voices[vId].atStep[sCurr]?.pitch;
        if (p0 == null || p1 == null || p1 === p0) { allSameDir = false; break; }
        const d = Math.sign(p1 - p0);
        if (dir === 0) dir = d;
        else if (d !== dir) { allSameDir = false; break; }
        if (i > 0) {
          const uId = activeVoiceIds[i - 1];
          const u0 = voices[uId].atStep[sPrev].pitch;
          const u1 = voices[uId].atStep[sCurr].pitch;
          const g0 = ivLookup(p0, u0).simpleGeneric;
          const g1 = ivLookup(p1, u1).simpleGeneric;
          if (g0 !== g1) { sameGenericStructure = false; break; }
        }
      }
      if (allSameDir && sameGenericStructure) {
        parAllCount++;
        if (parAllCount === 2) {
          addV('Y40_PAR_3_6', sCurr, 'Mehr als zwei parallele Akkorde in Ganzen Noten ohne Gegenbewegung (§40).', activeVoiceIds);
        }
      } else {
        parAllCount = 0;
      }
    }
  }
}

// §54 (2v 4th prep), §63B (5th/8ve prep->res) & §64 [RED] (suspension resolution doubling via similar motion to 8ve)
function checkSuspensions(ctx) {
  const { fromStep, throughStep, addV, keyCtx, voices, activeVoiceIds, numVoices, nctMap } = ctx;

  for (const vId of activeVoiceIds) {
    const notes = voices[vId].notes;
    const ncts = nctMap.get(vId);
    for (let i = 0; i < notes.length; i++) {
      if (notes[i].endStep <= fromStep) continue;
      if (notes[i].startStep >= throughStep) break;
      const info = ncts[i];
      const floridConsonant = isFloridRole(voices[vId].role) && info?.isConsonantSyncopation;
      if (!floridConsonant && (info?.type !== 'suspension' || !info.isDissonantSuspension)) continue;
      const prepStep = notes[i].startStep;
      const resSp = notes[info.resSpanIndex];
      if (!resSp) continue;
      const resStep = resSp.startStep;
      const dSus = resSp.pitch - notes[i].pitch;
      const isTrueDissSus = info?.type === 'suspension' && info.isDissonantSuspension;
      let lowestAtRes = Infinity;
      if (isTrueDissSus) {
        for (const id of activeVoiceIds) {
          const st = voices[id].atStep[resStep];
          if (st && st.pitch < lowestAtRes) lowestAtRes = st.pitch;
        }
      }

      for (const otherId of activeVoiceIds) {
        if (otherId === vId) continue;
        const oPrep = voices[otherId].atStep[prepStep];
        const oPreBar = info.susStep > 0 ? voices[otherId].atStep[info.susStep - 1] : null;
        const oSus = voices[otherId].atStep[info.susStep];
        const oRes = voices[otherId].atStep[resStep];
        const oPreRes = resStep > 0 ? voices[otherId].atStep[resStep - 1] : null;
        if (!oPrep || !oSus || !oRes) continue;

        // §54 [YELLOW] In 2 voices, harmonic 4th with bass is prohibited as a suspension preparation
        if (numVoices === 2 && oPrep.pitch < notes[i].pitch && mod12(notes[i].pitch - oPrep.pitch) === 5) {
          addV('Y63_SUS_PREP', prepStep, `Vorhaltsvorbereitung als harmonische Quarte über dem Bass im zweistimmigen Satz (§54).`, [vId, otherId]);
        }

        // §63B [YELLOW] Suspension resolving to 5th/8ve should not be prepared from 5th/8ve if second voice is stationary at resolution
        const prepMod1 = mod12(Math.abs(notes[i].pitch - oPrep.pitch));
        const prepMod2 = oPreBar ? mod12(Math.abs(notes[i].pitch - oPreBar.pitch)) : -1;
        const resMod = mod12(Math.abs(resSp.pitch - oRes.pitch));
        const otherStationaryDuringRes = oSus.pitch === oRes.pitch && !oRes.isOnset;
        if (otherStationaryDuringRes && (((prepMod1 === 7 || prepMod2 === 7) && resMod === 7) || ((prepMod1 === 0 || prepMod2 === 0) && resMod === 0))) {
          addV('Y63_SUS_PREP', resStep, `Vorhalt löst sich in ${resMod === 0 ? 'Oktave' : 'Quinte'} auf nach Vorbereitung aus ${resMod === 0 ? 'Oktave' : 'Quinte'} (§63B).`, [vId, otherId]);
        }

        // §64 [RED] If suspension resolution doubles another voice, avoid similar motion to 8ve/unison!
        if (oRes.isOnset && oPreRes && resMod === 0) {
          const dOther = oRes.pitch - oPreRes.pitch;
          if (dSus !== 0 && dOther !== 0 && Math.sign(dSus) === Math.sign(dOther)) {
            addV('R64_SUS_RES', resStep, `Vorhaltsauflösung (${VOICE_NAMES_DE[vId]}) verdoppelt ${VOICE_NAMES_DE[otherId]} durch gerade Bewegung in die Oktave/Prime (§64).`, [vId, otherId], 'similar');
          }
        }

        // §64 [RED] Disturbed suspension resolution: resolution note must not be dissonantly clashed by another voice's non-chord tone!
        if (isTrueDissSus) {
          const oNct = nctMap.get(otherId)[oRes.noteIndex];
          const oIsCT = isChordToneAtStep(oNct, resStep);
          const oActiveSus = oNct?.type === 'suspension' && oNct.isDissonantSuspension && resStep >= oNct.susStep;
          if (!oIsCT && !oActiveSus) {
            const involvesBassAtRes = Math.min(resSp.pitch, oRes.pitch) === lowestAtRes;
            if (resMod === 1 || resMod === 2 || resMod === 6 || resMod === 10 || resMod === 11 || (resMod === 5 && involvesBassAtRes)) {
              addV('R64_SUS_RES', resStep,
                `Vorhaltsauflösung (${VOICE_NAMES_DE[vId]}: ${pitchName(resSp.pitch, keyCtx)}) wird durch harmoniefremden Ton (${VOICE_NAMES_DE[otherId]}: ${pitchName(oRes.pitch, keyCtx)}) dissonant gestört (§64).`,
                [vId, otherId], 'disturbed');
            }
          }
        }
      }
    }
  }
}

// One function per group of rules. As a single function they were too large for the JavaScript engine to optimise,
// which more than doubled the time of every search.
const LINE_CHECKS = [checkMotionDensity, checkLeaps, checkMelodicTritones, checkMotifs, checkStagnation];

const CHECKS = [
  checkRhythm, checkRegisters, checkHarmony, checkOuterTones, checkMelodies, checkCommonRepeat,
  checkVerticals, checkTritoneResolution, checkVoicePairs, checkParallelBlocks, checkSuspensions,
];

function collectStrictStyleNotes(piece, harmonies, nctMap, quarter, barSteps, qPerBar) {
  const notesOut = [];
  const { keyCtx, voices, activeVoiceIds, measures } = piece;
  const addS = (code, step, title, detail, voiceIds = []) => {
    notesOut.push({
      code,
      sec: 'Strenger Satz',
      severity: 'strict',
      cost: 0,
      title,
      step,
      measure: step != null && step >= 0 ? Math.floor(step / barSteps) + 1 : null,
      beat: step != null && step >= 0 ? (step % barSteps) / quarter + 1 : null,
      location: formatLoc(step, quarter, barSteps),
      voices: voiceIds,
      detail,
    });
  };

  // 1. Musica Ficta cadential leading tone & Picardy third + Dominant 7th (V7)
  for (const h of harmonies) {
    const ch = h?.chord;
    if (!ch) continue;
    if (ch.usesFictaLeadingTone && keyCtx.fictaRaised7Pc != null) {
      const holders = [];
      let hitStep = h.startStep;
      for (let s = h.startStep; s < h.endStep; s++) {
        for (const id of activeVoiceIds) {
          const st = voices[id].atStep[s];
          if (st && mod12(st.pitch) === keyCtx.fictaRaised7Pc && !holders.includes(id)) {
            if (holders.length === 0) hitStep = s;
            holders.push(id);
          }
        }
      }
      if (holders.length) {
        addS(
          'S_FICTA_LT',
          hitStep,
          'Musica Ficta · Kadenz-Leitton',
          `Erhöhter Kadenz-Leitton (${ch.label}): historisch authentische Renaissance-Praxis, im streng diatonischen Modus (§4/§27) nicht vorgesehen.`,
          holders
        );
      }
    }
    if (ch.isPicardy && keyCtx.fictaPicardyPc != null) {
      const holders = activeVoiceIds.filter(id => {
        const st = voices[id].atStep[h.startStep];
        return st && mod12(st.pitch) === keyCtx.fictaPicardyPc;
      });
      if (holders.length) {
        addS(
          'S_FICTA_PICARDY',
          h.startStep,
          'Musica Ficta · Picardische Terz',
          'Dur-Terz (Picardische Terz) im Schlussakkord: klangvoller Renaissance-/Barock-Schluss, im streng diatonischen Modus nicht vorgesehen.',
          holders
        );
      }
    }
    if (ch.isSeventh) {
      const sevHolders = activeVoiceIds.filter(id => {
        const st = voices[id].atStep[h.startStep];
        return st && mod12(st.pitch) === ch.seventhPc;
      });
      addS(
        'S_V7_CADENCE',
        h.startStep,
        'Dominantseptakkord (V7)',
        'Dominantseptakkord in der Kadenz: harmonische Erweiterung (Barock / Artinfuser §8), im strengen 16.-Jh.-Palestrinastil nicht zulässig.',
        sevHolders
      );
    }
  }

  // 2. Melodic strict-Palestrina style notes (broken-chord arpeggio & Jeppesen accented quarter upward leap)
  for (const vId of activeVoiceIds) {
    const tr = voices[vId];
    if (tr.role === 'cantus' || tr.role === 'melody') continue;
    const notes = tr.notes;
    const ncts = nctMap.get(vId) || [];
    const vName = VOICE_NAMES_DE[vId];
    for (let i = 1; i < notes.length; i++) {
      const prev = notes[i - 1];
      const curr = notes[i];
      const move = curr.pitch - prev.pitch;
      const inIdiom = ncts[i]?.type === 'cambiata' || ncts[i]?.type === 'dnt'
        || ncts[i - 1]?.type === 'cambiata' || ncts[i - 1]?.type === 'dnt';
      if (inIdiom) continue;

      if ((tr.role === 'sp3' || tr.role === 'sp5') && prev.durationSteps === quarter && move >= 4) {
        const beat = (prev.startStep % barSteps) / quarter;
        const strongBeat = qPerBar === 4 ? (beat === 0 || beat === 2) : (beat === 0);
        if (strongBeat) {
          addS(
            'S_JEPP_Q_UPLEAP',
            curr.startStep,
            'Aufwärtssprung aus betonter Viertelnote',
            `${vName}: Aufwärtssprung aus betonter Viertelnote (${pitchName(prev.pitch, keyCtx)}→${pitchName(curr.pitch, keyCtx)}); im freien/späteren Satz möglich, im strengen Palestrinastil (Jeppesen) gemieden.`,
            [vId]
          );
        }
      }

      if (i >= 2) {
        const prevMove = prev.pitch - notes[i - 2].pitch;
        if (Math.abs(prevMove) >= 3 && Math.abs(move) >= 3 && Math.sign(prevMove) === Math.sign(move)) {
          const ct0 = isChordToneAtStep(ncts[i - 2], notes[i - 2].startStep);
          const ct1 = isChordToneAtStep(ncts[i - 1], prev.startStep);
          const ct2 = isChordToneAtStep(ncts[i], curr.startStep);
          if (ct0 && ct1 && ct2) {
            addS(
              'S_BROKEN_TRIAD',
              curr.startStep,
              'Gleichgerichtete Dreiklangsbrechung',
              `${vName}: gleichgerichtete Dreiklangsbrechung (${pitchName(notes[i - 2].pitch, keyCtx)}–${pitchName(prev.pitch, keyCtx)}–${pitchName(curr.pitch, keyCtx)}); tonal möglich, im strengen Vokalstil gemieden.`,
              [vId]
            );
          }
        }
      }
    }
  }

  // 3. Diatonic outer-voice cross-relation (mi contra fa) across barlines
  const topId = activeVoiceIds[0];
  const botId = activeVoiceIds[activeVoiceIds.length - 1];
  for (let m = 1; m < measures; m++) {
    const s = m * barSteps;
    const tPrev = voices[topId].atStep[s - 1];
    const tCurr = voices[topId].atStep[s];
    const bPrev = voices[botId].atStep[s - 1];
    const bCurr = voices[botId].atStep[s];
    if (!tPrev || !tCurr || !bPrev || !bCurr) continue;
    const dT = tCurr.pitch - tPrev.pitch;
    const dB = bCurr.pitch - bPrev.pitch;
    if (dT === 0 || dB === 0) continue;
    const cross1 = mod12(Math.abs(tPrev.pitch - bCurr.pitch)) === 6 && mod12(tCurr.pitch) !== mod12(tPrev.pitch) && Math.abs(dB) >= 3;
    const cross2 = mod12(Math.abs(bPrev.pitch - tCurr.pitch)) === 6 && mod12(bCurr.pitch) !== mod12(bPrev.pitch) && Math.abs(dT) >= 3;
    if (cross1 || cross2) {
      addS(
        'S_DIATONIC_CROSS',
        s,
        'Diatonischer Querstand (Mi contra Fa)',
        'Diatonischer Tritonus-Querstand zwischen den Außenstimmen über den Taktstrich; harmonisch farbig, im strengen Palestrinasatz (Morley/Zarlino) gemieden.',
        [topId, botId]
      );
    }
  }

  return notesOut;
}

function collectMelodyWarnings(piece, track, quarter, barSteps) {
  const warnings = [];
  const { keyCtx, totalSteps } = piece;
  const { notes, voiceId } = track;
  const range = (piece.vocalRanges || VOCAL_RANGES)[voiceId];
  const warn = (code, step, detail) => warnings.push({ code, step, detail, location: formatLoc(step, quarter, barSteps) });
  for (const [i, note] of notes.entries()) {
    if (note.pitch < range.min || note.pitch > range.max) {
      warn('INPUT_RANGE', note.startStep, `${pitchName(note.pitch, keyCtx)} liegt außerhalb des Stimmumfangs.`);
    }
    if (!keyCtx.allowedPcs.has(mod12(note.pitch))) {
      warn('INPUT_CHROMATIC', note.startStep, `${pitchName(note.pitch, keyCtx)} liegt außerhalb der gewählten Tonart.`);
    }
    if (Math.floor((note.endStep - 1) / barSteps) - Math.floor(note.startStep / barSteps) > 1) {
      warn('INPUT_LONG_TIE', note.startStep, 'Die Note ist über mehrere Taktstriche gebunden (§61/§64).');
    }
    if (notes[i + 1] && note.endStep < notes[i + 1].startStep) {
      warn('INPUT_REST', note.endStep, 'Binnenpause in der Vorgabemelodie (§18).');
    }
  }
  const last = notes.at(-1);
  if (last && (last.startStep !== totalSteps - barSteps || last.durationSteps !== barSteps)) {
    warn('INPUT_END_LENGTH', last.startStep, 'Die Vorgabe endet mit einem anderen Rhythmus als einer ganzen Schlussnote (§19).');
  }
  if (last && mod12(last.pitch) !== keyCtx.root && (voiceId === piece.activeVoiceIds[0] || voiceId === piece.activeVoiceIds.at(-1))) {
    warn('INPUT_END_PITCH', last.startStep, 'Die vorgegebene Außenstimme schließt außerhalb des Grundtons (§57).');
  }
  return warnings;
}

function checkFloridRhythm(piece, track, quarter, barSteps, addV, throughStep) {
  const { voiceId, notes } = track;
  const voice = VOICE_NAMES_DE[voiceId];
  const firstBar = Math.floor(notes[0].startStep / barSteps);
  const hasCantus = piece.activeVoiceIds.some(id => piece.voices[id].role === 'cantus');
  const meterId = piece.meter || '4/4';
  const whole = rhythmKey(floridWholeForMeter(meterId));
  const entries = floridEntriesForMeter(meterId);
  let previousRhythm;

  for (let measure = firstBar; measure < piece.measures && measure * barSteps < throughStep; measure++) {
    const start = measure * barSteps;
    const end = start + barSteps;
    if (piece.pickupSteps && measure === 0) continue;
    if (piece.finalSteps && measure === piece.measures - 1) {
      const actualEnd = piece.totalSteps - barSteps + piece.finalSteps;
      const barNotes = notes.filter(n => n.startStep >= start && n.startStep < actualEnd);
      const singleFinal = barNotes.length === 1 && barNotes[0].startStep === start && barNotes[0].endStep === actualEnd;
      const lastH = piece.harmonies?.[piece.harmonies.length - 1];
      const matchesSplitFinal = lastH && lastH.startStep > start && lastH.endStep === actualEnd
        && barNotes.length === 2 && barNotes[0].startStep === start && barNotes[0].endStep === lastH.startStep
        && barNotes[1].startStep === lastH.startStep && barNotes[1].endStep === actualEnd;
      if (singleFinal || matchesSplitFinal) continue;
    }
    const observed = measureRhythm(track, measure, quarter, meterId);
    const signature = rhythmKey(observed);
    const opening = measure === firstBar && hasCantus;
    if (opening) {
      const entry = entries.find(pattern => rhythmKey(pattern) === signature);
      if (!entry || entry.discouraged) {
        addV('Y18_SP5_ENTRY', notes[0].startStep, `${voice}: unüblicher Einsatzrhythmus in Spezies 5 (§18/§22).`, [voiceId]);
      }
    } else if (signature === whole && measure < piece.measures - 1) {
      const allWhole = piece.activeVoiceIds.every(id => rhythmKey(measureRhythm(piece.voices[id], measure, quarter, meterId)) === whole);
      const code = allWhole ? 'Y21_SP5_RHYTHM' : 'Y21_SP5_WHOLE';
      addV(code, start, `${voice}: Ganze im Binnentakt${allWhole ? ' gleichzeitig mit ganzen Noten in allen Stimmen' : ' als Ausnahme'} (§21).`, [voiceId]);
    } else if (signature !== whole
      && !(measure === firstBar && !hasCantus && entries.some(pattern => rhythmKey(pattern) === signature))
      && !floridRhythmsForMeasure(piece, voiceId, measure).some(pattern => rhythmKey(pattern) === signature)) {
      addV('Y21_SP5_RHYTHM', start, `${voice}: Taktform außerhalb der vorgesehenen Rhythmen (§21).`, [voiceId]);
    }

    if (signature === previousRhythm && observed.lengths.length > 0) {
      addV('Y23_SP5_REPEAT', start, `${voice}: gleicher Rhythmus in zwei benachbarten Takten (§23A).`, [voiceId]);
    }
    previousRhythm = signature;

    const quavers = notes.filter(note => note.startStep >= start && note.startStep < end && note.durationSteps === quarter / 2);
    if (quavers.length === 0) continue;
    const first = quavers[0];
    const paired = quavers.length === 2 && first.index + 1 === quavers[1].index && first.startStep !== start;
    const stepwise = paired && [first.index - 1, first.index, first.index + 1].every(index => {
      if (!notes[index] || !notes[index + 1]) return false;
      const interval = analyzeInterval(notes[index].pitch, notes[index + 1].pitch, piece.keyCtx);
      return interval.genericInterval === 2 && !interval.isAugOrDim;
    });
    if (!stepwise) {
      addV('Y21_SP5_QUAVERS', first.startStep, `${voice}: Achtel paarweise auf leichter Zählzeit und mit schrittweiser Ein- und Ausführung führen (§21/§25).`, [voiceId]);
    }
  }
}

function extractDistinctHarmonies(harmonyAtStep) {
  const out = [];
  for (const h of harmonyAtStep) {
    if (h && out[out.length - 1] !== h) out.push(h);
  }
  return out;
}

function isSurroundedBySteps(notes, idx, keyCtx, requireContiguous = false) {
  if (idx <= 0 || idx >= notes.length - 1) return false;
  if (requireContiguous && (notes[idx - 1].endStep !== notes[idx].startStep || notes[idx].endStep !== notes[idx + 1].startStep)) return false;
  const iv1 = analyzeInterval(notes[idx - 1].pitch, notes[idx].pitch, keyCtx);
  const iv2 = analyzeInterval(notes[idx].pitch, notes[idx + 1].pitch, keyCtx);
  return iv1.genericInterval === 2 && iv2.genericInterval === 2 && !iv1.isAugOrDim && !iv2.isAugOrDim;
}

/**
 * §43B "harmonic tone surrounded by stepwise motion":
 * Must be a short upbeat passing chord tone (onset at `step`, duration = 1 quarter, not on beat 1, not tied across barline)
 * embedded inside unidirectional stepwise motion (never a whole-note CF/SP1, half-note SP2, SP4 syncopation, or direction-turning barline tone).
 */
function isUpbeatPassingChordTone(notes, idx, step, keyCtx, quarter, barSteps) {
  if (idx <= 0 || idx >= notes.length - 1) return false;
  const sp = notes[idx];
  if (!sp || sp.startStep !== step || (sp.startStep % barSteps) === 0 || sp.crossesBarline || sp.durationSteps > quarter) {
    return false;
  }
  const iv1 = analyzeInterval(notes[idx - 1].pitch, sp.pitch, keyCtx);
  const iv2 = analyzeInterval(sp.pitch, notes[idx + 1].pitch, keyCtx);
  return iv1.genericInterval === 2 && iv2.genericInterval === 2
    && !iv1.isAugOrDim && !iv2.isAugOrDim
    && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned);
}

function diatonicPosition(pitch, keyCtx) {
  return diatonicPos(pitch, keyCtx);
}

/**
 * Verifies Artinfuser §25.2-4 Leap Compensation & Precompensation (PDF pp. 20-22):
 *  - 5th leap (or 2 unidirectional 3rds): within <= 8 following notes, <= 2 omitted diatonic pitches
 *  - 6th leap: within <= 10 following notes, <= 2 omitted diatonic pitches
 *  - 8ve leap: within <= 14 following notes, <= 3 omitted diatonic pitches
 *  - Exceptions:
 *      * Leap between last two notes or two penultimate notes needs no post-compensation if precompensated
 *      * Leap > 5th within last 8 notes can compensate to a 5th if precompensated
 */
function isLeapSequenceCompensated(notes, intervals, startIdx, landIdx, genericSize, keyCtx, allowSp4Precomp, quarter) {
  const startPitch = notes[startIdx].pitch;
  const landPitch = notes[landIdx].pitch;
  const posStart = diatonicPosition(startPitch, keyCtx);
  const posLand = diatonicPosition(landPitch, keyCtx);
  const spanSteps = Math.abs(posLand - posStart); // 4=5th, 5=6th, 7=8ve
  if (spanSteps < 4) return true;

  const leapDir = Math.sign(landPitch - startPitch);
  const maxWin = genericSize <= 5 ? 8 : (genericSize === 6 ? 10 : 14);
  const maxOmit = spanSteps <= 5 ? 2 : 3;
  const minVisited = Math.max(2, spanSteps - maxOmit);
  const minReturnSteps = spanSteps >= 7 ? spanSteps - 2 : spanSteps - 1;
  const loPos = Math.min(posStart, posLand);
  const hiPos = Math.max(posStart, posLand);

  const visited = new Set();
  let bestReturnSteps = 0;
  let hasOppositeStep = false;
  const endScan = Math.min(notes.length - 1, landIdx + maxWin);

  for (let k = landIdx + 1; k <= endScan; k++) {
    const pos = diatonicPosition(notes[k].pitch, keyCtx);
    const ivPrev = intervals[k - 1];
    const moveDir = ivPrev ? Math.sign(ivPrev.semiSigned) : 0;

    // Allow a single 1-quarter neighbor right after landPitch (§25 p. 20 Exc. 3); otherwise stop if contour exceeds landPitch
    const isImmediateQuarterNeighbor = k === landIdx + 1
      && notes[k].durationSteps === quarter
      && Math.abs(pos - posLand) === 1
      && k + 1 < notes.length
      && notes[k + 1].pitch === landPitch;
    if (!isImmediateQuarterNeighbor && (pos - posLand) * leapDir > 0) {
      break;
    }

    if (moveDir === -leapDir) {
      if (ivPrev.genericInterval === 2) hasOppositeStep = true;
      if (pos >= loPos && pos <= hiPos && pos !== posLand) {
        visited.add(pos);
      }
      const ret = (posLand - pos) * leapDir;
      if (ret > bestReturnSteps) bestReturnSteps = ret;
    }

    if (visited.size >= minVisited && bestReturnSteps >= minReturnSteps && hasOppositeStep) {
      return true;
    }
  }

  // Check precompensation exceptions near the end of the piece OR anywhere in Species 4 (§25 p. 22 Exc.)
  const isLastOrPenultPair = landIdx >= notes.length - 2;
  const isLast8NotesPartial5th = spanSteps >= 5 && startIdx >= notes.length - 9
    && bestReturnSteps >= 4 && visited.size >= 2 && hasOppositeStep;

  if (allowSp4Precomp || isLastOrPenultPair || isLast8NotesPartial5th) {
    const preVisited = new Set();
    let bestPreSteps = 0;
    let hasPreStep = false;
    const minPreIdx = Math.max(0, startIdx - maxWin);

    for (let k = startIdx - 1; k >= minPreIdx; k--) {
      const pos = diatonicPosition(notes[k].pitch, keyCtx);
      // Stop if contour already crossed beyond startPitch in -leapDir (beyond a 1-step neighbor)
      const sideFromStart = (pos - posStart) * leapDir;
      if (sideFromStart < -1) break;
      if (sideFromStart < 0 && k < startIdx - 1) break;

      const ivNext = intervals[k];
      const approachDir = ivNext ? Math.sign(ivNext.semiSigned) : 0;
      if (approachDir === -leapDir) {
        if (ivNext.genericInterval === 2) hasPreStep = true;
        if (pos >= loPos && pos <= hiPos && pos !== posStart) {
          preVisited.add(pos);
        }
        if (sideFromStart > bestPreSteps) bestPreSteps = sideFromStart;
      }
    }

    if (preVisited.size >= minVisited && bestPreSteps >= minReturnSteps && hasPreStep) {
      return true;
    }
  }

  return false;
}
