import { scorePreview } from './preview.js';
import { FLORID_STEPS_PER_QUARTER as QUARTER, VOCAL_RANGES, VOICE_IDS } from '../theory/constants.js';
import { floridEntriesForMeter, floridRhythmsForMeasure, floridWholeForMeter, measureRhythm, rhythmKey } from '../theory/floridRhythm.js';
import { shortBars, timeBounds, barStepsFor, quartersPerMeasure } from '../theory/meter.js';
import { analyzeInterval, mod12 } from '../theory/key.js';
import { buildPiece, fitCantusToVoiceRange, replaceVoiceInPiece, replaceVoicesInPiece } from '../theory/score.js';
import { classifyAllVoiceNotes, isChordToneAtStep, isChordTonePitch } from '../validator/nct.js';
import { validatePiece } from './judge.js';
import { computeEntrySteps, getAllScalePitchesInRange, getPitchesInRangeForPcs } from './entryPlan.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';
import { lowerIntervalMaskingCost } from './texture.js';
import { createMelodyHarmonyEvaluator } from './melodyHarmony.js';

const HALF = 2 * QUARTER;
const PIECE_NCT_CACHE = new WeakMap();
function getPieceNctMap(piece) {
  let cached = PIECE_NCT_CACHE.get(piece);
  if (!cached) {
    cached = classifyAllVoiceNotes(piece, piece.harmonyAtStep);
    PIECE_NCT_CACHE.set(piece, cached);
  }
  return cached;
}
const yieldSearch = () => new Promise(resolve => setTimeout(resolve, 0));
const VOICE_LEADING_PROFILES = {
  fast: { passes: 1, limit: 6, alternateRhythms: 0, alternateFoundations: 0 },
  standard: { passes: 2, limit: 12, alternateRhythms: 2, alternateFoundations: 1 },
  thorough: { passes: 3, limit: 18, alternateRhythms: 4, alternateFoundations: 3 },
  deep: { passes: 5, limit: 24, alternateRhythms: 8, alternateFoundations: 4 },
};

/**
 * One foundation from the ordinary search or from the writer (`written`), with the florid lines written over it.
 * @returns null when this plan leaves no room for the entries, or a further one (not `primary`) finds no harmonies
 */
async function searchFoundation(plan, options, solveFoundation, { primary = false, report = () => {}, onPreview = null } = {}) {
  const { voiceRoles, effort, shouldCancel } = options;
  const floridIds = VOICE_IDS.filter(id => voiceRoles[id] === 'sp5');
  const activeIds = VOICE_IDS.filter(id => voiceRoles[id] && voiceRoles[id] !== 'off');
  const bassId = activeIds.at(-1);
  const meterId = options.fixedMelody?.meter || options.meter || '4/4';
  const qPerBar = quartersPerMeasure(meterId);
  const foundationRoles = { ...voiceRoles };
  floridIds.forEach((id, index) => { foundationRoles[id] = plan.roles[index]; });
  const plannedEntries = plan.delayedBass
    ? computeEntrySteps(foundationRoles, meterId)
    : (!options.fixedMelody && floridIds.length >= 2 ? computeEntrySteps(foundationRoles, meterId) : null);
  if (plan.delayedBass && plannedEntries) {
    if (activeIds.some(id => id !== bassId && plannedEntries[id] >= qPerBar)) return null;
    plannedEntries[bassId] = qPerBar + (qPerBar === 3 ? 1 : 2);
  }
  const registration = plan.shift === null ? {} : {
    cantusPitches: options.cantusPitches.map(pitch => pitch + plan.shift),
    tonic: options.tonic === 'auto' || options.tonic == null ? 'auto' : mod12(Number(options.tonic) + plan.shift),
    autoTransposeCf: false,
  };
  const foundation = await solveFoundation({
    ...options, ...registration, voiceRoles: foundationRoles, foundation: floridIds, optional: !primary, written: Boolean(plan.written),
    effort: primary ? effort : 'fast',
    onProgress: null, onCandidate: null, finalists: null,
    onPreview: onPreview && (frame => onPreview({ ...frame, foundation: true })),
  }, plannedEntries);
  if (!foundation) return null;

  let candidate = evaluate(liftToEighthGrid(foundation.piece, voiceRoles), options.dissonance);
  // Keep distinct entry plans from the dissonance pass. The greedy rhythm
  // search below commits one part at a time, so its order can mask solutions.
  if (options.floridStarts && floridIds.length > 1 && plan.shift === null && !plan.delayedBass &&
      options.floridStarts.length < 3) options.floridStarts.push(candidate);
  candidate = await searchRhythms(candidate, floridIds, {
    passes: effort === 'thorough' || effort === 'deep' ? 3 : 2, effort, report, onPreview, shouldCancel,
  });
  if (candidate.validation.redCount > 0) {
    candidate = repairAccompaniment(candidate);
  }
  return { ...candidate, cantusShift: (plan.shift ?? 0) + foundation.cantusTranspositionSemitones, fallbackTier: foundation.fallbackTier };
}

/** Entry point of a helper worker: one further foundation, complete with its florid lines. */
export function runFloridFoundationTask({ plan, options }, solveFoundation, shouldCancel) {
  return searchFoundation(plan, { ...options, shouldCancel }, solveFoundation);
}

/**
 * Use the existing harmony and accompaniment search to obtain playable foundations.
 * The eighth-grid search varies the florid lines and validates every voice.
 * If a foundation still has hard violations, its affected pitches can be repaired.
 */
export async function solveSpeciesFive(options, solveFoundation) {
  const { voiceRoles, effort, onProgress, onPreview, shouldCancel } = options;
  const start = Date.now();
  const report = (phase, percent, message) => onProgress?.({ phase, percent, message, elapsedMs: Date.now() - start });
  const floridIds = VOICE_IDS.filter(id => voiceRoles[id] === 'sp5');
  const activeIds = VOICE_IDS.filter(id => voiceRoles[id] && voiceRoles[id] !== 'off');
  const plans = floridIds.length === 1 && activeIds.length >= 3
    ? [['sp2'], ['sp3'], ['sp4'], ['sp1']]
    : (options.fixedMelody
      ? [['sp2', 'sp2', 'sp2', 'sp2'], ['sp2', 'sp4', 'sp2', 'sp2'], ['sp4', 'sp2', 'sp2', 'sp2'], ['sp3', 'sp2', 'sp4', 'sp2'], ['sp2', 'sp4', 'sp3', 'sp1']]
      : [['sp3', 'sp2', 'sp4', 'sp2'], ['sp2', 'sp4', 'sp3', 'sp1'], ['sp4', 'sp3', 'sp2', 'sp2'], ['sp2', 'sp2', 'sp2', 'sp2'], ['sp1', 'sp3', 'sp2', 'sp4']]);
  const attempts = plans.map(roles => ({ roles, shift: null }));
  // Where the first foundation leaves a warning the writer lays the next ones, all voices at the same time (rewrite.js).
  if (!options.fixedMelody) attempts.splice(1, 0, ...plans.map(roles => ({ roles, shift: null, written: true })));
  const further = attempts.length;
  const bassId = activeIds.at(-1);
  if (!options.fixedMelody && activeIds.length >= 4 && voiceRoles[bassId] === 'sp4' && options.cantusPitches.length >= 4) {
    // §18 permits the last of the moving parts to enter in the next bar.
    attempts.push({ roles: plans.at(-1), shift: null, delayedBass: true }, { roles: plans[0], shift: null, delayedBass: true });
  }
  if (options.autoTransposeCf && !options.fixedMelody) {
    for (const shift of alternateCantusShifts(options)) {
      attempts.push({ roles: plans[0], shift }, { roles: plans.at(-1), shift });
    }
  }
  const meterId = options.fixedMelody?.meter || options.meter || '4/4';
  // The further foundations do not depend on each other. Once the first one leaves something to be desired,
  // the helpers search them all at the same time.
  const { workerPool } = options;
  const searchedAhead = new Map(), begun = new Set();
  const isHelped = workerPool?.run && workerPool.size >= 4 && effort !== 'fast' && !options.fixedMelody && !options.floridStarts;
  const searchAhead = plans => {
    const { cantusPitches, vocalRanges, mode, tonic, musicaFicta, autoTransposeCf, dissonance } = options;
    for (const plan of isHelped ? plans : []) {
      if (begun.has(plan)) continue;
      const job = workerPool.run('searchFlorid', { plan, options: { cantusPitches, voiceRoles, meter: meterId, mode, tonic,
        musicaFicta, autoTransposeCf, dissonance, effort, vocalRanges: vocalRanges === VOCAL_RANGES ? null : vocalRanges } });
      if (!job) return;
      job.catch(() => {});
      begun.add(plan);
      searchedAhead.set(plan, job);
    }
  };
  const search = async (plan, primary, update) => {
    const job = searchedAhead.get(plan);
    begun.add(plan);
    searchedAhead.delete(plan);
    let candidate;
    try {
      candidate = await job;
    } catch {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
    }
    // null: a helper has found out already that this plan leads nowhere.
    if (candidate === undefined) candidate = await searchFoundation(plan, options, solveFoundation, { primary, report: update, onPreview });
    if (candidate) options.onCandidate?.(candidate.validation, candidate.piece, candidate.music, candidate.cantusShift, candidate.fallbackTier);
    return candidate;
  };

  let best;
  let nextAttempt = 0;
  const maxCleanAttempts = effort === 'fast' ? 1 : effort === 'standard' ? 2 : 3;
  for (const [attempt, plan] of attempts.entries()) {
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    if ((plan.delayedBass || plan.shift !== null) && best?.validation.redCount === 0 && best.rhythmWarnings === 0 && best.validation.yellowCount <= 1) break;
    report('skeleton', Math.min(30, 5 + attempt * 5), 'Suche Harmoniegerüst für Spezies 5 …');
    const candidate = await search(plan, attempt === 0, report);
    nextAttempt = attempt + 1;
    if (candidate && better(candidate, best)) best = candidate;
    if (best?.validation.redCount === 0 && best.rhythmWarnings === 0 && best.floridReady && (best.validation.yellowCount === 0 || (nextAttempt >= maxCleanAttempts && !attempts[nextAttempt]?.written))) break;
    searchAhead(attempts.slice(1, further));
  }

  const profile = Object.hasOwn(VOICE_LEADING_PROFILES, effort) ? VOICE_LEADING_PROFILES[effort] : VOICE_LEADING_PROFILES.standard;
  options.finalists?.push(best.piece);
  best = await polishVoiceLeading(best, floridIds, { ...profile, report, onPreview, shouldCancel });
  if (best.validation.redCount === 0 && best.validation.yellowCount > 0 && effort !== 'fast') {
    best = await repairYellowsInSpeciesFive(best, options, shouldCancel);
  }
  const originalVoicing = measureVoicing(best.piece);
  if (best.validation.redCount === 0 && originalVoicing.crossings > 0) {
    // A crossing can be locked in by the harmonic foundation, even when
    // every part has already been polished against its neighbours.
    const quiet = () => {};
    const alternatives = attempts.slice(nextAttempt).filter(plan => plan.shift === null && !plan.delayedBass && !plan.written)
      .slice(0, profile.alternateFoundations);
    const initial = best;
    let bestVoicing = originalVoicing;
    if (alternatives.length > 1) searchAhead(alternatives);
    for (const [index, plan] of alternatives.entries()) {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      report('lns', 99, `Spezies 5 · Alternatives Harmoniegerüst ${index + 1} von ${alternatives.length} …`);
      let candidate = await search(plan, false, quiet);
      if (!candidate || candidate.validation.redCount || !candidate.floridReady) continue;
      candidate = await polishVoiceLeading(candidate, floridIds, { ...profile, report: quiet, onPreview, shouldCancel });
      const voicing = measureVoicing(candidate.piece);
      if (canReplaceFoundation(candidate, voicing, initial, originalVoicing)
        && (voicing.bass - bestVoicing.bass || voicing.crossings - bestVoicing.crossings
          || candidate.validation.yellowCost - best.validation.yellowCost || styleCost(candidate) - styleCost(best)) < 0) {
        best = candidate;
        bestVoicing = voicing;
        if (voicing.crossings === 0) break;
      }
    }
  }

  for (const job of searchedAhead.values()) job.recall?.();

  const { piece, music, cantusShift } = best;
  const validation = validatePiece(piece, { dissonance: options.dissonance });
  const elapsedMs = Date.now() - start;
  report('done', 100, `Spezies 5 fertig · Rot: ${validation.redCount} · Gelb: ${validation.yellowCount}`);
  return {
    piece, validation, musicalityPenalty: music, keyCtx: piece.keyCtx, elapsedMs,
    cantusTranspositionSemitones: cantusShift,
    fallbackTier: validation.redCount > 0 ? 'best_effort' : (validation.yellowCount > 0 ? 'expanded' : 'strict'),
  };
}

// Reuse the already computed harmonies and entries. Give the lowest florid
// part first choice of the rhythm, then work down from the highest part.
export async function* varyFloridOrder(starts, { shouldCancel, onPreview }) {
  for (const start of starts) {
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    const ids = start.piece.activeVoiceIds.filter(id => start.piece.voices[id].role === 'sp5');
    ids.unshift(ids.pop());
    const candidate = await searchRhythms(start, ids, {
      passes: 3, effort: 'deep', report: () => {}, onPreview, shouldCancel,
    });
    yield candidate.piece;
  }
}

function canReplaceFoundation(candidate, voicing, initial, originalVoicing) {
  const a = candidate.validation;
  const b = initial.validation;
  const allowHalfBars = candidate.piece.harmonicRhythm === 'half-bars';
  return (allowHalfBars || (a.styleExceptions?.length ?? 0) <= (b.styleExceptions?.length ?? 0))
    && candidate.rhythmWarnings <= initial.rhythmWarnings
    && a.yellowCount <= b.yellowCount && a.yellowCost <= b.yellowCost
    && voicing.bass <= originalVoicing.bass && voicing.crossings <= originalVoicing.crossings
    && voicing.seconds <= originalVoicing.seconds
    && candidate.music <= initial.music && styleCost(candidate) <= styleCost(initial);
}

function styleCost({ piece, validation, music }) {
  const halfBarSoft = piece?.harmonicRhythm === 'half-bars' ? (validation.styleExceptions?.length ?? 0) * 55 : 0;
  return validation.greenCost * GREEN_COST_WEIGHT + music + halfBarSoft;
}

function alternateCantusShifts({ cantusPitches, voiceRoles, vocalRanges = VOCAL_RANGES }) {
  const ranges = vocalRanges || VOCAL_RANGES;
  const cantusId = VOICE_IDS.find(id => voiceRoles[id] === 'cantus');
  const range = ranges[cantusId];
  const low = Math.min(...cantusPitches);
  const high = Math.max(...cantusPitches);
  const ordinaryShift = fitCantusToVoiceRange(cantusPitches, cantusId, true, voiceRoles, ranges).shiftSemitones;
  const midpointShift = (range.min + range.max - low - high) / 2;
  // The range fit already considers octaves. The fallback keeps the mode and
  // tries the nearest playable fourth- or fifth-related registration (§14).
  return [-31, -29, -19, -17, -7, -5, 5, 7, 17, 19, 29, 31]
    .map(interval => ordinaryShift + interval)
    .filter(shift => low + shift >= range.min && high + shift <= range.max)
    .sort((a, b) => Math.abs(a - midpointShift) - Math.abs(b - midpointShift))
    .slice(0, 2);
}

function liftToEighthGrid(piece, voiceRoles) {
  const voices = {};
  const scale = QUARTER / (piece.stepsPerQuarter ?? 1);
  for (const id of piece.activeVoiceIds) {
    voices[id] = {
      role: piece.voices[id].role === 'melody' ? 'melody' : voiceRoles[id],
      notes: piece.voices[id].notes.map(({ pitch, startStep, durationSteps, spelling }) => ({
        ...(spelling ? { spelling } : {}),
        pitch, startStep: startStep * scale, durationSteps: durationSteps * scale,
      })),
    };
  }
  const harmonies = piece.harmonies.map(harmony => ({
    ...harmony, startStep: harmony.startStep * scale, endStep: harmony.endStep * scale,
  }));
  return buildPiece({ ...shortBars(piece,scale), measures: piece.measures, keyCtx: piece.keyCtx, voices, harmonies, stepsPerQuarter: QUARTER,
    harmonicRhythm: piece.harmonicRhythm, meter: piece.meter || '4/4', vocalRanges: piece.vocalRanges || null });
}

/** Judges a score. With a `rival`, returns null as soon as it is certain that the score cannot beat it. */
function evaluate(piece, dissonance = false, rival = null) {
  const validation = validatePiece(piece, { dissonance, includeStrictNotes: false,
    ...(rival ? { skipDetails: true, includeInputWarnings: false, maxRedCount: rival.validation.redCount } : {}) });
  if (validation.aborted) return null;
  let protectedCost = 0;
  let rhythmWarnings = 0;
  for (const issue of validation.violations) {
    if (issue.severity === 'yellow' && issue.voices.some(id => piece.voices[id].role !== 'sp5')) {
      protectedCost += issue.cost;
    }
    if (isRhythmWarning(issue)) rhythmWarnings++;
  }
  let rhythmicVariety = 0;
  let floridReady = true;
  for (const id of piece.activeVoiceIds) {
    const track = piece.voices[id];
    if (track.role !== 'sp5') continue;
    const { patternCount, quavers, dotted, ties } = summarizeRhythms(track, piece.measures, piece.meter);
    const contrast = Number(quavers > 0) + Number(dotted > 0) + Number(ties > 0);
    rhythmicVariety += 100 * patternCount + 160 * contrast + 18 * Math.min(3, quavers);
    floridReady &&= patternCount >= Math.min(3, piece.measures - 2)
      && (piece.measures < 6 || contrast > 0);
  }
  const allowHalfBars = piece.harmonicRhythm === 'half-bars';
  const hardStyleExc = allowHalfBars ? 0 : (validation.styleExceptions?.length ?? 0);
  const softStyleExc = allowHalfBars ? (validation.styleExceptions?.length ?? 0) * 55 : 0;
  const rank = [validation.redCount, hardStyleExc, rhythmWarnings, validation.yellowCount, validation.yellowCost,
    protectedCost, floridReady ? 0 : 1];
  const decided = rival ? rank.findIndex((value, i) => value !== rival.rank[i]) : -1;
  if (decided >= 0 && rank[decided] > rival.rank[decided]) return null;
  const music = computeMusicalityPenalty(piece, validation);
  rank.push(validation.greenCost * GREEN_COST_WEIGHT + music + softStyleExc - Math.min(rhythmicVariety, 800) * 0.2);
  return { piece, validation, dissonance, music, rank, floridReady, rhythmWarnings };
}

function summarizeRhythms(track, measures, meter = '4/4') {
  const patterns = new Set();
  let quavers = 0;
  let dotted = 0;
  let ties = 0;
  for (let measure = 1; measure < measures - 1; measure++) {
    const observed = measureRhythm(track, measure, QUARTER, meter);
    if (observed.rest > 0 || !observed.lengths.length) continue;
    patterns.add(rhythmKey(observed));
    if (observed.lengths.includes(1)) quavers++;
    if (observed.lengths.includes(3 * QUARTER)) dotted++;
    if (observed.tieIn) ties++;
  }
  return { patternCount: patterns.size, quavers, dotted, ties };
}

function better(candidate, incumbent) {
  if (!candidate) return false;
  if (!incumbent) return true;
  const index = candidate.rank.findIndex((value, i) => value !== incumbent.rank[i]);
  return index !== -1 && candidate.rank[index] < incumbent.rank[index];
}

function isRhythmWarning({ code }) {
  return code === 'Y21_SP5_RHYTHM' || code === 'Y21_SP5_QUAVERS';
}

async function searchRhythms(initial, floridIds, { passes, effort, report, onPreview, shouldCancel }) {
  let best = initial;
  const { measures } = initial.piece;
  const barSteps = barStepsFor(initial.piece.meter, QUARTER);
  const wholeRhythm = floridWholeForMeter(initial.piece.meter);
  const entryRhythms = floridEntriesForMeter(initial.piece.meter);
  const limit = effort === 'fast' ? 6 : 9;
  const hasFixedMelody = initial.piece.activeVoiceIds.some(id => initial.piece.voices[id].role === 'melody');
  const preview = scorePreview(onPreview, 'florid');
  const heard = new Map(); // bar and voice -> the score they were last searched in, in vain
  for (let pass = 0; pass < passes; pass++) {
    let changed = false;
    for (let index = 0; index < measures; index++) {
      const measure = pass % 2 === 0 ? index : measures - 1 - index;
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      preview?.(best.piece, measure * barSteps);
      report('florid', 35 + Math.round(58 * (pass * measures + index) / (passes * measures)), `Spezies 5 · Rhythmus und Stimmführung · Takt ${measure + 1}`);
      await yieldSearch();
      for (const voiceId of floridIds) {
        const place = measure + ':' + voiceId, before = best;
        if (heard.get(place) === before) continue;
        const piece = best.piece;
        const track = piece.voices[voiceId];
        const entryBar = Math.floor(track.firstOnsetStep / barSteps);
        if (measure < entryBar) continue;
        if (piece.pickupSteps && measure === 0) {
          const pickupRhythm = { lengths: [piece.pickupSteps], rest: barSteps - piece.pickupSteps, tieIn: false, tieOut: false };
          for (const notes of generateReplacements(piece, voiceId, 0, pickupRhythm, limit)) {
            const candidate = evaluate(rebuild(piece, voiceId, notes), initial.dissonance, best);
            if (better(candidate, best)) { best = candidate; changed = true; }
          }
          continue;
        }
        const isFinal = measure === measures - 1;
        const finalStart = measure * barSteps;
        const finalBarLen = piece.finalSteps || barSteps;
        const finalHarmonies = isFinal ? piece.harmonies.filter(h => h.endStep > finalStart) : [];
        const finalHasSplitHarmony = finalHarmonies.length > 1;
        const alreadyWhole = isFinal
          && track.notes.filter(n => n.startStep >= finalStart).length === 1
          && track.atStep[finalStart]?.durationSteps === finalBarLen;
        if (isFinal && alreadyWhole && best.validation.redCount === 0) continue;
        const openingWithRest = measure === entryBar && !isFinal && (!hasFixedMelody || (!piece.pickupSteps && track.firstOnsetStep % barSteps !== 0));
        const fixedEntryRhythms = entryRhythms.filter(r => r.rest <= HALF && r.rest < barSteps - QUARTER);
        const rhythms = openingWithRest
          ? (hasFixedMelody ? [...floridRhythmsForMeasure(piece, voiceId, measure), ...fixedEntryRhythms] : entryRhythms)
          : (measure === entryBar && hasFixedMelody && !piece.pickupSteps
            ? [...floridRhythmsForMeasure(piece, voiceId, measure), ...fixedEntryRhythms]
            : floridRhythmsForMeasure(piece, voiceId, measure));
        let candidates;
        if (isFinal && piece.finalSteps) {
          const wholeFinal = { lengths: [finalBarLen], rest: 0, tieIn: false, tieOut: false };
          candidates = [wholeFinal];
          if (finalHasSplitHarmony) {
            const splitOff = finalHarmonies[1].startStep - finalStart;
            if (splitOff > 0 && splitOff < finalBarLen) {
              candidates.push({ lengths: [splitOff, finalBarLen - splitOff], rest: 0, tieIn: false, tieOut: false });
            }
          }
        } else {
          candidates = isFinal
            ? (finalHasSplitHarmony ? [wholeRhythm, ...rhythms] : [wholeRhythm])
            : rhythms;
        }
        const seen = new Set();
        for (const rhythm of candidates) {
          for (const notes of generateReplacements(piece, voiceId, measure, rhythm, limit)) {
            const signature = notes.map(note => `${note.pitch}:${note.startStep}:${note.durationSteps}`).join('|');
            if (seen.has(signature)) continue;
            seen.add(signature);
            const candidate = evaluate(rebuild(piece, voiceId, notes), initial.dissonance, best);
            if (better(candidate, best)) {
              best = candidate;
              changed = true;
            }
          }
        }
        if (best === before) heard.set(place, best);
      }
    }
    if (!changed) break;
  }
  return searchPenultimateHarmony(best);
}

// Test local alternatives against the full piece. Keep the range of rhythms
// already established in each part while looking for smoother voice leading.
async function polishVoiceLeading(initial, floridIds, { passes, limit, alternateRhythms, report, onPreview, shouldCancel }) {
  let best = initial;
  let bestCosts = voiceLeadingCosts(best);
  const meterId = initial.piece.meter || '4/4';
  const barSteps = barStepsFor(meterId, QUARTER);
  const wholeRhythm = floridWholeForMeter(meterId);
  const rhythmsByVoice = new Map(floridIds.map(id => [id, summarizeRhythms(best.piece.voices[id], best.piece.measures, meterId)]));
  const preview = scorePreview(onPreview, 'lns');
  const { measures } = initial.piece;
  const heard = new Map();
  for (let pass = 0; pass < passes; pass++) {
    const before = best;
    for (let index = 0; index < measures; index++) {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      const measure = pass % 2 === 0 ? index : measures - 1 - index;
      preview?.(best.piece, measure * barSteps);
      report('lns', 94 + Math.floor(6 * (pass * measures + index) / (passes * measures)), `Spezies 5 · Stimmführung prüfen · Takt ${measure + 1}`);
      await yieldSearch();
      for (const voiceId of floridIds) {
        const place = measure + ':' + voiceId, incumbent = best;
        if (heard.get(place) === incumbent) continue;
        const { piece } = best;
        const track = piece.voices[voiceId];
        if (piece.pickupSteps && measure === 0) continue;
        const observed = measureRhythm(track, measure, QUARTER, meterId);
        const isFinal = measure === measures - 1;
        const expectedLen = isFinal && piece.finalSteps ? piece.finalSteps : barSteps;
        if (!observed.lengths.length || observed.rest + observed.lengths.reduce((sum, length) => sum + length, 0) !== expectedLen) continue;
        const finalHasSplitHarmony = isFinal && piece.harmonies.filter(h => h.endStep > measure * barSteps).length > 1;
        const rhythms = isFinal && piece.finalSteps
          ? (finalHasSplitHarmony ? [observed, { lengths: [expectedLen], rest: 0, tieIn: false, tieOut: false }] : [{ lengths: [expectedLen], rest: 0, tieIn: false, tieOut: false }])
          : (isFinal && !finalHasSplitHarmony
            ? [wholeRhythm]
            : [observed, ...rhythmAlternatives(piece, voiceId, measure, observed, alternateRhythms)]);
        for (const rhythm of rhythms) {
          for (const notes of generateReplacements(piece, voiceId, measure, rhythm, limit, true)) {
            if (notes.length === track.notes.length && notes.every(({ pitch, startStep, durationSteps }, i) =>
              pitch === track.notes[i].pitch && startStep === track.notes[i].startStep && durationSteps === track.notes[i].durationSteps)) continue;
            const revised = rebuild(piece, voiceId, notes);
            const validation = validatePiece(revised, {
              dissonance: initial.dissonance,
              includeStrictNotes: false,
              includeInputWarnings: false,
              skipDetails: true,
              maxRedCount: best.validation.redCount,
            });
            if (validation.redCount > best.validation.redCount
              || (piece.harmonicRhythm !== 'half-bars' && (validation.styleExceptions?.length ?? 0) > (best.validation.styleExceptions?.length ?? 0))) continue;
            const rhythmWarnings = validation.violations.filter(isRhythmWarning).length;
            if (rhythmWarnings > best.rhythmWarnings) continue;
            const candidate = { ...best, piece: revised, validation, rhythmWarnings, music: computeMusicalityPenalty(revised, validation) };
            const costs = voiceLeadingCosts(candidate);
            const sameRed = validation.redCount === best.validation.redCount;
            if (sameRed && !lexBetter(costs, bestCosts)) continue;
            const voiceRhythms = summarizeRhythms(revised.voices[voiceId], measures, meterId);
            const reducesYellow = costs[0] < bestCosts[0] || (costs[0] === bestCosts[0] && costs[1] < bestCosts[1]);
            const minPatterns = Math.min(2, Math.max(1, measures - 2));
            if (reducesYellow ? voiceRhythms.patternCount < minPatterns : !keepsRhythmicVariety(voiceRhythms, rhythmsByVoice.get(voiceId))) continue;
            best = candidate;
            bestCosts = costs;
            rhythmsByVoice.set(voiceId, voiceRhythms);
          }
        }
        if (best === incumbent) heard.set(place, best);
      }
    }
    if (best === before) break;
  }
  return best;
}

function rhythmAlternatives(piece, voiceId, measure, observed, limit) {
  if (!limit || observed.rest || measure === 0 || measure === piece.measures - 1) return [];
  const key = rhythmKey(observed);
  return floridRhythmsForMeasure(piece, voiceId, measure)
    .filter(rhythm => rhythm.tieIn === observed.tieIn && rhythm.tieOut === observed.tieOut && rhythmKey(rhythm) !== key)
    .sort((a, b) => Math.abs(a.lengths.length - observed.lengths.length) - Math.abs(b.lengths.length - observed.lengths.length))
    .slice(0, limit);
}

function keepsRhythmicVariety(candidate, incumbent) {
  return candidate.patternCount >= incumbent.patternCount && candidate.quavers >= incumbent.quavers
    && (!incumbent.dotted || candidate.dotted > 0) && (!incumbent.ties || candidate.ties > 0);
}

function measureVoicing(piece) {
  const { activeVoiceIds, voices } = piece;
  const bassId = activeVoiceIds.at(-1);
  let bass = 0;
  let crossings = 0;
  let seconds = 0;
  for (const [index, upperId] of activeVoiceIds.entries()) {
    for (const lowerId of activeVoiceIds.slice(index + 1)) {
      const upper = voices[upperId].atStep;
      const lower = voices[lowerId].atStep;
      for (let step = 0; step < piece.totalSteps; step++) {
        if (!upper[step] || !lower[step]) continue;
        const interval = upper[step].pitch - lower[step].pitch;
        if (interval < 0) {
          crossings++;
          if (lowerId === bassId) bass++;
        }
        if (Math.abs(interval) === 1) seconds++;
      }
    }
  }
  return { bass, crossings, seconds };
}

function lexBetter(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] < b[i];
  }
  return false;
}

function voiceLeadingCosts({ piece, validation, music }) {
  const { bass, crossings, seconds } = measureVoicing(piece);
  return [validation.yellowCount, validation.yellowCost, bass, crossings - bass, validation.greenCost * GREEN_COST_WEIGHT + music, seconds];
}

function rebuild(piece, voiceId, notes, harmonies = piece.harmonies) {
  if (harmonies === piece.harmonies) {
    return voiceId != null ? replaceVoiceInPiece(piece, voiceId, notes) : piece;
  }
  return replaceVoicesInPiece(piece, voiceId != null ? { [voiceId]: notes } : null, harmonies);
}

// A rejected foundation may have a bad pitch even before an SP5 voice sounds.
// Retain the rhythm of the original species and repair only the notes involved.
function repairAccompaniment(incumbent) {
  let best = incumbent;
  for (let pass = 0; pass < 3 && best.validation.redCount > 0; pass++) {
    const piece = best.piece;
    const targets = new Map();
    for (const issue of best.validation.violations) {
      if (issue.severity !== 'red' || issue.step == null) continue;
      for (const id of issue.voices) {
        const voice = piece.voices[id];
        if (voice.role === 'cantus' || voice.role === 'melody' || voice.role === 'sp5') continue;
        const atIssue = voice.atStep[issue.step] ?? voice.atStep[issue.step - 1];
        if (!atIssue) continue;
        for (const offset of [0, -1, 1]) {
          const index = atIssue.noteIndex + offset;
          if (voice.notes[index]) targets.set(`${id}:${index}`, { id, index });
        }
      }
    }
    const nearby = [...targets.values()].slice(0, 15);
    const choices = nearby.map(({ id, index }) => {
      const note = piece.voices[id].notes[index];
      const harmony = piece.harmonyAtStep[note.startStep];
      const pitches = getAllScalePitchesInRange(id, piece.keyCtx, piece.vocalRanges || VOCAL_RANGES)
        .filter(pitch => pitch !== note.pitch && Number.isFinite(voicePlacementCost(piece, id, pitch, note.startStep, note.endStep)))
        .map(pitch => ({ pitch, cost: Math.abs(pitch - note.pitch) + (isChordTonePitch(pitch, harmony) ? 0 : 4) }))
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 9)
        .map(option => option.pitch);
      return { id, index, pitches };
    });

    let repaired = best;
    const assess = (choice, pitch, next = null, nextPitch = null) => {
      const notes = piece.voices[choice.id].notes.map((note, index) => {
        if (index === choice.index) return { ...note, pitch };
        if (index === next?.index) return { ...note, pitch: nextPitch };
        return note;
      });
      const candidate = evaluate(rebuild(piece, choice.id, notes), incumbent.dissonance, repaired);
      if (candidate && candidate.validation.redCount < best.validation.redCount && better(candidate, repaired)) repaired = candidate;
    };
    for (const choice of choices) {
      for (const pitch of choice.pitches) assess(choice, pitch);
    }
    if (repaired === best) {
      // When a preparation and its resolution both need a new pitch, try them together.
      for (const choice of choices) {
        const next = choices.find(option => option.id === choice.id && option.index === choice.index + 1);
        if (!next) continue;
        for (const pitch of choice.pitches.slice(0, 5)) {
          for (const nextPitch of next.pitches.slice(0, 5)) {
            if (pitch !== nextPitch) assess(choice, pitch, next, nextPitch);
          }
        }
      }
    }
    if (repaired === best) break;
    best = repaired;
  }
  return best;
}

async function repairYellowsInSpeciesFive(incumbent, options, shouldCancel) {
  let best = incumbent;
  const deadline = Date.now() + (options.effort === 'deep' ? 1800 : 900);
  const meterId = best.piece.meter || '4/4';
  const barSteps = barStepsFor(meterId, QUARTER);
  const maxStyle = best.validation.styleExceptions?.length ?? 0;
  const allowHalfBars = best.piece.harmonicRhythm === 'half-bars';

  const accepts = (cand, ref) => cand?.validation.redCount === 0
    && (allowHalfBars || (cand.validation.styleExceptions?.length ?? 0) <= maxStyle)
    && cand.rhythmWarnings <= ref.rhythmWarnings
    && better(cand, ref);

  for (let pass = 0; pass < 2 && best.validation.yellowCount > 0 && Date.now() < deadline; pass++) {
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    await yieldSearch();
    const piece = best.piece;
    const targets = new Map();
    const pairTargets = [];

    for (const issue of best.validation.violations) {
      if (issue.severity !== 'yellow') continue;
      const stepHint = issue.step ?? (issue.measure ? (issue.measure - 1) * barSteps : 0);
      const vTargets = [];
      for (const id of issue.voices || []) {
        const voice = piece.voices[id];
        if (!voice || voice.role === 'cantus' || voice.role === 'melody') continue;
        const atIssue = voice.atStep[stepHint] ?? voice.atStep[Math.max(0, stepHint - 1)];
        if (!atIssue) continue;
        vTargets.push({ id, index: atIssue.noteIndex });
        for (const offset of [0, -1, 1]) {
          const index = atIssue.noteIndex + offset;
          if (voice.notes[index]) targets.set(`${id}:${index}`, { id, index });
        }
      }
      if (vTargets.length === 2) pairTargets.push(vTargets);
    }

    const buildChoices = (list, limit) => list.map(({ id, index }) => {
      const note = piece.voices[id].notes[index];
      const harmony = piece.harmonyAtStep[note.startStep];
      const pitches = getAllScalePitchesInRange(id, piece.keyCtx, piece.vocalRanges || VOCAL_RANGES)
        .filter(pitch => pitch !== note.pitch && Number.isFinite(voicePlacementCost(piece, id, pitch, note.startStep, note.endStep, true)))
        .map(pitch => ({ pitch, cost: Math.abs(pitch - note.pitch) + (isChordTonePitch(pitch, harmony) ? 0 : 4) }))
        .sort((a, b) => a.cost - b.cost)
        .slice(0, limit)
        .map(option => option.pitch);
      return { id, index, pitches };
    }).filter(choice => choice.pitches.length > 0);

    let repaired = best;
    const choices = buildChoices([...targets.values()].slice(0, 16), 8);
    for (const choice of choices) {
      if (Date.now() > deadline) break;
      for (const pitch of choice.pitches) {
        const notes = piece.voices[choice.id].notes.map((note, idx) => idx === choice.index ? { ...note, pitch } : note);
        const cand = evaluate(rebuild(piece, choice.id, notes), incumbent.dissonance, repaired);
        if (accepts(cand, repaired)) repaired = cand;
      }
    }

    if (repaired === best && pairTargets.length > 0) {
      const byKey = new Map(choices.map(c => [`${c.id}:${c.index}`, c]));
      for (const [a, b] of pairTargets.slice(0, 6)) {
        if (Date.now() > deadline) break;
        const ca = byKey.get(`${a.id}:${a.index}`);
        const cb = byKey.get(`${b.id}:${b.index}`);
        if (!ca || !cb) continue;
        for (const pa of ca.pitches.slice(0, 4)) {
          for (const pb of cb.pitches.slice(0, 4)) {
            const voices = { ...piece.voices };
            voices[ca.id] = { role: piece.voices[ca.id].role, notes: piece.voices[ca.id].notes.map((n, i) => i === ca.index ? { ...n, pitch: pa } : n) };
            voices[cb.id] = { role: piece.voices[cb.id].role, notes: piece.voices[cb.id].notes.map((n, i) => i === cb.index ? { ...n, pitch: pb } : n) };
            const candPiece = buildPiece({
              ...shortBars(piece), measures: piece.measures, keyCtx: piece.keyCtx, voices, harmonies: piece.harmonies,
              stepsPerQuarter: QUARTER, harmonicRhythm: piece.harmonicRhythm, meter: meterId, vocalRanges: piece.vocalRanges || null,
            });
            const cand = evaluate(candPiece, incumbent.dissonance, repaired);
            if (accepts(cand, repaired)) repaired = cand;
          }
        }
      }
    }

    if (repaired === best) break;
    best = repaired;
  }
  return best;
}

function searchPenultimateHarmony(incumbent) {
  let best = incumbent;
  const piece = best.piece;
  const barSteps = barStepsFor(piece.meter, QUARTER);
  const qPerBar = quartersPerMeasure(piece.meter);
  const idx = piece.harmonies.length - 2;
  const penultimate = piece.harmonies[idx];
  const cantus = piece.voices[piece.activeVoiceIds.find(id => ['cantus', 'melody'].includes(piece.voices[id].role))];
  if (!penultimate || !cantus || penultimate.endStep - penultimate.startStep !== barSteps) return best;
  const supplied = cantus.role === 'melody';
  const cantusPc = mod12(cantus.atStep[penultimate.startStep]?.pitch);
  const evaluateHarmony = supplied && createMelodyHarmonyEvaluator(cantus, piece.measures, QUARTER, piece.keyCtx, piece.activeVoiceIds.at(-1), piece.meter || '4/4');
  const previous = supplied && { key: 'previous', harmonies: piece.harmonies.filter(h =>
    h.startStep >= penultimate.startStep - barSteps && h.endStep <= penultimate.startStep) };
  const next = supplied && { key: 'final', harmonies: piece.harmonies.slice(idx + 1) };
  const firstChords = piece.keyCtx.chords.filter(chord => !chord.isSeventh && (supplied || chord.pcsSet.has(cantusPc))
    && chord.label !== penultimate.chord.label);
  const penOffsets = qPerBar === 3 ? [2 * QUARTER, QUARTER] : [HALF, 3 * QUARTER];
  for (const offset of penOffsets) {
    const split = penultimate.startStep + offset;
    for (const chord of firstChords) {
      const current = [{ startStep: penultimate.startStep, endStep: split, chord }, { ...penultimate, startStep: split }];
      if (supplied && evaluateHarmony(piece.measures - 2, previous, { key: `${offset}:${chord.id}`, harmonies: current }, next).cost >= 10000) continue;
      const harmonies = [
        ...piece.harmonies.slice(0, idx),
        ...current,
        ...piece.harmonies.slice(idx + 1),
      ].map(harmony => ({ ...harmony }));
      const candidate = evaluate(rebuild(piece, null, null, harmonies), incumbent.dissonance, best);
      if (better(candidate, best)) best = candidate;
    }
  }
  return best;
}

function generateReplacements(piece, voiceId, measure, rhythm, limit, preferClearVoicing = false) {
  const bounds = timeBounds(piece);
  const barSteps = barStepsFor(piece.meter, QUARTER);
  const qPerBar = quartersPerMeasure(piece.meter);
  const start = measure * barSteps;
  const end = measure === piece.measures - 1 && piece.finalSteps ? start + piece.finalSteps : start + barSteps;
  const rhythmEnd = rhythm.rest + rhythm.lengths.reduce((sum, len) => sum + len, 0);
  if ((!measure && rhythm.rest < bounds.start) || rhythmEnd !== (end - start)) return [];
  const { keyCtx, voices } = piece;
  const track = voices[voiceId];
  const prefix = track.notes.filter(note => note.startStep < start);
  const suffix = track.notes.filter(note => note.endStep > end);
  if (prefix.at(-1)?.endStep > start) {
    const note = prefix.at(-1);
    prefix[prefix.length - 1] = { pitch: note.pitch, startStep: note.startStep, endStep: start, durationSteps: start - note.startStep };
  }
  if (suffix[0]?.startStep < end) {
    const note = suffix[0];
    suffix[0] = { pitch: note.pitch, startStep: end, endStep: note.endStep, durationSteps: note.endStep - end };
  }
  const before = prefix.at(-1);
  const after = suffix[0];
  const minTieIn = qPerBar === 3 ? QUARTER : HALF;
  if (rhythm.tieIn && (!before || before.endStep !== start || before.durationSteps < minTieIn || before.crossesBarline)) return [];
  if (rhythm.tieOut && (!after || after.startStep !== end || ![QUARTER, HALF].includes(after.durationSteps))) return [];

  const barHarmony = piece.harmonyAtStep[start]?.chord;
  let scale = getAllScalePitchesInRange(voiceId, keyCtx, piece.vocalRanges || VOCAL_RANGES);
  if (keyCtx.musicaFicta && barHarmony?.isMusicaFicta) {
    const pcs = new Set(keyCtx.allowedPcs);
    if (barHarmony.usesFictaLeadingTone && keyCtx.fictaRaised7Pc != null) {
      pcs.delete(keyCtx.natural7Pc);
      pcs.add(keyCtx.fictaRaised7Pc);
    }
    if (barHarmony.isPicardy && keyCtx.fictaPicardyPc != null && measure === piece.measures - 1) {
      pcs.delete(keyCtx.baseScalePcs[2]);
      pcs.add(keyCtx.fictaPicardyPc);
    }
    scale = getPitchesInRangeForPcs(voiceId, pcs, piece.vocalRanges || VOCAL_RANGES);
  }
  let step = start + rhythm.rest;
  let beam = [{ notes: [], cost: 0 }];
  for (const [index, durationSteps] of rhythm.lengths.entries()) {
    const first = index === 0;
    const last = index === rhythm.lengths.length - 1;
    const held = first && rhythm.tieIn;
    const bindsNext = last && rhythm.tieOut;
    const pitches = held ? [before.pitch] : (bindsNext ? [after.pitch] : scale);
    const reference = track.atStep[step]?.pitch ?? track.notes[0].pitch;
    const harmony = piece.harmonyAtStep[step];
    const atEntry = !before && first;
    const isHeldSus = held && !isChordTonePitch(before.pitch, harmony);
    const resolvesSus = index === 1 && rhythm.tieIn && !isChordTonePitch(before.pitch, piece.harmonyAtStep[start]);
    const allowed = [];
    for (const pitch of pitches) {
      if (atEntry && !isChordTonePitch(pitch, harmony)) continue;
      const placement = voicePlacementCost(piece, voiceId, pitch, step, step + durationSteps, preferClearVoicing, isHeldSus, resolvesSus);
      if (Number.isFinite(placement)) allowed.push({ pitch, placement });
    }
    const isInnerSp5 = piece.activeVoiceIds.length >= 3
      && voiceId !== piece.activeVoiceIds[0] && voiceId !== piece.activeVoiceIds.at(-1);
    const nextBeam = [];
    for (const state of beam) {
      const prev = state.notes.at(-1) ?? before;
      const prevPrev = state.notes.length >= 2 ? state.notes.at(-2) : (state.notes.length === 1 ? before : prefix.at(-2));
      for (const { pitch, placement } of allowed) {
        const isRepeat = !held && prev?.pitch === pitch;
        if (isRepeat) {
          if (!isInnerSp5 || prevPrev?.pitch === pitch) continue; // R31_REPEAT_RED.voice YELLOW in >=3v inner voices (no 3x!)
        }
        if (last && after && !bindsNext && after.pitch === pitch && (!isInnerSp5 || prev?.pitch === pitch)) continue;
        // R67_VERT_DISS.harsh_m2: forbid leaping into a tight minor 2nd (1st) against an NCT!
        if (!held && prev && Math.abs(pitch - prev.pitch) >= 3 && piece.activeVoiceIds.length >= 3) {
          const nctMapSp5 = getPieceNctMap(piece);
          const selfIsCTHere = isChordTonePitch(pitch, harmony);
          let badM2Leap = false;
          for (const oId of piece.activeVoiceIds) {
            if (oId === voiceId) continue;
            const ost = voices[oId].atStep[step];
            if (!ost || Math.abs(pitch - ost.pitch) !== 1) continue;
            const oNct = nctMapSp5.get(oId)?.[ost.noteIndex];
            const oIsCT = isChordToneAtStep(oNct, step);
            const oSus = oNct?.type === 'suspension' && oNct.isDissonantSuspension && step >= oNct.susStep;
            if (!oSus && (selfIsCTHere !== oIsCT)) { badM2Leap = true; break; }
          }
          if (badM2Leap) continue;
        }
        const prevStepOffset = prev ? (prev.startStep % barSteps) : -1;
        const prevStrongQuarter = prev != null && prev.durationSteps === QUARTER && (qPerBar === 4 ? (prevStepOffset === 0 || prevStepOffset === HALF) : prevStepOffset === 0);
        const currStrongQuarter = durationSteps === QUARTER && (qPerBar === 4 ? ((step % barSteps) === 0 || (step % barSteps) === HALF) : (step % barSteps) === 0);
        const motion = !held && prev ? (isRepeat ? 32 : motionCost(prev.pitch, pitch, prev.durationSteps, durationSteps, keyCtx, prevPrev?.pitch ?? null, prevStrongQuarter)) : 0;
        const approach = last && after && !bindsNext ? (after.pitch === pitch ? 32 : motionCost(pitch, after.pitch, durationSteps, after.durationSteps, keyCtx, prev?.pitch ?? null, currStrongQuarter)) : 0;
        const outsideChord = !isChordTonePitch(pitch, harmony);
        let chordCost = outsideChord ? (step === harmony?.startStep && !held ? 8 : 2) : 0;
        // Y66_HALF_NEIGHBOR: discourage half-note neighbor tones in SP5 as well
        if (!held && prev && prev.durationSteps >= HALF && !isChordTonePitch(prev.pitch, piece.harmonyAtStep[prev.startStep])
          && prevPrev && prevPrev.pitch === pitch) {
          chordCost += 85;
        }
        if (outsideChord && !held && durationSteps >= HALF && last && after && !bindsNext && prev?.pitch === after.pitch) {
          chordCost += 85;
        }
        // In 2-voice counterpoint, discourage consecutive weak-beat dissonances and octave-anchor neighbors
        if (piece.activeVoiceIds.length === 2 && !held && prev) {
          const otherId2v = piece.activeVoiceIds[0] === voiceId ? piece.activeVoiceIds[1] : piece.activeVoiceIds[0];
          const oCurr = voices[otherId2v].atStep[step];
          const oPrev = voices[otherId2v].atStep[prev.startStep];
          if (oCurr && oPrev) {
            const curSm = mod12(Math.abs(pitch - oCurr.pitch));
            const prevSm = mod12(Math.abs(prev.pitch - oPrev.pitch));
            const isDiss2v = sm => sm === 1 || sm === 2 || sm === 5 || sm === 6 || sm === 10 || sm === 11;
            if (isDiss2v(curSm) && isDiss2v(prevSm)) chordCost += 95;
            if (isDiss2v(prevSm) && prevPrev && prevPrev.pitch === pitch && (mod12(Math.abs(pitch - oCurr.pitch)) === 0 || mod12(Math.abs(pitch - oCurr.pitch)) === 7)) {
              chordCost += 65;
            }
          }
        }
        nextBeam.push({
          notes: [...state.notes, { pitch, startStep: step, durationSteps }],
          cost: state.cost + motion + approach + Math.abs(reference - pitch) * 0.6 + chordCost + placement,
        });
      }
    }
    if (!nextBeam.length) return [];
    nextBeam.sort((a, b) => a.cost - b.cost);
    const pitchCounts = new Map();
    beam = nextBeam.filter(state => {
      const pitch = state.notes.at(-1).pitch;
      const count = pitchCounts.get(pitch) ?? 0;
      pitchCounts.set(pitch, count + 1);
      return count < 3;
    }).slice(0, limit);
    step += durationSteps;
  }

  return beam.map(({ notes }) => {
    const head = rhythm.tieIn ? prefix.slice(0, -1) : prefix;
    const tail = rhythm.tieOut ? suffix.slice(1) : suffix;
    if (rhythm.tieIn) {
      notes[0] = { ...notes[0], startStep: before.startStep, durationSteps: before.durationSteps + notes[0].durationSteps };
    }
    if (rhythm.tieOut) {
      const last = notes.at(-1);
      notes[notes.length - 1] = { ...last, durationSteps: last.durationSteps + after.durationSteps };
    }
    return [...head, ...notes, ...tail];
  });
}

function motionCost(from, to, previousDuration, duration, keyCtx, prevFrom = null, fromStrongQuarter = false) {
  const interval = analyzeInterval(from, to, keyCtx);
  const distance = Math.abs(interval.semiSigned);
  if (interval.isAugOrDim || distance > 12) return 100;
  const quaverLeap = (previousDuration === 1 || duration === 1) && interval.genericInterval !== 2;
  // Jeppesen high-note, quarter-note upward leap & anti-arpeggio laws
  const prevMove = prevFrom != null ? (from - prevFrom) : 0;
  const move = to - from;
  const highNotePenalty = prevFrom != null && prevMove > 4 && (to > from || (from - to) > 4) ? 8 : 0;
  const jeppesenUpLeap = fromStrongQuarter && move >= 3 ? (move >= 5 ? 16 : 11) : 0;
  const stepThenLeapUp = previousDuration === QUARTER && prevMove > 0 && prevMove <= 2 && move >= 4 ? 10 : 0;
  const brokenTriadLeap = prevFrom != null && Math.abs(prevMove) >= 3 && distance >= 3 && Math.sign(prevMove) === Math.sign(move) ? 14 : 0;
  return (quaverLeap ? 65 : 0) + highNotePenalty + jeppesenUpLeap + stepThenLeapUp + brokenTriadLeap + (distance > 4 ? distance * 2 : distance * 0.5);
}

function voicePlacementCost(piece, voiceId, pitch, start, end, preferClearVoicing = false, isHeldSus = false, resolvesSus = false) {
  const { activeVoiceIds, voices, measures } = piece;
  const barSteps = barStepsFor(piece.meter, QUARTER);
  const qPerBar = quartersPerMeasure(piece.meter);
  const index = activeVoiceIds.indexOf(voiceId);
  const nctMap = getPieceNctMap(piece);
  const dur = end - start;
  let cost = 0;

  for (let step = start; step < end; step++) {
    const outerBar = step < barSteps || step >= (measures - 1) * barSteps;
    const stepOff = step % barSteps;
    const isBeat1 = stepOff === 0;
    const isBeat3 = qPerBar === 4 && stepOff === HALF;
    const weakBeat = qPerBar === 4 ? (stepOff % HALF !== 0) : (stepOff !== 0);
    const harmony = piece.harmonyAtStep[step];
    const pitchIsCT = isChordTonePitch(pitch, harmony);
    const pitchIsNonSusNct = !pitchIsCT && !isHeldSus;
    const isCheckStep = step === start || isBeat1 || isBeat3;

    let lowestPitch = pitch;
    for (let o = 0; o < activeVoiceIds.length; o++) {
      if (o === index) continue;
      const ost = voices[activeVoiceIds[o]].atStep[step];
      if (ost && ost.pitch < lowestPitch) lowestPitch = ost.pitch;
    }
    const selfIsBass = pitch === lowestPitch;

    let otherNonSusNctCount = 0;
    let otherActiveSusCount = 0;
    let otherCtCount = 0;
    let selfBassConsWithCt = 0;
    let selfBassDissCount = 0;
    let selfBassHarsh = false;
    let selfNctDissCount = 0;
    let selfNctHasHarsh = false;
    let selfNctHasSevere = false;
    let hasThirdAtBeat3 = pitchIsCT && harmony?.chord && mod12(pitch) === harmony.chord.thirdPc;

    for (let otherIndex = 0; otherIndex < activeVoiceIds.length; otherIndex++) {
      if (otherIndex === index) continue;
      const otherId = activeVoiceIds[otherIndex];
      const other = voices[otherId].atStep[step];
      if (!other) continue;
      const isOuterPair = Math.min(index, otherIndex) === 0 && Math.max(index, otherIndex) === activeVoiceIds.length - 1;
      const innerAdjUniOk = activeVoiceIds.length >= 3 && Math.abs(index - otherIndex) === 1 && !isOuterPair;
      if (pitch === other.pitch && isBeat1 && !outerBar && !innerAdjUniOk) return Infinity;
      const crossed = index < otherIndex ? pitch < other.pitch : pitch > other.pitch;
      if (crossed && (outerBar || activeVoiceIds.length === 2 || Math.abs(index - otherIndex) !== 1)) return Infinity;
      if (preferClearVoicing && pitch === other.pitch && isBeat1 && !outerBar) cost += 24;
      if (preferClearVoicing && crossed) cost += Math.max(index, otherIndex) === activeVoiceIds.length - 1 ? 18 : 6;
      if (preferClearVoicing && Math.abs(pitch - other.pitch) === 1) cost += 12;

      const loP = Math.min(pitch, other.pitch);
      const hiP = Math.max(pitch, other.pitch);
      const rawDist = hiP - loP;
      const semiMod = mod12(rawDist);
      if (loP < 52 && rawDist <= 6 && (step === start || isBeat1)) {
        cost += lowerIntervalMaskingCost(loP, hiP, isBeat1) * 0.15;
      }

      const oLabels = nctMap.get(otherId);
      const oNct = oLabels?.[other.noteIndex];
      const oIsCT = isChordToneAtStep(oNct, step);
      const oActiveSus = oNct?.type === 'suspension' && oNct.isDissonantSuspension && step >= oNct.susStep;
      const oIsNonSusNct = !oIsCT && !oActiveSus;
      const involvesBass = loP === lowestPitch;
      const isDiss = semiMod === 1 || semiMod === 2 || semiMod === 6 || semiMod === 10 || semiMod === 11 || (semiMod === 5 && involvesBass);

      if (oIsCT) {
        otherCtCount++;
        if (isBeat3 && harmony?.chord && mod12(other.pitch) === harmony.chord.thirdPc) hasThirdAtBeat3 = true;
      } else if (oActiveSus) {
        otherActiveSusCount++;
      } else {
        otherNonSusNctCount++;
      }

      // §64 [RED] Disturbed suspension resolution (both directions)
      if (pitchIsNonSusNct && isDiss && other.isOnset && other.noteIndex > 0) {
        const prevONct = oLabels?.[other.noteIndex - 1];
        if (prevONct?.type === 'suspension' && prevONct.isDissonantSuspension && prevONct.resSpanIndex === other.noteIndex) {
          return Infinity;
        }
      }
      if (resolvesSus && step === start && oIsNonSusNct && isDiss) {
        return Infinity;
      }

      // §52 [RED] Doubled non-chord tone & §67 [RED] Bass NCT tritone
      if (pitchIsNonSusNct && oIsNonSusNct) {
        if (semiMod === 0 && (!weakBeat || rawDist === 0 || selfIsBass || other.pitch === lowestPitch || oNct?.type !== 'passing')) {
          return Infinity;
        }
        if (semiMod === 6 && involvesBass) return Infinity;
      }

      // §67 [RED] R67_VERT_DISS.harsh_m2: half-note m2/m9 or Bass m9 against chord tone
      if (activeVoiceIds.length >= 3 && pitchIsNonSusNct && oIsCT && (rawDist === 1 || rawDist === 13)) {
        const overlap = Math.min(end, other.span.endStep) - step;
        if (overlap >= HALF || (rawDist === 13 && involvesBass)) return Infinity;
      }
      if (activeVoiceIds.length >= 3 && pitchIsCT && oIsNonSusNct && rawDist === 13 && selfIsBass && step === start) {
        return Infinity;
      }

      if (isCheckStep || other.isOnset) {
        if (activeVoiceIds.length === 2 && !isHeldSus && !oActiveSus) {
          const overlap2v = Math.min(end, other.span.endStep) - step;
          const long2v = overlap2v >= QUARTER;
          const bothAttack2v = step === start && other.isOnset;
          if (isDiss) {
            if (rawDist === 1 || rawDist === 13) cost += long2v ? 160 : 120;
            else if (semiMod === 11) cost += long2v ? 145 : 105;
            else if (semiMod === 6) cost += long2v ? 135 : 95;
            else if (semiMod === 5) cost += long2v ? 75 : 48;
            else if (rawDist === 2) cost += long2v ? 75 : 48;
            else if (semiMod === 2 || semiMod === 10) cost += long2v ? 48 : 26;
            if (bothAttack2v && (pitchIsNonSusNct || oIsNonSusNct)) cost += 80;
            if (pitchIsNonSusNct && selfIsBass && dur >= HALF) cost += 65;
            if (pitchIsNonSusNct && oIsNonSusNct) cost += 65;
          } else if (!outerBar && !(piece.pickupSteps && step < 2 * barSteps)) {
            if (semiMod === 3 || semiMod === 4 || semiMod === 8 || semiMod === 9) cost -= isBeat1 ? 14 : 5;
            else if (semiMod === 0) cost += isBeat1 ? 35 : 14;
          }
        } else if (pitchIsNonSusNct && oIsNonSusNct && isDiss) {
          selfNctDissCount++;
          if (rawDist <= 2 || rawDist === 13 || semiMod === 11 || (semiMod === 6 && involvesBass)) selfNctHasHarsh = true;
          if (rawDist === 1 || rawDist === 13 || semiMod === 11 || (semiMod === 6 && involvesBass)) selfNctHasSevere = true;
          cost += (rawDist <= 2 || semiMod === 1 || semiMod === 11 || semiMod === 6) ? 65 : 35;
        } else if (pitchIsNonSusNct && oIsCT) {
          if (isDiss) {
            selfNctDissCount++;
            if (rawDist <= 2 || rawDist === 13 || semiMod === 11 || (semiMod === 6 && involvesBass)) selfNctHasHarsh = true;
            if (rawDist === 1 || rawDist === 13 || semiMod === 11 || (semiMod === 6 && involvesBass)) selfNctHasSevere = true;
            if (rawDist === 1 || rawDist === 13) cost += 75;
            else if (semiMod === 11) cost += involvesBass ? 50 : 30;
            else if (semiMod === 6) cost += involvesBass ? 55 : 28;
            else if (rawDist === 2) cost += 26;
          }
          if (selfIsBass) {
            if (isDiss) {
              selfBassDissCount++;
              if (rawDist === 1 || rawDist === 13 || semiMod === 11) selfBassHarsh = true;
            } else {
              selfBassConsWithCt++;
            }
          }
        } else if (pitchIsNonSusNct && selfIsBass && isDiss) {
          selfBassDissCount++;
        }
      }
    }

    if (isCheckStep) {
      if (pitchIsNonSusNct && otherNonSusNctCount >= 1) {
        if (activeVoiceIds.length >= 3 && selfNctHasSevere) return Infinity; // R67_VERT_DISS.cluster [RED]
        if (isBeat3) cost += 95;
        else if (selfNctHasHarsh || selfNctDissCount >= 2) cost += 75;
      }
      if (pitchIsNonSusNct && selfIsBass && activeVoiceIds.length >= 3) {
        if ((otherCtCount >= 2 && selfBassConsWithCt === 0) || (dur >= HALF && selfBassHarsh)) return Infinity; // R67_VERT_DISS.bass_nct [RED]
        if (selfBassHarsh || (dur >= HALF && selfBassDissCount >= 2)) {
          cost += 95;
        }
      }
      if (isHeldSus && otherActiveSusCount >= 1) cost += 55;
      if (isBeat3 && !outerBar && activeVoiceIds.length >= 3 && pitchIsCT && otherNonSusNctCount === 0 && otherActiveSusCount === 0 && !hasThirdAtBeat3) {
        cost += 45;
      }
    }
  }
  return cost;
}
