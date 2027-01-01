/**
 * STAGE 2b to STAGE 4: Coupled Florid Measure Solver + 3-Tier Never-Fail Cascade + Multi-Pass LNS Polisher + Rewriting
 *
 * Orchestrates:
 *  1. Cantus Firmus fitting & KeyContext detection/override
 *  2. 3-Tier Escalation Cascade (GUARANTEED NEVER TO ABORT on any valid >=3-note CF!):
 *       - Tier 0 ('strict'):      Strict 0-red search, clean uncrossed voices, functional harmony
 *       - Tier 1 ('expanded'):    Still 0-red; unlocks legal adjacent crossing (§50 exc.1), proactive SP4 break (§17), wider search
 *       - Tier 2 ('best_effort'): Graceful minimum-penalty fallback if strict rules are mathematically unsatisfiable for input
 *  3. Stage 2: Coupled Measure-Level Florid Search for SP2 & SP3 voices with cross-barline anti-zigzag & pruning
 *  4. Stage 3: Multi-Pass Large Neighborhood Search (1-bar, 2-bar, coupled 2-voice, and full-piece Musicality Fine-Tuning)
 *              evaluated strictly by the FROZEN Artinfuser Validator (`validatePiece`) + `computeMusicalityPenalty`.
 *  5. Stage 4: All voices are written anew at the same time, without any warning (rewrite.js, writer.js). These settings and
 *              those of the earlier stages are heard through as a whole (refine.js), and the best sounding one wins.
 *              Where a warning is still left after that, the writer sets out once more with patience, and in the end it
 *              looks for the setting with the fewest warnings.
 */
import { PREVIEW_INTERVAL_MS } from './preview.js';
import { VOCAL_RANGES, VOICE_IDS, getVoiceRegister, isAdjacentUpperPair, isHigherVoice } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure, resolveMeter } from '../theory/meter.js';
import { buildKeyContext, detectKey, mod12, analyzeInterval, diatonicPos, getIntervalLookup, expectedTritoneResolutionPcs } from '../theory/key.js';
import { buildPiece, fitCantusToVoiceRange, normalizeFixedMelody, replaceVoiceInPiece, replaceVoicesInPiece } from '../theory/score.js';
import { validatePiece } from './judge.js';
import { canDelaySp3Opening, computeEntrySteps, getPitchesInRangeWithFallback, openingHighNoteCost } from './entryPlan.js';
import { solveStructuralSkeletons } from './skeleton.js';
import { generateVoiceMeasureFigures, generateEmergencyFallbackFigures } from './figures.js';
import { evaluateProfile, normalizeProfile } from '../validator/ruleProfile.js';
import { cadenceLeadingToneCost, computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';
import { lowerIntervalMaskingCost } from './texture.js';
import { EAR, earCost, roughMoments } from './ear.js';
import { dissonantInterval } from '../theory/dissonance.js';
import { runFloridFoundationTask, solveSpeciesFive, varyFloridOrder } from './speciesFive.js';
import { repairScore } from './repair.js';
import { canRefine, refineFinalists, surpasses } from './refine.js';
import { wantsRewriting, writeClean } from './rewrite.js';
import { chooseVariants, improvesDissonance, motifReply } from './variants.js';
import { profileRank, searchWithProfile } from './profileSearch.js';
import { solveFixedMelody } from './fixedMelody.js';
import { shapeEntries } from './imitation.js';

const SEARCH_PROFILES = {
  fast: { skeletons: 9, structureWidth: 175, floridWidth: 60, validateTopK: 25, probeWidth: 0, deepCount: 0 },
  standard: { skeletons: 24, structureWidth: 260, floridWidth: 110, validateTopK: 45, probeWidth: 24, deepCount: 6 },
  thorough: { skeletons: 32, structureWidth: 340, floridWidth: 120, validateTopK: 60, probeWidth: 28, deepCount: 8 },
  deep: { skeletons: 40, structureWidth: 380, floridWidth: 140, validateTopK: 60, probeWidth: 28, deepCount: 8 },
};

/**
 * Strict lexicographic comparison of two complete candidates:
 *   Priority 1: `redCount` (0 red is sacred!)
 *   Priority 2: `yellowCost`
 *   Priority 3: `greenCost * 14 + musicalityPenalty` (prioritizes reducing Artinfuser Green errors while preserving vocal beauty)
 */
export function isBetterResult(candVal, bestVal, candMusic = 0, bestMusic = 0) {
  if (!bestVal) return true;
  return compareResultScores(candVal, bestVal, candMusic, bestMusic) < 0;
}

function compareResultScores(a, b, musicA, musicB) {
  return a.redCount - b.redCount || a.yellowCost - b.yellowCost
    || (a.greenCost - b.greenCost) * GREEN_COST_WEIGHT + musicA - musicB;
}

function compareCandidates(a, b) {
  return compareResultScores(a.validation, b.validation, a.music, b.music);
}

function makeFeedbackPenalty({ piece, validation }, allowYellowFeedback = true) {
  if (validation.redCount === 0 && (!allowYellowFeedback || validation.yellowCount === 0)) return null;
  const barSteps = piece.totalSteps / Math.max(1, piece.measures);
  const problemMeasures = new Map();
  const record = (m, voicesList, stepHint, weight) => {
    if (m < 0 || m >= piece.measures) return;
    const harmony = piece.harmonies[m];
    if (!harmony) return;
    let problem = problemMeasures.get(m);
    if (!problem) {
      problem = { chordId: harmony.chord.id, chordWeight: 0, pitches: new Map() };
      problemMeasures.set(m, problem);
    }
    if (weight > problem.chordWeight) problem.chordWeight = weight;
    for (const id of voicesList) {
      const voice = piece.voices[id];
      if (!voice || voice.role === 'cantus') continue;
      // The structural pitch can differ from the actual pitch on a weak beat.
      const pitch = (voice.atStep[harmony.startStep] ?? (voice.role === 'sp4' ? voice.atStep[harmony.endStep - 1] : null) ?? voice.atStep[stepHint])?.pitch;
      if (pitch != null) {
        const prev = problem.pitches.get(id);
        if (!prev || weight > prev.weight) problem.pitches.set(id, { pitch, weight });
      }
    }
  };
  for (const violation of validation.violations) {
    if (violation.measure == null || (violation.severity !== 'red' && violation.severity !== 'yellow')) continue;
    const m = violation.measure - 1;
    record(m, violation.voices, violation.step, 1);
    if (m > 0 && ((violation.step != null && violation.step % barSteps === 0) || /^Y(?:26|50|44|17|59|53)_/.test(violation.code))) {
      record(m - 1, violation.voices, Math.max(0, (violation.step ?? 0) - 1), 0.6);
    }
  }
  if (problemMeasures.size === 0) return null;
  return (m, chordId, pitches) => {
    const problem = problemMeasures.get(m);
    if (!problem) return 0;
    let cost = chordId === problem.chordId ? Math.round(450 * problem.chordWeight) : 0;
    for (const [id, info] of problem.pitches) {
      if (pitches[id] === info.pitch) cost += Math.round(280 * info.weight);
    }
    return cost;
  };
}

const quickLook = { includeStrictNotes: false, skipDetails: true, collectViolations: false, dissonance: true };

/**
 * Warnings usually hang on the harmony. Names the setting whose warnings another harmony should avoid:
 * the refined one if it still has some, else the draft, when only a worse sound has freed it of them.
 */
function wantsOtherHarmony(draft, refined) {
  const now = validatePiece(refined, quickLook);
  if (now.yellowCount) return refined;
  const then = validatePiece(draft, quickLook);
  const sound = (piece, v) => v.greenCost * GREEN_COST_WEIGHT + computeMusicalityPenalty(piece, v);
  return then.yellowCount && sound(refined, now) > sound(draft, then) ? draft : null;
}

const hasYellowDissonance = v => v.violations.some(f => f.code === 'Y61_DISSONANCE' && f.severity === 'yellow');

async function refineDissonances(result, display, options, profile, progress) {
  const floridStarts = [];
  const alternative = await solvePass({
    ...options, floridStarts, onRepair: null, inVain: result.inVain,
    onProgress: info => progress(info, 97 + Math.round(info.percent / 50)),
  }, profile, true);
  let rival = null; // a second setting that is better in one thing and worse in another waits until the first is repaired
  if (improvesDissonance(result.piece, alternative.piece, profile)) {
    result = alternative;
    display = result.reference ?? result.validation;
  } else if (!Object.keys(profile).length) rival = alternative;

  // A complete second setting can lose on style even when the offending
  // passage itself is repairable. Try the winning score with the same judge.
  const consider = piece => {
    if (!improvesDissonance(result.piece, piece, profile)) return;
    // Protect the winner of the two existing searches. In particular, songs
    // exclude earCost from their normal score. Check even the quieter events
    // here, and keep any existing motif answer when exploring extra versions.
    const motif = motifReply(piece);
    if (!motif && motifReply(result.piece)) return;
    const next = validatePiece(piece, { dissonance: true });
    if (earCost(piece, next.nctMap) > earCost(result.piece, display.nctMap)) return;
    const isAttack = f => f.ruleId === 'Y61_DISSONANCE.attack' || f.ruleId === 'Y61_DISSONANCE.parallel';
    const previous = display.violations.filter(isAttack);
    if (next.violations.some(f => isAttack(f) && !previous.some(old => old.step === f.step &&
        old.voices.join() === f.voices.join()))) return;
    result.piece = piece;
    result.keyCtx = piece.keyCtx;
    result.motif = motif;
    display = next;
  };
  if (hasYellowDissonance(display)) {
    const local = await repairScore(result.piece, {
      reference: display, dissonance: true, profile: Object.keys(profile).length ? profile : null,
      manual: false, budget: 460, shouldCancel: options.shouldCancel, onPreview: options.onPreview,
    });
    if (local.changed) consider(local.piece);
  }
  if (hasYellowDissonance(display)) {
    for await (const piece of varyFloridOrder(floridStarts, options)) {
      consider(piece);
      if (!hasYellowDissonance(display)) break;
    }
  }

  // Under the standard rules the setting with fewer warnings wins, and between equals the better sounding one.
  if (rival && surpasses(rival.piece, result.piece, false)) {
    result = rival;
    display = validatePiece(result.piece, { dissonance: true });
  }

  // Even when the original survives, report the same findings the editor shows.
  result.validation = evaluateProfile(display, profile);
  result.musicalityPenalty = computeMusicalityPenalty(result.piece, display);
  if (Object.keys(profile).length) {
    result.reference = display;
    result.score = profileRank(result.validation, result.musicalityPenalty, result.piece.harmonicRhythm === 'half-bars');
  }
  result.dissonanceRetry = true;
  return result;
}

export async function solveCounterpoint(options, plannedEntries = null) {
  if (plannedEntries) return solveBase(options,plannedEntries);
  const started=Date.now();
  const profile=options.ruleProfile ? normalizeProfile(options.ruleProfile) : {};
  const dissonance=options.dissonance || Object.keys(profile).some(key => key.startsWith('Y61_'));
  let percent = 0;
  const progress = (info, next) => {
    percent = Math.max(percent, Math.min(99, next));
    options.onProgress?.({ ...info, percent, elapsedMs: Date.now() - started });
  };
  const looksAgain = options.effort === 'deep' && !dissonance && !options.foundation && !options.donor;
  const wishes = (options.imitation || options.allowInternalRests) && !options.foundation && !options.donor;
  if (wishes && options.imitation) {
    // All voices are written anew around their answers (imitation.js). Key, register and rhythms come from a quick setting.
    const quick = await solvePass({ ...options, effort: 'fast', looksAgain: false, onProgress: info => progress(info, info.percent * 0.4) }, profile, dissonance);
    progress({ phase: 'lns', message: 'Alle Stimmen setzen nacheinander mit der Melodie ein …' }, 41);
    const answered = await shapeEntries(quick, { ...options, onProgress: share => progress({ phase: 'lns', message: 'Alle Stimmen setzen nacheinander mit der Melodie ein …' }, 41 + Math.round(58 * share)) }, profile);
    if (!answered.entryReport.missing) {
      Object.assign(answered, { effort: options.effort ?? 'standard', elapsedMs: Date.now() - started });
      options.onProgress?.({ phase: 'done', percent: 100, message: 'Fertig', elapsedMs: answered.elapsedMs });
      return answered;
    }
  }
  let result = await solvePass({ ...options, looksAgain, onProgress: info => progress(info, info.percent) }, profile, dissonance);
  if (!result) return null; // only an `optional` foundation may fail
  // The editor also judges simultaneous attacks. Preserve the normal winner
  // unless a second search removes a visible warning without other losses.
  let asShown = dissonance;
  if (looksAgain && !result.validation.redCount && !result.piece.foundation) {
    const display = validatePiece(result.piece, { dissonance: true });
    if (hasYellowDissonance(display)) {
      asShown = true;
      if (Object.keys(profile).length || !canRefine(result.piece)) result = await refineDissonances(result, display, options, profile, progress);
      else result.musicalityPenalty = computeMusicalityPenalty(result.piece, display); // stage 4 has already listened for them
    }
  }
  if (!options.foundation) reportByText(result, profile, asShown);
  if (wishes) {
    result = await shapeEntries(result, { ...options, imitation: false }, profile);
    if (options.imitation) result.entryReport.missing = true;
  }
  result.effort = options.effort ?? 'standard';
  result.elapsedMs=Date.now()-started;
  options.onProgress?.({phase:'done',percent:100,message:'Fertig',elapsedMs:result.elapsedMs});
  return result;
}

/** The searches are sparing (judge.js). What the user gets to see follows the rule text. */
function reportByText(result, profile, dissonance) {
  const reference = validatePiece(result.piece, { dissonance, sparing: false });
  result.validation = evaluateProfile(reference, profile);
  if (!Object.keys(profile).length) return;
  result.reference = reference;
  result.score = profileRank(result.validation, result.musicalityPenalty, result.piece.harmonicRhythm === 'half-bars');
}

async function solvePass(options, profile, dissonance) {
  const custom=Object.keys(profile).length>0;
  const finalists = [];
  const explore = !options.foundation && !options.donor;
  const heardAgain = explore && !custom && !options.fixedMelody && options.cantusPitches?.length >= 4;
  // Species 5 and voices in the rhythm of the cantus have a search of their own, without `learnFrom`.
  const ownSearch = Object.values(options.voiceRoles).some(role => role === 'sp5' || role === 'iso');
  const input={...options, dissonance, finalists: explore ? finalists : null, heardAgain: heardAgain || Boolean(options.foundation && options.heardAgain),
    onProgress:info=>{if(info.phase!=='done') options.onProgress?.(heardAgain ? {...info, percent:Math.round(info.percent*0.6)} : info);}};
  const result=custom ? await searchWithProfile(input, solveBase) : await solveBase(input);
  if (!result) return null;
  if (explore) finalists.push(result.piece);
  const polished=await repairScore(result.piece,{
    dissonance,
    reference:result.reference??result.validation,profile:custom?profile:null,
    manual:false,budget:({fast:110,standard:210,thorough:310,deep:460})[options.effort]??120,
    shouldCancel:options.shouldCancel, onPreview:options.onPreview,
  });
  options.onRepair?.(polished);
  if (polished.changed) {
    result.piece=polished.piece;
    result.validation=polished.validation;
    if (custom) result.reference=polished.reference;
    result.musicalityPenalty=polished.music;
    if (!result.validation.redCount && result.fallbackTier==='best_effort') result.fallbackTier='expanded';
  }
  let sparing = true; // whether the freedoms of SPARED (validator.js) still count as warnings
  // Songs: where a second search follows that listens for dissonances, the writer waits for what it finds. Now the one
  // setting sounds better, now the other, so both have to be there when they are compared.
  const waits = options.looksAgain && !custom && !canRefine(result.piece) && !result.validation.redCount
    && hasYellowDissonance(validatePiece(result.piece, { dissonance: true }));
  const wanted = (strictly = sparing) => !waits && !options.inVain && wantsRewriting(result.piece, custom ? profile : null, strictly);
  let barred; // what the writer has already tried in vain
  const rewrite = async last => {
    const written = await writeAnew(result, { ...options, barred }, custom ? profile : null, dissonance, last);
    barred = written.barred;
    if (written.settings.length) sparing = written.sparing;
    return written.settings;
  };
  const patient = options.effort !== 'fast';
  if (explore && !custom && canRefine(result.piece)) {
    // The best sounding setting of the present winner and its rivals becomes the new winner.
    const listen = async (rivals, from, to, effort = options.effort, followed = false) => {
      const refined = await refineFinalists(result.piece, rivals, {
        effort, followed, sparing, workerPool: options.workerPool, shouldCancel: options.shouldCancel, onPreview: options.onPreview,
        onProgress: share => options.onProgress?.({ phase: 'lns', percent: Math.round(heardAgain ? from + share * (to - from) : 96 + share * 3), message: 'Stufe 4: Der ganze Satz wird noch einmal durchgehört …' }),
      });
      if (!refined) return;
      result.piece = refined;
      result.validation = validatePiece(refined, { dissonance, sparing });
      result.musicalityPenalty = computeMusicalityPenalty(refined, result.validation);
      if (!result.validation.redCount && result.fallbackTier === 'best_effort') result.fallbackTier = 'expanded';
    };
    const draft = result.piece;
    // The settings of the earlier stages are heard by themselves first: what follows can only improve on them.
    await listen(finalists, 58, 68, options.effort, patient);
    if (patient || wanted()) {
      const fresh = await rewrite(false);
      if (fresh.length) await listen(fresh, 70, 80);
    }
    const learnFrom = patient && sparing && heardAgain && !ownSearch ? wantsOtherHarmony(draft, result.piece) : null;
    if (learnFrom) {
      const fresh = await solveBase({ ...input, finalists: null, learnFrom,
        onProgress: info => options.onProgress?.({ ...info, percent: 80, message: 'Stufe 4: Andere Harmonien für die schwierigen Stellen …' }) });
      if (fresh.length || options.workerPool) await listen(fresh, 81, 99, options.workerPool ? options.effort : 'standard');
    }
  } else if (explore && (wanted() || (patient && !custom && !waits && !options.inVain))) await rewrite(false);
  if (explore && wanted(false)) result.inVain = !(await rewrite(true)).length; // then a second pass need not try again
  if (explore) {
    chooseVariants(result, finalists, {
      profile, effort: options.effort,
      dissonance, sparing,
      shouldCancel: options.shouldCancel,
    });
  }
  if (custom) result.score=profileRank(result.validation,result.musicalityPenalty,result.piece.harmonicRhythm==='half-bars');
  return result;
}

/**
 * The given line back on an empty page: all voices are written anew at the same time, without any warning (rewrite.js).
 * The best of them takes the place of the present one when that has a warning or sounds worse. `last`: nothing else has
 * helped, so more patient ways are tried too, and in the end those that need a warning.
 * @returns all of them, for the last stage to listen to
 */
async function writeAnew(result, { effort, barred: known, autoTransposeCf = true, workerPool, shouldCancel, onProgress, onPreview }, profile, dissonance, last) {
  const report = () => onProgress?.({ phase: 'lns', percent: last ? 99 : 69, message: 'Alle Stimmen werden gemeinsam neu geschrieben, ganz ohne Warnung …' });
  report();
  const { settings: clean, sparing, barred } = await writeClean(result.piece, { effort, last, barred: known, autoTranspose: autoTransposeCf, workerPool, shouldCancel, onPreview });
  if (!clean.length) return { settings: [], sparing, barred };
  const songs = !canRefine(clean[0].piece); // nothing else listens to these afterwards
  if ((last || songs) && !profile) {
    const rivals = clean.slice(1).map(({ piece }) => piece);
    clean[0].piece = await refineFinalists(clean[0].piece, rivals, { effort, sparing, songs, workerPool, shouldCancel, onPreview, onProgress: report }) ?? clean[0].piece;
  }
  // Old and new are compared by everything the interface shows, the dissonances (§61) included.
  const judge = ({ piece, octave = 0 }, view = { dissonance: true, sparing }) => {
    const reference = validatePiece(piece, view);
    return { piece, octave, reference, validation: profile ? evaluateProfile(reference, profile) : reference, music: computeMusicalityPenalty(piece, reference) };
  };
  const compare = (a, b) => a.validation.redCount - b.validation.redCount || a.validation.yellowCount - b.validation.yellowCount || compareCandidates(a, b);
  const best = profile ? clean.slice(0, 40).map(way => judge(way)).reduce((a, b) => compare(b, a) < 0 ? b : a) : clean[0];
  const settings = clean.map(({ piece }) => piece), isBetter = profile ? compare(best, judge(result)) < 0 : surpasses(best.piece, result.piece, sparing);
  const { piece, reference, validation, music } = judge(isBetter ? best : result, { dissonance, sparing });
  Object.assign(result, { piece, keyCtx: piece.keyCtx, validation, musicalityPenalty: music, ...(profile ? { reference } : {}) });
  if (!isBetter) return { settings, sparing, barred };
  result.fallbackTier = validation.yellowCount ? 'expanded' : 'strict';
  if (best.octave) result.cantusTranspositionSemitones = (result.cantusTranspositionSemitones ?? 0) + best.octave;
  return { settings, sparing, barred };
}

async function solveBase({
  cantusPitches,
  fixedMelody,
  voiceRoles,
  harmonicRhythm,
  meter = '4/4',
  vocalRanges = null,
  mode = 'auto',
  tonic = 'auto',
  musicaFicta = true,
  autoTransposeCf = true,
  effort = 'standard',
  onProgress = null,
  onPreview = null,
  shouldCancel = null,
  onCandidate = null,
  finalists = null,
  heardAgain = false, // Stage 4 follows and takes every finished setting further
  learnFrom = null, // a finished setting: return other settings that avoid the places where it earns warnings
  floridStarts = null,
  dissonance = false,
  workerPool = null,
  foundation = false, // for species 5: the voices whose florid lines are still to be written over this setting
  optional = false, // a further foundation for species 5: none at all rather than a makeshift one
  written = false, // a foundation for species 5 that the writer writes, entries included; none if it finds none
}, plannedEntries = null) {
  const startTimeMs = Date.now();
  const report = (phase, percent, message) => {
    if (typeof onProgress === 'function') onProgress({ phase, percent, message, elapsedMs: Date.now() - startTimeMs });
  };

  const meterId = resolveMeter(fixedMelody?.meter ?? meter).id;
  const qPerBar = quartersPerMeasure(meterId);
  const ranges = vocalRanges || VOCAL_RANGES;

  const activeVoiceIds = VOICE_IDS.filter(v => voiceRoles[v] && voiceRoles[v] !== 'off');
  if (activeVoiceIds.length < 2) {
    throw new Error('Mindestens 2 aktive Stimmen erforderlich (Cantus Firmus + mindestens 1 Begleitstimme).');
  }
  const cantusVoiceIds = activeVoiceIds.filter(v => voiceRoles[v] === 'cantus' || voiceRoles[v] === 'melody');
  if (cantusVoiceIds.length !== 1) {
    throw new Error('Genau eine Stimme muss als Cantus Firmus ausgewählt sein.');
  }
  const cantusVoiceId = cantusVoiceIds[0];

  if (fixedMelody == null && activeVoiceIds.some(id => voiceRoles[id] === 'iso')) {
    const barEighths = barStepsFor(meterId, 2);
    fixedMelody = {
      measures: cantusPitches.length,
      stepsPerQuarter: 2,
      ...(meterId !== '4/4' ? { meter: meterId } : {}),
      notes: cantusPitches.map((pitch, m) => ({ pitch, startStep: m * barEighths, durationSteps: barEighths })),
    };
    harmonicRhythm = harmonicRhythm || 'strict';
  }

  if (fixedMelody != null) {
    fixedMelody = normalizeFixedMelody(fixedMelody,{preserveSpelling:true});
    if (harmonicRhythm != null && !['strict', 'half-bars'].includes(harmonicRhythm)) {
      throw new RangeError('Unbekannter Harmonierhythmus für die Vorgabemelodie.');
    }
    const options = { fixedMelody, voiceRoles: { ...voiceRoles, [cantusVoiceId]: 'melody' }, harmonicRhythm,
      meter: fixedMelody.meter || meterId, vocalRanges: ranges, mode, tonic, musicaFicta,
      autoTransposeCf, effort, onProgress, onPreview, shouldCancel, onCandidate, workerPool, foundation, dissonance, finalists, floridStarts };
    return activeVoiceIds.some(id => voiceRoles[id] === 'sp5')
      ? solveSpeciesFive(options, solveCounterpoint) : solveFixedMelody({ ...options, melodyId: cantusVoiceId });
  }
  if (voiceRoles[cantusVoiceId] === 'melody') throw new Error('Die Vorgabemelodie fehlt.');

  if (activeVoiceIds.some(id => voiceRoles[id] === 'sp5')) {
    return solveSpeciesFive({
      dissonance: true, finalists, floridStarts, heardAgain, // everything the interface shows counts from the start
      cantusPitches, voiceRoles, meter: meterId, vocalRanges: ranges, mode, tonic, musicaFicta, autoTransposeCf, effort, onProgress, onPreview, shouldCancel, onCandidate, workerPool,
    }, solveCounterpoint);
  }

  const fit = fitCantusToVoiceRange(cantusPitches, cantusVoiceId, autoTransposeCf, voiceRoles, ranges);
  let effectiveCf = fit.pitches;
  let effectiveShift = fit.shiftSemitones;
  const measures = effectiveCf.length;

  // Sample the search without waiting for the browser to engrave a frame.
  let nextPreviewAt = 0;
  let previewPhase;
  const preview = onPreview && {
    due: phase => phase !== previewPhase || Date.now() >= nextPreviewAt,
    publish(phase, outcome, first, last, key, harmonies, notesForVoice) {
      previewPhase = phase;
      nextPreviewAt = Date.now() + PREVIEW_INTERVAL_MS;
      const voices = {};
      for (const id of activeVoiceIds) {
        const role = voiceRoles[id];
        const isPartial = (phase === 'skeleton' && id !== cantusVoiceId)
          || (phase === 'florid' && (role === 'sp2' || role === 'sp3'));
        const notes = [];
        for (const span of notesForVoice(id) ?? []) {
          if (span.pitch == null) continue;
          notes.push({ pitch: span.pitch, startStep: span.startStep, endStep: span.startStep + span.durationSteps });
        }
        voices[id] = { role, notes, availableMeasures: isPartial ? last + 1 : measures };
      }
      onPreview({
        phase, outcome,
        focus: [first, last],
        piece: {
          measures,
          ...(meterId !== '4/4' ? { meter: meterId } : {}),
          activeVoiceIds,
          voices,
          harmonies: harmonies.map(h => ({ startStep: h.startStep, label: h.chord.label })),
          keyCtx: { fifths: key.fifths, pcToDegreeInfo: key.pcToDegreeInfo },
        },
      });
    },
    piece(phase, outcome, first, last, piece) {
      this.publish(phase, outcome, first, last, piece.keyCtx, piece.harmonies, id => piece.voices[id].notes);
    },
  };

  const resolveKeyForShift = (cfArr, shiftSemi) => {
    let fRoot = tonic;
    if (fRoot !== 'auto' && fRoot !== null && (shiftSemi % 12) !== 0) {
      fRoot = mod12(Number(fRoot) + shiftSemi);
    }
    return detectKey(cfArr, mode, fRoot, { musicaFicta });
  };

  let keyCtx = resolveKeyForShift(effectiveCf, effectiveShift);
  const entrySteps = plannedEntries ?? computeEntrySteps(voiceRoles, meterId);
  const floridVoiceIds = activeVoiceIds.filter(v => voiceRoles[v] === 'sp2' || voiceRoles[v] === 'sp3');

  const profile = Object.hasOwn(SEARCH_PROFILES, effort) ? SEARCH_PROFILES[effort] : SEARCH_PROFILES.standard;
  const isFast = effort === 'fast';
  const isThorough = effort === 'thorough' || effort === 'deep';
  const screening = profile.probeWidth > 0 && floridVoiceIds.length > 0;
  const maxSkeletons = screening || isFast ? profile.skeletons : isThorough ? 20 : 14;
  const { structureWidth, floridWidth, validateTopK } = profile;

  if (written) {
    if (measures < 4) return null;
    const line = effectiveCf.map((pitch, m) => ({ pitch, startStep: m * qPerBar, durationSteps: qPerBar }));
    const page = assemblePieceFromVoices(measures, keyCtx, voiceRoles, [], { [cantusVoiceId]: line }, meterId, ranges);
    const { settings: [best] } = await writeClean(page, { effort, brief: true, autoTranspose: autoTransposeCf, workerPool, shouldCancel, onPreview });
    if (!best) return null;
    const validation = validatePiece(best.piece, { dissonance });
    return { piece: best.piece, validation, musicalityPenalty: computeMusicalityPenalty(best.piece, validation), fallbackTier: 'strict',
      keyCtx: best.piece.keyCtx, cantusTranspositionSemitones: effectiveShift + best.octave, elapsedMs: Date.now() - startTimeMs };
  }

  // Skeleton searches that are likely to be wanted next already run on idle helpers meanwhile.
  const searchedAhead = new Map();
  const searchAhead = (tier, shift, pitches) => {
    const key = shift === effectiveShift ? keyCtx : resolveKeyForShift(pitches, shift);
    const job = workerPool.run('searchSkeletons', {
      ...skeletonPlan(tier), measures, voiceRoles, cantusPitches: pitches, cantusVoiceId, entrySteps, meter: meterId,
      vocalRanges: ranges === VOCAL_RANGES ? null : ranges, tier, keySpec: { root: key.root, mode: key.mode, musicaFicta: key.musicaFicta },
    });
    if (!job) return;
    job.catch(() => {});
    searchedAhead.set(`${tier}:${shift}`, { job, root: key.root, mode: key.mode });
  };
  const skeletonPlan = tier => ({
    beamWidth: tier === 'strict' ? structureWidth : tier === 'best_effort' ? Math.min(100, structureWidth) : Math.round(structureWidth * 1.45),
    maxSkeletons: tier === 'best_effort' ? 6 : tier === 'expanded' && !screening ? Math.min(22, Math.round(maxSkeletons * 1.4)) : maxSkeletons,
  });
  if (workerPool?.run && workerPool.size >= 3 && !isFast && !learnFrom) {
    const registers = [0, ...(autoTransposeCf ? [12, -12] : [])].map(octave => [effectiveShift + octave, effectiveCf.map(p => p + octave)])
      .filter(([, pitches]) => Math.min(...pitches) >= ranges[cantusVoiceId].min && Math.max(...pitches) <= ranges[cantusVoiceId].max);
    for (const [shift, pitches] of registers.slice(1)) searchAhead('strict', shift, pitches);
    for (const [shift, pitches] of registers) searchAhead('expanded', shift, pitches);
  }

  const runTier = async (tier, pctStart, pctSpan, allowOctaveSwitch = true, feedbackPenalty = null, entryOverride = null, wideRescue = false) => {
    const activeEntrySteps = entryOverride ?? entrySteps;
    const plan = skeletonPlan(tier), usual = !feedbackPenalty && !entryOverride && !wideRescue;
    let tierBeamSkel = plan.beamWidth;
    let tierMaxSkel = learnFrom && workerPool?.size >= 2 ? 24 : feedbackPenalty || entryOverride ? 8 : plan.maxSkeletons;
    let tierBeamFlorid = tier === 'strict' ? floridWidth : Math.round(floridWidth * 1.35);
    if (wideRescue) {
      tierBeamSkel = Math.max(tierBeamSkel, 340);
      tierMaxSkel = Math.max(tierMaxSkel, 24);
      tierBeamFlorid = Math.max(tierBeamFlorid, 110);
    }

    const tierLabel = feedbackPenalty ? 'Rückmeldung aus der Prüfung'
      : tier === 'strict' ? 'Streng' : (tier === 'expanded' ? 'Erweitert (0 Rot)' : 'Best-Effort-Ausweichmodus');
    report('skeleton', pctStart, `Stufe 1 (${tierLabel}): Harmonie- & Strukturgerüste in ${keyCtx.labelDe} …`);
    await yieldTick();
    if (shouldCancel?.()) throw new Error('Abgebrochen.');

    const searchSkeletons = async (pitches, searchKey, shift) => {
      const ahead = usual && searchedAhead.get(`${tier}:${shift}`);
      if (ahead && ahead.root === searchKey.root && ahead.mode === searchKey.mode) {
        try {
          const chordById = new Map(searchKey.chords.map(c => [c.id, c]));
          return (await ahead.job).map(skeleton => ({ ...skeleton,
            harmonies: skeleton.harmonies.map(({ chordId, ...h }) => ({ ...h, chord: chordById.get(chordId) })) }));
        } catch {
          if (shouldCancel?.()) throw new Error('Abgebrochen.');
        }
      }
      return findSkeletons(pitches, searchKey);
    };
    const findSkeletons = (pitches, searchKey) => solveStructuralSkeletons({
      measures,
      keyCtx: searchKey,
      voiceRoles,
      cantusPitches: pitches,
      cantusVoiceId,
      entrySteps: activeEntrySteps,
      meter: meterId,
      vocalRanges: ranges,
      maxSkeletons: tierMaxSkel,
      beamWidth: tierBeamSkel,
      tier,
      feedbackPenalty,
      previewDue: preview && (() => preview.due('skeleton')),
      onPreview: preview && ((m, notes, harmonies, discarded) => {
        preview.publish('skeleton', discarded ? 'discarded' : 'searching', m, m, searchKey, harmonies, id => notes[id]);
      }),
    });
    let skeletons = await searchSkeletons(effectiveCf, keyCtx, effectiveShift);

    // If `autoTransposeCf` is on and strict register is empty, hits range edge, or has heavy register/disbalance cost, check +/-12 octave
    const cfRangeObj = ranges[cantusVoiceId];
    const range = [cfRangeObj.min, cfRangeObj.max];
    const squeezedTop = Math.max(...effectiveCf) >= range[1] - 2;
    const squeezedBot = Math.min(...effectiveCf) <= range[0] + 2;
    const highSkelCost = skeletons.length > 0 && skeletons[0].cost > 1800;
    if (tier === 'strict' && autoTransposeCf && allowOctaveSwitch && (skeletons.length === 0 || squeezedTop || squeezedBot || highSkelCost)) {
      const heard = new Set([effectiveShift]);
      for (const extraOct of [12, -12]) {
        if (heard.has(effectiveShift + extraOct)) continue; // back to where the search came from
        heard.add(effectiveShift + extraOct);
        const shifted = effectiveCf.map(p => p + extraOct);
        if (Math.min(...shifted) >= range[0] && Math.max(...shifted) <= range[1]) {
          const altShift = effectiveShift + extraOct;
          const altKey = resolveKeyForShift(shifted, altShift);
          const altSkels = await searchSkeletons(shifted, altKey, altShift);
          if (altSkels.length > 0 && (skeletons.length === 0 || altSkels[0].cost + 60 < skeletons[0].cost)) {
            skeletons = altSkels;
            effectiveCf = shifted;
            effectiveShift = altShift;
            keyCtx = altKey;
          }
        }
      }
    }

    // If mode='auto' and strict failed, try alternative church/minor modes before escalating tier!
    if (tier === 'strict' && skeletons.length === 0 && mode === 'auto' && !feedbackPenalty) {
      for (const altMode of ['dorian', 'aeolian', 'mixolydian', 'major', 'melodic_minor', 'phrygian']) {
        if (altMode === keyCtx.mode) continue;
        const altKey = detectKey(effectiveCf, altMode, 'auto', { musicaFicta });
        const altSkels = await searchSkeletons(effectiveCf, altKey, effectiveShift);
        if (altSkels.length > 0) {
          skeletons = altSkels;
          keyCtx = altKey;
          break;
        }
      }
    }

    if (skeletons.length === 0) return [];

    const candidates = new Map();
    const elaborate = async (skel, width, index, length, phase, start, span) => {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      const pct = start + Math.round(((index + 1) / length) * span);
      report('florid', pct, `Stufe 2 (${tierLabel}) · ${phase} (${index + 1}/${length}) …`);
      if (index % 2 === 1) await yieldTick();

      let result;
      if (floridVoiceIds.length === 0) {
        const piece = assemblePieceFromVoices(measures, keyCtx, voiceRoles, skel.harmonies, skel.fixedVoiceNotes, meterId, ranges);
        if (preview?.due('florid')) preview.piece('florid', 'searching', 0, measures - 1, piece);
        const validation = validatePiece(piece, { dissonance });
        result = { piece, validation, music: computeMusicalityPenalty(piece, validation) };
      } else {
        result = solveFloridForSkeleton({
          skeleton: skel,
          measures,
          keyCtx,
          voiceRoles,
          activeVoiceIds,
          floridVoiceIds,
          entrySteps: activeEntrySteps,
          meter: meterId,
          vocalRanges: ranges,
          beamWidth: width,
          validateTopK, dissonance,
          allowSoftFallback: tier !== 'strict',
          isBestEffort: tier === 'best_effort',
          preview,
        });
      }

      if (!result) return null;
      onCandidate?.(result.validation,result.piece,result.music,effectiveShift,tier);
      const candidate = { ...result, skeleton: skel, tier, entrySteps: activeEntrySteps };
      const previous = candidates.get(skel);
      if (!previous || compareCandidates(candidate, previous) < 0) candidates.set(skel, candidate);
      return result;
    };

    const elaborateBatch = async (skelList, width, phase, start, span) => {
      if (workerPool && workerPool.size >= 2 && floridVoiceIds.length > 0 && skelList.length >= 2) {
        const keySpec = { root: keyCtx.root, mode: keyCtx.mode, musicaFicta: keyCtx.musicaFicta };
        const rawResults = await workerPool.map(
          skelList,
          'elaborateSkeleton',
          (skel) => ({
            skeleton: {
              harmonies: skel.harmonies.map(h => ({ startStep: h.startStep, endStep: h.endStep, chordId: h.chord.id })),
              fixedVoiceNotes: skel.fixedVoiceNotes,
              beat1Targets: skel.beat1Targets,
              guideDownbeats: skel.guideDownbeats,
            },
            measures,
            keySpec,
            voiceRoles,
            activeVoiceIds,
            floridVoiceIds,
            entrySteps: activeEntrySteps,
            meter: meterId,
            vocalRanges: ranges === VOCAL_RANGES ? null : ranges,
            beamWidth: width,
            validateTopK, dissonance,
            allowSoftFallback: tier !== 'strict',
            isBestEffort: tier === 'best_effort',
          }),
          {
            shouldCancel,
            onItemDone: (_res, _idx, done, total) => {
              const pct = start + Math.round((done / total) * span);
              report('florid', pct, `Stufe 2 (${tierLabel}) · ${phase} (${done}/${total}) …`);
            },
          }
        );
        for (let i = 0; i < skelList.length; i++) {
          const result = rawResults[i];
          if (!result) continue;
          const skel = skelList[i];
          adoptKey(result.piece, keyCtx);
          onCandidate?.(result.validation, result.piece, result.music, effectiveShift, tier);
          const candidate = { ...result, skeleton: skel, tier, entrySteps: activeEntrySteps };
          const previous = candidates.get(skel);
          if (!previous || compareCandidates(candidate, previous) < 0) candidates.set(skel, candidate);
        }
        return;
      }
      for (const [i, skel] of skelList.entries()) {
        await elaborate(skel, width, i, skelList.length, phase, start, span);
      }
    };

    const lightweight = Boolean(feedbackPenalty || entryOverride);
    if ((screening || lightweight) && floridVoiceIds.length > 0 && tier !== 'best_effort') {
      const probeWidth = profile.probeWidth || 24;
      const probeSpan = Math.round(pctSpan * 0.55);
      await elaborateBatch(skeletons, probeWidth, 'Vorauswahl', pctStart, probeSpan);
      const bestProbes = [...candidates.values()].sort(compareCandidates);
      const finalists = new Set(bestProbes.map(candidate => candidate.skeleton));
      for (const skel of skeletons) finalists.add(skel);
      const deepCount = learnFrom && workerPool?.size >= 2 ? 6 : lightweight ? 3 : profile.deepCount;
      const deep = [...finalists].slice(0, deepCount);
      await elaborateBatch(deep, tierBeamFlorid, 'Ausarbeitung', pctStart + probeSpan, pctSpan - probeSpan);
      if (!lightweight && ![...candidates.values()].some(candidate => candidate.validation.redCount === 0)) {
        // A narrow beam can exhaust a good route. Retry the other skeletons
        // at full width before deciding the tier could not solve the score.
        const remaining = [...finalists].slice(deep.length);
        const share = workerPool?.size >= 2 ? workerPool.size : 0;
        for (let i = 0; share && i < remaining.length; i += share) {
          await elaborateBatch(remaining.slice(i, i + share), tierBeamFlorid, 'Weitere Ausarbeitung', pctStart + pctSpan, 0);
          if ([...candidates.values()].some(candidate => candidate.validation.redCount === 0)) break;
        }
        for (const [i, skel] of share ? [] : remaining.entries()) {
          const result = await elaborate(skel, tierBeamFlorid, i, remaining.length, 'Weitere Ausarbeitung', pctStart + pctSpan, 0);
          if (result?.validation.redCount === 0) break;
        }
      }
    } else if (!isFast && workerPool && workerPool.size >= 2 && floridVoiceIds.length > 0 && skeletons.length >= 2) {
      await elaborateBatch(skeletons, tierBeamFlorid, 'Ausarbeitung', pctStart, pctSpan);
    } else {
      let cleanCount = 0;
      for (const [i, skel] of skeletons.entries()) {
        const result = await elaborate(skel, tierBeamFlorid, i, skeletons.length, 'Ausarbeitung', pctStart, pctSpan);
        if (!isFast || result?.validation.redCount !== 0) continue;
        cleanCount++;
        const { validation, music } = result;
        if (validation.yellowCount === 0 && validation.greenCost <= 30 && music <= -60 && candidates.size >= 2) break;
        if (tier === 'expanded' && cleanCount >= 3) break;
      }
    }

    return [...candidates.values()].sort(compareCandidates);
  };

  if (learnFrom) {
    keyCtx = learnFrom.keyCtx;
    effectiveCf = learnFrom.voices[cantusVoiceId].notes.map(note => note.pitch);
    effectiveShift = effectiveCf[0] - cantusPitches[0];
    const avoid = makeFeedbackPenalty({ piece: learnFrom, validation: validatePiece(learnFrom, { dissonance: true }) });
    return avoid ? (await runTier('expanded', 0, 90, false, avoid)).slice(0, 12).map(candidate => candidate.piece) : [];
  }

  // === EXECUTE 3-TIER NEVER-FAIL CASCADE ===
  let allCandidates = await runTier('strict', 8, 52);
  let usedTier = 'strict';

  // Escalate to Tier 1 ('expanded', STILL aiming for 0 red!) if Tier 0 had no 0-red solution OR was tightly pinched into high yellows!
  // Pre-polish Top-1 strict candidate briefly (1 pass) before escalating on yellows so easily-fixed strict pieces don't waste time in Tier 1!
  const sp1VoiceIdsEarly = activeVoiceIds.filter(v => voiceRoles[v] === 'sp1');
  const sp4VoiceIdsEarly = activeVoiceIds.filter(v => voiceRoles[v] === 'sp4');
  const yellowEscalateThreshold = isFast ? 3 : 2;
  if (allCandidates.length > 0 && allCandidates[0].validation.redCount === 0 && allCandidates[0].validation.yellowCount >= yellowEscalateThreshold && (floridVoiceIds.length > 0 || sp1VoiceIdsEarly.length > 0 || sp4VoiceIdsEarly.length > 0)) {
    const quickPol = await polishWithLNS({
      dissonance,
      piece: allCandidates[0].piece,
      validation: allCandidates[0].validation,
      music: allCandidates[0].music,
      skeleton: allCandidates[0].skeleton,
      measures,
      keyCtx,
      voiceRoles,
      activeVoiceIds,
      floridVoiceIds,
      sp1VoiceIds: sp1VoiceIdsEarly,
      sp4VoiceIds: sp4VoiceIdsEarly,
      entrySteps: allCandidates[0].entrySteps ?? entrySteps,
      meter: meterId,
      vocalRanges: ranges,
      maxPasses: 1,
      enableCoupledPass: false,
      isThorough: false,
      deadlineMs: Date.now() + 260,
      shouldCancel,
      preview,
    });
    if (isBetterResult(quickPol.validation, allCandidates[0].validation, quickPol.music, allCandidates[0].music)) {
      allCandidates[0] = { ...allCandidates[0], piece: quickPol.piece, validation: quickPol.validation, music: quickPol.music };
    }
  }
  const strictPinched = allCandidates.length > 0 && allCandidates[0].validation.yellowCount >= yellowEscalateThreshold;
  if (allCandidates.length === 0 || allCandidates[0].validation.redCount > 0 || strictPinched) {
    const expCands = await runTier('expanded', 45, 28);
    if (expCands.length > 0) {
      const prevBest = allCandidates[0] || null;
      allCandidates = [...allCandidates, ...expCands].sort(compareCandidates);
      if (!prevBest || allCandidates[0] !== prevBest) usedTier = 'expanded';
    }
  }

  // Before falling back to best_effort: if autoTransposeCf is enabled and another +/-12 octave fits strictly in range, try it!
  if ((allCandidates.length === 0 || allCandidates[0].validation.redCount > 0) && autoTransposeCf) {
    const cfRangeObj = ranges[cantusVoiceId];
    const cfRange = [cfRangeObj.min, cfRangeObj.max];
    const savedCf = effectiveCf;
    const savedShift = effectiveShift;
    const savedKey = keyCtx;
    for (const extraOct of [-12, 12]) {
      const altCf = savedCf.map(p => p + extraOct);
      if (Math.min(...altCf) < cfRange[0] || Math.max(...altCf) > cfRange[1]) continue;
      effectiveCf = altCf;
      effectiveShift = savedShift + extraOct;
      keyCtx = resolveKeyForShift(altCf, effectiveShift);
      let altCands = await runTier('strict', 52, 14, false);
      let altTier = 'strict';
      if (altCands.length === 0 || altCands[0].validation.redCount > 0) {
        const altExp = await runTier('expanded', 56, 12, false);
        if (altExp.length > 0) {
          altCands = [...altCands, ...altExp].sort(compareCandidates);
          altTier = altCands[0].tier || 'expanded';
        }
      }
      if (altCands.length > 0 && (allCandidates.length === 0 || isBetterResult(altCands[0].validation, allCandidates[0].validation, altCands[0].music, allCandidates[0].music))) {
        allCandidates = altCands;
        usedTier = altTier;
        if (allCandidates[0].validation.redCount === 0) break;
      } else {
        effectiveCf = savedCf;
        effectiveShift = savedShift;
        keyCtx = savedKey;
      }
    }
  }

  // Before falling back to best_effort: if narrow fast-mode search missed a 0-red route, run one wider expanded rescue!
  if (isFast && (allCandidates.length === 0 || allCandidates[0].validation.redCount > 0)) {
    const rescueCands = await runTier('expanded', 58, 12, true, null, null, true);
    if (rescueCands.length > 0) {
      const prevBest = allCandidates[0] || null;
      allCandidates = [...allCandidates, ...rescueCands].sort(compareCandidates);
      if (!prevBest || allCandidates[0] !== prevBest) usedTier = 'expanded';
    }
  }

  // Escalate to Tier 2 ('best_effort' — NEVER ABORTS!) ONLY if Tier 0 & Tier 1 produced zero complete candidates!
  if (allCandidates.length === 0 && optional) return null;
  if (allCandidates.length === 0) {
    const fallbackCands = await runTier('best_effort', 60, 18);
    if (fallbackCands.length > 0) {
      allCandidates = fallbackCands;
      usedTier = 'best_effort';
    }
  }

  // Ultimate safety net: guarantee a counterpoint is ALWAYS produced even on bizarre 3-note chromatic inputs
  if (allCandidates.length === 0) {
    const emergencyPiece = buildUltimateEmergencyPiece(measures, keyCtx, voiceRoles, effectiveCf, cantusVoiceId, entrySteps, meterId, ranges);
    const val = validatePiece(emergencyPiece, { dissonance });
    const music = computeMusicalityPenalty(emergencyPiece, val);
    allCandidates.push({ piece: emergencyPiece, validation: val, music, skeleton: { harmonies: emergencyPiece.harmonies }, tier: 'best_effort' });
    usedTier = 'best_effort';
  }

  if (!isFast && !plannedEntries && allCandidates[0].validation.redCount === 0 && allCandidates[0].validation.yellowCount >= 1) {
    const firstBarVoices = activeVoiceIds.filter(id => entrySteps[id] < qPerBar);
    const delayCandidate = firstBarVoices
      .filter(id => (voiceRoles[id] === 'sp2' || voiceRoles[id] === 'sp4')
        && entrySteps[id] + qPerBar < (measures - 2) * qPerBar
        && firstBarVoices.filter(other => other !== id).length >= 2)
      .filter(id => allCandidates[0].validation.violations.some(v =>
        v.severity === 'yellow' && v.measure != null && v.measure <= 2
        && (v.code === 'Y26_BAR_LEAP' || v.code === 'Y57_MOD_CAD')
        && v.voices?.includes(id)))
      .sort((a, b) => (voiceRoles[a] === 'sp2' ? 0 : 1) - (voiceRoles[b] === 'sp2' ? 0 : 1))[0];
    if (delayCandidate != null) {
      const delayedCands = await runTier('strict', 71, 3, false, null, { ...entrySteps, [delayCandidate]: entrySteps[delayCandidate] + qPerBar });
      if (delayedCands.length > 0) allCandidates = [...allCandidates, ...delayedCands].sort(compareCandidates);
    }
  }

  // Stage 4 sees to single warnings itself, with every voice and chord free. Only red findings are worth another search.
  const feedbackPenalty = heardAgain && !allCandidates[0].validation.redCount ? null : makeFeedbackPenalty(allCandidates[0], !isFast);
  if (feedbackPenalty) {
    const seed = allCandidates[0].piece;
    keyCtx = seed.keyCtx;
    effectiveCf = seed.voices[cantusVoiceId].notes.map(note => note.pitch);
    effectiveShift = effectiveCf[0] - cantusPitches[0];
    if (allCandidates[0].validation.redCount === 0) {
      const fbTier = usedTier === 'strict' ? 'strict' : 'expanded';
      const fbCands = await runTier(fbTier, 72, 5, false, feedbackPenalty);
      if (fbCands.length > 0) allCandidates = [...allCandidates, ...fbCands].sort(compareCandidates);
    } else {
      const strictFb = await runTier('strict', 71, 4, false, feedbackPenalty);
      if (strictFb.length > 0) allCandidates = [...allCandidates, ...strictFb].sort(compareCandidates);
      if (allCandidates[0].validation.redCount > 0) {
        const feedback = await runTier('expanded', 74, 4, false, feedbackPenalty, null, true);
        if (feedback.length > 0) allCandidates = [...allCandidates, ...feedback].sort(compareCandidates);
      }
    }
  }

  // === STAGE 3: MULTI-PASS LNS GLOBAL POLISHING ON TOP CANDIDATES ===
  let best = allCandidates[0];
  if (finalists) {
    // Keep the least costly completed counterpoint even if the style
    // component of the ordinary ranking preferred another finalist.
    const byCost = allCandidates.slice().sort((a,b) => a.validation.redCount - b.validation.redCount ||
      a.validation.yellowCost - b.validation.yellowCost || a.validation.greenCost - b.validation.greenCost);
    for (const candidate of byCost.slice(0, heardAgain ? 12 : 5)) finalists.push(candidate.piece);
  }
  const sp1VoiceIds = activeVoiceIds.filter(v => voiceRoles[v] === 'sp1');
  const sp4VoiceIds = activeVoiceIds.filter(v => voiceRoles[v] === 'sp4');

  if (floridVoiceIds.length > 0 || sp1VoiceIds.length > 0 || sp4VoiceIds.length > 0) {
    // As many finalists as the budget allows: a score without findings is not yet the one that sounds best.
    // Before Stage 4 one short round is enough: every helper polishes one of them. Thin textures take no time.
    const brief = heardAgain && !isFast && workerPool?.size >= 2;
    const polishCount = Math.min(allCandidates.length, isFast ? 3 : brief && activeVoiceIds.length > 2 ? workerPool.size : 8);
    const lnsPasses = isFast ? 2 : isThorough ? 4 : 3;
    const totalBudgetMs = isFast ? 850 : brief ? 2200 : isThorough ? 4200 : 3000;
    const lnsDeadline = Date.now() + totalBudgetMs;
    const firstBudgetMs = Math.round(totalBudgetMs * 0.62);
    const settings = cand => ({
      dissonance,
      piece: cand.piece,
      validation: cand.validation,
      music: cand.music,
      skeleton: cand.skeleton,
      measures,
      keyCtx: cand.piece.keyCtx,
      voiceRoles,
      activeVoiceIds,
      floridVoiceIds,
      sp1VoiceIds,
      sp4VoiceIds,
      entrySteps: cand.entrySteps ?? entrySteps,
      meter: meterId,
      vocalRanges: ranges,
      maxPasses: lnsPasses,
      enableCoupledPass: !isFast && floridVoiceIds.length >= 2,
      isThorough,
    });
    const keep = (cand, polished) => {
      finalists?.push(polished.piece);
      if (isBetterResult(polished.validation, best.validation, polished.music, best.music)) {
        best = { ...cand, piece: polished.piece, validation: polished.validation, music: polished.music };
      }
    };

    // With helpers every finalist gets the time that otherwise only the first one has, all at once.
    const together = workerPool && workerPool.size >= 2 && polishCount >= 2;
    if (together) {
      report('lns', 78, `Stufe 3: Feinpolitur & Musikalitäts-Optimierung (${polishCount} Kandidaten) …`);
      const contenders = allCandidates.slice(0, polishCount).filter((cand, i) => i === 0 || cand.validation.redCount <= best.validation.redCount);
      const polished = await workerPool.map(contenders, 'polishScore', cand => {
        const { keyCtx: key, skeleton, vocalRanges: customRanges, ...task } = settings(cand);
        return { ...task, vocalRanges: customRanges === VOCAL_RANGES ? null : customRanges, budgetMs: firstBudgetMs,
          keySpec: { root: key.root, mode: key.mode, musicaFicta: key.musicaFicta },
          harmonies: skeleton.harmonies.map(h => ({ startStep: h.startStep, endStep: h.endStep, chordId: h.chord.id })) };
      }, {
        shouldCancel,
        onItemDone: (_result, _index, done, total) =>
          report('lns', 78 + Math.round((done / total) * 18), `Stufe 3: Feinpolitur & Musikalitäts-Optimierung (${done}/${total}) …`),
      });
      for (const [i, cand] of contenders.entries()) {
        const result = polished[i];
        if (result) adoptKey(result.piece, cand.piece.keyCtx);
        keep(cand, result ?? cand);
      }
    }

    for (let cIdx = 0; cIdx < (together ? 0 : polishCount); cIdx++) {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      if (cIdx > 0 && Date.now() > lnsDeadline) break;
      const cand = allCandidates[cIdx];
      // Skip polishing a second candidate if it's strictly worse in redCount than current best
      if (cIdx > 0 && cand.validation.redCount > best.validation.redCount) continue;

      const pct = 78 + Math.round((cIdx / polishCount) * 18);
      report('lns', pct, `Stufe 3: Feinpolitur & Musikalitäts-Optimierung (Kandidat ${cIdx + 1}/${polishCount}) …`);
      await yieldTick();

      const candDeadline = cIdx === 0 && polishCount > 1
        ? Date.now() + firstBudgetMs
        : lnsDeadline;

      keep(cand, await polishWithLNS({ ...settings(cand), deadlineMs: Math.min(lnsDeadline, candDeadline), shouldCancel, preview }));
    }
  }

  const elapsedMs = Date.now() - startTimeMs;
  report('done', 100, `Fertig in ${(elapsedMs / 1000).toFixed(2)}s – Rot: ${best.validation.redCount}, Gelb: ${best.validation.yellowCount}, Stil-Index: ${best.music}.`);

  return {
    piece: best.piece,
    validation: best.validation,
    musicalityPenalty: best.music,
    fallbackTier: best.tier || usedTier,
    keyCtx: best.piece.keyCtx,
    cantusTranspositionSemitones: effectiveShift,
    elapsedMs,
  };
}

function assemblePieceFromVoices(measures, keyCtx, voiceRoles, harmonies, notesByVoice, meter = '4/4', vocalRanges = null) {
  const voices = {};
  for (const v of VOICE_IDS) {
    const role = voiceRoles[v] || 'off';
    voices[v] = { role, notes: notesByVoice[v] || [] };
  }
  const customRanges = vocalRanges === VOCAL_RANGES ? null : vocalRanges;
  return buildPiece({ measures, keyCtx, voices, harmonies, meter, vocalRanges: customRanges });
}

/**
 * STAGE 2b: Solves all `floridVoiceIds` (`sp2` / `sp3`) over a given `StructuralSkeleton`.
 */
function solveFloridForSkeleton({
  skeleton,
  measures,
  keyCtx,
  voiceRoles,
  activeVoiceIds,
  floridVoiceIds,
  entrySteps,
  meter = '4/4',
  vocalRanges = VOCAL_RANGES,
  beamWidth = 85,
  validateTopK = 45,
  dissonance = false,
  allowSoftFallback = false,
  isBestEffort = false,
  preview = null,
}) {
  const qPerBar = quartersPerMeasure(meter);
  const fixedVoiceIds = activeVoiceIds.filter(v => !floridVoiceIds.includes(v));
  const topVoiceId = activeVoiceIds[0];
  const botVoiceId = activeVoiceIds[activeVoiceIds.length - 1];
  const numVoices = activeVoiceIds.length;
  const rangeMargin = isBestEffort ? 5 : 0;
  const intervalBetween = getIntervalLookup(keyCtx);
  const customRanges = vocalRanges === VOCAL_RANGES ? null : vocalRanges;
  // Own the scratch buffers for this search. Only snapshots enter the beam.
  const scratch = {
    pitchAt: Array.from({ length: qPerBar + 1 }, () => [null, null, null, null, null]),
    onsetAt: Array.from({ length: qPerBar + 1 }, () => [false, false, false, false, false]),
    chordToneAt: Array.from({ length: qPerBar + 1 }, () => [true, true, true, true, true]),
    sounding: [],
    foreign: [],
    beat: { k: 0, step: 0, isBeat1: false, chord: null, pitch: null, onset: null, tone: null, before: null, lowest: 0, bassPitch: 0, disbalRun: 0 },
  };
  const openPairs = activeVoiceIds.flatMap((uId, i) => activeVoiceIds.slice(i + 1).map((lId, gap) => ({
    uId, lId, isAdj: gap === 0, isOuter: uId === topVoiceId && lId === botVoiceId, crossesBass: lId === botVoiceId,
  }))).filter(({ uId, lId }) => floridVoiceIds.includes(uId) || floridVoiceIds.includes(lId));

  const fixedPiece = assemblePieceFromVoices(measures, keyCtx, voiceRoles, skeleton.harmonies, skeleton.fixedVoiceNotes, meter, customRanges);

  const beat1Targets = Array.from({ length: measures }, () => ({}));
  for (let m = 1; m < measures; m++) {
    const chord = skeleton.harmonies[m].chord;
    const isLast = m === measures - 1;
    for (const vId of floridVoiceIds) {
      let pitches = getPitchesInRangeWithFallback(vId, chord.pcsSet, rangeMargin, vocalRanges);
      const strictFiltered = pitches.filter(p => {
        if (vId === botVoiceId && mod12(p) !== chord.bassPc) return false;
        for (const fId of fixedVoiceIds) {
          const fSt = fixedPiece.voices[fId].atStep[m * qPerBar];
          if (!fSt) continue;
          if (isHigherVoice(fId, vId) && p > fSt.pitch && !allowSoftFallback) return false;
          if (isHigherVoice(vId, fId) && p < fSt.pitch && !allowSoftFallback) return false;
          if (p === fSt.pitch && !isLast) {
            const vIdxA = activeVoiceIds.indexOf(vId);
            const fIdxA = activeVoiceIds.indexOf(fId);
            const isLow2In4v = allowSoftFallback && numVoices >= 4
              && Math.min(vIdxA, fIdxA) === numVoices - 2 && Math.max(vIdxA, fIdxA) === numVoices - 1;
            if (!isLow2In4v) return false;
          }
          if (keyCtx.hasLeadingTone && mod12(p) === keyCtx.leadingTonePc && mod12(fSt.pitch) === keyCtx.leadingTonePc) {
            return false;
          }
          // §52 & §65: Never pick a beat-1 pitch that doubles a fixed SP4 dissonant suspension or clashes with its resolution!
          if (fSt.isTiedAcrossBar && !chord.pcsSet.has(mod12(fSt.pitch))) {
            if (mod12(p) === mod12(fSt.pitch)) return false;
            const nextFSp = fixedPiece.voices[fId].notes[fSt.noteIndex + 1];
            if (nextFSp && mod12(p) === mod12(nextFSp.pitch)) {
              const resBelow = p < fSt.pitch && (fSt.pitch - p) > 2
                && (vId === botVoiceId || (numVoices >= 4 && (activeVoiceIds.indexOf(vId) - activeVoiceIds.indexOf(fId)) >= 2));
              if (!resBelow) return false;
            }
          }
        }
        if (isLast && (vId === topVoiceId || vId === botVoiceId) && mod12(p) !== keyCtx.root && !allowSoftFallback) {
          return false;
        }
        return true;
      });
      beat1Targets[m][vId] = (strictFiltered.length > 0 || !isBestEffort) ? strictFiltered : pitches.slice(0, 4);
    }
  }

  let beam = [{
    currBeat1: { 0: null, 4: null, 1: null, 2: null, 3: null },
    spansByVoice: { 0: [], 4: [], 1: [], 2: [], 3: [] },
    history: { 0: [], 4: [], 1: [], 2: [], 3: [] },
    lastChoice: { 0: null, 4: null, 1: null, 2: null, 3: null },
    maxPitch: { 0: -1, 4: -1, 1: -1, 2: -1, 3: -1 },
    maxCount: { 0: 0, 4: 0, 1: 0, 2: 0, 3: 0 },
    lastPerf: {},
    prevStepPitches: null,
    disbalRun: 0,
    cost: 0,
  }];

  const previewBeam = (m, discarded = false) => {
    if (!preview?.due('florid')) return;
    preview.publish('florid', discarded ? 'discarded' : 'searching', m, m, keyCtx, skeleton.harmonies,
      id => skeleton.fixedVoiceNotes[id] ?? beam[0].spansByVoice[id]);
  };

  for (let m = 0; m < measures - 1; m++) {
    const chord = skeleton.harmonies[m].chord;
    const nextChord = skeleton.harmonies[m + 1].chord;
    const mStart = m * qPerBar;
    const isFirstBar = m === 0;
    const isNextLast = (m + 1) === (measures - 1);

    for (let k = 0; k < qPerBar + 1; k++) {
      const hChord = k < qPerBar ? chord : nextChord;
      for (const id of fixedVoiceIds) {
        const step = fixedPiece.voices[id].atStep[mStart + k];
        scratch.pitchAt[k][id] = step?.pitch ?? null;
        scratch.onsetAt[k][id] = step?.isOnset ?? false;
        scratch.chordToneAt[k][id] = step ? hChord.pcsSet.has(mod12(step.pitch)) : true;
      }
    }

    const figCache = new Map();
    const getForbiddenBeat2Pcs = (vId) => {
      if ((qPerBar !== 3 && voiceRoles[vId] !== 'sp3') || m === 0) return null;
      const fSet = new Set();
      for (const fId of fixedVoiceIds) {
        const fSt = fixedPiece.voices[fId].atStep[mStart];
        if (fSt?.isTiedAcrossBar && !chord.pcsSet.has(mod12(fSt.pitch))) {
          fSet.add(mod12(fSt.pitch));
          const nextFSp = fixedPiece.voices[fId].notes[fSt.noteIndex + 1];
          if (nextFSp && (isHigherVoice(vId, fId) || vId !== botVoiceId)) fSet.add(mod12(nextFSp.pitch));
        }
      }
      return fSet.size > 0 ? fSet : null;
    };
    const getCachedFigs = (vId, pStart, pNext) => {
      const key = `${vId}:${pStart}:${pNext}`;
      let list = figCache.get(key);
      if (list !== undefined) return list;

      const raw = generateVoiceMeasureFigures({
        vId,
        role: voiceRoles[vId],
        m,
        measures,
        chord,
        nextChord,
        pStart,
        pNext,
        entryStep: entrySteps[vId],
        allowLateSp3Entry: m === 0 && (voiceRoles[vId] === 'sp3' || qPerBar === 3) && canDelaySp3Opening(entrySteps, vId, meter),
        keyCtx,
        isLowestVoice: vId === botVoiceId,
        forbiddenBeat2Pcs: getForbiddenBeat2Pcs(vId),
        allowSoftLeaps: allowSoftFallback || isBestEffort,
        meter,
        vocalRanges,
      });

      list = raw.filter(fig => checkFigureAgainstFixedVoices({
        vId,
        fig,
        pNext,
        m,
        measures,
        mStart,
        chord,
        nextChord,
        fixedVoiceIds,
        fixedPiece,
        activeVoiceIds,
        entrySteps,
        topVoiceId,
        botVoiceId,
        numVoices,
        keyCtx,
        allowSoftFallback,
        qPerBar,
      }));

      if (list.length === 0 && isBestEffort) {
        list = raw.length > 0
          ? raw.slice(0, 4).map(f => ({ ...f, localCost: f.localCost + 10000 }))
          : generateEmergencyFallbackFigures({ vId, role: voiceRoles[vId], m, measures, chord, pStart, pNext, entryStep: entrySteps[vId], keyCtx, meter, vocalRanges });
      }

      figCache.set(key, list);
      return list;
    };

    // The rank and the two diversity signatures use only cost, pNext and
    // newHist. Delay copying the complete line and pair histories until
    // pruning. Recompute the large pair snapshot only for surviving states.
    const nextBeam = [];
    // Once the states found so far fill the next beam, one that costs more than the last of them can no
    // longer get in. It is dropped as soon as that shows: the same beam for a fraction of the work.
    let ceiling = Infinity;
    let reviewAt = beamWidth * 2;
    const lowerCeiling = () => {
      nextBeam.sort((a, b) => a.cost - b.cost);
      const { out, heard } = fillFloridBeam(nextBeam, beamWidth, floridVoiceIds);
      if (out.length === beamWidth) {
        nextBeam.length = heard;
        ceiling = nextBeam[heard - 1].cost;
      }
      reviewAt = nextBeam.length + beamWidth;
    };
    const bar = {
      m, measures, mStart, isFirstBar, isNextLast, chord, nextChord,
      floridVoiceIds, fixedPiece, activeVoiceIds, voiceRoles, topVoiceId, botVoiceId,
      numVoices, keyCtx, intervalBetween, scratch, allowSoftFallback, isBestEffort,
      qPerBar, vocalRanges, openPairs, suspends: fixedVoiceIds.some(id => voiceRoles[id] === 'sp4'), forbidden: isBestEffort ? 10000 : Infinity,
    };

    // The best continuations of one voice depend on its own line alone, and
    // equal lines end in the same choice object: work them out once per line.
    const shortlists = Object.fromEntries(floridVoiceIds.map(vId => [vId, new Map()]));
    const shortlistFor = (st, vId) => {
      const known = shortlists[vId].get(st.lastChoice[vId]);
      if (known) return known;
      const pStart = st.currBeat1[vId];
      const eStep = entrySteps[vId];
      const nextCandidates = eStep > (m + 1) * qPerBar ? [null] : beat1Targets[m + 1][vId];
      const choices = [];
      const guideP = skeleton.guideDownbeats[m + 1]?.[vId];

      for (const pNext of nextCandidates) {
        if (!isBestEffort && pStart !== null && pNext !== null && Math.abs(pNext - pStart) > 10) continue;
        const figs = getCachedFigs(vId, pStart, pNext);
        for (const fig of figs) {
          const histRes = checkAndScoreCrossBarHistory(
            vId,
            voiceRoles[vId],
            st.history[vId],
            st.spansByVoice[vId],
            fig.spans,
            pNext,
            m,
            measures,
            chord,
            isNextLast,
            vId === topVoiceId,
            vId === botVoiceId,
            st.maxPitch[vId],
            st.maxCount[vId],
            keyCtx,
            allowSoftFallback,
            isBestEffort,
            qPerBar
          );
          if (!histRes.ok) continue;

          const guideBonus = (pNext === guideP) ? -6 : 0;
          const nonRootFinalPen = isNextLast && (vId === topVoiceId || vId === botVoiceId)
            && pNext !== null && mod12(pNext) !== keyCtx.root ? 750 : 0;
          const shape = `${pNext}[${histRes.newHist.slice(-2).join(',')}]|`;
          choices.push({
            pNext,
            fig,
            shape,
            longShape: histRes.newHist.length > 2 ? `${pNext}[${histRes.newHist.slice(-5).join(',')}]|` : shape,
            histDeltaCost: histRes.cost + fig.localCost + guideBonus + nonRootFinalPen,
            newHist: histRes.newHist,
            newMaxPitch: histRes.maxPitch,
            newMaxCount: histRes.maxCount,
          });
        }
      }

      choices.sort((a, b) => a.histDeltaCost - b.histDeltaCost);
      const cap = floridVoiceIds.length >= 4 ? (allowSoftFallback ? 7 : 6)
        : floridVoiceIds.length === 3 ? (allowSoftFallback ? 10 : 8)
          : (floridVoiceIds.length === 2 ? (allowSoftFallback ? 15 : 13) : 28);
      let shortlist;
      if ((vId === topVoiceId || vId === botVoiceId) && choices.length > cap) {
        // Preserve both ascending and descending approaches into beat 1 so outer-voice contrary motion (G37) is never starved!
        const minEach = Math.max(2, Math.floor(cap / 3));
        const pos = [], neg = [], rest = [];
        for (const ch of choices) {
          const lastSp = ch.fig.spans[ch.fig.spans.length - 1];
          const dir = (lastSp && ch.pNext !== null) ? Math.sign(ch.pNext - lastSp.pitch) : 0;
          if (dir > 0 && pos.length < minEach) pos.push(ch);
          else if (dir < 0 && neg.length < minEach) neg.push(ch);
          else rest.push(ch);
        }
        const pickedList = [...pos, ...neg, ...rest].slice(0, cap);
        pickedList.sort((a, b) => a.histDeltaCost - b.histDeltaCost);
        shortlist = pickedList;
      } else {
        shortlist = choices.slice(0, cap);
      }
      if (m === 0 && shortlist.length > 0 && (voiceRoles[vId] === 'sp3' || qPerBar === 3) && canDelaySp3Opening(entrySteps, vId, meter)) {
        const firstStep = shortlist[0].fig.spans[0]?.startStep;
        if (shortlist.every(choice => choice.fig.spans[0]?.startStep === firstStep)) {
          const alternate = choices.find(choice => choice.fig.spans[0]?.startStep !== firstStep);
          if (alternate) shortlist[shortlist.length - 1] = alternate;
        }
      }
      shortlists[vId].set(st.lastChoice[vId], shortlist);
      return shortlist;
    };

    // With which voices each of the moving ones forms a pair that is complete once it is picked
    const partners = floridVoiceIds.map((vId, idx) => {
      const own = activeVoiceIds.indexOf(vId);
      return activeVoiceIds.map((other, i) => ({ other, i })).filter(({ other }) => other !== vId && !floridVoiceIds.slice(idx + 1).includes(other))
        .map(({ other, i }) => i < own ? { uId: other, lId: vId, key: `${other}-${vId}`, isAdj: own - i === 1 }
          : { uId: vId, lId: other, key: `${vId}-${other}`, isAdj: i - own === 1 });
    });
    // Is the pair of the outer voices, which alone earns a credit for its motion, among those before this one?
    const outerHeard = partners.map((_, idx) => partners.slice(0, idx).flat().some(pair => pair.uId === topVoiceId && pair.lId === botVoiceId));
    outerHeard.push(true);

    // What a combination of figures costs depends on the end of the previous
    // bar, not on the way there: remember combinations and voice pairs per ending.
    const endings = new Map();
    const endingOf = (st) => {
      const key = JSON.stringify([st.prevStepPitches, st.lastPerf, st.disbalRun, floridVoiceIds.map(v => st.history[v].length === 0)]);
      let ending = endings.get(key);
      if (!ending) endings.set(key, ending = { combinations: new Map(), pairs: new Map() });
      return ending;
    };

    const coupleAgain = (st, picked) => {
      const { pairs } = endingOf(st);
      for (const vId of floridVoiceIds) loadFigure(bar, vId, picked[vId]);
      let motion = 0;
      for (const list of partners) motion += scoreMotionsOf(bar, st, picked, pairs, list);
      return checkAndScoreMeasureCoupling(bar, st, picked, pairs, motion, true);
    };

    for (const st of beam) {
      const perVoiceChoices = {};
      let deadEnd = false;
      for (const vId of floridVoiceIds) {
        perVoiceChoices[vId] = shortlistFor(st, vId);
        if (perVoiceChoices[vId].length === 0) {
          deadEnd = true;
          break;
        }
      }
      if (deadEnd) continue;

      const picked = {};
      const ending = endingOf(st);
      // What the voices from this one on cost at the very least
      const least = floridVoiceIds.map(vId => perVoiceChoices[vId].reduce((min, item) => Math.min(min, item.histDeltaCost), Infinity));
      for (let i = least.length - 2; i >= 0; i--) least[i] += least[i + 1];
      const combineDfs = (idx, accCost, motion, node, parentNode) => {
        if (idx === floridVoiceIds.length) {
          const snapshot = nextBeam.length < beamWidth;
          const allowed = ceiling - st.cost - accCost + ROUNDING;
          let coup = node;
          if (coup === undefined || (coup && (coup.atLeast !== undefined ? coup.atLeast <= allowed : snapshot && !coup.nextLastPerf))) {
            coup = checkAndScoreMeasureCoupling(bar, st, picked, ending.pairs, motion, snapshot, allowed);
            parentNode.set(picked[floridVoiceIds[idx - 1]].fig, coup);
          }
          if (!coup || coup.atLeast !== undefined) return;
          const cost = st.cost+accCost+coup.cost;
          if (cost > ceiling) return;
          nextBeam.push({ parent:st, choices:{...picked}, snapshot:snapshot ? coup : null, cost });
          if (nextBeam.length >= reviewAt) lowerCeiling();
          return;
        }

        const vId = floridVoiceIds[idx];
        const list = perVoiceChoices[vId];
        const withRest = st.cost + accCost + motion + (least[idx + 1] ?? 0) - (outerHeard[idx] ? 0 : OUTER_CREDIT) - laterCredit(numVoices) - ROUNDING;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (withRest + item.histDeltaCost > ceiling) continue;
          if (idx > 0 && !isBestEffort) {
            let prefixBad = false;
            const vIdxA = activeVoiceIds.indexOf(vId);
            for (let j = 0; j < idx; j++) {
              const prevFId = floridVoiceIds[j];
              const prevNext = picked[prevFId].pNext;
              if (prevNext === null || item.pNext === null) continue;
              const pIdxA = activeVoiceIds.indexOf(prevFId);
              const isAdj = Math.abs(vIdxA - pIdxA) === 1;
              if (item.pNext > prevNext && (!allowSoftFallback || !isAdj || isNextLast)) { prefixBad = true; break; }
              if (item.pNext === prevNext && !isNextLast) {
                const isLow2In4v = allowSoftFallback && numVoices >= 4
                  && pIdxA === numVoices - 2 && vIdxA === numVoices - 1;
                if (!isLow2In4v) { prefixBad = true; break; }
              }
              if (keyCtx.hasLeadingTone && nextChord.rootDeg !== 2
                && mod12(item.pNext) === keyCtx.leadingTonePc && mod12(prevNext) === keyCtx.leadingTonePc) {
                prefixBad = true; break;
              }
            }
            if (prefixBad) continue;
          }
          picked[vId] = item;
          loadFigure(bar, vId, item);
          const added = scoreMotionsOf(bar, st, picked, ending.pairs, partners[idx]);
          if (added === null || withRest + item.histDeltaCost + added - (outerHeard[idx + 1] ? 0 : OUTER_CREDIT) + (outerHeard[idx] ? 0 : OUTER_CREDIT) > ceiling) continue;
          let next = node.get(item.fig);
          if (next === undefined && idx + 1 < floridVoiceIds.length) node.set(item.fig, next = new Map());
          combineDfs(idx + 1, accCost + item.histDeltaCost, motion + added, next, node);
        }
      };

      combineDfs(0, 0, 0, ending.combinations);
    }

    if (nextBeam.length === 0) {
      if (preview && m > 0) previewBeam(m - 1, true);
      return null;
    }

    nextBeam.sort((a, b) => a.cost - b.cost);
    beam = pruneFloridBeam(nextBeam, beamWidth, floridVoiceIds).map(({parent,choices,snapshot,cost})=>{
      const coup = snapshot || coupleAgain(parent, choices);
      const next = {
        currBeat1:{...parent.currBeat1}, spansByVoice:{...parent.spansByVoice}, history:{...parent.history},
        maxPitch:{...parent.maxPitch}, maxCount:{...parent.maxCount}, lastChoice:{...parent.lastChoice}, cost,
        lastPerf:coup.nextLastPerf, prevStepPitches:coup.endStepPitches, disbalRun:coup.nextDisbalRun,
      };
      for (const v of floridVoiceIds) {
        const ch = choices[v];
        next.currBeat1[v] = ch.pNext;
        next.lastChoice[v] = ch;
        next.spansByVoice[v] = parent.spansByVoice[v].concat(ch.fig.spans);
        next.history[v] = ch.newHist;
        next.maxPitch[v] = ch.newMaxPitch;
        next.maxCount[v] = ch.newMaxCount;
      }
      return next;
    });
    if (preview) previewBeam(m);
  }

  let bestPiece = null;
  let bestVal = null;
  let bestMusic = Infinity;
  const lastBarStart = (measures - 1) * qPerBar;

  for (const st of beam.slice(0, validateTopK)) {
    const floridUpdates = {};
    for (const vId of floridVoiceIds) {
      floridUpdates[vId] = st.spansByVoice[vId].concat([
        { pitch: st.currBeat1[vId], startStep: lastBarStart, durationSteps: qPerBar },
      ]);
    }
    const cand = replaceVoicesInPiece(fixedPiece, floridUpdates);
    const val = validatePiece(cand, {
      dissonance,
      includeStrictNotes: false,
      skipDetails: true,
      collectViolations: false,
      maxRedCount: bestVal ? bestVal.redCount : Infinity,
    });
    if (val.aborted || (bestVal && (val.redCount > bestVal.redCount || (val.redCount === bestVal.redCount && val.yellowCost > bestVal.yellowCost)))) {
      continue;
    }
    const music = computeMusicalityPenalty(cand, val);
    if (isBetterResult(val, bestVal, music, bestMusic)) {
      bestVal = val;
      bestMusic = music;
      bestPiece = cand;
    }
  }

  return bestPiece && { piece: bestPiece, validation: validatePiece(bestPiece, { dissonance }), music: bestMusic };
}

function checkFigureAgainstFixedVoices({
  vId,
  fig,
  pNext,
  m,
  measures,
  mStart,
  chord,
  nextChord,
  fixedVoiceIds,
  fixedPiece,
  activeVoiceIds,
  entrySteps,
  topVoiceId,
  botVoiceId,
  numVoices,
  keyCtx,
  allowSoftFallback,
  qPerBar = 4,
}) {
  const vIdxInActive = activeVoiceIds.indexOf(vId);

  for (let b = 0; b < qPerBar; b++) {
    const s = mStart + b;
    const p = fig.pitchesByBeat[b];
    if (p === null) continue;

    const isFigOnset = (fig.onsetMask & (1 << b)) !== 0;
    const pIsChordTone = (fig.ctMask & (1 << b)) !== 0;

    let isLowestHere = true;
    for (const fId of fixedVoiceIds) {
      const fSt = fixedPiece.voices[fId].atStep[s];
      if (!fSt) continue;
      if (fSt.pitch < p) isLowestHere = false;

      const fIdxInActive = activeVoiceIds.indexOf(fId);
      const isAdj = Math.abs(vIdxInActive - fIdxInActive) === 1;

      if ((isHigherVoice(vId, fId) && p < fSt.pitch) || (isHigherVoice(fId, vId) && p > fSt.pitch)) {
        // Never allow non-adjacent crossing or crossing in bar 1; avoid Bass crossing unless expanded fallback
        const crossesBass = (fId === botVoiceId || vId === botVoiceId);
        if (!isAdj || numVoices === 2 || m === 0 || (crossesBass && !allowSoftFallback)) return false;
      }

      if (b === 0 && m > 0 && p === fSt.pitch) {
        const isLow2In4v = allowSoftFallback && numVoices >= 4
          && Math.min(vIdxInActive, fIdxInActive) === numVoices - 2
          && Math.max(vIdxInActive, fIdxInActive) === numVoices - 1;
        if (!isLow2In4v) return false;
      }

      if (keyCtx.hasLeadingTone && mod12(p) === keyCtx.leadingTonePc && mod12(fSt.pitch) === keyCtx.leadingTonePc) {
        if (b === 0 || b === qPerBar - 1) return false;
      }

      // §52 & §65 Fn. 44: Prohibits doubling suspension OR sounding its resolution on ANY beat while suspension sounds!
      const susResBeat = qPerBar === 3 ? 1 : 2;
      if (fSt.isTiedAcrossBar && !chord.pcsSet.has(mod12(fSt.pitch)) && b < susResBeat) {
        if (mod12(p) === mod12(fSt.pitch)) return false;
        const nextFSp = fixedPiece.voices[fId].notes[fSt.noteIndex + 1];
        if (nextFSp && mod12(p) === mod12(nextFSp.pitch)) {
          // §65: Resolution allowed below suspension ONLY in Bass, OR in 4v inner voice with a chord-tone voice strictly BETWEEN them!
          const distGreater2nd = (fSt.pitch - p) > 2;
          const hasFixedBetween = fixedVoiceIds.some(midId => {
            if (midId === fId) return false;
            const midSt = fixedPiece.voices[midId].atStep[s];
            return midSt && midSt.pitch > p && midSt.pitch < fSt.pitch && chord.pcsSet.has(mod12(midSt.pitch));
          });
          const hasFloridBetween = activeVoiceIds.slice(fIdxInActive + 1, vIdxInActive).some(midId => !fixedVoiceIds.includes(midId));
          const allowed4v = numVoices >= 4 && (vIdxInActive - fIdxInActive) >= 2 && (hasFixedBetween || hasFloridBetween);
          const resBelow = p < fSt.pitch && distGreater2nd && (vId === botVoiceId || allowed4v);
          if (!resBelow) return false;
        }
      }
      // §64 [RED] Disturbed suspension resolution: florid NCT at susResBeat must not clash with resolving SP4 suspension!
      if (b === susResBeat && !pIsChordTone && fixedPiece.voices[fId].role === 'sp4' && fSt.isOnset && fSt.noteIndex > 0) {
        const prevFSp = fixedPiece.voices[fId].notes[fSt.noteIndex - 1];
        if (prevFSp && prevFSp.crossesBarline && !chord.pcsSet.has(mod12(prevFSp.pitch))) {
          const smRes = mod12(Math.abs(p - fSt.pitch));
          let minAtS = p;
          for (const id2 of fixedVoiceIds) {
            const st2 = fixedPiece.voices[id2].atStep[s];
            if (st2 && st2.pitch < minAtS) minAtS = st2.pitch;
          }
          const bassInRes = Math.min(p, fSt.pitch) === minAtS;
          if (smRes === 1 || smRes === 2 || smRes === 6 || smRes === 10 || smRes === 11 || (smRes === 5 && bassInRes)) {
            return false;
          }
        }
      }

      if (isFigOnset || fSt.isOnset || b === 0) {
        const lo = Math.min(p, fSt.pitch);
        const hi = Math.max(p, fSt.pitch);
        const semiMod = mod12(hi - lo);
        const fIsChordTone = chord.pcsSet.has(mod12(fSt.pitch));

        const floridFirstOnset = isFigOnset && fig.spans[0]?.startStep === s && m === 0;
        const fixedFirstOnset = fSt.isOnset && fSt.noteIndex === 0 && fixedPiece.voices[fId].role !== 'cantus';
        if ((floridFirstOnset || fixedFirstOnset) && (semiMod === 1 || semiMod === 11)) {
          return false;
        }

        if (pIsChordTone && fIsChordTone) {
          const allowV7 = chord.isSeventh && (semiMod === 10 || semiMod === 2);
          if ((semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11) && !allowV7) return false;
          if (semiMod === 6) {
            if (keyCtx.isAncient || fId === botVoiceId || vId === botVoiceId) return false;
            // §55C: Enforce harmonic tritone resolution into nextChord for any voice whose tritone note continues to bar end!
            const fEndSt = fixedPiece.voices[fId].atStep[mStart + qPerBar - 1];
            const fNextSt = fixedPiece.voices[fId].atStep[mStart + qPerBar];
            if (fEndSt && fNextSt && fEndSt.noteIndex === fSt.noteIndex && fNextSt.pitch !== fSt.pitch) {
              const availF = expectedTritoneResolutionPcs(mod12(fSt.pitch), keyCtx).filter(pc => nextChord.pcsSet.has(pc));
              if ((!allowSoftFallback || fId === topVoiceId) && availF.length > 0 && !(availF.includes(mod12(fNextSt.pitch)) && Math.abs(fNextSt.pitch - fSt.pitch) <= 2)) {
                return false;
              }
            }
            const lastFigSpan = fig.spans[fig.spans.length - 1];
            const vContinuesToEnd = lastFigSpan && s >= lastFigSpan.startStep && s < lastFigSpan.endStep;
            if (vContinuesToEnd && pNext != null && pNext !== p) {
              const availV = expectedTritoneResolutionPcs(mod12(p), keyCtx).filter(pc => nextChord.pcsSet.has(pc));
              if ((!allowSoftFallback || vId === topVoiceId) && availV.length > 0 && !(availV.includes(mod12(pNext)) && Math.abs(pNext - p) <= 2)) {
                return false;
              }
            }
          }
        }
      }
    }

    const hasLowerFloridActive = activeVoiceIds.some(o => isHigherVoice(vId, o) && !fixedVoiceIds.includes(o) && entrySteps[o] <= s);
    if (isLowestHere && !hasLowerFloridActive) {
      if (b === 0 && mod12(p) !== chord.bassPc) return false;
      const pSurroundedBySteps = isSpanSurroundedBySteps(fig.spans, pNext, s, qPerBar);
      for (const fId of fixedVoiceIds) {
        const fSt = fixedPiece.voices[fId].atStep[s];
        if (!fSt) continue;
        if (mod12(fSt.pitch - p) === 5) {
          const fIsSus = fSt.isTiedAcrossBar && !chord.pcsSet.has(mod12(fSt.pitch));
          if (!fIsSus && !pSurroundedBySteps && !chord.isSeventh) return false;
        }
      }
    }
  }

  const extPitches = [...fig.pitchesByBeat, pNext];
  const isNextLast = (m + 1) === (measures - 1);
  for (const fId of fixedVoiceIds) {
    let prevV = null;
    let prevF = null;
    let prevWasP5 = false, prevWasP8 = false;
    const recentP5 = [];
    const recentP8 = [];
    const isOuterPair = (vId === topVoiceId && fId === botVoiceId) || (fId === topVoiceId && vId === botVoiceId);
    for (let k = 0; k < qPerBar + 1; k++) {
      const s = mStart + k;
      const curV = extPitches[k];
      const fSt = fixedPiece.voices[fId].atStep[s];
      const curF = fSt ? fSt.pitch : null;
      if (curV === null || curF === null) continue;
      if (prevV !== null && prevF !== null && (curV !== prevV || curF !== prevF)) {
        if (prevWasP5) recentP5.push({ endK: k, v: prevV, f: prevF });
        if (prevWasP8) recentP8.push({ endK: k, v: prevV, f: prevF });

        const prevMod = mod12(Math.abs(prevV - prevF));
        const curMod = mod12(Math.abs(curV - curF));
        const prevP8 = prevMod === 0;
        const curP8 = curMod === 0;
        const prevP5 = prevMod === 7 && analyzeInterval(Math.min(prevV, prevF), Math.max(prevV, prevF), keyCtx).simpleGeneric === 5;
        const curP5 = curMod === 7 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5;
        const prevD5 = prevMod === 6 && analyzeInterval(Math.min(prevV, prevF), Math.max(prevV, prevF), keyCtx).simpleGeneric === 5;

        if ((prevP8 && curP8) || (prevP5 && curP5) || (prevD5 && curP5)) return false;
        if (numVoices === 2 && prevP5 && curMod === 6 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5) return false;

        // §64 [RED] Suspension resolution doubling via similar motion to 8ve/unison!
        const dV = curV - prevV;
        const dF = curF - prevF;
        if (k === (qPerBar === 3 ? 1 : 2) && curP8 && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF) && fSt?.isOnset) {
          const prevFSt = fixedPiece.voices[fId].atStep[s - 1];
          if (prevFSt?.isTiedAcrossBar && !chord.pcsSet.has(mod12(prevFSt.pitch))) {
            return false;
          }
        }

        // §44 Hidden 5th/8ve between outer voices crossing barline into beat 1 (RED only when upper leaps; step is YELLOW!)
        if (k === qPerBar && isOuterPair && chord !== nextChord && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF) && (curP5 || curP8) && curV !== curF) {
          const upperStep = (vId === topVoiceId ? Math.abs(dV) : Math.abs(dF)) <= 2;
          if (!upperStep) return false;
        }
        // §43 Separated 5ths/8ves: hard-reject only outer/2v similar-motion Beat-1 with gap <= 2 quarters!
        if (k === qPerBar && (isOuterPair || numVoices === 2) && curP5) {
          for (const e of recentP5) {
            if ((qPerBar - e.endK) <= 2 && (curV !== e.v || curF !== e.f)) {
              const netContra = Math.sign(curV - e.v) === -Math.sign(curF - e.f) && curV !== e.v;
              if (!netContra) return false;
            }
          }
        }
        if (k === qPerBar && (isOuterPair || numVoices === 2) && curP8) {
          for (const e of recentP8) {
            if ((qPerBar - e.endK) <= 2 && (curV !== e.v || curF !== e.f)) {
              const netContra = Math.sign(curV - e.v) === -Math.sign(curF - e.f) && curV !== e.v;
              if (!netContra) return false;
            }
          }
        }
      }
      if (k < qPerBar && (prevV === null || curV !== prevV || curF !== prevF)) {
        const cm = mod12(Math.abs(curV - curF));
        prevWasP8 = (cm === 0);
        prevWasP5 = (cm === 7 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5);
      }
      prevV = curV;
      prevF = curF;
    }
  }

  void measures;
  void allowSoftFallback;
  return true;
}

function diatonicPosFlorid(pitch, keyCtx) {
  return diatonicPos(pitch, keyCtx);
}

/**
 * What one voice's own line costs when these notes follow. Each rule is a function of its own that adds to
 * the cost it is handed, see checkAndScoreMeasureCoupling. `ok` is false for a line that is not allowed.
 */
function checkAndScoreCrossBarHistory(
  vId, role, prevHist, prevSpans, newSpans, pNext, m, measures, chord, isNextLast, isTopVoice, isBotVoice,
  prevMaxPitch, prevMaxCount, keyCtx, allowSoftFallback, isBestEffort = false, qPerBar = 4
) {
  const added = newSpans.map(sp => sp.pitch);
  if (added.length === 0) {
    return { ok: true, cost: 0, newHist: prevHist, maxPitch: prevMaxPitch, maxCount: prevMaxCount };
  }
  const newHist = prevHist.concat(added);
  const run = {
    line: pNext !== null ? newHist.concat(pNext) : newHist, known: prevHist.length, added, prevHist, prevSpans, role, m, measures, chord,
    startsBar: newSpans[0].startStep % qPerBar === 0, isNextLast, isTopVoice, isBotVoice, keyCtx, qPerBar,
    allowSoftFallback, isBestEffort, forbidden: isBestEffort ? 10000 : Infinity,
  };
  let cost = m === 0 ? openingHighNoteCost(vId, Math.max(...added)) : 0;
  cost = scoreNarrowRuns(run, cost);
  if (cost !== Infinity) cost = scoreCrossBarIntervals(run, cost);
  if (cost !== Infinity) cost = scoreConsecutiveLeaps(run, cost);
  if (cost !== Infinity) cost = scoreLeapBalance(run, cost);
  if (cost === Infinity) return NOT_ALLOWED;
  cost = scoreLeapDensity(run, cost);
  cost = scoreTurning(run, cost);
  cost = scoreRepetition(run, cost);
  cost = scoreTritoneOutline(run, cost);
  if (cost === Infinity) return NOT_ALLOWED;
  cost = scoreStagnation(run, cost);
  cost = scoreOuterTonicAndScales(run, cost);

  // Prefer smooth stepwise cadential approach in upper/inner voices!
  if (isNextLast && !isBotVoice && pNext !== null && added.length > 0) {
    const cadDist = Math.abs(pNext - added[added.length - 1]);
    if (cadDist <= 2) cost -= 18;
    else if (cadDist >= 5) cost += 50 + (cadDist - 5) * 14;
  }

  let maxPitch = prevMaxPitch;
  let maxCount = prevMaxCount;
  const checkClimaxNotes = isNextLast && pNext !== null ? [...added, pNext] : added;
  for (const p of checkClimaxNotes) {
    if (p > maxPitch) {
      maxPitch = p;
      maxCount = 1;
    } else if (p === maxPitch) {
      maxCount += 1;
      cost += isTopVoice ? 340 : 250;
    }
  }

  return { ok: true, cost, newHist, maxPitch, maxCount };
}

const NOT_ALLOWED = Object.freeze({ ok: false });

/** §32Da [RED] Five consecutive notes within two semitones */
function scoreNarrowRuns({ line, known, forbidden }, cost) {
  for (let i = Math.max(0, known - 4); i + 5 <= line.length; i++) {
    let lo = line[i], hi = line[i];
    for (let k = i + 1; k < i + 5; k++) {
      if (line[k] < lo) lo = line[k];
      if (line[k] > hi) hi = line[k];
    }
    if (hi - lo <= 2) {
      cost += forbidden;
    }
  }
  return cost;
}

/** The intervals around the barline: leaps of a fifth, sixth or octave and the entry of melodic minor VI#/VII♮ */
function scoreCrossBarIntervals({ line, known, startsBar, keyCtx, chord, forbidden, allowSoftFallback, isBestEffort }, cost) {
  if (keyCtx.isMinor && known > 0 && startsBar) {
    const prevLast = line[known - 1];
    const p0 = line[known];
    if (chord.pcsSet.has(mod12(p0))) {
      if (mod12(p0) === keyCtx.raised6Pc && (p0 - prevLast <= 0 || p0 - prevLast > 2)) cost += 590;
      if (mod12(p0) === keyCtx.natural7Pc && (p0 - prevLast >= 0 || p0 - prevLast < -2)) cost += 590;
    }
  }

  for (let i = Math.max(0, known - 2); i + 2 < line.length; i++) {
    const p0 = line[i];
    const p1 = line[i + 1];
    const p2 = line[i + 2];
    const iv1 = analyzeInterval(p0, p1, keyCtx);
    const iv2 = analyzeInterval(p1, p2, keyCtx);

    if (iv1.genericInterval >= 6 && Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned)) {
      cost += forbidden;
    }
    // §25 [RED] 6th/8ve leap MUST also be prepared by opposite motion immediately before!
    if (iv2.genericInterval >= 6 && Math.sign(iv1.semiSigned) !== -Math.sign(iv2.semiSigned)) {
      cost += forbidden;
    }
    if (iv1.genericInterval >= 3 && iv2.genericInterval >= 3 && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned)) {
      const totalSpan = Math.abs(p2 - p0);
      if (totalSpan >= 10 || totalSpan === 6) {
        // §25 [RED] Two unidirectional leaps outlining a 7th/tritone/wide span — NEVER allow in strict or expanded!
        cost += forbidden;
      } else {
        if (!allowSoftFallback && !isBestEffort) return Infinity;
        cost += 580;
      }
    }
    if (iv1.genericInterval >= 6 && iv2.genericInterval >= 6) {
      cost += 580; // §28D
    }
    // §25 Check 5th leap across barline without immediate opposite motion (Y25_LEAPS.fifth is GREEN)
    if (iv1.genericInterval === 5 && Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned)) {
      const oppBef = i > 0 && Math.sign(p0 - line[i - 1]) === -Math.sign(iv1.semiSigned);
      const oppAfter1 = (i + 3 < line.length) && Math.sign(line[i + 3] - p2) === -Math.sign(iv1.semiSigned);
      if (!(oppBef && oppAfter1)) cost += 38;
    }
    // Reward cross-barline opposite stepwise compensation after a leap!
    if (iv1.genericInterval >= 4 && iv2.genericInterval === 2 && Math.sign(iv2.semiSigned) === -Math.sign(iv1.semiSigned)) {
      cost -= 14;
    }
    // Reward cross-barline smooth scalar continuation!
    if (iv1.genericInterval === 2 && iv2.genericInterval === 2 && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned)) {
      cost -= 7;
    }
  }
  return cost;
}

/** §25 Consecutive leaps across the barline (SP2/SP3: at most two, ignoring at most one third) */
function scoreConsecutiveLeaps({ line, known, keyCtx, allowSoftFallback, isBestEffort }, cost) {
  for (let i = Math.max(0, known - 4); i + 3 < line.length; i++) {
    const ivA = analyzeInterval(line[i], line[i + 1], keyCtx);
    const ivB = analyzeInterval(line[i + 1], line[i + 2], keyCtx);
    const ivC = analyzeInterval(line[i + 2], line[i + 3], keyCtx);
    if (ivA.genericInterval >= 3 && ivB.genericInterval >= 3 && ivC.genericInterval >= 3) {
      const thirds = (ivA.genericInterval === 3 ? 1 : 0) + (ivB.genericInterval === 3 ? 1 : 0) + (ivC.genericInterval === 3 ? 1 : 0);
      if (thirds === 0) {
        // §25 >2 consecutive leaps without a 3rd is YELLOW (Y25_LEAPS), NOT RED! Reject in strict, penalize in expanded.
        if (!allowSoftFallback && !isBestEffort) return Infinity;
        cost += 640;
      } else {
        cost += 220;
        if (i + 4 < line.length) {
          const ivD = analyzeInterval(line[i + 3], line[i + 4], keyCtx);
          if (ivD.genericInterval >= 3) {
            const thirds4 = thirds + (ivD.genericInterval === 3 ? 1 : 0);
            if (4 - Math.min(thirds4, 1) > 2) {
              if (!allowSoftFallback && !isBestEffort) return Infinity;
              cost += 640; // Y25_LEAPS (> 2 consecutive leaps ignoring at most one 3rd!)
            }
          }
        }
      }
    }
  }
  return cost;
}

/** A closing leap may be balanced by what came before it instead */
function leapPreparedBefore(line, i, keyCtx, { posStart, leapDir, loPos, hiPos, maxWin, minVisited, minRet }) {
  const preVis = new Set();
  let bestPre = 0;
  let hasPreStep = false;
  for (let k = i - 1; k >= Math.max(0, i - maxWin); k--) {
    const pos = diatonicPosFlorid(line[k], keyCtx);
    const side = (pos - posStart) * leapDir;
    if (side < -1 || (side < 0 && k < i - 1)) break;
    const ivN = analyzeInterval(line[k], line[k + 1], keyCtx);
    if (Math.sign(ivN.semiSigned) === -leapDir) {
      if (ivN.genericInterval === 2) hasPreStep = true;
      if (pos >= loPos && pos <= hiPos && pos !== posStart) preVis.add(pos);
      if (side > bestPre) bestPre = side;
    }
  }
  return preVis.size >= minVisited && bestPre >= minRet && hasPreStep;
}

/** §25.2-4 Leaps of a sixth or octave must be balanced (RED), those of a fifth should be, across the whole voice */
function scoreLeapBalance({ line, known, role, m, measures, isNextLast, isBotVoice, keyCtx, qPerBar, forbidden }, cost) {
  const notesPerBar = (role === 'sp3' || qPerBar === 3) ? qPerBar : 2;
  const remFutureNotes = Math.max(0, (measures - 2 - m) * notesPerBar);
  const compScanStart = Math.max(0, known - 14);
  for (let i = compScanStart; i < line.length - 1; i++) {
    const pA = line[i], pB = line[i + 1];
    if (pA === pB) continue;
    const semiAbs = Math.abs(pB - pA);
    if (semiAbs < 7) continue;
    const iv = analyzeInterval(pA, pB, keyCtx);
    if (iv.genericInterval < 5) continue;
    if (i > 0 && Math.abs(pA - line[i - 1]) > semiAbs) continue;
    if (i + 2 < line.length && Math.abs(line[i + 2] - pB) > semiAbs) continue;

    const isBassFinal5th = isBotVoice && iv.genericInterval === 5 && isNextLast && i === line.length - 2;
    if (isBassFinal5th) continue;

    const posStart = diatonicPosFlorid(pA, keyCtx);
    const posLand = diatonicPosFlorid(pB, keyCtx);
    const spanSteps = Math.abs(posLand - posStart);
    const leapDir = Math.sign(pB - pA);
    const maxWin = iv.genericInterval === 5 ? 8 : (iv.genericInterval === 6 ? 10 : 14);
    const maxOmit = spanSteps <= 5 ? 2 : 3;
    const minVisited = Math.max(2, spanSteps - maxOmit);
    const minRet = spanSteps >= 7 ? spanSteps - 2 : spanSteps - 1;
    const loPos = Math.min(posStart, posLand);
    const hiPos = Math.max(posStart, posLand);

    const visited = new Set();
    let bestRet = 0;
    let hasOppStep = false;
    let aborted = false;
    let compensated = false;
    const endK = Math.min(line.length - 1, i + 1 + maxWin);

    for (let k = i + 2; k <= endK; k++) {
      const pos = diatonicPosFlorid(line[k], keyCtx);
      const stepIv = analyzeInterval(line[k - 1], line[k], keyCtx);
      const mDir = Math.sign(stepIv.semiSigned);
      const immNeighbor = k === i + 2 && role === 'sp3' && Math.abs(pos - posLand) === 1
        && k + 1 < line.length && line[k + 1] === pB;
      if (!immNeighbor && (pos - posLand) * leapDir > 0) {
        aborted = true;
        break;
      }
      if (mDir === -leapDir) {
        if (stepIv.genericInterval === 2) hasOppStep = true;
        if (pos >= loPos && pos <= hiPos && pos !== posLand) visited.add(pos);
        const ret = (posLand - pos) * leapDir;
        if (ret > bestRet) bestRet = ret;
      }
      if (visited.size >= minVisited && bestRet >= minRet && hasOppStep) {
        compensated = true;
        break;
      }
    }

    if (!compensated) {
      const notesElapsed = (line.length - 1) - (i + 1);
      const missingVisits = Math.max(0, minVisited - visited.size);
      const missingRet = bestRet < minRet ? 1 : 0;
      const minNotesNeeded = Math.max(missingVisits, missingRet, hasOppStep ? 0 : 1);
      const cannotFinish = aborted || (notesElapsed >= maxWin) || (remFutureNotes === 0) || (remFutureNotes < minNotesNeeded);
      if (cannotFinish) {
        const mayBePrepared = isNextLast && (i >= line.length - 3 || (remFutureNotes === 0 && spanSteps >= 5 && bestRet >= 4 && visited.size >= 2 && hasOppStep));
        const preOk = mayBePrepared && leapPreparedBefore(line, i, keyCtx, { posStart, leapDir, loPos, hiPos, maxWin, minVisited, minRet });
        if (!preOk) {
          if (iv.genericInterval >= 6) {
            cost += forbidden; // Never allow RED uncompensated 6th/8ve leap!
          } else {
            cost += 38; // Y25_LEAPS.fifth (GREEN)
          }
        }
      }
    }
  }
  return cost;
}

/** §25 Leap density (> 6 leaps in 10 notes / > 8 leaps in 15 notes in SP2/SP3) & §27 repeated octave leap */
function scoreLeapDensity({ line }, cost) {
  if (line.length >= 10) {
    let l10 = 0;
    for (let k = line.length - 9; k < line.length; k++) {
      if (Math.abs(line[k] - line[k - 1]) >= 3) l10++;
    }
    if (l10 > 6) cost += 620;
    else if (l10 === 6) cost += 145; // proactive cushion before crossing the >6/10 Y25_LEAPS cliff!
    else if (l10 === 5) cost += 42;
  }
  if (line.length >= 15) {
    let l15 = 0;
    for (let k = line.length - 14; k < line.length; k++) {
      if (Math.abs(line[k] - line[k - 1]) >= 3) l15++;
    }
    if (l15 > 8) cost += 620;
    else if (l15 === 8) cost += 145;
    else if (l15 === 7) cost += 42;
  }
  let octLeaps = 0;
  for (let k = 1; k < line.length; k++) {
    if (Math.abs(line[k] - line[k - 1]) === 12) octLeaps++;
  }
  if (octLeaps >= 2) cost += 585;
  return cost;
}

/** §32Aa Motions back and forth: a repeated two-note motif in SP2 (YELLOW), oscillating quarters in SP3 */
function scoreTurning({ line, known, added, role }, cost) {
  for (let i = Math.max(0, known - 3); i + 3 < line.length; i++) {
    if (line[i] === line[i + 2] && line[i + 1] === line[i + 3] && line[i] !== line[i + 1]) {
      cost += (role === 'sp2') ? 590 : 260;
    }
  }

  if (role === 'sp3') {
    const boundary = known;
    // Include the incoming boundary once its two new notes are known, or the
    // outgoing boundary when the next downbeat completes the pattern.
    for (let i = Math.max(0, boundary - 1); i + 2 < line.length; i++) {
      if (i !== boundary - 1 && i + 2 !== boundary + added.length) continue;
      const step = Math.abs(line[i + 1] - line[i]);
      if (line[i] === line[i + 2] && step >= 1 && step <= 2) cost += 24;
    }
    for (let i = Math.max(0, boundary - 3); i + 4 < line.length; i++) {
      const d1 = Math.sign(line[i + 1] - line[i]);
      const d2 = Math.sign(line[i + 2] - line[i + 1]);
      const d3 = Math.sign(line[i + 3] - line[i + 2]);
      const d4 = Math.sign(line[i + 4] - line[i + 3]);
      if (d1 !== 0 && d2 === -d1 && d3 === -d2 && d4 === -d3) cost += 36;
    }
  }
  return cost;
}

/** Repeating an identical florid bar from anywhere earlier in the piece, or hammering the same pitches */
function scoreRepetition({ prevHist, prevSpans, added, m, qPerBar }, cost) {
  if (added.length >= 2 && prevSpans && prevSpans.length >= added.length) {
    for (let pm = 0; pm < m; pm++) {
      const b0 = pm * qPerBar, b1 = b0 + qPerBar;
      let len = 0;
      let same = true;
      for (let sIdx = 0; sIdx < prevSpans.length; sIdx++) {
        const sp = prevSpans[sIdx];
        if (sp.startStep < b0) continue;
        if (sp.startStep >= b1) break;
        if (len >= added.length || sp.pitch !== added[len]) { same = false; break; }
        len++;
      }
      if (same && len === added.length) {
        cost += (pm === m - 1) ? 160 : (pm === m - 2 ? 110 : 85);
        break;
      }
    }
  }

  // Pitch-frequency saturation across the voice (prevents hammering A3 / A4 in every bar)
  const totalSoFar = prevHist.length + added.length;
  if (totalSoFar >= 8) {
    const capCount = Math.max(3, Math.floor(totalSoFar * 0.22));
    for (const p of added) {
      let seen = 0;
      for (let k = 0; k < prevHist.length; k++) if (prevHist[k] === p) seen++;
      if (seen >= capCount) cost += (seen - capCount + 1) * 20;
    }
  }
  return cost;
}

/** §28 Exposed tritone outline of three or four notes across the barline (its continuation decides, unless the piece ends) */
function scoreTritoneOutline({ line, known, isNextLast, keyCtx, forbidden }, cost) {
  for (const w of [3, 4]) {
    for (let i = Math.max(0, known - w); i + w <= line.length; i++) {
      if (Math.abs(line[i + w - 1] - line[i]) !== 6) continue;
      if (!isNextLast && i + w === line.length) continue; // continuation note chosen in next bar; checked at m+1!
      const dir = Math.sign(line[i + w - 1] - line[i]);
      const loTri = Math.min(line[i], line[i + w - 1]);
      const hiTri = Math.max(line[i], line[i + w - 1]);
      let mono = true;
      let strictExtrema = true;
      for (let k = i; k < i + w - 1; k++) {
        const d = Math.sign(line[k + 1] - line[k]);
        if (d !== dir) mono = false;
      }
      for (let k = i + 1; k < i + w - 1; k++) {
        if (line[k] <= loTri || line[k] >= hiTri) { strictExtrema = false; break; }
      }
      if (!mono && !strictExtrema) continue;
      const prevIv28 = i > 0 ? analyzeInterval(line[i - 1], line[i], keyCtx) : null;
      const prevSameStep = prevIv28 !== null
        && Math.sign(line[i] - line[i - 1]) === dir
        && prevIv28.genericInterval === 2 && !prevIv28.isAugOrDim;
      const endsAtFinalWhole = isNextLast && (i + w === line.length);
      const nextIv28 = (!endsAtFinalWhole && i + w < line.length)
        ? analyzeInterval(line[i + w - 1], line[i + w], keyCtx)
        : null;
      const nextSameStep = nextIv28 !== null
        && Math.sign(line[i + w] - line[i + w - 1]) === dir
        && nextIv28.genericInterval === 2 && !nextIv28.isAugOrDim;
      if (!prevSameStep && !nextSameStep) {
        // §28B: Allowed if surrounded by opposite motion AND both tritone notes resolve per table!
        const oppBefore = i > 0 && Math.sign(line[i] - line[i - 1]) === -dir;
        const oppAfter = !endsAtFinalWhole && (i + w < line.length) && Math.sign(line[i + w] - line[i + w - 1]) === -dir;
        const tFirst = expectedTritoneResolutionPcs(mod12(line[i]), keyCtx);
        const tLast = expectedTritoneResolutionPcs(mod12(line[i + w - 1]), keyCtx);
        const ok28B = oppBefore && oppAfter
          && tFirst.length > 0 && tFirst.includes(mod12(line[i - 1])) && Math.abs(line[i] - line[i - 1]) <= 2
          && tLast.length > 0 && tLast.includes(mod12(line[i + w])) && Math.abs(line[i + w] - line[i + w - 1]) <= 2;
        if (!ok28B) {
          cost += forbidden;
        }
      }
    }
  }
  return cost;
}

/** Soft checks: §32Db/c stagnation within a third or fourth, §32B one pitch five times in nine notes */
function scoreStagnation({ line, role }, cost) {
  const stag3Len = role === 'sp2' ? 8 : 9;
  if (line.length >= stag3Len) {
    const tail = line.slice(-stag3Len);
    if (Math.max(...tail) - Math.min(...tail) <= 4) cost += 580;
  }
  const stag4Len = role === 'sp3' ? 12 : 11;
  if (line.length >= stag4Len) {
    const tail12 = line.slice(-stag4Len);
    if (Math.max(...tail12) - Math.min(...tail12) <= 5) cost += 580;
  }
  if (line.length >= 9) {
    const tail9 = line.slice(-9);
    const counts = new Map();
    for (const p of tail9) counts.set(p, (counts.get(p) || 0) + 1);
    for (const c of counts.values()) {
      if (c >= 5) { cost += 40; break; } // Y32_MELODY.frequency (GREEN)
      if (c === 4) cost += 55;
    }
  }
  return cost;
}

/** Outer voices: §32Ca/b tonic too often (the final whole note does not count). All voices: long scales in one direction */
function scoreOuterTonicAndScales({ line, known, role, added, isNextLast, isTopVoice, isBotVoice, keyCtx }, cost) {
  if (isTopVoice || isBotVoice) {
    const nonFin = isNextLast ? line.slice(0, known + added.length) : line;
    for (let i = Math.max(0, known - 5); i + 6 <= nonFin.length; i++) {
      let tc = 0;
      for (let k = i; k < i + 6; k++) if (mod12(nonFin[k]) === keyCtx.root) tc++;
      if (tc >= 3) { cost += 40; break; } // Y32_MELODY.tonic (GREEN)
    }
    for (let i = Math.max(0, known - 11); i + 12 <= nonFin.length; i++) {
      let tc = 0;
      for (let k = i; k < i + 12; k++) if (mod12(nonFin[k]) === keyCtx.root) tc++;
      if (tc >= 4) { cost += 40; break; } // Y32_MELODY.tonic (GREEN)
    }
  }

  const maxUni = role === 'sp3' ? 9 : 7;
  let uni = 0, uDir = 0;
  for (let i = Math.max(1, line.length - 13); i < line.length; i++) {
    const diff = line[i] - line[i - 1];
    if (Math.abs(diff) <= 2 && diff !== 0) {
      const d = Math.sign(diff);
      if (d === uDir) uni++;
      else { uDir = d; uni = 1; }
      if (uni > maxUni) cost += 580;
    } else {
      uni = 0; uDir = 0;
    }
  }
  return cost;
}

/**
 * Motion between two voices through one bar and into the next downbeat:
 * parallels, separated and hidden perfects, overlap. Depends on these two
 * voices alone. Returns null for a forbidden motion.
 */
function scorePairMotion(bar, state, picked, uId, lId, isAdjPair) {
  const {
    mStart, isNextLast, chord, nextChord, topVoiceId, botVoiceId, numVoices, intervalBetween, scratch, isBestEffort, qPerBar,
  } = bar;
  const { pitchAt, onsetAt, chordToneAt } = scratch;
  let cost = 0;
  const rejectOrPen = (pts = 10000) => {
    if (!isBestEffort) return true;
    cost += pts;
    return false;
  };
  const isPassing = (vId, s) => picked[vId] !== undefined
    && isFloridUpbeatPassingCT(picked[vId].fig.spans, picked[vId].pNext, s, intervalBetween, qPerBar);

  const isOuter = uId === topVoiceId && lId === botVoiceId;
  const prevPerf = state.lastPerf[`${uId}-${lId}`];
  let perfInfo = prevPerf
    ? {
      recentP5: prevPerf.recentP5 ? [...prevPerf.recentP5] : [],
      recentP8: prevPerf.recentP8 ? [...prevPerf.recentP8] : [],
      curIsP5: prevPerf.curIsP5,
      curIsP8: prevPerf.curIsP8,
      curStart: prevPerf.curStart,
      curU: prevPerf.curU,
      curL: prevPerf.curL,
      curHasNct: prevPerf.curHasNct,
      curHasPassCT: prevPerf.curHasPassCT || false,
      curUOnset: prevPerf.curUOnset,
      curLOnset: prevPerf.curLOnset,
    }
    : { recentP5: [], recentP8: [], curIsP5: false, curIsP8: false, curStart: -99, curU: 0, curL: 0, curHasNct: false, curHasPassCT: false, curUOnset: false, curLOnset: false };

  for (let k = 0; k < qPerBar + 1; k++) {
    const s = mStart + k;
    const currU = pitchAt[k][uId];
    const currL = pitchAt[k][lId];
    if (currU === null || currL === null) continue;

    const prevU = k > 0 ? pitchAt[k - 1][uId] : (state.prevStepPitches?.[uId] ?? null);
    const prevL = k > 0 ? pitchAt[k - 1][lId] : (state.prevStepPitches?.[lId] ?? null);
    const pitchPairChanged = prevU !== null && prevL !== null && (currU !== prevU || currL !== prevL);

    // Close previous active P5/P8 interval when the pitch pair changes (exact §43 endStep; keep ALL within < 1 measure!)
    if (pitchPairChanged) {
      if (perfInfo.curIsP5) {
        perfInfo.recentP5.push({
          start: perfInfo.curStart, end: s, u: perfInfo.curU, l: perfInfo.curL,
          hasNct: perfInfo.curHasNct, hasPassCT: perfInfo.curHasPassCT, uOnset: perfInfo.curUOnset, lOnset: perfInfo.curLOnset,
        });
        perfInfo.recentP5 = perfInfo.recentP5.filter(e => (s - e.end) < qPerBar);
      }
      if (perfInfo.curIsP8) {
        perfInfo.recentP8.push({
          start: perfInfo.curStart, end: s, u: perfInfo.curU, l: perfInfo.curL,
          hasNct: perfInfo.curHasNct, hasPassCT: perfInfo.curHasPassCT, uOnset: perfInfo.curUOnset, lOnset: perfInfo.curLOnset,
        });
        perfInfo.recentP8 = perfInfo.recentP8.filter(e => (s - e.end) < qPerBar);
      }
    }

    if (k > 0 && prevU !== null && prevL !== null && (onsetAt[k][uId] || onsetAt[k][lId])) {
      const dU = currU - prevU;
      const dL = currL - prevL;
      if (dU !== 0 || dL !== 0) {
        const prevDiff = Math.abs(prevU - prevL);
        const currDiff = Math.abs(currU - currL);
        const prevMod = mod12(prevDiff);
        const currMod = mod12(currDiff);

        const prevP8 = prevMod === 0;
        const currP8 = currMod === 0;
        const prevP5 = prevMod === 7 && intervalBetween(Math.min(prevU, prevL), Math.max(prevU, prevL)).simpleGeneric === 5;
        const currP5 = currMod === 7 && intervalBetween(Math.min(currU, currL), Math.max(currU, currL)).simpleGeneric === 5;
        const prevD5 = prevMod === 6 && intervalBetween(Math.min(prevU, prevL), Math.max(prevU, prevL)).simpleGeneric === 5;

        if (((prevP8 && currP8) || (prevP5 && currP5) || (prevD5 && currP5)) && rejectOrPen(10000)) return null;
        if (numVoices === 2 && prevP5 && currMod === 6 && intervalBetween(Math.min(currU, currL), Math.max(currU, currL)).simpleGeneric === 5 && rejectOrPen(10000)) return null;

        if ((prevDiff === 1 || prevDiff === 2) && (currDiff === 1 || currDiff === 2)) {
          if (currDiff === 1 && rejectOrPen(10000)) return null;
          cost += 585;
        }

        const sim = dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL);
        // §50 Voice overlapping penalty when both voices articulate simultaneously in similar motion
        // (includes leaving unison e.g. F4/F4 -> G4/C5, and §50 Exc. 1: 4v adjacent gapless touching allowed!)
        if (sim && onsetAt[k][uId] && onsetAt[k][lId]) {
          const normalOrd = prevU >= prevL && currU >= currL;
          const crossedOrd = prevL > prevU && currL > currU;
          if (normalOrd || crossedOrd) {
            const hiPrev = normalOrd ? prevU : prevL;
            const loPrev = normalOrd ? prevL : prevU;
            const hiCurr = normalOrd ? currU : currL;
            const loCurr = normalOrd ? currL : currU;
            const strictOv = loCurr > hiPrev || hiCurr < loPrev;
            const touchOv = !strictOv && (loCurr === hiPrev || hiCurr === loPrev);
              if (strictOv || (touchOv && !(numVoices >= 4 && isAdjPair))) {
              cost += 640;
            }
          }
        }
        if (sim && currDiff === 0) {
          const allowedFinalU = k === qPerBar && isNextLast && Math.abs(prevU >= prevL ? dU : dL) <= 2;
          if (!allowedFinalU) {
            if (k === qPerBar && rejectOrPen(10000)) return null;
            cost += 590;
          }
        }
        if (sim && (currP5 || currP8) && currDiff > 0) {
          if (isOuter) {
            const diffChord = k === qPerBar && chord !== nextChord;
            if (diffChord) {
              const allowedFinal8ve = k === qPerBar && isNextLast && currP8 && Math.abs(dU) <= 2;
              if (!allowedFinal8ve) {
                if (Math.abs(dU) > 2) {
                  if (rejectOrPen(10000)) return null; // R44_HIDDEN_OUT.leap [RED]
                } else {
                  cost += 540; // R44_HIDDEN_OUT.step [YELLOW]
                }
              }
            }
          } else if (Math.abs(dU) > 2 && Math.abs(dL) > 2) {
            const hasCommonPrev = chord.pcsSet.has(mod12(currU)) || chord.pcsSet.has(mod12(currL));
            if (!hasCommonPrev) cost += 590; // §45 Y44_UPBEAT_OUT
          }
        }

        // §43 Separated 5ths/8ves: check ALL recent P5/P8 intervals ending within < 1 measure (matching validator §43A-C & double-oblique!)
        const checkSeparatedPerf = (recentList) => {
          for (const e of recentList) {
            if ((s - e.end) < qPerBar && (currU !== e.u || currL !== e.l)) {
              const netContrary = Math.sign(currU - e.u) === -Math.sign(currL - e.l) && currU !== e.u;
              if (k === qPerBar) {
                const isHardBat = (isOuter || numVoices === 2) && !netContrary && (s - e.end) <= 2;
                if (!(isNextLast && netContrary)) {
                  if (isHardBat && rejectOrPen(10000)) return false;
                  cost += 540; // R43_BATTUTA.inner [YELLOW]
                  break;
                }
              } else {
                const excA = netContrary && !(onsetAt[k][uId] && onsetAt[k][lId]);
                const excC = (s % qPerBar) !== (e.start % qPerBar);
                const excDoubleOblique = (e.start % qPerBar !== 0)
                  && ((e.uOnset && !e.lOnset && !onsetAt[k][uId] && onsetAt[k][lId])
                    || (!e.uOnset && e.lOnset && onsetAt[k][uId] && !onsetAt[k][lId]));
                const excB = e.hasNct || e.hasPassCT || !chordToneAt[k][uId] || !chordToneAt[k][lId] || isPassing(uId, s) || isPassing(lId, s);
                if (!excA && !excB && !excC && !excDoubleOblique) {
                  if (numVoices < 4 && rejectOrPen(10000)) return false;
                  cost += 680;
                  break;
                } else if (!excC && !netContrary) {
                  cost += 35;
                }
              }
            }
          }
          return true;
        };
        if (currP5 && !checkSeparatedPerf(perfInfo.recentP5)) return null;
        if (currP8 && !checkSeparatedPerf(perfInfo.recentP8)) return null;

        // §37 Strong outer-voice contrary preference on beat 1 (directly targets G37_SIMILAR!)
        if (k === qPerBar && isOuter) {
          if (dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL)) cost -= OUTER_CREDIT;
          else if (sim) cost += 255;
        }
      }
    }

    if (k < qPerBar && (prevU === null || prevL === null || pitchPairChanged)) {
      const diffMod = mod12(Math.abs(currU - currL));
      perfInfo.curIsP8 = (diffMod === 0);
      perfInfo.curIsP5 = (diffMod === 7 && intervalBetween(Math.min(currU, currL), Math.max(currU, currL)).simpleGeneric === 5);
      perfInfo.curStart = s;
      perfInfo.curU = currU;
      perfInfo.curL = currL;
      perfInfo.curHasNct = !chordToneAt[k][uId] || !chordToneAt[k][lId];
      perfInfo.curHasPassCT = isPassing(uId, s) || isPassing(lId, s);
      perfInfo.curUOnset = onsetAt[k][uId];
      perfInfo.curLOnset = onsetAt[k][lId];
    }
  }

  perfInfo.recentP5 = perfInfo.recentP5.filter(e => ((mStart + qPerBar) - e.end) < qPerBar);
  perfInfo.recentP8 = perfInfo.recentP8.filter(e => ((mStart + qPerBar) - e.end) < qPerBar);
  return { cost, perfInfo };
}

const ROUNDING = 1e-6;
/** The most that contrary outer voices, and later good spacing and the leading tone, can take off the cost of a bar. */
const OUTER_CREDIT = 36;
const laterCredit = numVoices => 30 + 5 * (numVoices - 1);

// How strongly the elaboration hears ahead: enough to break ties, too little to drop a line
// whose flaw the polish can still mend.
const EAR_AHEAD = 0.5;

/** Stage 2 counterpart of movesAsOne (§67): foreign notes struck together, by step, all agreeing with each other. */
function foreignNotesMoveAsOne(foreign, { qPerBar, scratch }, k, bassPitch) {
  const { pitchAt, onsetAt } = scratch;
  if (k === 0 || k >= qPerBar) return false;
  for (const [i, v] of foreign.entries()) {
    const pitch = pitchAt[k][v], before = pitchAt[k - 1][v];
    if (!onsetAt[k][v] || before == null || Math.abs(pitch - before) > 2) return false;
    let after = k + 1;
    while (after < qPerBar && !onsetAt[after][v]) after++;
    if (after - k > 2 || pitchAt[after][v] == null || Math.abs(pitchAt[after][v] - pitch) > 2) return false;
    for (const other of foreign.slice(i + 1)) {
      const low = Math.min(pitch, pitchAt[k][other]), high = Math.max(pitch, pitchAt[k][other]);
      if (dissonantInterval(low, high, low === bassPitch)) return false;
    }
  }
  return true;
}

/** Puts the picked figure of one voice where the coupling reads it. */
function loadFigure({ scratch: { pitchAt, onsetAt, chordToneAt }, nextChord, qPerBar }, vId, { fig, pNext }) {
  for (let k = 0; k < qPerBar; k++) {
    pitchAt[k][vId] = fig.pitchesByBeat[k];
    onsetAt[k][vId] = (fig.onsetMask & (1 << k)) !== 0;
    chordToneAt[k][vId] = (fig.ctMask & (1 << k)) !== 0;
  }
  pitchAt[qPerBar][vId] = pNext;
  onsetAt[qPerBar][vId] = pNext !== null;
  chordToneAt[qPerBar][vId] = pNext !== null && nextChord.pcsSet.has(mod12(pNext));
}

/** What the motion of the listed voice pairs costs, null when one of them is forbidden. */
function scoreMotionsOf(bar, state, picked, pairs, list) {
  let cost = 0;
  for (const { uId, lId, key, isAdj } of list) {
    const motion = motionOfPair(pairs, key, picked[uId]?.fig, picked[lId]?.fig, () => scorePairMotion(bar, state, picked, uId, lId, isAdj));
    if (!motion) return null;
    cost += motion.cost;
  }
  return cost;
}

function motionOfPair(pairs, key, uFig, lFig, score) {
  let known = pairs.get(key);
  if (!known) pairs.set(key, known = new Map());
  let byLower = known.get(uFig);
  if (!byLower) known.set(uFig, byLower = new Map());
  let motion = byLower.get(lFig);
  if (motion === undefined) byLower.set(lFig, motion = score());
  return motion;
}

/**
 * What the voices cost together through one bar, over the `motion` of the voice pairs. The figures must
 * be loaded. Returns null for a forbidden combination, and only a lower bound (`atLeast`) as soon as the
 * cost is certain to exceed `allowed`.
 *
 * The rules live in small functions of their own, each of which adds to the cost it is handed. That is
 * for speed as well: the engine translated one long function again and again, for longer than it ran.
 */
function checkAndScoreMeasureCoupling(bar, state, picked, pairs, motion, snapshot, allowed = Infinity) {
  const { activeVoiceIds, numVoices, scratch: { beat, pitchAt }, qPerBar } = bar;
  const reserve = laterCredit(numVoices) + ROUNDING;
  let cost = motion;
  beat.disbalRun = state.disbalRun || 0;
  for (let k = 0; k < qPerBar + 1; k++) {
    if (cost - reserve > allowed) return { atLeast: cost - reserve };
    if (!readBeat(bar, state, k)) continue;
    cost = scoreHarmonyOfBeat(bar, state, beat, cost);
    if (cost === Infinity) return null;
    cost = scorePairsOfBeat(bar, state, picked, beat, cost);
    if (cost === Infinity) return null;
  }
  cost = scoreParallelMarch(bar, cost);

  if (!snapshot) return { cost };
  const perfUpdates = {};
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const uId = activeVoiceIds[i], lId = activeVoiceIds[j], key = `${uId}-${lId}`;
      if (picked[uId] || picked[lId]) perfUpdates[key] = pairs.get(key).get(picked[uId]?.fig).get(picked[lId]?.fig).perfInfo;
    }
  }
  return {
    cost,
    nextLastPerf: { ...state.lastPerf, ...perfUpdates },
    endStepPitches: pitchAt[qPerBar - 1].slice(),
    nextDisbalRun: beat.disbalRun,
  };
}

const SILENCE = Object.freeze([null, null, null, null, null]);

/** Lays out one beat of the loaded bar for the rules below. Returns false where fewer than two voices sound. */
function readBeat({ activeVoiceIds, chord, nextChord, mStart, qPerBar, scratch }, state, k) {
  const { beat, sounding } = scratch;
  const pitch = scratch.pitchAt[k];
  sounding.length = 0;
  for (const id of activeVoiceIds) if (pitch[id] !== null) sounding.push(id);
  if (sounding.length < 2) return false;
  let lowest = sounding[0];
  for (const v of sounding) if (pitch[v] < pitch[lowest]) lowest = v;
  beat.k = k;
  beat.step = mStart + k;
  beat.isBeat1 = k === 0 || k === qPerBar;
  beat.chord = k < qPerBar ? chord : nextChord;
  beat.pitch = pitch;
  beat.onset = scratch.onsetAt[k];
  beat.tone = scratch.chordToneAt[k];
  beat.before = k > 0 ? scratch.pitchAt[k - 1] : state.prevStepPitches ?? SILENCE;
  beat.lowest = lowest;
  beat.bassPitch = pitch[lowest];
  return true;
}

function scoreHarmonyOfBeat(bar, state, beat, cost) {
  const { keyCtx, qPerBar, m, measures, chord, scratch: { sounding } } = bar;
  const { k } = beat;
  if (bar.suspends) {
    if (k < (qPerBar === 3 ? 1 : 2) || k === qPerBar) cost = scoreSuspensions(bar, beat, cost);
    if (k > 0 && k < qPerBar) cost = scoreResolutions(bar, beat, cost);
    if (cost === Infinity) return cost;
  }
  cost = k === qPerBar ? scoreDownbeat(bar, beat, cost) : scoreSpacing(bar, beat, cost);
  if (cost === Infinity) return cost;
  cost = scoreRegisters(bar, beat, cost);
  if (keyCtx.isMinor && k > 0) cost = scoreFalseRelation(bar, beat, cost);
  if (k < qPerBar && sounding.length >= 3) {
    if (!keyCtx.isAncient) cost = scoreTritoneDoubling(bar, beat, cost);
    cost = scoreForeignNotes(bar, state, beat, cost);
    if (cost === Infinity) return cost;
  }
  cost = scoreLeadingTones(bar, beat, cost);
  if (k === qPerBar - 1 && m === measures - 2 && (keyCtx.hasLeadingTone || chord.usesFictaLeadingTone)) cost = scoreCadence(bar, cost);
  return cost;
}

/** §65 Fn. 44: the note a suspension is about to resolve to must not sound beside it (mirrors validator.js) */
function scoreSuspensions({ voiceRoles, fixedPiece, numVoices, forbidden, scratch: { sounding } }, { step, pitch, tone, lowest }, cost) {
  for (const susId of sounding) {
    if (voiceRoles[susId] !== 'sp4' || tone[susId]) continue;
    const held = fixedPiece.voices[susId]?.atStep[step];
    const resolution = held?.isTiedAcrossBar ? fixedPiece.voices[susId].notes[held.noteIndex + 1] : null;
    if (!resolution) continue;
    const resPc = mod12(resolution.pitch);
    const susPitch = pitch[susId];
    for (const otherId of sounding) {
      if (otherId === susId || mod12(pitch[otherId]) !== resPc) continue;
      const oPitch = pitch[otherId];
      const resBelow = oPitch < susPitch && (susPitch - oPitch) > 2;
      let hasBetween = false;
      for (const midId of sounding) {
        if (midId !== susId && midId !== otherId && pitch[midId] > oPitch && pitch[midId] < susPitch && tone[midId]) hasBetween = true;
      }
      if (!(resBelow && (otherId === lowest || (numVoices >= 4 && hasBetween)))) cost += forbidden;
    }
  }
  return cost;
}

/** §64 [RED] Disturbed suspension resolution: an SP4 resolution must not be clashed by another voice's non-chord tone */
function scoreResolutions({ voiceRoles, forbidden, scratch: { sounding, chordToneAt } }, { k, pitch, tone, before, bassPitch }, cost) {
  const toneBefore = chordToneAt[k - 1];
  for (const susId of sounding) {
    if (voiceRoles[susId] !== 'sp4' || !tone[susId] || toneBefore[susId] || before[susId] == null) continue;
    const resPitch = pitch[susId];
    for (const otherId of sounding) {
      if (otherId === susId || tone[otherId] || voiceRoles[otherId] === 'sp4') continue;
      const oPitch = pitch[otherId];
      const sm = mod12(Math.abs(resPitch - oPitch));
      if (sm === 1 || sm === 2 || sm === 6 || sm === 10 || sm === 11 || (sm === 5 && Math.min(resPitch, oPitch) === bassPitch)) cost += forbidden;
    }
  }
  return cost;
}

/** The harmony on beat 1 of the next bar: bass, completeness (§58) and spacing */
function scoreDownbeat({ voiceRoles, fixedPiece, nextChord, isNextLast, activeVoiceIds, forbidden, scratch: { sounding } }, { step, pitch, tone, lowest, bassPitch }, cost) {
  const lowIsSus = voiceRoles[lowest] === 'sp4' && !tone[lowest];
  if (!lowIsSus && mod12(bassPitch) !== nextChord.bassPc) cost += forbidden;
  if (!isNextLast && sounding.length >= 3) {
    let has3 = false, has1 = false, has5 = false;
    for (const v of sounding) {
      let heard = pitch[v];
      if (voiceRoles[v] === 'sp4' && !tone[v]) {
        const { notes, atStep } = fixedPiece.voices[v];
        const resolution = notes[atStep[step].noteIndex + 1];
        if (!resolution) continue;
        heard = resolution.pitch;
      }
      const pc = mod12(heard);
      if (pc === nextChord.thirdPc) has3 = true;
      if (pc === nextChord.rootPc) has1 = true;
      if (pc === nextChord.fifthPc) has5 = true;
    }
    if (!has3 || (!has1 && !has5)) cost += 590;
    else if (!has1) cost += 255; // G58_FULL_TRIAD.root
    else if (!has5) cost += 200; // G58_FULL_TRIAD.fifth
  }
  for (let idx = 0; idx < activeVoiceIds.length - 1; idx++) {
    const u = activeVoiceIds[idx], l = activeVoiceIds[idx + 1];
    if (!isAdjacentUpperPair(u, l) || pitch[u] == null || pitch[l] == null) continue;
    const gap = pitch[u] - pitch[l];
    if (gap > 12) cost += 54 + (gap - 12) * 14;
    else if (gap >= 3 && gap <= 10) cost -= 5;
  }
  return cost;
}

/** Keeps the alto naturally close to the soprano on every beat, preventing 15-19 semitone chasms */
function scoreSpacing({ activeVoiceIds }, { pitch }, cost) {
  for (let idx = 0; idx < activeVoiceIds.length - 1; idx++) {
    const u = activeVoiceIds[idx], l = activeVoiceIds[idx + 1];
    if (!isAdjacentUpperPair(u, l) || pitch[u] == null || pitch[l] == null) continue;
    const gap = pitch[u] - pitch[l];
    if (gap > 12) cost += 22 + (gap - 12) * 6;
  }
  return cost;
}

/** §11 Beat-by-beat register disbalance (> 6 consecutive quarters per §11 Fn. 7) */
function scoreRegisters({ vocalRanges, qPerBar, isNextLast, scratch: { sounding } }, beat, cost) {
  let hasLow = false, hasHigh = false;
  for (const v of sounding) {
    const reg = getVoiceRegister(v, beat.pitch[v], vocalRanges);
    if (reg === 0) hasLow = true;
    if (reg === 2) hasHigh = true;
  }
  const apart = hasLow && hasHigh;
  if (beat.k === qPerBar) {
    if (!apart) return cost;
    const run = beat.disbalRun + (isNextLast ? qPerBar : 1);
    return cost + (run > 6 ? 580 : run >= qPerBar ? 48 : 24);
  }
  if (!apart) {
    beat.disbalRun = 0;
    return cost;
  }
  beat.disbalRun++;
  if (beat.disbalRun > 6) cost += 580; // R11_DISBAL_RED is YELLOW
  else if (beat.disbalRun === qPerBar) cost += 48; // Y11_DISBAL is GREEN
  else if (beat.disbalRun === 1) cost += 24;
  return cost;
}

/** §36B Melodic minor: chromatic false relation between chord tones of different voices within 1-2 beats */
function scoreFalseRelation({ keyCtx, scratch: { sounding, chordToneAt } }, { k, pitch, tone, before }, cost) {
  const toneBefore = chordToneAt[k - 1];
  let hasN6 = false, hasR6 = false, hasN7 = false, hasR7 = false;
  const hear = pc => {
    if (pc === keyCtx.natural6Pc) hasN6 = true;
    if (pc === keyCtx.raised6Pc) hasR6 = true;
    if (pc === keyCtx.natural7Pc) hasN7 = true;
    if (pc === keyCtx.raised7Pc) hasR7 = true;
  };
  for (const v of sounding) {
    if (tone[v]) hear(mod12(pitch[v]));
    if (before[v] !== null && toneBefore[v]) hear(mod12(before[v]));
  }
  return (hasN6 && hasR6) || (hasN7 && hasR7) ? cost + 585 : cost;
}

/** §52 Never double a chord tone that forms a harmonic tritone with another sounding chord tone (Y52_TRITONE_DBL) */
function scoreTritoneDoubling({ scratch: { sounding } }, { pitch, tone }, cost) {
  let once = 0, twice = 0;
  for (const v of sounding) {
    if (!tone[v]) continue;
    const pc = 1 << mod12(pitch[v]);
    twice |= once & pc;
    once |= pc;
  }
  return twice & ((once << 6) | (once >> 6)) ? cost + 585 : cost;
}

/** §67 Musical counterpoint: notes foreign to the chord against the others (Part A RED + Y67 YELLOW alignment) */
function scoreForeignNotes(bar, state, beat, cost) {
  const { voiceRoles, isFirstBar, chord, qPerBar, scratch: { sounding, foreign } } = bar;
  const { k, pitch, tone, lowest, bassPitch } = beat;
  let ctCount = 0;
  foreign.length = 0;
  for (const v of sounding) {
    if (tone[v]) ctCount++;
    else if (!(voiceRoles[v] === 'sp4' && k < (qPerBar === 3 ? 1 : 2))) foreign.push(v);
  }
  if (foreign.length >= 2 && !foreignNotesMoveAsOne(foreign, bar, k, bassPitch)) cost = scoreCluster(bar, beat, cost);
  if (cost === Infinity) return cost;
  // After the downbeat §58 is silent, but the ear still misses the third (ear.js, 'open')
  if (k > 0 && !isFirstBar && ctCount === sounding.length) {
    let hasThird = false;
    for (const v of sounding) if (mod12(pitch[v]) === chord.thirdPc) hasThird = true;
    if (!hasThird) cost += EAR_AHEAD * EAR.open * (qPerBar === 4 && k === 2 ? 1.4 : 0.7);
  }
  if (foreign.length === 0) return cost;
  if (foreign.includes(lowest)) cost = scoreForeignBass(bar, beat, ctCount, cost);
  if (ctCount > 0 && cost !== Infinity) cost = scoreHarshSeconds(bar, beat, cost);
  return cost;
}

function scoreCluster({ qPerBar, forbidden, scratch: { sounding, foreign } }, { k, pitch, tone, bassPitch }, cost) {
  let dissPairs = 0;
  let hasSevere = false;
  let hasModHarsh = false;
  for (const a of foreign) {
    for (const b of sounding) {
      if (b === a || (!tone[b] && b < a)) continue;
      const raw = Math.abs(pitch[a] - pitch[b]);
      const sm = mod12(raw);
      const isB = Math.min(pitch[a], pitch[b]) === bassPitch;
      if (sm === 1 || sm === 2 || sm === 6 || sm === 10 || sm === 11 || (sm === 5 && isB)) {
        dissPairs++;
        if (raw === 1 || raw === 13 || sm === 11 || (sm === 6 && isB)) hasSevere = true;
        else if (raw === 2) hasModHarsh = true;
      }
    }
  }
  if (hasSevere) cost += forbidden; // R67_VERT_DISS.cluster [RED]
  if (hasModHarsh || dissPairs >= 3 || (k === 2 && qPerBar === 4 && dissPairs >= 2)) cost += 585;
  return cost;
}

function scoreForeignBass({ voiceRoles, qPerBar, forbidden, scratch: { sounding } }, { pitch, tone, lowest, bassPitch }, ctCount, cost) {
  let consWithCt = 0;
  let dissWithAny = 0;
  let harshBass = false;
  for (const o of sounding) {
    if (o === lowest) continue;
    const raw = pitch[o] - bassPitch;
    const sm = mod12(raw);
    if (sm === 1 || sm === 2 || sm === 5 || sm === 6 || sm === 10 || sm === 11) {
      dissWithAny++;
      if (tone[o] && (raw === 1 || raw === 13 || sm === 11)) harshBass = true;
    } else if (tone[o]) {
      consWithCt++;
    }
  }
  const bassHalfNote = voiceRoles[lowest] === 'sp2' && qPerBar === 4;
  if ((ctCount >= 2 && consWithCt === 0) || (bassHalfNote && harshBass)) cost += forbidden; // R67_VERT_DISS.bass_nct [RED]
  if (harshBass || (bassHalfNote && dissWithAny >= 2)) cost += 585; // Y67_NCT_CLASH.bass
  return cost;
}

function scoreHarshSeconds({ voiceRoles, qPerBar, forbidden, scratch: { sounding, foreign } }, { k, pitch, onset, tone, before, bassPitch }, cost) {
  const leapt = v => onset[v] && before[v] != null && Math.abs(pitch[v] - before[v]) >= 3;
  const isLong = role => role === 'cantus' || role === 'sp1' || role === 'sp4' || (role === 'sp2' && qPerBar === 4);
  let hasM9OrM2 = false;
  for (const a of foreign) {
    for (const b of sounding) {
      if (b === a || !tone[b]) continue;
      const raw = Math.abs(pitch[a] - pitch[b]);
      if (raw !== 13 && raw !== 1) continue;
      const severeM2M9 = (voiceRoles[a] === 'sp2' && qPerBar === 4 && isLong(voiceRoles[b]) && (k % 2 === 0))
        || (raw === 1 && (leapt(a) || leapt(b)))
        || (raw === 13 && Math.min(pitch[a], pitch[b]) === bassPitch);
      if (severeM2M9) cost += forbidden; // R67_VERT_DISS.harsh_m2 [RED]
      hasM9OrM2 = true;
    }
  }
  return hasM9OrM2 ? cost + 585 : cost; // Y67_NCT_CLASH.harsh
}

function scoreLeadingTones({ keyCtx, nextChord, qPerBar, forbidden, scratch: { sounding } }, { k, isBeat1, chord, pitch, tone }, cost) {
  const leadingPc = chord.usesFictaLeadingTone
    ? keyCtx.fictaRaised7Pc
    : (keyCtx.hasLeadingTone && !(chord.rootDeg === 2 && nextChord.rootDeg !== 0) ? keyCtx.leadingTonePc : null);
  if (leadingPc == null) return cost;
  let count = 0;
  for (const v of sounding) if (tone[v] && mod12(pitch[v]) === leadingPc) count++;
  if (count < 2) return cost;
  if (isBeat1 || k === qPerBar - 1) cost += forbidden;
  return cost + 120;
}

function scoreCadence({ keyCtx, activeVoiceIds, botVoiceId, chord, qPerBar, forbidden, scratch: { pitchAt, chordToneAt } }, cost) {
  cost += cadenceLeadingToneCost(keyCtx, activeVoiceIds, botVoiceId, pitchAt[qPerBar - 1], pitchAt[qPerBar], chord);
  if (!keyCtx.hasLeadingTone) return cost;
  for (let b = 0; b < qPerBar; b++) {
    for (const v of activeVoiceIds) {
      if (pitchAt[b][v] !== null && mod12(pitchAt[b][v]) === keyCtx.leadingTonePc && chordToneAt[b][v]) return cost;
    }
  }
  const vRootToI = chord.rootDeg === 4 && chord.inversion === 0
    && mod12(pitchAt[0][botVoiceId]) === chord.rootPc && mod12(pitchAt[qPerBar][botVoiceId]) === keyCtx.root;
  return vRootToI ? cost : cost + forbidden;
}

function scorePairsOfBeat(bar, state, picked, beat, cost) {
  const { isBeat1, pitch, onset, tone, bassPitch } = beat;
  for (const pair of bar.openPairs) {
    const pU = pitch[pair.uId], pL = pitch[pair.lId];
    if (pU === null || pL === null) continue;
    if (pL > pU) cost = scoreCrossing(bar, beat, pair, pU, pL, cost);
    else if (pU === pL) cost = scoreUnison(bar, beat, pair, pU, cost);
    if (cost === Infinity) return cost;
    if (!onset[pair.uId] && !onset[pair.lId] && !isBeat1) continue;

    const lo = Math.min(pU, pL), hi = Math.max(pU, pL);
    const semiMod = mod12(hi - lo);
    const uCT = tone[pair.uId], lCT = tone[pair.lId];
    if (!uCT && !lCT && (semiMod === 0 || semiMod === 5 || semiMod === 6)) cost = scoreForeignPair(bar, beat, pair, semiMod, cost);
    if (isBeat1 && lo < 48 && hi - lo <= 6) cost += Math.min(18, Math.round(lowerIntervalMaskingCost(lo, hi, true) * 0.3));
    if (semiMod === 5 && lo === bassPitch) cost = scoreFourthOverBass(bar, picked, beat, pU > pL ? pair.uId : pair.lId, cost);
    if (semiMod === 6 && uCT && lCT) cost = scoreTritone(bar, beat, pair, cost);
    if (uCT !== lCT) cost = scoreRub(bar, beat, pair, lo, hi, cost);
    // Discourage simultaneous non-chord tones grinding in a tritone!
    if (semiMod === 6 && !uCT && !lCT) cost += 140;
    if (cost === Infinity) return cost;
    if (semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11) cost = scoreSecond(bar, state, picked, beat, pair, cost);
    if (cost === Infinity) return cost;
  }
  return cost;
}

function scoreCrossing({ numVoices, isFirstBar, isNextLast, qPerBar, allowSoftFallback, forbidden }, { k, onset, before }, { uId, lId, isAdj, crossesBass }, pU, pL, cost) {
  if (!isAdj || numVoices === 2 || isFirstBar || (k === qPerBar && isNextLast) || (crossesBass && !allowSoftFallback)) cost += forbidden;
  cost += crossesBass ? 300 : 245;
  if (k > 0 && before[uId] != null && before[lId] != null && before[uId] >= before[lId] && (onset[uId] || onset[lId])) {
    const dU = pU - before[uId], dL = pL - before[lId];
    if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL) && Math.abs(dU) > 2 && Math.abs(dL) > 2) {
      cost += 620; // §51 Y50_OVERLAP crossing introduced by similar leaps
    }
  }
  return cost;
}

function scoreUnison({ numVoices, isFirstBar, isNextLast, qPerBar, forbidden }, { k, isBeat1, onset, before }, { uId, lId, isAdj, isOuter, crossesBass }, pitch, cost) {
  if (isBeat1 && !(isFirstBar && k === 0) && !(isNextLast && k === qPerBar)) {
    cost += numVoices >= 3 && isAdj && !isOuter ? 540 : forbidden; // Y53_UNISON_4V
  }
  // §53B Oblique motion into unison from a minor 2nd (RED) or major 2nd (YELLOW) on ANY beat k > 0 (including Beat 1 k === qPerBar!)
  if (k > 0 && (onset[uId] || onset[lId])) {
    if (k < qPerBar) cost += crossesBass ? 125 : 65; // avoid thin upbeat unisons (especially T=B!)
    const bU = before[uId], bL = before[lId];
    if (bU !== null && bL !== null && bU !== bL && (pitch === bU || pitch === bL)) {
      const prevGap = Math.abs(bU - bL);
      if (prevGap === 1) cost += forbidden; // §53B oblique from minor 2nd into unison prohibited!
      else if (prevGap === 2) cost += 585; // §53B Y53_UNISON_4V oblique from major 2nd into unison!
    }
  }
  return cost;
}

const isActiveSuspension = ({ voiceRoles, qPerBar }, { k, tone }, id) => voiceRoles[id] === 'sp4' && !tone[id] && k < (qPerBar === 3 ? 1 : 2);

/** Two simultaneous non-chord tones: octave doubling (§52 [RED]), tritone or fourth over the bass (§67 [RED]) */
function scoreForeignPair(bar, beat, { uId, lId }, semiMod, cost) {
  if (isActiveSuspension(bar, beat, uId) || isActiveSuspension(bar, beat, lId)) return cost;
  const { qPerBar, forbidden } = bar;
  const { k, pitch, onset, before, lowest, bassPitch } = beat;
  const known = before[uId] != null && before[lId] != null;
  const dU = before[uId] != null ? pitch[uId] - before[uId] : 0;
  const dL = before[lId] != null ? pitch[lId] - before[lId] : 0;
  const contrary = onset[uId] && onset[lId] && dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL);
  if (semiMod === 0) {
    // except a clean weak-beat contrary-motion passing exchange of upper voices
    const weakBeat = qPerBar === 4 ? (k % 2 !== 0) : (k !== 0);
    const neitherBass = uId !== lowest && lId !== lowest;
    return weakBeat && neitherBass && contrary && pitch[uId] !== pitch[lId] ? cost : cost + forbidden;
  }
  const overBass = Math.min(pitch[uId], pitch[lId]) === bassPitch;
  if (semiMod === 5 && !overBass) return cost;
  return !(known && contrary) || (semiMod === 6 && overBass) ? cost + forbidden : cost;
}

function scoreFourthOverBass({ voiceRoles, floridVoiceIds, qPerBar, forbidden }, picked, { k, step, isBeat1, chord, tone, lowest }, upperV, cost) {
  const upperIsSus = voiceRoles[upperV] === 'sp4' && !tone[upperV];
  const upperIsUpbeatNct = !isBeat1 && !tone[upperV];
  if (!upperIsSus && !upperIsUpbeatNct && !chord.isSeventh) {
    const bassStepwise = !isBeat1 && k < qPerBar && floridVoiceIds.includes(lowest)
      && isSpanSurroundedBySteps(picked[lowest].fig.spans, picked[lowest].pNext, step, qPerBar);
    if (!bassStepwise) cost += forbidden;
  }
  // On strong Beat 3, discourage dissonant 4th against Bass (especially when Bass SP4 resolves on Beat 3!)
  if (k === 2 && qPerBar === 4 && !upperIsSus) cost += (voiceRoles[lowest] === 'sp4' ? 165 : 95);
  return cost;
}

function scoreTritone(bar, { k, chord, pitch, bassPitch }, { uId, lId }, cost) {
  const { keyCtx, qPerBar, allowSoftFallback, topVoiceId, forbidden } = bar;
  const overBass = Math.min(pitch[uId], pitch[lId]) === bassPitch;
  if ((keyCtx.isAncient && !chord.isMusicaFicta) || overBass) cost += forbidden;
  // §55C: Enforce harmonic tritone resolution across florid-florid & florid-fixed non-bass pairs!
  if ((!keyCtx.isAncient || chord.isMusicaFicta) && k < qPerBar && !overBass) {
    for (let i = 0; i < 2; i++) {
      const id = i === 0 ? uId : lId;
      if (tritoneResolves(bar, id, pitch[id], k)) continue;
      cost += allowSoftFallback && id !== topVoiceId ? 580 : forbidden; // Y55_TRITONE
    }
  }
  return cost;
}

/** Whether a voice that holds this note of a tritone to the end of the bar moves on as §55 wants */
function tritoneResolves({ keyCtx, nextChord, qPerBar, scratch: { pitchAt, onsetAt } }, id, pitch, k) {
  const next = pitchAt[qPerBar][id];
  if (pitchAt[qPerBar - 1][id] !== pitch || next == null || next === pitch) return true;
  // Verify same note continues from step `k` to step `qPerBar - 1` (no intervening pitch change)
  for (let kk = k + 1; kk <= qPerBar - 1; kk++) {
    if (pitchAt[kk][id] !== pitch || onsetAt[kk][id]) return true;
  }
  const available = expectedTritoneResolutionPcs(mod12(pitch), keyCtx).filter(pc => nextChord.pcsSet.has(pc));
  return available.length === 0 || (available.includes(mod12(next)) && Math.abs(next - pitch) <= 2);
}

/** A chord tone against a foreign note, as ear.js hears it: struck together, or slipping past a held one by leap */
function scoreRub({ voiceRoles, numVoices, qPerBar, scratch: { sounding, pitchAt } }, { k, chord, pitch, onset, tone, before, bassPitch }, { uId, lId }, lo, hi, cost) {
  if (numVoices < 3 || k === 0 || k === qPerBar || chord.isSeventh || !dissonantInterval(lo, hi, lo === bassPitch)) return cost;
  const inChord = tone[uId] ? uId : lId, foreign = tone[uId] ? lId : uId;
  if (onset[uId] && onset[lId]) {
    // Two voices striking a dissonance together, with no third voice already holding the chord tone ('attack')
    const ctPc = mod12(pitch[inChord]);
    for (const v of sounding) if (v !== uId && v !== lId && !onset[v] && mod12(pitch[v]) === ctPc) return cost;
    return cost + EAR_AHEAD * (qPerBar === 4 && k === 2 ? EAR.fault.attack * 1.3 : EAR.lightRub * 1.5);
  }
  // A chord tone running into a held passing note may only slip past it by step ('loose')
  if (onset[inChord] && !onset[foreign] && !(voiceRoles[foreign] === 'sp4' && k < 2)) {
    const now = pitch[inChord], after = pitchAt[k + 1]?.[inChord];
    if ((before[inChord] != null && Math.abs(now - before[inChord]) > 2) || (after != null && Math.abs(after - now) > 2)) cost += EAR_AHEAD * EAR.fault.loose * 0.6;
  }
  return cost;
}

/** Seconds, sevenths and ninths between two voices */
function scoreSecond(bar, state, picked, beat, pair, cost) {
  const { qPerBar, forbidden, voiceRoles } = bar;
  const { k, isBeat1, chord, pitch, tone, lowest, bassPitch } = beat;
  const pU = pitch[pair.uId], pL = pitch[pair.lId], uCT = tone[pair.uId], lCT = tone[pair.lId];
  const lo = Math.min(pU, pL), rawDist = Math.abs(pU - pL), semiMod = mod12(rawDist);
  const allowV7 = chord.isSeventh && (semiMod === 10 || semiMod === 2);
  if (!allowV7) {
    if (uCT && lCT) cost += forbidden;
    // Strongly penalize harsh tight minor-2nd crushes (1 semitone, e.g. Bass E3-F3 or B3-C4)!
    if (rawDist === 1) {
      if (lo === bassPitch) cost += (isBeat1 ? 380 : (k === 2 ? 260 : 175));
      else cost += (k === 2 ? 220 : 130);
    } else if (k === 2 && lo === bassPitch && uCT !== lCT) {
      // Dissonant 2nd/7th/9th against freshly resolved Bass on strong Beat 3
      cost += (voiceRoles[lowest] === 'sp4' ? 140 : 75);
    }
    // Two simultaneous non-chord tones clashing in 2nd/7th/9th (e.g. C4-D4): keep simultaneous NCTs consonant (3rds/6ths)!
    if (!uCT && !lCT) cost += (rawDist <= 2 ? 320 : 190);
    if ((semiMod === 1 || semiMod === 11) && k < qPerBar
      && (isFirstNote(bar, state, picked, beat, pair.uId) || isFirstNote(bar, state, picked, beat, pair.lId))) cost += forbidden;
    if (cost === Infinity) return cost;
  }
  return scoreMotionIntoSecond(bar, beat, pair, allowV7, rawDist, cost);
}

/** Whether this note is the voice's very first */
function isFirstNote({ floridVoiceIds, fixedPiece, voiceRoles }, state, picked, { step, onset }, id) {
  if (!onset[id]) return false;
  return floridVoiceIds.includes(id)
    ? picked[id].fig.spans[0]?.startStep === step && state.history[id].length === 0
    : fixedPiece.voices[id].atStep[step]?.noteIndex === 0 && voiceRoles[id] !== 'cantus';
}

function scoreMotionIntoSecond(bar, beat, { uId, lId, isOuter }, allowV7, rawDist, cost) {
  const { pitch, onset, tone, before } = beat, { forbidden, scratch: { sounding } } = bar;
  if (before[uId] == null || before[lId] == null || !(onset[uId] || onset[lId])) return cost;
  const dU = Math.sign(pitch[uId] - before[uId]), dL = Math.sign(pitch[lId] - before[lId]);
  if (!allowV7 && !tone[uId] && !tone[lId] && !isActiveSuspension(bar, beat, uId) && !isActiveSuspension(bar, beat, lId)
    && !(dU !== 0 && dL !== 0 && dU === -dL)) cost += forbidden;
  if (!onset[uId] || !onset[lId] || dU === 0 || dU !== dL) return cost;
  if (rawDist === 1) return cost + forbidden; // §47A [RED] similar motion to minor 2nd
  if (rawDist === 2) {
    let soundedBefore = false;
    for (const v of sounding) if (before[v] === pitch[uId] || before[v] === pitch[lId]) soundedBefore = true;
    if (!soundedBefore) cost += forbidden; // §47A [RED] unprepared major 2nd
    return cost + 585;
  }
  const semiMod = mod12(rawDist);
  return !allowV7 && (isOuter || semiMod === 1 || semiMod === 11) ? cost + 585 : cost; // §46B / §47A Y46_DISS_MOTION
}

/** All voices stepping into the downbeat in one direction */
function scoreParallelMarch({ numVoices, isNextLast, nextChord, activeVoiceIds, qPerBar, scratch: { pitchAt, onsetAt } }, cost) {
  if (numVoices < 3 || isNextLast || nextChord.inversion === 1) return cost;
  let dir = 0;
  for (const v of activeVoiceIds) {
    const from = pitchAt[qPerBar - 1][v], to = pitchAt[qPerBar][v];
    if (from === null || to === null || !onsetAt[qPerBar][v] || to === from) return cost;
    const d = Math.sign(to - from);
    if (dir === 0) dir = d;
    else if (d !== dir) return cost;
  }
  return cost + 580;
}

/** The cheapest states of different shape. `heard`: how many of them it took to fill the beam. */
function fillFloridBeam(sortedBeam, maxKeep, floridVoiceIds) {
  const out = [];
  const deferred = [];
  const sigSeen = new Map();
  const deepSeen = new Map();
  const maxPerSig = floridVoiceIds.length === 1 ? 4 : 2;
  let heard = 0;
  for (const st of sortedBeam) {
    if (out.length >= maxKeep) break;
    heard++;
    let sig = '';
    let deepSig = '';
    for (const v of floridVoiceIds) {
      sig += st.choices[v].shape;
      deepSig += st.choices[v].longShape;
    }
    const dc = deepSeen.get(deepSig) || 0;
    if (dc >= 2) continue;
    const c = sigSeen.get(sig) || 0;
    if (c >= maxPerSig) {
      if (deferred.length < maxKeep * 2) deferred.push({ st, deepSig });
      continue;
    }
    sigSeen.set(sig, c + 1);
    deepSeen.set(deepSig, dc + 1);
    out.push(st);
  }
  return { out, deferred, deepSeen, heard };
}

function pruneFloridBeam(sortedBeam, maxKeep, floridVoiceIds) {
  const { out, deferred, deepSeen } = fillFloridBeam(sortedBeam, maxKeep, floridVoiceIds);
  if (out.length < maxKeep && deferred.length > 0) {
    for (const item of deferred) {
      if (out.length >= maxKeep) break;
      const dc = deepSeen.get(item.deepSig) || 0;
      if (dc >= 2) continue;
      deepSeen.set(item.deepSig, dc + 1);
      out.push(item.st);
    }
  }
  return out;
}

/**
 * STAGE 3: Multi-Pass Large Neighborhood Search (LNS)
 *   - Pass 1: Single-voice 1-bar & 2-bar targeted violation + smoothness repair
 *   - Pass 2 (optional when >=2 florid voices): Coupled 2-voice joint 1-bar repair
 *   - Pass 3+: Full-piece Fine-Weighting Musicality Sweep optimizing `(redCount, yellowCost, greenCost + musicalityPenalty)`!
 */
async function polishWithLNS({
  dissonance,
  piece,
  validation,
  music,
  skeleton,
  measures,
  keyCtx,
  voiceRoles,
  activeVoiceIds,
  floridVoiceIds,
  sp1VoiceIds = [],
  sp4VoiceIds = [],
  entrySteps,
  meter = '4/4',
  vocalRanges = VOCAL_RANGES,
  maxPasses = 2,
  enableCoupledPass = true,
  isThorough = false,
  deadlineMs = Infinity,
  shouldCancel = null,
  preview = null,
}) {
  const qPerBar = quartersPerMeasure(meter);
  const ranges = vocalRanges || VOCAL_RANGES;
  const customRanges = ranges === VOCAL_RANGES ? null : ranges;
  let bestPiece = piece;
  let bestVal = validation;
  let bestMusic = music;
  let curHarmonies = [...skeleton.harmonies];
  const botVoiceId = activeVoiceIds[activeVoiceIds.length - 1];
  const getFigures = options => {
    const figures = generateVoiceMeasureFigures({
      ...options,
      meter,
      vocalRanges: ranges,
      allowLateSp3Entry: options.m === 0 && options.role === 'sp3' && canDelaySp3Opening(entrySteps, options.vId, meter),
    });
    if (options.m === 0 && options.role === 'sp3') return [...figures].sort((a, b) => a.localCost - b.localCost);
    return figures;
  };

  if (measures < 3) return { piece: bestPiece, validation: bestVal, music: bestMusic };

  const spansEqual = (a, b) => a.length === b.length
    && a.every((x, idx) => x.pitch === b[idx].pitch && x.startStep === b[idx].startStep && x.durationSteps === b[idx].durationSteps);

  for (let pass = 0; pass < maxPasses; pass++) {
    if (pass > 0 && Date.now() > deadlineMs) break;
    let improvedInPass = false;
    const tryCandidate = (candPiece, firstMeasure, lastMeasure = firstMeasure) => {
      const candVal = validatePiece(candPiece, {
        dissonance,
        includeStrictNotes: false,
        skipDetails: true,
        collectViolations: false,
        maxRedCount: bestVal.redCount,
      });
      let accepted = false;
      if (!candVal.aborted && (candVal.redCount < bestVal.redCount || (candVal.redCount === bestVal.redCount && candVal.yellowCost <= bestVal.yellowCost))) {
        const candMusic = computeMusicalityPenalty(candPiece, candVal);
        if (isBetterResult(candVal, bestVal, candMusic, bestMusic)) {
          bestPiece = candPiece;
          bestVal = validatePiece(candPiece, { dissonance, includeStrictNotes: false, skipDetails: true });
          bestMusic = candMusic;
          improvedInPass = accepted = true;
        }
      }
      if (preview?.due('lns')) preview.piece('lns', accepted ? 'accepted' : 'discarded', firstMeasure, lastMeasure, candPiece);
      return accepted;
    };

    // Order measures: ALL violation measures (Red, Yellow, AND Green!) first, then remaining measures
    const hotMeasures = new Set();
    for (const v of bestVal.violations) {
      if (v.measure != null) {
        const mIdx = Math.max(0, Math.min(measures - 2, v.measure - 1));
        hotMeasures.add(mIdx);
        if (mIdx > 0) hotMeasures.add(mIdx - 1);
      }
    }
    // Then listen: bars that break no rule but sound rough are worth the same second look.
    for (const moment of roughMoments(bestPiece, bestVal.nctMap).slice(0, 4)) {
      hotMeasures.add(Math.min(measures - 2, Math.floor(moment.step / qPerBar)));
    }
    const windowStarts = [...hotMeasures];
    for (let m = 0; m < measures - 1; m++) {
      if (!hotMeasures.has(m)) windowStarts.push(m);
    }

    // 0. Structural SP1 whole-note 1-bar & 2-bar re-optimization (fixes Bass/SP1 barline leaps, tonic overuse, G37 & full triads!)
    if (sp1VoiceIds.length > 0 && Date.now() <= deadlineMs) {
      for (const sVId of sp1VoiceIds) {
        for (let m = 0; m < measures; m++) {
          if (shouldCancel?.()) throw new Error('Abgebrochen.');
          const chordM = curHarmonies[m].chord;
          const curNotes = bestPiece.voices[sVId].notes;
          const curPitch = curNotes[m]?.pitch;
          if (curPitch == null) continue;
          const pool = getPitchesInRangeWithFallback(sVId, chordM.pcsSet, 0, ranges)
            .filter(p => p !== curPitch && (sVId !== botVoiceId || mod12(p) === chordM.bassPc));
          for (const altP of pool) {
            const newSp1Notes = curNotes.map((sp, idx) => idx === m ? { pitch: altP, startStep: m * qPerBar, durationSteps: qPerBar } : sp);
            const candPiece = replaceVoiceInPiece(bestPiece, sVId, newSp1Notes);
            tryCandidate(candPiece, m);
          }
        }
        // 0a2. SP1 2-bar joint repair on hot measures (especially bar 0+1 for Y26_BAR_LEAP & bar m+m+1 for Y25_LEAPS!)
        const hotSp1Bars = [...hotMeasures].filter(m => m <= measures - 2).slice(0, 6);
        for (const m of hotSp1Bars) {
          if (Date.now() > deadlineMs) break;
          const curNotes = bestPiece.voices[sVId].notes;
          const pCur0 = curNotes[m]?.pitch, pCur1 = curNotes[m + 1]?.pitch;
          if (pCur0 == null || pCur1 == null) continue;
          const ch0 = curHarmonies[m].chord, ch1 = curHarmonies[m + 1].chord;
          const pool0 = getPitchesInRangeWithFallback(sVId, ch0.pcsSet, 0, ranges)
            .filter(p => (sVId !== botVoiceId || mod12(p) === ch0.bassPc) && Math.abs(p - pCur0) <= 9)
            .slice(0, 5);
          const pool1 = getPitchesInRangeWithFallback(sVId, ch1.pcsSet, 0, ranges)
            .filter(p => (sVId !== botVoiceId || mod12(p) === ch1.bassPc) && Math.abs(p - pCur1) <= 9)
            .slice(0, 5);
          for (const a0 of pool0) {
            for (const a1 of pool1) {
              if (a0 === pCur0 && a1 === pCur1) continue;
              if (Math.abs(a1 - a0) > 7) continue;
              const newSp1Notes = curNotes.map((sp, idx) =>
                idx === m ? { pitch: a0, startStep: m * qPerBar, durationSteps: qPerBar }
                  : (idx === m + 1 ? { pitch: a1, startStep: (m + 1) * qPerBar, durationSteps: qPerBar } : sp));
              const candPiece = replaceVoiceInPiece(bestPiece, sVId, newSp1Notes);
              tryCandidate(candPiece, m, m + 1);
            }
          }
        }
      }
    }

    // 0c. Structural SP4 local repair (final bar pitch, interior tied syncopation pitch, and broken syncopation re-tie!)
    if (sp4VoiceIds.length > 0 && Date.now() <= deadlineMs) {
      const syncOffset = 2;
      const syncDur = qPerBar === 3 ? 2 : 4;
      const halfUnit = qPerBar === 3 ? 1 : 2;
      for (const v4 of sp4VoiceIds) {
        if (shouldCancel?.()) throw new Error('Abgebrochen.');
        const curNotes = bestPiece.voices[v4].notes;
        for (let idx = 0; idx < curNotes.length; idx++) {
          if (Date.now() > deadlineMs) break;
          const sp = curNotes[idx];
          const m = Math.floor(sp.startStep / qPerBar);
          const chM = curHarmonies[m]?.chord;
          if (!chM) continue;
          const isFinalNote = idx === curNotes.length - 1 && sp.startStep === (measures - 1) * qPerBar;
          const isTiedSync = !isFinalNote && sp.startStep % qPerBar === syncOffset && sp.durationSteps === syncDur;
          const isBrokenHalf = !isFinalNote && sp.startStep % qPerBar === 0 && sp.durationSteps === halfUnit;

          if (isFinalNote || isTiedSync) {
            const pool = getPitchesInRangeWithFallback(v4, chM.pcsSet, 0, ranges)
              .filter(p => p !== sp.pitch && (v4 !== botVoiceId || (!isFinalNote ? mod12(p) !== chM.fifthPc : mod12(p) === chM.bassPc)) && Math.abs(p - sp.pitch) <= 7);
            for (const altP of pool) {
              const newN = curNotes.map((n, k) => k === idx ? { pitch: altP, startStep: n.startStep, durationSteps: n.durationSteps } : n);
              const candPiece = replaceVoiceInPiece(bestPiece, v4, newN);
              tryCandidate(candPiece, m, m + Number(isTiedSync));
            }
          } else if (isBrokenHalf && idx > 0 && curNotes[idx - 1].durationSteps === halfUnit && curNotes[idx - 1].startStep === sp.startStep - halfUnit) {
            // Try healing a broken SP4 syncopation back into a genuine tied note (including adjusting its resolution note!)
            const prevSp = curNotes[idx - 1];
            const prevCh = curHarmonies[Math.floor(prevSp.startStep / qPerBar)]?.chord;
            if (!prevCh) continue;
            const healPool = getPitchesInRangeWithFallback(v4, prevCh.pcsSet, 0, ranges)
              .filter(p => (v4 !== botVoiceId || mod12(p) !== prevCh.fifthPc) && Math.abs(p - prevSp.pitch) <= 7);
            const nextSp = curNotes[idx + 1];
            const nextIsSameBar = nextSp && Math.floor(nextSp.startStep / qPerBar) === m;
            let healed = false;
            for (const altP of healPool) {
              const resOpts = nextIsSameBar
                ? [nextSp.pitch, ...getPitchesInRangeWithFallback(v4, chM.pcsSet, 0, ranges)
                    .filter(rp => rp !== nextSp.pitch && Math.abs(rp - altP) <= 4 && (chM.pcsSet.has(mod12(altP)) || (rp < altP && altP - rp <= 2)))]
                    .slice(0, 4)
                : [null];
              for (const altRes of resOpts) {
                const newN = [];
                for (let k = 0; k < curNotes.length; k++) {
                  if (k === idx - 1) newN.push({ pitch: altP, startStep: prevSp.startStep, durationSteps: syncDur });
                  else if (k === idx) continue;
                  else if (k === idx + 1 && altRes != null) newN.push({ ...curNotes[k], pitch: altRes });
                  else newN.push(curNotes[k]);
                }
                const candPiece = replaceVoiceInPiece(bestPiece, v4, newN);
                if (tryCandidate(candPiece, m - 1, m)) { healed = true; break; }
              }
              if (healed) break;
            }
          }
        }

        // 0c2. Consecutive 2-note SP4 repair on hot yellow measures (fixes Y53_UNISON_4V, Y50_OVERLAP, Y26_BAR_LEAP, G50_CROSSING)
        if (bestVal.yellowCount > 0 && Date.now() <= deadlineMs) {
          const latestNotes = bestPiece.voices[v4].notes;
          for (let idx = 0; idx < latestNotes.length - 1; idx++) {
            if (Date.now() > deadlineMs) break;
            const nA = latestNotes[idx], nB = latestNotes[idx + 1];
            const mA = Math.floor(nA.startStep / qPerBar), mB = Math.floor(nB.startStep / qPerBar);
            if (!hotMeasures.has(mA) && !hotMeasures.has(mB)) continue;
            const chA = curHarmonies[mA]?.chord, chB = curHarmonies[mB]?.chord;
            if (!chA || !chB) continue;
            const isFinB = idx + 1 === latestNotes.length - 1 && nB.startStep === (measures - 1) * qPerBar;
            const poolA = getPitchesInRangeWithFallback(v4, chA.pcsSet, 0, ranges)
              .filter(p => (v4 !== botVoiceId || mod12(p) !== chA.fifthPc) && Math.abs(p - nA.pitch) <= 5)
              .slice(0, 4);
            const poolB = getPitchesInRangeWithFallback(v4, chB.pcsSet, 0, ranges)
              .filter(p => (v4 !== botVoiceId || (!isFinB ? mod12(p) !== chB.fifthPc : mod12(p) === chB.bassPc)) && Math.abs(p - nB.pitch) <= 5)
              .slice(0, 4);
            for (const pA of poolA) {
              for (const pB of poolB) {
                if (pA === nA.pitch && pB === nB.pitch) continue;
                const newN = latestNotes.map((n, k) => k === idx ? { ...n, pitch: pA } : k === idx + 1 ? { ...n, pitch: pB } : n);
                const candPiece = replaceVoiceInPiece(bestPiece, v4, newN);
                tryCandidate(candPiece, mA, mB);
              }
            }
          }
        }
      }
    }

    // 1b. Final-bar + Penultimate-bar (and 2-bar antepenultimate) joint florid repair FIRST (fast, fixes G57_END, final G37 & G32_CLIMAX!)
    if (floridVoiceIds.length > 0 && Date.now() <= deadlineMs) {
      const mPen = measures - 2;
      const mFin = measures - 1;
      const chPen = curHarmonies[mPen].chord;
      const chFin = curHarmonies[mFin].chord;
      const penStart = mPen * qPerBar;
      const finStart = mFin * qPerBar;
      const topVoiceId = activeVoiceIds[0];
      for (const vId of floridVoiceIds) {
        if (shouldCancel?.()) throw new Error('Abgebrochen.');
        if (Date.now() > deadlineMs) break;
        const role = voiceRoles[vId];
        const curNotes = bestPiece.voices[vId].notes;
        const curFinP = bestPiece.voices[vId].atStep[finStart]?.pitch;
        const pStartPen = bestPiece.voices[vId].atStep[penStart]?.pitch;
        if (curFinP == null || pStartPen == null) continue;
        const prefixPen = curNotes.filter(sp => sp.endStep <= penStart);
        const finPool = getPitchesInRangeWithFallback(vId, chFin.pcsSet, 0, ranges)
          .filter(p => (vId !== botVoiceId || mod12(p) === chFin.bassPc) && Math.abs(p - pStartPen) <= 10);
        for (const altFin of finPool) {
          const figsPen = getFigures({
            vId, role, m: mPen, measures, chord: chPen, nextChord: chFin,
            pStart: pStartPen, pNext: altFin, entryStep: entrySteps[vId], keyCtx,
            isLowestVoice: vId === botVoiceId,
          }).slice(0, 10);
          for (const fPen of figsPen) {
            const newN = [...prefixPen, ...fPen.spans, { pitch: altFin, startStep: finStart, durationSteps: qPerBar }];
            const candPiece = replaceVoiceInPiece(bestPiece, vId, newN);
            tryCandidate(candPiece, mPen, mFin);
          }
        }

        // If an outer florid voice STILL doesn't end on tonic (G57_END), try 2-bar (mPen-1 + mPen + mFin) rescue!
        const updatedFinP = bestPiece.voices[vId].atStep[finStart]?.pitch;
        if (measures >= 4 && (vId === topVoiceId || vId === botVoiceId) && updatedFinP != null && mod12(updatedFinP) !== keyCtx.root && Date.now() <= deadlineMs) {
          const mAnte = mPen - 1;
          const anteStart = mAnte * qPerBar;
          const chAnte = curHarmonies[mAnte].chord;
          const pStartAnte = bestPiece.voices[vId].atStep[anteStart]?.pitch;
          if (pStartAnte != null) {
            const curNotes2 = bestPiece.voices[vId].notes;
            const prefixAnte = curNotes2.filter(sp => sp.endStep <= anteStart);
            const tonicFinals = getPitchesInRangeWithFallback(vId, new Set([keyCtx.root]), 0, ranges);
            const penPool = getPitchesInRangeWithFallback(vId, chPen.pcsSet, 0, ranges)
              .filter(p => (vId !== botVoiceId || mod12(p) === chPen.bassPc) && Math.abs(p - pStartAnte) <= 9);
            for (const altFin of tonicFinals) {
              for (const altPen of penPool) {
                if (Math.abs(altFin - altPen) > 9) continue;
                const fAnteList = getFigures({
                  vId, role, m: mAnte, measures, chord: chAnte, nextChord: chPen,
                  pStart: pStartAnte, pNext: altPen, entryStep: entrySteps[vId], keyCtx, isLowestVoice: vId === botVoiceId,
                }).slice(0, 4);
                const fPenList = getFigures({
                  vId, role, m: mPen, measures, chord: chPen, nextChord: chFin,
                  pStart: altPen, pNext: altFin, entryStep: entrySteps[vId], keyCtx, isLowestVoice: vId === botVoiceId,
                }).slice(0, 4);
                for (const fA of fAnteList) {
                  for (const fP of fPenList) {
                    const newN = [...prefixAnte, ...fA.spans, ...fP.spans, { pitch: altFin, startStep: finStart, durationSteps: qPerBar }];
                    const candPiece = replaceVoiceInPiece(bestPiece, vId, newN);
                    tryCandidate(candPiece, mAnte, mFin);
                  }
                }
              }
            }
          }
        }
      }
    }

    // 1. Single-voice 1-bar & 2-bar florid window repair
    for (const mA of windowStarts) {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      const isHot = hotMeasures.has(mA);
      if (Date.now() > deadlineMs && (!isHot || pass > 0)) break;
      const winLengths = isHot ? (pass === 0 ? [1, 2] : [2, 1]) : (isThorough && pass === 0 ? [1, 2] : [1]);

      for (const winLen of winLengths) {
        const mB = Math.min(measures - 2, mA + winLen - 1);
        if (winLen === 2 && mB === mA) continue;
        const winStartStep = mA * qPerBar;
        const winEndStep = (mB + 1) * qPerBar;

        for (const vId of floridVoiceIds) {
          const role = voiceRoles[vId];
          const curNotes = bestPiece.voices[vId].notes;
          const prefixNotes = curNotes.filter(sp => sp.endStep <= winStartStep);
          const currentMidNotes = curNotes.filter(sp => sp.startStep >= winStartStep && sp.endStep <= winEndStep);
          const suffixNotes = curNotes.filter(sp => sp.startStep >= winEndStep);

          const pStartA = mA === 0 ? null : (bestPiece.voices[vId].atStep[winStartStep]?.pitch ?? null);
          const pEndAfter = bestPiece.voices[vId].atStep[winEndStep]?.pitch ?? null;
          if (pEndAfter === null) continue;

          const chordA = curHarmonies[mA].chord;
          const chordAfter = curHarmonies[mB + 1].chord;

          let candidateSpanLists = [];
          const getLnsForb = (measIdx) => {
            if (role !== 'sp3' || measIdx === 0) return null;
            const chM = curHarmonies[measIdx].chord;
            const fSet = new Set();
            for (const oId of activeVoiceIds) {
              if (oId === vId || voiceRoles[oId] !== 'sp4') continue;
              const oSt = bestPiece.voices[oId].atStep[measIdx * qPerBar];
              if (oSt?.isTiedAcrossBar && !chM.pcsSet.has(mod12(oSt.pitch))) {
                fSet.add(mod12(oSt.pitch));
                const nextSp = bestPiece.voices[oId].notes[oSt.noteIndex + 1];
                if (nextSp && (isHigherVoice(vId, oId) || vId !== botVoiceId)) fSet.add(mod12(nextSp.pitch));
              }
            }
            return fSet.size > 0 ? fSet : null;
          };
          if (mA === mB) {
            const figs = getFigures({
              vId, role, m: mA, measures, chord: chordA, nextChord: chordAfter,
              pStart: pStartA, pNext: pEndAfter, entryStep: entrySteps[vId], keyCtx,
              isLowestVoice: vId === botVoiceId,
              forbiddenBeat2Pcs: getLnsForb(mA),
            });
            candidateSpanLists = figs.slice(0, isHot ? 20 : 12).map(f => f.spans);
          } else {
            const chordB = curHarmonies[mB].chord;
            const midpoint = ((pStartA ?? pEndAfter) + pEndAfter) / 2;
            const midTargets = getPitchesInRangeWithFallback(vId, chordB.pcsSet, 0, ranges)
              .filter(p => vId !== botVoiceId || mod12(p) === chordB.bassPc)
              .sort((a, b) => Math.abs(a - midpoint) - Math.abs(b - midpoint));

            for (const pMid of midTargets) {
              if (pStartA !== null && Math.abs(pMid - pStartA) > 9) continue;
              if (Math.abs(pEndAfter - pMid) > 9) continue;
              const figsA = getFigures({
                vId, role, m: mA, measures, chord: chordA, nextChord: chordB,
                pStart: pStartA, pNext: pMid, entryStep: entrySteps[vId], keyCtx,
                isLowestVoice: vId === botVoiceId,
                forbiddenBeat2Pcs: getLnsForb(mA),
              }).slice(0, 3);
              if (figsA.length === 0) continue;
              const figsB = getFigures({
                vId, role, m: mB, measures, chord: chordB, nextChord: chordAfter,
                pStart: pMid, pNext: pEndAfter, entryStep: entrySteps[vId], keyCtx,
                isLowestVoice: vId === botVoiceId,
                forbiddenBeat2Pcs: getLnsForb(mB),
              }).slice(0, 3);
              const combinations = [];
              for (const fA of figsA) {
                for (const fB of figsB) {
                  combinations.push({ spans: [...fA.spans, ...fB.spans], cost: fA.localCost + fB.localCost });
                }
              }
              combinations.sort((a, b) => a.cost - b.cost);
              const remaining = Math.min(6, 48 - candidateSpanLists.length);
              candidateSpanLists.push(...combinations.slice(0, remaining).map(candidate => candidate.spans));
              if (candidateSpanLists.length >= 48) break;
            }
          }

          for (const midSpans of candidateSpanLists) {
            if (spansEqual(midSpans, currentMidNotes)) continue;
            // Fast pre-check: avoid introducing crossing below Bass when Bass is above vId? (isHigherVoice(vId, botVoiceId): reject p < bassPitch!)
            if (isHigherVoice(vId, botVoiceId) && bestVal.redCount === 0) {
              let crossesBass = false;
              for (const sp of midSpans) {
                for (let s = sp.startStep; s < sp.endStep; s++) {
                  const bSt = bestPiece.voices[botVoiceId].atStep[s];
                  if (bSt && sp.pitch < bSt.pitch) { crossesBass = true; break; }
                }
                if (crossesBass) break;
              }
              if (crossesBass) continue;
            }

            const candPiece = replaceVoiceInPiece(bestPiece, vId, [...prefixNotes, ...midSpans, ...suffixNotes]);
            tryCandidate(candPiece, mA, mB);
          }
        }
      }
    }

    // 1c. Local 1-measure chord + voice re-harmonization on remaining hot interior bars (time-capped so Step 1 is NEVER starved!)
    const cfVoiceId = activeVoiceIds.find(v => voiceRoles[v] === 'cantus');
    if (cfVoiceId != null && (bestVal.redCount > 0 || bestVal.yellowCount > 0 || bestVal.greenCount > 0) && Date.now() <= deadlineMs) {
      const reharmDeadline = Math.min(deadlineMs, Date.now() + (isThorough ? 550 : 240));
      const reharmSet = new Set([...hotMeasures].filter(m => m >= 1 && m <= measures - 2));
      if (hotMeasures.has(0) && measures >= 3) reharmSet.add(1);
      const reharmBars = [...reharmSet].slice(0, 8);
      for (const m of reharmBars) {
        if (shouldCancel?.()) throw new Error('Abgebrochen.');
        if (Date.now() > reharmDeadline) break;
        const cfPitch = bestPiece.voices[cfVoiceId].atStep[m * qPerBar]?.pitch;
        if (cfPitch == null) continue;
        const cfPc = mod12(cfPitch);
        const isPenult = m === measures - 2;
        const prevCh = curHarmonies[m - 1].chord;
        const nextCh = curHarmonies[m + 1].chord;

        const altChords = keyCtx.chords.filter(ch => {
          if (ch.id === curHarmonies[m].chord.id) return false;
          if (ch.isSeventh && !(isPenult && activeVoiceIds.length >= 4)) return false;
          if (!ch.pcsSet.has(cfPc)) return false;
          if (cfVoiceId === botVoiceId && ch.bassPc !== cfPc) return false;
          if (keyCtx.isAncient && ch.quality === 'dim') return false;
          if (ch.rootPc === prevCh.rootPc && ch.inversion === prevCh.inversion) return false;
          if (ch.rootPc === nextCh.rootPc && ch.inversion === nextCh.inversion) return false;
          if (isPenult) {
            const okV = ch.rootDeg === 4 && (ch.inversion === 0 || ch.inversion === 1);
            const okVII = ch.rootDeg === 6 && (ch.inversion === 1 || (keyCtx.mode === 'phrygian' && ch.quality !== 'dim'));
            if (!okV && !okVII) return false;
          }
          return true;
        });

        for (const altCh of altChords) {
          if (Date.now() > reharmDeadline) break;
          const domains = {};
          let feasible = true;
          for (const vId of activeVoiceIds) {
            if (vId === cfVoiceId) { domains[vId] = [cfPitch]; continue; }
            if (voiceRoles[vId] === 'sp4') {
              const st4 = bestPiece.voices[vId].atStep[m * qPerBar];
              if (st4) {
                const tiedOk = altCh.pcsSet.has(mod12(st4.pitch))
                  || getPitchesInRangeWithFallback(vId, altCh.pcsSet, 0, ranges).some(rp => rp < st4.pitch && st4.pitch - rp <= 2);
                if (!tiedOk) { feasible = false; break; }
                domains[vId] = [st4.pitch];
              } else {
                domains[vId] = [null];
              }
              continue;
            }
            const curP = bestPiece.voices[vId].atStep[m * qPerBar]?.pitch ?? 60;
            const pool = getPitchesInRangeWithFallback(vId, altCh.pcsSet, 0, ranges)
              .filter(p => (vId !== botVoiceId || mod12(p) === altCh.bassPc) && Math.abs(p - curP) <= 7)
              .sort((a, b) => Math.abs(a - curP) - Math.abs(b - curP))
              .slice(0, 3);
            if (pool.length === 0) { feasible = false; break; }
            domains[vId] = pool;
          }
          if (!feasible) continue;

          const tuples = [];
          const pick = {};
          const buildTuples = (idx) => {
            if (tuples.length >= 10) return;
            if (idx === activeVoiceIds.length) { tuples.push({ ...pick }); return; }
            const vId = activeVoiceIds[idx];
            for (const p of domains[vId]) {
              if (idx > 0 && p != null && pick[activeVoiceIds[idx - 1]] != null && p >= pick[activeVoiceIds[idx - 1]]) continue;
              pick[vId] = p;
              buildTuples(idx + 1);
            }
          };
          buildTuples(0);

          for (const tup of tuples) {
            if (Date.now() > reharmDeadline) break;
            const voiceOptions = {};
            let bridgeOk = true;
            const maxFigsPerVoice = bestVal.yellowCount > 0 ? 3 : (floridVoiceIds.length <= 1 ? 2 : 1);
            for (const vId of activeVoiceIds) {
              const r = voiceRoles[vId];
              const curN = bestPiece.voices[vId].notes;
              if (r === 'cantus') {
                voiceOptions[vId] = [curN];
              } else if (r === 'sp1') {
                voiceOptions[vId] = [curN.map((sp, idx) => idx === m ? { pitch: tup[vId], startStep: m * qPerBar, durationSteps: qPerBar } : sp)];
              } else if (r === 'sp4') {
                const mStart4 = m * qPerBar, mEnd4 = (m + 1) * qPerBar;
                const st4 = bestPiece.voices[vId].atStep[mStart4];
                if (!st4) { voiceOptions[vId] = [curN]; continue; }
                const next4 = curN[st4.noteIndex + 1];
                const isUntiedEnd = next4 && next4.startStep >= mStart4 && next4.endStep <= mEnd4;
                if (isUntiedEnd) {
                  const isSus = !altCh.pcsSet.has(mod12(st4.pitch));
                  const resList = getPitchesInRangeWithFallback(vId, altCh.pcsSet, 0, ranges)
                    .filter(rp => isSus ? (rp < st4.pitch && st4.pitch - rp <= 2) : (rp !== st4.pitch && Math.abs(rp - st4.pitch) <= 5))
                    .slice(0, 2);
                  if (!resList.length) { bridgeOk = false; break; }
                  voiceOptions[vId] = resList.map(rp => curN.map((sp, idx) => idx === st4.noteIndex + 1 ? { ...sp, pitch: rp } : sp));
                } else if (next4 && next4.startStep >= mStart4 && next4.startStep < mEnd4) {
                  const okNext = altCh.pcsSet.has(mod12(next4.pitch))
                    && (altCh.pcsSet.has(mod12(st4.pitch)) || (next4.pitch < st4.pitch && st4.pitch - next4.pitch <= 2));
                  if (!okNext) { bridgeOk = false; break; }
                  voiceOptions[vId] = [curN];
                } else {
                  if (!altCh.pcsSet.has(mod12(st4.pitch))) { bridgeOk = false; break; }
                  voiceOptions[vId] = [curN];
                }
              } else {
                const win0 = (m - 1) * qPerBar;
                const win2 = (m + 1) * qPerBar;
                const p0 = (m - 1 === 0) ? null : (bestPiece.voices[vId].atStep[win0]?.pitch ?? null);
                const p2 = bestPiece.voices[vId].atStep[win2]?.pitch ?? null;
                if (p2 === null) { bridgeOk = false; break; }
                const fPrev = getFigures({
                  vId, role: r, m: m - 1, measures, chord: prevCh, nextChord: altCh,
                  pStart: p0, pNext: tup[vId], entryStep: entrySteps[vId], keyCtx, isLowestVoice: vId === botVoiceId,
                }).slice(0, maxFigsPerVoice);
                if (fPrev.length === 0) { bridgeOk = false; break; }
                const fCurr = getFigures({
                  vId, role: r, m, measures, chord: altCh, nextChord: nextCh,
                  pStart: tup[vId], pNext: p2, entryStep: entrySteps[vId], keyCtx, isLowestVoice: vId === botVoiceId,
                }).slice(0, maxFigsPerVoice);
                if (fCurr.length === 0) { bridgeOk = false; break; }
                const pref = curN.filter(sp => sp.endStep <= win0);
                const suff = curN.filter(sp => sp.startStep >= win2);
                const optsV = [];
                const maxOptsV = bestVal.yellowCount > 0 ? 4 : 2;
                for (let a = 0; a < fPrev.length; a++) {
                  for (let b = 0; b < fCurr.length; b++) {
                    optsV.push([...pref, ...fPrev[a].spans, ...fCurr[b].spans, ...suff]);
                    if (optsV.length >= maxOptsV) break;
                  }
                  if (optsV.length >= maxOptsV) break;
                }
                voiceOptions[vId] = optsV;
              }
            }
            if (!bridgeOk) continue;

            const newHarms = curHarmonies.map((h, idx) => idx === m ? { ...h, chord: altCh } : h);
            const comboMap = {};
            const tryReharmCombo = (idx) => {
              if (idx === activeVoiceIds.length) {
                const candPiece = assemblePieceFromVoices(measures, keyCtx, voiceRoles, newHarms, comboMap, meter, customRanges);
                if (tryCandidate(candPiece, m)) curHarmonies = newHarms;
                return;
              }
              const vId = activeVoiceIds[idx];
              for (const optN of voiceOptions[vId]) {
                comboMap[vId] = optN;
                tryReharmCombo(idx + 1);
              }
            };
            tryReharmCombo(0);
          }
        }
      }
    }

    // 2. Coupled 2-voice joint 1-bar repair on hot / musicality-sensitive measures
    if (enableCoupledPass && floridVoiceIds.length >= 2 && (bestVal.redCount > 0 || bestVal.yellowCount > 0 || bestVal.greenCount > 0 || isThorough) && Date.now() <= deadlineMs) {
      const vA = floridVoiceIds[0];
      const vB = floridVoiceIds[1];
      const targetBars = hotMeasures.size > 0 ? [...hotMeasures].slice(0, 5) : windowStarts.slice(0, 4);
      for (const m of targetBars) {
        if (shouldCancel?.()) throw new Error('Abgebrochen.');
        if (Date.now() > deadlineMs) break;
        const winStart = m * qPerBar;
        const winEnd = winStart + qPerBar;
        const chordM = curHarmonies[m].chord;
        const nextCh = curHarmonies[m + 1].chord;

        const pStartA = m === 0 ? null : (bestPiece.voices[vA].atStep[winStart]?.pitch ?? null);
        const pEndA = bestPiece.voices[vA].atStep[winEnd]?.pitch ?? null;
        const pStartB = m === 0 ? null : (bestPiece.voices[vB].atStep[winStart]?.pitch ?? null);
        const pEndB = bestPiece.voices[vB].atStep[winEnd]?.pitch ?? null;
        if (pEndA === null || pEndB === null) continue;

        const figsA = getFigures({ vId: vA, role: voiceRoles[vA], m, measures, chord: chordM, nextChord: nextCh, pStart: pStartA, pNext: pEndA, entryStep: entrySteps[vA], keyCtx, isLowestVoice: vA === botVoiceId }).slice(0, 6);
        const figsB = getFigures({ vId: vB, role: voiceRoles[vB], m, measures, chord: chordM, nextChord: nextCh, pStart: pStartB, pNext: pEndB, entryStep: entrySteps[vB], keyCtx, isLowestVoice: vB === botVoiceId }).slice(0, 6);

        const prefA = bestPiece.voices[vA].notes.filter(sp => sp.endStep <= winStart);
        const suffA = bestPiece.voices[vA].notes.filter(sp => sp.startStep >= winEnd);
        const prefB = bestPiece.voices[vB].notes.filter(sp => sp.endStep <= winStart);
        const suffB = bestPiece.voices[vB].notes.filter(sp => sp.startStep >= winEnd);

        for (const fA of figsA) {
          const pieceWithA = replaceVoiceInPiece(bestPiece, vA, [...prefA, ...fA.spans, ...suffA]);
          for (const fB of figsB) {
            const candPiece = replaceVoiceInPiece(pieceWithA, vB, [...prefB, ...fB.spans, ...suffB]);
            tryCandidate(candPiece, m);
          }
        }
      }
    }

    // 2b. Coupled Structural (SP1) + Florid 1-bar repair on remaining yellow hot measures
    if (bestVal.yellowCount > 0 && sp1VoiceIds.length > 0 && floridVoiceIds.length > 0 && Date.now() <= deadlineMs) {
      const targetBars = [...hotMeasures].filter(m => m < measures - 1).slice(0, 4);
      for (const m of targetBars) {
        if (Date.now() > deadlineMs) break;
        const winStart = m * qPerBar;
        const winEnd = winStart + qPerBar;
        const chordM = curHarmonies[m].chord;
        const nextCh = curHarmonies[m + 1].chord;
        for (const sV of sp1VoiceIds) {
          const curSp1 = bestPiece.voices[sV].notes;
          const curP = curSp1[m]?.pitch;
          if (curP == null) continue;
          const sp1Pool = getPitchesInRangeWithFallback(sV, chordM.pcsSet, 0, ranges)
            .filter(p => p !== curP && (sV !== botVoiceId || mod12(p) === chordM.bassPc) && Math.abs(p - curP) <= 7)
            .slice(0, 3);
          if (!sp1Pool.length) continue;
          for (const fV of floridVoiceIds) {
            const pStartF = m === 0 ? null : (bestPiece.voices[fV].atStep[winStart]?.pitch ?? null);
            const pEndF = bestPiece.voices[fV].atStep[winEnd]?.pitch ?? null;
            if (pEndF == null) continue;
            const figsF = getFigures({ vId: fV, role: voiceRoles[fV], m, measures, chord: chordM, nextChord: nextCh, pStart: pStartF, pNext: pEndF, entryStep: entrySteps[fV], keyCtx, isLowestVoice: fV === botVoiceId }).slice(0, 5);
            const prefF = bestPiece.voices[fV].notes.filter(sp => sp.endStep <= winStart);
            const suffF = bestPiece.voices[fV].notes.filter(sp => sp.startStep >= winEnd);
            for (const altSp1 of sp1Pool) {
              const nextSp1 = curSp1.map((n, idx) => idx === m ? { ...n, pitch: altSp1 } : n);
              const pieceWithSp1 = replaceVoiceInPiece(bestPiece, sV, nextSp1);
              for (const fig of figsF) {
                const candPiece = replaceVoiceInPiece(pieceWithSp1, fV, [...prefF, ...fig.spans, ...suffF]);
                tryCandidate(candPiece, m);
              }
            }
          }
        }
      }
    }

    await yieldTick();
    if (!improvedInPass) break;
  }

  return { piece: bestPiece, validation: validatePiece(bestPiece, { dissonance }), music: bestMusic };
}

/**
 * Ultimate emergency fallback piece builder — guarantees the solver NEVER crashes/aborts empty-handed.
 */
function buildUltimateEmergencyPiece(measures, keyCtx, voiceRoles, effectiveCf, cantusVoiceId, entrySteps, meter = '4/4', vocalRanges = VOCAL_RANGES) {
  const qPerBar = quartersPerMeasure(meter);
  const ranges = vocalRanges || VOCAL_RANGES;
  const customRanges = ranges === VOCAL_RANGES ? null : ranges;
  const harmonies = [];
  for (let m = 0; m < measures; m++) {
    const cfPc = mod12(effectiveCf[m]);
    const ch = keyCtx.chords.find(c => !c.isSeventh && c.pcsSet.has(cfPc)) || keyCtx.chords[0];
    harmonies.push({ index: m, startStep: m * qPerBar, endStep: (m + 1) * qPerBar, chord: ch });
  }
  const notesByVoice = {};
  for (const v of VOICE_IDS) {
    const role = voiceRoles[v];
    if (!role || role === 'off') continue;
    if (v === cantusVoiceId) {
      notesByVoice[v] = effectiveCf.map((p, m) => ({ pitch: p, startStep: m * qPerBar, durationSteps: qPerBar }));
    } else {
      const notes = [];
      let prev = null;
      for (let m = 0; m < measures; m++) {
        const pool = getPitchesInRangeWithFallback(v, harmonies[m].chord.pcsSet, 6, ranges);
        const ref = prev ?? (v === 0 ? 72 : v === 4 ? 67 : v === 1 ? 64 : v === 2 ? 57 : 48);
        const p = [...pool].sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref))[0] ?? ref;
        if (m === measures - 1 || role === 'sp1') {
          notes.push({ pitch: p, startStep: m * qPerBar, durationSteps: qPerBar });
        } else {
          const figs = generateEmergencyFallbackFigures({ vId: v, role: role === 'sp4' ? 'sp2' : role, m, measures, chord: harmonies[m].chord, pStart: m === 0 ? null : p, pNext: p, entryStep: entrySteps[v], keyCtx, meter, vocalRanges: ranges });
          notes.push(...figs[0].spans);
        }
        prev = p;
      }
      notesByVoice[v] = notes;
    }
  }
  return assemblePieceFromVoices(measures, keyCtx, voiceRoles, harmonies, notesByVoice, meter, customRanges);
}

function isSpanSurroundedBySteps(spans, pNext, step, qPerBar = 4) {
  if (!spans || spans.length === 0) return false;
  const idx = spans.findIndex(sp => step >= sp.startStep && step < sp.startStep + sp.durationSteps);
  if (idx < 0) return false;
  const sp = spans[idx];
  if ((sp.startStep % qPerBar) === 0) return false;
  const prevP = idx > 0 ? spans[idx - 1].pitch : null;
  const nextP = (idx + 1 < spans.length) ? spans[idx + 1].pitch : pNext;
  if (prevP === null || nextP === null) return false;
  const d1 = Math.abs(sp.pitch - prevP);
  const d2 = Math.abs(nextP - sp.pitch);
  return d1 >= 1 && d1 <= 2 && d2 >= 1 && d2 <= 2;
}

/**
 * Exact Stage 2 mirror of validator's `isUpbeatPassingChordTone` for §43B:
 * quarter-note onset on upbeat, not tied across barline, surrounded by unidirectional steps.
 */
function isFloridUpbeatPassingCT(spans, pNext, step, intervalBetween, qPerBar = 4) {
  if (!spans || spans.length === 0) return false;
  const idx = spans.findIndex(sp => sp.startStep === step);
  if (idx <= 0) return false;
  const sp = spans[idx];
  if ((sp.startStep % qPerBar) === 0 || sp.crossesBarline || sp.durationSteps > 1) return false;
  const prevP = spans[idx - 1].pitch;
  const nextP = (idx + 1 < spans.length) ? spans[idx + 1].pitch : pNext;
  if (prevP === null || nextP === null) return false;
  const iv1 = intervalBetween(prevP, sp.pitch);
  const iv2 = intervalBetween(sp.pitch, nextP);
  return iv1.genericInterval === 2 && iv2.genericInterval === 2
    && !iv1.isAugOrDim && !iv2.isAugOrDim
    && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned);
}

/** Helper workers copy the key. Let their score point to the chords of this one again. */
function adoptKey(piece, keyCtx) {
  piece.keyCtx = keyCtx;
  const chordById = new Map(keyCtx.chords.map(c => [c.id, c]));
  for (const h of piece.harmonies) {
    if (h.chord?.id != null && chordById.has(h.chord.id)) h.chord = chordById.get(h.chord.id);
  }
}

const WORKER_KEY_CACHE = new Map();

function getWorkerKeyCtx({ root, mode, musicaFicta }) {
  const k = `${root}:${mode}:${musicaFicta ? 1 : 0}`;
  let ctx = WORKER_KEY_CACHE.get(k);
  if (!ctx) {
    ctx = buildKeyContext(root, mode, { musicaFicta });
    WORKER_KEY_CACHE.set(k, ctx);
  }
  return ctx;
}

/** Entry point of a helper worker: one complete Stage 1 search. Chords travel by name. */
export function runSkeletonTask({ keySpec, vocalRanges, ...task }) {
  return solveStructuralSkeletons({ ...task, keyCtx: getWorkerKeyCtx(keySpec), vocalRanges: vocalRanges || VOCAL_RANGES })
    .map(skeleton => ({ ...skeleton, harmonies: skeleton.harmonies.map(({ chord, ...h }) => ({ ...h, chordId: chord.id })) }));
}

/**
 * Pure worker-pool task entry point for parallel Stage 2 florid skeleton elaboration.
 */
export function runElaborateSkeletonTask(task) {
  const keyCtx = getWorkerKeyCtx(task.keySpec);
  const chordById = new Map(keyCtx.chords.map(c => [c.id, c]));
  const skeleton = {
    harmonies: task.skeleton.harmonies.map(h => ({
      startStep: h.startStep,
      endStep: h.endStep,
      chord: chordById.get(h.chordId),
    })),
    fixedVoiceNotes: task.skeleton.fixedVoiceNotes,
    beat1Targets: task.skeleton.beat1Targets,
    guideDownbeats: task.skeleton.guideDownbeats,
  };
  return solveFloridForSkeleton({
    skeleton,
    measures: task.measures,
    keyCtx,
    voiceRoles: task.voiceRoles,
    activeVoiceIds: task.activeVoiceIds,
    floridVoiceIds: task.floridVoiceIds,
    entrySteps: task.entrySteps,
    meter: task.meter,
    vocalRanges: task.vocalRanges || VOCAL_RANGES,
    beamWidth: task.beamWidth,
    validateTopK: task.validateTopK,
    dissonance: task.dissonance,
    allowSoftFallback: task.allowSoftFallback,
    isBestEffort: task.isBestEffort,
    preview: null,
  });
}

/** Entry point of a helper worker: one foundation of a setting in species 5. */
export const runFloridTask = (task, shouldCancel) => runFloridFoundationTask(task, solveCounterpoint, shouldCancel);

/** Entry point of a helper worker: polishes one finished candidate. Returns null when nothing got better. */
export async function runPolishTask({ keySpec, harmonies, vocalRanges, budgetMs, ...task }) {
  const keyCtx = getWorkerKeyCtx(keySpec);
  const chordById = new Map(keyCtx.chords.map(c => [c.id, c]));
  adoptKey(task.piece, keyCtx);
  const { piece, validation, music } = await polishWithLNS({
    ...task, keyCtx, vocalRanges: vocalRanges || VOCAL_RANGES,
    skeleton: { harmonies: harmonies.map(h => ({ startStep: h.startStep, endStep: h.endStep, chord: chordById.get(h.chordId) })) },
    deadlineMs: Date.now() + budgetMs,
  });
  return piece === task.piece ? null : { piece, validation, music };
}

function yieldTick() {
  return new Promise(resolve => setTimeout(resolve, 0));
}
