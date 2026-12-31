import { PREVIEW_INTERVAL_MS } from './preview.js';
import { FLORID_STEPS_PER_QUARTER as QUARTER, VOCAL_RANGES, VOICE_IDS, isHigherVoice } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure } from '../theory/meter.js';
import { analyzeInterval, buildKeyContext, detectKeyFromMelody, expectedTritoneResolutionPcs, getIntervalLookup, mod12, modulatingProgression } from '../theory/key.js';
import { shortBars, timeBounds } from '../theory/meter.js';
import { buildPiece, buildVoiceTrack, fitMelodyToVoiceRange, replaceVoiceInPiece, replaceVoicesInPiece } from '../theory/score.js';
import { isChordToneAtStep } from '../validator/nct.js';
import { validatePiece } from './judge.js';
import {
  followsHeldNotes, isChoraleSong, isPlainSong, isSongLine, notesHeldOverBars, phraseCadenceCost, phraseEndNotes, songChordColorCost, stressedToneCost, upbeatChordCost,
} from '../theory/phrase.js';
import { computeEntrySteps, computeMelodyEntrySteps, getAllScalePitchesInRange, getPitchesInRangeForPcs,
  hasRegisterDisbalance, isLegalMelodicStepOrLeap, pitchRegisterCost } from './entryPlan.js';
import { createMelodyHarmonyEvaluator, melodyHarmonyPlans } from './melodyHarmony.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';

const HALF = 2 * QUARTER;
const nextTick = () => new Promise(resolve => setTimeout(resolve, 0));
// Plain song settings: how much the chord sequence weighs against the voice leading of the search.
const HARMONY_LEAD = 3;
const POLISH_PASSES = { fast: 1, standard: 2, thorough: 3, deep: 5 };
const POLISH_BUDGET_MS = { fast: 2500, standard: 6000, thorough: 9000, deep: 14000 };

function redViolationMeasures(validation, measures) {
  const out = new Set();
  for (const issue of validation?.violations || []) {
    if (issue.severity !== 'red' || issue.measure == null) continue;
    const m = Math.max(0, Math.min(measures - 1, issue.measure - 1));
    out.add(m);
    if (m > 0) out.add(m - 1);
    if (m + 1 < measures) out.add(m + 1);
  }
  return out;
}

/** Joint harmony and accompaniment search for a supplied, immutable rhythmic line. */
export async function solveFixedMelody({ fixedMelody, voiceRoles, melodyId, meter = '4/4', vocalRanges = VOCAL_RANGES, mode, tonic, musicaFicta = true, autoTransposeCf, effort,
  harmonicRhythm, onProgress, onPreview, shouldCancel, onCandidate, workerPool = null, foundation = false,
  dissonance = false, finalists = null }) {
  const started = Date.now();
  const report = (phase, percent, message) => onProgress?.({ phase, percent, message, elapsedMs: Date.now() - started });
  const checkCancelled = () => { if (shouldCancel?.()) throw new Error('Abgebrochen.'); };
  const { measures } = fixedMelody;
  const meterId = fixedMelody.meter || meter || '4/4';
  const barSteps = barStepsFor(meterId, QUARTER);
  const qPerBar = quartersPerMeasure(meterId);
  const ranges = vocalRanges || VOCAL_RANGES;
  const customRanges = ranges === VOCAL_RANGES ? null : ranges;
  const activeIds = VOICE_IDS.filter(id => voiceRoles[id] && voiceRoles[id] !== 'off');
  const companionIds = activeIds.filter(id => id !== melodyId);
  const bassId = activeIds.at(-1);
  const scale = QUARTER / fixedMelody.stepsPerQuarter;
  const timing = shortBars(fixedMelody,scale);
  const bounds = timeBounds({...timing,meter:meterId,stepsPerQuarter:QUARTER,measures});
  const fixedNotes = fixedMelody.notes.map(note => ({ ...note, startStep: note.startStep * scale, durationSteps: note.durationSteps * scale }));
  const fit = fitMelodyToVoiceRange(fixedNotes, melodyId, autoTransposeCf, voiceRoles, ranges);
  const range = ranges[melodyId];
  const registrations = [0, ...(autoTransposeCf ? [-12, 12].filter(offset => fit.notes.every(note =>
    note.pitch + offset >= range.min && note.pitch + offset <= range.max)) : [])];
  const baseWidth = effort === 'fast' ? 60 : effort === 'thorough' || effort === 'deep' ? 135 : 95;
  const width = measures >= 10 && companionIds.length >= 3 ? Math.max(baseWidth, 130) : baseWidth;
  let best;
  let nextPreview = 0;
  let previewPhase;

  const makeContext = offset => {
    const shift = fit.shiftSemitones + offset;
    const notes = fit.notes.map(note => ({ ...note, ...(shift ? {spelling:undefined} : {}), pitch: note.pitch + offset }));
    const track = buildVoiceTrack(melodyId, 'melody', notes, measures, QUARTER, meterId);
    const root = tonic == null || tonic === 'auto' ? tonic : mod12(Number(tonic) + shift);
    const keyCtx = detectKeyFromMelody(notes, measures, QUARTER, mode, root, meterId, { musicaFicta });
    const hasTruePickup = Boolean(timing.pickupSteps);
    const allIso = companionIds.every(id => voiceRoles[id] === 'iso');
    const isChoraleTexture = allIso
      || (!companionIds.some(id => ['sp1', 'sp3', 'sp4'].includes(voiceRoles[id]))
        && companionIds.filter(id => voiceRoles[id] === 'sp2').length >= 2);
    let entrySteps;
    if (hasTruePickup) {
      entrySteps = { 0: null, 4: null, 1: null, 2: null, 3: null, [melodyId]: bounds.start };
      if (isChoraleTexture) {
        for (const id of companionIds) entrySteps[id] = bounds.start;
      } else {
        const base = computeEntrySteps(voiceRoles, meterId);
        let hasBar1Entry = false;
        for (const id of companionIds) {
          if (voiceRoles[id] === 'iso') {
            entrySteps[id] = bounds.start;
          } else if (companionIds.length === 1 || voiceRoles[id] === 'sp1') {
            entrySteps[id] = barSteps;
            hasBar1Entry = true;
          } else {
            const off = (base[id] ?? 0) * QUARTER;
            entrySteps[id] = barSteps + off;
            if (off === 0) hasBar1Entry = true;
          }
        }
        if (!hasBar1Entry) {
          const lead = [3, 0, 2, 1, 4].find(id => companionIds.includes(id) && voiceRoles[id] !== 'iso');
          if (lead != null) entrySteps[lead] = barSteps;
        }
      }
    } else {
      entrySteps = computeMelodyEntrySteps(voiceRoles, melodyId, track.firstOnsetStep, QUARTER,
        !keyCtx.allowedPcs.has(mod12(notes[0].pitch)), meterId);
      for (const id of companionIds) {
        entrySteps[id] = voiceRoles[id] === 'iso' ? bounds.start : Math.max(bounds.start, entrySteps[id]);
      }
      // For homophonic chorale-style accompaniments (no whole-note sp1, >=2 sp2 companions, no pickup),
      // start Bass + 1 inner sp2 voice on Beat 1 (legal per §18 Fn. 8: 0 Y18_SIM_START) and the 3rd sp2
      // on Beat 3 (or Beat 2 in 3/4) so Bar 1 already opens with a grounded, complete triad.
      if (track.firstOnsetStep === 0 && bounds.start === 0
        && !companionIds.some(id => voiceRoles[id] === 'sp1' || voiceRoles[id] === 'iso')) {
        const sp2Companions = [3, 0, 2, 1, 4].filter(id => companionIds.includes(id) && voiceRoles[id] === 'sp2');
        if (sp2Companions.length >= 2) {
          const beatUnit = qPerBar === 3 ? QUARTER : HALF;
          entrySteps[sp2Companions[0]] = 0;
          entrySteps[sp2Companions[1]] = 0;
          for (let k = 2; k < sp2Companions.length; k++) {
            entrySteps[sp2Companions[k]] = beatUnit * (k - 1);
          }
        }
      }
    }
    return { ...createSearchContext({ track, keyCtx, measures, meterId, timing, voiceRoles, melodyId, ranges, harmonicRhythm, entrySteps, foundation, dissonance }),
      shift, onCandidate };
  };

  const publish = (phase, measure, outcome, piece, melodyNotes = piece.voices[melodyId].notes) => {
    if (!onPreview || (phase === previewPhase && Date.now() < nextPreview)) return;
    previewPhase = phase;
    nextPreview = Date.now() + PREVIEW_INTERVAL_MS;
    onPreview({ phase, outcome, focus: [measure, measure], piece: {
      ...timing, measures, stepsPerQuarter: QUARTER, ...(meterId !== '4/4' ? { meter: meterId } : {}), activeVoiceIds: activeIds, keyCtx: piece.keyCtx,
      voices: Object.fromEntries(activeIds.map(id => [id, {
        role: piece.voices[id].role, notes: id === melodyId ? melodyNotes : piece.voices[id].notes,
        availableMeasures: id === melodyId || phase === 'lns' ? measures : measure + 1,
      }])),
      harmonies: piece.harmonies.map(harmony => ({ startStep: harmony.startStep, label: harmony.chord.label })),
    } });
  };

  const showPolish = (measure, piece, outcome) => publish('lns', measure, outcome, piece);
  const contexts = registrations.map(makeContext);
  let alreadyPolished = false;
  const yellowEscalateLimit = effort === 'fast' ? Infinity : effort === 'deep' ? 2 : 4;
  for (const tier of ['strict', 'expanded', 'best_effort']) {
    if (tier === 'best_effort' && best && best.validation.redCount > 0 && best.validation.redCount <= 2) {
      best = await polishMelodyAccompaniment(best, 2, checkCancelled, showPolish);
      alreadyPolished = true;
      if (best.validation.redCount === 0) break;
    }
    const attempts = tier === 'strict' ? [...contexts] : tier === 'expanded'
      ? contexts.flatMap(context => [context, ...alternateEntries(context)]) : contexts.slice(0, 1);
    // Held and plain chords suit a chorale, but they can block the suspensions or whole-note bass
    // of a florid setting. Those also get a search with free chord choice.
    let freeSearchPending = contexts[0].floridSong;
    if (freeSearchPending) attempts.splice(1, 0, freeChordContext(contexts[0]));
    for (const context of attempts) {
      checkCancelled();
      report('skeleton', 5, `Harmonien für die Vorgabemelodie in ${context.keyCtx.labelDe} …`);
      let candidate = await searchAccompaniment(context, tier, tier === 'strict' ? width : Math.ceil(width * 1.65),
        (measure, piece) => {
          report('florid', 10 + Math.round(63 * (measure + 1) / measures), `Vorgabemelodie · Takt ${measure + 1} von ${measures} …`);
          publish('florid', measure, 'searching', piece, context.track.notes);
        }, checkCancelled, workerPool);
      if (candidate && tier !== 'best_effort' && candidate.validation.redCount > 0 && candidate.validation.redCount <= 2) {
        const pool = candidate.alternatives?.length ? candidate.alternatives : [candidate];
        let bestPolished = null;
        for (const alt of pool) {
          if (alt.validation.redCount > 2) continue;
          const redBars = redViolationMeasures(alt.validation, measures);
          const p = await polishMelodyAccompaniment({ ...alt, context, tier }, 1, checkCancelled, showPolish,
            { onlyMeasures: redBars.size ? redBars : null });
          if (betterCandidate(p, bestPolished, context.allowHalfBars)) bestPolished = p;
          if (bestPolished.validation.redCount === 0) break;
        }
        if (bestPolished) candidate = bestPolished;
      }
      if (context.freeChordChoice) {
        freeSearchPending = false;
        // With violations left, only a saved red finding tells before polishing which search is better.
        if (best && candidate && best.validation.redCount > 0 && candidate.validation.redCount >= best.validation.redCount) candidate = null;
      }
      if (candidate && betterCandidate(candidate, best, context.allowHalfBars)) {
        best = { ...candidate, context, tier };
        alreadyPolished = false;
      }
      if (best?.validation.redCount === 0 && (best.validation.yellowCount === 0 || (!freeSearchPending
        && (effort === 'fast' || (tier === 'expanded' && (effort !== 'deep' || best.validation.yellowCount <= 2)))))) break;
    }
    if (tier === 'strict' && best?.validation.redCount === 0 && best.validation.yellowCount > 0 && effort !== 'fast') {
      best = await polishMelodyAccompaniment(best, 1, checkCancelled, showPolish, { deadlineMs: Date.now() + 900 });
      if (best.validation.yellowCount <= yellowEscalateLimit) break;
    }
    if (best?.validation.redCount === 0 && (best.validation.yellowCount === 0 || effort === 'fast' || tier === 'expanded')) break;
  }
  if (!best) throw new Error('Für die Vorgabemelodie konnte keine vollständige Begleitung aufgebaut werden.');

  report('lns', 78, 'Prüfe Stimmführung und alternative Harmonisierungen …');
  const passes = Object.hasOwn(POLISH_PASSES, effort) ? POLISH_PASSES[effort] : POLISH_PASSES.standard;
  const budgetMs = Object.hasOwn(POLISH_BUDGET_MS, effort) ? POLISH_BUDGET_MS[effort] : POLISH_BUDGET_MS.standard;
  const remainingPasses = alreadyPolished ? Math.max(1, passes - 1) : passes;
  finalists?.push(best.piece);
  best = await polishMelodyAccompaniment(best, remainingPasses, checkCancelled, showPolish, { deadlineMs: Date.now() + budgetMs });
  const { piece, music, context, tier } = best;
  const validation = validatePiece(piece, { dissonance });
  const elapsedMs = Date.now() - started;
  report('done', 100, `Fertig · Rot: ${validation.redCount} · Gelb: ${validation.yellowCount}`);
  return { piece, validation, keyCtx: piece.keyCtx, elapsedMs, musicalityPenalty: music,
    cantusTranspositionSemitones: context.shift, fallbackTier: validation.redCount ? 'best_effort' : tier === 'strict' ? tier : 'expanded' };
}

/**
 * Everything the search needs to know about one registration of the melody. The main thread and
 * the helper workers build it here, so that both judge every bar alike.
 */
function createSearchContext({ track, keyCtx, measures, meterId, timing, voiceRoles, melodyId, ranges, harmonicRhythm, entrySteps, foundation, dissonance, freeChordChoice = false }) {
  const barSteps = barStepsFor(meterId, QUARTER);
  const bounds = timeBounds({ ...timing, meter: meterId, stepsPerQuarter: QUARTER, measures });
  const activeIds = VOICE_IDS.filter(id => voiceRoles[id] && voiceRoles[id] !== 'off');
  const companionIds = activeIds.filter(id => id !== melodyId);
  const companionRoles = companionIds.map(id => voiceRoles[id]);
  const bassId = activeIds.at(-1);
  const activeIndexById = Array(5).fill(-1);
  activeIds.forEach((id, idx) => { activeIndexById[id] = idx; });
  const pitchDomains = new Map(keyCtx.chords.map(chord =>
    [chord.id, companionIds.map(id => getPitchesInRangeForPcs(id, chord.pcsSet, ranges))]));

  const tonicRootChord = keyCtx.chords.find(c => c.rootDeg === 0 && c.inversion === 0 && !c.isMusicaFicta) || null;
  const tonicFits = step => Boolean(tonicRootChord && (!track.atStep[step] || tonicRootChord.pcsSet.has(mod12(track.atStep[step].pitch))));
  const hasTruePickup = Boolean(timing.pickupSteps);
  const hasPickup = hasTruePickup || (track.firstOnsetStep > 0 && track.firstOnsetStep < barSteps);
  const songLine = isSongLine(track.notes, barSteps);

  // Melody notes tied over a barline carry their chord with them, as far as the companions can move there.
  const grid = meterId === '4/4' && companionRoles.includes('sp2') ? HALF : QUARTER;
  const heldBars = (harmonicRhythm === 'half-bars' && followsHeldNotes(songLine, companionRoles)
    ? notesHeldOverBars(track.notes, measures, barSteps) : Array(measures).fill(null))
    .map(note => note && note.startStep % grid === 0 ? note : null);
  const tieOffsets = heldBars.map((note, m) => [heldBars[m + 1]?.startStep, note?.endStep]
    .filter(step => step != null && step % grid === 0).map(step => step - m * barSteps)
    .filter(offset => offset > 0 && offset < barSteps));
  return {
    timing, bounds, dissonance, measures, meterId, barSteps, qPerBar: quartersPerMeasure(meterId),
    ranges, customRanges: ranges === VOCAL_RANGES ? null : ranges,
    track, keyCtx, ivLookup: getIntervalLookup(keyCtx), shift: 0, onCandidate: null,
    voiceRoles, activeIds, activeIndexById, companionIds, melodyId, bassId,
    harmonicRhythm, allowHalfBars: harmonicRhythm === 'half-bars', freeChordChoice, entrySteps,
    hasPickup, hasTruePickup,
    tonicFitsBar0: bounds.start === 0 && tonicFits(0),
    tonicFitsBar1: hasPickup && tonicFits(barSteps),
    scalePitches: companionIds.map(id => getAllScalePitchesInRange(id, keyCtx, ranges)),
    pitchDomains,
    evaluateHarmony: createMelodyHarmonyEvaluator(track, measures, QUARTER, keyCtx, bassId, meterId, timing, { anyDeparture: freeChordChoice }),
    songLine, heldBars, tieOffsets, foundation,
    // These notes are only the framework of a florid line: their values are not heard in the end.
    isFramework: VOICE_IDS.reduce((is, id) => { is[id] = Boolean(foundation) && foundation.includes(id); return is; }, []),
    choraleSong: !foundation && isChoraleSong(songLine, companionRoles),
    floridSong: songLine && companionRoles.some(role => ['sp1', 'sp3', 'sp4', 'sp5'].includes(role)),
    // In a plain setting the chords are the music: they lead the search, and the parts follow.
    harmonyLeads: isPlainSong(songLine, companionRoles),
  };
}

const planOptions = context => ({ tieOffsets: context.tieOffsets, plainSong: context.harmonyLeads });

/** A wider harmony search: no preference for held or plain chords, and a lenient look at dissonances
 *  that might resolve in the next bar. The validator still judges the result. */
function freeChordContext(context) {
  const { track, measures, keyCtx, bassId, meterId, timing } = context;
  return { ...context, freeChordChoice: true,
    evaluateHarmony: createMelodyHarmonyEvaluator(track, measures, QUARTER, keyCtx, bassId, meterId, timing, { anyDeparture: true }) };
}

function alternateEntries(context) {
  const { companionIds, voiceRoles, entrySteps, hasTruePickup, barSteps, bounds } = context;
  const moving = companionIds.filter(id => voiceRoles[id] !== 'sp1' && voiceRoles[id] !== 'iso');
  const options = [];
  if (hasTruePickup) {
    const delayed = moving.find(id => entrySteps[id] > barSteps);
    if (delayed != null) options.push({ ...context, entrySteps: { ...entrySteps, [delayed]: barSteps } });
    const bar1Voice = companionIds.find(id => entrySteps[id] === barSteps && voiceRoles[id] !== 'iso');
    if (bar1Voice != null && companionIds.length >= 2) {
      options.push({ ...context, entrySteps: { ...entrySteps, [bar1Voice]: bounds.start } });
    }
    return options;
  }
  const first = moving.find(id => entrySteps[id] > 0);
  if (first != null) options.push({ ...context, entrySteps: { ...entrySteps, [first]: context.bounds.start } });
  const quarterVoice = moving.find(id => voiceRoles[id] === 'sp3' && entrySteps[id] === QUARTER);
  if (quarterVoice != null && !Object.values(entrySteps).includes(3 * QUARTER)) {
    options.push({ ...context, entrySteps: { ...entrySteps, [quarterVoice]: 3 * QUARTER } });
  }
  return options;
}

/**
 * Dedicated harmonic progression scorer for fixed melodies / chorales.
 * Keeps Cantus-Firmus scoring in `skeleton.js` untouched while favoring grounded
 * I/IV/V/vi/ii6 harmony, avoiding gratuitous `iii`/`iii6` in major and excessive
 * first inversions, and permitting idiomatic primary oscillations (I-V-I, I-IV-I).
 */
function scoreMelodyHarmonyProgression(prevChord, prevChord2, chord, m, context, isWithinBarSplit = false) {
  const { measures, keyCtx, voiceRoles, bassId } = context;
  const botIsFlorid = voiceRoles[bassId] !== 'sp1';
  const isLast = m === measures - 1;
  const isPenult = m === measures - 2;
  const isModalB7 = keyCtx.isAncient && (keyCtx.mode === 'dorian' || keyCtx.mode === 'mixolydian' || keyCtx.mode === 'aeolian');
  const isPhrygian = keyCtx.mode === 'phrygian';
  const isLydian = keyCtx.mode === 'lydian';
  let cost = 0;

  const held = prevChord && !isWithinBarSplit ? context.heldBars[m] : null;
  if (held) {
    if (prevChord === chord) return 0; // one chord under the tied note, not a repeated one
    // A new chord on the barline is meant for a suspension: the tied note clashes and steps down.
    const next = context.track.notes[held.index + 1];
    const stepsDown = next && next.pitch < held.pitch && held.pitch - next.pitch <= 2;
    cost += chord.pcsSet.has(mod12(held.pitch)) ? 170 : stepsDown ? 20 : 90;
  }

  if (prevChord) {
    // 1. §59 Harmonic rhythm (exempt pickup bar 0 -> bar 1 downbeat)
    const fromTruePickup = m === 1 && context.hasTruePickup && !isWithinBarSplit;
    const sameRoot = prevChord.rootPc === chord.rootPc && prevChord.quality === chord.quality;
    if (sameRoot && !fromTruePickup) {
      if (isWithinBarSplit) {
        cost += prevChord.inversion === chord.inversion ? 220 : 20;
      } else if (context.songLine && !context.freeChordChoice) {
        // Songs hold a harmony over the barline all the time. A heavy penalty here pushed the
        // search into iii6, IV6 and vi6 just to change chord.
        const primary = chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4;
        cost += primary ? 10 : 80;
        if (prevChord2 && prevChord2.rootPc === chord.rootPc) cost += 70;
      } else if (prevChord.inversion === chord.inversion) {
        cost += (m === 1 ? 520 : 420);
      } else if (prevChord2 && prevChord2.rootPc === chord.rootPc) {
        cost += 460;
      } else {
        cost += 28; // clean I -> I6 / I6 -> I prolongation across barline
      }
    }
    if (fromTruePickup && prevChord.rootDeg === 4 && chord.rootDeg === 0 && chord.inversion === 0) {
      cost -= 28; // idiomatic V (pickup) -> I (bar 1 downbeat)
    }

    // 2. Anti-oscillation: permit idiomatic I-V-I / I-IV-I / I-vi-I pendulums, damp secondary A-B-A chatter
    if (prevChord2 && prevChord2.rootDeg === chord.rootDeg && prevChord.rootDeg !== chord.rootDeg) {
      const isPrimaryOsc = (chord.rootDeg === 0 || prevChord.rootDeg === 0)
        && (chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4 || chord.rootDeg === 5)
        && (prevChord.rootDeg === 0 || prevChord.rootDeg === 3 || prevChord.rootDeg === 4 || prevChord.rootDeg === 5);
      if (!isPrimaryOsc) cost += isLast ? 10 : 75;
    }
  }

  // 3. Scale-degree naturalness & grounded root positions
  if (chord.isSeventh) {
    cost += 12;
  } else if (chord.quality === 'dim') {
    if (isPenult && chord.rootDeg === 6) cost += 8;
    else if (chord.rootDeg === 1) cost += 26 + (botIsFlorid ? 90 : 0);
    else cost += 200 + (botIsFlorid ? 120 : 0);
  } else if (!isLast) {
    if (chord.rootDeg === 2 && !keyCtx.isMinor && !isPhrygian) {
      // Suppress gratuitous iii / iii6 in major & non-Phrygian modes (further reinforced in musicality.js)
      cost += keyCtx.isAncient
        ? (chord.inversion === 1 ? 115 : 90)
        : (chord.inversion === 1 ? 145 : 115);
    } else if (chord.rootDeg === 6 && !isPenult) {
      cost += (isModalB7 && chord.quality === 'major') ? -10 : 65;
    } else if (isPhrygian && (chord.rootDeg === 1 || chord.rootDeg === 3)) {
      cost -= 14;
    } else if (isLydian && chord.rootDeg === 1) {
      cost -= 10;
    } else if (chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4) {
      // Primary tonal pillars I, IV, V (strongly favor grounded root position!)
      cost += chord.inversion === 0 ? -36 : -6;
    } else if (chord.rootDeg === 5) {
      cost += chord.inversion === 0 ? -14 : 12;
    } else if (chord.rootDeg === 1) {
      cost += chord.inversion === 1 ? -16 : 8;
    } else if (keyCtx.isMinor && chord.rootDeg === 2) {
      cost += chord.inversion === 0 ? -24 : -4; // relative major III in minor is natural
    }
  }

  // 2-voice fixed melody: avoid interior harmonies whose required bass pitch forces a hollow octave/unison under the melody!
  const openingBar = context.hasTruePickup ? 1 : 0;
  if (context.activeIds.length === 2 && context.melodyId !== bassId && m > openingBar && !isLast) {
    const melStep = isWithinBarSplit ? (m * context.barSteps + (context.qPerBar === 3 ? QUARTER : HALF)) : (m * context.barSteps);
    const melNote = context.track.atStep[melStep];
    if (melNote) {
      const melPc = mod12(melNote.pitch);
      if (chord.bassPc === melPc) cost += 125;
      else if (mod12(melPc - chord.bassPc) === 7) cost += 35;
      else if ([3, 4, 8, 9].includes(mod12(melPc - chord.bassPc))) cost -= 28;
    }
  }

  // Keep bass grounded: discourage long chains of 1st inversions
  if (!isLast && !isPenult && chord.inversion === 1 && chord.rootDeg !== 1 && chord.quality !== 'dim') {
    cost += 18;
    if (prevChord?.inversion === 1) cost += 28;
    if (prevChord?.inversion === 1 && prevChord2?.inversion === 1) cost += 45;
  }

  if (context.songLine && !context.freeChordChoice && !isLast) cost += songChordColorCost(chord, isPenult, context.activeIds.length, !context.floridSong);

  // Penultimate & final cadence preference
  if (isPenult) {
    if (isPhrygian && chord.rootDeg === 6) cost -= 24;
    else if (chord.rootDeg === 4 && chord.inversion === 0) cost -= 34;
    if (chord.usesFictaLeadingTone && prevChord) {
      cost += prevChord.pcsSet.has(keyCtx.natural7Pc) ? 220 : -34;
    }
    if (prevChord && (prevChord.rootDeg === 3 || prevChord.rootDeg === 1 || prevChord.rootDeg === 5)) cost -= 18;
  }
  if (isLast && chord.isPicardy && prevChord) {
    cost += prevChord.pcsSet.has(keyCtx.baseScalePcs[2]) ? 240 : 0;
  }

  if (prevChord) {
    // 4. Functional & modal root motion
    const degMove = (chord.rootDeg - prevChord.rootDeg + 7) % 7;
    if (degMove === 3) cost -= 22;      // down 5th (V->I, IV->I? no I->IV, ii->V, vi->ii)
    else if (degMove === 1) cost -= 16; // up 2nd (IV->V, I->ii, V->vi)
    else if (degMove === 5) cost -= 12; // down 3rd (I->vi, vi->IV, IV->ii)
    else if (degMove === 4) cost -= 10; // up 5th (I->V, IV->I)
    else if (degMove === 6) {
      if (prevChord.rootDeg === 5 && chord.rootDeg === 4) cost -= 10; // vi -> V
      else if (isModalB7 && prevChord.rootDeg === 0 && chord.rootDeg === 6) cost -= 10;
      else if (prevChord.rootDeg === 4 && chord.rootDeg === 3) cost += (keyCtx.isAncient ? 10 : 38);
      else cost += (keyCtx.isAncient ? 10 : 18);
    } else if (degMove === 2) {
      cost += 18;
    }

    // 5. §57 Modulating progressions
    const modulation = modulatingProgression(prevChord, chord, keyCtx);
    if (modulation) cost += modulation === 'A' ? 420 : 380;

    // 6. §35A/B Melodic minor VI# / VII♮ resolution
    if (keyCtx.isMinor) {
      if (prevChord.usesRaised6 && !chord.pcsSet.has(keyCtx.raised7Pc)) cost += 590;
      if (prevChord.usesNatural7 && !chord.pcsSet.has(keyCtx.natural6Pc)) cost += 340;
      if (!isPenult) {
        if (chord.usesRaised6) cost += (m === measures - 3 ? 95 : 220);
        if (chord.usesNatural7 && chord.rootDeg !== 2) cost += 85;
      }
    }
  }
  return cost;
}

/**
 * What a chord costs the ear at its place in a finished song setting, given the two chords before it. For a
 * search that chooses its own chords; `slot` is { startStep, endStep }. Null when the score has another time grid.
 */
export function songHarmonyCost(piece) {
  const melodyId = piece.activeVoiceIds.find(id => piece.voices[id].role === 'melody'), meterId = piece.meter || '4/4';
  if (melodyId == null || (piece.stepsPerQuarter ?? 1) !== QUARTER) return null;
  const { measures, keyCtx } = piece, track = piece.voices[melodyId], voiceRoles = Object.fromEntries(piece.activeVoiceIds.map(id => [id, piece.voices[id].role]));
  const timing = { ...(piece.pickupSteps ? { pickupSteps: piece.pickupSteps } : {}), ...(piece.finalSteps ? { finalSteps: piece.finalSteps } : {}) };
  const context = createSearchContext({ track, keyCtx, measures, meterId, timing, voiceRoles, melodyId, ranges: piece.vocalRanges || VOCAL_RANGES,
    harmonicRhythm: piece.harmonicRhythm, entrySteps: {}, foundation: false, dissonance: true });
  const { barSteps, bounds } = context, ends = new Set(phraseEndNotes(track.notes, barSteps, QUARTER).map(note => note.startStep));
  return (chord, slot, prev, prev2) => {
    const measure = Math.floor(slot.startStep / barSteps), within = slot.startStep % barSteps !== 0 && slot.startStep !== bounds.start;
    let cost = scoreMelodyHarmonyProgression(prev, prev2, chord, measure, context, within);
    if (!prev) {
      cost += context.hasPickup && context.songLine ? upbeatChordCost(chord) : chord.rootDeg === 0 && chord.inversion === 0 ? -150 : 90;
    } else if (measure === 1 && context.tonicFitsBar1 && !within) cost += chord.rootDeg === 0 && chord.inversion === 0 ? -140 : 0;
    if (within && measure < measures - 1) cost += splitPlanPenalty({ harmonies: [{ startStep: measure * barSteps, chord: prev }, { startStep: slot.startStep, chord }] }, measure, context);
    if (measure < measures - 2) for (const step of ends) if (step >= slot.startStep && step < slot.endStep) cost += phraseCadenceCost(chord, keyCtx);
    if (context.harmonyLeads) cost += stressedToneCost({ chord, startStep: slot.startStep, endStep: slot.endStep }, track.atStep, barSteps, QUARTER);
    return cost;
  };
}

function splitPlanPenalty(plan, measure, context) {
  const { measures, allowHalfBars, track, qPerBar } = context;
  if (plan.harmonies.length <= 1) return 0;
  if (context.tieOffsets[measure].includes(plan.harmonies[1].startStep - measure * context.barSteps)) return 0;
  if (!allowHalfBars) return measure === measures - 2 ? 110 : 340;
  if (measure === measures - 2) return 55;
  const splitStep = plan.harmonies[1].startStep;
  const atSplit = track.atStep[splitStep];
  const atStart = track.atStep[plan.harmonies[0].startStep];
  // In 3/4 time a mid-bar split leaves only 1 beat per chord, so require stronger melodic motivation.
  if (qPerBar === 3) {
    if (atSplit && !atSplit.isOnset) return 290;
    if (atSplit && atStart && atSplit.pitch === atStart.pitch) return 210;
    return 165;
  }
  if (atSplit && !atSplit.isOnset) return 250;
  if (atSplit && atStart && atSplit.pitch === atStart.pitch) return 145;
  return context.harmonyLeads ? 30 : 90; // a chord to each half is the normal pace of a plain setting
}

/**
 * Exact backward dynamic programming over harmony plans from bar M-1 down to 0.
 * Computes minimum future harmonic/cadential/melody-NCT cost after each plan so
 * forward beam search prioritizes feasible continuations (A* f = g + h) and avoids dead ends.
 */
function computeFutureHarmonyCosts(plans, context) {
  const { measures, evaluateHarmony } = context;
  const totalFrom = Array.from({ length: measures }, () => new Map());
  const futureAfter = Array.from({ length: measures }, () => new Map());

  const lastM = measures - 1;
  for (const plan of plans[lastM]) {
    const splitCost = plan.harmonies.length > 1
      ? splitPlanPenalty(plan, lastM, context) + scoreMelodyHarmonyProgression(plan.harmonies[0].chord, null, plan.harmonies[1].chord, lastM, context, true)
      : 0;
    const selfEval = evaluateHarmony(lastM, null, plan).cost;
    totalFrom[lastM].set(plan.key, plan.cadenceCost + splitCost + selfEval);
    futureAfter[lastM].set(plan.key, 0);
  }

  for (let m = lastM - 1; m >= 0; m--) {
    const nextTotal = totalFrom[m + 1];
    // Representative next-bar plans: single best continuation per opening chord ID (<= ~14 entries)
    const bestByFirstChord = new Map();
    for (const np of plans[m + 1]) {
      const cId = np.harmonies[0].chord.id;
      const tot = nextTotal.get(np.key) ?? Infinity;
      const cur = bestByFirstChord.get(cId);
      if (!cur || tot < cur.tot) bestByFirstChord.set(cId, { plan: np, tot });
    }
    const repNext = [...bestByFirstChord.values()].sort((a, b) => a.tot - b.tot);

    for (const plan of plans[m]) {
      const lastChord = plan.harmonies.at(-1).chord;
      let bestNext = Infinity;
      for (let i = 0; i < repNext.length; i++) {
        const { plan: np, tot } = repNext[i];
        if (tot >= bestNext) break;
        const prog = scoreMelodyHarmonyProgression(lastChord, null, np.harmonies[0].chord, m + 1, context, false);
        const cand = prog + tot;
        if (cand < bestNext) bestNext = cand;
      }
      const nextVal = Number.isFinite(bestNext) ? bestNext : 0;
      futureAfter[m].set(plan.key, nextVal);
      const splitCost = plan.harmonies.length > 1
        ? splitPlanPenalty(plan, m, context)
          + scoreMelodyHarmonyProgression(plan.harmonies[0].chord, null, plan.harmonies[1].chord, m, context, true)
        : 0;
      const selfEval = evaluateHarmony(m, null, plan).cost;
      totalFrom[m].set(plan.key, plan.cadenceCost + splitCost + selfEval + nextVal);
    }
  }
  return futureAfter;
}

async function searchAccompaniment(context, tier, width, onMeasure, checkCancelled, workerPool = null) {
  const { measures, meterId, barSteps, track, keyCtx, activeIds, companionIds, melodyId, evaluateHarmony, harmonicRhythm } = context;
  const broad = tier !== 'strict';
  const harmonyWeight = context.harmonyLeads ? HARMONY_LEAD : 1;
  const plans = melodyHarmonyPlans(track, measures, QUARTER, keyCtx, activeIds.length, harmonicRhythm, broad, meterId, context.timing, planOptions(context));
  const futureAfter = computeFutureHarmonyCosts(plans, context);
  const usePool = Boolean(workerPool && workerPool.size >= 2 && !context.onCandidate);
  let poolCtxId = 0;
  let planLookupByMeasure = null;
  let chordById = null;
  if (usePool) {
    poolCtxId = Math.floor(Math.random() * 1e9) + 1;
    planLookupByMeasure = plans.map(opts => new Map(opts.map(p => [p.key, p])));
    chordById = new Map(keyCtx.chords.map(c => [c.id, c]));
    await workerPool.broadcast('initFixedContext', {
      ctxId: poolCtxId,
      measures,
      meterId,
      timing: context.timing,
      keySpec: { root: keyCtx.root, mode: keyCtx.mode, musicaFicta: keyCtx.musicaFicta },
      voiceRoles: context.voiceRoles,
      foundation: context.foundation,
      dissonance: context.dissonance,
      freeChordChoice: context.freeChordChoice,
      melodyId,
      harmonicRhythm,
      entrySteps: context.entrySteps,
      ranges: context.customRanges,
      melodyNotes: track.notes.map(({ pitch, startStep, durationSteps, spelling }) => ({
        pitch, startStep, durationSteps, ...(spelling ? { spelling } : {}),
      })),
      broad,
    });
  }
  let beam = [{ lines: Array(companionIds.length).fill(null), pitches: Array(5).fill(null), plans: [], cost: 0, ruleCost: 0, disbalance: 0 }];
  try {
  for (const [measure, options] of plans.entries()) {
    checkCancelled();
    const byPlan = new Map();
    const pickedByPrevPair = new Map();
    const futureMap = futureAfter[measure];
    for (const state of beam) {
      const previous = state.plans.at(-1);
      const previousPrevious = state.plans.at(-2);
      const prevPairKey = `${previousPrevious?.key ?? '-'}/${previous?.key ?? '-'}`;
      let picked = pickedByPrevPair.get(prevPairKey);
      if (picked === undefined) {
        const ranked = options.map(plan => {
          const analysis = evaluateHarmony(measure, previous, plan);
          const progression = harmonyProgressionCost(plan, previous, previousPrevious, measure, context) * harmonyWeight;
          const boundaryCost = previous ? evaluateHarmony(measure - 1, previousPrevious, previous, plan).cost : 0;
          const guideCost = analysis.cost + boundaryCost * 0.65;
          const hFuture = futureMap.get(plan.key) ?? 0;
          const outlook = hFuture >= 10000 ? 10000 : context.harmonyLeads ? hFuture * harmonyWeight : 0;
          return { plan, analysis, progression, guideCost, outlook, delta: progression + guideCost + outlook };
        }).sort((a, b) => a.delta - b.delta);

        const feasible = tier !== 'best_effort' ? ranked.filter(item => item.analysis.cost < 10000) : [];
        const chosenPool = feasible.length > 0 ? feasible : ranked;
        const singles = chosenPool.filter(item => item.plan.harmonies.length === 1);
        const splits = chosenPool.filter(item => item.plan.harmonies.length > 1);
        picked = [...singles.slice(0, broad ? 6 : 4), ...splits.slice(0, broad ? 6 : 4)];
        for (const item of chosenPool) {
          if (picked.length >= (broad ? 12 : 8)) break;
          if (!picked.includes(item)) picked.push(item);
        }
        pickedByPrevPair.set(prevPairKey, picked);
      }

      const stateBase = state.cost + state.ruleCost;
      for (const { plan, analysis, progression, guideCost, outlook, delta } of picked) {
        const rank = stateBase + delta;
        let group = byPlan.get(plan.key);
        if (!group) byPlan.set(plan.key, group = { plan, states: [], rank, outlook: context.harmonyLeads ? outlook : 0 });
        group.states.push({ ...state, plans: [...state.plans, plan], analysis,
          cost: state.cost + progression, guideCost });
        if (rank < group.rank) group.rank = rank;
      }
    }

    const allGroups = [...byPlan.values()].sort((a, b) => a.rank - b.rank);
    const maxGroups = broad ? 11 : 8;
    // Guarantee balanced single-chord and split-chord representation so splits never crowd out single-chord paths (esp. in 3/4).
    const singleGroups = allGroups.filter(g => g.plan.harmonies.length === 1);
    const splitGroups = allGroups.filter(g => g.plan.harmonies.length > 1);
    const groups = [...singleGroups.slice(0, broad ? 5 : 4), ...splitGroups.slice(0, broad ? 5 : 4)];
    for (const g of allGroups) {
      if (groups.length >= maxGroups) break;
      if (!groups.includes(g)) groups.push(g);
    }
    groups.sort((a, b) => a.rank - b.rank);
    const throughStep = (measure + 1) * barSteps;
    const final = measure === measures - 1;
    const frontier = throughStep - barSteps;
    const useWindow = !final && measure >= 5;
    const winFromStep = useWindow ? (measure - 4) * barSteps : 0;
    const winScoreFrom = useWindow ? (measure - 2) * barSteps : 0;
    const winSplitStep = !final && measure >= 4 ? (measure - 1) * barSteps : null;

    if (usePool && groups.length >= 2) {
      const localWidth = Math.max(broad ? 28 : 15, Math.ceil(width * 2.8 / groups.length));
      const groupResults = await workerPool.map(
        groups,
        'evalFixedGroup',
        ({ plan, states, outlook }) => ({
          ctxId: poolCtxId,
          measure,
          planKey: plan.key,
          outlook,
          tier,
          localWidth,
          throughStep,
          final,
          frontier,
          useWindow,
          winFromStep,
          winScoreFrom,
          winSplitStep,
          states: states.map(st => ({
            lines: st.lines,
            pitches: st.pitches,
            planKeys: st.plans.map(p => p.key),
            cost: st.cost,
            ruleCost: st.ruleCost,
            frozenRuleCost: st.frozenRuleCost || 0,
            nextFreezeCost: st.nextFreezeCost || 0,
            guideCost: st.guideCost,
            disbalance: st.disbalance,
            barOpening: st.barOpening,
          })),
        }),
        { shouldCancel: checkCancelled }
      );
      if (final) {
        let best = null;
        const topFinal = [];
        for (const res of groupResults) {
          if (!res) continue;
          const hydrate = (cand) => {
            if (!cand) return null;
            if (cand.plans) return cand;
            cand.piece.keyCtx = keyCtx;
            for (const h of cand.piece.harmonies) {
              if (h.chord?.id != null && chordById.has(h.chord.id)) h.chord = chordById.get(h.chord.id);
            }
            cand.plans = cand.planKeys.map((k, mIdx) => planLookupByMeasure[mIdx].get(k));
            delete cand.planKeys;
            return cand;
          };
          const gBest = hydrate(res.best);
          if (gBest && betterCandidate(gBest, best, context.allowHalfBars)) best = gBest;
          for (const alt of res.topFinal || []) topFinal.push(hydrate(alt));
        }
        if (!best) return null;
        if (best.validation.redCount > 0 && topFinal.length > 1) {
          topFinal.sort((a, b) => (betterCandidate(a, b, context.allowHalfBars) ? -1 : 1));
          best.alternatives = topFinal.slice(0, 3);
        }
        onMeasure(measure, best.piece);
        return best;
      }
      const assessed = [];
      for (const res of groupResults) {
        if (!res?.assessed?.length) continue;
        for (const st of res.assessed) {
          st.plans = st.planKeys.map((k, mIdx) => planLookupByMeasure[mIdx].get(k));
          delete st.planKeys;
          assessed.push(st);
        }
      }
      if (!assessed.length) return null;
      beam = pruneStates(assessed, width, true);
      onMeasure(measure, materialize(context, beam[0]));
      await nextTick();
      continue;
    }

    const arrivals = [];
    for (const { plan, states, outlook } of groups) {
      const localWidth = Math.max(broad ? 28 : 15, Math.ceil(width * 2.8 / groups.length));
      for (const state of searchMeasure(context, measure, plan, states, tier, localWidth)) {
        state.outlook = outlook;
        arrivals.push(state);
      }
    }
    if (!arrivals.length) return null;

    const clippedMelody = track.notes.filter(note => note.startStep < throughStep).map(note => ({
      ...note,
      durationSteps: Math.min(throughStep, note.endStep) - note.startStep,
    }));
    const melodyTrack = buildVoiceTrack(melodyId, 'melody', clippedMelody, measures, QUARTER, meterId);
    let best;
    const topFinal = [];
    const assessed = [];
    for (const state of arrivals) {
      const piece = materialize(context, state, melodyTrack);
      const maxRed = final && !context.onCandidate && best && best.validation.redCount === 0 ? 0 : Infinity;
      const validation = validatePiece(piece, {
        dissonance: context.dissonance,
        fromStep: winFromStep,
        scoreFromStep: winScoreFrom,
        splitStep: winSplitStep,
        throughStep,
        includeStrictNotes: false,
        includeInputWarnings: false,
        skipDetails: !(final && context.onCandidate),
        collectViolations: final,
        frontierStep: final ? null : frontier,
        maxRedCount: maxRed,
      });
      if (validation.aborted) continue;
      if (final) {
        const allowHB = context.allowHalfBars;
        const skipMusic = !context.onCandidate && best && (
          validation.redCount > best.validation.redCount
          || (validation.redCount === best.validation.redCount && (
            (validation.redCount > 0 && countMelodyNctRed(validation) > countMelodyNctRed(best.validation))
            || (validation.redCount === 0 && (
              (!allowHB && validation.styleExceptions.length > best.validation.styleExceptions.length)
              || ((allowHB || validation.styleExceptions.length === best.validation.styleExceptions.length) && validation.yellowCost > best.validation.yellowCost)
            ))
          ))
        );
        const music = skipMusic ? Infinity : computeMusicalityPenalty(piece, validation);
        const candidate = { piece, validation, music, plans: state.plans };
        context.onCandidate?.(validation,piece,candidate.music,context.shift,tier);
        if (betterCandidate(candidate, best, allowHB)) best = candidate;
        if (validation.redCount > 0 && validation.redCount <= 2) {
          topFinal.push(candidate);
        }
      } else {
        // A tie or stepwise figure near the frontier can acquire its resolution in the next bar.
        const styleExcWeight = context.allowHalfBars ? (context.qPerBar === 3 ? 220 : 125) : 800;
        let nextFreezeCost = validation.beforeSplitRuleCost;
        if (context.allowHalfBars && winSplitStep != null && validation.styleExceptions.length) {
          let preSplitExc = 0;
          for (const ex of validation.styleExceptions) if (ex.step < winSplitStep) preSplitExc++;
          nextFreezeCost -= preSplitExc * (800 - styleExcWeight);
        }
        const frozenRuleCost = useWindow ? (state.frozenRuleCost || 0) + (state.nextFreezeCost || 0) : 0;
        const windowRuleCost = validation.styleExceptions.length * styleExcWeight
          + validation.redCost - validation.frontierPendingReds * 9600
          + validation.yellowCost * 2.4 + validation.yellowCount * 140
          + validation.greenCost * 0.25;
        const ruleCost = frozenRuleCost + windowRuleCost;
        assessed.push({ ...state, guideCost: state.outlook, ruleCost, frozenRuleCost, nextFreezeCost, piece });
      }
    }
    if (final) {
      if (best && best.validation.redCount > 0 && topFinal.length > 1) {
        topFinal.sort((a, b) => (betterCandidate(a, b, context.allowHalfBars) ? -1 : 1));
        best.alternatives = topFinal.slice(0, 3);
      }
      onMeasure(measure, best.piece);
      return best;
    }
    beam = pruneStates(assessed, width, true);
    onMeasure(measure, beam[0].piece);
    beam.forEach(state => { delete state.piece; });
    await nextTick();
  }
  return null;
  } finally {
    if (usePool) workerPool.broadcast('clearFixedContext', { ctxId: poolCtxId }).catch(() => {});
  }
}

function harmonyProgressionCost(plan, previous, previousPrevious, measure, context) {
  const { measures, allowHalfBars, tonicFitsBar0, hasPickup, tonicFitsBar1 } = context;
  const first = plan.harmonies[0].chord;
  let cost = context.freeChordChoice ? plan.cadenceCost - (plan.phraseCost ?? 0) : plan.cadenceCost;
  if (previous) {
    const prior = previous.harmonies;
    const prevChord = prior.at(-1).chord;
    const prevChord2 = prior.at(-2)?.chord ?? previousPrevious?.harmonies.at(-1).chord ?? null;
    cost += scoreMelodyHarmonyProgression(prevChord, prevChord2, first, measure, context, false);
    if (measure === 1 && tonicFitsBar1 && first.rootDeg === 0 && first.inversion === 0) cost -= 140;
  } else {
    // Bar 0 opening Tonic preference is already carried by plan.cadenceCost when tonicFitsBar0; avoid double-counting.
    if (!tonicFitsBar0) {
      if (hasPickup && context.songLine && !context.freeChordChoice) {
        cost += upbeatChordCost(first);
      } else if (hasPickup) {
        cost += first.rootDeg === 0 || first.rootDeg === 4 ? 0 : 110;
      } else {
        cost += first.rootDeg === 0 && first.inversion === 0 ? 0 : 90;
      }
    }
    cost += scoreMelodyHarmonyProgression(null, null, first, measure, context, false);
  }
  if (plan.harmonies.length > 1) {
    cost += splitPlanPenalty(plan, measure, context);
    const prevOfSecond2 = previous ? previous.harmonies.at(-1).chord : null;
    cost += scoreMelodyHarmonyProgression(first, prevOfSecond2, plan.harmonies[1].chord, measure, context, true);
  }
  return cost;
}

function searchMeasure(context, measure, plan, states, tier, width) {
  const { track, companionIds, voiceRoles, entrySteps, measures, barSteps, qPerBar } = context;
  const start = measure * barSteps;
  const final = measure === measures - 1;
  const end = final && context.timing.finalSteps ? start + context.timing.finalSteps : start + barSteps;
  const finalSplitOffset = final && plan.harmonies.length > 1 ? plan.harmonies[1].startStep - start : 0;
  const steps = new Set([start, end, ...plan.harmonies.map(harmony => harmony.startStep)]);
  for (const id of companionIds) {
    const role = voiceRoles[id];
    const unit = role === 'sp3' || (qPerBar === 3 && (role === 'sp2' || role === 'sp4')) ? QUARTER : HALF;
    if (final || role === 'sp1' || role === 'iso') continue;
    for (let step = start + unit; step < end; step += unit) if (step >= entrySteps[id]) steps.add(step);
  }
  for (let step = start + 1; step < end; step++) {
    const note = track.atStep[step];
    if (note?.isOnset || (!note && track.atStep[step - 1])) steps.add(step);
  }
  if (measure===0) steps.add(context.bounds.start);
  const events = [...steps].filter(s=>s>=context.bounds.start && s<context.bounds.end && s<end).sort((a, b) => a - b).map((step, index, activeSteps) => {
    const harmony = plan.harmonies.find(item => step < item.endStep);
    return { step, duration: (activeSteps[index + 1] ?? Math.min(end,context.bounds.end)) - step, offset: step - start, measure, harmony,
      atHarmonyStart: harmony.startStep === step || step===context.bounds.start, final, finalSplitOffset, fixed: track.atStep[step],
      midBarHarmony: plan.harmonies.find(item => start + HALF < item.endStep), following: plan.harmonies };
  });
  let beam = pruneStates(states, width);
  for (const event of events) {
    const arrivals = [];
    for (const state of beam) expandEvent(context, state, event, tier, arrivals);
    if (!arrivals.length) return [];
    beam = pruneStates(arrivals, width);
  }
  return beam;
}

function expandEvent(context, state, event, tier, arrivals) {
  if (event.offset === 0 && context.heldBars[event.measure] && state.plans.at(-2)?.harmonies.at(-1).chord === event.harmony.chord) {
    event = { ...event, atHarmonyStart: false, chordContinues: true };
  }
  const { activeIds, activeIndexById, companionIds, melodyId, bassId, barSteps, keyCtx, ivLookup } = context;
  const pitches = state.pitches.slice();
  const lines = state.lines.slice();
  const onsets = Array(5).fill(false);
  const fixedInfo = state.analysis.atStep[event.offset];
  pitches[melodyId] = event.fixed?.pitch ?? null;
  onsets[melodyId] = event.fixed?.isOnset ?? false;
  const optionLimit = companionIds.length >= 4 ? (tier === 'strict' ? 4 : 5) : (companionIds.length >= 3 ? (tier === 'strict' ? 6 : 7) : Infinity);
  const fixedPitch = pitches[melodyId];
  const melActIdx = activeIndexById[melodyId];
  const prevHarmony = state.plans.at(-2)?.harmonies.at(-1) ?? null;
  const chord = event.harmony.chord;
  const pcsSet = chord.pcsSet;
  const isStrict = tier === 'strict';
  const isBestEffort = tier === 'best_effort';
  const activeLt = event.atHarmonyStart
    ? (chord.usesFictaLeadingTone ? keyCtx.fictaRaised7Pc : (keyCtx.hasLeadingTone && chord.rootDeg !== 2 ? keyCtx.leadingTonePc : null))
    : null;
  const domains = companionIds.map((id, i) => {
    let opts = voiceOptions(context, state.lines[i], id, i, event, tier, prevHarmony);
    if (isStrict && event.atHarmonyStart && event.step >= barSteps && id === bassId && melodyId !== bassId) {
      const bassFiltered = opts.filter(o => o.pitch == null || o.line?.resPitch != null
        || !pcsSet.has(mod12(o.pitch)) || mod12(o.pitch) === chord.bassPc);
      if (bassFiltered.length) opts = bassFiltered;
    }
    if (!isBestEffort && fixedPitch != null) {
      const adj = Math.abs(activeIndexById[id] - melActIdx) === 1;
      const forbidCross = isStrict || activeIds.length === 2 || event.step < barSteps || event.final || !adj;
      if (forbidCross) {
        const filtered = opts.filter(o => o.pitch == null
          || (isHigherVoice(id, melodyId) ? o.pitch >= fixedPitch : o.pitch <= fixedPitch));
        if (filtered.length) opts = filtered;
      }
    }
    return opts.slice(0, optionLimit);
  });
  // MRV ordering: expand companion voices with smallest domains first (100% lossless pruning!)
  const numComp = companionIds.length;
  const order = Array.from({ length: numComp }, (_, i) => i);
  if (numComp > 1) order.sort((a, b) => domains[a].length - domains[b].length || a - b);

  const lowestVoice = activeIds.at(-1);
  const secondLowest = activeIds.at(-2);
  const old = state.pitches;
  const melodyCt = fixedPitch != null && isChordToneAtStep(fixedInfo, event.step);

  const combine = (depth, cost) => {
    if (depth === numComp) {
      const coupling = scoreEvent(context, state, event, lines, pitches, onsets, fixedInfo, tier);
      if (!coupling) return;
      arrivals.push({ ...state, lines: lines.slice(), pitches: pitches.slice(), cost: state.cost + cost + coupling.cost,
        disbalance: coupling.disbalance, barOpening: event.offset === 0 ? pitches.slice() : state.barOpening });
      return;
    }
    const index = order[depth];
    const id = companionIds[index];
    const idActIdx = activeIndexById[id];
    const dom = domains[index];
    for (let di = 0; di < dom.length; di++) {
      const { line, pitch, onset, cost: localCost } = dom[di];
      if (!isBestEffort && pitch != null) {
        const curCt = pcsSet.has(mod12(pitch));
        let prefixConflict = false;
        const checkOther = (oId, oP, oOnset, oCt) => {
          if (oP == null) return false;
          const oActIdx = activeIndexById[oId];
          const adjacent = Math.abs(idActIdx - oActIdx) === 1;
          const idIsUpper = idActIdx < oActIdx;
          const up = idIsUpper ? pitch : oP;
          const low = idIsUpper ? oP : pitch;
          if (up < low && (isStrict || activeIds.length === 2 || event.step < barSteps || event.final || !adjacent)) return true;
          const gap = up >= low ? up - low : low - up;
          if (gap === 0 && event.offset === 0 && event.step >= barSteps && !event.final) {
            const isOuterUni = (id === activeIds[0] && oId === lowestVoice) || (oId === activeIds[0] && id === lowestVoice);
            if (!(activeIds.length >= 3 && adjacent && !isOuterUni)) return true;
          }
          if (activeLt != null && curCt && oCt && mod12(pitch) === activeLt && mod12(oP) === activeLt) return true;
          const oldId = old[id];
          const oldO = old[oId];
          if (oldId != null && oldO != null && (onset || oOnset)) {
            const uMove = idIsUpper ? pitch - oldId : oP - oldO;
            const lMove = idIsUpper ? oP - oldO : pitch - oldId;
            if (uMove !== 0 || lMove !== 0) {
              const semi = gap % 12;
              const oldU = idIsUpper ? oldId : oldO;
              const oldL = idIsUpper ? oldO : oldId;
              const oldGap = oldU >= oldL ? oldU - oldL : oldL - oldU;
              if ((semi === 0 && oldGap % 12 === 0) || (semi === 7 && oldGap % 12 === 7
                && ivLookup(up <= low ? up : low, up >= low ? up : low).simpleGeneric === 5
                && ivLookup(oldU <= oldL ? oldU : oldL, oldU >= oldL ? oldU : oldL).simpleGeneric === 5)) {
                return true;
              }
              if (gap === 0 && oldGap === 1 && (uMove === 0 || lMove === 0)) return true;
              const similar = uMove !== 0 && ((uMove > 0 && lMove > 0) || (uMove < 0 && lMove < 0));
              if (similar && gap === 0 && event.offset === 0 && !(event.final && Math.abs(oldU >= oldL ? uMove : lMove) <= 2)) return true;
              if (similar && gap <= 2 && gap > 0 && onset && oOnset && (gap === 1 || (!old.includes(up) && !old.includes(low)))) return true;
            }
          }
          return false;
        };
        if (checkOther(melodyId, fixedPitch, onsets[melodyId], melodyCt)) prefixConflict = true;
        for (let j = 0; j < depth && !prefixConflict; j++) {
          const oIdx = order[j];
          const oId = companionIds[oIdx];
          const oP = pitches[oId];
          if (oP != null && checkOther(oId, oP, onsets[oId], pcsSet.has(mod12(oP)))) prefixConflict = true;
        }
        if (prefixConflict) continue;
      }
      lines[index] = line;
      pitches[id] = pitch;
      onsets[id] = onset;
      combine(depth + 1, cost + localCost);
    }
  };
  combine(0, 0);
}

/** "Like the cantus": a note lasts until the given line strikes the next one, over a barline too. */
function isoDurationAt(track, step, end) {
  let t = step + 1;
  while (t < end && !track.atStep[t]?.isOnset) t++;
  return t - step;
}

const DIVIDED_WHOLE = 400; // a whole note divided under a song, where no tone fits both chords of the bar

function voiceOptions(context, last, id, index, event, tier, prevHarmony = null) {
  const { keyCtx, voiceRoles, entrySteps, pitchDomains, scalePitches, barSteps, qPerBar, ranges, measures, track } = context;
  const { step, offset, measure, harmony, atHarmonyStart, final, following } = event;
  const role = voiceRoles[id];
  const { chord } = harmony;
  const entry = entrySteps[id];
  const strict = tier !== 'best_effort';
  const isThreeFour = qPerBar === 3;
  if (step < entry) return [{ line: last, pitch: null, onset: false, cost: 0 }];
  const belongsTo = (next, pitch) => next.pcsSet.has(mod12(pitch)) && (tier !== 'strict' || id !== context.bassId || mod12(pitch) === next.bassPc);
  if (last && last.endStep > step) {
    // A note that lies on while the chord changes belongs to both chords.
    const foreign = atHarmonyStart && (role === 'sp1' || role === 'iso') && !belongsTo(chord, last.pitch);
    if (foreign && strict) return [];
    return [{ line: last, pitch: last.pitch, onset: false, cost: foreign ? 2000 : 0 }];
  }

  const syncStep = isThreeFour ? QUARTER : HALF;
  const resOffset = isThreeFour ? QUARTER : HALF;
  const isPickupEntry = measure === 0 && context.hasTruePickup && step === context.bounds.start;
  const finalBarLen = final && context.timing.finalSteps ? context.timing.finalSteps : barSteps;
  const barEnd = measure * barSteps + finalBarLen;
  const isIso = role === 'iso';
  const continuesSyncopation = role === 'sp4' && !final && offset === 0 && !(measure === 1 && context.hasTruePickup) && last?.startStep === step - syncStep;
  const options = [];
  if (continuesSyncopation) {
    if (chord.pcsSet.has(mod12(last.pitch))) {
      options.push({ line: { ...last, endStep: step + syncStep }, pitch: last.pitch, onset: false, cost: 0 });
    } else if (event.midBarHarmony === harmony || isThreeFour) {
      const pitches = pitchDomains.get(chord.id)[index];
      for (const resPitch of pitches) {
        if (!canResolveSuspension(last.pitch, resPitch, keyCtx)) continue;
        options.push({ line: { ...last, endStep: step + syncStep, resPitch }, pitch: last.pitch, onset: false, cost: -20 });
      }
    }
    if (tier === 'strict' && options.length) return options;
  }
  const isSongFinalSplit = final && event.finalSplitOffset > 0;
  // The whole note of species 1 fills its bar. Under a song it may divide with the chord if need be (§17).
  const mayDivide = role === 'sp1' && !final && context.songLine, isFramework = context.isFramework[id];
  let unit = isIso ? isoDurationAt(track, step, context.bounds.end)
    : isPickupEntry ? context.timing.pickupSteps
    : isSongFinalSplit
      ? (offset === 0 ? event.finalSplitOffset : (offset === event.finalSplitOffset ? finalBarLen - event.finalSplitOffset : finalBarLen))
      : mayDivide ? (isFramework ? Math.min(harmony.endStep, barEnd) : barEnd) - step
      : (role === 'sp1' || final ? finalBarLen
        : role === 'sp3' || (isThreeFour && (role === 'sp2' || role === 'sp4')) ? QUARTER : HALF);
  if (!isIso && !isPickupEntry && isThreeFour && role === 'sp4' && !final && measure === measures - 2 && offset === QUARTER) {
    unit = HALF;
  }
  if (!isIso && !isPickupEntry) {
    if (offset % QUARTER !== 0) {
      return [{ line: last, pitch: last?.pitch ?? null, onset: false, cost: 0 }];
    }
    if (isSongFinalSplit) {
      if (offset !== 0 && offset !== event.finalSplitOffset) {
        return [{ line: last, pitch: last?.pitch ?? null, onset: false, cost: 0 }];
      }
    } else {
      if (mayDivide ? !atHarmonyStart && offset !== 0 : (role === 'sp1' || final) && offset !== 0) {
        return [{ line: last, pitch: last?.pitch ?? null, onset: false, cost: 0 }];
      }
      if (!isThreeFour && !mayDivide && offset % unit !== 0) {
        return [{ line: last, pitch: last?.pitch ?? null, onset: false, cost: 0 }];
      }
    }
  }

  // Chords that begin while the note lasts.
  const later = role === 'sp1' || isIso ? following.filter(next => next.startStep > step && next.startStep < step + unit) : [];
  const divided = mayDivide && later.length ? later[0].startStep : null;
  // The framework of a florid line holds a tone rather than repeat it, and lies with a tied note of the song.
  const holds = isFramework && mayDivide && last?.endStep === step && chord.pcsSet.has(mod12(last.pitch))
    && (offset > 0 || event.chordContinues) && step + unit - soundingSince(last) <= barSteps;
  if (holds) {
    const cost = event.chordContinues ? 0 : (id === context.bassId ? 40 : 8) * unit / QUARTER / (isThreeFour ? 1 : 2);
    options.push({ line: { ...last, endStep: step + unit }, pitch: last.pitch, onset: false, cost });
  }

  const heldSuspension = role === 'sp4' && offset === resOffset && last?.startStep < step - syncStep
    && !chord.pcsSet.has(mod12(last.pitch));
  const isFinalIsoLastNote = isIso && final && step + unit >= barEnd;
  const mustBeChordTone = atHarmonyStart || role === 'sp1' || role === 'sp4' || (final && !isIso) || isFinalIsoLastNote || !last;
  const domain = mustBeChordTone ? pitchDomains.get(chord.id)[index] : scalePitches[index];
  for (const pitch of domain) {
    if (heldSuspension && last.resPitch != null && pitch !== last.resPitch) continue;
    const isCT = chord.pcsSet.has(mod12(pitch));
    let cost = pitchRegisterCost(id, pitch, !last, ranges) * unit / HALF;
    if (continuesSyncopation) cost += 380;
    if (isFramework && event.chordContinues) cost += id === context.bassId ? 120 : 60;
    if (!last && chord.rootDeg === 0 && mod12(pitch) === chord.thirdPc) cost += 180;
    if ((final && (!isIso || isFinalIsoLastNote)) && (id === context.activeIds[0] || id === context.bassId) && mod12(pitch) !== keyCtx.root) cost += 450;
    if (last) {
      const motion = pitch - last.pitch;
      const distance = Math.abs(motion);
      const isoSameHarmony = isIso && last.startStep >= harmony.startStep;
      const allowRepeat = isIso || context.choraleSong || (role === 'sp1' && !final);
      const legal = isLegalMelodicStepOrLeap(last.pitch, pitch, keyCtx, allowRepeat);
      if (!legal && strict) continue;
      if (!legal) cost += 2000;
      if (heldSuspension && !canResolveSuspension(last.pitch, pitch, keyCtx)) {
        if (strict) continue;
        cost += 2000;
      }
      const priorMotion = last.previous ? last.pitch - last.previous.pitch : 0;
      const twoAgoMotion = last.previous?.previous ? last.previous.pitch - last.previous.previous.pitch : 0;
      // §25 6th/8ve leaps: immediate opposite motion in upper voices stays RED; Bass 6th/8ve & 10/14-note window are YELLOW!
      const isBassOpt = id === context.bassId;
      if (role !== 'sp4') {
        if (Math.abs(priorMotion) >= 8 && motion !== 0 && Math.sign(motion) !== -Math.sign(priorMotion)) {
          if (!isBassOpt && strict) continue;
          cost += isBassOpt ? 340 : 2000;
        }
        if (distance >= 8 && priorMotion !== 0 && Math.sign(motion) !== -Math.sign(priorMotion)) {
          if (!isBassOpt && strict) continue;
          cost += isBassOpt ? 340 : 2000;
        }
        if (Math.abs(twoAgoMotion) >= 8) {
          if (Math.sign(motion) === Math.sign(twoAgoMotion)) cost += 260;
          else if (distance <= 2) cost -= 60;
        }
        if (!isBassOpt && distance >= 12 && event.measure >= context.measures - 4) {
          cost += 420;
        } else if (!isBassOpt && distance >= 8 && event.measure >= context.measures - 3) {
          cost += 240;
        }
      }
      if (!isCT && distance > 2 && chord.pcsSet.has(mod12(last.pitch))) {
        if (strict) continue;
        cost += 1600;
      }
      const isInnerVoice = context.activeIds.length >= 3 && id !== context.activeIds[0] && !isBassOpt;
      // The bass of a chorale setting moves from root to root; those leaps are its natural steps (§25).
      const rootMotion = context.choraleSong && isBassOpt && atHarmonyStart && last.onRoot && mod12(pitch) === chord.rootPc && distance <= 7;
      if (distance === 0) {
        if (isIso) {
          const melPrev = step > 0 ? track.atStep[step - 1] : null;
          const melRepeated = Boolean(event.fixed?.isOnset && melPrev && melPrev.pitch === event.fixed.pitch);
          if (isoSameHarmony) {
            cost += melRepeated ? (isBassOpt ? 6 : 12) : (isBassOpt ? 18 : 34);
          } else {
            const tripleAcross = last.previous?.pitch === pitch && last.previous.startStep < harmony.startStep && last.startStep < harmony.startStep;
            if (tripleAcross && context.activeIds.length === 2) {
              if (strict) continue;
              cost += 2000;
            }
            cost += context.choraleSong ? (isInnerVoice ? 14 : 70) : isInnerVoice ? 130 : 210;
          }
        } else if (holds) {
          continue;
        } else if (context.choraleSong) {
          if (step + unit - soundingSince(last) > barSteps) {
            if (strict) continue;
            cost += 2000;
          }
          cost += isInnerVoice ? 14 : 70; // inner voices keep the common tone; the bass prefers to move
        } else if (last.previous?.pitch === pitch) {
          if (strict) continue;
          cost += 2000; // 3x hammering = RED
        } else if (role === 'sp1') {
          cost += 320;
        } else if (context.activeIds.length >= 3) {
          cost += isInnerVoice ? 130 : 220; // R31_REPEAT_RED.voice = YELLOW in >=3v
        } else {
          if (strict) continue;
          cost += 2000;
        }
      }
      else if (distance <= 2 || rootMotion) cost -= 8;
      else if (distance >= 12) cost += isBassOpt ? 220 : 380;
      else if (distance >= 8) cost += isBassOpt ? 160 : 280;
      else cost += 8 + distance * (distance >= 7 ? 8 : 3);
      if (event.offset === 0 && distance >= 3 && !rootMotion && role !== 'cantus' && role !== 'melody') {
        const sameRoot = prevHarmony && prevHarmony.chord.rootDeg === harmony.chord.rootDeg;
        const oppPrior = priorMotion !== 0 && Math.sign(priorMotion) !== Math.sign(motion);
        if (!sameRoot && !oppPrior) {
          // Y26_BAR_LEAP.small (3rd/4th or Bass) is GREEN; >=5th in upper voice is YELLOW
          cost += (!isBassOpt && distance >= 7) ? 280 : 36;
        }
      }
      if (distance >= 3 && Math.abs(priorMotion) >= 3) {
        if (Math.sign(motion) === Math.sign(priorMotion)) {
          const totalSpan = Math.abs(pitch - last.previous.pitch);
          const twoThirdsSp14 = (role === 'sp1' || role === 'sp4') && distance <= 4 && Math.abs(priorMotion) <= 4;
          if (!twoThirdsSp14 && (totalSpan >= 10 || totalSpan === 6)) {
            if (strict) continue;
            cost += 2000;
          }
          cost += 480;
        }
        if (Math.abs(twoAgoMotion) >= 3 && !rootMotion) cost += 580;
      }
      if (distance <= 2 && Math.sign(motion) === Math.sign(priorMotion)) cost -= 6;
      if (isCT && last.isChordTone === false && last.previous?.isChordTone) {
        const stepwise = distance > 0 && distance <= 2 && Math.abs(priorMotion) <= 2;
        if (!(stepwise && (Math.sign(motion) === Math.sign(priorMotion) || pitch === last.previous.pitch))) {
          if (strict && role === 'sp2' && !isThreeFour) continue;
          cost += 800;
        } else if (pitch === last.previous.pitch && (last.endStep - last.startStep) >= HALF) {
          cost += 95; // Y66_HALF_NEIGHBOR
        }
      }
      if (!isCT) cost += 8;
    }
    const lasting = (endStep, extra) => options.push({ line: { pitch, startStep: step, endStep, previous: last, isChordTone: isCT, onRoot: mod12(pitch) === chord.rootPc }, pitch, onset: true, cost: cost + extra });
    const fits = later.every(next => belongsTo(next.chord, pitch));
    if (fits || !strict) lasting(step + unit, fits ? 0 : 2000);
    if (divided !== null) lasting(divided, DIVIDED_WHOLE);
  }
  return options.sort((a, b) => a.cost - b.cost);
}

/** Start of the pitch a line is on, repeated notes included. */
function soundingSince(line) {
  let since = line.startStep;
  for (let note = line.previous; note && note.pitch === line.pitch; note = note.previous) since = note.startStep;
  return since;
}

function canResolveSuspension(pitch, resPitch, keyCtx) {
  const interval = analyzeInterval(pitch, resPitch, keyCtx);
  return interval.genericInterval === 2 && !interval.isAugOrDim && (interval.semiSigned < 0
    || (interval.semiSigned === 1 && keyCtx.hasLeadingTone && mod12(pitch) === keyCtx.leadingTonePc && mod12(resPitch) === keyCtx.root));
}

const SCORE_IDS_BUF = [];

function scoreEvent(context, state, event, lines, pitches, onsets, fixedInfo, tier) {
  const { activeIds, activeIndexById, companionIds, keyCtx, ivLookup, melodyId, barSteps, qPerBar, ranges } = context;
  const { step, duration, offset, harmony, atHarmonyStart, final } = event;
  const syncStep = qPerBar === 3 ? QUARTER : HALF;
  const chord = harmony.chord;
  const pcsSet = chord.pcsSet;
  const numActive = activeIds.length;
  SCORE_IDS_BUF.length = 0;
  let bass = null;
  let bassPitch = Infinity;
  let ctMask = 0;
  let susMask = 0;
  let susResMask = 0;
  let ctCount = 0;
  let activeSusCount = 0;
  let anyOnsetCt = false;
  let hasRootCt = false;
  let hasThirdCt = false;
  let hasFifthCt = false;
  let hasSeventhCt = false;
  if (fixedInfo?.isDissonantSuspension && step >= fixedInfo.susStep) {
    susMask |= 1 << melodyId;
    activeSusCount++;
  } else if (onsets[melodyId] && offset > 0) {
    const prevFixed = state.analysis.atStep[offset - 1];
    if (prevFixed?.isDissonantSuspension && prevFixed.resPitch === pitches[melodyId]) susResMask |= 1 << melodyId;
  }
  for (let index = 0; index < companionIds.length; index++) {
    const line = lines[index];
    const cid = companionIds[index];
    if (line?.resPitch != null && step >= line.startStep + syncStep) {
      susMask |= 1 << cid;
      activeSusCount++;
    } else if (onsets[cid] && line?.previous?.resPitch != null && line.previous.endStep === step) {
      susResMask |= 1 << cid;
    }
  }
  const activeLt = atHarmonyStart
    ? (chord.usesFictaLeadingTone ? keyCtx.fictaRaised7Pc : (keyCtx.hasLeadingTone && chord.rootDeg !== 2 ? keyCtx.leadingTonePc : null))
    : null;
  let ltCtCount = 0;
  let nonSusNctCount = 0;
  let editableNonSusNctCount = 0;

  for (let i = 0; i < numActive; i++) {
    const id = activeIds[i];
    const p = pitches[id];
    if (p == null) continue;
    SCORE_IDS_BUF.push(id);
    if (bass === null || p <= bassPitch) {
      bass = id;
      bassPitch = p;
    }
    const isCt = id === melodyId ? isChordToneAtStep(fixedInfo, step) : pcsSet.has(mod12(p));
    if (isCt) {
      ctMask |= 1 << id;
      ctCount++;
      if (onsets[id]) anyOnsetCt = true;
      const pc = mod12(p);
      if (pc === chord.thirdPc) hasThirdCt = true;
      if (atHarmonyStart) {
        if (pc === chord.rootPc) hasRootCt = true;
        if (pc === chord.fifthPc) hasFifthCt = true;
        if (chord.isSeventh && chord.seventhPc != null && pc === chord.seventhPc) hasSeventhCt = true;
        if (activeLt != null && pc === activeLt) ltCtCount++;
      }
    } else if ((susMask & (1 << id)) === 0) {
      nonSusNctCount++;
      if (id !== melodyId) editableNonSusNctCount++;
    }
  }
  const nIds = SCORE_IDS_BUF.length;
  let cost = 0;
  const isBestEffort = tier === 'best_effort';
  const bassPc = bass === null ? null : mod12(bassPitch);
  if (atHarmonyStart) {
    if (!anyOnsetCt) {
      if (!isBestEffort) return null;
      cost += 2600;
    }
    if (bass !== null && (ctMask & (1 << bass)) !== 0 && (ctCount > 1 || (bass === melodyId && bass === context.bassId)) && bassPc !== chord.bassPc) {
      if (!isBestEffort) return null;
      cost += 3200;
    }
    if (activeLt != null && ltCtCount > 1) {
      if (!isBestEffort) return null;
      cost += 3500;
    }
    if (nIds >= 3) {
      if (!hasRootCt) cost += chord.inversion === 1 ? 260 : 180;
      if (!hasThirdCt && !(final && keyCtx.isAncient)) cost += 220;
      if (chord.isSeventh && !hasSeventhCt) cost += 220;
      else if (!chord.isSeventh && !hasFifthCt) {
        if (nIds >= 4) cost += 110;
        else if (step > 0 && !final) cost += 40;
      }
    }
  } else if (qPerBar === 4 && offset === HALF && !final && step >= barSteps && nIds >= 3 && nonSusNctCount === 0 && activeSusCount === 0 && !hasThirdCt) {
    cost += 140; // avoid hollow Beat-3 open-5th hole
  }
  if (atHarmonyStart) cost += unresolvedTritoneCost(context, state, event, pitches);
  if (activeSusCount >= 2) cost += 160;
  if (nonSusNctCount >= 3) cost += 280;

  // Test the whole held interval against both directions of the suspension rules (§52/§65).
  const checkSus = (id, resPitch, start) => {
    if (id === bass && atHarmonyStart && nIds > 1 && mod12(resPitch) !== chord.bassPc) {
      if (!isBestEffort) return false;
      cost += 3200;
    }
    const held = pitches[id];
    const heldPc = mod12(held);
    const resPc = mod12(resPitch);
    for (let k = 0; k < nIds; k++) {
      const other = SCORE_IDS_BUF[k];
      if (other === id || (step !== start && !onsets[other])) continue;
      const sounding = pitches[other];
      const soundPc = mod12(sounding);
      if (soundPc === heldPc) {
        if (!isBestEffort) return false;
        cost += 4000;
      }
      if (soundPc !== resPc) continue;
      let between = false;
      if (nIds >= 4) {
        for (let m = 0; m < nIds; m++) {
          const v = SCORE_IDS_BUF[m];
          if (pitches[v] > sounding && pitches[v] < held && (ctMask & (1 << v)) !== 0) { between = true; break; }
        }
      }
      if (!(held - sounding > 2 && (other === bass || between))) {
        if (!isBestEffort) return false;
        cost += 4000;
      }
    }
    return true;
  };
  if (fixedInfo?.isDissonantSuspension && step >= fixedInfo.susStep) {
    if (!checkSus(melodyId, fixedInfo.resPitch, fixedInfo.susStep)) return null;
  }
  for (let index = 0; index < companionIds.length; index++) {
    const line = lines[index];
    if (line?.resPitch != null) {
      if (!checkSus(companionIds[index], line.resPitch, line.startStep + syncStep)) return null;
    }
  }

  const old = state.pitches;
  const outerVoice = activeIds[0];
  const lowestVoice = activeIds[numActive - 1];
  const secondLowestVoice = activeIds[numActive - 2];
  const isStrict = tier === 'strict';
  const endStepById = Array(5).fill(step + duration);
  if (event.fixed?.span) endStepById[melodyId] = event.fixed.span.endStep;
  for (let idx = 0; idx < companionIds.length; idx++) {
    const ln = lines[idx];
    if (ln) endStepById[companionIds[idx]] = ln.endStep;
  }
  let dissPairCount = 0;
  let hasHarshNctPair = false;
  let hasSevereClusterPair = false;
  let hasM9OrM2EditableNct = false;
  let bassNctConsWithCt = 0;
  let bassNctDissWithAny = 0;
  let bassNctHarsh = false;
  const bassIsEditableNct = bass !== null && bass !== melodyId && (ctMask & (1 << bass)) === 0 && (susMask & (1 << bass)) === 0;
  for (let i = 0; i < nIds; i++) {
    const upper = SCORE_IDS_BUF[i];
    const up = pitches[upper];
    const upperActIdx = activeIndexById[upper];
    const upperCt = (ctMask & (1 << upper)) !== 0;
    const upperSus = (susMask & (1 << upper)) !== 0;
    const upperRes = (susResMask & (1 << upper)) !== 0;
    for (let j = i + 1; j < nIds; j++) {
      const lower = SCORE_IDS_BUF[j];
      const low = pitches[lower];
      const lowerActIdx = activeIndexById[lower];
      const adjacent = lowerActIdx - upperActIdx === 1;
      if (up < low) {
        if (isStrict || numActive === 2 || step < barSteps || final || !adjacent) {
          if (!isBestEffort) return null;
          cost += 4000;
        }
        cost += 65;
      }
      const gap = up >= low ? up - low : low - up;
      const semi = gap % 12;
      const minP = up <= low ? up : low;
      const hasBass = minP === bassPitch;
      const lowerCt = (ctMask & (1 << lower)) !== 0;
      const lowerSus = (susMask & (1 << lower)) !== 0;
      const lowerRes = (susResMask & (1 << lower)) !== 0;
      const bothCT = upperCt && lowerCt;
      if (bothCT && nIds === 2 && !final && step >= (context.hasTruePickup ? 2 * barSteps : barSteps)) {
        if (semi === 3 || semi === 4 || semi === 8 || semi === 9) cost -= offset === 0 ? 28 : 10;
        else if (semi === 0) cost += offset === 0 ? 60 : 25;
        else if (semi === 7 && offset === 0) cost += 32;
      }
      if (bothCT && semi === 5 && hasBass && !chord.isSeventh) {
        if (offset === 0) {
          if (!isBestEffort) return null;
          cost += 3200;
        }
        cost += 230;
      }
      if (bothCT && semi === 6 && (hasBass || (keyCtx.isAncient && !chord.isMusicaFicta))) {
        if (!isBestEffort) return null;
        cost += 4000;
      }
      const isDissPair = semi === 1 || semi === 2 || semi === 6 || semi === 10 || semi === 11 || (semi === 5 && hasBass);
      const isStrongMid = qPerBar === 4 && offset === HALF;
      // §64 [RED] Disturbed suspension resolution: non-chord, non-suspension tone dissonating against a resolving suspension
      if (isDissPair && ((upperRes && !lowerCt && !lowerSus) || (lowerRes && !upperCt && !upperSus))) {
        if (!isBestEffort) return null;
        cost += 4000;
      }
      if (bassIsEditableNct && (upper === bass || lower === bass)) {
        const otherIsCt = upper === bass ? lowerCt : upperCt;
        if (isDissPair) {
          bassNctDissWithAny++;
          if (otherIsCt && (gap === 1 || gap === 13 || semi === 11)) bassNctHarsh = true;
        } else if (otherIsCt) {
          bassNctConsWithCt++;
        }
      }
      if (!upperCt && !lowerCt) {
        const eitherSus = upperSus || lowerSus;
        if (!eitherSus) {
          // §52 [RED] Octave/unison doubling of a non-chord tone (except clean weak-beat contrary-motion upper-voice passing octave)
          if (semi === 0 && (onsets[upper] || onsets[lower] || atHarmonyStart)) {
            const weakBeat = qPerBar === 4 ? (offset % HALF !== 0) : (offset !== 0);
            const neitherBass = upper !== bass && lower !== bass;
            const oU0 = old[upper], oL0 = old[lower];
            const dU0 = oU0 != null ? up - oU0 : 0;
            const dL0 = oL0 != null ? low - oL0 : 0;
            const contraryOct = gap > 0 && onsets[upper] && onsets[lower] && dU0 !== 0 && dL0 !== 0 && Math.sign(dU0) === -Math.sign(dL0);
            if (!(weakBeat && neitherBass && contraryOct)) {
              if (!isBestEffort) return null;
              cost += 4000;
            }
          }
          // §67 [RED] Two simultaneous NCTs forming tritone or Bass-4th without contrary motion (or Bass tritone)
          if (semi === 6 || (semi === 5 && hasBass)) {
            const oU0 = old[upper], oL0 = old[lower];
            const dU0 = oU0 != null ? up - oU0 : 0;
            const dL0 = oL0 != null ? low - oL0 : 0;
            const contrary = oU0 != null && oL0 != null && onsets[upper] && onsets[lower] && dU0 !== 0 && dL0 !== 0 && Math.sign(dU0) === -Math.sign(dL0);
            if (!contrary || (semi === 6 && hasBass)) {
              if (!isBestEffort) return null;
              cost += 4000;
            }
          }
          if (semi === 1 || semi === 11 || semi === 6) {
            cost += 420;
            dissPairCount++;
            hasHarshNctPair = true;
            if (gap === 1 || gap === 13 || semi === 11 || (semi === 6 && hasBass)) hasSevereClusterPair = true;
          } else if (semi === 2 || semi === 10 || (semi === 5 && hasBass)) {
            cost += 240;
            dissPairCount++;
            if (gap <= 2) hasHarshNctPair = true;
          } else {
            cost += 15;
          }
        }
      } else if (!bothCT && isDissPair) {
        const eitherSus = upperSus || lowerSus;
        if (!eitherSus) {
          dissPairCount++;
          if (gap <= 2 || gap === 13 || semi === 11 || (semi === 6 && hasBass)) hasHarshNctPair = true;
          if (gap === 1 || gap === 13 || semi === 11 || (semi === 6 && hasBass)) hasSevereClusterPair = true;
          const nctId = !upperCt ? upper : lower;
          const ctId = !upperCt ? lower : upper;
          const nctEditable = nctId !== melodyId;
          // §67 [RED] R67_VERT_DISS.harsh_m2: half-note m2/m9, leap into m2, or Bass m9 against CT
          if (nIds >= 3 && (gap === 1 || gap === 13)) {
            const overlap = Math.min(endStepById[upper], endStepById[lower]) - step;
            const nLeapt = onsets[nctId] && old[nctId] != null && Math.abs(pitches[nctId] - old[nctId]) >= 3;
            const cLeapt = onsets[ctId] && old[ctId] != null && Math.abs(pitches[ctId] - old[ctId]) >= 3;
            const severeM2M9 = (nctEditable && overlap >= HALF)
              || (gap === 1 && (nLeapt || cLeapt) && (nctEditable || cLeapt))
              || (gap === 13 && hasBass && (nctEditable || (ctId === bass && onsets[ctId])));
            if (severeM2M9) {
              if (!isBestEffort) return null;
              cost += 4000;
            }
          }
          if (nctEditable && (gap === 1 || gap === 13)) hasM9OrM2EditableNct = true;
          if (nIds === 2) {
            const bothAttack = onsets[upper] && onsets[lower];
            const longOverlap = Math.min(endStepById[upper], endStepById[lower]) - step >= QUARTER;
            if (gap === 1 || gap === 13) cost += longOverlap ? 185 : 135;
            else if (semi === 1 || semi === 11) cost += longOverlap ? 165 : 120;
            else if (semi === 6) cost += longOverlap ? 150 : 110;
            else if (semi === 5 && hasBass) cost += longOverlap ? 85 : 55;
            else if (gap === 2) cost += longOverlap ? 85 : 55;
            else if (semi === 2 || semi === 10) cost += longOverlap ? 55 : 30;
            if (bothAttack) cost += 95;
          } else {
            if (gap === 1) cost += 75;
            else if (gap === 13) cost += 70;
            else if (semi === 1 || semi === 11) cost += (hasBass || isStrongMid) ? 55 : 32;
            else if (semi === 6) cost += hasBass ? 65 : 34;
            else if (semi === 2 || semi === 10) cost += (gap === 2 || (hasBass && isStrongMid)) ? 28 : 12;
            else if (semi === 5 && hasBass) cost += isStrongMid ? 38 : 16;
          }
        }
      } else {
        if (semi === 1 || semi === 11) cost += 26;
        else if (semi === 2 || semi === 10) cost += 12;
      }
      if (gap === 0 && offset === 0 && step >= barSteps && !final) {
        const isOuterUni = upper === outerVoice && lower === lowestVoice;
        const innerAdjOk = numActive >= 3 && adjacent && !isOuterUni;
        if (!innerAdjOk) {
          if (!isBestEffort) return null;
          cost += 4000;
        }
        cost += 220;
      }
      if (offset === 0 && state.barOpening?.[upper] != null && state.barOpening?.[lower] != null && (semi === 0 || semi === 7)) {
        const fromUpper = up - state.barOpening[upper];
        const fromLower = low - state.barOpening[lower];
        const oldKind = Math.abs(state.barOpening[upper] - state.barOpening[lower]) % 12;
        if ((fromUpper || fromLower) && oldKind === semi && !(final && fromUpper * fromLower < 0)) cost += 1100;
      }
      const oldU = old[upper];
      const oldL = old[lower];
      if (oldU == null || oldL == null || (!onsets[upper] && !onsets[lower])) continue;
      const uMove = up - oldU;
      const lMove = low - oldL;
      if (uMove === 0 && lMove === 0) continue;
      const oldGap = oldU >= oldL ? oldU - oldL : oldL - oldU;
      const samePerfect = (semi === 0 && oldGap % 12 === 0) || (semi === 7 && oldGap % 12 === 7
        && ivLookup(minP, up >= low ? up : low).simpleGeneric === 5
        && ivLookup(oldU <= oldL ? oldU : oldL, oldU >= oldL ? oldU : oldL).simpleGeneric === 5);
      if (samePerfect) {
        if (!isBestEffort) return null;
        cost += 4100;
      }
      const similar = uMove !== 0 && ((uMove > 0 && lMove > 0) || (uMove < 0 && lMove < 0));
      if (adjacent) {
        if ((onsets[upper] && up < oldL) || (onsets[lower] && low > oldU)) cost += 600;
        if (up < low && ((onsets[upper] && Math.abs(uMove) >= 3) || (onsets[lower] && Math.abs(lMove) >= 3))) cost += 600;
      }
      if (gap === 0 && oldGap === 1 && (uMove === 0 || lMove === 0)) {
        if (!isBestEffort) return null;
        cost += 4000;
      }
      if (similar && gap === 0 && offset === 0 && !(final && Math.abs(oldU >= oldL ? uMove : lMove) <= 2)) {
        if (!isBestEffort) return null;
        cost += 4000;
      }
      if (similar && gap <= 2 && gap > 0 && onsets[upper] && onsets[lower]
        && (gap === 1 || (!old.includes(up) && !old.includes(low)))) {
        if (!isBestEffort) return null;
        cost += 4000;
      }
      if (similar && upper === outerVoice && lower === lowestVoice && (semi === 0 || semi === 7)) {
        if (offset === 0 && !(final && semi === 0 && Math.abs(uMove) <= 2)) {
          if (Math.abs(uMove) > 2) {
            if (!isBestEffort) return null; // R44_HIDDEN_OUT.leap [RED]
            cost += 4000;
          } else {
            cost += context.harmonyLeads ? 500 : 180; // R44_HIDDEN_OUT.step [YELLOW]
          }
        } else if (offset > 0) cost += context.harmonyLeads ? 500 : 240;
      }
      if (similar && (upper !== outerVoice || lower !== lowestVoice) && (semi === 0 || semi === 7)
        && ((Math.abs(uMove) >= 3 && Math.abs(lMove) >= 3) || (Math.abs(uMove) >= 3 && offset === 0))) {
        let hasCommonTone = false;
        for (let k = 0; k < numActive; k++) {
          const v = activeIds[k];
          if (v !== upper && v !== lower && old[v] != null && pitches[v] === old[v]) { hasCommonTone = true; break; }
        }
        if (!hasCommonTone) cost += 580;
      }
      if (similar && event.fixed?.isOnset && onsets[upper] && onsets[lower] && !bothCT) cost += 12;
    }
  }
  if (nonSusNctCount >= 2 && editableNonSusNctCount >= 1) {
    if (nIds >= 3 && hasSevereClusterPair) {
      if (!isBestEffort) return null; // R67_VERT_DISS.cluster [RED]
      cost += 4000;
    }
    const isBeat3 = qPerBar === 4 && offset === HALF;
    if (hasHarshNctPair || dissPairCount >= 3 || (isBeat3 && dissPairCount >= 2)) cost += 75;
    else cost += 25 + (dissPairCount >= 2 ? 55 : 0);
  }
  if (bassIsEditableNct && nIds >= 3) {
    const bassLine = lines[companionIds.indexOf(bass)];
    const bassHalfNote = bassLine && (bassLine.endStep - bassLine.startStep) >= HALF;
    if ((ctCount >= 2 && bassNctConsWithCt === 0) || (bassHalfNote && bassNctHarsh)) {
      if (!isBestEffort) return null; // R67_VERT_DISS.bass_nct [RED]
      cost += 4000;
    } else if (bassNctHarsh || (bassHalfNote && bassNctDissWithAny >= 2)) {
      cost += 75; // Y67_NCT_CLASH.bass
    }
  }
  if (hasM9OrM2EditableNct && nIds >= 3) {
    cost += 65; // Y67_NCT_CLASH.harsh
  }
  const disbalance = hasRegisterDisbalance(activeIds, pitches, ranges) ? state.disbalance + duration : 0;
  if (disbalance > 6 * QUARTER) {
    cost += 120; // R11_DISBAL_RED is now YELLOW (never hard-reject!)
  } else if (disbalance >= barSteps) {
    cost += 18 * duration;
  }
  if (event.fixed?.isOnset && event.fixed.span.durationSteps <= QUARTER && !final) {
    let movingHits = 0;
    for (let k = 0; k < nIds; k++) {
      const id = SCORE_IDS_BUF[k];
      if (id !== melodyId && onsets[id]) {
        const r = context.voiceRoles[id];
        if (r === 'sp2' || r === 'sp3') movingHits++;
      }
    }
    cost += movingHits * 9;
  }
  return { cost, disbalance };
}

/** §55C: the two tones of a tritone above the bass move on by step, where the new chord holds their goal. */
function unresolvedTritoneCost({ keyCtx, activeIds, bassId }, state, event, pitches) {
  const plan = event.offset === 0 ? state.plans.at(-2) : state.plans.at(-1);
  const left = plan?.harmonies.findLast(harmony => harmony.startStep < event.step)?.chord;
  if (!left || (left.quality !== 'dim' && !left.isSeventh) || (keyCtx.isAncient && !left.isMusicaFicta)) return 0;
  const tones = left.isSeventh ? [left.thirdPc, left.seventhPc] : [left.rootPc, left.fifthPc];
  const singers = activeIds.filter(id => id !== bassId && state.pitches[id] != null && tones.includes(mod12(state.pitches[id])));
  if (!tones.every(tone => singers.some(id => mod12(state.pitches[id]) === tone))) return 0;
  return singers.some(id => {
    const goals = expectedTritoneResolutionPcs(mod12(state.pitches[id]), keyCtx).filter(pc => event.harmony.chord.pcsSet.has(pc));
    return goals.length && pitches[id] !== state.pitches[id]
      && !(goals.includes(mod12(pitches[id])) && Math.abs(pitches[id] - state.pitches[id]) <= 2);
  }) ? 1200 : 0;
}

function pruneStates(states, width, keepHarmonyPrefixes = false) {
  states.sort((a, b) => (a.cost + a.ruleCost + a.guideCost) - (b.cost + b.ruleCost + b.guideCost));
  const selected = [];
  const seen = new Set();
  const counts = new Map();
  const deferred = [];
  for (const state of states) {
    const recent = state.plans.slice(-2).map(plan => plan.key).join('/');
    const motion = state.lines.map(note => note
      ? `${note.pitch}@${note.startStep}-${note.endStep}-${note.resPitch ?? '_'}-${note.previous?.pitch ?? '_'}-${note.previous?.previous?.pitch ?? '_'}` : '_').join(',');
    const signature = `${recent}/${motion}/${state.barOpening?.join(',') ?? ''}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    const prefix = keepHarmonyPrefixes ? state.plans.slice(0, 3).map(plan => plan.key).join('/') : recent;
    const count = counts.get(prefix) ?? 0;
    if (keepHarmonyPrefixes && count >= Math.max(6, Math.floor(width / 3))) deferred.push(state);
    else {
      counts.set(prefix, count + 1);
      selected.push(state);
    }
    if (selected.length >= width) break;
  }
  return selected.concat(deferred.slice(0, width - selected.length));
}

/** The chords of all bars in order; a chord held under a tied melody note is one harmony, not two. */
function joinPlans(context, plans) {
  const joined = [];
  for (const [measure, plan] of plans.entries()) {
    for (const [i, harmony] of plan.harmonies.entries()) {
      const previous = joined.at(-1);
      if (i === 0 && context.heldBars[measure] && previous?.chord === harmony.chord) previous.endStep = harmony.endStep;
      else joined.push({ ...harmony });
    }
  }
  return clipHarmonies(context, joined);
}

function clipHarmonies(context, harmonies) {
  const { bounds, timing } = context;
  if (!timing.pickupSteps && !timing.finalSteps) return harmonies;
  return harmonies.filter(h => h.endStep > bounds.start && h.startStep < bounds.end).map(h => ({
    ...h, startStep: Math.max(h.startStep, bounds.start), endStep: Math.min(h.endStep, bounds.end),
  }));
}

function timedPiece(context, voices, harmonies) {
  const {measures,keyCtx,meterId,customRanges,harmonicRhythm,foundation,bounds,timing} = context;
  if (timing.pickupSteps || timing.finalSteps) {
    harmonies = clipHarmonies(context, harmonies);
    if (timing.finalSteps) {
      voices={...voices};
      for (const id of context.companionIds) {
        const tr = voices[id];
        voices[id]={...tr,notes:tr.notes.filter(n=>n.startStep<bounds.end).map(n=>({
          ...n,durationSteps:Math.min(n.durationSteps,bounds.end-n.startStep),
        }))};
      }
    }
  }
  return buildPiece({ ...timing,measures,keyCtx,voices,harmonies,stepsPerQuarter:QUARTER,harmonicRhythm,foundation,meter:meterId,vocalRanges:customRanges });
}

function materialize(context, state, prebuiltMelodyTrack = null) {
  const { measures, meterId, customRanges, track, keyCtx, companionIds, voiceRoles, harmonicRhythm, foundation, melodyId, bounds, timing, activeIds } = context;
  const end = state.plans.at(-1).harmonies.at(-1).endStep;
  const harmonies = joinPlans(context, state.plans);
  if (prebuiltMelodyTrack) {
    const voiceTracks = {};
    for (const v of VOICE_IDS) {
      if (v === melodyId) voiceTracks[v] = prebuiltMelodyTrack;
      else if (!activeIds.includes(v)) voiceTracks[v] = buildVoiceTrack(v, 'off', [], measures, QUARTER, meterId);
    }
    for (const [index, id] of companionIds.entries()) {
      const spans = [];
      for (let note = state.lines[index]; note; note = note.previous) {
        if (timing.finalSteps && note.startStep >= bounds.end) continue;
        const noteEnd = Math.min(note.endStep, end, timing.finalSteps ? bounds.end : end); // it may go on into a bar not written yet
        spans.push({ pitch: note.pitch, startStep: note.startStep, durationSteps: noteEnd - note.startStep });
      }
      spans.reverse();
      voiceTracks[id] = buildVoiceTrack(id, voiceRoles[id], spans, measures, QUARTER, meterId);
    }
    const totalSteps = measures * context.barSteps;
    const harmonyAtStep = new Array(totalSteps).fill(null);
    for (let idx = 0; idx < harmonies.length; idx++) {
      const h = harmonies[idx];
      h.index = idx;
      for (let s = Math.max(0, h.startStep); s < Math.min(totalSteps, h.endStep); s++) harmonyAtStep[s] = h;
    }
    return {
      measures,
      totalSteps,
      ...(timing.pickupSteps ? { pickupSteps: timing.pickupSteps } : {}),
      ...(timing.finalSteps ? { finalSteps: timing.finalSteps } : {}),
      stepsPerQuarter: QUARTER,
      ...(meterId !== '4/4' ? { meter: meterId } : {}),
      ...(harmonicRhythm ? { harmonicRhythm } : {}),
      ...(foundation ? { foundation } : {}),
      ...(customRanges ? { vocalRanges: customRanges } : {}),
      keyCtx,
      voices: voiceTracks,
      activeVoiceIds: activeIds,
      numVoices: activeIds.length,
      harmonies,
      harmonyAtStep,
    };
  }
  const notes = track.notes.filter(note => note.startStep < end).map(note => ({ ...note,
    durationSteps: Math.min(end, note.endStep) - note.startStep }));
  const voices = { [melodyId]: { role: 'melody', notes } };
  for (const [index, id] of companionIds.entries()) {
    const spans = [];
    for (let note = state.lines[index]; note; note = note.previous) {
      spans.push({ pitch: note.pitch, startStep: note.startStep, durationSteps: Math.min(note.endStep, end) - note.startStep });
    }
    voices[id] = { role: voiceRoles[id], notes: spans.reverse() };
  }
  return timedPiece(context, voices, harmonies);
}

function countMelodyNctRed(val) {
  return (val?.violations || []).filter(i => i.severity === 'red' && i.code === 'R06_NCT' && i.voices?.length === 1).length;
}

function betterCandidate(candidate, best, allowHalfBars = false) {
  if (!best) return true;
  const a = candidate.validation;
  const b = best.validation;
  const nctDiff = a.redCount > 0 && a.redCount === b.redCount ? countMelodyNctRed(a) - countMelodyNctRed(b) : 0;
  const styleDiff = allowHalfBars ? 0 : (a.styleExceptions.length - b.styleExceptions.length);
  const styleSoft = allowHalfBars ? (a.styleExceptions.length - b.styleExceptions.length) * 65 : 0;
  return (a.redCount - b.redCount || nctDiff || styleDiff || a.yellowCost - b.yellowCost
    || (a.greenCost - b.greenCost) * GREEN_COST_WEIGHT + styleSoft + candidate.music - best.music) < 0;
}

async function polishMelodyAccompaniment(initial, passes, checkCancelled, onPreview, { onlyMeasures = null, deadlineMs = Infinity } = {}) {
  let best = initial;
  const { context } = initial;
  const { companionIds, measures, meterId, barSteps, customRanges, keyCtx, track, activeIds, harmonicRhythm, allowHalfBars } = context;
  const harmonyOptions = melodyHarmonyPlans(track, measures, QUARTER, keyCtx, activeIds.length, harmonicRhythm, false, meterId, context.timing, planOptions(context));
  const attemptPiece = (piece, plans, measure) => {
    const needViolations = best.validation.redCount > 0;
    if (!needViolations && measures >= 8) {
      const localFrom = Math.max(0, (measure - 2) * barSteps);
      const localThrough = Math.min(piece.totalSteps, (measure + 2) * barSteps);
      const localCheck = validatePiece(piece, {
        dissonance: context.dissonance,
        fromStep: localFrom,
        scoreFromStep: localFrom,
        throughStep: localThrough,
        includeStrictNotes: false,
        includeInputWarnings: false,
        skipDetails: true,
        collectViolations: false,
        maxRedCount: 0,
      });
      if (localCheck.aborted || localCheck.redCount > 0) return;
    }
    const validation = validatePiece(piece, {
      dissonance: context.dissonance,
      includeStrictNotes: false,
      includeInputWarnings: false,
      skipDetails: true,
      collectViolations: needViolations,
      maxRedCount: best.validation.redCount,
    });
    if (validation.aborted || validation.redCount > best.validation.redCount) return;
    if (validation.redCount === best.validation.redCount) {
      const nctDiff = validation.redCount > 0 ? countMelodyNctRed(validation) - countMelodyNctRed(best.validation) : 0;
      if (nctDiff > 0) return;
      if (nctDiff === 0) {
        const excDiff = allowHalfBars ? 0 : (validation.styleExceptions.length - best.validation.styleExceptions.length);
        if (excDiff > 0 || (excDiff === 0 && validation.yellowCost > best.validation.yellowCost)) return;
      }
    }
    const candidate = { ...best, piece, validation, plans, music: computeMusicalityPenalty(piece, validation) };
    if (betterCandidate(candidate, best, allowHalfBars)) {
      if (!needViolations) {
        candidate.validation = validatePiece(piece, {
          dissonance: context.dissonance,
          includeStrictNotes: false,
          includeInputWarnings: false,
          skipDetails: true,
        });
      }
      best = candidate;
      onPreview(measure, piece, 'accepted');
    }
  };
  // Songs: write a few bars anew over the first of these plans that improves the piece.
  const rewriteBars = async (measure, candidates) => {
    checkCancelled();
    for (const plan of candidates) {
      const before = best;
      const plans = exchangePlan(context, before.plans, measure, plan, harmonyOptions);
      const harmonies = joinPlans(context, plans);
      const changed = plans.findIndex((item, bar) => item !== before.plans[bar]);
      for (const updates of recomposeBars(context, before, plans, changed < 0 ? Math.max(1, measure - 1) : changed, measure + 1)) {
        attemptPiece(replaceVoicesInPiece(before.piece, updates, harmonies), plans, measure);
      }
      if (best !== before) break;
    }
    await nextTick();
  };
  const otherPlans = measure => harmonyOptions[measure]
    .filter(plan => plan.key !== best.plans[measure].key
      && context.evaluateHarmony(measure, best.plans[measure - 1], plan, best.plans[measure + 1]).cost < 10000)
    .map(plan => ({ plan, cost: barHarmonyCost(context, best.plans, measure, plan) }))
    .sort((a, b) => a.cost - b.cost);
  // Replace weak or unusual chords where the new bars pass the rules at least as well.
  if (context.songLine && !onlyMeasures) {
    for (let measure = 1; measure < measures - 1 && Date.now() <= deadlineMs; measure++) {
      const current = barHarmonyCost(context, best.plans, measure, best.plans[measure]);
      await rewriteBars(measure, otherPlans(measure).filter(item => item.cost < current - 40).slice(0, 5).map(item => item.plan));
    }
  }
  for (let pass = 0; pass < passes; pass++) {
    if (pass > 0 && best.validation.redCount === 0 && Date.now() > deadlineMs) break;
    const before = best;
    let measureOrder;
    if (onlyMeasures) {
      measureOrder = [...onlyMeasures].sort((a, b) => a - b);
    } else if (pass > 0 && best.validation.redCount === 0) {
      const hot = new Set();
      for (const issue of best.validation.violations || []) {
        if (issue.measure == null) continue;
        const m = Math.max(0, Math.min(measures - 1, issue.measure - 1));
        hot.add(m);
        if (m > 0) hot.add(m - 1);
      }
      measureOrder = [...hot];
      for (let m = 0; m < measures; m++) if (!hot.has(m)) measureOrder.push(m);
    } else {
      measureOrder = Array.from({ length: measures }, (_, m) => m);
    }
    for (const measure of measureOrder) {
      if (pass > 0 && best.validation.redCount === 0 && Date.now() > deadlineMs) break;
      checkCancelled();
      onPreview(measure, best.piece, 'searching');
      const current = best.plans[measure];
      for (const plan of harmonyOptions[measure]) {
        if (plan.key === current.key) continue;
        const previous = best.plans[measure - 1];
        const next = best.plans[measure + 1];
        if (context.evaluateHarmony(measure, previous, plan, next).cost >= 10000) continue;
        const plans = exchangePlan(context, best.plans, measure, plan, harmonyOptions);
        const clippedHarmonies = joinPlans(context, plans);
        const basePiece = best.piece;
        attemptPiece(replaceVoicesInPiece(basePiece, null, clippedHarmonies), plans, measure);
        let anyAdapted = false;
        const adaptedUpdates = {};
        for (const [cIdx, cId] of companionIds.entries()) {
          const trackV = basePiece.voices[cId];
          let voiceChanged = false;
          const updatedNotes = trackV.notes.map(note => {
            if (Math.floor(note.startStep / barSteps) !== measure) return note;
            const h = plan.harmonies.find(item => note.startStep < item.endStep) ?? plan.harmonies[0];
            if (!h) return note;
            const needsBassPc = cId === context.bassId && note.startStep === h.startStep && mod12(note.pitch) !== h.chord.bassPc;
            const isCt = h.chord.pcsSet.has(mod12(note.pitch));
            if (isCt && !needsBassPc) return note;
            if (!needsBassPc && note.startStep !== h.startStep && trackV.role !== 'sp1') return note;
            const basePool = trackV.role === 'sp1' || trackV.role === 'sp4'
              ? context.pitchDomains.get(h.chord.id)[cIdx] : context.scalePitches[cIdx];
            const domain = basePool.filter(p => h.chord.pcsSet.has(mod12(p))
              && (cId !== context.bassId || note.startStep !== h.startStep || mod12(p) === h.chord.bassPc));
            const closest = domain.sort((a, b) => Math.abs(a - note.pitch) - Math.abs(b - note.pitch))[0];
            if (closest == null || Math.abs(closest - note.pitch) > 7) return note;
            voiceChanged = true;
            anyAdapted = true;
            return { ...note, pitch: closest };
          });
          if (voiceChanged) adaptedUpdates[cId] = updatedNotes;
        }
        if (anyAdapted) {
          const adaptedHarmonies = joinPlans(context, plans);
          attemptPiece(replaceVoicesInPiece(basePiece, adaptedUpdates, adaptedHarmonies), plans, measure);
        }
      }
      for (const [index, id] of companionIds.entries()) {
        const indices = best.piece.voices[id].notes.filter(note => Math.floor(note.startStep / barSteps) === measure).map(note => note.index);
        for (const noteIndex of indices) {
          const voice = best.piece.voices[id];
          const note = voice.notes[noteIndex];
          const chord = best.piece.harmonyAtStep[note.startStep].chord;
          const domain = voice.role === 'sp1' || voice.role === 'sp4' ? context.pitchDomains.get(chord.id)[index] : context.scalePitches[index];
          for (const pitch of domain) {
            const distance = Math.abs(pitch - note.pitch);
            if (!distance || (distance > 7 && !(distance === 12 && context.harmonyLeads))) continue;
            const notes = best.piece.voices[id].notes.slice();
            notes[noteIndex] = { ...note, pitch };
            attemptPiece(replaceVoiceInPiece(best.piece, id, notes), best.plans, measure);
          }
        }
      }
      await nextTick();
    }
    for (let round = 0; round < 3 && best.validation.redCount > 0; round++) {
      const beforeRound = best;
      await repairNotePairs(() => best, attemptPiece, checkCancelled, 'red');
      if (best === beforeRound) break;
    }
    for (let round = 0; round < 2 && best.validation.redCount === 0 && best.validation.yellowCount > 0; round++) {
      const beforeRound = best;
      await repairNotePairs(() => best, attemptPiece, checkCancelled, 'yellow');
      if (best === beforeRound) break;
    }
    if (best === before) break;
  }
  // A yellow finding that single notes cannot cure: the same chords again, then the next best ones.
  if (context.harmonyLeads && !onlyMeasures && best.validation.redCount === 0) {
    const bars = new Set(best.validation.violations.filter(issue => issue.severity === 'yellow' && issue.measure != null)
      .map(issue => Math.max(1, Math.min(measures - 2, issue.measure - 1))));
    for (const measure of bars) {
      await rewriteBars(measure, [best.plans[measure], ...otherPlans(measure).slice(0, 4).map(item => item.plan)]);
    }
  }
  return best;
}

/** How well a bar's harmony sits between its neighbours, independent of the voices. */
function barHarmonyCost(context, plans, measure, plan) {
  const previous = plans[measure - 1];
  const next = plans[measure + 1];
  return harmonyProgressionCost(plan, previous, plans[measure - 2], measure, context)
    + (next ? scoreMelodyHarmonyProgression(plan.harmonies.at(-1).chord, null, next.harmonies[0].chord, measure + 1, context) : 0);
}

/** Another chord plan for one bar. A chord that lies over a barline with the melody changes on both sides of it. */
function exchangePlan(context, plans, measure, plan, harmonyOptions) {
  const changed = plans.slice();
  changed[measure] = plan;
  const follow = (bar, joins, chordAt, chord) => {
    if (!context.heldBars[Math.max(bar, measure)] || !joins) return;
    const old = plans[bar].harmonies;
    const twin = harmonyOptions[bar].find(option => option.harmonies.length === old.length
      && option.harmonies.every((harmony, i) => harmony.startStep === old[i].startStep
        && harmony.chord === (i === chordAt ? chord : old[i].chord)));
    if (twin) changed[bar] = twin;
  };
  const old = plans[measure].harmonies;
  const next = plans[measure + 1]?.harmonies;
  const previous = plans[measure - 1]?.harmonies;
  if (next) follow(measure + 1, old.at(-1).chord === next[0].chord, 0, plan.harmonies.at(-1).chord);
  if (previous) follow(measure - 1, previous.at(-1).chord === old[0].chord, previous.length - 1, plan.harmonies[0].chord);
  return changed;
}

/**
 * New accompaniments for the bars from `first` to `last` over these plans, the rest of the piece unchanged.
 * Snapping single notes to a new chord rarely survives the voice-leading rules; fresh bars often do.
 */
function recomposeBars(context, best, plans, first, last) {
  const { companionIds, barSteps, track, melodyId, measures } = context;
  const piece = best.piece;
  const start = first * barSteps;
  const crossed = step => companionIds.some(id => piece.voices[id].notes.some(note =>
    note.startStep < step && note.startStep + note.durationSteps > step));
  if (crossed(start) && !context.heldBars[first]) return [];
  last = Math.max(first, Math.min(last, measures - 2));
  if (crossed((last + 1) * barSteps) && last + 1 < measures - 1) last++;
  const end = (last + 1) * barSteps;
  if (crossed(end)) return [];

  const pitches = Array(5).fill(null);
  const barOpening = Array(5).fill(null);
  const lines = companionIds.map(id => {
    let line = null;
    for (const note of piece.voices[id].notes) {
      if (note.startStep >= start) break;
      const chord = piece.harmonyAtStep[note.startStep]?.chord;
      line = { pitch: note.pitch, startStep: note.startStep, endStep: note.startStep + note.durationSteps, previous: line,
        isChordTone: Boolean(chord?.pcsSet.has(mod12(note.pitch))), onRoot: mod12(note.pitch) === chord?.rootPc };
    }
    pitches[id] = line?.pitch ?? null;
    barOpening[id] = piece.voices[id].atStep[start - barSteps]?.pitch ?? null;
    return line;
  });
  pitches[melodyId] = track.atStep[start - 1]?.pitch ?? null;
  barOpening[melodyId] = track.atStep[start - barSteps]?.pitch ?? null;

  let beam = [{ lines, pitches, plans: plans.slice(0, first), cost: 0, ruleCost: 0, guideCost: 0, disbalance: 0, barOpening }];
  for (let bar = first; bar <= last; bar++) {
    const states = beam.slice(0, 24).map(state => ({ ...state, plans: [...state.plans, plans[bar]],
      analysis: context.evaluateHarmony(bar, plans[bar - 1], plans[bar], plans[bar + 1]) }));
    beam = searchMeasure(context, bar, plans[bar], states, 'strict', 48);
    if (!beam.length) return [];
  }
  return beam.slice(0, 32).map(arrival => {
    const updates = {};
    for (const [index, id] of companionIds.entries()) {
      const fresh = [];
      // A note before the window may have been prolonged into it, so the whole line is taken over.
      for (let line = arrival.lines[index]; line; line = line.previous) {
        fresh.push({ pitch: line.pitch, startStep: line.startStep, durationSteps: line.endStep - line.startStep });
      }
      updates[id] = [...fresh.reverse(), ...piece.voices[id].notes.filter(note => note.startStep >= end)];
    }
    return updates;
  });
}

/** A preparation and its resolution, or two voices at a conflict, may need to change together. */
async function repairNotePairs(getCandidate, attempt, checkCancelled, targetSeverity = 'red') {
  const candidate = typeof getCandidate === 'function' ? getCandidate() : getCandidate;
  const { piece, validation, plans, context } = candidate;
  const { companionIds, pitchDomains, scalePitches, barSteps, bassId } = context;
  const pairs = new Map();
  for (const issue of validation.violations.filter(issue => issue.severity === targetSeverity && (issue.step != null || issue.measure != null)).slice(0, 6)) {
    const issueStep = issue.step ?? Math.max(0, (issue.measure - 1) * barSteps);
    const targets = [];
    const affected = issue.voices.filter(id => companionIds.includes(id));
    for (const id of affected) {
      const track = piece.voices[id];
      const atIssue = track.atStep[issueStep] ?? track.atStep[Math.max(0, issueStep - 1)];
      if (!atIssue) continue;
      const offsets = issue.code === 'R25_LEAP_RED'
        ? [atIssue.noteIndex, atIssue.noteIndex - 1, atIssue.noteIndex - 2, atIssue.noteIndex + 1]
        : [atIssue.noteIndex, atIssue.noteIndex - 1, atIssue.noteIndex + 1];
      for (const index of offsets) {
        const note = track.notes[index];
        if (note) targets.push({ id, index, note });
      }
    }
    for (const [i, first] of targets.entries()) {
      for (const second of targets.slice(i + 1)) {
        if (Math.abs(first.note.startStep - second.note.startStep) > barSteps) continue;
        pairs.set(`${first.id}:${first.index}/${second.id}:${second.index}`, [first, second]);
      }
    }
    // A valid resolution may require freeing its pitch from an otherwise valid inner part.
    if (affected.length === 1 && targets.length && (issue.code === 'R06_NCT' || issue.code === 'R25_LEAP_RED')) {
      for (const id of companionIds.filter(id => id !== affected[0])) {
        const track = piece.voices[id];
        for (const step of [issueStep, issueStep - QUARTER, issueStep + QUARTER]) {
          const index = track.atStep[step]?.noteIndex;
          if (index == null) continue;
          for (const first of targets) {
            pairs.set(`${first.id}:${first.index}/${id}:${index}`, [first, { id, index, note: track.notes[index] }]);
          }
        }
      }
    }
  }
  const nearbyPitches = ({ id, note }) => {
    const index = companionIds.indexOf(id);
    const role = piece.voices[id].role;
    const harmony = piece.harmonyAtStep[note.startStep];
    const chord = harmony.chord;
    const domain = ['sp1', 'sp4'].includes(role) ? pitchDomains.get(chord.id)[index] : scalePitches[index];
    const scorePitch = pitch => {
      const isCt = chord.pcsSet.has(mod12(pitch));
      const bassMatch = id === bassId && note.startStep === harmony.startStep && mod12(pitch) !== chord.bassPc ? 100 : 0;
      return (isCt ? 0 : 200) + bassMatch + Math.abs(pitch - note.pitch);
    };
    return domain.filter(pitch => pitch !== note.pitch && Math.abs(pitch - note.pitch) <= 9)
      .sort((a, b) => scorePitch(a) - scorePitch(b)).slice(0, 6);
  };
  for (const [first, second] of [...pairs.values()].slice(0, 22)) {
    checkCancelled();
    const beforeVal = (typeof getCandidate === 'function' ? getCandidate() : candidate).validation;
    const startRed = beforeVal.redCount;
    const startYellow = beforeVal.yellowCount;
    const pitchesA = nearbyPitches(first);
    const pitchesB = nearbyPitches(second);
    const sameVoice = first.id === second.id;
    const measureIdx = Math.floor(first.note.startStep / barSteps);
    for (const a of pitchesA) {
      if (sameVoice) {
        const baseNotes = piece.voices[first.id].notes;
        for (const b of pitchesB) {
          const notes = baseNotes.slice();
          notes[first.index] = { ...first.note, pitch: a };
          notes[second.index] = { ...second.note, pitch: b };
          attempt(replaceVoiceInPiece(piece, first.id, notes), plans, measureIdx);
          const curVal = (typeof getCandidate === 'function' ? getCandidate() : candidate).validation;
          if (targetSeverity === 'red' ? curVal.redCount < startRed : (curVal.redCount === 0 && curVal.yellowCount < startYellow)) return;
        }
      } else {
        const notesA = piece.voices[first.id].notes.slice();
        notesA[first.index] = { ...first.note, pitch: a };
        const pieceWithA = replaceVoiceInPiece(piece, first.id, notesA);
        const baseNotesB = piece.voices[second.id].notes;
        for (const b of pitchesB) {
          const notesB = baseNotesB.slice();
          notesB[second.index] = { ...second.note, pitch: b };
          attempt(replaceVoiceInPiece(pieceWithA, second.id, notesB), plans, measureIdx);
          const curVal = (typeof getCandidate === 'function' ? getCandidate() : candidate).validation;
          if (targetSeverity === 'red' ? curVal.redCount < startRed : (curVal.redCount === 0 && curVal.yellowCount < startYellow)) return;
        }
      }
    }
    await nextTick();
  }
}

/**
 * Reconstructs a self-contained helper-worker context once per `searchAccompaniment` call.
 */
export function createFixedMeasureWorkerContext(init) {
  const ranges = init.ranges || VOCAL_RANGES;
  const keyCtx = buildKeyContext(init.keySpec.root, init.keySpec.mode, { musicaFicta: init.keySpec.musicaFicta });
  const track = buildVoiceTrack(init.melodyId, 'melody', init.melodyNotes, init.measures, QUARTER, init.meterId);
  const context = createSearchContext({ ...init, track, keyCtx, ranges });
  const plans = melodyHarmonyPlans(track, init.measures, QUARTER, keyCtx, context.activeIds.length, init.harmonicRhythm, init.broad, init.meterId, init.timing, planOptions(context));
  const planLookupByMeasure = plans.map(opts => new Map(opts.map(p => [p.key, p])));
  return { context, planLookupByMeasure, melodyTrackByMeasure: new Map() };
}

/**
 * Evaluates a single harmony group in `searchAccompaniment` on a helper worker.
 */
export function runFixedMeasureGroupTask(workerCtx, task) {
  const { context, planLookupByMeasure, melodyTrackByMeasure } = workerCtx;
  const { measure, planKey, tier, localWidth, throughStep, final, frontier, useWindow, winFromStep, winScoreFrom, winSplitStep } = task;
  const plan = planLookupByMeasure[measure].get(planKey);
  if (!plan) return final ? { best: null, topFinal: [] } : { assessed: [] };

  const hydratedStates = task.states.map(st => {
    const plansArr = st.planKeys.map((k, mIdx) => planLookupByMeasure[mIdx].get(k));
    const previous = plansArr.length >= 2 ? plansArr[plansArr.length - 2] : undefined;
    const analysis = context.evaluateHarmony(measure, previous, plan);
    return {
      lines: st.lines,
      pitches: st.pitches,
      plans: plansArr,
      analysis,
      cost: st.cost,
      ruleCost: st.ruleCost,
      frozenRuleCost: st.frozenRuleCost,
      nextFreezeCost: st.nextFreezeCost,
      guideCost: st.guideCost,
      disbalance: st.disbalance,
      barOpening: st.barOpening,
    };
  });

  const arrivals = searchMeasure(context, measure, plan, hydratedStates, tier, localWidth);
  if (!arrivals.length) return final ? { best: null, topFinal: [] } : { assessed: [] };

  let melodyTrack = melodyTrackByMeasure.get(measure);
  if (!melodyTrack) {
    const clippedMelody = context.track.notes.filter(note => note.startStep < throughStep).map(note => ({
      ...note,
      durationSteps: Math.min(throughStep, note.endStep) - note.startStep,
    }));
    melodyTrack = buildVoiceTrack(context.melodyId, 'melody', clippedMelody, context.measures, QUARTER, context.meterId);
    melodyTrackByMeasure.set(measure, melodyTrack);
  }

  if (final) {
    let best = null;
    const topFinal = [];
    for (const state of arrivals) {
      const piece = materialize(context, state, melodyTrack);
      const maxRed = best && best.validation.redCount === 0 ? 0 : Infinity;
      const validation = validatePiece(piece, {
        dissonance: context.dissonance,
        fromStep: 0,
        scoreFromStep: 0,
        splitStep: null,
        throughStep,
        includeStrictNotes: false,
        includeInputWarnings: false,
        skipDetails: true,
        collectViolations: true,
        frontierStep: null,
        maxRedCount: maxRed,
      });
      if (validation.aborted) continue;
      const allowHB = context.allowHalfBars;
      const skipMusic = best && (
        validation.redCount > best.validation.redCount
        || (validation.redCount === best.validation.redCount && (
          (validation.redCount > 0 && countMelodyNctRed(validation) > countMelodyNctRed(best.validation))
          || (validation.redCount === 0 && (
            (!allowHB && validation.styleExceptions.length > best.validation.styleExceptions.length)
            || ((allowHB || validation.styleExceptions.length === best.validation.styleExceptions.length) && validation.yellowCost > best.validation.yellowCost)
          ))
        ))
      );
      const music = skipMusic ? Infinity : computeMusicalityPenalty(piece, validation);
      const candidate = { piece, validation, music, planKeys: state.plans.map(p => p.key) };
      if (betterCandidate(candidate, best, allowHB)) best = candidate;
      if (validation.redCount > 0 && validation.redCount <= 2) topFinal.push(candidate);
    }
    if (topFinal.length > 3) {
      topFinal.sort((a, b) => (betterCandidate(a, b, context.allowHalfBars) ? -1 : 1));
      topFinal.length = 3;
    }
    return { best, topFinal };
  }

  const assessed = [];
  const styleExcWeight = context.allowHalfBars ? (context.qPerBar === 3 ? 220 : 125) : 800;
  for (const state of arrivals) {
    const piece = materialize(context, state, melodyTrack);
    const validation = validatePiece(piece, {
      dissonance: context.dissonance,
      fromStep: winFromStep,
      scoreFromStep: winScoreFrom,
      splitStep: winSplitStep,
      throughStep,
      includeStrictNotes: false,
      includeInputWarnings: false,
      skipDetails: true,
      collectViolations: false,
      frontierStep: frontier,
      maxRedCount: Infinity,
    });
    let nextFreezeCost = validation.beforeSplitRuleCost;
    if (context.allowHalfBars && winSplitStep != null && validation.styleExceptions.length) {
      let preSplitExc = 0;
      for (const ex of validation.styleExceptions) if (ex.step < winSplitStep) preSplitExc++;
      nextFreezeCost -= preSplitExc * (800 - styleExcWeight);
    }
    const frozenRuleCost = useWindow ? (state.frozenRuleCost || 0) + (state.nextFreezeCost || 0) : 0;
    const windowRuleCost = validation.styleExceptions.length * styleExcWeight
      + validation.redCost - validation.frontierPendingReds * 9600
      + validation.yellowCost * 2.4 + validation.yellowCount * 140
      + validation.greenCost * 0.25;
    assessed.push({
      lines: state.lines,
      pitches: state.pitches,
      planKeys: state.plans.map(p => p.key),
      cost: state.cost,
      guideCost: task.outlook,
      ruleCost: frozenRuleCost + windowRuleCost,
      frozenRuleCost,
      nextFreezeCost,
      disbalance: state.disbalance,
      barOpening: state.barOpening,
    });
  }
  return { assessed };
}
