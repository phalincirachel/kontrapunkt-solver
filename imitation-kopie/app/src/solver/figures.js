/**
 * STAGE 2a: Correct-by-Construction Melodic Figure Generator for Species 2 & Species 3 (§6, §25, §27, §28, §66, §68, §69)
 *
 * Instead of guessing random quarter notes and hoping penalties sort them out,
 * this module enumerates ONLY valid Artinfuser 1-measure melodic figures connecting
 * measure `m` to the next measure's downbeat target `pNext` under harmony `chord`!
 */
import { harmonicLeapException } from '../theory/barLeap.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { quartersPerMeasure } from '../theory/meter.js';
import { mod12, analyzeInterval } from '../theory/key.js';
import { getAllScalePitchesInRange, getPitchesInRangeForPcs, isLegalMelodicStepOrLeap, pitchRegisterCost } from './entryPlan.js';
import { EAR } from './ear.js';

function addBeatMasks(figures, m, chord, qPerBar = 4) {
  const mStart = m * qPerBar;
  for (const figure of figures) {
    figure.onsetMask = 0;
    figure.ctMask = 0;
    for (const span of figure.spans) figure.onsetMask |= 1 << (span.startStep - mStart);
    for (let beat = 0; beat < qPerBar; beat++) {
      const pitch = figure.pitchesByBeat[beat];
      if (pitch !== null && chord.pcsSet.has(mod12(pitch))) figure.ctMask |= 1 << beat;
    }
  }
  return figures;
}

const FIGURE_CACHE_MAP = new WeakMap();
const MAX_FIGURE_CACHE_ENTRIES = 25000;
let lastFigKeyCtx = null;
let lastFigCache = null;

function getFigureCache(keyCtx) {
  if (keyCtx === lastFigKeyCtx) return lastFigCache;
  let cache = FIGURE_CACHE_MAP.get(keyCtx);
  if (!cache) {
    cache = new Map();
    FIGURE_CACHE_MAP.set(keyCtx, cache);
  }
  lastFigKeyCtx = keyCtx;
  lastFigCache = cache;
  return cache;
}

/**
 * Generates all locally legal NoteSpan figures inside measure `m` (`steps qPerBar*m .. qPerBar*(m+1)`)
 * for a single voice `vId` (`role = 'sp2' | 'sp3'`), given:
 *  - `pStart`: pitch at `startInMeasure` (or null if voice has not entered yet in measure `m`!)
 *  - `pNext`: target beat-1 pitch at `qPerBar*(m+1)` (chord tone of `nextChord`)
 *  - `entryStep`: voice's global first onset step
 */
export function generateVoiceMeasureFigures(options) {
  const qPerBar = quartersPerMeasure(options.meter);
  const { keyCtx, chord, nextChord } = options;
  if (keyCtx && chord?.id != null && (!nextChord || nextChord.id != null)) {
    const cache = getFigureCache(keyCtx);
    let forbMask = 0;
    const fSet = options.forbiddenBeat2Pcs;
    if (fSet) {
      for (const pc of fSet) forbMask |= 1 << (pc & 15);
    }
    const ranges = options.vocalRanges || VOCAL_RANGES;
    const rangeTag = ranges === VOCAL_RANGES
      ? ''
      : `:${ranges[options.vId].min},${ranges[options.vId].max},${ranges[options.vId].lowMax},${ranges[options.vId].midMax}`;
    const cacheKey = `${qPerBar}:${options.measures}:${options.vId}:${options.role}:${options.m}:${chord.id}:${nextChord ? nextChord.id : -1}:${options.pStart ?? -1}:${options.pNext ?? -1}:${options.entryStep}:${options.isLowestVoice ? 1 : 0}:${forbMask}:${options.allowSoftLeaps ? 1 : 0}:${options.allowLateSp3Entry ? 1 : 0}${rangeTag}`;
    const hit = cache.get(cacheKey);
    if (hit !== undefined) return hit;
    const built = addBeatMasks(generateMeasureFigures({ ...options, qPerBar }), options.m, chord, qPerBar);
    if (cache.size < MAX_FIGURE_CACHE_ENTRIES) cache.set(cacheKey, built);
    return built;
  }
  return addBeatMasks(generateMeasureFigures({ ...options, qPerBar }), options.m, options.chord, qPerBar);
}

function generateMeasureFigures({
  vId,
  role,
  m,
  measures,
  chord,
  nextChord,
  pStart,
  pNext,
  entryStep,
  keyCtx,
  isLowestVoice = false,
  forbiddenBeat2Pcs = null,
  allowSoftLeaps = false,
  allowLateSp3Entry = false,
  qPerBar = 4,
  vocalRanges = VOCAL_RANGES,
}) {
  const mStart = m * qPerBar;
  const mEnd = mStart + qPerBar;

  // Final measure (`m === measures - 1`): always a single full-bar note `pStart` (§19)
  if (m === measures - 1) {
    return [{
      spans: [{ pitch: pStart, startStep: mStart, durationSteps: qPerBar }],
      pitchesByBeat: Array(qPerBar).fill(pStart),
      localCost: pitchRegisterCost(vId, pStart, false, vocalRanges),
    }];
  }

  // If voice hasn't entered yet during measure `m` (e.g. `entryStep >= mEnd`)
  if (entryStep >= mEnd) {
    return [{
      spans: [],
      pitchesByBeat: Array(qPerBar).fill(null),
      localCost: 0,
    }];
  }

  let scalePcs = keyCtx.allowedPcs;
  if (keyCtx.musicaFicta && chord?.usesFictaLeadingTone && keyCtx.fictaRaised7Pc != null) {
    scalePcs = new Set([...keyCtx.allowedPcs].filter(pc => pc !== keyCtx.natural7Pc));
    scalePcs.add(keyCtx.fictaRaised7Pc);
  }
  const scalePitches = getPitchesInRangeForPcs(vId, scalePcs, vocalRanges);
  const chordPitches = getPitchesInRangeForPcs(vId, chord.pcsSet, vocalRanges);
  const isCT = (p) => chord.pcsSet.has(mod12(p));

  if (qPerBar === 3 && (role === 'sp2' || role === 'sp3')) {
    const options = {
      vId, role, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx,
      scalePitches, chordPitches, isCT, isLowestVoice, forbiddenBeat2Pcs, allowSoftLeaps, vocalRanges,
    };
    const figures = generateThreeQuarterFigures(options);
    if (m === 0 && entryStep === 1 && allowLateSp3Entry) {
      figures.push(...generateThreeQuarterFigures({ ...options, entryStep: 2 }));
    }
    return figures;
  }

  if (role === 'sp2') {
    return generateSp2Figures({
      vId, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx, scalePitches, chordPitches, isCT, isLowestVoice, allowSoftLeaps, vocalRanges,
    });
  }

  if (role === 'sp3') {
    const options = {
      vId, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx, scalePitches, chordPitches, isCT, isLowestVoice, forbiddenBeat2Pcs, allowSoftLeaps, vocalRanges,
    };
    const figures = generateSp3Figures(options);
    if (m === 0 && entryStep === 1 && allowLateSp3Entry) {
      figures.push(...generateSp3Figures({ ...options, entryStep: 3 }));
    }
    return figures;
  }

  return [];
}

function generateThreeQuarterFigures({
  vId, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx, scalePitches, isCT, isLowestVoice, forbiddenBeat2Pcs = null, allowSoftLeaps = false, vocalRanges = VOCAL_RANGES,
}) {
  const out = [];
  const isPenult = m === measures - 2;

  // Case A: Enters on beat 3 (`rQ rQ Q`)
  if (entryStep === mStart + 2) {
    for (const p2 of scalePitches) {
      if (!isCT(p2)) continue;
      if (isLowestVoice && mod12(p2) === chord.fifthPc) continue;
      if (p2 === pNext || !isLegalMelodicStepOrLeap(p2, pNext, keyCtx, false)) continue;
      if (chord.isSeventh && chord.seventhPc != null && mod12(p2) === chord.seventhPc) {
        const diff7 = pNext - p2;
        if (diff7 !== -1 && diff7 !== -2) continue;
      }
      let cost = pitchRegisterCost(vId, p2, true, vocalRanges);
      if (m === 0 && chord.rootDeg === 0 && mod12(p2) !== keyCtx.root && mod12(p2) !== chord.fifthPc) cost += 590;
      cost += Math.abs(pNext - p2) <= 2 ? 2 : 16;
      cost += barlineLeapPenalty(null, p2, pNext, chord, nextChord);
      cost += leadingToneResolutionPenalty(p2, pNext, chord, nextChord, keyCtx);
      out.push({
        spans: [{ pitch: p2, startStep: mStart + 2, durationSteps: 1 }],
        pitchesByBeat: [null, null, p2],
        approachDir: Math.sign(pNext - p2),
        localCost: cost,
      });
    }
    return selectBalancedFigures(out, 20);
  }

  // Case B: Enters on beat 2 (`rQ Q Q`)
  if (entryStep === mStart + 1) {
    for (const p1 of scalePitches) {
      if (!isCT(p1)) continue;
      if (isLowestVoice && mod12(p1) !== chord.bassPc) continue;
      let startCost = pitchRegisterCost(vId, p1, true, vocalRanges);
      if (m === 0 && chord.rootDeg === 0 && mod12(p1) !== keyCtx.root && mod12(p1) !== chord.fifthPc) startCost += 590;
      for (const p2 of scalePitches) {
        if (p2 === p1 || p2 === pNext || !isLegalMelodicStepOrLeap(p1, p2, keyCtx, false) || !isLegalMelodicStepOrLeap(p2, pNext, keyCtx, false)) continue;
        const p2CT = isCT(p2);
        if (isPenult && !p2CT && keyCtx.hasLeadingTone && mod12(p2) === keyCtx.leadingTonePc) continue;
        if (p2CT && chord.isSeventh && chord.seventhPc != null && mod12(p2) === chord.seventhPc) {
          const diff7 = pNext - p2;
          if (diff7 !== -1 && diff7 !== -2) continue;
        }
        const seq = [p1, p2, pNext];
        const ctFlags = [true, p2CT, true];
        if (!validateQuarterSubsequenceNcts(seq, ctFlags, keyCtx, isPenult)) continue;
        const contourPen = checkLocalContourClean(seq, keyCtx, isPenult, allowSoftLeaps);
        if (contourPen === null) continue;
        let cost = startCost + contourPen + scoreQuarterContour(seq, ctFlags, vId, vocalRanges, keyCtx);
        cost += barlineLeapPenalty(p1, p2, pNext, chord, nextChord);
        cost += leadingToneResolutionPenalty(p2, pNext, chord, nextChord, keyCtx);
        out.push({
          spans: [{ pitch: p1, startStep: mStart + 1, durationSteps: 1 }, { pitch: p2, startStep: mStart + 2, durationSteps: 1 }],
          pitchesByBeat: [null, p1, p2],
          approachDir: Math.sign(pNext - p2),
          localCost: cost,
        });
      }
    }
    return selectBalancedFigures(out, 20);
  }

  // Case C: Full 3/4 bar (`[pStart, p1, p2] -> pNext`)
  if (!isCT(pStart)) return out;
  const loBound = Math.min(pStart, pNext) - 7;
  const hiBound = Math.max(pStart, pNext) + 7;
  const localScale = scalePitches.filter(p => p >= loBound && p <= hiBound);

  for (const p1 of localScale) {
    if (p1 === pStart) continue;
    if (forbiddenBeat2Pcs && forbiddenBeat2Pcs.has(mod12(p1))) continue;
    if (!isLegalMelodicStepOrLeap(pStart, p1, keyCtx, false)) continue;
    const p1CT = isCT(p1);
    const iv01 = analyzeInterval(pStart, p1, keyCtx);
    if (!p1CT && iv01.genericInterval !== 2) continue;

    for (const p2 of localScale) {
      if (p2 === p1 || p2 === pNext) continue;
      if (!isLegalMelodicStepOrLeap(p1, p2, keyCtx, false) || !isLegalMelodicStepOrLeap(p2, pNext, keyCtx, false)) continue;
      const p2CT = isCT(p2);
      if (isPenult && !p2CT && keyCtx.hasLeadingTone && mod12(p2) === keyCtx.leadingTonePc) continue;
      if (p2CT && chord.isSeventh && chord.seventhPc != null && mod12(p2) === chord.seventhPc) {
        const diff7 = pNext - p2;
        if (diff7 !== -1 && diff7 !== -2) continue;
      }
      const seq = [pStart, p1, p2, pNext];
      const ctFlags = [true, p1CT, p2CT, true];
      let bass5thPen = 0;
      if (isLowestVoice) {
        for (let k = 1; k <= 2; k++) {
          if (mod12(seq[k]) === chord.fifthPc && (Math.abs(seq[k] - seq[k - 1]) > 2 || Math.abs(seq[k + 1] - seq[k]) > 2)) {
            bass5thPen += 28;
          }
        }
      }
      if (!validateQuarterSubsequenceNcts(seq, ctFlags, keyCtx, isPenult)) continue;
      const contourPen = checkLocalContourClean(seq, keyCtx, isPenult, allowSoftLeaps);
      if (contourPen === null) continue;
      let cost = scoreQuarterContour(seq, ctFlags, vId, vocalRanges, keyCtx) + bass5thPen + contourPen;
      if (isPenult && keyCtx.hasLeadingTone && mod12(p2) === keyCtx.leadingTonePc && p2CT) cost -= 25;
      cost += barlineLeapPenalty(p1, p2, pNext, chord, nextChord);
      cost += leadingToneResolutionPenalty(p2, pNext, chord, nextChord, keyCtx);
      cost += melodicMinorQuarterPenalty(seq, ctFlags, keyCtx);
      out.push({
        spans: [
          { pitch: pStart, startStep: mStart, durationSteps: 1 },
          { pitch: p1, startStep: mStart + 1, durationSteps: 1 },
          { pitch: p2, startStep: mStart + 2, durationSteps: 1 },
        ],
        pitchesByBeat: [pStart, p1, p2],
        approachDir: Math.sign(pNext - p2),
        localCost: cost,
      });
    }
  }
  return selectBalancedFigures(out, 22);
}

function generateSp2Figures({
  vId, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx, scalePitches, isCT, isLowestVoice, allowSoftLeaps = false, vocalRanges = VOCAL_RANGES,
}) {
  const out = [];
  const isPenult = m === measures - 2;

  // Case A: Voice enters on beat 3 of this measure (`entryStep === mStart + 2`)
  if (entryStep === mStart + 2) {
    for (const p2 of scalePitches) {
      if (!isCT(p2)) continue; // §5 First note of voice MUST be a chord tone!
      if (isLowestVoice && mod12(p2) === chord.fifthPc) continue; // §54 No 6/4 chord on lowest-voice entry!
      if (p2 === pNext) continue; // §31 No immediate repeat
      if (!isLegalMelodicStepOrLeap(p2, pNext, keyCtx, false)) continue;
      // §8 Fn. 6: In V7, chord 7th (degree IV) must resolve stepwise down to degree III!
      if (chord.isSeventh && chord.seventhPc != null && mod12(p2) === chord.seventhPc) {
        const diff7 = pNext - p2;
        if (diff7 !== -1 && diff7 !== -2) continue;
      }

      let cost = pitchRegisterCost(vId, p2, false, vocalRanges);
      if (m === 0 && chord.rootDeg === 0) {
        const pc2 = mod12(p2);
        if (pc2 !== keyCtx.root && pc2 !== chord.fifthPc) cost += 590; // §57Aa
      }
      const dist = Math.abs(pNext - p2);
      cost += dist <= 2 ? 2 : (dist <= 4 ? 10 : 24);
      cost += barlineLeapPenalty(null, p2, pNext, chord, nextChord);
      cost += leadingToneResolutionPenalty(p2, pNext, chord, nextChord, keyCtx);

      out.push({
        spans: [{ pitch: p2, startStep: mStart + 2, durationSteps: 2 }],
        pitchesByBeat: [null, null, p2, p2],
        localCost: cost,
      });
    }
    return out;
  }

  // Case B: Full SP2 measure (`[pStart (2), p2 (2)] -> pNext`)
  if (!isCT(pStart)) return out;

  for (const p2 of scalePitches) {
    if (p2 === pStart || p2 === pNext) continue; // §31 No immediate repeat
    if (!isLegalMelodicStepOrLeap(pStart, p2, keyCtx, false)) continue;
    if (!isLegalMelodicStepOrLeap(p2, pNext, keyCtx, false)) continue;

    const iv1 = analyzeInterval(pStart, p2, keyCtx);
    const iv2 = analyzeInterval(p2, pNext, keyCtx);
    const p2IsChord = isCT(p2);

    // §8 Fn. 6: In V7, chord 7th (degree IV) at end of bar must resolve stepwise down!
    if (p2IsChord && chord.isSeventh && chord.seventhPc != null && mod12(p2) === chord.seventhPc) {
      const diff7 = pNext - p2;
      if (diff7 !== -1 && diff7 !== -2) continue;
    }

    // §54/§56 Fn.36: Chord 5th in bass on beat 3 without stepwise motion is only valid if no root sounds above it (checked against upper voices); deprioritize if not returning to root
    const unsteppedBass5th = isLowestVoice && mod12(p2) === chord.fifthPc && (iv1.genericInterval !== 2 || iv2.genericInterval !== 2);

    if (!p2IsChord) {
      // Non-chord tone on beat 3 MUST be a valid passing tone or neighbor tone (§66)!
      const isStep1 = iv1.genericInterval === 2;
      const isStep2 = iv2.genericInterval === 2;
      if (!isStep1 || !isStep2) continue;
      const isPassing = Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned);
      const isNeighbor = pStart === pNext;
      if (!isPassing && !isNeighbor) continue;
      // §6 p. 6: VII/VII# cannot be a non-chord tone if it is the last note of penultimate measure!
      if (isPenult && keyCtx.hasLeadingTone && mod12(p2) === keyCtx.leadingTonePc) continue;
    }

    // §25 Two unidirectional leaps in SP2: RED if span >= 10 or tritone (6), YELLOW (Y25_LEAPS) otherwise (allowed in expanded)
    let softLeapPen = 0;
    if (iv1.genericInterval >= 3 && iv2.genericInterval >= 3 && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned)) {
      const totalSpan = Math.abs(pNext - pStart);
      if (!allowSoftLeaps || totalSpan >= 10 || totalSpan === 6) continue;
      softLeapPen += 585;
    }

    // §25 6th/8ve leap must be BOTH prepared AND immediately followed by opposite motion (and cannot jump into final bar!)
    if (iv1.genericInterval >= 6 && (isPenult || Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned) || iv2.genericInterval >= 5)) {
      continue;
    }
    if (iv2.genericInterval >= 6 && (isPenult || Math.sign(iv1.semiSigned) !== -Math.sign(iv2.semiSigned))) {
      continue;
    }

    // §28 3-note monotonic tritone outline `pStart -> p2 -> pNext` can be legal per §28A/B via adjacent-bar continuation;
    // Stage 2 enforces §28A/B with full cross-bar context, so deprioritize softly instead of blindly hard-deleting!
    if (Math.abs(pNext - pStart) === 6 && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned)) {
      softLeapPen += 45;
    }

    // §25 5th leap leaving check inside SP2 (Y25_LEAPS.fifth is now GREEN!)
    let sp2FifthPen = softLeapPen;
    if (iv1.genericInterval === 5 && Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned)) {
      sp2FifthPen += isLowestVoice ? 12 : 45;
    }
    if (isPenult && iv2.genericInterval === 5 && Math.sign(iv1.semiSigned) !== -Math.sign(iv2.semiSigned)) {
      sp2FifthPen += isLowestVoice ? 12 : 45;
    }

    let cost = pitchRegisterCost(vId, p2, false, vocalRanges) + (unsteppedBass5th ? (mod12(pNext) === chord.rootPc ? 28 : 52) : 0) + sp2FifthPen;
    if (!p2IsChord && pStart === pNext) {
      // Y66_HALF_NEIGHBOR: strict counterpoint avoids half-note neighbor tones in SP2 (kept soft so strict/expanded stay feasible)
      cost += 585;
    }
    const d1 = Math.abs(p2 - pStart);
    const d2 = Math.abs(pNext - p2);
    // Singing SP2 contour: favor stepwise passing runs, discourage 6th/8ve leaps and static neighbor loops
    if (iv1.genericInterval === 2 && iv2.genericInterval === 2) {
      cost += Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) ? -14 : 18; // passing run >> neighbor wiggle!
    } else {
      cost += sp2LeapWeight(d1, vId) + sp2LeapWeight(d2, vId);
      // Reward immediate opposite stepwise compensation after a leap >= 5 semitones
      if (d1 >= 5 && d2 <= 2 && Math.sign(iv2.semiSigned) === -Math.sign(iv1.semiSigned)) {
        cost -= 16;
      }
    }

    if (isPenult && keyCtx.hasLeadingTone && mod12(p2) === keyCtx.leadingTonePc && p2IsChord) {
      cost -= 25; // reward cadential leading tone!
    }

    cost += barlineLeapPenalty(pStart, p2, pNext, chord, nextChord);
    cost += leadingToneResolutionPenalty(p2, pNext, chord, nextChord, keyCtx);
    cost += melodicMinorLocalPenalty(pStart, p2, pNext, p2IsChord, keyCtx);

    out.push({
      spans: [
        { pitch: pStart, startStep: mStart, durationSteps: 2 },
        { pitch: p2, startStep: mStart + 2, durationSteps: 2 },
      ],
      pitchesByBeat: [pStart, pStart, p2, p2],
      localCost: cost,
    });
  }

  return out;
}

function generateSp3Figures({
  vId, m, measures, mStart, chord, nextChord, pStart, pNext, entryStep, keyCtx, scalePitches, isCT, isLowestVoice, forbiddenBeat2Pcs = null, allowSoftLeaps = false, vocalRanges = VOCAL_RANGES,
}) {
  const out = [];
  const isPenult = m === measures - 2;

  // Case A: Voice enters on beat 4 (`entryStep === mStart + 3`: 3 quarter rests + 1 quarter note!)
  if (entryStep === mStart + 3) {
    for (const p3 of scalePitches) {
      if (!isCT(p3)) continue; // §5 First note must be chord tone
      if (isLowestVoice && mod12(p3) === chord.fifthPc) continue; // §54
      if (p3 === pNext || !isLegalMelodicStepOrLeap(p3, pNext, keyCtx, false)) continue;
      if (chord.isSeventh && chord.seventhPc != null && mod12(p3) === chord.seventhPc) {
        const diff7 = pNext - p3;
        if (diff7 !== -1 && diff7 !== -2) continue;
      }
      let cost = pitchRegisterCost(vId, p3, true, vocalRanges);
      if (m === 0 && chord.rootDeg === 0 && mod12(p3) !== keyCtx.root && mod12(p3) !== chord.fifthPc) {
        cost += 590;
      }
      cost += Math.abs(pNext - p3) <= 2 ? 2 : 16;
      cost += barlineLeapPenalty(null, p3, pNext, chord, nextChord);
      cost += leadingToneResolutionPenalty(p3, pNext, chord, nextChord, keyCtx);
      out.push({
        spans: [{ pitch: p3, startStep: mStart + 3, durationSteps: 1 }],
        pitchesByBeat: [null, null, null, p3],
        localCost: cost,
      });
    }
    return out;
  }

  // Case B: Voice enters on beat 2 (`entryStep === mStart + 1`: 1 quarter rest + 3 quarter notes `[p1, p2, p3] -> pNext`)
  if (entryStep === mStart + 1) {
    for (const p1 of scalePitches) {
      if (!isCT(p1)) continue; // §5 First note of voice MUST be chord tone!
      if (isLowestVoice && mod12(p1) !== chord.bassPc) continue; // §8/§54 Lowest voice enters on bassPc!
      let startCost = pitchRegisterCost(vId, p1, true, vocalRanges);
      if (m === 0 && chord.rootDeg === 0 && mod12(p1) !== keyCtx.root && mod12(p1) !== chord.fifthPc) {
        startCost += 590;
      }

      for (const p2 of scalePitches) {
        if (p2 === p1 || Math.abs(p2 - p1) > 12) continue;
        if (!isLegalMelodicStepOrLeap(p1, p2, keyCtx, false)) continue;
        const p2CT = isCT(p2);
        const iv12 = analyzeInterval(p1, p2, keyCtx);
        if (!p2CT && iv12.genericInterval !== 2) continue; // NCT must be entered by step (or cambiata? Cambiata needs C1-N1-N2-C2 -> p1-p2-p3-pNext!)

        for (const p3 of scalePitches) {
          if (p3 === p2 || p3 === pNext || Math.abs(p3 - p2) > 12) continue;
          if (!isLegalMelodicStepOrLeap(p2, p3, keyCtx, false)) continue;
          if (!isLegalMelodicStepOrLeap(p3, pNext, keyCtx, false)) continue;

          const p3CT = isCT(p3);
          if (p3CT && chord.isSeventh && chord.seventhPc != null && mod12(p3) === chord.seventhPc) {
            const diff7 = pNext - p3;
            if (diff7 !== -1 && diff7 !== -2) continue;
          }
          const validNcts = validateQuarterSubsequenceNcts([p1, p2, p3, pNext], [true, p2CT, p3CT, true], keyCtx, isPenult);
          if (!validNcts) continue;
          const contourPen = checkLocalContourClean([p1, p2, p3, pNext], keyCtx, isPenult, allowSoftLeaps);
          if (contourPen === null) continue;

          let cost = startCost + contourPen + scoreQuarterContour([p1, p2, p3, pNext], [true, p2CT, p3CT, true], vId, vocalRanges, keyCtx);
          cost += barlineLeapPenalty(p2, p3, pNext, chord, nextChord);
          cost += leadingToneResolutionPenalty(p3, pNext, chord, nextChord, keyCtx);

      out.push({
        spans: [
          { pitch: p1, startStep: mStart + 1, durationSteps: 1 },
          { pitch: p2, startStep: mStart + 2, durationSteps: 1 },
          { pitch: p3, startStep: mStart + 3, durationSteps: 1 },
        ],
        pitchesByBeat: [null, p1, p2, p3],
        approachDir: Math.sign(pNext - p3),
        localCost: cost,
      });
        }
      }
    }
    return selectBalancedFigures(out, 20);
  }

  // Case C: Full SP3 measure (`[pStart, p1, p2, p3] -> pNext`)
  if (!isCT(pStart)) return out;

  // Restrict candidate pool around [min(pStart, pNext) - 5 .. max(pStart, pNext) + 5] for blazing speed
  const loBound = Math.min(pStart, pNext) - 7;
  const hiBound = Math.max(pStart, pNext) + 7;
  const localScale = scalePitches.filter(p => p >= loBound && p <= hiBound);

  for (const p1 of localScale) {
    if (p1 === pStart) continue;
    if (forbiddenBeat2Pcs && forbiddenBeat2Pcs.has(mod12(p1))) continue;
    if (!isLegalMelodicStepOrLeap(pStart, p1, keyCtx, false)) continue;
    const p1CT = isCT(p1);
    const iv01 = analyzeInterval(pStart, p1, keyCtx);
    // If p1 is NCT, it MUST be approached by step from pStart (§6, §66, §68, §69 — all start with step from C1!)
    if (!p1CT && iv01.genericInterval !== 2) continue;

    for (const p2 of localScale) {
      if (p2 === p1) continue;
      if (!isLegalMelodicStepOrLeap(p1, p2, keyCtx, false)) continue;
      const p2CT = isCT(p2);

      // Quick prune if p1 is NCT: p2 must either be step (passing/neighbor) or 3rd (DNT/Cambiata)!
      const iv12 = analyzeInterval(p1, p2, keyCtx);
      if (!p1CT && iv12.genericInterval > 3) continue;
      // If p1 is CT and p2 is NCT, p2 must be approached by step from p1!
      if (p1CT && !p2CT && iv12.genericInterval !== 2) continue;

      for (const p3 of localScale) {
        if (p3 === p2 || p3 === pNext) continue;
        if (!isLegalMelodicStepOrLeap(p2, p3, keyCtx, false)) continue;
        if (!isLegalMelodicStepOrLeap(p3, pNext, keyCtx, false)) continue;
        const p3CT = isCT(p3);

        // §6 p. 6: Leading tone at end of penultimate bar cannot be a non-chord tone
        if (isPenult && !p3CT && keyCtx.hasLeadingTone && mod12(p3) === keyCtx.leadingTonePc) continue;
        // §8 Fn. 6: In V7, chord 7th at end of bar must resolve stepwise down!
        if (p3CT && chord.isSeventh && chord.seventhPc != null && mod12(p3) === chord.seventhPc) {
          const diff7 = pNext - p3;
          if (diff7 !== -1 && diff7 !== -2) continue;
        }

        const seq = [pStart, p1, p2, p3, pNext];
        const ctFlags = [true, p1CT, p2CT, p3CT, true];

        // §54/§56 Fn.36: Deprioritize unstepped chord 5th in lowest voice so root/3rd figures never get pushed out of slice, while keeping Fn.36 available!
        let bass5thPen = 0;
        if (isLowestVoice) {
          for (let k = 1; k <= 3; k++) {
            if (mod12(seq[k]) === chord.fifthPc) {
              if (Math.abs(seq[k] - seq[k - 1]) > 2 || Math.abs(seq[k + 1] - seq[k]) > 2) {
                bass5thPen += 28;
              }
            }
          }
        }

        if (!validateQuarterSubsequenceNcts(seq, ctFlags, keyCtx, isPenult)) continue;
        const contourPen = checkLocalContourClean(seq, keyCtx, isPenult, allowSoftLeaps);
        if (contourPen === null) continue;

        let cost = scoreQuarterContour(seq, ctFlags, vId, vocalRanges, keyCtx) + bass5thPen + contourPen;
        if (isPenult && keyCtx.hasLeadingTone && mod12(p3) === keyCtx.leadingTonePc && p3CT) {
          cost -= 25; // reward smooth leading tone arrival on beat 4 of penultimate bar!
        }
        cost += barlineLeapPenalty(p2, p3, pNext, chord, nextChord);
        cost += leadingToneResolutionPenalty(p3, pNext, chord, nextChord, keyCtx);
        cost += melodicMinorQuarterPenalty(seq, ctFlags, keyCtx);

        out.push({
          spans: [
            { pitch: pStart, startStep: mStart, durationSteps: 1 },
            { pitch: p1, startStep: mStart + 1, durationSteps: 1 },
            { pitch: p2, startStep: mStart + 2, durationSteps: 1 },
            { pitch: p3, startStep: mStart + 3, durationSteps: 1 },
          ],
          pitchesByBeat: [pStart, p1, p2, p3],
          approachDir: Math.sign(pNext - p3),
          localCost: cost,
        });
      }
    }
  }

  return selectBalancedFigures(out, 22);
}

/**
 * Keeps up to `perDirCap` best figures approaching `pNext` from below (`approachDir > 0`)
 * AND up to `perDirCap` best figures approaching `pNext` from above (`approachDir < 0`),
 * so outer-voice contrary-motion obligations (§44) are NEVER starved by unidirectional pruning!
 */
function selectBalancedFigures(figs, perDirCap = 22) {
  figs.sort((a, b) => a.localCost - b.localCost);
  const asc = [];
  const desc = [];
  for (const f of figs) {
    if (f.approachDir >= 0) {
      if (asc.length < perDirCap) asc.push(f);
    } else {
      if (desc.length < perDirCap) desc.push(f);
    }
    if (asc.length >= perDirCap && desc.length >= perDirCap) break;
  }
  const merged = [...asc, ...desc];
  merged.sort((a, b) => a.localCost - b.localCost);
  return merged;
}

/**
 * Verifies that EVERY non-chord tone inside `seq` (where `ctFlags[0] === true` and `ctFlags[last] === true`)
 * is explained by a legal Artinfuser NCT pattern:
 *  - Unidirectional stepwise passing tone(s) (§66)
 *  - Stepwise upper/lower neighbor (§66)
 *  - 4-note Double Neighbor Tone `C1 -> N1 -> N2 -> C1` (§68)
 *  - 4-note Nota Cambiata `C1 -> N1(step) -> N2(same-dir 3rd) -> C2(opp step)` (§69)
 */
function validateQuarterSubsequenceNcts(seq, ctFlags, keyCtx, isPenult) {
  void isPenult;
  const n = seq.length;
  const explained = ctFlags.slice(); // true = valid chord tone or explained NCT

  // Check 4-note DNT & Cambiata windows starting at `i` (where `i` and `i+3` are chord tones)
  for (let i = 0; i + 3 < n; i++) {
    if (!ctFlags[i] || !ctFlags[i + 3]) continue;
    if (explained[i + 1] && explained[i + 2]) continue;

    const c1 = seq[i];
    const n1 = seq[i + 1];
    const n2 = seq[i + 2];
    const c2 = seq[i + 3];
    const iv1 = analyzeInterval(c1, n1, keyCtx);
    const iv2 = analyzeInterval(n1, n2, keyCtx);
    const iv3 = analyzeInterval(n2, c2, keyCtx);

    // DNT (§68): C1 == C2, step -> opp 3rd -> opp step
    if (
      !ctFlags[i + 1] && !ctFlags[i + 2] &&
      c1 === c2 &&
      iv1.genericInterval === 2 &&
      iv2.genericInterval === 3 &&
      iv3.genericInterval === 2 &&
      Math.sign(iv1.semiSigned) !== Math.sign(iv2.semiSigned) &&
      Math.sign(iv2.semiSigned) !== Math.sign(iv3.semiSigned)
    ) {
      explained[i + 1] = true;
      explained[i + 2] = true;
      continue;
    }

    // Cambiata (§69): strictly CT -> NCT1 (step) -> NCT2 (same-dir 3rd) -> CT2 (opp step)!
    if (
      !ctFlags[i + 1] && !ctFlags[i + 2] &&
      iv1.genericInterval === 2 &&
      iv2.genericInterval === 3 &&
      iv3.genericInterval === 2 &&
      Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) &&
      Math.sign(iv3.semiSigned) === -Math.sign(iv2.semiSigned)
    ) {
      explained[i + 1] = true;
      explained[i + 2] = true;
    }
  }

  // Remaining `false` runs must be single neighbor or unidirectional passing run surrounded by chord tones (§66)
  let i = 1;
  while (i < n - 1) {
    if (explained[i]) { i++; continue; }
    let j = i;
    while (j + 1 < n - 1 && !explained[j + 1]) j++;

    if (!ctFlags[i - 1] || !ctFlags[j + 1]) return false;

    if (i === j) {
      const ivIn = analyzeInterval(seq[i - 1], seq[i], keyCtx);
      const ivOut = analyzeInterval(seq[i], seq[i + 1], keyCtx);
      if (ivIn.genericInterval !== 2 || ivOut.genericInterval !== 2) return false;
      const isPassing = Math.sign(ivIn.semiSigned) === Math.sign(ivOut.semiSigned);
      const isNeighbor = seq[i - 1] === seq[i + 1];
      if (!isPassing && !isNeighbor) return false;
      explained[i] = true;
    } else {
      // Multi-note passing run in ONE direction
      let dir = 0;
      for (let k = i; k <= j + 1; k++) {
        const iv = analyzeInterval(seq[k - 1], seq[k], keyCtx);
        if (iv.genericInterval !== 2) return false;
        const d = Math.sign(iv.semiSigned);
        if (dir === 0) dir = d;
        else if (d !== dir) return false;
      }
      for (let k = i; k <= j; k++) explained[k] = true;
    }
    i = j + 1;
  }

  return explained.every(Boolean);
}

/**
 * Enforces Artinfuser §25 & §28 inside a single-measure sequence:
 *  - No 2 unidirectional leaps in SP3 (§25)
 *  - 6th/8ve leaps must have immediate opposite movement (§25)
 *  - No exposed 3- or 4-note tritone contour (§28)
 */
function checkLocalContourClean(seq, keyCtx, isPenult = false, allowSoftLeaps = false) {
  const ivs = [];
  for (let i = 0; i < seq.length - 1; i++) {
    ivs.push(analyzeInterval(seq[i], seq[i + 1], keyCtx));
  }

  let softPen = 0;
  for (let i = 0; i < ivs.length; i++) {
    const iv = ivs[i];
    if (iv.genericInterval >= 3) {
      if (i + 1 < ivs.length && ivs[i + 1].genericInterval >= 3) {
        if (Math.sign(iv.semiSigned) === Math.sign(ivs[i + 1].semiSigned)) {
          const totalSpan = Math.abs(seq[i + 2] - seq[i]);
          if (!allowSoftLeaps || totalSpan >= 10 || totalSpan === 6) return null;
          softPen += 585; // §25 Y25_LEAPS (NEVER RED when totalSpan < 10 && !== 6)
        }
      }
      if (iv.genericInterval >= 6) {
        if (i + 1 < ivs.length && Math.sign(ivs[i + 1].semiSigned) !== -Math.sign(iv.semiSigned)) return null;
        if (i > 0 && Math.sign(ivs[i - 1].semiSigned) !== -Math.sign(iv.semiSigned)) return null;
        // A 6th/8ve leap cannot be compensated by another 5th/6th/8ve leap, nor started at the end of penultimate bar!
        if (i + 1 < ivs.length && ivs[i + 1].genericInterval >= 5) return null;
        if (isPenult && i >= ivs.length - 2) return null;
      }
    }
  }

  // §28 Check 3- and 4-note monotonic OR strict-extrema tritone spans inside `seq`:
  // Hard-reject strictly interior uncontinued tritones; allow boundary-touching ones (checked with full history in Stage 2) with small tiebreak cost!
  for (const w of [3, 4]) {
    for (let i = 0; i + w <= seq.length; i++) {
      if (Math.abs(seq[i + w - 1] - seq[i]) !== 6) continue;
      const dir = Math.sign(seq[i + w - 1] - seq[i]);
      const loTri = Math.min(seq[i], seq[i + w - 1]);
      const hiTri = Math.max(seq[i], seq[i + w - 1]);
      let mono = true;
      let strictExtrema = true;
      for (let k = i; k < i + w - 1; k++) {
        if (Math.sign(seq[k + 1] - seq[k]) !== dir) mono = false;
      }
      for (let k = i + 1; k < i + w - 1; k++) {
        if (seq[k] <= loTri || seq[k] >= hiTri) { strictExtrema = false; break; }
      }
      if (!mono && !strictExtrema) continue;
      const continuedBefore = i > 0 && Math.sign(seq[i] - seq[i - 1]) === dir && ivs[i - 1].genericInterval === 2 && !ivs[i - 1].isAugOrDim;
      const continuedAfter = (i + w < seq.length) && Math.sign(seq[i + w] - seq[i + w - 1]) === dir && ivs[i + w - 1].genericInterval === 2 && !ivs[i + w - 1].isAugOrDim;
      if (!continuedBefore && !continuedAfter) {
        const strictlyInterior = i > 0 && (i + w < seq.length);
        if (strictlyInterior) return null;
        softPen += 25;
      }
    }
  }

  return softPen;
}

function sp2LeapWeight(dist, vId) {
  if (dist <= 2) return 0;
  if (dist <= 4) return 10;
  if (dist === 5) return 22;
  if (dist === 7) return vId === 3 ? 22 : 34;
  if (dist <= 9) return 105; // 6th leap: rare in SP2!
  return vId === 3 ? 135 : 175; // octave leap: very rare!
}

function scoreQuarterContour(seq, ctFlags, vId, vocalRanges = VOCAL_RANGES, keyCtx = null) {
  let cost = 0;
  let leaps = 0;
  let reversals = 0;
  let prevMove = 0;
  let uniSteps = 0;
  let uniDir = 0;

  for (let i = 1; i < seq.length - 1; i++) {
    const rc = pitchRegisterCost(vId, seq[i], false, vocalRanges);
    // Keep soft register gradient scaled (* 0.45), but NEVER dilute G11_EXTREME boundary penalty (>= 245)!
    cost += rc >= 245 ? rc : (rc * 0.45);
  }

  // Detect authentic §69 Cambiata or §68 Double Neighbor Tone inside `seq` so we don't penalize classic idioms
  let idiomMask = 0;
  if (keyCtx) {
    for (let i = 0; i + 3 < seq.length; i++) {
      if (!ctFlags[i] || !ctFlags[i + 3] || ctFlags[i + 1] || ctFlags[i + 2]) continue;
      const iv1 = analyzeInterval(seq[i], seq[i + 1], keyCtx);
      const iv2 = analyzeInterval(seq[i + 1], seq[i + 2], keyCtx);
      const iv3 = analyzeInterval(seq[i + 2], seq[i + 3], keyCtx);
      if (iv1.genericInterval === 2 && iv2.genericInterval === 3 && iv3.genericInterval === 2) {
        const isDnt = seq[i] === seq[i + 3] && Math.sign(iv1.semiSigned) !== Math.sign(iv2.semiSigned) && Math.sign(iv2.semiSigned) !== Math.sign(iv3.semiSigned);
        const isCambiata = Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) && Math.sign(iv3.semiSigned) === -Math.sign(iv2.semiSigned);
        if (isDnt) cost += EAR.doubleNeighbor;
        else if (isCambiata && iv1.semiSigned > 0) cost += EAR.risingCambiata;
        if (isDnt || isCambiata) {
          idiomMask |= (1 << i) | (1 << (i + 1)) | (1 << (i + 2)) | (1 << (i + 3));
        }
      }
    }
  }

  for (let i = 0; i < seq.length - 1; i++) {
    const move = seq[i + 1] - seq[i];
    const dist = Math.abs(move);
    const inIdiom = (idiomMask & (1 << i)) !== 0;

    if (dist <= 2) {
      cost += 0;
      const d = Math.sign(move);
      if (d === uniDir) {
        uniSteps++;
        if (uniSteps >= 2) cost -= 9; // reward smooth 3–4 note singing scalar arches!
      } else {
        uniDir = d;
        uniSteps = 1;
      }
    } else {
      leaps++;
      uniSteps = 0;
      uniDir = 0;
      if (dist <= 4) cost += 12;
      else if (dist === 5) cost += 26;
      else if (dist === 7) cost += (vId === 3 ? 34 : 56); // 5th leap in SP3: keep lyrical & infrequent!
      else if (dist <= 9) cost += 140; // 6th leap in SP3: very rare!
      else cost += 200; // octave leap in SP3: avoid!

      // Jeppesen quarter-note laws for upper singing voices (gentle Stage 2a tie-breaker; full weight in musicality.js)
      if (!inIdiom && vId !== 3) {
        let jeppCost = 0;
        const strongIdx = seq.length === 5 ? (i === 0 || i === 2) : (i === 0);
        if (strongIdx && move >= 3) {
          jeppCost += move >= 5 ? 14 : 9;
        } else if (!strongIdx && move >= 5 && i + 2 < seq.length) {
          const nextStepDown = seq[i + 2] - seq[i + 1];
          if (nextStepDown >= 0 || nextStepDown < -2) jeppCost += 7;
        }
        if (prevMove > 0 && prevMove <= 2 && move >= 4) {
          jeppCost += 9; // ascending step-then-leap ("Schießen")
        }
        // Anti-classical arpeggio: discourage consecutive same-direction chord-tone leaps
        if (Math.abs(prevMove) >= 3 && Math.sign(prevMove) === Math.sign(move) && ctFlags[i] && ctFlags[i + 1]) {
          jeppCost += 12;
        }
        cost += Math.min(20, jeppCost);
      }

      // §25: 5th/6th/8ve leaps must have immediate opposite movement (or Exc. 1 for 5th)
      if (dist >= 7) {
        const oppBefore = prevMove !== 0 && Math.sign(prevMove) === -Math.sign(move);
        const oppAfterImm = (i + 2 < seq.length) && Math.sign(seq[i + 2] - seq[i + 1]) === -Math.sign(move);
        const oppAfterOne = (i + 3 < seq.length) && Math.sign(seq[i + 3] - seq[i + 2]) === -Math.sign(move);
        if (!oppAfterImm && !(oppBefore && oppAfterOne)) {
          cost += 580; // Y25_LEAPS
        } else if (i + 2 < seq.length && Math.abs(seq[i + 2] - seq[i + 1]) > 2) {
          cost += 55; // prefer stepwise opposite compensation
        }
      }
    }

    if (prevMove !== 0 && move !== 0 && Math.sign(move) !== Math.sign(prevMove)) {
      reversals++;
      // Reward immediate opposite stepwise compensation after a leap!
      if (Math.abs(prevMove) >= 5 && dist <= 2) cost -= 16;
    }
    prevMove = move;
  }

  // Prefer a clean chord tone on strong Beat 3 (index 2 in 5-note full-bar SP3 sequence)!
  if (ctFlags.length === 5 && !ctFlags[2]) {
    cost += 26;
  }

  // Penalize sawtooth / wiggly zig-zagging inside the measure (`E D E D` or 3+ direction changes in 4 steps!)
  if (idiomMask === 0) {
    if (reversals >= 3) cost += 62;
    else if (reversals === 2 && leaps === 0) cost += 26;
  }

  for (let i = 0; i + 3 < seq.length; i++) {
    if (seq[i] === seq[i + 2] && seq[i + 1] === seq[i + 3] && seq[i] !== seq[i + 1] && (idiomMask & (1 << i)) === 0) {
      cost += 260; // strong anti-oscillation (A B A B -> G32_MOTIF_SP3)!
    }
  }

  for (let i = 0; i + 2 < seq.length - 1; i++) {
    const step = Math.abs(seq[i + 1] - seq[i]);
    if (seq[i] === seq[i + 2] && step >= 1 && step <= 2 && (idiomMask & (1 << i)) === 0) {
      cost += 18 + (!ctFlags[i + 1] && seq[i + 1] > seq[i] ? EAR.upperNeighbor : 0);
    }
  }
  if (seq.length === 5) {
    const direction = Math.sign(seq[1] - seq[0]);
    if (direction !== 0 && [1, 2, 3].every(i => {
      const step = (seq[i] - seq[i - 1]) * direction;
      return step >= 1 && step <= 2;
    })) cost -= 14;
  }

  if (leaps >= 3) cost += 48;
  // Reward genuine passing / cambiata / DNT melodic motion
  if (ctFlags.some(f => !f)) cost -= 6;
  return cost;
}

/**
 * Emergency fallback figure generator for Tier-2 best-effort mode (NEVER returns empty!).
 */
export function generateEmergencyFallbackFigures(options) {
  const qPerBar = quartersPerMeasure(options.meter);
  return addBeatMasks(generateFallbackFigures({ ...options, qPerBar }), options.m, options.chord, qPerBar);
}

function generateFallbackFigures({ vId, role, m, measures, chord, pStart, pNext, entryStep, keyCtx, qPerBar = 4, vocalRanges = VOCAL_RANGES }) {
  const mStart = m * qPerBar;
  if (m === measures - 1) {
    return [{ spans: [{ pitch: pStart, startStep: mStart, durationSteps: qPerBar }], pitchesByBeat: Array(qPerBar).fill(pStart), approachDir: 0, localCost: 500 }];
  }
  if (entryStep >= mStart + qPerBar) {
    return [{ spans: [], pitchesByBeat: Array(qPerBar).fill(null), approachDir: 0, localCost: 0 }];
  }
  const scale = getAllScalePitchesInRange(vId, keyCtx, vocalRanges);
  const ct = scale.filter(p => chord.pcsSet.has(mod12(p)));
  const pool = ct.length > 0 ? ct : scale;
  const pickNear = (ref, avoid) => {
    const sorted = [...pool].sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref));
    return sorted.find(p => p !== avoid) ?? sorted[0] ?? ref;
  };
  const base = pStart ?? pickNear(pNext ?? 60, pNext);

  if (qPerBar === 3 && (role === 'sp2' || role === 'sp3')) {
    const p1 = pickNear(Math.round(base * 0.67 + pNext * 0.33), base);
    const p2 = pickNear(Math.round(base * 0.33 + pNext * 0.67), p1);
    if (entryStep === mStart + 2) {
      return [{ spans: [{ pitch: p2, startStep: mStart + 2, durationSteps: 1 }], pitchesByBeat: [null, null, p2], approachDir: Math.sign(pNext - p2), localCost: 900 }];
    }
    if (entryStep === mStart + 1) {
      return [{ spans: [{ pitch: p1, startStep: mStart + 1, durationSteps: 1 }, { pitch: p2, startStep: mStart + 2, durationSteps: 1 }], pitchesByBeat: [null, p1, p2], approachDir: Math.sign(pNext - p2), localCost: 900 }];
    }
    return [{
      spans: [{ pitch: base, startStep: mStart, durationSteps: 1 }, { pitch: p1, startStep: mStart + 1, durationSteps: 1 }, { pitch: p2, startStep: mStart + 2, durationSteps: 1 }],
      pitchesByBeat: [base, p1, p2], approachDir: Math.sign(pNext - p2), localCost: 900,
    }];
  }

  if (role === 'sp2') {
    if (entryStep === mStart + 2) {
      const p2 = pickNear(pNext, pNext);
      return [{ spans: [{ pitch: p2, startStep: mStart + 2, durationSteps: 2 }], pitchesByBeat: [null, null, p2, p2], approachDir: Math.sign(pNext - p2), localCost: 900 }];
    }
    const p2 = pickNear(Math.round((base + pNext) / 2), base);
    return [{
      spans: [{ pitch: base, startStep: mStart, durationSteps: 2 }, { pitch: p2, startStep: mStart + 2, durationSteps: 2 }],
      pitchesByBeat: [base, base, p2, p2],
      approachDir: Math.sign(pNext - p2),
      localCost: 900,
    }];
  }

  // SP3 fallback: smooth stepwise/chord interpolation
  const p1 = pickNear(Math.round(base * 0.75 + pNext * 0.25), base);
  const p2 = pickNear(Math.round(base * 0.5 + pNext * 0.5), p1);
  const p3 = pickNear(Math.round(base * 0.25 + pNext * 0.75), p2);
  if (entryStep === mStart + 3) {
    return [{ spans: [{ pitch: p3, startStep: mStart + 3, durationSteps: 1 }], pitchesByBeat: [null, null, null, p3], approachDir: Math.sign(pNext - p3), localCost: 900 }];
  }
  if (entryStep === mStart + 1) {
    return [{
      spans: [{ pitch: p1, startStep: mStart + 1, durationSteps: 1 }, { pitch: p2, startStep: mStart + 2, durationSteps: 1 }, { pitch: p3, startStep: mStart + 3, durationSteps: 1 }],
      pitchesByBeat: [null, p1, p2, p3],
      approachDir: Math.sign(pNext - p3),
      localCost: 900,
    }];
  }
  return [{
    spans: [
      { pitch: base, startStep: mStart, durationSteps: 1 },
      { pitch: p1, startStep: mStart + 1, durationSteps: 1 },
      { pitch: p2, startStep: mStart + 2, durationSteps: 1 },
      { pitch: p3, startStep: mStart + 3, durationSteps: 1 },
    ],
    pitchesByBeat: [base, p1, p2, p3],
    approachDir: Math.sign(pNext - p3),
    localCost: 900,
  }];
}

function barlineLeapPenalty(prevPrev, prev, next, chord, nextChord, isLowestVoice = false) {
  const dist = Math.abs(next - prev);
  if (dist <= 2) return 0;
  const bigLeapExtra = dist >= 7 ? 75 : (dist >= 5 ? 28 : 0);
  if (harmonicLeapException(chord, nextChord)) return 4 + bigLeapExtra;
  if (prevPrev == null) return (dist >= 6 ? 32 : 4) + bigLeapExtra; // G26_OPEN_LEAP (5th+ green; 3rd/4th allowed)
  if (Math.sign(prev - prevPrev) === -Math.sign(next - prev)) return 6 + bigLeapExtra; // prepared opposite (§26 exc 1)
  return (!isLowestVoice && dist >= 7) ? (320 + bigLeapExtra) : (36 + bigLeapExtra); // Y26_BAR_LEAP.large vs .small (GREEN)
}

function leadingToneResolutionPenalty(lastInBar, nextBeat1, chord, nextChord, keyCtx) {
  const activeLt = chord?.usesFictaLeadingTone
    ? keyCtx.fictaRaised7Pc
    : (keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null);
  if (activeLt == null) return 0;
  if (mod12(lastInBar) !== activeLt) return 0;
  if (!chord || !nextChord || chord === nextChord) return 0;
  if ((chord.rootDeg === 4 || chord.rootDeg === 6 || chord.rootDeg === 2) && nextChord.rootDeg === 0) {
    if (nextBeat1 - lastInBar === 1 && mod12(nextBeat1) === keyCtx.root) return -16;
    return 620;
  }
  return 0;
}

function melodicMinorLocalPenalty(p0, p2, pNext, p2IsChord, keyCtx) {
  if (!keyCtx.isMinor) return 0;
  let c = 0;
  const pc0 = mod12(p0);
  const pc2 = mod12(p2);
  const pcN = mod12(pNext);
  // §35A/B: VI# as chord tone must be entered & left by ascending step; VII♮ as chord tone by descending step!
  if (pc0 === keyCtx.raised6Pc && (p2 - p0 <= 0 || p2 - p0 > 2)) c += 590;
  if (pc0 === keyCtx.natural7Pc && (p2 - p0 >= 0 || p2 - p0 < -2)) c += 590;
  if (p2IsChord && pc2 === keyCtx.raised6Pc && (pNext - p2 <= 0 || pNext - p2 > 2 || p2 - p0 <= 0 || p2 - p0 > 2)) c += 590;
  if (p2IsChord && pc2 === keyCtx.natural7Pc && (pNext - p2 >= 0 || pNext - p2 < -2 || p2 - p0 >= 0 || p2 - p0 < -2)) c += 590;
  if (pcN === keyCtx.raised6Pc && (pNext - p2 <= 0 || pNext - p2 > 2)) c += 590;
  if (pcN === keyCtx.natural7Pc && (pNext - p2 >= 0 || pNext - p2 < -2)) c += 590;
  // §36A Altered & unaltered in close proximity
  if ((pc0 === keyCtx.natural6Pc && pcN === keyCtx.raised6Pc) || (pc0 === keyCtx.raised6Pc && pcN === keyCtx.natural6Pc)) c += 590;
  if ((pc0 === keyCtx.natural7Pc && pcN === keyCtx.raised7Pc) || (pc0 === keyCtx.raised7Pc && pcN === keyCtx.natural7Pc)) c += 590;
  return c;
}

function melodicMinorQuarterPenalty(seq, ctFlags, keyCtx) {
  if (!keyCtx.isMinor) return 0;
  let c = 0;
  const n = seq.length;
  for (let i = 0; i < n; i++) {
    if (!ctFlags[i]) continue;
    const pc = mod12(seq[i]);
    if (pc === keyCtx.raised6Pc) {
      const badPrev = i > 0 && (seq[i] - seq[i - 1] <= 0 || seq[i] - seq[i - 1] > 2);
      const badNext = i + 1 < n && (seq[i + 1] - seq[i] <= 0 || seq[i + 1] - seq[i] > 2);
      if (badPrev || badNext) c += 590;
    } else if (pc === keyCtx.natural7Pc) {
      const badPrev = i > 0 && (seq[i] - seq[i - 1] >= 0 || seq[i] - seq[i - 1] < -2);
      const badNext = i + 1 < n && (seq[i + 1] - seq[i] >= 0 || seq[i + 1] - seq[i] < -2);
      if (badPrev || badNext) c += 590;
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < Math.min(n, i + 3); j++) {
      const a = mod12(seq[i]);
      const b = mod12(seq[j]);
      if ((a === keyCtx.natural6Pc && b === keyCtx.raised6Pc) || (a === keyCtx.raised6Pc && b === keyCtx.natural6Pc)) c += 590;
      if ((a === keyCtx.natural7Pc && b === keyCtx.raised7Pc) || (a === keyCtx.raised7Pc && b === keyCtx.natural7Pc)) c += 590;
    }
  }
  return c;
}
