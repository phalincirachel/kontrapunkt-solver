/**
 * Non-Chord Tone (NCT) & Harmony Inference Helper for the Artinfuser Validator (§5, §6, §8, §57, §61-71)
 * Pure read-only analysis — never mutates solver rules or relaxes red prohibitions.
 */
import { CONSONANT_MOD12_WITH_BASS } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure } from '../theory/meter.js';
import { mod12, getIntervalLookup } from '../theory/key.js';

/**
 * Checks whether a classified NoteSpan acts as a chord tone AT a specific quarter-note `step`.
 * Crucial for Species 4 tied suspensions: during the preparation half (`step < susStep`),
 * the note IS a chord tone of the preparing harmony; it only becomes a non-chord tone at `step >= susStep`!
 */
export function isChordToneAtStep(nctInfo, step) {
  if (!nctInfo) return false;
  if (nctInfo.type === 'chord') return true;
  if (nctInfo.type === 'suspension' && nctInfo.isDissonantSuspension) {
    return step < nctInfo.susStep;
  }
  return false;
}

/**
 * Checks whether `pitch` is a chord tone of `harmony.chord`.
 */
export function isChordTonePitch(pitch, harmony) {
  if (!harmony || !harmony.chord || pitch == null) return false;
  const pc = mod12(pitch);
  if (harmony.chord.pcsSet.has(pc)) return true;
  if (harmony.chord.seventhPc != null && pc === harmony.chord.seventhPc) return true;
  return false;
}

export function isFloridRole(role) {
  return role === 'sp5' || role === 'melody';
}

/**
 * Infers a measure-by-measure harmony sequence for a piece if `piece.harmonies` is empty.
 * Used when validating raw/external scores without pre-attached harmonic labels.
 */
export function ensurePieceHarmonies(piece) {
  if (piece.harmonies && piece.harmonies.length > 0) {
    return piece.harmonyAtStep;
  }

  const { measures, keyCtx, activeVoiceIds, voices } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(piece.meter, quarter);
  const inferred = [];
  for (let m = 0; m < measures; m++) {
    const startStep = m * barSteps;
    const endStep = startStep + barSteps;
    let bestChord = keyCtx.chords[0];
    let bestScore = -Infinity;

    for (const chord of keyCtx.chords) {
      let s = 0;
      if ((m === 0 || m === measures - 1) && chord.rootDeg === 0 && chord.inversion === 0) s += 50;
      if (m === measures - 2 && (chord.rootDeg === 4 || (chord.rootDeg === 6 && chord.inversion === 1))) s += 30;

      // Score downbeat + whole-measure pitch coverage
      const downbeatNotes = [];
      for (const vId of activeVoiceIds) {
        const st = voices[vId].atStep[startStep];
        if (st) downbeatNotes.push({ vId, pitch: st.pitch, isTied: st.isTiedAcrossBar });
      }
      downbeatNotes.sort((a, b) => a.pitch - b.pitch);
      if (downbeatNotes.length > 0 && !downbeatNotes[0].isTied) {
        if (mod12(downbeatNotes[0].pitch) === chord.bassPc) s += 40;
        else s -= 40;
      }

      for (let step = startStep; step < endStep; step++) {
        const w = step === startStep ? 12 : (step === startStep + 2 * quarter ? 6 : 3 / quarter);
        for (const vId of activeVoiceIds) {
          const st = voices[vId].atStep[step];
          if (!st) continue;
          if (chord.pcsSet.has(mod12(st.pitch))) s += w;
          else s -= w * 0.5;
        }
      }

      if (s > bestScore) {
        bestScore = s;
        bestChord = chord;
      }
    }

    inferred.push({ index: m, startStep, endStep, chord: bestChord });
  }

  const harmonyAtStep = new Array(measures * barSteps).fill(null);
  for (const h of inferred) {
    for (let s = h.startStep; s < h.endStep; s++) harmonyAtStep[s] = h;
  }
  return harmonyAtStep;
}

/**
 * Classifies every NoteSpan of every active voice into Artinfuser harmonic/non-harmonic categories (§6, §61-71).
 * Returns Map<voiceId, Array<SpanAnalysis>> aligned with `voice.notes`.
 *
 * Categories:
 *  - 'chord': Chord tone throughout its sounding harmony (or chord tone on onset & tied into chord tone)
 *  - 'suspension': Tied from previous harmony's chord tone onto beat 1 of new harmony where it is non-chord,
 *                  resolving stepwise to a chord tone on beat 2/3 (§61-64)
 *  - 'passing': Upbeat stepwise unidirectional passing tone (single or double passing run) between chord tones (§66)
 *  - 'neighbor': Upbeat stepwise upper/lower neighbor returning to the same chord tone (§66)
 *  - 'dnt': Part of a valid 4-note Double Neighbor Tone figure C1 -> N1 -> N2 -> C1 (§68)
 *  - 'cambiata': Non-chord tone inside a valid 4-note Nota Cambiata figure (§69)
 *  - 'pdd': Passing Downbeat Dissonance (§70, yellow / restricted)
 *  - 'anticipation': Cadential anticipation before final tonic (§31, yellow)
 *  - 'invalid_nct': Unjustified non-chord tone (RED violation!)
 */
// The search changes one voice at a time and never edits a voice in place. What is known about the
// others therefore stays true as long as the voice and the harmonies are the same objects.
const KNOWN_VOICES = new WeakMap();

/** What was already found out about this voice under these harmonies, for one starting step. */
export function knownVoice(piece, harmonyAtStep, voiceId, fromStep) {
  const track = piece.voices[voiceId];
  let known = KNOWN_VOICES.get(track);
  if (known?.harmonyAtStep !== harmonyAtStep || known.keyCtx !== piece.keyCtx || known.measures !== piece.measures || known.meter !== piece.meter) {
    known = { harmonyAtStep, keyCtx: piece.keyCtx, measures: piece.measures, meter: piece.meter, whole: null, passage: null };
    KNOWN_VOICES.set(track, known);
  }
  const slot = fromStep > 0 ? 'passage' : 'whole';
  if (known[slot]?.fromStep !== fromStep) known[slot] = { fromStep, labels: null, line: null, pairs: null };
  return known[slot];
}

export function classifyAllVoiceNotes(piece, harmonyAtStep, { allowPotentialPreparation = false, fromStep = 0 } = {}) {
  const { voices, activeVoiceIds, keyCtx, measures } = piece;
  const ivLookup = getIntervalLookup(keyCtx);
  const quarter = piece.stepsPerQuarter ?? 1;
  const half = 2 * quarter;
  const qPerBar = quartersPerMeasure(piece.meter);
  const barSteps = qPerBar * quarter;
  const isThreeFour = qPerBar === 3;
  const result = new Map();
  const scene = { piece, harmonyAtStep, allowPotentialPreparation, voices, activeVoiceIds, keyCtx, measures, ivLookup, quarter, half, qPerBar, barSteps, isThreeFour, result };

  for (const vId of activeVoiceIds) {
    const track = voices[vId];
    const florid = isFloridRole(track.role);
    // Labels of a florid voice also depend on the other voices.
    const known = florid ? null : knownVoice(piece, harmonyAtStep, vId, fromStep);
    if (known?.labels) {
      result.set(vId, known.labels);
      continue;
    }
    const notes = track.notes;
    const labels = new Array(notes.length).fill(null);
    if (known) known.labels = labels;
    // Notes that end before `fromStep` stay without a label.
    let first = 0;
    while (first < notes.length && notes[first].endStep <= fromStep) first++;

    classifyChordTones(scene, track, notes, labels, first, florid);

    classifyFigures(scene, track, notes, labels, first, florid);

    classifySteps(scene, track, notes, labels, first);

    result.set(vId, labels);
  }

  allowAccentedSteps(scene);

  return result;
}

/** Pass 1: chord tones, and ties that become suspensions on a new harmony (§61-64) */
function classifyChordTones(scene, track, notes, labels, first, florid) {
  const { harmonyAtStep, piece, quarter, barSteps, isThreeFour, allowPotentialPreparation, ivLookup, keyCtx } = scene;
  // Helper: is notes[i] a chord tone at the end of its span (important for ties across harmonies)?
  const isChordAtStep = (pitch, step) => {
    const h = harmonyAtStep[step];
    return isChordTonePitch(pitch, h);
  };

  // Pass 1: Identify chord tones AND ties that become suspensions on a new harmony (§61-64)
  for (let i = first; i < notes.length; i++) {
    if (florid) {
      classifyFloridSuspension(piece, track, i, labels, harmonyAtStep, quarter, barSteps, isThreeFour, allowPotentialPreparation, ivLookup);
      continue;
    }
    const sp = notes[i];
    const hOnset = harmonyAtStep[sp.startStep];
    const chordAtStart = isChordTonePitch(sp.pitch, hOnset);

    if (!sp.crossesBarline) {
      // Check if harmony changes mid-measure (e.g. split penultimate measure §57)
      let dissonantTailHarmony = null;
      for (let s = sp.startStep + 1; s < sp.endStep; s++) {
        const hs = harmonyAtStep[s];
        if (hs !== hOnset && !isChordTonePitch(sp.pitch, hs)) {
          dissonantTailHarmony = { step: s, harmony: hs };
          break;
        }
      }
      if (chordAtStart && !dissonantTailHarmony) {
        labels[i] = { type: 'chord', isDissonantSuspension: false };
        continue;
      }
      if (chordAtStart && dissonantTailHarmony) {
        // Short suspension across mid-measure chord change (§63: max quarter note in 4/4)
        const susDur = sp.endStep - dissonantTailHarmony.step;
        const prepDur = dissonantTailHarmony.step - sp.startStep;
        if (i + 1 < notes.length && susDur <= quarter && prepDur >= susDur) {
          const nextSp = notes[i + 1];
          const iv = ivLookup(sp.pitch, nextSp.pitch);
          const nextIsChord = isChordAtStep(nextSp.pitch, nextSp.startStep);
          const validDown = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim;
          const validUp = iv.genericInterval === 2 && iv.semiSigned === 1 && keyCtx.hasLeadingTone && mod12(sp.pitch) === keyCtx.leadingTonePc && mod12(nextSp.pitch) === keyCtx.root;
          if (nextIsChord && (validDown || validUp)) {
            labels[i] = {
              type: 'suspension',
              isDissonantSuspension: true,
              susStep: dissonantTailHarmony.step,
              resSpanIndex: i + 1,
              prepDur,
              susDur,
            };
            continue;
          }
        }
      }
    } else {
      // Crosses barline (Species 4 syncopation or SP2 penultimate suspension)!
      const startMeas = Math.floor(sp.startStep / barSteps);
      const endMeas = Math.floor((sp.endStep - 1) / barSteps);
      const tiedTwoBars = (endMeas - startMeas) >= 2;
      const barStep = (startMeas + 1) * barSteps;
      const hNew = harmonyAtStep[barStep];
      const chordInNew = isChordTonePitch(sp.pitch, hNew);
      const prepDur = barStep - sp.startStep;
      const susDur = sp.endStep - barStep;

      if (chordAtStart && chordInNew) {
        // Consonant syncopation (chord tone in both measures!)
        labels[i] = {
          type: 'chord',
          isConsonantSyncopation: true,
          syncStep: barStep,
          tiedTwoBars,
        };
        continue;
      }

      if (chordAtStart && !chordInNew && i + 1 < notes.length) {
        // Candidate dissonant suspension at `barStep` (§61-64)
        const resSp = notes[i + 1];
        const resStep = resSp.startStep;
        const resMeas = Math.floor(resStep / barSteps);
        const susMeas = Math.floor(barStep / barSteps);
        const iv = ivLookup(sp.pitch, resSp.pitch);
        const resIsChord = isChordAtStep(resSp.pitch, resStep);

        const validDown = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim;
        const validUp = iv.genericInterval === 2 && iv.semiSigned === 1 && keyCtx.hasLeadingTone
          && mod12(sp.pitch) === keyCtx.leadingTonePc && mod12(resSp.pitch) === keyCtx.root;

        const resSameHarmony = harmonyAtStep[resStep] === hNew;
        const validLengths = !tiedTwoBars && prepDur >= susDur && resSp.durationSteps >= quarter && resMeas === susMeas && resSameHarmony;
        if (resIsChord && (validDown || validUp) && validLengths) {
          labels[i] = {
            type: 'suspension',
            isDissonantSuspension: true,
            susStep: barStep,
            resSpanIndex: i + 1,
            resPitch: resSp.pitch,
            prepDur,
            susDur,
            resolvesUp: validUp,
            tiedTwoBars,
          };
          continue;
        }
      }
    }
  }
}

/** Pass 2: 4-note figures - double neighbor tones (§68) & nota cambiata (§69) */
function classifyFigures(scene, track, notes, labels, first, florid) {
  const { harmonyAtStep, quarter, ivLookup, barSteps } = scene;
  // Pass 2: 4-note figures — Double Neighbor Tones (§68) & Nota Cambiata (§69)
  for (let i = first; i + 3 < notes.length; i++) {
    const c1 = notes[i];
    const n1 = notes[i + 1];
    const n2 = notes[i + 2];
    const c2 = notes[i + 3];

    if (track.role === 'melody' && (c1.endStep !== n1.startStep || n1.endStep !== n2.startStep || n2.endStep !== c2.startStep)) continue;

    if (labels[i]?.type !== 'chord') continue;
    if (labels[i + 3]?.type !== 'chord') continue;

    // Both inner notes must be quarter notes on upbeats (not on harmony downbeat) and <= outer chord tones (§68, §69)
    const n1OnDownbeat = n1.startStep === harmonyAtStep[n1.startStep]?.startStep;
    const n2OnDownbeat = n2.startStep === harmonyAtStep[n2.startStep]?.startStep;
    const unusualFigureLengths = n1.durationSteps > Math.min(quarter, c1.durationSteps, c2.durationSteps)
      || n2.durationSteps > Math.min(quarter, c1.durationSteps, c2.durationSteps)
      || c1.durationSteps < quarter || c2.durationSteps < quarter;
    if (!florid && (n1.durationSteps !== quarter || n2.durationSteps !== quarter || unusualFigureLengths)) continue;
    if (n1OnDownbeat || (n2OnDownbeat && !(florid && labels[i + 2]?.type === 'chord'))) continue;

    const iv1 = ivLookup(c1.pitch, n1.pitch);
    const iv2 = ivLookup(n1.pitch, n2.pitch);
    const iv3 = ivLookup(n2.pitch, c2.pitch);
    if (iv1.isAugOrDim || iv2.isAugOrDim || iv3.isAugOrDim) continue;

    // §68 Double Neighbor Tones: C1 == C2, step -> opposite 3rd -> step back to C1
    if (
      !labels[i + 1] && !labels[i + 2] &&
      c1.pitch === c2.pitch &&
      iv1.genericInterval === 2 &&
      iv2.genericInterval === 3 &&
      iv3.genericInterval === 2 &&
      Math.sign(iv1.semiSigned) !== Math.sign(iv2.semiSigned) &&
      Math.sign(iv2.semiSigned) !== Math.sign(iv3.semiSigned)
    ) {
      labels[i + 1] = { type: 'dnt', role: 'n1', anchorPitch: c1.pitch, ...(florid && unusualFigureLengths ? { unusualFigureLengths } : {}) };
      labels[i + 2] = { type: 'dnt', role: 'n2', anchorPitch: c1.pitch };
      continue;
    }

    // §69 Nota Cambiata: 4 consecutive notes (CT, NCT1, NCT2, CT2): step -> 3rd in SAME direction -> opposite step!
    // Both interior notes N1 and N2 must be non-chord tones per §69 (prevents illegal leap from a single NCT onto a chord tone!).
    if (
      !labels[i + 1] && !labels[i + 2] &&
      iv1.genericInterval === 2 &&
      iv2.genericInterval === 3 &&
      iv3.genericInterval === 2 &&
      Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) &&
      Math.sign(iv3.semiSigned) === -Math.sign(iv2.semiSigned)
    ) {
      labels[i + 1] = { type: 'cambiata', role: 'n1', ...(florid && unusualFigureLengths ? { unusualFigureLengths } : {}) };
      labels[i + 2] = { type: 'cambiata', role: 'n2' };
      continue;
    }

    // §69 The cambiata of Renaissance polyphony, whose third note is a chord tone: a light, short dissonance
    // is left by a third in its own direction, and the line turns back by step.
    if (
      florid && !labels[i + 1] && labels[i + 2]?.type === 'chord' && n1.startStep % barSteps !== 0 &&
      n1.durationSteps <= Math.min(quarter, c1.durationSteps, n2.durationSteps) &&
      iv1.genericInterval === 2 &&
      iv2.genericInterval === 3 &&
      iv3.genericInterval === 2 &&
      Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) &&
      Math.sign(iv3.semiSigned) === -Math.sign(iv2.semiSigned)
    ) labels[i + 1] = { type: 'cambiata', role: 'n1' };
  }
}

/** Pass 3: passing tones (single & multiple unidirectional, §66), neighbor tones (§66), PDD (§70), anticipation (§31) */
function classifySteps(scene, track, notes, labels, first) {
  const { harmonyAtStep, ivLookup, half, barSteps, measures, quarter } = scene;
  // Pass 3: Passing tones (single & multiple unidirectional, §66), Neighbor tones (§66), PDD (§70), Anticipation (§31)
  let i = first;
  while (i < notes.length) {
    if (labels[i]) {
      i++;
      continue;
    }

    // Find contiguous run of unlabeled notes [i .. j] surrounded by labeled chord/resolved notes at i-1 and j+1
    let j = i;
    while (j + 1 < notes.length && !labels[j + 1] && (track.role !== 'melody' || notes[j].endStep === notes[j + 1].startStep)) j++;

    const prevIdx = i - 1;
    const nextIdx = j + 1;
    const hasValidEnds = prevIdx >= 0 && nextIdx < notes.length
      && (track.role !== 'melody' || (notes[prevIdx].endStep === notes[i].startStep && notes[j].endStep === notes[nextIdx].startStep))
      && (labels[prevIdx]?.type === 'chord' || labels[prevIdx]?.type === 'suspension')
      && (labels[nextIdx]?.type === 'chord' || labels[nextIdx]?.type === 'suspension');

    if (hasValidEnds && i === j) {
      // Single non-chord tone at `i`
      const prev = notes[prevIdx];
      const curr = notes[i];
      const next = notes[nextIdx];
      const hCurr = harmonyAtStep[curr.startStep];
      const onHarmonyBeat1 = hCurr && curr.startStep === hCurr.startStep;
      const ivIn = ivLookup(prev.pitch, curr.pitch);
      const ivOut = ivLookup(curr.pitch, next.pitch);
      const stepwiseBoth = ivIn.genericInterval === 2 && ivOut.genericInterval === 2 && !ivIn.isAugOrDim && !ivOut.isAugOrDim;

      if (!onHarmonyBeat1 && curr.durationSteps <= prev.durationSteps && curr.durationSteps <= half && stepwiseBoth) {
        if (Math.sign(ivIn.semiSigned) === Math.sign(ivOut.semiSigned)) {
          labels[i] = { type: 'passing' };
          i = j + 1;
          continue;
        }
        if (prev.pitch === next.pitch) {
          labels[i] = { type: 'neighbor' };
          i = j + 1;
          continue;
        }
      }

      // §70 Passing Downbeat Dissonance (PDD)
      if (
        onHarmonyBeat1 &&
        curr.durationSteps <= half &&
        curr.durationSteps <= next.durationSteps &&
        Math.floor(curr.startStep / barSteps) === Math.floor(next.startStep / barSteps) &&
        stepwiseBoth &&
        Math.sign(ivIn.semiSigned) === Math.sign(ivOut.semiSigned)
      ) {
        const hPrev = harmonyAtStep[prev.startStep];
        const sameHarmonyRoot = hPrev && hCurr && hPrev.chord.rootPc === hCurr.chord.rootPc;
        const ascendingWholeTone = ivIn.semiSigned > 1 && !sameHarmonyRoot;
        labels[i] = { type: 'pdd', illegalAscendingPdd: ascendingWholeTone };
        i = j + 1;
        continue;
      }

      // §31 Cadential Anticipation (between penultimate and last measure)
      const lastBarStart = (measures - 1) * barSteps;
      if (
        !onHarmonyBeat1 &&
        curr.endStep === lastBarStart &&
        next.startStep === lastBarStart &&
        curr.pitch === next.pitch &&
        curr.durationSteps <= half &&
        curr.durationSteps <= prev.durationSteps
      ) {
        labels[i] = { type: 'anticipation' };
        i = j + 1;
        continue;
      }

      // Fixed vocal melody interior syllabic anticipation (short upbeat pitch matching following chord tone)
      if (
        track.role === 'melody' &&
        !onHarmonyBeat1 &&
        curr.endStep === next.startStep &&
        curr.pitch === next.pitch &&
        curr.durationSteps <= quarter &&
        curr.durationSteps <= prev.durationSteps &&
        labels[nextIdx]?.type === 'chord'
      ) {
        labels[i] = { type: 'anticipation', interiorMelody: true };
        i = j + 1;
        continue;
      }
    } else if (hasValidEnds && j > i) {
      // Fixed vocal melody syllabically re-articulated stepwise passing/neighbor tone across barline (e.g. D5:Q. C5:E | C5:E Bb4:E)
      if (
        track.role === 'melody' &&
        j === i + 1 &&
        notes[i].pitch === notes[j].pitch &&
        notes[i].durationSteps <= quarter &&
        notes[j].durationSteps <= quarter
      ) {
        const ivIn = ivLookup(notes[prevIdx].pitch, notes[i].pitch);
        const ivOut = ivLookup(notes[j].pitch, notes[nextIdx].pitch);
        const stepwise = ivIn.genericInterval === 2 && ivOut.genericInterval === 2 && !ivIn.isAugOrDim && !ivOut.isAugOrDim;
        if (stepwise && (Math.sign(ivIn.semiSigned) === Math.sign(ivOut.semiSigned) || notes[prevIdx].pitch === notes[nextIdx].pitch)) {
          labels[i] = { type: 'passing', rearticulatedMelody: true };
          labels[j] = { type: 'passing', rearticulatedMelody: true };
          i = j + 1;
          continue;
        }
      }
      // Multiple consecutive passing tones in ONE direction (§66: "Multiple passing tones can go one after the other if melody direction does not change")
      let allUpbeatSteps = true;
      let dir = 0;
      for (let k = i; k <= j; k++) {
        const sp = notes[k];
        const h = harmonyAtStep[sp.startStep];
        if ((h && sp.startStep === h.startStep) || sp.durationSteps > half || sp.durationSteps > notes[k - 1].durationSteps) {
          allUpbeatSteps = false;
          break;
        }
      }
      if (allUpbeatSteps) {
        for (let k = i; k <= j + 1; k++) {
          const iv = ivLookup(notes[k - 1].pitch, notes[k].pitch);
          if (iv.genericInterval !== 2 || iv.isAugOrDim) {
            allUpbeatSteps = false;
            break;
          }
          const sgn = Math.sign(iv.semiSigned);
          if (dir === 0) dir = sgn;
          else if (sgn !== dir) {
            allUpbeatSteps = false;
            break;
          }
        }
      }
      if (allUpbeatSteps) {
        for (let k = i; k <= j; k++) labels[k] = { type: 'passing', multi: true };
        i = j + 1;
        continue;
      }
    }

    // Remaining unlabeled notes in [i..j] are unjustified NCTs (RED!)
    for (let k = i; k <= j; k++) {
      labels[k] = { type: 'invalid_nct' };
    }
    i = j + 1;
  }
}

/** §66 Exceptions that depend on the other voices' suspensions */
function allowAccentedSteps(scene) {
  const { activeVoiceIds, voices, result, harmonyAtStep, ivLookup } = scene;
  // §66 exceptions depend on the other voices' analyzed suspensions.
  for (const id of activeVoiceIds) {
    const track = voices[id];
    if (!isFloridRole(track.role)) continue;
    const labels = result.get(id);
    for (let i = 1; i < track.notes.length - 1; i++) {
      if (labels[i]?.type !== 'invalid_nct') continue;
      const current = track.notes[i];
      const previous = track.notes[i - 1];
      const next = track.notes[i + 1];
      if (track.role === 'melody' && (previous.endStep !== current.startStep || current.endStep !== next.startStep)) continue;
      const harmony = harmonyAtStep[current.startStep];
      if (harmony?.startStep !== current.startStep || current.durationSteps > previous.durationSteps
        || !isChordToneAtStep(labels[i - 1], current.startStep - 1) || !isChordToneAtStep(labels[i + 1], next.startStep)) continue;
      const inward = ivLookup(previous.pitch, current.pitch);
      const outward = ivLookup(current.pitch, next.pitch);
      if (inward.genericInterval !== 2 || outward.genericInterval !== 2 || inward.isAugOrDim || outward.isAugOrDim) continue;
      const sameHarmony = harmonyAtStep[current.startStep - 1]?.chord.label === harmony.chord.label;
      const againstSuspension = activeVoiceIds.some(other => {
        if (other === id) return false;
        const sounding = voices[other].atStep[current.startStep];
        const info = sounding && result.get(other)[sounding.noteIndex];
        return info?.isDissonantSuspension && info.susStep <= current.startStep;
      });
      if (sameHarmony && next.pitch === previous.pitch) {
        labels[i] = { type: 'neighbor', downbeatException: true };
      } else if ((sameHarmony || againstSuspension) && Math.sign(inward.semiSigned) === Math.sign(outward.semiSigned)) {
        labels[i] = { type: 'passing', downbeatException: true };
      }
    }
  }
}

function classifyFloridSuspension(piece, track, index, labels, harmonyAtStep, quarter, barSteps, isThreeFour, allowPotentialPreparation, ivLookup) {
  if (labels[index]) return;
  const { notes, voiceId } = track;
  const { keyCtx, activeVoiceIds, voices } = piece;
  const span = notes[index];
  if (!isChordTonePitch(span.pitch, harmonyAtStep[span.startStep])) return;

  let firstDissonance = null;
  for (let step = span.startStep + 1; step < span.endStep; step++) {
    if (!isChordTonePitch(span.pitch, harmonyAtStep[step])) {
      firstDissonance = step;
      break;
    }
  }
  const consonant = firstDissonance === null;
  if (consonant) labels[index] = { type: 'chord', isDissonantSuspension: false };

  const nextHarmonyStart = harmonyAtStep[span.startStep]?.endStep;
  const susStep = firstDissonance ?? nextHarmonyStart;
  if (susStep == null || susStep >= span.endStep) return;
  if (Math.floor((span.endStep - 1) / barSteps) - Math.floor(span.startStep / barSteps) > 1) return;

  const preparationStart = Math.max(span.startStep, harmonyAtStep[susStep - 1]?.startStep ?? span.startStep);
  const prepDur = susStep - preparationStart;
  const susDur = span.endStep - susStep;
  const dissonanceInBar = susStep % barSteps !== 0;
  const allowedDuration = dissonanceInBar ? susDur <= quarter : (susDur === quarter || susDur === 2 * quarter);
  const wholePreparation = prepDur === barSteps && (allowPotentialPreparation || activeVoiceIds.some(id => id !== voiceId && voices[id].notes.some(note => {
    if (note.startStep <= preparationStart || note.startStep >= susStep) return false;
    const previous = voices[id].atStep[note.startStep - 1];
    return previous && previous.pitch !== note.pitch;
  })));
  const validPrep = prepDur === 2 * quarter || (isThreeFour && prepDur === quarter) || wholePreparation;
  if (!validPrep || prepDur < susDur || !allowedDuration) return;

  const harmony = harmonyAtStep[susStep];
  const firstResolution = notes[index + 1];
  if (!firstResolution || firstResolution.startStep !== span.endStep || firstResolution.startStep % quarter !== 0) return;
  const releaseHarmony = harmonyAtStep[firstResolution.startStep];
  const releaseBass = Math.min(firstResolution.pitch, ...activeVoiceIds.filter(id => id !== voiceId)
    .map(id => voices[id].atStep[firstResolution.startStep]?.pitch ?? Infinity));
  const releaseInterval = ivLookup(releaseBass, firstResolution.pitch);
  const consonantHarmonyChange = consonant && releaseHarmony !== harmony && releaseHarmony?.startStep === firstResolution.startStep
    && Math.floor(susStep / barSteps) === Math.floor(firstResolution.startStep / barSteps)
    && releaseInterval.simpleGeneric === 5 && mod12(releaseInterval.semiSigned) === 7;
  if (releaseHarmony !== harmony && !consonantHarmonyChange) return;

  // Resolve to a chord tone in the new harmony, with up to two ornaments (§64).
  for (const ornaments of [2, 1, 0]) {
    const resSpanIndex = index + 1 + ornaments;
    const res = notes[resSpanIndex];
    if (!res || harmonyAtStep[res.startStep] !== releaseHarmony || !isChordTonePitch(res.pitch, releaseHarmony)) continue;
    if (track.role === 'melody' && ornaments > 0 && (notes[resSpanIndex - 1].endStep !== res.startStep
      || (ornaments === 2 && firstResolution.endStep !== notes[index + 2].startStep))) continue;
    const iv = ivLookup(span.pitch, res.pitch);
    if (iv.genericInterval !== 2 || iv.isAugOrDim) continue;
    const resolvesUp = iv.semiSigned > 0;
    if (consonantHarmonyChange && (!resolvesUp || ornaments > 0)) continue;
    if (resolvesUp && !consonant && !(keyCtx.hasLeadingTone && mod12(span.pitch) === keyCtx.leadingTonePc && mod12(res.pitch) === keyCtx.root)) continue;
    if (ornaments === 1) {
      const ornament = firstResolution;
      if (ornament.durationSteps !== quarter || isChordTonePitch(ornament.pitch, harmony)) continue;
      const inInterval = ivLookup(span.pitch, ornament.pitch);
      const outInterval = ivLookup(ornament.pitch, res.pitch);
      const sizes = [inInterval.genericInterval, outInterval.genericInterval];
      if (inInterval.isAugOrDim || outInterval.isAugOrDim || !sizes.includes(2) || !sizes.includes(3)
        || Math.sign(inInterval.semiSigned) === Math.sign(outInterval.semiSigned)) continue;
      labels[index + 1] = { type: 'suspension-ornament' };
    } else if (ornaments === 2) {
      const neighbor = notes[index + 2];
      if (firstResolution.durationSteps !== quarter / 2 || neighbor.durationSteps !== quarter / 2
        || firstResolution.pitch !== res.pitch || isChordTonePitch(neighbor.pitch, harmony)) continue;
      const neighborInterval = ivLookup(res.pitch, neighbor.pitch);
      if (neighborInterval.genericInterval !== 2 || neighborInterval.isAugOrDim
        || Math.sign(neighborInterval.semiSigned) !== Math.sign(iv.semiSigned)) continue;
      labels[index + 1] = { type: 'chord' };
      labels[index + 2] = { type: 'suspension-ornament' };
    }
    labels[index] = {
      type: consonant ? 'chord' : 'suspension',
      isConsonantSyncopation: consonant,
      isDissonantSuspension: !consonant,
      susStep, resSpanIndex, resPitch: res.pitch, prepDur, susDur, resolvesUp,
      consonantHarmonyChange,
      unusualResolution: ornaments === 2 || res.durationSteps < quarter,
    };
    return;
  }
}

/**
 * Checks if two sounding pitches form a vertical consonance given whether the lower pitch is the lowest voice (§7, §54).
 */
export function isVerticalConsonance(lowerPitch, upperPitch, lowerIsActualBass) {
  const semi = mod12(upperPitch - lowerPitch);
  if (lowerIsActualBass) {
    return CONSONANT_MOD12_WITH_BASS.has(semi);
  }
  return semi === 5 || CONSONANT_MOD12_WITH_BASS.has(semi);
}
