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
import { barStepsFor } from '../theory/meter.js';
import { analyzeInterval, mod12 } from '../theory/key.js';
import { isChordToneAtStep } from '../validator/nct.js';
import { overlapCost } from './texture.js';
import { pitchRegisterCost } from './entryPlan.js';

export const GREEN_COST_WEIGHT = 14;

function diminishingIdiomReward(count) {
  const curve = [0, 14, 22, 25];
  const bonus = curve[Math.min(count, 3)];
  const saturationPenalty = count > 3 ? (count - 3) * 12 : 0;
  return { bonus, saturationPenalty };
}

export function cadenceLeadingToneCost(keyCtx, activeVoiceIds, botId, penultimatePitches, finalPitches) {
  if (!keyCtx.hasLeadingTone) return 0;
  let cost = 120;
  for (const id of activeVoiceIds) {
    const pitch = penultimatePitches[id];
    if (pitch != null && mod12(pitch) === keyCtx.leadingTonePc && finalPitches[id] === pitch + 1) {
      if (id !== botId) return -30;
      cost = 0;
    }
  }
  return cost;
}

export function computeMusicalityPenalty(piece, validation) {
  const { measures, activeVoiceIds, voices, harmonies, keyCtx } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(piece.meter, quarter);
  const ranges = piece.vocalRanges || VOCAL_RANGES;
  const totalSteps = measures * barSteps;
  let pen = 0;
  let totalIdiomBonus = 0;

  // 1. Harmonic progression & chord-color quality
  for (let i = 0; i < harmonies.length; i++) {
    const ch = harmonies[i].chord;
    const isLast = i === harmonies.length - 1;
    const isPenult = i === harmonies.length - 2;
    if (!ch) continue;

    if (ch.quality === 'dim' && !isPenult && ch.rootDeg !== 1) pen += 68;
    if (ch.rootDeg === 2 && ch.inversion === 1 && !keyCtx.isMinor) pen += 34;
    if (ch.rootDeg === 6 && !isPenult) pen += 32;
    if (isPenult && ch.rootDeg === 4 && ch.inversion === 0 && !ch.isSeventh) pen -= 24;

    if (i > 0) {
      const prev = harmonies[i - 1].chord;
      if (prev) {
        const degMove = (ch.rootDeg - prev.rootDeg + 7) % 7;
        if (degMove === 3) pen -= 16; // down a 5th
        else if (degMove === 1) pen -= 10; // up a 2nd
        else if (degMove === 5) pen -= 8;  // down a 3rd
        else if (prev.rootDeg === 4 && ch.rootDeg === 3) pen += 38; // V -> IV retrogression

        // Ping-pong oscillation `H_{i-2} === H_i`
        if (i >= 2 && !isLast && harmonies[i - 2].chord?.rootDeg === ch.rootDeg && prev.rootDeg !== ch.rootDeg) {
          pen += 75;
        }
      }
    }
  }

  // 2. Melodic singing quality per non-CF voice
  const climaxesByMeasure = new Map();
  for (const vId of activeVoiceIds) {
    const track = voices[vId];
    if (track.role === 'cantus' || track.role === 'melody') continue;
    const notes = track.notes;
    if (notes.length < 3) continue;

    const ncts = validation?.nctMap?.get(vId) || [];
    let reversals = 0;
    let totalMoves = 0;
    let leapCount = 0;
    let scalarRun = 0;
    let scalarDir = 0;
    let prevMove = 0;
    let cambiataCount = 0;
    let dntCount = 0;
    let ornamentedSusCount = 0;
    let fiveSixCount = 0;

    for (let i = 0; i < notes.length; i++) {
      // Soft tessitura comfort (lighter weight for inner voices so choral spacing to Soprano dominates!)
      const regWeight = (vId === 1 || vId === 2 || vId === 4) ? 0.18 : 0.4;
      pen += pitchRegisterCost(vId, notes[i].pitch, i === 0, ranges) * regWeight;

      const info = ncts[i];
      if (info?.type === 'cambiata' && info.role === 'n1') cambiataCount++;
      if (info?.type === 'dnt' && info.role === 'n1') dntCount++;

      // Reward authentic downward dissonant suspensions in SP4/SP5 (and ornamented SP5 §64 suspensions)!
      if ((track.role === 'sp4' || track.role === 'sp5') && info?.type === 'suspension' && info.isDissonantSuspension) {
        pen += info.resolvesUp ? -12 : -44;
        if (track.role === 'sp5' && i + 1 < notes.length && notes[i + 1].durationSteps < quarter) {
          ornamentedSusCount++;
        }
      }

      if (i === 0) continue;
      const move = notes[i].pitch - notes[i - 1].pitch;
      const dist = Math.abs(move);
      const inIdiomFigure = info?.type === 'cambiata' || info?.type === 'dnt'
        || ncts[i - 1]?.type === 'cambiata' || ncts[i - 1]?.type === 'dnt';
      totalMoves++;
      if (dist >= 3 && !inIdiomFigure) leapCount++;

      // Discourage jagged 5th, 6th & 8ve leaps in singing lines (exempting authentic Cambiata/DNT figures!)
      const isSp3 = track.role === 'sp3';
      if (!inIdiomFigure) {
        if (dist >= 12) pen += (vId === 3 ? 75 : 135);
        else if (dist >= 8) pen += (isSp3 ? 115 : 68);
        else if (dist === 7) pen += (isSp3 ? 44 : (vId === 3 ? 10 : 20));
        else if (dist === 5) pen += (isSp3 ? 18 : 10);
      }
      if (dist <= 2 && dist > 0) pen -= 4; // stepwise vocal beauty

      // §25 Check immediate opposite stepwise compensation after 5th/6th/8ve leap
      if (dist >= 7 && i + 1 < notes.length && !inIdiomFigure) {
        const nextMove = notes[i + 1].pitch - notes[i].pitch;
        if (Math.sign(nextMove) !== -Math.sign(move) || Math.abs(nextMove) > 2) {
          pen += isSp3 ? 55 : 28;
        }
      }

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

      // Immediate sawtooth / wiggle `A -> B -> A -> B` (exempt DNT/Cambiata idioms)
      if (i >= 3) {
        const hasIdiom = [i - 3, i - 2, i - 1, i].some(idx => ncts[idx]?.type === 'dnt' || ncts[idx]?.type === 'cambiata');
        const p0 = notes[i - 3].pitch, p1 = notes[i - 2].pitch, p2 = notes[i - 1].pitch, p3 = notes[i].pitch;
        if (!hasIdiom && p0 === p2 && p1 === p3 && p0 !== p1) {
          pen += 82;
        }
      }

      // Local 3-reversal zigzag (`up-down-up-down` across 5 notes, exempt DNT/Cambiata idioms)
      if (i >= 4) {
        const hasIdiom = [i - 4, i - 3, i - 2, i - 1, i].some(idx => ncts[idx]?.type === 'dnt' || ncts[idx]?.type === 'cambiata');
        const d1 = Math.sign(notes[i - 3].pitch - notes[i - 4].pitch);
        const d2 = Math.sign(notes[i - 2].pitch - notes[i - 3].pitch);
        const d3 = Math.sign(notes[i - 1].pitch - notes[i - 2].pitch);
        const d4 = Math.sign(notes[i].pitch - notes[i - 1].pitch);
        if (!hasIdiom && d1 !== 0 && d2 === -d1 && d3 === -d2 && d4 === -d3) {
          pen += 42;
        }
      }

      prevMove = move;
    }

    // 5-6 exchange check above Bass between consecutive chord-tone steps
    const botIdForVoice = activeVoiceIds[activeVoiceIds.length - 1];
    if (vId !== botIdForVoice) {
      const botTrack = voices[botIdForVoice];
      for (let i = 1; i < notes.length; i++) {
        const prevNote = notes[i - 1];
        const currNote = notes[i];
        if (currNote.pitch - prevNote.pitch < 1 || currNote.pitch - prevNote.pitch > 2) continue;
        const bPrev = botTrack.atStep[prevNote.startStep];
        const bCurr = botTrack.atStep[currNote.startStep];
        if (!bPrev || !bCurr || currNote.pitch <= bCurr.pitch || prevNote.pitch <= bPrev.pitch) continue;
        if (bCurr.pitch !== bPrev.pitch && (bCurr.pitch - bPrev.pitch < 1 || bCurr.pitch - bPrev.pitch > 2)) continue;
        const g1 = analyzeInterval(bPrev.pitch, prevNote.pitch, keyCtx).simpleGeneric;
        const g2 = analyzeInterval(bCurr.pitch, currNote.pitch, keyCtx).simpleGeneric;
        if (g1 === 5 && g2 === 6) fiveSixCount++;
      }
    }

    // Diminishing-returns idiom bonuses & saturation guard
    for (const count of [cambiataCount, dntCount, ornamentedSusCount, fiveSixCount]) {
      const { bonus, saturationPenalty } = diminishingIdiomReward(count);
      totalIdiomBonus += bonus;
      pen += saturationPenalty;
    }

    // SP5 interior untied long ending (e.g. Q Q H or dotted half untied in an interior measure)
    if (track.role === 'sp5' && quarter >= 2) {
      for (let m = 1; m < measures - 1; m++) {
        const mStart = m * barSteps;
        const mEnd = mStart + barSteps;
        const barNotes = notes.filter(n => n.startStep >= mStart && n.endStep <= mEnd);
        if (barNotes.length >= 2) {
          const lastInBar = barNotes[barNotes.length - 1];
          if (lastInBar.durationSteps >= 2 * quarter && !lastInBar.crossesBarline) pen += 14;
        }
      }
    }

    // Excessive global wiggliness (> 52% direction changes) & SP3 leap density (> 26% leaps)
    if (totalMoves >= 6) {
      const revRatio = reversals / totalMoves;
      if (revRatio > 0.52) pen += Math.round((revRatio - 0.52) * 280);
      if (track.role === 'sp3') {
        const leapRatio = leapCount / totalMoves;
        if (leapRatio > 0.26) pen += Math.round((leapRatio - 0.26) * 420);
      }
    }

    // Melodic ambitus (avoid flat monotone lines)
    const pitches = notes.map(n => n.pitch);
    const span = Math.max(...pitches) - Math.min(...pitches);
    const minGoodSpan = track.role === 'sp3' ? 7 : 5;
    if (span < minGoodSpan) pen += (minGoodSpan - span) * 24;

    // Reward single clear climax in every voice (matching G32_CLIMAX / Y32_MELODY)
    const hi = Math.max(...pitches);
    const climaxNotes = notes.filter(n => n.pitch === hi);
    if (climaxNotes.length === 1) {
      const step = climaxNotes[0].startStep;
      const measure = Math.floor(step / barSteps);
      const pos = step / totalSteps;
      if ((measure <= 1 && pos < 0.22) || measure === measures - 1) pen += 55;
      else pen -= pos >= 0.35 && pos <= 0.85 ? 28 : 16;
      const previousClimaxes = climaxesByMeasure.get(measure) || 0;
      pen += previousClimaxes * 28;
      climaxesByMeasure.set(measure, previousClimaxes + 1);
      // Jeppesen high-note law: unique climax should not be both approached and left by larger leaps (> 3rd)
      const cIdx = notes.indexOf(climaxNotes[0]);
      if (cIdx > 0 && cIdx < notes.length - 1) {
        const inLeap = notes[cIdx].pitch - notes[cIdx - 1].pitch;
        const outLeap = notes[cIdx].pitch - notes[cIdx + 1].pitch;
        if (inLeap > 4 && outLeap > 4) pen += 10;
      }
    } else {
      pen += (climaxNotes.length - 1) * 28;
    }

    // Discourage pitch hammering (single pitch dominating > 20% of a florid line)
    if ((track.role === 'sp2' || track.role === 'sp3' || track.role === 'sp5') && pitches.length >= 8) {
      const pCounts = new Map();
      for (const p of pitches) pCounts.set(p, (pCounts.get(p) || 0) + 1);
      for (const c of pCounts.values()) {
        const excess = c - Math.max(3, Math.floor(pitches.length * 0.2));
        if (excess > 0) pen += excess * 26;
      }
    }

    // Discourage monotonous bar-to-bar identical motif repetition ANYWHERE in florid voices (SP2/SP3)
    if (track.role === 'sp2' || track.role === 'sp3' || track.role === 'sp5') {
      const barSigs = [];
      for (let m = 0; m < measures - 1; m++) {
        const bStart = m * barSteps;
        const bEnd = bStart + barSteps;
        const seq = [];
        for (const n of notes) {
          if (n.startStep >= bStart && n.startStep < bEnd) seq.push(n.pitch);
        }
        barSigs.push(seq);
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

    // Prefer smooth stepwise or gentle-3rd cadential arrival in upper/inner voices
    if (vId !== activeVoiceIds[activeVoiceIds.length - 1] && notes.length >= 2) {
      const cadDist = Math.abs(notes[notes.length - 1].pitch - notes[notes.length - 2].pitch);
      if (cadDist <= 2) pen -= 18;
      else if (cadDist >= 5) pen += 45 + (cadDist - 5) * 14;
    }
  }

  // 3. Step-by-step choral voice spacing, vertical dissonance purity, beat-3 clarity & outer contrary motion
  const topId = activeVoiceIds[0];
  const botId = activeVoiceIds[activeVoiceIds.length - 1];

  for (let s = 0; s < totalSteps; s++) {
    const beat = (s % barSteps) / quarter;
    const m = Math.floor(s / barSteps);
    const isLastBar = m === measures - 1;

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

    // 3b. Strong Beat-3 harmonic clarity (avoid 2+ simultaneous NCTs on Beat 3!)
    if (beat === 2 && !isLastBar) {
      let beat3Ncts = 0;
      for (const vId of activeVoiceIds) {
        const st = voices[vId].atStep[s];
        if (!st || voices[vId].role === 'cantus' || voices[vId].role === 'melody') continue;
        const info = validation?.nctMap?.get(vId)?.[st.noteIndex];
        if (info && !isChordToneAtStep(info, s)) beat3Ncts++;
      }
      if (beat3Ncts >= 2) pen += 210;
    }

    // 3c. Pairwise dissonance beauty: harsh minor 2nds (1 semitone), clashing simultaneous NCTs, beat-3 bass dissonances, upbeat unisons
    const sounding = [];
    for (const vId of activeVoiceIds) {
      const st = voices[vId].atStep[s];
      if (st) sounding.push({ vId, st, info: validation?.nctMap?.get(vId)?.[st.noteIndex] });
    }
    if (sounding.length >= 2) {
      let lowest = sounding[0];
      for (const x of sounding) if (x.st.pitch < lowest.st.pitch) lowest = x;

      for (let i = 0; i < sounding.length; i++) {
        for (let j = i + 1; j < sounding.length; j++) {
          const a = sounding[i];
          const b = sounding[j];
          if (!a.st.isOnset && !b.st.isOnset && beat !== 0) continue;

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
          // Harsh tight minor-2nd crush (e.g. Bass E3-F3 or B3-C4)
          if (rawDist === 1) {
            pen += involvesBass ? (beat === 0 ? 360 : (beat === 2 ? 240 : 160)) : (beat === 2 ? 200 : 120);
          }
          // Two simultaneous non-chord tones grinding in a dissonance (2nd, 7th, 9th, tritone)
          const suspension = (aIsNct && a.info.type === 'suspension') || (bIsNct && b.info.type === 'suspension');
          if (aIsNct && bIsNct && activeVoiceIds.length >= 3 && (a.st.isOnset || b.st.isOnset || a.info.susStep===s || b.info.susStep===s)) {
            pen += overlapCost(a,b,s,quarter,semiMod,involvesBass);
          }
          if (aIsNct && bIsNct && !suspension) {
            if (semiMod === 1 || semiMod === 2 || semiMod === 6 || semiMod === 10 || semiMod === 11) {
              pen += rawDist <= 2 ? 280 : 165;
            }
          }
          // Strong Beat-3 dissonance against Bass (4th/2nd/7th/9th)
          if (beat === 2 && involvesBass && (semiMod === 5 || semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11)) {
            if (!suspension) pen += (voices[lowest.vId].role === 'sp4' ? 135 : 85);
          }
        }
      }
    }

    // 3d. Outer-voice contrary motion preference on barlines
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
      }
    }
  }

  // 4. Bonus for clean tonic root in outer voices at end & full triads
  const lastStep = (measures - 1) * barSteps;
  const cadentialPitches = [];
  const finalPitches = [];
  for (const id of activeVoiceIds) {
    const atStep = voices[id].atStep;
    cadentialPitches[id] = atStep[lastStep - quarter]?.pitch ?? null;
    if (cadentialPitches[id] !== atStep[lastStep - 1]?.pitch) cadentialPitches[id] = null;
    finalPitches[id] = atStep[lastStep]?.pitch ?? null;
  }
  pen += cadenceLeadingToneCost(keyCtx, activeVoiceIds, botId, cadentialPitches, finalPitches);
  if (voices[topId].atStep[lastStep] && mod12(voices[topId].atStep[lastStep].pitch) === keyCtx.root) pen -= 8;
  if (voices[botId].atStep[lastStep] && mod12(voices[botId].atStep[lastStep].pitch) === keyCtx.root) pen -= 8;

  pen -= Math.min(45, totalIdiomBonus);

  // Multi-voice rhythmic complementarity across interior bars (>= 2 moving non-CF voices)
  const movingVoices = activeVoiceIds.filter(id => !['cantus', 'melody', 'sp1'].includes(voices[id].role));
  if (activeVoiceIds.length >= 3 && movingVoices.length >= 2 && measures >= 4) {
    let compCount = 0;
    for (let m = 1; m < measures - 1; m++) {
      const bStart = m * barSteps;
      const bEnd = bStart + barSteps;
      const counts = movingVoices.map(id => voices[id].notes.filter(n => n.startStep >= bStart && n.startStep < bEnd).length);
      const minC = Math.min(...counts);
      const maxC = Math.max(...counts);
      if (minC >= 1 && maxC - minC >= 1) compCount++;
    }
    pen -= Math.min(24, compCount * 6);
  }

  return Math.round(pen);
}
