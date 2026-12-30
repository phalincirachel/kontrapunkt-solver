import { barStepsFor, quartersPerMeasure } from '../theory/meter.js';
import { mod12 } from '../theory/key.js';
import { isSongLine, phraseCadenceCost, phraseEndNotes, songChordColorCost, stressedToneCost } from '../theory/phrase.js';
import { classifyAllVoiceNotes, isChordToneAtStep } from '../validator/nct.js';

/** Index the supplied line once, then classify it in the harmony window used by the search. */
export function createMelodyHarmonyEvaluator(track, measures, quarter, keyCtx, bassId, meter = '4/4', timing = null,
  { anyDeparture = false } = {}) {
  const barSteps = barStepsFor(meter, quarter);
  const pickupSteps = timing?.pickupSteps || 0;
  const finalSteps = timing?.finalSteps || 0;
  const actualStart = pickupSteps ? barSteps - pickupSteps : 0;
  const actualEnd = finalSteps ? measures * barSteps - barSteps + finalSteps : measures * barSteps;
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
    const end = measure === measures - 1 ? actualEnd : start + barSteps;
    const through = next ? Math.min(actualEnd, start + 2 * barSteps) : end;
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
    const piece = {
      measures,
      stepsPerQuarter: quarter,
      ...(pickupSteps ? { pickupSteps } : {}),
      ...(finalSteps ? { finalSteps } : {}),
      ...(meter !== '4/4' ? { meter } : {}),
      keyCtx,
      activeVoiceIds: [voiceId],
      voices: { [voiceId]: { voiceId, role, notes } },
    };
    const labels = classifyAllVoiceNotes(piece, harmonyAtStep, { allowPotentialPreparation: true }).get(voiceId);
    const atStep = Array(barSteps).fill(null);
    let cost = 0;
    for (const [i, note] of notes.entries()) {
      if (note.endStep <= start || note.startStep >= end) continue;
      const info = labels[i];
      for (let step = Math.max(note.startStep, start); step < Math.min(note.endStep, end); step++) atStep[step - start] = info;
      if (info.type === 'invalid_nct' || info.illegalAscendingPdd) {
        if (!keyCtx.allowedPcs.has(mod12(note.pitch))) continue;
        const prevNote = track.notes[note.index - 1];
        const nextOnset = track.notes[note.index + 1]?.startStep;
        // A repeated tone or a large leap cannot resolve a dissonance in any figure.
        const departure = Math.abs((track.notes[note.index + 1]?.pitch ?? note.pitch) - note.pitch);
        const canResolveNextBar = note.endStep > end
          || ((note.endStep === end || nextOnset === end) && (anyDeparture || (departure >= 1 && departure <= 4))
            && (!prevNote || Math.abs(note.pitch - prevNote.pitch) <= 2
              || (Math.abs(note.pitch - prevNote.pitch) <= 4 && note.durationSteps <= quarter)));
        // A passing figure or suspension can still acquire its resolution in the next bar.
        const awaitsHarmony = !next && measure < measures - 1 && canResolveNextBar;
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

export function melodyHarmonyPlans(track, measures, quarter, keyCtx, numVoices, harmonicRhythm, broad, meter = '4/4', timing = null, { tieOffsets = null, plainSong = false } = {}) {
  const qPerBar = quartersPerMeasure(meter);
  const barSteps = barStepsFor(meter, quarter);
  const pickupSteps = timing?.pickupSteps || 0;
  const finalSteps = timing?.finalSteps || 0;
  const actualStart = pickupSteps ? barSteps - pickupSteps : 0;
  const actualEnd = finalSteps ? measures * barSteps - barSteps + finalSteps : measures * barSteps;
  const hasTruePickup = pickupSteps > 0;
  const chords = keyCtx.chords.filter(chord => !chord.isSeventh && !chord.isMusicaFicta && chord.inversion < 2 && chord.quality !== 'aug'
    && (chord.quality !== 'dim' || chord.inversion !== 0));
  const cadence = keyCtx.chords.filter(chord => !chord.isSeventh && chord.fictaRole !== 'final' && chord.inversion < 2 && chord.quality !== 'aug'
    && (chord.quality !== 'dim' || chord.inversion !== 0)
    && (chord.rootDeg === 4 || (chord.rootDeg === 6
      && (chord.inversion === 1 || (keyCtx.mode === 'phrygian' && chord.quality !== 'dim')))));
  const finalSplitCadence = cadence.slice();
  // Below four voices the closing dominant has its seventh only where the song sings it (§8).
  const cadenceTones = track.notes.filter(note => note.endStep > (measures - 2) * barSteps);
  const sungSeventh = chord => isSongLine(track.notes, barSteps) && cadenceTones.some(note => mod12(note.pitch) === chord.seventhPc);
  cadence.push(...keyCtx.chords.filter(chord => chord.isSeventh && chord.rootDeg === 4 && chord.inversion < 2
    && (numVoices >= 4 || sungSeventh(chord))));

  const tonicRootChords = keyCtx.chords.filter(chord => chord.rootDeg === 0 && chord.inversion === 0
    && (!chord.isMusicaFicta || (chord.fictaRole === 'final' && numVoices >= 3)));
  const openingTonicChords = tonicRootChords.filter(c => !c.isMusicaFicta);
  const firstDownbeat = track.atStep[0];
  const hasPickup = hasTruePickup || (track.firstOnsetStep > 0 && track.firstOnsetStep < barSteps);
  const openingFitsTonic = !hasPickup && openingTonicChords.length > 0
    && (!firstDownbeat || openingTonicChords.some(c => c.pcsSet.has(mod12(firstDownbeat.pitch))));
  const bar1Downbeat = hasTruePickup && measures > 1 ? track.atStep[barSteps] : null;
  const bar1FitsTonic = hasTruePickup && measures > 1 && openingTonicChords.length > 0
    && (!bar1Downbeat || openingTonicChords.some(c => c.pcsSet.has(mod12(bar1Downbeat.pitch))));
  const finalDownbeat = track.atStep[(measures - 1) * barSteps];
  const finalNeedsCadentialSplit = Boolean(finalDownbeat && !tonicRootChords.some(c => c.pcsSet.has(mod12(finalDownbeat.pitch))));

  const phraseSteps = phraseEndNotes(track.notes, barSteps, quarter).map(note => note.startStep);

  return Array.from({ length: measures }, (_, measure) => {
    const rawStart = measure * barSteps;
    const startStep = measure === 0 && hasTruePickup ? actualStart : rawStart;
    const endStep = measure === measures - 1 ? actualEnd : rawStart + barSteps;
    const isFirst = measure === 0;
    const isLast = measure === measures - 1;
    const isPenult = measure === measures - 2;
    const enforcePenultCadence = isPenult && !finalNeedsCadentialSplit;
    const enforceOpeningTonic = (isFirst && openingFitsTonic) || (measure === 1 && bar1FitsTonic);
    const singleChords = isLast ? tonicRootChords
      : enforceOpeningTonic && !broad ? openingTonicChords
      : enforcePenultCadence && !broad ? cadence
      : enforcePenultCadence ? [...new Set([...cadence, ...chords])] : chords;
    const makePlan = harmonies => {
      let cadenceCost = enforcePenultCadence && !cadence.includes(harmonies.at(-1).chord) ? 3700 : 0;
      if (isLast && harmonies.length > 1 && !finalSplitCadence.includes(harmonies[0].chord)) {
        cadenceCost += 3700;
      }
      if (enforceOpeningTonic && !openingTonicChords.includes(harmonies[0].chord)) {
        cadenceCost += harmonies[0].chord.rootDeg === 0 ? 350 : 1100;
      }
      // The final and penultimate bar already follow the cadence rules above.
      let phraseCost = 0;
      if (!isLast && !isPenult) {
        for (const harmony of harmonies) {
          for (const step of phraseSteps) {
            if (step >= harmony.startStep && step < harmony.endStep) phraseCost += phraseCadenceCost(harmony.chord, keyCtx);
          }
        }
      }
      if (plainSong) {
        for (const harmony of harmonies) cadenceCost += stressedToneCost(harmony, track.atStep, barSteps, quarter);
        if (isLast && harmonies.length > 1) cadenceCost += songChordColorCost(harmonies[0].chord, true, numVoices, true);
      }
      return {
        key: harmonies.map(harmony => `${harmony.startStep - rawStart}:${harmony.chord.id}`).join('+'),
        harmonies,
        cadenceCost: cadenceCost + phraseCost,
        phraseCost,
      };
    };
    const plans = isLast && finalNeedsCadentialSplit && !broad ? [] : singleChords.map(chord => makePlan([{ startStep, endStep, chord }]));
    if (isFirst && hasTruePickup) return plans;
    if (isLast) {
      const downbeatNote = track.atStep[startStep];
      const downbeatInTonic = !downbeatNote || tonicRootChords.some(c => c.pcsSet.has(mod12(downbeatNote.pitch)));
      const hasMultiNotes = track.notes.filter(n => n.startStep >= startStep && n.startStep < endStep).length > 1;
      const finalBarLen = endStep - startStep;
      if (!downbeatInTonic || hasMultiNotes) {
        const finalSplits = (qPerBar === 3 ? [quarter, 2 * quarter] : [2 * quarter]).filter(off => off < finalBarLen);
        for (const offset of finalSplits) {
          const split = startStep + offset;
          const cadenceMatchesDownbeat = Boolean(downbeatNote && finalSplitCadence.some(c => c.pcsSet.has(mod12(downbeatNote.pitch))));
          const firstDomain = !downbeatInTonic && !cadenceMatchesDownbeat
            ? finalSplitCadence.concat(chords.filter(c => downbeatNote && c.pcsSet.has(mod12(downbeatNote.pitch))))
            : finalSplitCadence;
          for (const first of new Set(firstDomain)) {
            for (const second of tonicRootChords) {
              if (first === second) continue;
              plans.push(makePlan([{ startStep, endStep: split, chord: first }, { startStep: split, endStep, chord: second }]));
            }
          }
        }
      }
      return plans;
    }
    if (!isPenult && harmonicRhythm !== 'half-bars') return plans;

    const affinity = (chord, start, end) => {
      let unsupported = 0;
      for (let step = start; step < end; step++) {
        const sounding = track.atStep[step];
        if (sounding && !chord.pcsSet.has(mod12(sounding.pitch))) unsupported += step === start ? 2 : 1;
      }
      // Tie-break chords with equal melody fit so primary triads (I, IV, V) & root positions are never clipped out.
      const degBias = chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4 ? 0
        : chord.rootDeg === 5 || chord.rootDeg === 1 ? 0.15
        : (chord.rootDeg === 2 && !keyCtx.isMinor && keyCtx.mode !== 'phrygian') ? 0.55
        : 0.4;
      const invBias = chord.inversion === 0 ? 0 : (chord.rootDeg === 1 ? 0.02 : 0.12);
      const dimBias = chord.quality === 'dim' ? 0.6 : 0;
      return unsupported + degBias + invBias + dimBias;
    };
    const splitOffsets = qPerBar === 3
      ? [2 * quarter, quarter]
      : (enforcePenultCadence ? [2 * quarter, 3 * quarter] : [2 * quarter]);
    for (const offset of new Set([...splitOffsets, ...(tieOffsets?.[measure] ?? [])])) {
      const split = startStep + offset;
      const ranked = (domain, start, end) => [...domain].sort((a, b) => affinity(a, start, end) - affinity(b, start, end));
      const firstPool = enforceOpeningTonic && !broad ? openingTonicChords : chords;
      const firstChords = ranked(firstPool, startStep, split).slice(0, broad ? chords.length : 7);
      const secondChords = enforcePenultCadence ? cadence : ranked(chords, split, endStep).slice(0, broad ? 9 : 6);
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
