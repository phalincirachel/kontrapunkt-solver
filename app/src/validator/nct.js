/**
 * Non-Chord Tone (NCT) & Harmony Inference Helper for the Artinfuser Validator (§5, §6, §8, §57, §61-71)
 * Pure read-only analysis — never mutates solver rules or relaxes red prohibitions.
 */
import { STEPS_PER_MEASURE, CONSONANT_MOD12_WITH_BASS } from '../theory/constants.js';
import { mod12, analyzeInterval } from '../theory/key.js';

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

/**
 * Infers a measure-by-measure harmony sequence for a piece if `piece.harmonies` is empty.
 * Used when validating raw/external scores without pre-attached harmonic labels.
 */
export function ensurePieceHarmonies(piece) {
  if (piece.harmonies && piece.harmonies.length > 0) {
    return piece.harmonyAtStep;
  }

  const { measures, keyCtx, activeVoiceIds, voices } = piece;
  const inferred = [];
  for (let m = 0; m < measures; m++) {
    const startStep = m * STEPS_PER_MEASURE;
    const endStep = startStep + STEPS_PER_MEASURE;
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
        const w = step === startStep ? 12 : (step === startStep + 2 ? 6 : 3);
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

  const harmonyAtStep = new Array(measures * STEPS_PER_MEASURE).fill(null);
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
export function classifyAllVoiceNotes(piece, harmonyAtStep) {
  const { voices, activeVoiceIds, keyCtx, measures } = piece;
  const result = new Map();

  for (const vId of activeVoiceIds) {
    const track = voices[vId];
    const notes = track.notes;
    const n = notes.length;
    const labels = new Array(n).fill(null);

    // Helper: is notes[i] a chord tone at its onset harmony?
    const isChordAtOnset = (i) => {
      if (i < 0 || i >= n) return false;
      const sp = notes[i];
      const h = harmonyAtStep[sp.startStep];
      return isChordTonePitch(sp.pitch, h);
    };

    // Helper: is notes[i] a chord tone at the end of its span (important for ties across harmonies)?
    const isChordAtStep = (pitch, step) => {
      const h = harmonyAtStep[step];
      return isChordTonePitch(pitch, h);
    };

    // Pass 1: Identify chord tones AND ties that become suspensions on a new harmony (§61-64)
    for (let i = 0; i < n; i++) {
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
          if (i + 1 < n && susDur <= 1 && prepDur >= susDur) {
            const nextSp = notes[i + 1];
            const iv = analyzeInterval(sp.pitch, nextSp.pitch, keyCtx);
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
        const startMeas = Math.floor(sp.startStep / STEPS_PER_MEASURE);
        const endMeas = Math.floor((sp.endStep - 1) / STEPS_PER_MEASURE);
        const tiedTwoBars = (endMeas - startMeas) >= 2;
        const barStep = (startMeas + 1) * STEPS_PER_MEASURE;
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

        if (chordAtStart && !chordInNew && i + 1 < n) {
          // Candidate dissonant suspension at `barStep` (§61-64)
          const resSp = notes[i + 1];
          const resStep = resSp.startStep;
          const resMeas = Math.floor(resStep / STEPS_PER_MEASURE);
          const susMeas = Math.floor(barStep / STEPS_PER_MEASURE);
          const iv = analyzeInterval(sp.pitch, resSp.pitch, keyCtx);
          const resIsChord = isChordAtStep(resSp.pitch, resStep);

          const validDown = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim;
          const validUp = iv.genericInterval === 2 && iv.semiSigned === 1 && keyCtx.hasLeadingTone
            && mod12(sp.pitch) === keyCtx.leadingTonePc && mod12(resSp.pitch) === keyCtx.root;

          const resSameHarmony = harmonyAtStep[resStep] === hNew;
          const validLengths = !tiedTwoBars && prepDur >= susDur && resSp.durationSteps >= 1 && resMeas === susMeas && resSameHarmony;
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

    // Pass 2: 4-note figures — Double Neighbor Tones (§68) & Nota Cambiata (§69)
    for (let i = 0; i + 3 < n; i++) {
      const c1 = notes[i];
      const n1 = notes[i + 1];
      const n2 = notes[i + 2];
      const c2 = notes[i + 3];

      if (labels[i]?.type !== 'chord') continue;
      if (labels[i + 3]?.type !== 'chord') continue;

      // Both inner notes must be quarter notes on upbeats (not on harmony downbeat) and <= outer chord tones (§68, §69)
      const n1OnDownbeat = n1.startStep === harmonyAtStep[n1.startStep]?.startStep;
      const n2OnDownbeat = n2.startStep === harmonyAtStep[n2.startStep]?.startStep;
      if (n1.durationSteps !== 1 || n2.durationSteps !== 1) continue;
      if (c1.durationSteps < 1 || c2.durationSteps < 1) continue;
      if (n1OnDownbeat || n2OnDownbeat) continue;

      const iv1 = analyzeInterval(c1.pitch, n1.pitch, keyCtx);
      const iv2 = analyzeInterval(n1.pitch, n2.pitch, keyCtx);
      const iv3 = analyzeInterval(n2.pitch, c2.pitch, keyCtx);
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
        labels[i + 1] = { type: 'dnt', role: 'n1', anchorPitch: c1.pitch };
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
        labels[i + 1] = { type: 'cambiata', role: 'n1' };
        labels[i + 2] = { type: 'cambiata', role: 'n2' };
      }
    }

    // Pass 3: Passing tones (single & multiple unidirectional, §66), Neighbor tones (§66), PDD (§70), Anticipation (§31)
    let i = 0;
    while (i < n) {
      if (labels[i]) {
        i++;
        continue;
      }

      // Find contiguous run of unlabeled notes [i .. j] surrounded by labeled chord/resolved notes at i-1 and j+1
      let j = i;
      while (j + 1 < n && !labels[j + 1]) j++;

      const prevIdx = i - 1;
      const nextIdx = j + 1;
      const hasValidEnds = prevIdx >= 0 && nextIdx < n
        && (labels[prevIdx]?.type === 'chord' || labels[prevIdx]?.type === 'suspension')
        && (labels[nextIdx]?.type === 'chord' || labels[nextIdx]?.type === 'suspension');

      if (hasValidEnds && i === j) {
        // Single non-chord tone at `i`
        const prev = notes[prevIdx];
        const curr = notes[i];
        const next = notes[nextIdx];
        const hCurr = harmonyAtStep[curr.startStep];
        const onHarmonyBeat1 = hCurr && curr.startStep === hCurr.startStep;
        const ivIn = analyzeInterval(prev.pitch, curr.pitch, keyCtx);
        const ivOut = analyzeInterval(curr.pitch, next.pitch, keyCtx);
        const stepwiseBoth = ivIn.genericInterval === 2 && ivOut.genericInterval === 2 && !ivIn.isAugOrDim && !ivOut.isAugOrDim;

        if (!onHarmonyBeat1 && curr.durationSteps <= prev.durationSteps && curr.durationSteps <= 2 && stepwiseBoth) {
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
          curr.durationSteps <= 2 &&
          curr.durationSteps <= next.durationSteps &&
          Math.floor(curr.startStep / STEPS_PER_MEASURE) === Math.floor(next.startStep / STEPS_PER_MEASURE) &&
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
        const lastBarStart = (measures - 1) * STEPS_PER_MEASURE;
        if (
          !onHarmonyBeat1 &&
          curr.endStep === lastBarStart &&
          next.startStep === lastBarStart &&
          curr.pitch === next.pitch &&
          curr.durationSteps <= 2 &&
          curr.durationSteps <= prev.durationSteps
        ) {
          labels[i] = { type: 'anticipation' };
          i = j + 1;
          continue;
        }
      } else if (hasValidEnds && j > i) {
        // Multiple consecutive passing tones in ONE direction (§66: "Multiple passing tones can go one after the other if melody direction does not change")
        let allUpbeatSteps = true;
        let dir = 0;
        for (let k = i; k <= j; k++) {
          const sp = notes[k];
          const h = harmonyAtStep[sp.startStep];
          if ((h && sp.startStep === h.startStep) || sp.durationSteps > 2 || sp.durationSteps > notes[k - 1].durationSteps) {
            allUpbeatSteps = false;
            break;
          }
        }
        if (allUpbeatSteps) {
          for (let k = i; k <= j + 1; k++) {
            const iv = analyzeInterval(notes[k - 1].pitch, notes[k].pitch, keyCtx);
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

    result.set(vId, labels);
  }

  return result;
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
