import { STEPS_PER_MEASURE } from '../theory/constants.js';
import { mod12 } from '../theory/key.js';
import { classifyAllVoiceNotes, isChordToneAtStep } from '../validator/nct.js';

/** Index the supplied line once, then classify it in the harmony window used by the search. */
export function createMelodyHarmonyEvaluator(track, measures, quarter, keyCtx, bassId) {
  const barSteps = STEPS_PER_MEASURE * quarter;
  const cache = Array.from({ length: measures }, () => new Map());
  const { voiceId, role } = track;
  const windows = cache.map((_, measure) => {
    const start = Math.max(0, measure - 1) * barSteps;
    const end = (measure + 2) * barSteps;
    return track.notes.filter(note => note.endStep > start && note.startStep < end);
  });

  return function evaluateMelodyAgainstChord(measure, previous, current, next) {
    const signature = `${previous?.key ?? '-'}/${current.key}/${next?.key ?? '-'}`;
    const saved = cache[measure].get(signature);
    if (saved) return saved;

    const start = measure * barSteps;
    const end = start + barSteps;
    const through = next ? end + barSteps : end;
    const harmonyAtStep = [];
    for (const plan of [previous, current, next]) {
      for (const harmony of plan?.harmonies ?? []) {
        for (let step = harmony.startStep; step < harmony.endStep; step++) harmonyAtStep[step] = harmony;
      }
    }
    const notes = windows[measure].filter(note => note.startStep < through).map(note => {
      if (note.endStep <= through) return note;
      return { ...note, endStep: through, durationSteps: through - note.startStep };
    });
    const piece = { measures, stepsPerQuarter: quarter, keyCtx, activeVoiceIds: [voiceId], voices: { [voiceId]: { voiceId, role, notes } } };
    const labels = classifyAllVoiceNotes(piece, harmonyAtStep, { allowPotentialPreparation: true }).get(voiceId);
    const atStep = Array(barSteps).fill(null);
    let cost = 0;
    for (const [i, note] of notes.entries()) {
      if (note.endStep <= start || note.startStep >= end) continue;
      const info = labels[i];
      for (let step = Math.max(note.startStep, start); step < Math.min(note.endStep, end); step++) atStep[step - start] = info;
      if (info.type === 'invalid_nct' || info.illegalAscendingPdd) {
        if (!keyCtx.allowedPcs.has(mod12(note.pitch))) continue;
        const nextOnset = track.notes[note.index + 1]?.startStep;
        // A passing figure or suspension can still acquire its resolution in the next bar.
        const awaitsHarmony = !next && measure < measures - 1 && (note.endStep >= end || nextOnset === end);
        cost += awaitsHarmony ? 120 : 10000;
      } else if (info.type === 'pdd' || info.downbeatException) {
        cost += 380;
      }
    }
    if (voiceId === bassId) {
      for (const harmony of current.harmonies) {
        const step = harmony.startStep;
        const sounding = track.atStep[step];
        if (!sounding) continue;
        const info = atStep[step - start];
        const resolution = info?.resPitch ?? (info?.type === 'pdd' ? track.notes[sounding.noteIndex + 1]?.pitch : null);
        const structuralPitch = isChordToneAtStep(info, step) ? sounding.pitch : resolution;
        if (structuralPitch != null && mod12(structuralPitch) !== harmony.chord.bassPc) cost += 2400;
      }
    }
    const evaluation = { atStep, cost };
    cache[measure].set(signature, evaluation);
    return evaluation;
  };
}

export function melodyHarmonyPlans(track, measures, quarter, keyCtx, numVoices, harmonicRhythm, broad) {
  const barSteps = STEPS_PER_MEASURE * quarter;
  const chords = keyCtx.chords.filter(chord => !chord.isSeventh && chord.inversion < 2 && chord.quality !== 'aug'
    && (chord.quality !== 'dim' || chord.inversion !== 0));
  const cadence = chords.filter(chord => chord.rootDeg === 4 || (chord.rootDeg === 6
    && (chord.inversion === 1 || (keyCtx.mode === 'phrygian' && chord.quality !== 'dim'))));
  if (numVoices >= 4) cadence.push(...keyCtx.chords.filter(chord => chord.isSeventh && chord.rootDeg === 4 && chord.inversion < 2));

  return Array.from({ length: measures }, (_, measure) => {
    const startStep = measure * barSteps;
    const endStep = startStep + barSteps;
    const isLast = measure === measures - 1;
    const isPenult = measure === measures - 2;
    const singleChords = isLast ? chords.filter(chord => chord.rootDeg === 0 && chord.inversion === 0)
      : isPenult && !broad ? cadence : isPenult ? [...new Set([...cadence, ...chords])] : chords;
    const makePlan = harmonies => ({
      key: harmonies.map(harmony => `${harmony.startStep - startStep}:${harmony.chord.id}`).join('+'),
      harmonies,
      cadenceCost: isPenult && !cadence.includes(harmonies.at(-1).chord) ? 3700 : 0,
    });
    const plans = singleChords.map(chord => makePlan([{ startStep, endStep, chord }]));
    if (isLast || (!isPenult && harmonicRhythm !== 'half-bars')) return plans;

    const affinity = (chord, start, end) => {
      let unsupported = 0;
      for (let step = start; step < end; step++) {
        const sounding = track.atStep[step];
        if (sounding && !chord.pcsSet.has(mod12(sounding.pitch))) unsupported += step === start ? 2 : 1;
      }
      return unsupported;
    };
    for (const offset of isPenult ? [2 * quarter, 3 * quarter] : [2 * quarter]) {
      const split = startStep + offset;
      const ranked = (domain, start, end) => [...domain].sort((a, b) => affinity(a, start, end) - affinity(b, start, end));
      const firstChords = ranked(chords, startStep, split).slice(0, broad ? chords.length : 7);
      const secondChords = isPenult ? cadence : ranked(chords, split, endStep).slice(0, broad ? 9 : 6);
      for (const first of firstChords) {
        for (const second of secondChords) {
          if (first === second) continue;
          plans.push(makePlan([{ startStep, endStep: split, chord: first }, { startStep: split, endStep, chord: second }]));
        }
      }
    }
    return plans;
  });
}
