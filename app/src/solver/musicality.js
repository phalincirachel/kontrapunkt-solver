/**
 * Global Musicality & Fine-Weighting Evaluator for Strict Counterpoint
 *
 * Used strictly as a tie-breaker & polish objective AFTER Artinfuser Red (0) and Yellow penalties:
 *   Priority 1: `validation.redCount` (0 is sacred)
 *   Priority 2: `validation.yellowCost`
 *   Priority 3: `validation.greenCost + computeMusicalityPenalty(piece, validation)`
 *
 * Lower penalty = more musical, vocal, idiomatic Palestrina/Fux counterpoint.
 */
import { VOCAL_RANGES, isAdjacentUpperPair } from '../theory/constants.js';
import { barStepsFor, timeBounds } from '../theory/meter.js';
import { analyzeInterval, mod12 } from '../theory/key.js';
import { isChordToneAtStep } from '../validator/nct.js';
import { overlapCost, lowerIntervalMaskingCost } from './texture.js';
import { pitchRegisterCost } from './entryPlan.js';
import { earCost } from './ear.js';
import { movesAsOne } from '../theory/dissonance.js';
import { isChoraleSong, isPlainSong, isSongLine, notesHeldOverBars, phraseCadenceCost, phraseEndNotes, songChordColorCost, stressedToneCost, upbeatChordCost } from '../theory/phrase.js';

export const GREEN_COST_WEIGHT = 14;

/**
 * Green findings a listener notices, and how much more they count when a finished score is heard
 * once more. The rest (a brief crossing, a chord without its fifth, a note near the end of the
 * range, a small unprepared leap) is common in Renaissance writing and stays a mere recommendation.
 */
export const GREEN_EMPHASIS = Object.freeze({
  Y40_PAR_3_6: 1, G37_SIMILAR: 0.6,                                             // voices that lose their independence
  'Y32_MELODY.stagnation': 1, 'Y32_MELODY.frequency': 0.8, 'Y32_MELODY.tonic': 0.5, // a line that treads water
  G32_CLIMAX: 0.4, 'G32_CLIMAX.other': 0.4, Y24_STEPS: 0.5, 'Y25_LEAPS.fifth': 0.6, G32_MOTIF_SP3: 0.4,
  Y17_SYNC_BREAK: 0.8,                                                          // the tie is the point of species 4
  'Y57_MOD_CAD.cadence': 1, 'Y59_HARM_RHYTHM.soft': 0.6, G57_END: 0.8,          // a close too early, or no real close
  'G58_FULL_TRIAD.root': 0.6, 'Y61_DISSONANCE.harsh': 0.6, Y11_DISBAL: 0.4,
});
const PLAIN_SONG_HARMONY_WEIGHT = 3;

function diminishingIdiomReward(count) {
  const curve = [0, 14, 22, 25];
  const bonus = curve[Math.min(count, 3)];
  const saturationPenalty = count > 3 ? (count - 3) * 12 : 0;
  return { bonus, saturationPenalty };
}

export function cadenceLeadingToneCost(keyCtx, activeVoiceIds, botId, penultimatePitches, finalPitches) {
  const ltPc = keyCtx.hasLeadingTone
    ? keyCtx.leadingTonePc
    : (keyCtx.musicaFicta ? keyCtx.fictaLeadingTonePc : null);
  if (ltPc == null) return 0;
  let cost = keyCtx.hasLeadingTone ? 120 : 95;
  for (const id of activeVoiceIds) {
    const pitch = penultimatePitches[id];
    if (pitch != null && mod12(pitch) === ltPc && finalPitches[id] === pitch + 1) {
      if (id !== botId) return -30;
      cost = 0;
    }
  }
  return cost;
}

// A rise (or fall) that turns and carries on in the new direction for
// several notes. Count each turn once, even in a long scalar run.
export function melodicArcBonus(notes) {
  let direction = 0, length = 0, previousLength = 0, arcs = 0;
  for (let i = 1; i < notes.length; i++) {
    const now = notes[i], prev = notes[i-1];
    const move = now.pitch - prev.pitch;
    if (now.startStep !== prev.endStep || !move || Math.abs(move) > 4) {
      direction = length = previousLength = 0;
      continue;
    }
    if (Math.sign(move) !== direction) {
      previousLength = length;
      direction = Math.sign(move);
      length = 0;
    }
    if (++length === 3 && previousLength >= 3) arcs++;
  }
  return Math.min(3, arcs) * 8;
}

// Only a rhythmic song has internal cadences. A whole-bar CF may also be
// stored as 'melody' (notably with iso companions).
export function songArrivalCost(piece, validation, endings) {
  const { activeVoiceIds: ids, voices, harmonies } = piece;
  const q = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, q);
  const melody = voices[ids.find(id => voices[id].role === 'melody')];
  if (piece.foundation || !melody || !isSongLine(melody.notes, bar)) return 0;
  const penult = harmonies.at(-2)?.startStep ?? 0;
  const goals = (endings ?? phraseEndNotes(melody.notes, bar, q)).filter(n => n.startStep < penult);
  const last = melody.notes.at(-1);
  if (last && last.startStep >= penult) goals.push(last);
  let cost = 0;
  for (const note of goals) {
    const s = note.startStep;
    const before = melody.atStep[s-1];
    if (!before) continue; // entry after a rest
    const motion = note.pitch - before.pitch;
    const from = piece.harmonyAtStep[s-1]?.chord;
    const to = piece.harmonyAtStep[s]?.chord;
    const final = note === last;
    if (!final && from && to && from.rootDeg !== to.rootDeg && to.inversion === 0) {
      if (to.rootDeg === 0 && [3,4,6].includes(from.rootDeg)) cost -= 16;
      else if (to.rootDeg === 4 || (from.rootDeg === 4 && to.rootDeg === 5)) cost -= 10;
      else if (piece.keyCtx.isAncient && [2,3,6].includes(to.rootDeg)) cost -= 8;
    }
    let reply = false, restless = false;
    for (const id of ids) {
      const track = voices[id];
      if (track === melody) continue;
      const prior = track.atStep[s-1], target = track.atStep[s];
      if (!prior || !target) continue;
      const delta = target.pitch - prior.pitch;
      if (target.isOnset && delta * motion < 0 && Math.abs(delta) <= 2) reply = true;
      const labels = validation?.nctMap?.get(id);
      const resolving = labels?.[prior.noteIndex]?.resSpanIndex === target.noteIndex;
      if (id !== ids.at(-1) && Math.abs(delta) > 4 && !resolving) cost += final ? 18 : 10;
      // Leave space under a long syllable. A suspension and its resolution
      // are one gesture, not a series of fresh attacks.
      if (final || track.role !== 'sp5') continue;
      let attacks = 0;
      for (let k = s+1; k < Math.min(note.endStep, s+2*q); k++) {
        const st = track.atStep[k];
        if (st?.isOnset && labels?.[target.noteIndex]?.resSpanIndex !== st.noteIndex) attacks++;
      }
      if (attacks >= 2) restless = true;
    }
    if (reply) cost -= final ? 22 : 12;
    if (restless) cost += 12;
  }
  return cost;
}

export function computeMusicalityPenalty(piece, validation) {
  const { measures, activeVoiceIds, voices, harmonies, keyCtx } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(piece.meter, quarter);
  const qPerBar = Math.round(barSteps / quarter);
  const ranges = piece.vocalRanges || VOCAL_RANGES;
  const totalSteps = measures * barSteps;
  const { start: actualStart, end: actualEnd } = timeBounds(piece);
  const hasTruePickup = Boolean(piece.pickupSteps);
  const topId = activeVoiceIds[0];
  const botId = activeVoiceIds[activeVoiceIds.length - 1];
  const hasFixedMelody = activeVoiceIds.some(id => voices[id].role === 'melody');
  const songMelody = voices[activeVoiceIds.find(id => voices[id].role === 'melody')];
  const songLine = Boolean(songMelody && isSongLine(songMelody.notes, barSteps));
  const companionRoles = activeVoiceIds.map(id => voices[id].role).filter(role => role !== 'melody');
  const choraleSong = !piece.foundation && isChoraleSong(songLine, companionRoles);
  const plainSong = isPlainSong(songLine, companionRoles);
  const heldBars = choraleSong ? notesHeldOverBars(songMelody.notes, measures, barSteps) : [];
  const plainSetting = !activeVoiceIds.some(id => ['sp1', 'sp3', 'sp4', 'sp5'].includes(voices[id].role));
  const isModalB7 = keyCtx.isAncient && (keyCtx.mode === 'dorian' || keyCtx.mode === 'mixolydian' || keyCtx.mode === 'aeolian');
  const isPhrygian = keyCtx.mode === 'phrygian';
  const isLydian = keyCtx.mode === 'lydian';
  let pen = 0;
  const tally = { idiomBonus: 0, dissPairs: 0, climaxesByMeasure: new Map(), clash: { bar: -1, end: -1, count: 0, countedBar: -1 } };
  // Passing notes in thirds, sixths or tenths are one motion to the ear (§67), not a heap of dissonances.
  const foreignNotesMoveAsOne = s => {
    if (hasFixedMelody) return false;
    const foreign = [];
    let bass = Infinity;
    for (const id of activeVoiceIds) {
      const st = voices[id].atStep[s];
      if (!st) continue;
      bass = Math.min(bass, st.pitch);
      const nct = validation?.nctMap?.get(id)?.[st.noteIndex];
      if (nct && !isChordToneAtStep(nct, s)) foreign.push({ st, nct });
    }
    return movesAsOne(foreign, bass, 2 * quarter);
  };

  const scene = {
    piece, validation, measures, activeVoiceIds, voices, harmonies, keyCtx, quarter, barSteps, qPerBar, ranges, totalSteps,
    hasTruePickup, topId, botId, hasFixedMelody, songMelody, songLine, choraleSong, plainSong, heldBars, plainSetting,
    isModalB7, isPhrygian, isLydian, foreignNotesMoveAsOne, tally,
  };

  pen = scoreHarmonies(scene, pen);

  // 2. Melodic singing quality per non-CF voice
  for (const vId of activeVoiceIds) {
    const track = voices[vId];
    if (track.role === 'cantus' || track.role === 'melody') continue;
    const notes = track.notes;
    if (notes.length < 3) continue;

    const ncts = validation?.nctMap?.get(vId) || [];
    const voiceRange = ranges[vId] || VOCAL_RANGES[vId];
    const voiceMid = voiceRange ? (voiceRange.min + voiceRange.max) * 0.5 : 64;
    // Huron perceptual salience: top melody carries slightly higher polish weight than inner lines
    const salience = vId === topId ? 1.15 : (vId === botId ? 1.0 : 0.88);
    // Pre-group notes by bar in a single O(notes) pass (avoids repeated O(M*N) scans inside polish/repair loops)
    const notesByBar = Array.from({ length: measures }, () => []);
    for (const n of notes) {
      const m = Math.floor(n.startStep / barSteps);
      if (m >= 0 && m < measures) notesByBar[m].push(n);
    }
    const pitches = notes.map(n => n.pitch);
    const idioms = { cambiata: 0, dnt: 0, ornamentedSus: 0, fiveSix: 0 };
    const line = { vId, track, notes, ncts, salience, voiceMid, idioms, notesByBar, pitches };
    let reversals = 0;
    let totalMoves = 0;
    let stepCount = 0;
    let leapCount = 0;
    let scalarRun = 0;
    let scalarDir = 0;
    let prevMove = 0;
    let runStart = 0;
    if (track.role !== 'iso') pen -= melodicArcBonus(notes);

    for (let i = 0; i < notes.length; i++) {
      // Soft tessitura comfort (lighter weight for inner voices so choral spacing to Soprano dominates!)
      const regWeight = (vId === 1 || vId === 2 || vId === 4) ? 0.18 : 0.4;
      pen += pitchRegisterCost(vId, notes[i].pitch, i === 0, ranges) * regWeight;

      const info = ncts[i];
      if (info?.type === 'cambiata' && info.role === 'n1' && (hasFixedMelody || notes[i].pitch < notes[i - 1].pitch)) idioms.cambiata++;
      if (hasFixedMelody && info?.type === 'dnt' && info.role === 'n1') {
        pen = scoreDoubleNeighbour(scene, line, i, pen);
      }

      // Reward authentic downward dissonant suspensions in SP4/SP5 (and ornamented SP5 §64 suspensions)!
      if ((track.role === 'sp4' || track.role === 'sp5') && info?.type === 'suspension' && info.isDissonantSuspension) {
        pen += info.resolvesUp ? -12 : -44;
        if (track.role === 'sp5' && i + 1 < notes.length && notes[i + 1].durationSteps < quarter) {
          idioms.ornamentedSus++;
        }
      }

      if (i === 0 || notes[i-1].endStep !== notes[i].startStep) {
        runStart = i;
        scalarRun = scalarDir = prevMove = 0;
        continue;
      }
      const move = notes[i].pitch - notes[i - 1].pitch;
      const dist = Math.abs(move);
      const inIdiomFigure = info?.type === 'cambiata' || info?.type === 'dnt'
        || ncts[i - 1]?.type === 'cambiata' || ncts[i - 1]?.type === 'dnt';
      totalMoves++;
      if (dist >= 1 && dist <= 2) stepCount++;
      if (dist >= 3 && !inIdiomFigure) leapCount++;

      // Discourage jagged 5th, 6th & 8ve leaps in singing lines (exempting authentic Cambiata/DNT figures!)
      const isSp3 = track.role === 'sp3';
      const isQuarterLine = isSp3 || track.role === 'sp5';
      if (!inIdiomFigure) {
        pen = scoreLeap(scene, line, i, info, move, dist, prevMove, isSp3, isQuarterLine, pen);
      }
      if (dist <= 2 && dist > 0) pen -= 4; // stepwise vocal beauty

      pen = scoreLeapReturn(line, i, move, dist, inIdiomFigure, isSp3, pen);

      // Direction reversal & scalar-arch reward
      if (prevMove !== 0 && move !== 0) {
        if (Math.sign(move) !== Math.sign(prevMove)) {
          if (!inIdiomFigure) reversals++;
          // Reward immediate opposite stepwise compensation after a leap!
          if (Math.abs(prevMove) >= 5 && dist <= 2) pen -= 14;
        }
      }

      if (dist >= 1 && dist <= 2) {
        const d = Math.sign(move);
        if (d === scalarDir) {
          scalarRun++;
          if (scalarRun >= 2 && scalarRun <= 5) pen -= 6; // smooth 3–6 note singing arch!
        } else {
          scalarDir = d;
          scalarRun = 1;
        }
      } else {
        scalarRun = 0;
        scalarDir = 0;
      }

      pen = scoreZigzag(line, i, runStart, pen);

      prevMove = move;
    }

    countFiveSix(scene, line);

    // Diminishing-returns idiom bonuses & saturation guard
    for (const count of [idioms.cambiata, idioms.dnt, idioms.ornamentedSus, idioms.fiveSix]) {
      const { bonus, saturationPenalty } = diminishingIdiomReward(count);
      tally.idiomBonus += bonus;
      pen += saturationPenalty;
    }

    pen = scoreFloridRests(scene, line, pen);

    // Excessive global wiggliness (> 52% direction changes), SP3 leap density & Wundt anti-monotony band
    if (totalMoves >= 6) {
      const revRatio = reversals / totalMoves;
      if (revRatio > 0.52) pen += Math.round((revRatio - 0.52) * 280 * salience);
      if (track.role === 'sp3') {
        const leapRatio = leapCount / totalMoves;
        if (leapRatio > 0.26) pen += Math.round((leapRatio - 0.26) * 420 * salience);
      }
      // Pearce IDyOM / Wundt complexity band: pure step-crawling with zero leaps sounds overly mechanical
      if (measures >= 6 && totalMoves >= 10 && !hasFixedMelody) {
        const stepRatio = stepCount / totalMoves;
        const maxSteps = (track.role === 'sp3' || track.role === 'sp5') ? 0.96 : 0.93;
        if (stepRatio > maxSteps) pen += 22;
      }
    }

    // Melodic ambitus (avoid flat monotone lines)
    const span = Math.max(...pitches) - Math.min(...pitches);
    const minGoodSpan = track.role === 'sp3' ? 7 : 5;
    if (span < minGoodSpan) pen += (minGoodSpan - span) * 24;

    pen = scoreInnerEconomy(scene, line, span, pen);
    pen = scoreClimax(scene, line, pen);
    pen = scoreLowPoint(scene, line, pen);
    pen = scoreDownbeatLine(scene, line, pen);
    pen = scoreRepeatedTones(scene, line, pen);
    pen = scoreBarRepetition(scene, line, pen);

    // Prefer smooth stepwise or gentle-3rd cadential arrival in upper/inner voices
    if (vId !== activeVoiceIds[activeVoiceIds.length - 1] && notes.length >= 2) {
      const cadDist = Math.abs(notes[notes.length - 1].pitch - notes[notes.length - 2].pitch);
      if (cadDist <= 2) pen -= 18;
      else if (cadDist >= 5) pen += 45 + (cadDist - 5) * 14;
    }
  }

  // 3. Step-by-step choral voice spacing, vertical dissonance purity, beat-3 clarity & outer contrary motion
  const openingBarIdx = hasTruePickup ? 1 : 0;
  for (let s = actualStart; s < actualEnd; s++) {
    const beat = (s % barSteps) / quarter;
    const m = Math.floor(s / barSteps);
    const isLastBar = m === measures - 1;
    if (m !== tally.clash.countedBar) {
      tally.clash.countedBar = m;
      tally.clash.count = 0;
    }

    pen = scoreDownbeatSonority(scene, s, beat, m, isLastBar, openingBarIdx, pen);
    pen = scoreVoiceSpacing(scene, s, beat, pen);
    pen = scoreBeatThree(scene, s, beat, isLastBar, pen);
    pen = scoreSonority(scene, s, beat, m, isLastBar, pen);
    pen = scoreOuterMotion(scene, s, beat, m, isLastBar, pen);
  }

  pen = scoreClosing(scene, pen);

  pen -= Math.min(45, tally.idiomBonus);

  pen = scoreComplementaryRhythm(scene, pen);

  // How conspicuous the remaining roughness is. Songs keep the weights they were tuned with.
  if (!hasFixedMelody) pen += earCost(piece, validation?.nctMap);

  return Math.round(pen);
}

/** Harmonic progression, modal authenticity and the colour of the chords */
function scoreHarmonies(scene, pen) {
  const {
    harmonies, keyCtx, hasFixedMelody, plainSong, hasTruePickup, barSteps, songLine, songMelody, quarter, piece,
    validation, measures,
  } = scene;
  // 1. Harmonic progression, modal authenticity & chord-color quality
  let interiorHarmonyCount = 0;
  let interiorFirstInvCount = 0;
  let consecutiveFirstInv = 0;
  for (let i = 0; i < harmonies.length; i++) {
    const ch = harmonies[i].chord;
    const isLast = i === harmonies.length - 1;
    const isPenult = i === harmonies.length - 2;
    if (!ch) continue;

    if (i > 0 && !isLast) {
      interiorHarmonyCount++;
      if (ch.inversion === 1) {
        interiorFirstInvCount++;
        consecutiveFirstInv++;
        if (consecutiveFirstInv >= 3) pen += 18;
      } else {
        consecutiveFirstInv = 0;
      }
    }

    pen = scoreChord(scene, i, ch, isLast, isPenult, pen);
    pen = scoreProgression(scene, i, ch, isLast, pen);
  }
  const firstOnset = songLine ? songMelody.notes[0].startStep : 0;
  if (songLine && (hasTruePickup || (firstOnset > 0 && firstOnset < barSteps)) && harmonies[0]?.chord) pen += upbeatChordCost(harmonies[0].chord);
  // A song breathes on a cadence: the chord under each phrase ending (before the final cadence)
  const endings = songLine ? phraseEndNotes(songMelody.notes, barSteps, quarter) : [];
  if (songLine) {
    const cadenceStart = harmonies.at(-2)?.startStep ?? 0;
    for (const note of endings) {
      const h = harmonies.find(item => note.startStep >= item.startStep && note.startStep < item.endStep);
      if (h?.chord && h.startStep < cadenceStart) pen += phraseCadenceCost(h.chord, keyCtx);
    }
  }
  // In a plain setting the chords are the music; small hints on single notes must not outweigh them.
  if (plainSong) {
    for (const harmony of harmonies) if (harmony.chord) pen += stressedToneCost(harmony, songMelody.atStep, barSteps, quarter);
    pen *= PLAIN_SONG_HARMONY_WEIGHT;
  }
  if (songLine) pen += songArrivalCost(piece, validation, endings);
  // Bass 1st-inversion corridor (ideal ~18-48% for CF; grounded <=35% for chorale/fixed melodies)
  if (measures >= 6 && interiorHarmonyCount >= 4) {
    const inv1Ratio = interiorFirstInvCount / interiorHarmonyCount;
    if (hasFixedMelody) {
      if (inv1Ratio > 0.35) pen += Math.round((inv1Ratio - 0.35) * 260);
    } else {
      if (inv1Ratio === 0) pen += 28;
      else if (inv1Ratio > 0.48) pen += Math.round((inv1Ratio - 0.48) * 140);
    }
  }
  pen = scoreCompleteChords(scene, pen);

  return pen;
}

/** The chord itself, in its place and mode */
function scoreChord(scene, i, ch, isLast, isPenult, pen) {
  const {
    keyCtx, isPhrygian, hasFixedMelody, harmonies, plainSong, hasTruePickup, barSteps, activeVoiceIds, voices,
    qPerBar, songLine, plainSetting, isModalB7, isLydian,
  } = scene;
  if (ch.quality === 'dim' && !isPenult && ch.rootDeg !== 1) pen += 68;
  if (ch.rootDeg === 2 && !keyCtx.isMinor && !isPhrygian) {
    if (hasFixedMelody) {
      pen += ch.inversion === 1 ? 250 : 210;
    } else if (ch.inversion === 1) {
      pen += 34;
    }
  }
  if (hasFixedMelody && !isLast) {
    const sameRoot = i > 0 && harmonies[i - 1].chord?.rootPc === ch.rootPc;
    if (plainSong && sameRoot) {
      // Another position of the same chord is no second chord.
    } else if (ch.rootDeg === 0 || ch.rootDeg === 3 || ch.rootDeg === 4) {
      pen += ch.inversion === 0 ? -30 : -4;
    } else if (ch.rootDeg === 5 || (ch.rootDeg === 1 && ch.inversion === 1)) {
      pen -= 8;
    }
    const isOpeningDownbeat = hasTruePickup ? harmonies[i].startStep === barSteps : i === 0;
    if (isOpeningDownbeat) {
      const melId = activeVoiceIds.find(id => voices[id].role === 'melody');
      const melStart = melId != null ? voices[melId].atStep[harmonies[i].startStep] : null;
      const tonicChord = keyCtx.chords.find(c => c.rootDeg === 0 && c.inversion === 0 && !c.isMusicaFicta);
      const tonicFits = tonicChord && (!melStart || tonicChord.pcsSet.has(mod12(melStart.pitch)));
      if (tonicFits && (ch.rootDeg !== 0 || ch.inversion !== 0)) pen += 420;
    }
    // Penalize gratuitous mid-bar splits over a sustained melody note
    if (harmonies[i].startStep % barSteps !== 0 && !isPenult) {
      const melId = activeVoiceIds.find(id => voices[id].role === 'melody');
      const melAtSplit = melId != null ? voices[melId].atStep[harmonies[i].startStep] : null;
      if (melAtSplit && !melAtSplit.isOnset) pen += 180;
      // Nor should a bar be divided just to collect good chords. Chords tied over a barline are exempt.
      const bar = Math.floor(harmonies[i].startStep / barSteps) * barSteps;
      const carried = harmonies[i].endStep > bar + barSteps || harmonies[i - 1]?.startStep < bar;
      if (plainSong && !carried) pen += qPerBar === 3 ? 60 : 30;
    }
  }
  if (songLine && !isLast) pen += songChordColorCost(ch, isPenult, activeVoiceIds.length, plainSetting);
  if (ch.rootDeg === 6 && !isPenult) {
    pen += (isModalB7 && ch.quality === 'major') ? -6 : 32;
  }
  if (isPhrygian && !isLast && (ch.rootDeg === 1 || ch.rootDeg === 3)) pen -= 8;
  if (isLydian && !isLast && ch.rootDeg === 1) pen -= 6;
  if (isPenult) {
    if (isPhrygian && ch.rootDeg === 6) pen -= 20;
    else if (ch.rootDeg === 4 && ch.inversion === 0 && !ch.isSeventh) pen -= 24;
    if (ch.usesFictaLeadingTone && keyCtx.fictaRaised7Pc != null) {
      const soundedLt = activeVoiceIds.some(id => {
        for (let s = harmonies[i].startStep; s < harmonies[i].endStep; s++) {
          const st = voices[id].atStep[s];
          if (st && mod12(st.pitch) === keyCtx.fictaRaised7Pc) return true;
        }
        return false;
      });
      pen += soundedLt ? -55 : 65;
    }
  }
  if (isLast && ch.isPicardy && keyCtx.fictaPicardyPc != null) {
    const soundedPicardy = activeVoiceIds.some(id => {
      const st = voices[id].atStep[harmonies[i].startStep];
      return st && mod12(st.pitch) === keyCtx.fictaPicardyPc;
    });
    pen += soundedPicardy ? (isPhrygian ? -45 : -35) : 65;
  }
  return pen;
}

/** The step from the chord before */
function scoreProgression(scene, i, ch, isLast, pen) {
  const { harmonies, isModalB7, keyCtx, hasFixedMelody } = scene;
  if (i > 0) {
    const prev = harmonies[i - 1].chord;
    if (prev) {
      const degMove = (ch.rootDeg - prev.rootDeg + 7) % 7;
      if (degMove === 3) pen -= 16; // down a 5th
      else if (degMove === 1) pen -= 10; // up a 2nd
      else if (degMove === 5) pen -= 8;  // down a 3rd
      else if (isModalB7 && prev.rootDeg === 0 && ch.rootDeg === 6) pen -= 6; // modal I -> bVII
      else if (prev.rootDeg === 4 && ch.rootDeg === 3) pen += (keyCtx.isAncient ? 10 : 38); // V -> IV
      if (prev.quality === 'dim' && ch.rootDeg !== 0 && ch.rootDeg !== 5) {
        pen += hasFixedMelody ? 140 : 45; // vii°6 wants to resolve to I (or vi), not wander to ii/IV!
      }

      // Ping-pong oscillation `H_{i-2} === H_i` (idiomatic for I-V-I / I-IV-I in fixed-melody harmonizations!)
      if (i >= 2 && !isLast && harmonies[i - 2].chord?.rootDeg === ch.rootDeg && prev.rootDeg !== ch.rootDeg) {
        const isPrimaryOsc = hasFixedMelody
          && (ch.rootDeg === 0 || prev.rootDeg === 0)
          && (ch.rootDeg === 0 || ch.rootDeg === 3 || ch.rootDeg === 4 || ch.rootDeg === 5)
          && (prev.rootDeg === 0 || prev.rootDeg === 3 || prev.rootDeg === 4 || prev.rootDeg === 5);
        if (!isPrimaryOsc) pen += 75;
      }
    }
  }
  return pen;
}

/** Under a given melody every chord should be complete, the first and last bars included */
function scoreCompleteChords(scene, pen) {
  const { hasFixedMelody, activeVoiceIds, harmonies, voices, validation, keyCtx } = scene;
  // Fixed-melody chord completeness across all harmonies (root/3rd/5th clarity, including first & last bars)
  if (hasFixedMelody && activeVoiceIds.length >= 3 && harmonies.length >= 2) {
    for (let hIdx = 0; hIdx < harmonies.length; hIdx++) {
      const h = harmonies[hIdx];
      if (!h?.chord) continue;
      let ctMask = 0;
      let soundingCount = 0;
      for (const vId of activeVoiceIds) {
        const st = voices[vId].atStep[h.startStep];
        if (!st) continue;
        soundingCount++;
        const info = validation?.nctMap?.get(vId)?.[st.noteIndex];
        if (isChordToneAtStep(info, h.startStep)) ctMask |= 1 << mod12(st.pitch);
        else if (info?.type === 'suspension' && info.resPitch != null) ctMask |= 1 << mod12(info.resPitch);
      }
      if (soundingCount >= 3) {
        const hasRoot = (ctMask & (1 << h.chord.rootPc)) !== 0;
        const hasThird = (ctMask & (1 << h.chord.thirdPc)) !== 0;
        const hasFifth = (ctMask & (1 << h.chord.fifthPc)) !== 0;
        const isEdge = hIdx === 0 || hIdx === harmonies.length - 1;
        const allowOpenFinal = hIdx === harmonies.length - 1 && keyCtx.isAncient;
        if (!hasRoot) pen += h.chord.inversion === 1 ? 360 : 240;
        if (!hasThird && !allowOpenFinal) pen += isEdge ? 320 : 180;
        if (!hasFifth && !h.chord.isSeventh && soundingCount >= 4) pen += 140;
      }
    }
  }
  return pen;
}

/** A double neighbour that grinds against no chord tone (§68) */
function scoreDoubleNeighbour(scene, line, i, pen) {
  const { activeVoiceIds, voices, validation } = scene;
  const { notes, vId, idioms } = line;
  let harshDnt = false;
  for (const dIdx of [i, i + 1]) {
    const dn = notes[dIdx];
    if (!dn) continue;
    for (const oId of activeVoiceIds) {
      if (oId === vId) continue;
      const ost = voices[oId].atStep[dn.startStep];
      if (!ost) continue;
      const oInfo = validation?.nctMap?.get(oId)?.[ost.noteIndex];
      if (!isChordToneAtStep(oInfo, dn.startStep)) continue;
      const rawD = Math.abs(dn.pitch - ost.pitch);
      if (rawD === 1 || rawD === 13 || mod12(rawD) === 11) { harshDnt = true; break; }
    }
    if (harshDnt) break;
  }
  if (!harshDnt) {
    idioms.dnt++;
    // §68 GRAY: DNT sounds better with stepwise approach into n1 and stepwise departure after n4
    if (i > 0) {
      const inD = notes[i].pitch - notes[i - 1].pitch;
      if (Math.abs(inD) >= 1 && Math.abs(inD) <= 2) {
        pen -= 6;
        if (i + 1 < notes.length && Math.sign(inD) === Math.sign(notes[i + 1].pitch - notes[i].pitch)) pen -= 4;
      }
    }
    if (i + 4 < notes.length) {
      const outD = notes[i + 4].pitch - notes[i + 3].pitch;
      if (Math.abs(outD) >= 1 && Math.abs(outD) <= 2) pen -= 6;
    }
  }
  return pen;
}

/** Wide leaps, and the laws of the quarter-note line (Jeppesen) */
function scoreLeap(scene, line, i, info, move, dist, prevMove, isSp3, isQuarterLine, pen) {
  const { quarter, barSteps, qPerBar } = scene;
  const { vId, salience, notes, ncts } = line;
  if (dist >= 12) pen += Math.round((vId === 3 ? 75 : 135) * salience);
  else if (dist >= 8) pen += Math.round((isSp3 ? 115 : 68) * salience);
  else if (dist === 7) pen += Math.round((isSp3 ? 44 : (vId === 3 ? 10 : 20)) * salience);
  else if (dist === 5) pen += Math.round((isSp3 ? 18 : 10) * salience);

  // Jeppesen quarter-note laws & anti-classical broken-triad guard
  if (isQuarterLine && notes[i - 1].durationSteps === quarter) {
    const prevBeat = (notes[i - 1].startStep % barSteps) / quarter;
    const strongBeat = qPerBar === 4 ? (prevBeat === 0 || prevBeat === 2) : (prevBeat === 0);
    if (strongBeat && move >= 3) {
      pen += Math.round((move >= 5 ? 68 : 46) * salience);
    }
    if (prevMove > 0 && prevMove <= 2 && move >= 4) {
      pen += Math.round(40 * salience); // ascending step-then-leap
    }
  }
  if (i >= 2 && Math.abs(prevMove) >= 3 && dist >= 3 && Math.sign(prevMove) === Math.sign(move)) {
    const ct0 = isChordToneAtStep(ncts[i - 2], notes[i - 2].startStep);
    const ct1 = isChordToneAtStep(ncts[i - 1], notes[i - 1].startStep);
    const ct2 = isChordToneAtStep(info, notes[i].startStep);
    if (ct0 && ct1 && ct2) pen += Math.round(46 * salience); // avoid classical broken-chord arpeggios
  }
  return pen;
}

/** After a leap, the more so towards the edge of the range, the line should turn back by step (§25, von Hippel & Huron) */
function scoreLeapReturn(line, i, move, dist, inIdiomFigure, isSp3, pen) {
  const { notes, voiceMid, salience } = line;
  // §25 + von Hippel & Huron (2000) tessitura-sensitive post-leap compensation
  if (dist >= 5 && notes[i+1]?.startStep === notes[i].endStep && !inIdiomFigure) {
    const nextMove = notes[i + 1].pitch - notes[i].pitch;
    const revStep = Math.sign(nextMove) === -Math.sign(move) && Math.abs(nextMove) <= 2;
    if (!revStep) {
      const distFromMidBefore = Math.abs(notes[i - 1].pitch - voiceMid);
      const distFromMidAfter = Math.abs(notes[i].pitch - voiceMid);
      const edgeLeap = distFromMidAfter > distFromMidBefore && distFromMidAfter >= 4;
      const centerLeap = distFromMidAfter + 2 < distFromMidBefore;
      const tessFactor = edgeLeap ? 1.25 : (centerLeap ? 0.75 : 1.0);
      if (dist >= 7) {
        pen += Math.round((isSp3 ? 55 : 28) * tessFactor * salience);
      } else if (edgeLeap) {
        pen += Math.round(14 * salience);
      }
    }
  }
  return pen;
}

/** Lines going back and forth (cambiata and double neighbour are idioms and exempt) */
function scoreZigzag(line, i, runStart, pen) {
  const { ncts, notes } = line;
  // Immediate sawtooth / wiggle `A -> B -> A -> B` (exempt DNT/Cambiata idioms)
  if (i - runStart >= 3) {
    const hasIdiom = [i - 3, i - 2, i - 1, i].some(idx => ncts[idx]?.type === 'dnt' || ncts[idx]?.type === 'cambiata');
    const p0 = notes[i - 3].pitch, p1 = notes[i - 2].pitch, p2 = notes[i - 1].pitch, p3 = notes[i].pitch;
    if (!hasIdiom && p0 === p2 && p1 === p3 && p0 !== p1) {
      pen += 82;
    }
  }

  // Local 3-reversal zigzag (`up-down-up-down` across 5 notes, exempt DNT/Cambiata idioms)
  if (i - runStart >= 4) {
    const hasIdiom = [i - 4, i - 3, i - 2, i - 1, i].some(idx => ncts[idx]?.type === 'dnt' || ncts[idx]?.type === 'cambiata');
    const d1 = Math.sign(notes[i - 3].pitch - notes[i - 4].pitch);
    const d2 = Math.sign(notes[i - 2].pitch - notes[i - 3].pitch);
    const d3 = Math.sign(notes[i - 1].pitch - notes[i - 2].pitch);
    const d4 = Math.sign(notes[i].pitch - notes[i - 1].pitch);
    if (!hasIdiom && d1 !== 0 && d2 === -d1 && d3 === -d2 && d4 === -d3) {
      pen += 42;
    }
  }
  return pen;
}

/** 5-6 exchanges above the bass between neighbouring chord tones */
function countFiveSix(scene, line) {
  const { activeVoiceIds, voices, keyCtx } = scene;
  const { vId, notes, idioms } = line;
  // 5-6 exchange check above Bass between consecutive chord-tone steps
  const botIdForVoice = activeVoiceIds[activeVoiceIds.length - 1];
  if (vId !== botIdForVoice) {
    const botTrack = voices[botIdForVoice];
    for (let i = 1; i < notes.length; i++) {
      const prevNote = notes[i - 1];
      const currNote = notes[i];
      if (prevNote.endStep !== currNote.startStep || currNote.pitch - prevNote.pitch < 1 || currNote.pitch - prevNote.pitch > 2) continue;
      const bPrev = botTrack.atStep[prevNote.startStep];
      const bCurr = botTrack.atStep[currNote.startStep];
      if (!bPrev || !bCurr || currNote.pitch <= bCurr.pitch || prevNote.pitch <= bPrev.pitch) continue;
      if (bCurr.pitch !== bPrev.pitch && (bCurr.pitch - bPrev.pitch < 1 || bCurr.pitch - bPrev.pitch > 2)) continue;
      const g1 = analyzeInterval(bPrev.pitch, prevNote.pitch, keyCtx).simpleGeneric;
      const g2 = analyzeInterval(bCurr.pitch, currNote.pitch, keyCtx).simpleGeneric;
      if (g1 === 5 && g2 === 6) idioms.fiveSix++;
    }
  }
}

/** Species 5 should not run into a long untied note, nor stop dead after quarters */
function scoreFloridRests(scene, line, pen) {
  const { quarter, measures, barSteps, activeVoiceIds, voices } = scene;
  const { track, notesByBar, vId } = line;
  // SP5 interior untied long ending & Jeppesen Anti-Dead-Stop after quarter runs
  if (track.role === 'sp5' && quarter >= 2) {
    for (let m = 1; m < measures - 1; m++) {
      const mStart = m * barSteps;
      const barNotes = notesByBar[m];
      if (barNotes.length >= 2) {
        const lastInBar = barNotes[barNotes.length - 1];
        if (lastInBar.endStep <= mStart + barSteps && lastInBar.durationSteps >= 2 * quarter && !lastInBar.crossesBarline) pen += 24;
      }
      const firstInBar = barNotes[0];
      if (firstInBar && firstInBar.startStep === mStart && firstInBar.durationSteps >= 2 * quarter) {
        const prevBar = notesByBar[m - 1];
        const prev1 = prevBar[prevBar.length - 1];
        const prev2 = prevBar[prevBar.length - 2];
        if (prev1 && prev2 && prev1.endStep === mStart && prev2.endStep === prev1.startStep
          && prev1.durationSteps <= quarter && prev2.durationSteps <= quarter) {
          const otherMovesBeat2 = activeVoiceIds.some(oId => oId !== vId && voices[oId].atStep[mStart + quarter]?.isOnset);
          pen += otherMovesBeat2 ? 24 : 62;
        }
      }
    }
  }
  return pen;
}

/** Quiet inner voices move little (Tymoczko), but do not stand still */
function scoreInnerEconomy(scene, line, span, pen) {
  const { activeVoiceIds, topId, botId } = scene;
  const { vId, track, notes } = line;
  // Tymoczko L1 voice-leading economy for quiet inner SP1/SP4 voices (guarded against stagnation)
  if (activeVoiceIds.length >= 4 && vId !== topId && vId !== botId && (track.role === 'sp1' || track.role === 'sp4') && span >= 5) {
    let l1Bonus = 0;
    for (let i = 1; i < notes.length - 1; i++) {
      const winStart = Math.max(0, i - 2);
      const winEnd = Math.min(notes.length, i + 3);
      let wMin = Infinity, wMax = -Infinity;
      for (let k = winStart; k < winEnd; k++) {
        if (notes[k].pitch < wMin) wMin = notes[k].pitch;
        if (notes[k].pitch > wMax) wMax = notes[k].pitch;
      }
      if (wMax - wMin <= 3) continue;
      const d = Math.abs(notes[i].pitch - notes[i - 1].pitch);
      if (d <= 2) l1Bonus += 4;
      else if (d >= 5) pen += 14;
    }
    pen -= Math.min(24, l1Bonus);
  }
  return pen;
}

/** A single clear climax (G32_CLIMAX / Y32_MELODY) on a good beat, and not shared with other voices */
function scoreClimax(scene, line, pen) {
  const { barSteps, totalSteps, measures, tally, quarter, qPerBar, topId, botId } = scene;
  const { pitches, notes, vId } = line;
  // Reward single clear climax in every voice (matching G32_CLIMAX / Y32_MELODY) + Jeppesen High-Note Law
  const hi = Math.max(...pitches);
  const climaxNotes = notes.filter(n => n.pitch === hi);
  if (climaxNotes.length === 1) {
    const cn = climaxNotes[0];
    const step = cn.startStep;
    const measure = Math.floor(step / barSteps);
    const pos = step / totalSteps;
    if ((measure <= 1 && pos < 0.22) || measure === measures - 1) pen += 55;
    else pen -= pos >= 0.35 && pos <= 0.85 ? 28 : 16;
    const previousClimaxes = tally.climaxesByMeasure.get(measure) || 0;
    pen += previousClimaxes * 28;
    tally.climaxesByMeasure.set(measure, previousClimaxes + 1);
    // Jeppesen metric/durational climax law: prefer strong or long apex, avoid fleeting weak short climax
    const cBeat = (step % barSteps) / quarter;
    const weakClimaxBeat = qPerBar === 4 ? (cBeat % 2 !== 0) : (cBeat !== 0);
    if (weakClimaxBeat && cn.durationSteps <= quarter) {
      pen += (vId === topId ? 54 : 38);
    } else if (cBeat === 0 || cn.durationSteps >= 2 * quarter) {
      pen -= 14;
    }
    const cIdx = notes.indexOf(cn);
    if (cIdx > 0 && cIdx < notes.length - 1) {
      const inLeap = notes[cIdx].pitch - notes[cIdx - 1].pitch;
      const outLeap = notes[cIdx].pitch - notes[cIdx + 1].pitch;
      if (inLeap > 4 && outLeap > 4) pen += 14;
      else if (vId !== botId && outLeap >= 4) pen += 26;
    }
  } else {
    pen += (climaxNotes.length - 1) * 28;
  }
  return pen;
}

/** A single, well-placed low point of the bass */
function scoreLowPoint(scene, line, pen) {
  const { botId, measures, totalSteps } = scene;
  const { vId, pitches, notes } = line;
  // Bass low-point arch (Huron/Schenker): reward unique well-placed Bass nadir in [0.30..0.92]
  if (vId === botId && measures >= 6) {
    const lo = Math.min(...pitches);
    const lowNotes = notes.filter(n => n.pitch === lo);
    if (lowNotes.length === 1) {
      const lPos = lowNotes[0].startStep / totalSteps;
      if (lPos >= 0.30 && lPos <= 0.92) pen -= 18;
    }
  }
  return pen;
}

/** The line of the downbeats (Zug) and varied contours (Tinctoris: varietas) */
function scoreDownbeatLine(scene, line, pen) {
  const { measures, barSteps, hasFixedMelody } = scene;
  const { track, notesByBar } = line;
  // Schenkerian structural downbeat line (Zug) & Tinctoris Varietas (transposed contour clones)
  if ((track.role === 'sp2' || track.role === 'sp3' || track.role === 'sp5') && measures >= 5) {
    const b1Pitches = [];
    for (let m = 1; m < measures - 1; m++) {
      const st = track.atStep[m * barSteps];
      b1Pitches.push(st?.pitch ?? null);
    }
    let zugBonus = 0;
    let zugRun = 0;
    let zugDir = 0;
    for (let k = 1; k < b1Pitches.length; k++) {
      if (b1Pitches[k] == null || b1Pitches[k-1] == null) {
        zugDir = zugRun = 0;
        continue;
      }
      const dm = b1Pitches[k] - b1Pitches[k - 1];
      if (Math.abs(dm) >= 1 && Math.abs(dm) <= 2) {
        const d = Math.sign(dm);
        if (d === zugDir) {
          zugRun++;
          if (zugRun >= 2) zugBonus += 8;
        } else {
          zugDir = d;
          zugRun = 1;
        }
      } else {
        zugDir = 0;
        zugRun = 0;
      }
      if (k >= 3 && b1Pitches[k] === b1Pitches[k - 2] && b1Pitches[k - 1] === b1Pitches[k - 3] && b1Pitches[k] !== b1Pitches[k - 1]) {
        pen += 34; // Beat-1 structural oscillation
      }
    }
    pen -= Math.min(24, zugBonus);

    if ((track.role === 'sp3' || track.role === 'sp5') && measures >= 6) {
      const contourCounts = new Map();
      for (let m = 0; m < measures - 1; m++) {
        const seq = notesByBar[m];
        if (seq.length >= 4) {
          const sig = `${Math.sign(seq[1].pitch - seq[0].pitch)},${Math.sign(seq[2].pitch - seq[1].pitch)},${Math.sign(seq[3].pitch - seq[2].pitch)}`;
          contourCounts.set(sig, (contourCounts.get(sig) || 0) + 1);
        }
      }
      const cloneFactor = hasFixedMelody ? 0.5 : 1.0;
      for (const cnt of contourCounts.values()) {
        if (cnt >= 3) pen += Math.round((cnt - 2) * 32 * cloneFactor);
      }
    }
  }
  return pen;
}

/** One tone dominating a moving voice; in a chorale, tones struck again without the song */
function scoreRepeatedTones(scene, line, pen) {
  const { choraleSong, heldBars, barSteps, piece, botId, songMelody } = scene;
  const { track, pitches, vId, notes } = line;
  // Discourage pitch hammering (single pitch dominating > 20% of a florid line)
  if (!choraleSong && (track.role === 'sp2' || track.role === 'sp3' || track.role === 'sp5') && pitches.length >= 8) {
    const pCounts = new Map();
    for (const p of pitches) pCounts.set(p, (pCounts.get(p) || 0) + 1);
    for (const c of pCounts.values()) {
      const excess = c - Math.max(3, Math.floor(pitches.length * 0.2));
      if (excess > 0) pen += excess * 26;
    }
  }

  // Chord parts strike a tone again only with the song; otherwise the common tone lies.
  if (choraleSong) {
    // Under a tied note of the song the whole chord lies over the barline.
    for (const [m, held] of heldBars.entries()) {
      const barline = m * barSteps;
      if (held && track.atStep[barline]?.isOnset && piece.harmonyAtStep[barline]?.startStep < barline) pen += vId === botId ? 120 : 60;
    }
    for (let i = 1; i < notes.length; i++) {
      if (notes[i].pitch === notes[i - 1].pitch && notes[i].startStep % barSteps !== 0
        && !songMelody.atStep[notes[i].startStep]?.isOnset) pen += 40;
    }
  }
  return pen;
}

/** Moving voices should not repeat a bar */
function scoreBarRepetition(scene, line, pen) {
  const { choraleSong, measures } = scene;
  const { track, notesByBar } = line;
  // Discourage monotonous bar-to-bar identical motif repetition ANYWHERE in florid voices (SP2/SP3)
  if (!choraleSong && (track.role === 'sp2' || track.role === 'sp3' || track.role === 'sp5')) {
    const barSigs = [];
    for (let m = 0; m < measures - 1; m++) {
      barSigs.push(notesByBar[m].map(n => n.pitch));
    }
    for (let m = 1; m < barSigs.length; m++) {
      const curr = barSigs[m];
      if (curr.length < 2) continue;
      for (let prevM = 0; prevM < m; prevM++) {
        const prev = barSigs[prevM];
        if (curr.length === prev.length && curr.every((p, idx) => p === prev[idx])) {
          pen += (prevM === m - 1) ? 145 : (prevM === m - 2 ? 95 : 75);
        } else if (prevM === m - 1 && curr.length >= 3 && prev.length >= 3 && curr[0] === prev[0] && curr[1] === prev[1] && curr[2] === prev[2]) {
          pen += 58;
        }
      }
    }
  }
  return pen;
}

/** Sonority on interior downbeats: imperfect consonances in two voices, good doublings in four */
function scoreDownbeatSonority(scene, s, beat, m, isLastBar, openingBarIdx, pen) {
  const { activeVoiceIds, voices, topId, botId, hasFixedMelody, piece } = scene;
  // 3a-extra: Interior downbeat sonority (2v imperfect consonance preference; 4-5v doubling hierarchy)
  if (beat === 0 && m > openingBarIdx && !isLastBar) {
    if (activeVoiceIds.length === 2) {
      const uSt = voices[topId].atStep[s];
      const lSt = voices[botId].atStep[s];
      if (uSt && lSt) {
        const ivm = mod12(Math.abs(uSt.pitch - lSt.pitch));
        if (ivm === 3 || ivm === 4 || ivm === 8 || ivm === 9) pen -= 26;
        else if (ivm === 0) pen += hasFixedMelody ? 68 : 28;
        else if (ivm === 7) pen += hasFixedMelody ? 28 : 22;
      }
    } else if (activeVoiceIds.length >= 4) {
      const h = piece.harmonyAtStep?.[s];
      const ch = h?.chord;
      if (ch && !ch.isSeventh) {
        let rootCnt = 0, thirdCnt = 0;
        for (const vId of activeVoiceIds) {
          const st = voices[vId].atStep[s];
          if (!st) continue;
          const pc = mod12(st.pitch);
          if (pc === ch.rootPc) rootCnt++;
          else if (pc === ch.thirdPc) thirdCnt++;
        }
        if (ch.inversion === 0) {
          if (rootCnt >= 2) pen -= 6;
          if (thirdCnt >= 2) {
            const tSt = voices[topId].atStep[s], bSt = voices[botId].atStep[s];
            const outerThird = tSt && bSt && mod12(tSt.pitch) === ch.thirdPc && mod12(bSt.pitch) === ch.thirdPc;
            pen += ch.quality === 'major' ? (outerThird ? 26 : 18) : 6;
          }
        } else if (ch.inversion === 1 && thirdCnt >= 2) {
          if (ch.rootDeg === 1 || ch.rootDeg === 6) pen -= 8;
          else if (ch.quality === 'major') pen += 16;
        }
      }
    }
  }
  return pen;
}

/** Choral spacing and voice crossing, above all below the bass */
function scoreVoiceSpacing(scene, s, beat, pen) {
  const { activeVoiceIds, voices, botId, quarter } = scene;
  // 3a. Choral spacing & voice-crossing avoidance on EVERY beat (especially prevent crossing below Bass!)
  for (let idx = 0; idx < activeVoiceIds.length - 1; idx++) {
    const u = activeVoiceIds[idx];
    const l = activeVoiceIds[idx + 1];
    const uSt = voices[u].atStep[s];
    const lSt = voices[l].atStep[s];
    if (!uSt || !lSt) continue;
    if (lSt.pitch > uSt.pitch) {
      pen += ((l === botId) ? 240 : 48) / quarter; // Strongly avoid Tenor crossing below Bass!
    } else if (isAdjacentUpperPair(u, l)) {
      const gap = uSt.pitch - lSt.pitch;
      if (gap > 12) pen += ((beat === 0 ? 34 : 16) + (gap - 12) * (beat === 0 ? 8 : 4)) / quarter;
    }
  }
  return pen;
}

/** Harmonic clarity on a strong beat 3: no two foreign notes at once */
function scoreBeatThree(scene, s, beat, isLastBar, pen) {
  const { activeVoiceIds, voices, hasFixedMelody, validation, foreignNotesMoveAsOne } = scene;
  // 3b. Strong Beat-3 harmonic clarity (avoid 2+ simultaneous NCTs on Beat 3, incl. fixed melody!)
  if (beat === 2 && !isLastBar) {
    let beat3Ncts = 0;
    let beat3EditableNcts = 0;
    for (const vId of activeVoiceIds) {
      const st = voices[vId].atStep[s];
      if (!st || voices[vId].role === 'cantus') continue;
      if (!hasFixedMelody && voices[vId].role === 'melody') continue;
      const info = validation?.nctMap?.get(vId)?.[st.noteIndex];
      if (info && !isChordToneAtStep(info, s)) {
        beat3Ncts++;
        if (voices[vId].role !== 'melody') beat3EditableNcts++;
      }
    }
    if (beat3Ncts >= 2 && beat3EditableNcts >= 1 && !foreignNotesMoveAsOne(s)) pen += hasFixedMelody ? 280 : 210;
  }
  return pen;
}

/** What sounds together at this step */
function scoreSonority(scene, s, beat, m, isLastBar, pen) {
  const { activeVoiceIds, voices, validation, tally, hasFixedMelody, piece, quarter, foreignNotesMoveAsOne } = scene;
  // 3c. Pairwise dissonance beauty: harsh minor 2nds/9ths, M7, clashing simultaneous NCTs, bass dissonances, hollow Beat-3 triads
  const sounding = [];
  for (const vId of activeVoiceIds) {
    const st = voices[vId].atStep[s];
    if (st) sounding.push({ vId, st, info: validation?.nctMap?.get(vId)?.[st.noteIndex] });
  }
  if (sounding.length >= 2) {
    let lowest = sounding[0];
    let nonSusNctCount = 0;
    let activeSusCount = 0;
    tally.dissPairs = 0;
    for (const x of sounding) {
      if (x.st.pitch < lowest.st.pitch) lowest = x;
      if (x.info && !isChordToneAtStep(x.info, s)) {
        if (x.info.type === 'suspension' && x.info.isDissonantSuspension && s >= x.info.susStep) activeSusCount++;
        else nonSusNctCount++;
      }
    }
    if (hasFixedMelody && nonSusNctCount >= 3 && sounding.some(x => x.st.isOnset)) {
      pen += 420;
    }
    // Double dissonant suspension obscures chord identity (e.g. rootless 9th chord)
    if (activeSusCount >= 2 && sounding.some(x => x.st.isOnset || x.info?.susStep === s)) {
      pen += hasFixedMelody ? 180 : 75;
    }
    // Hollow mid-bar Beat-3 triad missing its 3rd (all voices are chord tones -> open 5th hole)
    if (beat === 2 && m > 0 && !isLastBar && sounding.length >= 3 && nonSusNctCount === 0 && activeSusCount === 0) {
      const ch3 = piece.harmonyAtStep?.[s]?.chord;
      if (hasFixedMelody && ch3 && !sounding.some(x => mod12(x.st.pitch) === ch3.thirdPc)) pen += 220;
    }

    for (let i = 0; i < sounding.length; i++) {
      for (let j = i + 1; j < sounding.length; j++) {
        const a = sounding[i];
        const b = sounding[j];
        if (!a.st.isOnset && !b.st.isOnset && beat !== 0) {
          if (activeVoiceIds.length >= 3 && (a.info?.susStep === s || b.info?.susStep === s)) {
            const low = Math.min(a.st.pitch, b.st.pitch);
            pen += overlapCost(a,b,s,quarter,Math.abs(a.st.pitch-b.st.pitch)%12,low === lowest.st.pitch);
          }
          continue;
        }

        pen = scoreSoundingPair(scene, a, b, lowest, s, beat, m, isLastBar, pen);
      }
    }
    // Two+ mutually consonant NCTs that still create >=2 dissonant clashes against chord tones/Bass
    if (nonSusNctCount >= 2 && tally.dissPairs >= 2 && sounding.some(x => x.st.isOnset) && !foreignNotesMoveAsOne(s)) {
      pen += hasFixedMelody ? 220 : 95;
    }
  }
  return pen;
}

/** Two voices sounding together: rubs, masking in the depth, thin unisons */
function scoreSoundingPair(scene, a, b, lowest, s, beat, m, isLastBar, pen) {
  const { activeVoiceIds, quarter, tally, hasFixedMelody, voices } = scene;
  const lo = Math.min(a.st.pitch, b.st.pitch);
  const hi = Math.max(a.st.pitch, b.st.pitch);
  const rawDist = hi - lo;
  const semiMod = mod12(rawDist);
  const aIsNct = a.info && !isChordToneAtStep(a.info, s);
  const bIsNct = b.info && !isChordToneAtStep(b.info, s);
  const involvesBass = lo === lowest.st.pitch;

  // Unnecessary upbeat unisons (especially with Bass)
  if (rawDist === 0 && beat !== 0 && !isLastBar) {
    pen += involvesBass ? 115 : 55;
  }
  // Psychoacoustic Lower-Interval Limit / Minimum Masking (Huron / Harrison & Pearce)
  if (lo < 55 && rawDist <= 7) {
    pen += Math.round(lowerIntervalMaskingCost(lo, hi, beat === 0) * (beat === 0 ? 1 : 0.7));
  }
  // Harsh tight minor-2nd crush (e.g. Bass E3-F3 or B3-C4)
  if (rawDist === 1) {
    pen += involvesBass ? (beat === 0 ? 360 : (beat === 2 ? 240 : 160)) : (beat === 2 ? 200 : 120);
  }
  // Two simultaneous non-chord tones grinding in a dissonance (2nd, 7th, 9th, tritone)
  const suspension = (aIsNct && a.info.type === 'suspension') || (bIsNct && b.info.type === 'suspension');
  if (aIsNct && bIsNct && activeVoiceIds.length >= 3 && (a.st.isOnset || b.st.isOnset || a.info.susStep===s || b.info.susStep===s)) {
    pen += overlapCost(a,b,s,quarter,semiMod,involvesBass);
  }
  const isPairDiss = semiMod === 1 || semiMod === 2 || semiMod === 6 || semiMod === 10 || semiMod === 11 || (semiMod === 5 && involvesBass);
  if (isPairDiss && (aIsNct || bIsNct) && !suspension) tally.dissPairs++;
  if (aIsNct && bIsNct && !suspension) {
    if (semiMod === 1 || semiMod === 2 || semiMod === 6 || semiMod === 10 || semiMod === 11) {
      if (hasFixedMelody) {
        pen += (semiMod === 1 || semiMod === 11 || semiMod === 6) ? 420 : (rawDist <= 2 ? 320 : 240);
      } else {
        pen += rawDist <= 2 ? 280 : 165;
      }
    } else if (hasFixedMelody && semiMod === 5 && involvesBass) {
      pen += 220;
    }
  } else if ((aIsNct !== bIsNct) && !suspension && isPairDiss) {
    const nctSide = aIsNct ? a : b;
    const ctSide = aIsNct ? b : a;
    if (activeVoiceIds.length === 2) {
      pen = scoreBareDissonance(scene, a, b, nctSide, ctSide, lowest, s, m, rawDist, semiMod, pen);
    } else if (voices[nctSide.vId].role !== 'melody') {
      // Harsh non-suspension NCT vs chord-tone clashes (m9, M7, close M2, long Bass NCT)
      if (rawDist === 13) pen += hasFixedMelody ? 180 : 85;
      else if (semiMod === 11) pen += hasFixedMelody ? (involvesBass ? 160 : 110) : (involvesBass ? 65 : 35);
      else if (semiMod === 6 && involvesBass) pen += hasFixedMelody ? 130 : 50;
      else if (rawDist === 2) pen += hasFixedMelody ? 85 : 30;
      if (nctSide.vId === lowest.vId && nctSide.st.span.durationSteps >= 2 * quarter) {
        pen += hasFixedMelody ? 120 : 45;
      }
    }
  }
  // Strong Beat-3 dissonance against Bass (4th/2nd/7th/9th)
  if (beat === 2 && involvesBass && (semiMod === 5 || semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11)) {
    if (!suspension) pen += (voices[lowest.vId].role === 'sp4' ? 135 : 85);
  }
  return pen;
}

/** A dissonance off the suspension in two voices, with no third voice to explain it */
function scoreBareDissonance(scene, a, b, nctSide, ctSide, lowest, s, m, rawDist, semiMod, pen) {
  const { quarter, hasFixedMelody, voices, tally } = scene;
  // §46B & 2-voice weak-beat dissonance clarity: without a 3rd voice, M7/m9/m2/tritone/P4 and
  // simultaneous-onset or consecutive weak-beat dissonances sound stark — penalize whether NCT is
  // in the companion OR in the fixed melody (so the companion chooses a consonant counter-pitch!).
  const overlap = Math.min(a.st.span.endStep, b.st.span.endStep) - s;
  const longOverlap = overlap >= quarter;
  const bothOnset = a.st.isOnset && b.st.isOnset;
  const scale2v = hasFixedMelody ? 1.0 : 0.45;
  if (rawDist === 1 || rawDist === 13) pen += Math.round((longOverlap ? 340 : 240) * scale2v);
  else if (semiMod === 11) pen += Math.round((longOverlap ? 290 : 200) * scale2v);
  else if (semiMod === 6) pen += Math.round((longOverlap ? 250 : 175) * scale2v);
  else if (semiMod === 5) pen += Math.round((longOverlap ? 150 : 95) * scale2v);
  else if (rawDist === 2) pen += Math.round((longOverlap ? 145 : 95) * scale2v);
  else if (semiMod === 2 || semiMod === 10) pen += Math.round((longOverlap ? 105 : 55) * scale2v);
  if (bothOnset) pen += Math.round(145 * scale2v);
  if (voices[nctSide.vId].role !== 'melody' && nctSide.vId === lowest.vId && nctSide.st.span.durationSteps >= 2 * quarter) {
    pen += Math.round(125 * scale2v);
  }
  // Neighbor tone oscillating off a hollow octave/5th (e.g. 8ve -> M9 -> 8ve)
  if (voices[nctSide.vId].role !== 'melody' && nctSide.info?.type === 'neighbor') {
    const prevN = voices[nctSide.vId].notes[nctSide.st.noteIndex - 1];
    if (prevN) {
      const anchorIv = mod12(Math.abs(ctSide.st.pitch - prevN.pitch));
      if (anchorIv === 0 || anchorIv === 7) pen += Math.round(135 * scale2v);
    }
  }
  // Consecutive or repeated weak-beat dissonances in the same bar in 2v
  if (tally.clash.bar === m && s <= tally.clash.end) {
    pen += Math.round(230 * scale2v);
  }
  tally.clash.count++;
  if (tally.clash.count >= 2) pen += Math.round(115 * scale2v);
  tally.clash.bar = m;
  tally.clash.end = Math.max(tally.clash.end, s + Math.max(1, overlap));
  return pen;
}

/** Outer voices into beat 1: contrary motion, parallels from bar to bar, mi contra fa */
function scoreOuterMotion(scene, s, beat, m, isLastBar, pen) {
  const { voices, topId, botId, barSteps } = scene;
  // 3d. Outer-voice contrary motion, pulse-level Beat-1 parallels & diatonic cross-relation (mi contra fa)
  if (beat === 0 && m > 0) {
    const tPrev = voices[topId].atStep[s - 1];
    const tCurr = voices[topId].atStep[s];
    const bPrev = voices[botId].atStep[s - 1];
    const bCurr = voices[botId].atStep[s];
    if (tPrev && tCurr && bPrev && bCurr) {
      const dT = tCurr.pitch - tPrev.pitch;
      const dB = bCurr.pitch - bPrev.pitch;
      if (dT !== 0 && dB !== 0 && Math.sign(dT) === -Math.sign(dB)) pen -= 12;
      else if (dT === 0 || dB === 0) pen -= 4;
      // Soft diatonic cross-relation (mi contra fa) between outer voices across barline
      if (dT !== 0 && dB !== 0) {
        const cross1 = mod12(Math.abs(tPrev.pitch - bCurr.pitch)) === 6 && mod12(tCurr.pitch) !== mod12(tPrev.pitch);
        const cross2 = mod12(Math.abs(bPrev.pitch - tCurr.pitch)) === 6 && mod12(bCurr.pitch) !== mod12(bPrev.pitch);
        if ((cross1 && Math.abs(dB) >= 3) || (cross2 && Math.abs(dT) >= 3)) pen += 28;
      }
    }
    // Pulse-level Beat-1 -> Beat-1 structural P5/P8 parallels (Schenker / Light & Arthur 2021)
    const tB1Prev = voices[topId].atStep[s - barSteps];
    const bB1Prev = voices[botId].atStep[s - barSteps];
    if (tB1Prev && bB1Prev && tCurr && bCurr && (tCurr.pitch !== tB1Prev.pitch || bCurr.pitch !== bB1Prev.pitch)) {
      const i0 = mod12(Math.abs(tB1Prev.pitch - bB1Prev.pitch));
      const i1 = mod12(Math.abs(tCurr.pitch - bCurr.pitch));
      if ((i0 === 7 && i1 === 7) || (i0 === 0 && i1 === 0)) {
        const netContra = Math.sign(tCurr.pitch - tB1Prev.pitch) === -Math.sign(bCurr.pitch - bB1Prev.pitch);
        if (!(isLastBar && netContra)) pen += 48;
      }
    }
  }
  return pen;
}

/** The final cadence: tonic in the outer voices, historical clausulae */
function scoreClosing(scene, pen) {
  const {
    measures, barSteps, activeVoiceIds, hasFixedMelody, voices, topId, botId, ranges, hasTruePickup, quarter,
    keyCtx, isPhrygian, validation, harmonies,
  } = scene;
  // 4. Bonus for clean tonic root in outer voices at end & historical clausulae (Cantizans suspension & Phrygian)
  const lastStep = (measures - 1) * barSteps;
  if (activeVoiceIds.length === 2 && hasFixedMelody) {
    const finTop = voices[topId].atStep[lastStep]?.pitch;
    const finBot = voices[botId].atStep[lastStep]?.pitch;
    const botRange = ranges[botId] || VOCAL_RANGES[botId];
    if (finTop != null && finBot != null && finTop === finBot && botRange && finTop - 12 >= botRange.min) {
      pen += 48; // Prefer an open octave over a pinched final unison when the lower voice can sing the octave
    }
    const compId = voices[topId].role === 'melody' ? botId : topId;
    const firstCompStep = voices[compId].firstOnsetStep;
    const expectedOpenStep = hasTruePickup ? barSteps : 0;
    if (firstCompStep > expectedOpenStep + 2 * quarter) {
      pen += 120; // Avoid ultra-late Beat-3/4 companion entry leaving melody solo for nearly a full bar
    }
  }
  const penultStep = Math.max(0, lastStep - barSteps);
  const cadentialPitches = [];
  const finalPitches = [];
  let hasCantizansSus = false;
  let hasPhrygianB2Down = false;
  let hasPhrygianB7Up = false;
  const phrygianB2Pc = mod12(keyCtx.root + 1);
  const phrygianB7Pc = mod12(keyCtx.root + 10);
  for (const id of activeVoiceIds) {
    const atStep = voices[id].atStep;
    cadentialPitches[id] = atStep[lastStep - quarter]?.pitch ?? null;
    if (cadentialPitches[id] !== atStep[lastStep - 1]?.pitch) cadentialPitches[id] = null;
    finalPitches[id] = atStep[lastStep]?.pitch ?? null;
    const penP = cadentialPitches[id];
    const finP = finalPitches[id];
    if (penP != null && finP != null) {
      if (isPhrygian) {
        if (mod12(penP) === phrygianB2Pc && finP === penP - 1) hasPhrygianB2Down = true;
        if (mod12(penP) === phrygianB7Pc && finP === penP + 2) hasPhrygianB7Up = true;
      }
      // Authentic Renaissance Cantizans suspension clausula (dissonant suspension in penult resolving to LT -> tonic)
      if (id !== botId && (voices[id].role === 'sp4' || voices[id].role === 'sp5')) {
        const ncts = validation?.nctMap?.get(id) || [];
        const hasPenSus = voices[id].notes.some((n, idx) =>
          n.startStep < lastStep && n.endStep > penultStep && ncts[idx]?.type === 'suspension' && ncts[idx]?.isDissonantSuspension
        );
        const stepsToTonic = mod12(finP) === keyCtx.root && (finP === penP + 1 || (isPhrygian && (finP === penP - 1 || finP === penP + 2)));
        if (hasPenSus && stepsToTonic) hasCantizansSus = true;
      }
    }
  }
  if (hasCantizansSus) pen -= 28;
  if (isPhrygian && hasPhrygianB2Down && hasPhrygianB7Up) pen -= 28;
  const penultChord = harmonies[harmonies.length - 2]?.chord ?? null;
  pen += cadenceLeadingToneCost(keyCtx, activeVoiceIds, botId, cadentialPitches, finalPitches, penultChord);
  if (voices[topId].atStep[lastStep] && mod12(voices[topId].atStep[lastStep].pitch) === keyCtx.root) pen -= 8;
  if (voices[botId].atStep[lastStep] && mod12(voices[botId].atStep[lastStep].pitch) === keyCtx.root) pen -= 8;
  return pen;
}

/** Moving voices should fill each other's gaps */
function scoreComplementaryRhythm(scene, pen) {
  const { activeVoiceIds, voices, measures, barSteps, qPerBar, quarter } = scene;
  // Multi-voice true onset complementary rhythm (Huron Asynchronous Onsets / Artinfuser §23B)
  const movingVoices = activeVoiceIds.filter(id => !['cantus', 'melody', 'sp1'].includes(voices[id].role));
  const hasSp5 = activeVoiceIds.some(id => voices[id].role === 'sp5');
  if (activeVoiceIds.length >= 3 && movingVoices.length >= 2 && measures >= 4) {
    let compBars = 0;
    let sameMaskPen = 0;
    for (let m = 1; m < measures - 1; m++) {
      const bStart = m * barSteps;
      const masks = [];
      let staggeredSlots = 0;
      for (const id of movingVoices) {
        let mask = 0;
        for (let k = 0; k < barSteps; k++) {
          if (voices[id].atStep[bStart + k]?.isOnset) mask |= (1 << k);
        }
        masks.push(mask);
      }
      for (let k = 1; k < barSteps; k++) {
        let onsets = 0;
        for (const mask of masks) if (mask & (1 << k)) onsets++;
        if (onsets >= 1 && onsets < movingVoices.length) staggeredSlots++;
      }
      const allSameMask = masks.length >= 2 && masks.every(mk => mk === masks[0]) && masks[0] !== 0;
      if (staggeredSlots >= 1 && !allSameMask) compBars++;
      else if (allSameMask && activeVoiceIds.length < 5) sameMaskPen += 24;

      if (hasSp5 && qPerBar === 4) {
        const beat3Step = bStart + 2 * quarter;
        const anyBeat3 = activeVoiceIds.some(id => voices[id].atStep[beat3Step]?.isOnset);
        if (!anyBeat3) pen += 16;
      }
    }
    pen -= Math.min(60, compBars * 10);
    pen += Math.min(90, sameMaskPen);
  }
  return pen;
}
