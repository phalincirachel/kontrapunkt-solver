/**
 * STAGE 1: Structural & Harmonic Skeleton Solver (3-Tier Never-Fail CSP + Functional Harmony DP)
 *
 * Solves measure-by-measure (m = 0 .. M-1):
 *   1. Functional Harmony sequence H_0 .. H_{M-1} (§8, §56, §57, §58, §59, plus 4v penultimate V7 §8 Fn.6)
 *   2. Exact notes for Cantus Firmus + all Species 1 ('sp1') voices
 *   3. Exact syncopation/suspension chains for all Species 4 ('sp4') voices (§61-65)
 *   4. Feasible downbeat guide pitches for Species 2 ('sp2') & Species 3 ('sp3') voices
 *      with 1-measure bridge feasibility verification against fixed voices.
 *
 * Supports 3 escalation tiers:
 *   - 'strict':      0 red, uncrossed voices, clean vocal lines
 *   - 'expanded':    0 red, allows legal short adjacent interior crossing (§50 exc.1) & legal SP4 break (§17)
 *   - 'best_effort': NEVER fails — converts infeasible hard constraints to +10000 penalties so even
 *                    chromatic or non-standard user melodies always receive the best possible counterpoint!
 */
import { harmonicLeapException } from '../theory/barLeap.js';
import { VOCAL_RANGES, VOICE_IDS, getVoiceRegister, isAdjacentUpperPair, isHigherVoice } from '../theory/constants.js';
import { quartersPerMeasure, resolveMeter } from '../theory/meter.js';
import { mod12, analyzeInterval, diatonicPos, expectedTritoneResolutionPcs, modulatingProgression } from '../theory/key.js';
import {
  getPitchesInRangeWithFallback,
  isLegalMelodicStepOrLeap,
  pitchRegisterCost,
  hasRegisterDisbalance,
  canDelaySp3Opening,
  openingHighNoteCost,
} from './entryPlan.js';
import { generateVoiceMeasureFigures } from './figures.js';
import { lowerIntervalMaskingCost } from './texture.js';

export function solveStructuralSkeletons({
  measures,
  keyCtx,
  voiceRoles,
  cantusPitches,
  cantusVoiceId,
  entrySteps,
  meter = '4/4',
  vocalRanges = VOCAL_RANGES,
  maxSkeletons = 16,
  beamWidth = 220,
  tier = 'strict', // 'strict' | 'expanded' | 'best_effort'
  feedbackPenalty = null,
  previewDue = null,
  onPreview = null,
}) {
  const meterId = resolveMeter(meter).id;
  const qPerBar = quartersPerMeasure(meterId);
  const ranges = vocalRanges || VOCAL_RANGES;
  const activeVoiceIds = VOICE_IDS.filter(v => voiceRoles[v] && voiceRoles[v] !== 'off');
  const numVoices = activeVoiceIds.length;
  const topVoiceId = activeVoiceIds[0];
  const botVoiceId = activeVoiceIds[activeVoiceIds.length - 1];
  const isBestEffort = tier === 'best_effort';
  const allowAdjCrossing = (tier === 'expanded' || isBestEffort) && numVoices >= 3;
  const allowProactiveSp4Break = tier === 'expanded' || isBestEffort;

  // Precompute legal chords per measure m = 0 .. measures-1
  const chordsPerMeasure = [];
  for (let m = 0; m < measures; m++) {
    const cfPc = mod12(cantusPitches[m]);
    const isFirst = m === 0;
    const isLast = m === measures - 1;
    const isPenult = m === measures - 2;

    const filterChords = (strictRules) => keyCtx.chords.filter(ch => {
      if (ch.isSeventh && !(isPenult && numVoices >= 4)) return false;
      if (strictRules && !ch.pcsSet.has(cfPc)) return false;
      if (strictRules && cantusVoiceId === botVoiceId && ch.bassPc !== cfPc) return false;

      if (isFirst) {
        return ch.rootDeg === 0 && ch.inversion === 0 && !ch.isMusicaFicta;
      }
      if (isLast) {
        return ch.rootDeg === 0 && ch.inversion === 0 && (!ch.isMusicaFicta || (ch.fictaRole === 'final' && numVoices >= 3));
      }
      if (isPenult) {
        if (ch.isMusicaFicta && ch.fictaRole !== 'cadence') return false;
        const validV = ch.rootDeg === 4 && (ch.inversion === 0 || ch.inversion === 1);
        const validVII = ch.rootDeg === 6 && (ch.inversion === 1 || (keyCtx.mode === 'phrygian' && ch.quality !== 'dim'));
        if (!validV && !validVII) return false;
        if (keyCtx.isAncient && ch.quality === 'dim' && !ch.isMusicaFicta) return false;
        if (keyCtx.hasLeadingTone && !ch.pcsSet.has(keyCtx.leadingTonePc)) return false;
        return true;
      }
      if (ch.isMusicaFicta) return false;
      if (keyCtx.isAncient && ch.quality === 'dim') return false;
      return true;
    });

    let candidates = filterChords(true);

    // If non-standard user CF has e.g. degree III/IV/VI in bar 0, penult, or last bar:
    if (candidates.length === 0) {
      candidates = keyCtx.chords.filter(ch =>
        (!ch.isSeventh || (isPenult && numVoices >= 4)) &&
        (!ch.isMusicaFicta || (isPenult && ch.fictaRole === 'cadence') || (isLast && ch.fictaRole === 'final' && numVoices >= 3)) &&
        ch.pcsSet.has(cfPc) &&
        (cantusVoiceId !== botVoiceId || ch.bassPc === cfPc) &&
        (!keyCtx.isAncient || ch.quality !== 'dim' || ch.isMusicaFicta)
      );
    }
    if (candidates.length === 0) {
      candidates = keyCtx.chords.filter(ch => !ch.isSeventh && !ch.isMusicaFicta && ch.pcsSet.has(cfPc));
    }
    if (candidates.length === 0) {
      // Chromatic / foreign CF pitch: allow primary triads so solver NEVER aborts!
      candidates = keyCtx.chords.filter(ch => !ch.isSeventh && !ch.isMusicaFicta && (ch.rootDeg === 0 || ch.rootDeg === 3 || ch.rootDeg === 4));
      if (candidates.length === 0) candidates = keyCtx.chords.filter(ch => !ch.isSeventh && !ch.isMusicaFicta);
    }

    chordsPerMeasure.push(candidates);
  }

  let beam = buildMeasureZeroStates({
    keyCtx,
    voiceRoles,
    activeVoiceIds,
    cantusVoiceId,
    cantusPitch0: cantusPitches[0],
    entrySteps,
    chords0: chordsPerMeasure[0],
    isBestEffort,
    feedbackPenalty,
    qPerBar,
    vocalRanges: ranges,
  });

  if (beam.length === 0) return [];

  const previewBeam = (m, discarded = false) => {
    if (!previewDue?.()) return;
    const chain = unwindStateChain(beam[0]);
    const notes = materializeFixedVoiceNotes(chain, measures, voiceRoles, entrySteps, qPerBar);
    notes[cantusVoiceId] = cantusPitches.map((pitch, index) => ({
      pitch,
      startStep: index * qPerBar,
      durationSteps: qPerBar,
    }));
    for (const id of activeVoiceIds) {
      if (voiceRoles[id] !== 'sp2' && voiceRoles[id] !== 'sp3') continue;
      notes[id] = chain.map((state, index) => ({
        pitch: state.beat1Pitches[id],
        startStep: index * qPerBar,
        durationSteps: 1,
      }));
    }
    const harmonies = chain.map((state, index) => ({
      startStep: index * qPerBar,
      chord: state.chord,
    }));
    onPreview(m, notes, harmonies, discarded);
  };
  if (onPreview) previewBeam(0);

  const rawBridgeCache = new Map();

  for (let m = 1; m < measures; m++) {
    let nextBeam = [];
    let compactAt = COMPACT_AFTER;
    const cfPitch = cantusPitches[m];
    const isLast = m === measures - 1;
    const isPenult = m === measures - 2;
    const candidateChords = chordsPerMeasure[m];

    const botIsFlorid = voiceRoles[botVoiceId] === 'sp2' || voiceRoles[botVoiceId] === 'sp3';
    for (const state of beam) {
      for (const chord of candidateChords) {
        const harmCost = scoreHarmonyAndProgression(state, chord, m, measures, keyCtx, botIsFlorid);

        const expansions = expandVoicesForMeasure({
          m,
          measures,
          isLast,
          isPenult,
          chord,
          state,
          cfPitch,
          cantusVoiceId,
          voiceRoles,
          activeVoiceIds,
          entrySteps,
          keyCtx,
          numVoices,
          topVoiceId,
          botVoiceId,
          harmCost,
          feedbackPenalty,
          rawBridgeCache,
          tier,
          allowAdjCrossing,
          allowProactiveSp4Break,
          isBestEffort,
          meter: meterId,
          qPerBar,
          vocalRanges: ranges,
        });

        for (const exp of expansions) nextBeam.push(exp);
        if (!isLast && nextBeam.length >= compactAt) {
          nextBeam = compactEquivalentStates(nextBeam, activeVoiceIds);
          if (nextBeam.length > MOST_STATES) nextBeam = cheapestStates(nextBeam);
          compactAt = nextBeam.length + COMPACT_AFTER;
        }
      }
      state.steps = null;
    }

    if (nextBeam.length === 0) {
      if (onPreview) previewBeam(m - 1, true);
      return [];
    }

    nextBeam.sort((a, b) => a.cost - b.cost);
    const keepW = isPenult ? Math.round(beamWidth * 1.7) : beamWidth;
    // At the cadence, distinct progressions can share the same tonic voicing.
    // Select them below by progression and prefix before applying the portfolio cap.
    beam = isLast ? nextBeam : pruneSkeletonBeam(nextBeam, keepW, activeVoiceIds, voiceRoles);
    if (onPreview) previewBeam(m);
  }

  beam.sort((a, b) => a.cost - b.cost);
  const selected = [];
  const progCounts = new Map();
  const prefixCounts = new Map();

  for (const finalState of beam) {
    if (selected.length >= maxSkeletons) break;
    const chain = unwindStateChain(finalState);
    const progSig = chain.map((s, idx) => (idx === chain.length - 1 && s.chord.isPicardy) ? 'i' : s.chord.label).join('-');
    const prefSig = chain.slice(0, Math.min(4, chain.length)).map(s => s.chord.label).join('-');
    const seen = progCounts.get(progSig) || 0;
    const prefSeen = prefixCounts.get(prefSig) || 0;
    if (seen >= 1 && beam.length > maxSkeletons) continue;
    if (prefSeen >= 2 && beam.length > maxSkeletons) continue;
    progCounts.set(progSig, seen + 1);
    prefixCounts.set(prefSig, prefSeen + 1);
    selected.push(materializeSkeleton(chain, measures, keyCtx, voiceRoles, entrySteps, qPerBar));
  }

  if (selected.length < Math.min(maxSkeletons, beam.length)) {
    for (const finalState of beam) {
      if (selected.length >= maxSkeletons) break;
      const sk = materializeSkeleton(unwindStateChain(finalState), measures, keyCtx, voiceRoles, entrySteps, qPerBar);
      if (!selected.some(x => x.signature === sk.signature)) {
        selected.push(sk);
      }
    }
  }

  return selected;
}

/**
 * Functional Harmony & Root-Progression Musicality Weighting:
 * Rewards classical Renaissance/Baroque harmonic flow and strongly suppresses
 * robotic oscillation (`A -> B -> A`) and overused diminished / `iii6` chords.
 */
export function scoreHarmonyAndProgression(state, chord, m, measures, keyCtx, botIsFlorid = false) {
  const prevChord = state.chord;
  const isLast = m === measures - 1;
  const isPenult = m === measures - 2;
  let cost = 0;

  // 1. §59 Harmonic rhythm
  const sameRoot = prevChord.rootPc === chord.rootPc && prevChord.quality === chord.quality;
  if (sameRoot) {
    if (prevChord.inversion === chord.inversion) cost += (m === 1 ? 520 : 420); // Y59 (especially avoid static bar 1->2 repeat!)
    else if (state.prevChord2 && state.prevChord2.rootPc === chord.rootPc) cost += 460;
    else cost += 48; // single inversion change acceptable occasionally
  }

  // 2. Anti-oscillation (ping-pong `A -> B -> A` like `iii6 -> ii6 -> iii6` or `#vii°6 -> #vi°6 -> #vii°6`)
  if (state.prevChord2 && state.prevChord2.rootDeg === chord.rootDeg && prevChord.rootDeg !== chord.rootDeg) {
    cost += isLast ? 10 : 95;
  }

  // 3. Chord quality & degree naturalness (modal-aware for Renaissance church modes!)
  const isModalB7 = keyCtx.isAncient && (keyCtx.mode === 'dorian' || keyCtx.mode === 'mixolydian' || keyCtx.mode === 'aeolian');
  const isPhrygian = keyCtx.mode === 'phrygian';
  const isLydian = keyCtx.mode === 'lydian';
  if (chord.isSeventh) {
    // §8 Fn. 6: V7 allowed in 4v penultimate; slightly prefer pure V triad if both work cleanly
    cost += 16;
  } else if (chord.quality === 'dim') {
    if (isPenult && chord.rootDeg === 6) {
      cost += 8; // vii°6 is a classic cadential chord
    } else if (chord.rootDeg === 1) {
      cost += 34 + (botIsFlorid ? 145 : 0); // ii°6 is very cramped when Bass is florid (2 of 3 tones form tritones!)
    } else {
      // #vi°6 or interior vii°6: avoid heavily in interior bars (tritone + undoublable LT cramps SP2/SP4!)
      cost += 185 + (botIsFlorid ? 140 : 0);
    }
  } else if (!isLast) {
    if (chord.rootDeg === 2 && chord.inversion === 1 && !keyCtx.isMinor && !isPhrygian) {
      cost += 44; // iii6 in major sounds weak if overused
    } else if (chord.rootDeg === 2 && chord.inversion === 0 && !keyCtx.isMinor && !isPhrygian) {
      cost += 26;
    } else if (chord.rootDeg === 6 && !isPenult) {
      // bVII is a signature modal harmony in Dorian/Mixolydian/Aeolian (Harasim/Moss/Rohrmeier 2021)
      cost += (isModalB7 && chord.quality === 'major') ? -8 : 48;
    } else if (isPhrygian && (chord.rootDeg === 1 || chord.rootDeg === 3)) {
      cost -= 10; // Phrygian bII (II) & iv pillars
    } else if (isLydian && chord.rootDeg === 1) {
      cost -= 8; // Lydian major II (#4 color)
    } else if (chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4 || chord.rootDeg === 5) {
      cost -= 8; // primary triads I, IV, V, vi are the backbone of tonal counterpoint!
    } else if (chord.rootDeg === 1) {
      cost += chord.inversion === 1 ? -4 : 6; // ii6 is strong pre-dominant
    }
  }

  // Balance root-position foundation vs 1st inversions (gentle Stage-1 nudge when Bass is structural; full corridor in musicality.js)
  if (!isLast && !isPenult && !botIsFlorid) {
    if (chord.inversion === 1 && chord.rootDeg !== 1 && chord.quality !== 'dim') cost += 2;
    if (chord.inversion === 1 && prevChord.inversion === 1 && state.prevChord2?.inversion === 1) cost += 8;
  }

  // Prefer root-position V -> I at final cadence (or authentic Phrygian vii/vii6), and Musica Ficta cadences in church modes!
  if (isPenult) {
    if (isPhrygian && chord.rootDeg === 6) cost -= 22;
    else if (chord.rootDeg === 4 && chord.inversion === 0) cost -= 28;
    if (chord.usesFictaLeadingTone) {
      cost += prevChord.pcsSet.has(keyCtx.natural7Pc) ? 220 : -34;
    }
    if (prevChord.rootDeg === 3 || prevChord.rootDeg === 1 || prevChord.rootDeg === 5) cost -= 16;
  }
  if (isLast && chord.isPicardy) {
    cost += prevChord.pcsSet.has(keyCtx.baseScalePcs[2]) ? 240 : 0;
  }

  // 4. Functional & Modal root motion (`(chord.rootDeg - prevChord.rootDeg + 7) % 7`)
  const degMove = (chord.rootDeg - prevChord.rootDeg + 7) % 7;
  if (degMove === 3) {
    // Down a 5th / up a 4th (V->I, ii->V, vi->ii, iii->vi, I->IV): STRONGEST functional motion!
    cost -= 20;
  } else if (degMove === 5) {
    // Down a 3rd (I->vi, vi->IV, IV->ii, iii->I): smooth, lyrical!
    cost -= 12;
  } else if (degMove === 1) {
    // Up a 2nd (IV->V, I->ii, V->vi, iii->IV): strong forward drive!
    cost -= 14;
  } else if (degMove === 4) {
    // Up a 5th / down a 4th (I->V, IV->I, ii->vi): solid
    cost -= 4;
  } else if (degMove === 6) {
    // Down a 2nd (V->IV, IV->iii, ii->I, vi->V): weaker retrogression (except vi->V or modal I->bVII / v->IV)
    if (prevChord.rootDeg === 5 && chord.rootDeg === 4) cost -= 6; // vi -> V is great!
    else if (isModalB7 && prevChord.rootDeg === 0 && chord.rootDeg === 6) cost -= 8; // modal I -> bVII
    else if (prevChord.rootDeg === 4 && chord.rootDeg === 3) cost += (keyCtx.isAncient ? 10 : 46);
    else cost += (keyCtx.isAncient ? 12 : 24);
  } else if (degMove === 2) {
    // Up a 3rd (I->iii, IV->vi, ii->IV): somewhat static
    cost += 18;
  }

  // §57: leave all three progressions in the search as soft alternatives.
  const modulation = modulatingProgression(prevChord, chord, keyCtx);
  if (modulation) cost += modulation === 'A' ? 420 : 380;

  // 6. §35A/B Melodic minor harmonic resolution & avoidance of trapped VI# / VII♮ chords!
  if (keyCtx.isMinor) {
    // A chord with raised VI# MUST resolve to a chord containing raised VII# (otherwise EVERY voice on VI# violates §35A!)
    if (prevChord.usesRaised6 && !chord.pcsSet.has(keyCtx.raised7Pc)) cost += 590;
    // A chord with natural VII♮ should resolve to a chord containing natural VI♮ so VII♮ can step down (§35B)!
    if (prevChord.usesNatural7 && !chord.pcsSet.has(keyCtx.natural6Pc)) cost += 340;
    if (!isPenult) {
      if (chord.usesRaised6) cost += (m === measures - 3 ? 95 : 220);
      if (chord.usesNatural7 && chord.rootDeg !== 2) cost += 85;
    }
  }

  return cost;
}

function buildMeasureZeroStates({
  keyCtx,
  voiceRoles,
  activeVoiceIds,
  cantusVoiceId,
  cantusPitch0,
  entrySteps,
  chords0,
  isBestEffort,
  feedbackPenalty,
  qPerBar = 4,
  vocalRanges = VOCAL_RANGES,
}) {
  const states = [];
  const margin = isBestEffort ? 5 : 0;

  for (const chord of chords0) {
    const domains = {};
    let emptyDomain = false;

    for (const vId of activeVoiceIds) {
      const role = voiceRoles[vId];
      const eStep = entrySteps[vId];
      if (role === 'cantus') {
        domains[vId] = [cantusPitch0];
      } else if (eStep >= qPerBar) {
        domains[vId] = [null];
      } else {
        const pitches = getPitchesInRangeWithFallback(vId, chord.pcsSet, margin, vocalRanges);
        if (pitches.length === 0) { emptyDomain = true; break; }
        domains[vId] = pitches;
      }
    }
    if (emptyDomain) continue;

    const combo = { 0: null, 4: null, 1: null, 2: null, 3: null };
    const dfs0 = (idx) => {
      if (idx === activeVoiceIds.length) {
        let penalty = 0;

        // 1. Voice ordering in Measure 0 (§50: no crossing in bar 1!)
        for (let i = 0; i < activeVoiceIds.length - 1; i++) {
          const u = activeVoiceIds[i];
          const l = activeVoiceIds[i + 1];
          if (combo[u] !== null && combo[l] !== null && combo[l] > combo[u]) {
            if (!isBestEffort) return;
            penalty += 10000;
          }
        }

        // 2. Step-0 voices establish chord.bassPc
        const step0Voices = activeVoiceIds.filter(v => entrySteps[v] === 0 && combo[v] !== null);
        if (step0Voices.length >= 2) {
          const lowestStep0 = combo[step0Voices[step0Voices.length - 1]];
          if (mod12(lowestStep0) !== chord.bassPc) {
            if (!isBestEffort) return;
            penalty += 10000;
          }
        }

        // 3. Lowest sounding voice by end of bar 0 establishes chord.bassPc
        const m0Voices = activeVoiceIds.filter(v => combo[v] !== null);
        if (m0Voices.length >= 2) {
          const lowestEndM0 = combo[m0Voices[m0Voices.length - 1]];
          if (mod12(lowestEndM0) !== chord.bassPc) {
            if (!isBestEffort) return;
            penalty += 10000;
          }
        }

        // 4. §52 No leading tone doubling
        if (keyCtx.hasLeadingTone) {
          const ltCount = m0Voices.filter(v => mod12(combo[v]) === keyCtx.leadingTonePc).length;
          if (ltCount >= 2) {
            if (!isBestEffort) return;
            penalty += 10000;
          }
        }

        let cost = penalty + (feedbackPenalty?.(0, chord.id, combo) ?? 0);
        for (const vId of m0Voices) {
          const p = combo[vId];
          cost += pitchRegisterCost(vId, p, true, vocalRanges);
          if (voiceRoles[vId] !== 'cantus') cost += openingHighNoteCost(vId, p, vocalRanges);
          if (voiceRoles[vId] !== 'cantus' && chord.rootDeg === 0) {
            const pc = mod12(p);
            const isIorV = pc === keyCtx.root || pc === chord.fifthPc;
            if (!isIorV) {
              if (voiceRoles[vId] !== 'sp4') cost += 590;
              else cost += 12;
            }
          }
        }

        // Choral spacing on entry (keep S-A and A-T within an octave!)
        cost += choralSpacingCost(activeVoiceIds, combo);
        // Prefer open octave/5th/3rd start over cramped M0 unison in 3-4 voices
        if (activeVoiceIds.length >= 3) {
          for (let i = 0; i < activeVoiceIds.length - 1; i++) {
            const pU = combo[activeVoiceIds[i]], pL = combo[activeVoiceIds[i + 1]];
            if (pU !== null && pL !== null && pU === pL) cost += 36;
          }
        }

        if (hasRegisterDisbalance(activeVoiceIds, combo, vocalRanges)) cost += 240;

        const beat1M0 = { 0: null, 4: null, 1: null, 2: null, 3: null };
        for (const vId of activeVoiceIds) {
          beat1M0[vId] = entrySteps[vId] === 0 ? combo[vId] : null;
        }
        states.push({
          m: 0,
          chord,
          prevChord2: null,
          progPrefix: chord.label,
          beat1Pitches: beat1M0,
          endPitches: { ...combo },
          sp4ResPitches: { 0: null, 4: null, 1: null, 2: null, 3: null },
          sp4BrokenCount: { 0: 0, 4: 0, 1: 0, 2: 0, 3: 0 },
          sp1RepeatCount: { 0: 0, 4: 0, 1: 0, 2: 0, 3: 0 },
          crossRun: {},
          par36Run: {},
          disbalSteps: hasRegisterDisbalance(activeVoiceIds, combo, vocalRanges) ? qPerBar : 0,
          cost,
          parent: null,
          lines: {},
          steps: null,
        });
        return;
      }

      const vId = activeVoiceIds[idx];
      for (const p of domains[vId]) {
        if (!isBestEffort && p !== null) {
          let prefixConflict = false;
          for (let j = 0; j < idx; j++) {
            const uP = combo[activeVoiceIds[j]];
            if (uP === null) continue;
            if (p > uP) { prefixConflict = true; break; }
            if (keyCtx.hasLeadingTone && mod12(p) === keyCtx.leadingTonePc && mod12(uP) === keyCtx.leadingTonePc) {
              prefixConflict = true; break;
            }
          }
          if (prefixConflict) continue;
        }
        combo[vId] = p;
        dfs0(idx + 1);
      }
    };

    dfs0(0);
  }

  states.sort((a, b) => a.cost - b.cost);
  return states.slice(0, 280);
}

function expandVoicesForMeasure({
  m,
  measures,
  isLast,
  isPenult,
  chord,
  state,
  cfPitch,
  cantusVoiceId,
  voiceRoles,
  activeVoiceIds,
  entrySteps,
  keyCtx,
  numVoices,
  topVoiceId,
  botVoiceId,
  harmCost,
  feedbackPenalty,
  rawBridgeCache,
  tier,
  allowAdjCrossing,
  allowProactiveSp4Break,
  isBestEffort,
  meter = '4/4',
  qPerBar = 4,
  vocalRanges = VOCAL_RANGES,
}) {
  const optionsByVoice = {};
  const margin = isBestEffort ? 5 : 0;

  for (const vId of activeVoiceIds) {
    const role = voiceRoles[vId];
    const prevEnd = state.endPitches[vId];
    const eStep = entrySteps[vId];

    if (role === 'cantus') {
      optionsByVoice[vId] = [{ b1: cfPitch, b3: cfPitch, isDissonantSus: false, resPitch: null, brokeSync: false, localCost: 0 }];
      continue;
    }

    const chordPitches = getPitchesInRangeWithFallback(vId, chord.pcsSet, margin, vocalRanges);
    if (chordPitches.length === 0) return [];

    // Voice entering for the first time in measure m === 1
    if (prevEnd === null && m === 1 && eStep >= qPerBar) {
      optionsByVoice[vId] = chordPitches.map(p => ({
        b1: eStep === qPerBar ? p : null,
        b3: p,
        isDissonantSus: false,
        resPitch: null,
        brokeSync: false,
        localCost: pitchRegisterCost(vId, p, true, vocalRanges),
      }));
      continue;
    }

    if (role === 'sp1') {
      const opts = [];
      for (const p of chordPitches) {
        const isRepeat = p === prevEnd;
        let hardPen = 0;

        if (isRepeat && (isLast || state.sp1RepeatCount[vId] >= 1)) {
          if (!isBestEffort) continue;
          hardPen += 10000;
        }
        if (!isRepeat && !isLegalMelodicStepOrLeap(prevEnd, p, keyCtx, false)) {
          if (!isBestEffort) continue;
          hardPen += 10000;
        }
        if (!passesStructuralMelodicHistory(state, vId, p, 'sp1', keyCtx, m, measures)) {
          if (!isBestEffort) continue;
          hardPen += 10000;
        }

        let c = hardPen + pitchRegisterCost(vId, p, false, vocalRanges);
        c += structuralLeapCost(vId, prevEnd, p, isRepeat, state, isLast, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);

        // §26 Barline leap check (for SP1, every move crosses a barline!)
        const dist = Math.abs(p - prevEnd);
        if (dist >= 3 && !harmonicLeapException(state.chord, chord)) {
          const prevPrev = state.parent?.endPitches?.[vId];
          if (prevPrev == null) {
            if (dist >= 6) c += 36; // G26_OPEN_LEAP (5th+ opening leap; 3rd/4th allowed cleanly)
          } else {
            const prevDir = Math.sign(prevEnd - prevPrev);
            const currDir = Math.sign(p - prevEnd);
            if (!(prevDir !== 0 && prevDir === -currDir)) {
              c += (vId !== botVoiceId && dist >= 7) ? 320 : 36; // Y26_BAR_LEAP.large vs .small (GREEN)
            }
          }
        }

        // §6 Leading tone resolution V/VII/III -> I
        if (
          keyCtx.hasLeadingTone &&
          mod12(prevEnd) === keyCtx.leadingTonePc &&
          (state.chord.rootDeg === 4 || state.chord.rootDeg === 6 || state.chord.rootDeg === 2) &&
          chord.rootDeg === 0
        ) {
          if (!(p - prevEnd === 1 && mod12(p) === keyCtx.root)) c += 620;
          else c -= 22;
        }

        // §35 & §36A Melodic minor chord tone VI# / VII natural direction (both entering AND leaving!)
        if (keyCtx.isMinor) {
          c += melodicMinorStructuralPenalty(state.parent?.endPitches?.[vId] ?? null, prevEnd, p, true, true, keyCtx);
        }

        // §8 Fn. 6: In V7, the 7th (degree IV) MUST resolve stepwise down to degree III (RED if violated!)
        if (state.chord.isSeventh && state.chord.seventhPc != null && mod12(prevEnd) === state.chord.seventhPc) {
          const diff = p - prevEnd;
          if (diff !== -1 && diff !== -2) {
            if (!isBestEffort) continue;
            c += 10000;
          } else {
            c -= 25;
          }
        }

        if (isLast && (vId === topVoiceId || vId === botVoiceId) && mod12(p) !== keyCtx.root) {
          c += 950;
        }

        opts.push({ b1: p, b3: p, isDissonantSus: false, resPitch: null, brokeSync: false, localCost: c });
      }
      if (opts.length === 0) return [];
      opts.sort((a, b) => a.localCost - b.localCost);
      optionsByVoice[vId] = isBestEffort ? opts.slice(0, 6) : opts;
      continue;
    }

    if (role === 'sp2' || role === 'sp3') {
      const maxSpan = isBestEffort ? 14 : (isLast ? 10 : (role === 'sp2' ? 8 : 9));
      const opts = [];
      for (const p of chordPitches) {
        const dist = Math.abs(p - prevEnd);
        if (dist > maxSpan) continue;
        let c = pitchRegisterCost(vId, p, false, vocalRanges);
        if (role === 'sp3') {
          if (dist === 0) c += 28;
          else if (dist <= 2) c += 6;
          else if (dist <= 7) c -= 4;
          else c += 16;
        } else if (dist === 0 && !isLast) c += 22;
        else if (dist <= 3) c += 2;
        else if (dist <= 5) c += 10;
        else c += 26;

        // Penultimate lookahead: position outer florid voices near tonic so final measure easily ends on tonic (§57)!
        if (isPenult && (vId === topVoiceId || vId === botVoiceId)) {
          const dMod = Math.min(mod12(p - keyCtx.root), 12 - mod12(p - keyCtx.root));
          if (dMod <= 4) c -= 35;
        }
        if (isLast && (vId === topVoiceId || vId === botVoiceId) && mod12(p) !== keyCtx.root) {
          c += 950;
        }
        opts.push({ b1: p, b3: p, isDissonantSus: false, resPitch: null, brokeSync: false, localCost: c });
      }
      if (opts.length === 0) return [];
      opts.sort((a, b) => a.localCost - b.localCost);
      optionsByVoice[vId] = isBestEffort ? opts.slice(0, 6) : opts;
      continue;
    }

    if (role === 'sp4') {
      const opts = [];
      const prevPrevSp4 = state.parent?.endPitches?.[vId] ?? null;

      if (isLast) {
        for (const p of chordPitches) {
          let hardPen = 0;
          if (p === prevEnd || !isLegalMelodicStepOrLeap(prevEnd, p, keyCtx, false) || !passesStructuralMelodicHistory(state, vId, p, 'sp4', keyCtx, m, measures)) {
            if (!isBestEffort) continue;
            hardPen += 10000;
          }
          let c = hardPen + pitchRegisterCost(vId, p, false, vocalRanges);
          c += structuralLeapCost(vId, prevEnd, p, false, state, true, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
          const dist = Math.abs(p - prevEnd);
          if (dist >= 3 && state.chord.rootPc !== chord.rootPc) {
            const prevDir = prevPrevSp4 != null ? Math.sign(prevEnd - prevPrevSp4) : 0;
            if (!(prevDir !== 0 && prevDir === -Math.sign(p - prevEnd))) {
              c += (vId !== botVoiceId && dist >= 7) ? 320 : 36; // Y26_BAR_LEAP.large vs .small (GREEN)
            }
          }
          if (keyCtx.isMinor) {
            c += melodicMinorStructuralPenalty(prevPrevSp4, prevEnd, p, true, true, keyCtx);
          }

          if (
            keyCtx.hasLeadingTone &&
            mod12(prevEnd) === keyCtx.leadingTonePc &&
            (state.chord.rootDeg === 4 || state.chord.rootDeg === 6) &&
            chord.rootDeg === 0
          ) {
            if (!(p - prevEnd === 1 && mod12(p) === keyCtx.root)) c += 620;
            else c -= 42;
          }
          if (state.chord.isSeventh && state.chord.seventhPc != null && mod12(prevEnd) === state.chord.seventhPc) {
            const diff = p - prevEnd;
            if (diff !== -1 && diff !== -2) {
              if (!isBestEffort) continue;
              c += 10000;
            } else {
              c -= 25;
            }
          }
          if ((vId === topVoiceId || vId === botVoiceId) && mod12(p) !== keyCtx.root) {
            c += 950;
          }
          opts.push({ b1: p, b3: p, isDissonantSus: false, resPitch: null, brokeSync: false, localCost: c });
        }
      } else if (qPerBar === 3) {
        const tiedPitch = prevEnd;
        const tiedIsChordTone = chord.pcsSet.has(mod12(tiedPitch));
        const midCandidates = [];

        if (!tiedIsChordTone) {
          for (const resP of chordPitches) {
            const iv = analyzeInterval(tiedPitch, resP, keyCtx);
            const validDown = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim;
            const validUp = iv.genericInterval === 2 && iv.semiSigned === 1 && keyCtx.hasLeadingTone
              && mod12(tiedPitch) === keyCtx.leadingTonePc && mod12(resP) === keyCtx.root;
            if (!validDown && !validUp) continue;
            if (!isBestEffort && !isLegalMelodicStepOrLeap(tiedPitch, resP, keyCtx, false)) continue;
            if (!passesStructuralMelodicHistory(state, vId, resP, 'sp4', keyCtx, m, measures) && !isBestEffort) continue;
            let mc = pitchRegisterCost(vId, resP, false, vocalRanges) + (validDown ? -28 : -10);
            mc += structuralLeapCost(vId, tiedPitch, resP, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
            if (keyCtx.isMinor) mc += melodicMinorStructuralPenalty(prevPrevSp4, tiedPitch, resP, true, true, keyCtx);
            midCandidates.push({ p: resP, cost: mc, isSus: true });
          }
        } else {
          for (const midP of chordPitches) {
            if (midP === tiedPitch) continue;
            if (vId === botVoiceId && !chord.isSeventh && mod12(midP) === chord.fifthPc && !isBestEffort) continue;
            if (!isLegalMelodicStepOrLeap(tiedPitch, midP, keyCtx, false)) continue;
            if (!passesStructuralMelodicHistory(state, vId, midP, 'sp4', keyCtx, m, measures)) continue;
            let mc = pitchRegisterCost(vId, midP, false, vocalRanges) + 8 + structuralLeapCost(vId, tiedPitch, midP, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
            if (keyCtx.isMinor) mc += melodicMinorStructuralPenalty(prevPrevSp4, tiedPitch, midP, true, true, keyCtx);
            midCandidates.push({ p: midP, cost: mc, isSus: false });
          }
        }

        for (const mid of midCandidates) {
          if (isPenult) {
            // §63 in 3/4: penultimate beat-2 resolution holds as a half note across beats 2-3 (no new tie into final bar!)
            let c = mid.cost;
            if (keyCtx.hasLeadingTone && mod12(mid.p) === keyCtx.leadingTonePc) c -= 75;
            if (vId === topVoiceId || vId === botVoiceId) {
              const dMod = Math.min(mod12(mid.p - keyCtx.root), 12 - mod12(mid.p - keyCtx.root));
              if (dMod <= 2) c -= 48;
            }
            opts.push({
              b1: tiedPitch, b2: mid.p, b3: mid.p,
              isDissonantSus: mid.isSus, resPitch: mid.isSus ? mid.p : null, brokeSync: false, localCost: c,
            });
          } else {
            for (const endP of chordPitches) {
              if (endP === mid.p) continue;
              if (vId === botVoiceId && !chord.isSeventh && mod12(endP) === chord.fifthPc && !isBestEffort) continue;
              if (!isLegalMelodicStepOrLeap(mid.p, endP, keyCtx, false)) continue;
              let c = mid.cost + pitchRegisterCost(vId, endP, false, vocalRanges) * 0.45
                + structuralLeapCost(vId, mid.p, endP, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
              if (keyCtx.isMinor) c += melodicMinorStructuralPenalty(tiedPitch, mid.p, endP, true, true, keyCtx);
              opts.push({
                b1: tiedPitch, b2: mid.p, b3: endP,
                isDissonantSus: mid.isSus, resPitch: mid.isSus ? mid.p : null, brokeSync: false, localCost: c,
              });
            }
          }
        }
      } else {
        const tiedPitch = prevEnd;
        const tiedIsChordTone = chord.pcsSet.has(mod12(tiedPitch));

        if (!tiedIsChordTone) {
          // Genuine dissonant suspension! (§61-64)
          for (const resP of chordPitches) {
            const iv = analyzeInterval(tiedPitch, resP, keyCtx);
            const validDown = iv.genericInterval === 2 && iv.semiSigned < 0 && !iv.isAugOrDim;
            const validUp = iv.genericInterval === 2 && iv.semiSigned === 1 && keyCtx.hasLeadingTone
              && mod12(tiedPitch) === keyCtx.leadingTonePc && mod12(resP) === keyCtx.root;
            if (!validDown && !validUp) continue;
            // §34 Melodic minor: never allow VI# <-> VII♮ even in suspension resolution!
            if (!isBestEffort && !isLegalMelodicStepOrLeap(tiedPitch, resP, keyCtx, false)) continue;
            if (!passesStructuralMelodicHistory(state, vId, resP, 'sp4', keyCtx, m, measures)) {
              if (!isBestEffort) continue;
            }

            // Reward authentic downward Palestrina/Fux suspensions (`7-6`, `4-3`, `9-8`, `2-3`) without collapsing beam diversity!
            let c = pitchRegisterCost(vId, resP, false, vocalRanges) + (validDown ? -28 : -10);
            c += structuralLeapCost(vId, tiedPitch, resP, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
            if (keyCtx.isMinor) {
              // tiedPitch was prepared as a chord tone of `state.chord`, resP is chord tone of `chord`!
              c += melodicMinorStructuralPenalty(prevPrevSp4, tiedPitch, resP, true, true, keyCtx);
            }
            if (isPenult && keyCtx.hasLeadingTone && mod12(resP) === keyCtx.leadingTonePc) {
              c -= 75; // textbook cadential suspension into leading tone!
            }
            if (isPenult && (vId === topVoiceId || vId === botVoiceId)) {
              const dMod = Math.min(mod12(resP - keyCtx.root), 12 - mod12(resP - keyCtx.root));
              if (dMod <= 2) c -= 48;
            }
            opts.push({
              b1: tiedPitch,
              b3: resP,
              isDissonantSus: true,
              resPitch: resP,
              brokeSync: false,
              localCost: c,
            });
          }
        } else {
          // Consonant syncopation
          for (const nextP of chordPitches) {
            if (nextP === tiedPitch) continue;
            // §54/§56: Bass SP4 half note on beat 3 must NEVER land on chord 5th (creates illegal 6/4 fourth!)
            if (vId === botVoiceId && !chord.isSeventh && mod12(nextP) === chord.fifthPc && !isBestEffort) continue;
            if (!isLegalMelodicStepOrLeap(tiedPitch, nextP, keyCtx, false)) continue;
            if (!passesStructuralMelodicHistory(state, vId, nextP, 'sp4', keyCtx, m, measures)) continue;
            let c = pitchRegisterCost(vId, nextP, false, vocalRanges) + 8 + structuralLeapCost(vId, tiedPitch, nextP, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
            if (keyCtx.isMinor) {
              c += melodicMinorStructuralPenalty(prevPrevSp4, tiedPitch, nextP, true, true, keyCtx);
            }
            if (isPenult && keyCtx.hasLeadingTone && mod12(nextP) === keyCtx.leadingTonePc) {
              c -= 26;
            }
            if (isPenult && (vId === topVoiceId || vId === botVoiceId)) {
              const dMod = Math.min(mod12(nextP - keyCtx.root), 12 - mod12(nextP - keyCtx.root));
              if (dMod <= 2) c -= 48;
            }
            opts.push({
              b1: tiedPitch,
              b3: nextP,
              isDissonantSus: false,
              resPitch: null,
              brokeSync: false,
              localCost: c,
            });
          }
        }

        // §17 Syncopation break (1 per 10 measures allowed as yellow):
        // Only break if tied opts are empty, proactively in 'expanded', or if EVERY tied opt carries a yellow-level penalty (> 570)!
        const allTiedAwkward = opts.length > 0 && opts.every(o => o.localCost > 570);
        const canBreakNow = state.sp4BrokenCount[vId] === 0 && (opts.length === 0 || allowProactiveSp4Break || allTiedAwkward);
        if (canBreakNow || (isBestEffort && opts.length === 0)) {
          const breakPen = state.sp4BrokenCount[vId] === 0 ? 760 : 10000;
          const breakOpts = [];
          for (const p1 of chordPitches) {
            if (p1 === prevEnd) continue;
            if (vId === botVoiceId && mod12(p1) !== chord.bassPc && !isBestEffort) continue;
            if (!isBestEffort && !isLegalMelodicStepOrLeap(prevEnd, p1, keyCtx, false)) continue;
            if (!isBestEffort && !passesStructuralMelodicHistory(state, vId, p1, 'sp4', keyCtx, m, measures)) continue;
            const iv1 = analyzeInterval(prevEnd, p1, keyCtx);
            let c1 = structuralLeapCost(vId, prevEnd, p1, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
            if (m === 1 && state.chord.rootDeg === 0 && mod12(prevEnd) === state.chord.thirdPc) {
              c1 += 210; // Without the tie, the opening third is a green §57A exception.
            }
            if (Math.abs(p1 - prevEnd) >= 3 && state.chord.rootPc !== chord.rootPc) {
              const prevDir = prevPrevSp4 != null ? Math.sign(prevEnd - prevPrevSp4) : 0;
              if (!(prevDir !== 0 && prevDir === -Math.sign(p1 - prevEnd))) {
                c1 += (vId !== botVoiceId && Math.abs(p1 - prevEnd) >= 7) ? 320 : 36;
              }
            }
            if (keyCtx.isMinor) {
              c1 += melodicMinorStructuralPenalty(prevPrevSp4, prevEnd, p1, true, true, keyCtx);
            }
            for (const p3 of chordPitches) {
              if (p3 === p1) continue;
              if (vId === botVoiceId && !chord.isSeventh && mod12(p3) === chord.fifthPc && !isBestEffort) continue;
              if (!isBestEffort && !isLegalMelodicStepOrLeap(p1, p3, keyCtx, false)) continue;
              const iv2 = analyzeInterval(p1, p3, keyCtx);
              // §25: Forbid two unidirectional leaps (except two 3rds) or uncompensated 6th/8ve leap inside break!
              if (!isBestEffort && iv1.genericInterval >= 3 && iv2.genericInterval >= 3) {
                if (Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned) && !(iv1.genericInterval === 3 && iv2.genericInterval === 3)) continue;
                if (iv1.genericInterval >= 6 || iv2.genericInterval >= 6) continue;
              }
              if (!isBestEffort && iv1.genericInterval >= 6 && Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned)) continue;
              if (!isBestEffort && !passesStructuralMelodicHistory(state, vId, p1, 'sp4', keyCtx, m, measures, p3)) continue;
              let c2 = structuralLeapCost(vId, p1, p3, false, state, false, vId === topVoiceId, vId === botVoiceId, keyCtx, measures, vocalRanges);
              if (keyCtx.isMinor) {
                c2 += melodicMinorStructuralPenalty(prevEnd, p1, p3, true, true, keyCtx);
              }
              breakOpts.push({
                b1: p1,
                ...(qPerBar === 3 ? { b2: p1 } : {}),
                b3: p3,
                isDissonantSus: false,
                resPitch: null,
                brokeSync: true,
                localCost: breakPen + c1 + c2 + pitchRegisterCost(vId, p1, false, vocalRanges) + pitchRegisterCost(vId, p3, false, vocalRanges) * 0.6,
              });
            }
          }
          breakOpts.sort((a, b) => a.localCost - b.localCost);
          opts.push(...breakOpts.slice(0, 8));
        }
      }

      if (opts.length === 0) return [];
      opts.sort((a, b) => a.localCost - b.localCost);
      optionsByVoice[vId] = opts.slice(0, numVoices >= 5 ? (isBestEffort ? 5 : 7) : (isBestEffort ? 6 : 10));
    }
  }

  const results = [];
  const chosen = { 0: null, 4: null, 1: null, 2: null, 3: null };
  const feedbackPitches = feedbackPenalty ? [] : null;

  // Every pair of options is judged once and then looked up, however many combinations contain it.
  const optionAt = [0, 0, 0, 0, 0];
  const pairScene = { isLast, chord, state, voiceRoles, keyCtx, numVoices, topVoiceId, botVoiceId, tier, isBestEffort, qPerBar };
  const pairScores = [], bridgeCosts = {};
  const pairTransition = (i, j) => {
    const uId = activeVoiceIds[i], lId = activeVoiceIds[j];
    const scores = pairScores[i * 5 + j] ??= [];
    const key = optionAt[i] * optionsByVoice[lId].length + optionAt[j];
    return scores[key] ??= scorePairTransition(pairScene, uId, lId, chosen[uId], chosen[lId], j === i + 1) ?? false;
  };

  const dfs = (idx, runningVoiceCost) => {
    if (idx === activeVoiceIds.length) {
      let baseCost = state.cost + harmCost + runningVoiceCost;
      if (feedbackPitches) {
        for (const id of activeVoiceIds) feedbackPitches[id] = chosen[id].b1 ?? chosen[id].b3;
        baseCost += feedbackPenalty(m, chord.id, feedbackPitches);
      }
      const evaluated = evaluateMeasureCombination({
        m,
        measures,
        isLast,
        isPenult,
        chord,
        state,
        chosen,
        pairTransition,
        voiceRoles,
        activeVoiceIds,
        keyCtx,
        numVoices,
        topVoiceId,
        botVoiceId,
        entrySteps,
        rawBridgeCache,
        bridgeCosts,
        tier,
        allowAdjCrossing,
        isBestEffort,
        baseCost,
        meter,
        qPerBar,
        vocalRanges,
      });
      if (evaluated) results.push(evaluated);
      return;
    }

    const vId = activeVoiceIds[idx];
    const opts = optionsByVoice[vId];
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i];
      if (idx > 0 && !isBestEffort) {
        let prefixBad = false;
        for (let j = 0; j < idx; j++) {
          const prevVId = activeVoiceIds[j];
          const prevOpt = chosen[prevVId];
          const isAdj = j === idx - 1;
          if (prevOpt.b1 !== null && opt.b1 !== null) {
            if (opt.b1 > prevOpt.b1) {
              const pairKey = `${prevVId}-${vId}`;
              const prevRun = state.crossRun?.[pairKey] || 0;
              const canCross = isAdj && allowAdjCrossing && !isLast && prevRun < 1;
              if (!canCross) { prefixBad = true; break; }
            }
            if (opt.b1 === prevOpt.b1 && !isLast) {
              const isLow2In4v = numVoices >= 4 && j === activeVoiceIds.length - 2 && idx === activeVoiceIds.length - 1 && tier === 'expanded';
              if (!isLow2In4v) { prefixBad = true; break; }
            }
            if (keyCtx.hasLeadingTone && chord.rootDeg !== 2
              && mod12(opt.b1) === keyCtx.leadingTonePc && mod12(prevOpt.b1) === keyCtx.leadingTonePc) {
              prefixBad = true; break;
            }
          }
          if (prevOpt.b3 !== null && opt.b3 !== null && opt.b3 > prevOpt.b3) {
            if (!isAdj || !allowAdjCrossing) { prefixBad = true; break; }
          }
        }
        if (prefixBad) continue;
        chosen[vId] = opt;
        optionAt[idx] = i;
        for (let j = 0; j < idx && !prefixBad; j++) prefixBad = pairTransition(j, idx) === false;
        if (prefixBad) continue;
      }
      chosen[vId] = opt;
      optionAt[idx] = i;
      dfs(idx + 1, runningVoiceCost + opt.localCost);
    }
  };

  dfs(0, 0);
  return results;
}

/**
 * What two voices do with each other: intra-bar `b1 -> b3` (SP4 vs stationary & SP4 vs SP4) and across the
 * barline `m-1 -> m`. It follows from their two options alone, whatever the other voices sing.
 * @returns {{ cost: number, par36: object|null } | null} null when the pair is forbidden
 */
function scorePairTransition({
  isLast, chord, state, voiceRoles, keyCtx, numVoices, topVoiceId, botVoiceId, tier, isBestEffort, qPerBar,
}, uId, lId, uOpt, lOpt, isAdj) {
  let cost = 0, par36 = null;
  const rejectOrPenalize = (pts = 10000) => {
    if (!isBestEffort) return true;
    cost += pts;
    return false;
  };
  const roleU = voiceRoles[uId];
  const roleL = voiceRoles[lId];

  // 5a. Intra-measure transitions for fixed/SP4 voices (`b1 -> b3` in 4/4, `b1 -> b2 -> b3` in 3/4)
  const uB1 = uOpt.b1, uB2 = uOpt.b2 ?? uOpt.b3, uB3 = uOpt.b3;
  const lB1 = lOpt.b1, lB2 = lOpt.b2 ?? lOpt.b3, lB3 = lOpt.b3;
  const uKnownIntra = roleU === 'cantus' || roleU === 'sp1' || roleU === 'sp4';
  const lKnownIntra = roleL === 'cantus' || roleL === 'sp1' || roleL === 'sp4';
  if (uKnownIntra && lKnownIntra && uB1 !== null && uB3 !== null && lB1 !== null && lB3 !== null) {
    const intraSteps = qPerBar === 3 ? [[uB1, lB1, uB2, lB2, true], [uB2, lB2, uB3, lB3, false]] : [[uB1, lB1, uB3, lB3, true]];
    for (const [ua, la, ub, lb, isResStep] of intraSteps) {
      if (ua === ub && la === lb) continue;
      const m1 = mod12(Math.abs(ua - la));
      const m2 = mod12(Math.abs(ub - lb));
      const iv1 = analyzeInterval(Math.min(ua, la), Math.max(ua, la), keyCtx);
      const iv2 = analyzeInterval(Math.min(ub, lb), Math.max(ub, lb), keyCtx);
      const p8_1 = m1 === 0, p8_2 = m2 === 0;
      const p5_1 = m1 === 7 && iv1.simpleGeneric === 5;
      const p5_2 = m2 === 7 && iv2.simpleGeneric === 5;
      const d5_1 = m1 === 6 && iv1.simpleGeneric === 5;
      if (((p8_1 && p8_2) || (p5_1 && p5_2) || (d5_1 && p5_2)) && rejectOrPenalize(10000)) return null;

      const allowV7b = chord.isSeventh && (m2 === 10 || m2 === 2 || m2 === 5);
      if ((m2 === 1 || m2 === 2 || m2 === 10 || m2 === 11) && !allowV7b && rejectOrPenalize(10000)) return null;
      if (m2 === 6 && ((keyCtx.isAncient && !chord.isMusicaFicta) || lId === botVoiceId) && rejectOrPenalize(10000)) return null;

      // §64 [RED] Suspension resolution doubling via similar motion to 8ve/unison!
      if (isResStep && m2 === 0 && (uOpt.isDissonantSus || lOpt.isDissonantSus)) {
        const dUb = ub - ua;
        const dLb = lb - la;
        if (dUb !== 0 && dLb !== 0 && Math.sign(dUb) === Math.sign(dLb) && rejectOrPenalize(10000)) return null;
      }
    }
  }

  // §43 Downbeat-to-downbeat 5ths/8ves across adjacent measures (`m-1` beat 1 -> `m` beat 1):
  // Outer pair in similar motion is RED (`R43_BATTUTA.outer`); inner pair or contrary motion is YELLOW (`R43_BATTUTA.inner`).
  // (Direct bar-to-bar parallels when neither voice moved in `m-1` are separately hard-rejected under §42 below.)
  const prevB1U = state.beat1Pitches[uId];
  const prevB1L = state.beat1Pitches[lId];
  const currB1U = uOpt.b1;
  const currB1L = lOpt.b1;
  if (prevB1U !== null && prevB1L !== null && currB1U !== null && currB1L !== null && (prevB1U !== currB1U || prevB1L !== currB1L)) {
    const pmB1 = mod12(Math.abs(prevB1U - prevB1L));
    const cmB1 = mod12(Math.abs(currB1U - currB1L));
    const pivB1 = analyzeInterval(Math.min(prevB1U, prevB1L), Math.max(prevB1U, prevB1L), keyCtx);
    const civB1 = analyzeInterval(Math.min(currB1U, currB1L), Math.max(currB1U, currB1L), keyCtx);
    const samePerfB1 = (pmB1 === 0 && cmB1 === 0) || (pmB1 === 7 && pivB1.simpleGeneric === 5 && cmB1 === 7 && civB1.simpleGeneric === 5);
    if (samePerfB1) {
      const netDU = currB1U - prevB1U;
      const netDL = currB1L - prevB1L;
      const netContra = netDU !== 0 && netDL !== 0 && Math.sign(netDU) === -Math.sign(netDL);
      const isOuterB1 = uId === topVoiceId && lId === botVoiceId;
      if (!(isLast && netContra)) {
        if (isOuterB1 && !netContra) {
          if (rejectOrPenalize(10000)) return null;
        } else {
          cost += 540; // R43_BATTUTA.inner [YELLOW]
        }
      }
    }
  }

  // §43 Beat-3 to Beat-3 symmetric 5ths/8ves for fixed pairs (e.g. SP4 + SP1/CF/SP4)
  if (uKnownIntra && lKnownIntra && state.endPitches[uId] !== null && state.endPitches[lId] !== null && uB3 !== null && lB3 !== null) {
    const peU = state.endPitches[uId], peL = state.endPitches[lId];
    if ((peU !== uB3 || peL !== lB3) && (roleU === 'sp4' || roleL === 'sp4')) {
      const pm3 = mod12(Math.abs(peU - peL));
      const cm3 = mod12(Math.abs(uB3 - lB3));
      const piv3 = analyzeInterval(Math.min(peU, peL), Math.max(peU, peL), keyCtx);
      const civ3 = analyzeInterval(Math.min(uB3, lB3), Math.max(uB3, lB3), keyCtx);
      const samePerf3 = (pm3 === 0 && cm3 === 0) || (pm3 === 7 && piv3.simpleGeneric === 5 && cm3 === 7 && civ3.simpleGeneric === 5);
      if (samePerf3 && !isLast) {
        const netDU3 = uB3 - peU;
        const netDL3 = lB3 - peL;
        const netContra3 = netDU3 !== 0 && netDL3 !== 0 && Math.sign(netDU3) === -Math.sign(netDL3);
        const bothStartB3 = roleU === 'sp4' && roleL === 'sp4';
        const excA3 = netContra3 && !bothStartB3;
        if (!excA3) {
          if (numVoices < 4 && rejectOrPenalize(10000)) return null;
          cost += 680;
        }
      }
    }
  }

  const prevU = state.endPitches[uId];
  const prevL = state.endPitches[lId];
  const currU = uOpt.b1;
  const currL = lOpt.b1;
  if (prevU === null || prevL === null || currU === null || currL === null) return { cost, par36 };

  const uFixedStep = roleU === 'cantus' || roleU === 'sp1' || roleU === 'sp4';
  const lFixedStep = roleL === 'cantus' || roleL === 'sp1' || roleL === 'sp4';

  const dU = currU - prevU;
  const dL = currL - prevL;
  const prevDiff = Math.abs(prevU - prevL);
  const currDiff = Math.abs(currU - currL);
  const prevMod = mod12(prevDiff);
  const currMod = mod12(currDiff);

  const prevIv = analyzeInterval(Math.min(prevU, prevL), Math.max(prevU, prevL), keyCtx);
  const currIv = analyzeInterval(Math.min(currU, currL), Math.max(currU, currL), keyCtx);
  const prevP8 = prevMod === 0;
  const currP8 = currMod === 0;
  const prevP5 = prevMod === 7 && prevIv.simpleGeneric === 5;
  const currP5 = currMod === 7 && currIv.simpleGeneric === 5;
  const prevD5 = prevMod === 6 && prevIv.simpleGeneric === 5;

  // §55C Harmonic tritone resolution between non-bass voices (check BOTH beat 1 & beat 3 of `state.chord`!)
  if ((!keyCtx.isAncient || state.chord.isMusicaFicta) && lId !== botVoiceId && uId !== botVoiceId) {
    const prevB1U_tr = state.beat1Pitches[uId];
    const prevB1L_tr = state.beat1Pitches[lId];
    const b1Tritone = prevB1U_tr != null && prevB1L_tr != null && mod12(Math.abs(prevB1U_tr - prevB1L_tr)) === 6
      && state.chord.pcsSet.has(mod12(prevB1U_tr)) && state.chord.pcsSet.has(mod12(prevB1L_tr));
    const b3Tritone = uFixedStep && lFixedStep && prevMod === 6
      && state.chord.pcsSet.has(mod12(prevU)) && state.chord.pcsSet.has(mod12(prevL));

    const checkTritoneRes = (pFrom, pTo) => {
      if (pFrom == null || pTo == null || pTo === pFrom) return true;
      const avail = expectedTritoneResolutionPcs(mod12(pFrom), keyCtx).filter(pc => chord.pcsSet.has(pc));
      return avail.length === 0 || (avail.includes(mod12(pTo)) && Math.abs(pTo - pFrom) <= 2);
    };

    // Only the top voice owes the resolution in every case (R55_TRITONE); inner voices are Y55_TRITONE.
    const innerFree = tier === 'expanded';
    const failsAsInner = id => innerFree && id !== topVoiceId;
    if (b3Tritone) {
      for (const [id, from, to] of [[uId, prevU, currU], [lId, prevL, currL]]) {
        if (checkTritoneRes(from, to)) continue;
        if (failsAsInner(id)) cost += 580;
        else if (rejectOrPenalize(10000)) return null;
      }
    }
    if (b1Tritone) {
      // If a fixed whole-note voice (CF/SP1) formed a tritone on beat 1, it continues to bar end and MUST resolve!
      if ((roleU === 'cantus' || roleU === 'sp1') && !checkTritoneRes(prevB1U_tr, currU) && rejectOrPenalize(10000)) return null;
      if ((roleL === 'cantus' || roleL === 'sp1') && !checkTritoneRes(prevB1L_tr, currL) && rejectOrPenalize(10000)) return null;
    }
  }

  if (uFixedStep && lFixedStep) {
    if (dU !== 0 || dL !== 0) {
      if (((prevP8 && currP8) || (prevP5 && currP5) || (prevD5 && currP5)) && rejectOrPenalize(10000)) return null;
      if (numVoices === 2 && prevP5 && currMod === 6 && currIv.simpleGeneric === 5 && rejectOrPenalize(10000)) return null;
    }

    const isOuter = uId === topVoiceId && lId === botVoiceId;
    const bothNewOnsets = (roleU !== 'sp4' || uOpt.brokeSync || isLast)
      && (roleL !== 'sp4' || lOpt.brokeSync || isLast);
    if (bothNewOnsets && dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL) && (currP5 || currP8) && currDiff > 0) {
      if (isOuter && state.chord !== chord) {
        const allowedFinal8ve = isLast && currP8 && Math.abs(dU) <= 2;
        if (!allowedFinal8ve) {
          if (Math.abs(dU) > 2) {
            if (rejectOrPenalize(10000)) return null; // R44_HIDDEN_OUT.leap [RED]
          } else {
            cost += 540; // R44_HIDDEN_OUT.step [YELLOW]
          }
        }
      } else if (!isOuter && Math.abs(dU) > 2 && Math.abs(dL) > 2) {
        const hasCommonPrev = state.chord.pcsSet.has(mod12(currU)) || state.chord.pcsSet.has(mod12(currL));
        if (!hasCommonPrev) cost += 590; // Y44_UPBEAT_OUT (§45)
      }
    }

    // §53B [RED] Similar motion into unison on beat 1 (except final cadence with upper voice stepwise)
    // and oblique motion into unison from a minor 2nd (1 semitone)!
    if (currDiff === 0 && prevDiff > 0) {
      if (bothNewOnsets && dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
        const higherDelta = prevU >= prevL ? dU : dL;
        const allowedFinalStep = isLast && Math.abs(higherDelta) <= 2;
        if (!allowedFinalStep && rejectOrPenalize(10000)) return null;
      } else if ((dU === 0 || dL === 0) && prevDiff === 1) {
        if (rejectOrPenalize(10000)) return null;
      }
      if (!isLast) cost += 590; // Y53_UNISON_4V
    }

    // §50 Voice overlapping (including leaving unison by similar motion, and 4v adjacent gapless touching exception!)
    if (bothNewOnsets && dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
      const normalOrd = prevU >= prevL && currU >= currL;
      const crossedOrd = prevL > prevU && currL > currU;
      if (normalOrd || crossedOrd) {
        const hiPrev = normalOrd ? prevU : prevL;
        const loPrev = normalOrd ? prevL : prevU;
        const hiCurr = normalOrd ? currU : currL;
        const loCurr = normalOrd ? currL : currU;
        const strictOv = loCurr > hiPrev || hiCurr < loPrev;
        const touchOv = !strictOv && (loCurr === hiPrev || hiCurr === loPrev);
        
        if (strictOv || (touchOv && !(numVoices >= 4 && isAdj))) {
          cost += 640;
        }
      }
    }

    // §40 Track consecutive parallel 3rds/4ths/6ths between fixed voices (avoids Y40_PAR_3_6!)
    if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) {
      const ig = currIv.simpleGeneric;
      if ((ig === 3 || ig === 4 || ig === 6) && prevIv.simpleGeneric === ig) {
        const prevRec = state.par36Run?.[`${uId}-${lId}`];
        const run = (prevRec && prevRec.iv === ig) ? prevRec.count + 1 : 2;
        par36 = { iv: ig, count: run };
        const maxAllow = ig === 4 ? 2 : 3;
        if (run > maxAllow) cost += 45; // Y40_PAR_3_6 (GREEN)
      }
    }
  } else {
    if ((prevP8 && currP8) || (prevP5 && currP5)) {
      const involvesSp2 = (roleU === 'sp2' && lFixedStep) || (roleL === 'sp2' && uFixedStep) || (roleU === 'sp2' && roleL === 'sp2');
      cost += involvesSp2 ? 120 : 40;
    }
  }

  // §37 Strong outer-voice contrary & oblique motion preference (directly targets G37_SIMILAR!)
  // Only weight heavily when BOTH outer voices are fixed (florid beat-4 approaches are scored accurately in Stage 2!)
  if (uId === topVoiceId && lId === botVoiceId) {
    if (uFixedStep && lFixedStep) {
      if (dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL)) cost -= 36;
      else if (dU === 0 || dL === 0) cost -= 14;
      else cost += 255;
    } else {
      if (dU !== 0 && dL !== 0 && Math.sign(dU) === -Math.sign(dL)) cost -= 8;
      else if (dU !== 0 && dL !== 0 && Math.sign(dU) === Math.sign(dL)) cost += 22;
    }
  }
  return { cost, par36 };
}

function evaluateMeasureCombination({
  m,
  measures,
  isLast,
  isPenult,
  chord,
  state,
  chosen,
  pairTransition,
  voiceRoles,
  activeVoiceIds,
  keyCtx,
  numVoices,
  topVoiceId,
  botVoiceId,
  entrySteps,
  rawBridgeCache,
  bridgeCosts,
  tier = 'strict',
  allowAdjCrossing,
  isBestEffort,
  baseCost,
  meter = '4/4',
  qPerBar = 4,
  vocalRanges = VOCAL_RANGES,
}) {
  let cost = baseCost;
  const rejectOrPenalize = (pts = 10000) => {
    if (!isBestEffort) return true;
    cost += pts;
    return false;
  };

  // Track crossing runs & forbid non-adjacent crossing even when adjacent crossing is allowed!
  const nextCrossRun = {};
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const uId = activeVoiceIds[i];
      const lId = activeVoiceIds[j];
      const uP = chosen[uId].b1;
      const lP = chosen[lId].b1;
      if (uP === null || lP === null) continue;
      if (lP === uP && !isLast) {
        const isLow2In4v = numVoices >= 4 && i === activeVoiceIds.length - 2 && j === activeVoiceIds.length - 1 && tier === 'expanded';
        if (!isLow2In4v && rejectOrPenalize(10000)) return null;
      }
      if (lP > uP) {
        if (j > i + 1 || isLast || numVoices === 2) {
          if (rejectOrPenalize(10000)) return null;
        } else {
          const pk = `${uId}-${lId}`;
          const run = (state.crossRun?.[pk] || 0) + 1;
          nextCrossRun[pk] = run;
          if (run > 1 && rejectOrPenalize(10000)) return null;
          cost += 245; // G50 short adjacent crossing
        }
      }
    }
  }

  // 1. Check actual lowest sounding voice on beat 1 matches `chord.bassPc` (run cheap O(1) checks BEFORE florid bridge generation!)
  if (m === 1 && voiceRoles[botVoiceId] === 'sp2' && entrySteps[botVoiceId] === 2 && chord.bassPc === state.chord.bassPc) {
    // Entering on bar 1 beat 3 with the exact same bass pitch-class as bar 2 beat 1 forces an awkward octave plunge (e.g. C4->C3)!
    cost += 280;
  }
  const b1Sounding = [];
  for (const v of activeVoiceIds) if (chosen[v].b1 !== null) b1Sounding.push(v);
  if (b1Sounding.length >= 2) {
    let lowV = b1Sounding[0];
    for (const v of b1Sounding) {
      if (chosen[v].b1 < chosen[lowV].b1) lowV = v;
    }
    const lowOpt = chosen[lowV];
    const effectiveBassPitch = lowOpt.isDissonantSus ? lowOpt.resPitch : lowOpt.b1;
    if (mod12(effectiveBassPitch) !== chord.bassPc) {
      if (rejectOrPenalize(10000)) return null;
    }

    for (const uV of b1Sounding) {
      if (uV === lowV) continue;
      const uOpt = chosen[uV];
      if (!lowOpt.isDissonantSus && !uOpt.isDissonantSus) {
        const semi = mod12(uOpt.b1 - lowOpt.b1);
        const allowV7 = chord.isSeventh && (semi === 10 || semi === 5);
        if (semi === 5 && !allowV7 && rejectOrPenalize(10000)) return null;
        if (semi === 6 && rejectOrPenalize(10000)) return null;
        if ((semi === 1 || semi === 2 || semi === 10 || semi === 11) && !allowV7 && rejectOrPenalize(10000)) return null;
      }
    }
  }

  // 1b. §8 Fn. 6: If previous chord was V7, EVERY fixed voice (incl. CF!) holding chord 7th at bar end must resolve stepwise down!
  if (state.chord.isSeventh && state.chord.seventhPc != null) {
    for (const vId of activeVoiceIds) {
      const r = voiceRoles[vId];
      if (r !== 'cantus' && r !== 'sp1' && r !== 'sp4') continue;
      const pPrev = state.endPitches[vId];
      const pCurr = chosen[vId].b1;
      if (pPrev != null && pCurr != null && mod12(pPrev) === state.chord.seventhPc) {
        const diff = pCurr - pPrev;
        if (diff !== -1 && diff !== -2 && rejectOrPenalize(10000)) return null;
      }
    }
  }

  // 2. Check SP4 suspension rules (§52 doubling, §65 clash, §63B 5th/8ve prep)
  for (const vId of activeVoiceIds) {
    const opt = chosen[vId];
    if (!opt.isDissonantSus) continue;
    const susPc = mod12(opt.b1);
    const resPc = mod12(opt.resPitch);

    for (const oId of b1Sounding) {
      if (oId === vId) continue;
      const oPitch = chosen[oId].b1;
      if (mod12(oPitch) === susPc && rejectOrPenalize(10000)) return null;
      if (mod12(oPitch) === resPc) {
        const resBelowSus = oPitch < opt.b1;
        const distGreater2 = (opt.b1 - oPitch) > 2;
        const resInBass = oId === b1Sounding[b1Sounding.length - 1];
        const hasBetween = b1Sounding.some(k => chosen[k].b1 > oPitch && chosen[k].b1 < opt.b1 && !chosen[k].isDissonantSus);
        if (!((resBelowSus && resInBass && distGreater2) || (numVoices >= 4 && resBelowSus && distGreater2 && hasBetween))) {
          if (rejectOrPenalize(10000)) return null;
        }
      }
      // Strongly avoid harsh minor-2nd crush (1 semitone, e.g. Bass E3 vs Tenor F3) against any suspension!
      const rawSusGap = Math.abs(oPitch - opt.b1);
      if (rawSusGap === 1) {
        cost += (vId === botVoiceId || oId === botVoiceId) ? 420 : 220;
      } else if (rawSusGap === 2 && vId === botVoiceId && opt.b1 <= 53) {
        cost += 45;
      }
      if (voiceRoles[oId] === 'cantus' || voiceRoles[oId] === 'sp1') {
        const prevOPitch = state.endPitches[oId];
        if (prevOPitch !== null) {
          const prepMod = mod12(Math.abs(opt.b1 - prevOPitch));
          const resMod = mod12(Math.abs(opt.resPitch - oPitch));
          if ((prepMod === 7 && resMod === 7) || (prepMod === 0 && resMod === 0)) cost += 580; // Y63_SUS_PREP
          if (numVoices === 2 && prepMod === 5) cost += 580; // §54 2v suspension 4th prep
        }
      }
    }
  }

  // 3. §52 Leading tone doubling & §57B Leading tone presence in penultimate chord (incl. Musica Ficta!)
  const activeLtPc = chord.usesFictaLeadingTone
    ? keyCtx.fictaRaised7Pc
    : (keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null);
  if (activeLtPc != null) {
    let ltB1 = 0, ltB3 = 0;
    for (const v of activeVoiceIds) {
      if (chosen[v].b1 !== null && mod12(chosen[v].b1) === activeLtPc) ltB1++;
      if (chosen[v].b3 !== null && mod12(chosen[v].b3) === activeLtPc) ltB3++;
    }
    const allSp1 = ltB1 >= 2 && activeVoiceIds.every(v => voiceRoles[v] === 'cantus' || voiceRoles[v] === 'sp1');
    if (ltB1 >= 2 && !allSp1 && rejectOrPenalize(10000)) return null;
    if (ltB3 >= 2 && rejectOrPenalize(10000)) return null;

    if (isPenult) {
      const hasLT = ltB1 > 0 || ltB3 > 0;
      const anyFlorid = activeVoiceIds.some(v => voiceRoles[v] === 'sp2' || voiceRoles[v] === 'sp3');
      if (keyCtx.hasLeadingTone) {
        if (!hasLT && !anyFlorid) {
          if (!(chord.rootDeg === 4 && chord.inversion === 0)) {
            if (rejectOrPenalize(10000)) return null;
          }
          cost += 120;
        } else if (!hasLT && anyFlorid) {
          cost += 45;
        }
      } else if (chord.usesFictaLeadingTone && !hasLT) {
        // Don't label a penultimate chord as Musica Ficta V/#vii°6 unless the raised 7th actually sounds (or a florid voice supplies it)
        cost += anyFlorid ? 25 : 85;
      }
    }
  }
  if (isLast && chord.isPicardy && keyCtx.fictaPicardyPc != null) {
    const hasPicardy3rd = b1Sounding.some(v => mod12(chosen[v].b1) === keyCtx.fictaPicardyPc);
    cost += hasPicardy3rd ? (keyCtx.mode === 'phrygian' ? -22 : -14) : 45;
  }

  // 4. §58 Chord completeness
  if (!isLast && b1Sounding.length >= 3) {
    let has1 = false, has3 = false, has5 = false, hasDirectChordTone = false;
    for (const vId of b1Sounding) {
      const opt = chosen[vId], pc = mod12(opt.isDissonantSus ? opt.resPitch : opt.b1);
      if (!opt.isDissonantSus) hasDirectChordTone = true;
      if (pc === chord.rootPc) has1 = true;
      if (pc === chord.thirdPc) has3 = true;
      if (pc === chord.fifthPc) has5 = true;
    }
    if (!hasDirectChordTone && rejectOrPenalize(10000)) return null;

    if (!has3 || (!has1 && !has5)) cost += 590;
    else if (isPenult && !chord.isSeventh && (!has1 || !has3 || !has5)) cost += 380;
    else if (!has1) cost += 255; // G58_FULL_TRIAD.root
    else if (!has5) cost += 200; // G58_FULL_TRIAD.fifth: the gentlest gap

    // §52 Avoid doubling a chord tone that forms a harmonic tritone with another sounding chord tone
    if (!keyCtx.isAncient) {
      let sounding = 0, doubled = 0;
      for (const vId of b1Sounding) {
        if (chosen[vId].isDissonantSus) continue;
        const bit = 1 << mod12(chosen[vId].b1);
        doubled |= sounding & bit;
        sounding |= bit;
      }
      // Tones a tritone apart lie six bits apart.
      for (let left = doubled & ((sounding >> 6) | (sounding << 6)); left; left &= left - 1) cost += 580;
    }
  }

  // 4b. §57A General penultimate cadence reachability (ALL modes & chords!):
  // If top SP1/SP4 voice ends `isPenult` on a pitch that CANNOT legally reach ANY tonic pitch in `isLast`
  // (or would cause parallel/antiparallel 8ves against Bass moving to tonic), penalize heavily BEFORE final bar!
  if (isPenult) {
    const rTop = voiceRoles[topVoiceId];
    const topEnd = chosen[topVoiceId].b3;
    const botEnd = chosen[botVoiceId].b3;
    if ((rTop === 'sp1' || rTop === 'sp4') && topEnd !== null) {
      const tonicPitches = getPitchesInRangeWithFallback(topVoiceId, new Set([keyCtx.root]), 0);
      const botEndsOnSamePc = botEnd !== null && mod12(topEnd) === mod12(botEnd) && mod12(botEnd) !== keyCtx.root;
      const canReachTonic = !botEndsOnSamePc && tonicPitches.some(pT =>
        pT !== topEnd && isLegalMelodicStepOrLeap(topEnd, pT, keyCtx, false)
      );
      if (!canReachTonic) {
        cost += 850;
      }
    }
  }

  // 4c. §36B Cross-voice chromatic false relation between adjacent harmonies (Melodic Minor & Musica Ficta!)
  if (keyCtx.isMinor || keyCtx.musicaFicta) {
    let prevBits = 0, currBits = 0;
    for (const vId of activeVoiceIds) {
      const pp = state.endPitches[vId];
      if (pp !== null && state.chord.pcsSet.has(mod12(pp))) prevBits |= 1 << mod12(pp);
      const cp1 = chosen[vId].b1;
      const cp3 = chosen[vId].b3;
      if (cp1 !== null && chord.pcsSet.has(mod12(cp1))) currBits |= 1 << mod12(cp1);
      if (cp3 !== null && chord.pcsSet.has(mod12(cp3))) currBits |= 1 << mod12(cp3);
    }
    const prevPcs = { has: pc => pc != null && (prevBits & (1 << pc)) !== 0 }, currPcs = { has: pc => pc != null && (currBits & (1 << pc)) !== 0 };
    const clash6 = keyCtx.isMinor && ((prevPcs.has(keyCtx.natural6Pc) && currPcs.has(keyCtx.raised6Pc))
      || (prevPcs.has(keyCtx.raised6Pc) && currPcs.has(keyCtx.natural6Pc)));
    const clash7 = keyCtx.isMinor && ((prevPcs.has(keyCtx.natural7Pc) && currPcs.has(keyCtx.raised7Pc))
      || (prevPcs.has(keyCtx.raised7Pc) && currPcs.has(keyCtx.natural7Pc)));
    const clashFicta7 = keyCtx.musicaFicta && keyCtx.fictaRaised7Pc != null
      && ((prevPcs.has(keyCtx.natural7Pc) && currPcs.has(keyCtx.fictaRaised7Pc))
        || (prevPcs.has(keyCtx.fictaRaised7Pc) && currPcs.has(keyCtx.natural7Pc)));
    const clashPicardy = keyCtx.musicaFicta && keyCtx.fictaPicardyPc != null
      && ((prevPcs.has(keyCtx.baseScalePcs[2]) && currPcs.has(keyCtx.fictaPicardyPc))
        || (prevPcs.has(keyCtx.fictaPicardyPc) && currPcs.has(keyCtx.baseScalePcs[2])));
    if (clash6 || clash7 || clashFicta7 || clashPicardy) cost += 580;
  }

  // 5. Pairwise transitions, see scorePairTransition()
  const nextPar36Run = {};
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const pair = pairTransition(i, j);
      if (!pair) return null;
      cost += pair.cost;
      if (pair.par36) nextPar36Run[`${activeVoiceIds[i]}-${activeVoiceIds[j]}`] = pair.par36;
    }
  }

  // 5b. Verify every SP2/SP3 voice has >= 1 valid bridge figure in measure `m - 1` & reward smooth bridges!
  if (!isBestEffort) {
    for (const vId of activeVoiceIds) {
      const role = voiceRoles[vId];
      if (role !== 'sp2' && role !== 'sp3') continue;
      const pNext = chosen[vId].b1;
      if (pNext === null) continue;
      const bestBridgeCost = bestFloridBridgeCostInPrevMeasure({
        vId,
        role,
        prevM: m - 1,
        measures,
        prevChord: state.chord,
        nextChord: chord,
        pStart: (m - 1 === 0) ? null : state.beat1Pitches[vId],
        pNext,
        entryStep: entrySteps[vId],
        allowLateSp3Entry: m === 1 && role === 'sp3' && canDelaySp3Opening(entrySteps, vId, meter),
        state,
        chosen,
        voiceRoles,
        activeVoiceIds,
        botVoiceId,
        numVoices,
        keyCtx,
        rawBridgeCache,
        bridgeCosts,
        allowSoftLeaps: tier !== 'strict',
        meter,
        qPerBar,
        vocalRanges,
      });
      if (bestBridgeCost === null) return null;
      const bridgeScaled = bestBridgeCost >= 500
        ? Math.min(950, bestBridgeCost * 1.1)
        : Math.max(-20, Math.min(280, bestBridgeCost * 0.36));
      cost += bridgeScaled;
    }
  }

  // 6. §39 All voices moving in similar direction to beat 1 (in >= 3 voices)
  if (numVoices >= 3 && !isLast && chord.inversion !== 1) {
    let allSameDir = true;
    let dir = 0;
    for (const vId of activeVoiceIds) {
      const prevP = state.endPitches[vId];
      const currP = chosen[vId].b1;
      const isTied = voiceRoles[vId] === 'sp4' && !chosen[vId].brokeSync;
      if (prevP === null || currP === null || isTied || currP === prevP) {
        allSameDir = false;
        break;
      }
      const d = Math.sign(currP - prevP);
      if (dir === 0) dir = d;
      else if (d !== dir) { allSameDir = false; break; }
    }
    if (allSameDir) cost += 290;
  }

  // 7. §57 Premature V -> I authentic cadence
  if (
    !isLast &&
    state.chord.rootDeg === 4 && state.chord.inversion === 0 &&
    chord.rootDeg === 0 && chord.inversion === 0 &&
    mod12(chosen[topVoiceId].b1) === keyCtx.root &&
    mod12(chosen[botVoiceId].b1) === keyCtx.root
  ) {
    cost += 400;
  }

  // 8. Choral spacing (keep adjacent upper voices S-M, M-A, S-A, A-T within an octave!) & Lower-Interval Limit
  const b1Map = {};
  for (const vId of activeVoiceIds) b1Map[vId] = chosen[vId]?.b1 ?? null;
  cost += choralSpacingCost(activeVoiceIds, b1Map, voiceRoles[botVoiceId] === 'sp2' || voiceRoles[botVoiceId] === 'sp3');

  // 8b. Sonority balance (2v imperfect consonance preference; gentle 4-5v doubling tie-breaker in Stage 1)
  if (!isLast && m > 0) {
    if (numVoices === 2) {
      const pU = b1Map[topVoiceId];
      const pL = b1Map[botVoiceId];
      if (pU != null && pL != null) {
        const ivm = mod12(Math.abs(pU - pL));
        if (ivm === 3 || ivm === 4 || ivm === 8 || ivm === 9) cost -= 18;
        else if (ivm === 0 || ivm === 7) cost += 20;
      }
    } else if (numVoices >= 4 && !chord.isSeventh) {
      let rootCnt = 0, thirdCnt = 0;
      for (const vId of activeVoiceIds) {
        const p = b1Map[vId];
        if (p == null) continue;
        const pc = mod12(p);
        if (pc === chord.rootPc) rootCnt++;
        else if (pc === chord.thirdPc) thirdCnt++;
      }
      if (chord.inversion === 0) {
        if (rootCnt >= 2) cost -= 3;
        if (thirdCnt >= 2) {
          const outerThird = b1Map[topVoiceId] != null && b1Map[botVoiceId] != null
            && mod12(b1Map[topVoiceId]) === chord.thirdPc && mod12(b1Map[botVoiceId]) === chord.thirdPc;
          cost += chord.quality === 'major' ? (outerThird ? 10 : 7) : 2;
        }
      } else if (chord.inversion === 1) {
        if (thirdCnt >= 2) {
          if (chord.rootDeg === 1 || chord.rootDeg === 6) cost -= 4;
          else if (chord.quality === 'major') cost += 6;
        }
      }
    }
  }

  // 9. §11 Exact beat-1 + beat-3 register disbalance tracking (<= 6 consecutive quarters per §11 Fn. 7!):
  // Fixed whole-bar voices hold Beat 1 through Beat 3; SP4 holds Beat 1..2 and moves on Beat 3..4;
  // Florid SP2/SP3 voices only commit Beat 1 (1–2 quarters) and may leave extreme register by Beat 3 (verified beat-by-beat in Stage 2!).
  let nextDisbalSteps = 0;
  {
    let lowB1Fixed = false, highB1Fixed = false, lowB1Any = false, highB1Any = false;
    let lowB1Sp3Only = true, highB1Sp3Only = true;
    let lowB3Fixed = false, highB3Fixed = false;
    for (const vId of activeVoiceIds) {
      const role = voiceRoles[vId];
      const p1 = chosen[vId]?.b1;
      const p3 = chosen[vId]?.b3;
      if (p1 !== null && p1 !== undefined) {
        const r1 = getVoiceRegister(vId, p1, vocalRanges);
        const isFixed = role === 'cantus' || role === 'sp1' || role === 'sp4';
        if (r1 === 0) {
          lowB1Any = true;
          if (isFixed) lowB1Fixed = true;
          if (role !== 'sp3') lowB1Sp3Only = false;
        } else if (r1 === 2) {
          highB1Any = true;
          if (isFixed) highB1Fixed = true;
          if (role !== 'sp3') highB1Sp3Only = false;
        }
      }
      if (p3 !== null && p3 !== undefined && (role === 'cantus' || role === 'sp1' || role === 'sp4')) {
        const r3 = getVoiceRegister(vId, p3, vocalRanges);
        if (r3 === 0) lowB3Fixed = true;
        else if (r3 === 2) highB3Fixed = true;
      }
    }
    const disbalB1 = lowB1Any && highB1Any;
    const disbalB3 = lowB3Fixed && highB3Fixed;
    let peakDisbal = state.disbalSteps;
    if (disbalB1) {
      const b1Dur = ((!lowB1Fixed && lowB1Sp3Only) || (!highB1Fixed && highB1Sp3Only)) ? 1 : (qPerBar === 3 ? 1 : 2);
      peakDisbal = state.disbalSteps + b1Dur;
      if (disbalB3) {
        nextDisbalSteps = state.disbalSteps + qPerBar;
        peakDisbal = nextDisbalSteps;
      } else {
        nextDisbalSteps = 0;
      }
    } else if (disbalB3) {
      nextDisbalSteps = qPerBar === 3 ? 2 : 2;
      peakDisbal = Math.max(peakDisbal, nextDisbalSteps);
    } else {
      nextDisbalSteps = 0;
    }
    if (peakDisbal > 6) cost += 580; // R11_DISBAL_RED (YELLOW)
    else if (peakDisbal >= 4) cost += 48; // Y11_DISBAL (GREEN)
    else if (disbalB1 || disbalB3) cost += 24;
  }

  const beat1Pitches = { 0: null, 4: null, 1: null, 2: null, 3: null };
  const endPitches = { 0: null, 4: null, 1: null, 2: null, 3: null };
  const sp4ResPitches = { 0: null, 4: null, 1: null, 2: null, 3: null };
  const sp4BrokenCount = { ...state.sp4BrokenCount };
  const sp1RepeatCount = { ...state.sp1RepeatCount };

  for (const vId of activeVoiceIds) {
    beat1Pitches[vId] = chosen[vId].b1;
    endPitches[vId] = chosen[vId].b3;
    sp4ResPitches[vId] = chosen[vId].resPitch;
    if (chosen[vId].brokeSync) sp4BrokenCount[vId] += 1;
    if (voiceRoles[vId] === 'sp1' && chosen[vId].b1 === state.endPitches[vId]) {
      sp1RepeatCount[vId] += 1;
    }
  }

  void allowAdjCrossing;

  return {
    m,
    chord,
    prevChord2: state.chord,
    progPrefix: m <= 3 ? `${state.progPrefix}-${chord.label}` : state.progPrefix,
    beat1Pitches,
    endPitches,
    sp4ResPitches,
    sp4BrokenCount,
    sp1RepeatCount,
    crossRun: nextCrossRun,
    par36Run: nextPar36Run,
    chosenMeta: { ...chosen },
    disbalSteps: nextDisbalSteps,
    cost,
    parent: state,
    lines: {},
    steps: null,
  };
}

/**
 * Penalizes hollow spacing (> 1 octave) between adjacent upper voices (S-A, A-T),
 * keeping Alto naturally close to Soprano and Tenor close to Alto even when Soprano is high!
 */
function choralSpacingCost(activeVoiceIds, pitchMap, botIsFlorid = false) {
  let c = 0;
  let maskPen = 0;
  for (let i = 0; i < activeVoiceIds.length - 1; i++) {
    const u = activeVoiceIds[i];
    const l = activeVoiceIds[i + 1];
    const pU = pitchMap[u];
    const pL = pitchMap[l];
    if (!botIsFlorid && pU != null && pL != null && pU > pL) {
      maskPen += lowerIntervalMaskingCost(pL, pU, true);
    }
    // Bass-Tenor (2-3) may freely exceed an octave; upper pairs (0-1, 1-2) must stay <= 12 semitones!
    if (l === 3 && activeVoiceIds.length >= 3) {
      if (pU != null && pL != null && pU - pL <= 2 && pU >= pL) c += 36; // avoid cramming Tenor right on top of Bass
      continue;
    }
    if (!isAdjacentUpperPair(u, l)) continue;
    if (pU == null || pL == null) continue;
    const gap = pU - pL;
    if (gap > 12) c += 68 + (gap - 12) * 18;
    else if (gap >= 3 && gap <= 10) c -= 6;
  }
  return c + Math.min(18, Math.round(maskPen * 0.35));
}

function melodicMinorStructuralPenalty(prevPrev, prevP, currP, isPrevCT, isCurrCT, keyCtx) {
  let c = 0;
  const pcPrev = mod12(prevP);
  const pcCurr = mod12(currP);
  // §35A/B: VI# chord tone must be entered & left by ascending step; VII♮ chord tone by descending step!
  if (isPrevCT) {
    if (pcPrev === keyCtx.raised6Pc && (currP <= prevP || currP - prevP > 2)) c += 600;
    if (pcPrev === keyCtx.natural7Pc && (currP >= prevP || prevP - currP > 2)) c += 600;
  }
  if (isCurrCT) {
    if (pcCurr === keyCtx.raised6Pc && (currP <= prevP || currP - prevP > 2)) c += 600;
    if (pcCurr === keyCtx.natural7Pc && (currP >= prevP || prevP - currP > 2)) c += 600;
  }
  // §36A Altered & unaltered VI/VII in adjacent harmonies within 1-2 notes
  if (prevPrev != null) {
    const pcPP = mod12(prevPrev);
    if ((pcPP === keyCtx.natural6Pc && pcCurr === keyCtx.raised6Pc) || (pcPP === keyCtx.raised6Pc && pcCurr === keyCtx.natural6Pc)) c += 590;
    if ((pcPP === keyCtx.natural7Pc && pcCurr === keyCtx.raised7Pc) || (pcPP === keyCtx.raised7Pc && pcCurr === keyCtx.natural7Pc)) c += 590;
  }
  return c;
}

/**
 * Refined vocal leap & stagnation cost for structural SP1 / SP4 voices.
 */
/** All notes this voice has sung so far, oldest first. Spelled out once per state. */
function lineOf(state, vId) {
  let line = state.lines[vId];
  if (!line) {
    line = state.parent ? lineOf(state.parent, vId) : [];
    const early = state.chosenMeta?.[vId]?.brokeSync ? state.beat1Pitches[vId] : null, end = state.endPitches[vId];
    if (early != null || end != null) line = [...line, ...(early != null ? [early] : []), ...(end != null ? [end] : [])];
    state.lines[vId] = line;
  }
  return line;
}

// The same step out of a state is asked for under every chord that contains its goal. The answer
// depends on the line alone, so it is kept until the bar is done.
function structuralLeapCost(vId, prevP, currP, isRepeat, state, ...scene) {
  const known = state.steps ??= new Map();
  const key = ((vId * 128 + prevP) * 128 + currP) * 2 + (isRepeat ? 1 : 0);
  let cost = known.get(key);
  if (cost === undefined) known.set(key, cost = leapCost(vId, prevP, currP, isRepeat, lineOf(state, vId), ...scene));
  return cost;
}

function passesStructuralMelodicHistory(state, vId, nextPitch, role, keyCtx, m = -1, measures = -1, extraNextPitch = null) {
  const known = state.steps ??= new Map();
  const key = -1 - ((vId * 128 + nextPitch) * 128 + (extraNextPitch ?? 0));
  let passes = known.get(key);
  if (passes === undefined) known.set(key, passes = passesMelodicHistory(lineOf(state, vId), nextPitch, role, keyCtx, m, measures, extraNextPitch));
  return passes;
}

function leapCost(vId, prevP, currP, isRepeat, hist, isLast = false, isTopVoice = false, isBotVoice = false, keyCtx = null, measures = 0, vocalRanges = VOCAL_RANGES) {
  if (isRepeat) return 585;
  const dist = Math.abs(currP - prevP);
  let c = 0;
  if (dist <= 2) c = 0;       // stepwise ideal!
  else if (dist <= 4) c = 10; // gentle 3rd
  else if (dist === 5) c = 20; // 4th
  else if (dist === 7) c = (vId === 3 ? 22 : 30); // 5th (more natural in Bass!)
  else if (dist <= 9) c = 98; // 6th: expressive, keep rare!
  else c = (vId === 3 ? 235 : 220); // octave: very rare, avoid Bass octave-teleporting!

  const prevPrev = hist.length >= 2 ? hist[hist.length - 2] : null;
  if (prevPrev != null) {
    const prevMove = prevP - prevPrev;
    const currMove = currP - prevP;
    if (Math.abs(prevMove) >= 5 && dist <= 2 && Math.sign(currMove) === -Math.sign(prevMove)) {
      c -= 18;
    }
    // §25 Check if previous 5th leap (`prevPrev -> prevP`) lacked immediate opposite motion!
    if (Math.abs(prevMove) === 7 && Math.sign(currMove) !== -Math.sign(prevMove)) {
      const p3Back = hist.length >= 3 ? hist[hist.length - 3] : null;
      const hadOppBefore = p3Back != null && Math.sign(prevPrev - p3Back) === -Math.sign(prevMove);
      if (!hadOppBefore || isLast) c += 585; // Y25_LEAPS
      else c += 85;
    }
    // §28D Two consecutive leaps >= 6th in SP1/SP4
    if (Math.abs(prevMove) >= 8 && dist >= 8) {
      c += 590;
    }
    // §25 Two unidirectional 3rds in SP1/SP4 (G25_TWO_THIRDS green)
    if (Math.abs(prevMove) >= 3 && Math.abs(prevMove) <= 4 && dist >= 3 && dist <= 4 && Math.sign(prevMove) === Math.sign(currMove)) {
      c += 245;
    }
  }

  // §25.2 Check if an earlier 5th leap OR two unidirectional 3rds in `hist` is failing compensation!
  const fullSeq = [...hist, currP];
  if (keyCtx && fullSeq.length >= 3) {
    for (let i = Math.max(0, fullSeq.length - 10); i < fullSeq.length - 1; i++) {
      const pA = fullSeq[i], pB = fullSeq[i + 1];
      let leapDir = 0, pLand = pB, landIdx = i + 1;
      if (Math.abs(pB - pA) === 7) {
        if (isBotVoice && isLast && i === fullSeq.length - 2) continue; // bass final V->I 5th
        leapDir = Math.sign(pB - pA);
      } else if (
        i + 2 < fullSeq.length &&
        Math.abs(pB - pA) >= 3 && Math.abs(pB - pA) <= 4 &&
        Math.abs(fullSeq[i + 2] - pB) >= 3 && Math.abs(fullSeq[i + 2] - pB) <= 4 &&
        Math.sign(pB - pA) === Math.sign(fullSeq[i + 2] - pB)
      ) {
        leapDir = Math.sign(pB - pA);
        pLand = fullSeq[i + 2];
        landIdx = i + 2;
      } else {
        continue;
      }
      const posStart = diatonicPosInKey(pA, keyCtx);
      const posLand = diatonicPosInKey(pLand, keyCtx);
      const loPos = Math.min(posStart, posLand);
      const hiPos = Math.max(posStart, posLand);
      let aborted = false;
      let bestRet = 0;
      let hasStepBack = false;
      const visited = new Set();
      for (let k = landIdx + 1; k < fullSeq.length; k++) {
        const pos = diatonicPosInKey(fullSeq[k], keyCtx);
        if ((pos - posLand) * leapDir > 0) { aborted = true; break; }
        const stepDiff = fullSeq[k] - fullSeq[k - 1];
        if (Math.sign(stepDiff) === -leapDir) {
          if (Math.abs(stepDiff) <= 2) hasStepBack = true;
          if (pos >= loPos && pos <= hiPos && pos !== posLand) visited.add(pos);
          const ret = (posLand - pos) * leapDir;
          if (ret > bestRet) bestRet = ret;
        }
      }
      const elapsed = (fullSeq.length - 1) - landIdx;
      const okComp = visited.size >= 2 && bestRet >= 3 && hasStepBack;
      if (aborted || ((isLast || elapsed >= 8) && !okComp)) {
        c += 38; // Y25_LEAPS.fifth / G25_TWO_THIRDS (GREEN)
        break;
      }
    }
  }

  // §25 Leap density (> 8 leaps in 10 notes / > 10 in 15 notes) & consecutive leaps (> 2 ignoring two 3rds)
  if (fullSeq.length >= 4) {
    let consecLeaps = 0, consecThirds = 0;
    for (let k = fullSeq.length - 1; k >= 1; k--) {
      const d = Math.abs(fullSeq[k] - fullSeq[k - 1]);
      if (d >= 3) {
        consecLeaps++;
        if (d <= 4) consecThirds++;
      } else break;
    }
    if (consecLeaps - Math.min(consecThirds, 2) > 2) c += 585;
  }
  if (fullSeq.length >= 10) {
    let l10 = 0;
    for (let k = fullSeq.length - 9; k < fullSeq.length; k++) {
      if (Math.abs(fullSeq[k] - fullSeq[k - 1]) >= 3) l10++;
    }
    if (l10 > 8) c += 585;
  }
  if (fullSeq.length >= 15) {
    let l15 = 0;
    for (let k = fullSeq.length - 14; k < fullSeq.length; k++) {
      if (Math.abs(fullSeq[k] - fullSeq[k - 1]) >= 3) l15++;
    }
    if (l15 > 10) c += 585;
  }
  // §27 Repeated octave leap in same voice
  if (dist === 12) {
    for (let k = 1; k < hist.length; k++) {
      if (Math.abs(hist[k] - hist[k - 1]) === 12) { c += 585; break; }
    }
  }

  // Discourage Bass/SP1/SP4 stagnation (7 consecutive notes within <= 4 semitones)
  if (hist.length >= 6) {
    const all7 = [...hist.slice(-6), currP];
    if (Math.max(...all7) - Math.min(...all7) <= 4) c += 40; // Y32_MELODY.stagnation (GREEN)
  }

  // §32Ca / §32Cb: Avoid >= 3 tonic notes in 6 adjacent non-final notes (or >= 4 in 12) in outer voices!
  if (!isLast && (isTopVoice || isBotVoice) && keyCtx) {
    const nonFin = [...hist, currP];
    if (nonFin.length >= 6) {
      const t6 = nonFin.slice(-6).filter(x => mod12(x) === keyCtx.root).length;
      if (t6 >= 3) c += 40; // Y32_MELODY.tonic (GREEN)
    }
    if (nonFin.length >= 12) {
      const t12 = nonFin.slice(-12).filter(x => mod12(x) === keyCtx.root).length;
      if (t12 >= 4) c += 40; // Y32_MELODY.tonic (GREEN)
    }
  }

  // §32 Climax repetition penalty (G32_CLIMAX: 24 * 14 = 336 in top voice, 250 in other voices)
  const minClimaxHist = measures > 0 ? Math.max(4, Math.floor(measures * 0.4)) : 4;
  if (hist.length >= minClimaxHist) {
    const range = (vocalRanges || VOCAL_RANGES)[vId];
    const midThreshold = range ? (range.min + range.max) * 0.5 : 0;
    const prevMax = Math.max(...hist);
    if (currP === prevMax && prevMax >= midThreshold) {
      c += isTopVoice ? 340 : 250;
    }
  }

  return c;
}

const MAX_IDENTICAL_ENDINGS = 2;
const COMPACT_AFTER = 24000;
const MOST_STATES = 40000; // the makeshift tier refuses nothing: only there a bar can have more beginnings than that

/** The cheapest half of too many states (sorted by cost), with no chord crowding out the others. */
function cheapestStates(states) {
  const keep = MOST_STATES / 2, count = new Map();
  return states.filter(({ chord }) => {
    const seen = count.get(chord) ?? 0;
    count.set(chord, seen + 1);
    return seen < keep / 4;
  }).slice(0, keep);
}

// Keep the first two in stable cost order only when ALL diversity keys
// agree. These states consume the same chord, structural, prefix and
// transition quotas, including during backfill. Never deduplicate the
// cadence, which has a different progression-based selection policy.
function compactEquivalentStates(states, activeIds) {
  const count = new Map();
  states.sort((a,b)=>a.cost-b.cost);
  return states.filter(st=>{
    let key = st.progPrefix + '/' + st.parent.chord.id + '/' + st.chord.id;
    for (const id of activeIds) key += '/' + st.endPitches[id];
    const seen = count.get(key) || 0;
    if (seen >= MAX_IDENTICAL_ENDINGS) return false;
    count.set(key,seen+1);
    return true;
  });
}

function pruneSkeletonBeam(sortedStates, maxKeep, activeVoiceIds, voiceRoles = null) {
  const fixedIds = voiceRoles
    ? activeVoiceIds.filter(v => voiceRoles[v] === 'cantus' || voiceRoles[v] === 'sp1' || voiceRoles[v] === 'sp4')
    : activeVoiceIds;
  const floridCount = activeVoiceIds.length - fixedIds.length;
  const maxPerFull = MAX_IDENTICAL_ENDINGS; // Always keep up to 2 distinct histories per full state (crucial for leap/climax/SP4 chains!)
  const maxPerStruct = floridCount === 0 ? 2 : (floridCount === 1 ? 4 : 7);
  const maxPerChord = Math.max(28, Math.ceil(maxKeep * 0.42));
  const maxPerPrefix = Math.max(18, Math.ceil(maxKeep * 0.25));
  const maxPerTrans = Math.max(16, Math.ceil(maxKeep * 0.22));

  const out = [];
  const structCount = new Map();
  const fullSigCount = new Map();
  const chordCount = new Map();
  const prefixCount = new Map();
  const transCount = new Map();
  const deferred = [];

  for (const st of sortedStates) {
    if (out.length >= maxKeep) break;
    let fullSig = `${st.chord.id}:`;
    for (const vId of activeVoiceIds) fullSig += `${st.endPitches[vId]},`;
    const fc = fullSigCount.get(fullSig) || 0;
    if (fc >= maxPerFull) continue;

    let sSig = `${st.chord.id}:`;
    for (const vId of fixedIds) sSig += `${st.endPitches[vId]},`;
    const sc = structCount.get(sSig) || 0;
    if (floridCount > 0 && sc >= maxPerStruct) {
      if (sc < maxPerStruct + 3) deferred.push(st);
      continue;
    }

    const cc = chordCount.get(st.chord.id) || 0;
    if (cc >= maxPerChord) {
      deferred.push(st);
      continue;
    }

    // Multi-bar prefix & 2-bar transition diversity caps: prevent a single harmonic/SP4 chain from monopolizing the beam!
    if (st.m >= 2 && st.progPrefix) {
      const pc = prefixCount.get(st.progPrefix) || 0;
      if (pc >= maxPerPrefix) {
        deferred.push(st);
        continue;
      }
    }
    const transKey = st.parent ? `${st.parent.chord.id}>${st.chord.id}` : st.chord.id;
    const tc = transCount.get(transKey) || 0;
    if (st.m >= 1 && tc >= maxPerTrans) {
      deferred.push(st);
      continue;
    }

    fullSigCount.set(fullSig, fc + 1);
    structCount.set(sSig, sc + 1);
    chordCount.set(st.chord.id, cc + 1);
    if (st.m >= 2 && st.progPrefix) prefixCount.set(st.progPrefix, (prefixCount.get(st.progPrefix) || 0) + 1);
    transCount.set(transKey, tc + 1);
    out.push(st);
  }

  // Backfill if diversity caps left unused beam capacity
  if (out.length < maxKeep && deferred.length > 0) {
    for (const st of deferred) {
      if (out.length >= maxKeep) break;
      let fullSig = `${st.chord.id}:`;
      for (const vId of activeVoiceIds) fullSig += `${st.endPitches[vId]},`;
      const fc = fullSigCount.get(fullSig) || 0;
      if (fc >= maxPerFull) continue;
      fullSigCount.set(fullSig, fc + 1);
      out.push(st);
    }
  }
  return out;
}

function unwindStateChain(finalState) {
  const chain = [];
  let cur = finalState;
  while (cur) {
    chain.push(cur);
    cur = cur.parent;
  }
  chain.reverse();
  return chain;
}

function bestFloridBridgeCostInPrevMeasure({
  vId,
  role,
  prevM,
  measures,
  prevChord,
  nextChord,
  pStart,
  pNext,
  entryStep,
  allowLateSp3Entry,
  state,
  chosen,
  voiceRoles,
  activeVoiceIds,
  botVoiceId,
  numVoices,
  keyCtx,
  rawBridgeCache,
  bridgeCosts,
  allowSoftLeaps = false,
  meter = '4/4',
  qPerBar = 4,
  vocalRanges = VOCAL_RANGES,
}) {
  if (entryStep >= (prevM + 1) * qPerBar) return 0;

  // Many states and combinations share the fixed voices around a bridge: its cost follows from them
  // alone and is worked out once. What holds for all combinations of this state is named only once, too.
  let known = bridgeCosts[vId];
  if (!known) {
    let scene = `${vId}:${prevM}:${prevChord.id}:${nextChord.id}:${pStart}:${allowSoftLeaps ? 1 : 0}`;
    for (const fId of activeVoiceIds) {
      if (voiceRoles[fId] !== 'cantus' && voiceRoles[fId] !== 'sp1' && voiceRoles[fId] !== 'sp4') continue;
      const meta = state.chosenMeta?.[fId];
      scene += `|${state.beat1Pitches[fId]},${meta?.b2},${state.endPitches[fId]},${meta?.isDissonantSus ? `${meta.b1}>${meta.resPitch}` : ''}`;
    }
    known = rawBridgeCache.get(scene);
    if (!known) rawBridgeCache.set(scene, known = new Map());
    bridgeCosts[vId] = known;
  }
  let around = pNext;
  for (const fId of activeVoiceIds) {
    if (voiceRoles[fId] === 'cantus' || voiceRoles[fId] === 'sp1' || voiceRoles[fId] === 'sp4') around = around * 128 + (chosen[fId].b1 ?? 0);
  }
  const knownCost = known.get(around);
  if (knownCost !== undefined) return knownCost;

  // Compute pitch classes forbidden on beat 2 by active dissonant SP4 suspensions (§52 / §65 Fn. 44)
  let forbiddenBeat2Pcs = null;
  let forbKey = '';
  if (role === 'sp3' && prevM > 0) {
    const fSet = new Set();
    for (const fId of activeVoiceIds) {
      if (voiceRoles[fId] !== 'sp4') continue;
      const fMeta = state.chosenMeta?.[fId];
      if (fMeta?.isDissonantSus) {
        fSet.add(mod12(fMeta.b1));
        // If this SP3 voice is above the suspension (e.g. Bass SP4), it cannot sound the resolution pc on beat 2!
        if (isHigherVoice(vId, fId) || vId !== botVoiceId) fSet.add(mod12(fMeta.resPitch));
      }
    }
    if (fSet.size > 0) {
      forbiddenBeat2Pcs = fSet;
      forbKey = [...fSet].sort((a, b) => a - b).join(',');
    }
  }

  const cacheKey = `${meter}:${vId}:${role}:${prevM}:${prevChord.id}:${nextChord.id}:${pStart}:${pNext}:${vId === botVoiceId ? 1 : 0}:${forbKey}:${allowSoftLeaps ? 1 : 0}`;
  let rawFigs = rawBridgeCache.get(cacheKey);
  if (rawFigs === undefined) {
    rawFigs = generateVoiceMeasureFigures({
      vId,
      role,
      m: prevM,
      measures,
      chord: prevChord,
      nextChord,
      pStart,
      pNext,
      entryStep,
      allowLateSp3Entry,
      keyCtx,
      isLowestVoice: vId === botVoiceId,
      forbiddenBeat2Pcs,
      allowSoftLeaps,
      meter,
      vocalRanges,
    });
    rawFigs = [...rawFigs].sort((a, b) => a.localCost - b.localCost);
    rawBridgeCache.set(cacheKey, rawFigs);
  }
  if (rawFigs.length === 0) return null;

  const fixedIds = activeVoiceIds.filter(id => {
    const r = voiceRoles[id];
    return r === 'cantus' || r === 'sp1' || r === 'sp4';
  });
  if (fixedIds.length === 0) return rawFigs[0].localCost;

  const vIdx = activeVoiceIds.indexOf(vId);
  const mStart = prevM * qPerBar;

  const fixedSlices = {};
  for (const fId of fixedIds) {
    const r = voiceRoles[fId];
    const b1 = state.beat1Pitches[fId];
    const b2 = state.chosenMeta?.[fId]?.b2 ?? state.endPitches[fId];
    const b3 = state.endPitches[fId];
    const nextB1 = chosen[fId].b1;
    if (qPerBar === 3) {
      if (r === 'cantus' || r === 'sp1') {
        fixedSlices[fId] = [b1, b1, b1, nextB1];
      } else {
        fixedSlices[fId] = (prevM === 0 && b1 === null)
          ? [null, null, b3, nextB1]
          : [b1, b2, b3, nextB1];
      }
    } else if (r === 'cantus' || r === 'sp1') {
      fixedSlices[fId] = [b1, b1, b1, b1, nextB1];
    } else {
      fixedSlices[fId] = (prevM === 0 && b1 === b3)
        ? [null, null, b3, b3, nextB1]
        : [b1, b1, b3, b3, nextB1];
    }
  }

  const bridge = {
    vId, role, prevM, measures, prevChord, nextChord, pNext, state, voiceRoles, activeVoiceIds, botVoiceId, numVoices, keyCtx,
    allowSoftLeaps, qPerBar, fixedIds, fixedSlices, vIdx, mStart,
  };
  let bestOkCost = null;
  let survivingCount = 0;
  let hasSmoothBridge = false;

  for (const fig of rawFigs) {
    // §25.3-4 Early horizon filter for SP2 at prevM >= measures - 3:
    // - An octave leap (12 semi, needs >= 4 visited tones) cannot finish with <= 3 future notes left.
    // - A 6th/8ve leap on the FINAL transition (p2 -> pNext) at prevM >= measures - 3 leaves only 2 future notes (< minVisited=3)!
    //   (A 6th leap on pStart -> p2 at measures - 3 still has 3 notes left: pNext, penult-b3, final — so keep it!)
    let maxSemi = 0;
    let lastSemi = 0;
    {
      let lp = null;
      for (let idx = 0; idx < fig.spans.length; idx++) {
        const spP = fig.spans[idx].pitch;
        if (lp !== null) {
          const d = Math.abs(spP - lp);
          if (d > maxSemi) maxSemi = d;
        }
        lp = spP;
      }
      if (lp !== null && pNext !== null) {
        lastSemi = Math.abs(pNext - lp);
        if (lastSemi > maxSemi) maxSemi = lastSemi;
      }
    }
    if (role === 'sp2' && prevM >= measures - 3 && (maxSemi >= 12 || lastSemi >= 8)) continue;

    let figPen = 0;

    figPen = scoreBridgeBeats(bridge, fig, figPen);

    if (figPen === Infinity) continue;

    const vSeq = [...fig.pitchesByBeat, pNext];
    const topVoiceId = activeVoiceIds[0];
    const isNextLast = (prevM + 1) === (measures - 1);
    for (const fId of fixedIds) {
      figPen = scoreBridgeMotion(bridge, vSeq, fId, topVoiceId, isNextLast, figPen);

      if (figPen === Infinity) break;
    }

    if (figPen !== Infinity) {
      const figTotal = fig.localCost + figPen;
      if (bestOkCost === null || figTotal < bestOkCost) bestOkCost = figTotal;
      if (figPen === 0) {
        survivingCount++;
        if (maxSemi <= 7) hasSmoothBridge = true;
        if ((survivingCount >= 3 && hasSmoothBridge) || survivingCount >= 6) break;
      }
    }
  }

  const cost = bestOkCost === null ? null
    : bestOkCost + (hasSmoothBridge ? 0 : 520) + (survivingCount === 1 ? 75 : (survivingCount >= 3 ? -10 : 0));
  known.set(around, cost);
  return cost;
}

/** What the figure sounds like against the fixed voices, beat by beat. Infinity: forbidden */
function scoreBridgeBeats(bridge, fig, figPen) {
  const { qPerBar, mStart, prevChord, fixedIds, fixedSlices, vId, botVoiceId } = bridge;
  for (let b = 0; b < qPerBar; b++) {
    const p = fig.pitchesByBeat[b];
    if (p === null) continue;
    const s = mStart + b;
    const pIsCT = prevChord.pcsSet.has(mod12(p));
    let lowestHere = true;

    for (const fId of fixedIds) {
      const fP = fixedSlices[fId][b];
      if (fP === null) continue;
      if (fP < p) lowestHere = false;

      figPen = scoreBridgeAgainst(bridge, fig, fId, fP, b, s, p, pIsCT, figPen);
      if (figPen === Infinity) return Infinity;
    }

    if (lowestHere && vId === botVoiceId) {
      figPen = scoreBridgeBass(bridge, fig, b, s, p, pIsCT, figPen);
      if (figPen === Infinity) return Infinity;
    }
  }
  return figPen;
}

/** One note of the figure against one fixed voice */
function scoreBridgeAgainst(bridge, fig, fId, fP, b, s, p, pIsCT, figPen) {
  const {
    activeVoiceIds, vIdx, vId, botVoiceId, numVoices, prevM, prevChord, keyCtx, qPerBar, state, fixedIds,
    fixedSlices, voiceRoles, nextChord, allowSoftLeaps, role, pNext,
  } = bridge;
  const fIdx = activeVoiceIds.indexOf(fId);
  const isAdj = Math.abs(vIdx - fIdx) === 1;
  if ((isHigherVoice(vId, fId) && p < fP) || (isHigherVoice(fId, vId) && p > fP)) {
    // Avoid crossing below Bass on beat 1 (changes chord inversion); adjacent upper crossing only in interior bars
    const crossesBass = (fId === botVoiceId || vId === botVoiceId);
    if (!isAdj || numVoices === 2 || prevM === 0 || (crossesBass && b === 0)) return Infinity;
  }
  if (b === 0 && prevM > 0 && p === fP) {
    const isOuterUni = (vId === activeVoiceIds[0] && fId === botVoiceId) || (fId === activeVoiceIds[0] && vId === botVoiceId);
    const isAdjInnerUni = numVoices >= 3 && isAdj && !isOuterUni;
    if (!isAdjInnerUni) return Infinity;
  }
  const bridgeLtPc = prevChord.usesFictaLeadingTone ? keyCtx.fictaRaised7Pc : (keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null);
  if (bridgeLtPc != null && (b === 0 || b === qPerBar - 1) && mod12(p) === bridgeLtPc && mod12(fP) === bridgeLtPc) {
    return Infinity;
  }

  // §52 & §65 Fn. 44: Check fixed SP4 suspension on beat 1 (and beat 2 in 4/4)!
  const fMeta = state.chosenMeta?.[fId];
  const susResBeat = qPerBar === 3 ? 1 : 2;
  if (b < susResBeat && fMeta?.isDissonantSus) {
    const susPc = mod12(fMeta.b1);
    const resPc = mod12(fMeta.resPitch);
    if (mod12(p) === susPc) return Infinity;
    if (mod12(p) === resPc) {
      const resBelowSus = p < fMeta.b1;
      const distGreater2 = (fMeta.b1 - p) > 2;
      const resInBass = vId === botVoiceId;
      if (!(resBelowSus && distGreater2 && (resInBass || (numVoices >= 4 && (vId - fId) >= 2)))) return Infinity;
    }
  }
  // §64 [RED] Disturbed suspension resolution: SP4 resolution at susResBeat must not be clashed by a florid non-chord tone!
  if (b === susResBeat && fMeta?.isDissonantSus && !pIsCT) {
    const semiRes = mod12(Math.abs(p - fP));
    let minAtB = p;
    for (const id2 of fixedIds) {
      const p2 = fixedSlices[id2][b];
      if (p2 !== null && p2 < minAtB) minAtB = p2;
    }
    const involvesBassAtRes = Math.min(p, fP) === minAtB;
    if (semiRes === 1 || semiRes === 2 || semiRes === 6 || semiRes === 10 || semiRes === 11 || (semiRes === 5 && involvesBassAtRes)) {
      return Infinity;
    }
  }

  const fIsCT = prevChord.pcsSet.has(mod12(fP));
  const semiMod = mod12(Math.abs(p - fP));
  if (pIsCT && fIsCT) {
    const allowV7 = prevChord.isSeventh && (semiMod === 10 || semiMod === 2);
    if ((semiMod === 1 || semiMod === 2 || semiMod === 10 || semiMod === 11) && !allowV7) return Infinity;
    if (semiMod === 6) {
      if ((keyCtx.isAncient && !prevChord.isMusicaFicta) || fId === botVoiceId || vId === botVoiceId) return Infinity;
      // §55C: If either voice's tritone tone continues to bar end and nextChord contains a resolution target, it MUST resolve stepwise!
      const fContinuesToEnd = voiceRoles[fId] !== 'sp4' || b >= (qPerBar === 3 ? 2 : 2);
      const fNextP = fixedSlices[fId][qPerBar];
      if (fContinuesToEnd && fNextP != null && fNextP !== fP) {
        const availF = expectedTritoneResolutionPcs(mod12(fP), keyCtx).filter(pc => nextChord.pcsSet.has(pc));
        if (availF.length > 0 && !(availF.includes(mod12(fNextP)) && Math.abs(fNextP - fP) <= 2)) {
          if (!allowSoftLeaps || fId === activeVoiceIds[0]) return Infinity;
          figPen += 580; // Y55_TRITONE
        }
      }
      const vContinuesToEnd = (qPerBar === 4 && role === 'sp2' && b >= 2) || ((qPerBar === 3 || role === 'sp3') && b === qPerBar - 1);
      if (vContinuesToEnd && pNext != null && pNext !== p) {
        const availV = expectedTritoneResolutionPcs(mod12(p), keyCtx).filter(pc => nextChord.pcsSet.has(pc));
        if (availV.length > 0 && !(availV.includes(mod12(pNext)) && Math.abs(pNext - p) <= 2)) {
          if (!allowSoftLeaps || vId === activeVoiceIds[0]) return Infinity;
          figPen += 580; // Y55_TRITONE
        }
      }
    }
  } else if (!pIsCT && fIsCT) {
    // §67 [RED] Harsh minor-2nd/minor-9th NCT clash against a fixed chord tone (overlap >= half note, leap into m2, or Bass m9)
    const idxSpV = fig.spans.findIndex(sp => s >= sp.startStep && s < sp.startStep + sp.durationSteps);
    const spV = idxSpV >= 0 ? fig.spans[idxSpV] : null;
    const absDist = Math.abs(p - fP);
    if (absDist === 1 || absDist === 13) {
      const prevPV = idxSpV > 0 ? fig.spans[idxSpV - 1].pitch : null;
      const leapIntoM2 = absDist === 1 && prevPV !== null && Math.abs(p - prevPV) > 2;
      const isBassM9 = absDist === 13 && ((fId === botVoiceId && p > fP) || (vId === botVoiceId && fP > p));
      const halfOverlap = spV && spV.durationSteps >= 2
        && ((b + 1 < qPerBar && fig.pitchesByBeat[b + 1] === p && fixedSlices[fId][b + 1] === fP)
          || (b > 0 && fig.pitchesByBeat[b - 1] === p && fixedSlices[fId][b - 1] === fP));
      if (leapIntoM2 || isBassM9 || halfOverlap) return Infinity;
    }
  }
  return figPen;
}

/** The figure as the lowest voice */
function scoreBridgeBass(bridge, fig, b, s, p, pIsCT, figPen) {
  const { prevChord, pNext, qPerBar, fixedIds, fixedSlices, voiceRoles, prevM } = bridge;
  if (b === 0 && mod12(p) !== prevChord.bassPc) return Infinity;
  const idxSp = fig.spans.findIndex(sp => s >= sp.startStep && s < sp.startStep + sp.durationSteps);
  const sp = idxSp >= 0 ? fig.spans[idxSp] : null;
  const prevP = idxSp > 0 ? fig.spans[idxSp - 1].pitch : null;
  const nextP = (sp && idxSp + 1 < fig.spans.length) ? fig.spans[idxSp + 1].pitch : pNext;
  const surroundedSteps = sp && (sp.startStep % qPerBar !== 0) && prevP !== null && nextP !== null
    && Math.abs(sp.pitch - prevP) >= 1 && Math.abs(sp.pitch - prevP) <= 2
    && Math.abs(nextP - sp.pitch) >= 1 && Math.abs(nextP - sp.pitch) <= 2;

  // §67 [RED] Bass non-chord tone: unanchored (0 consonant upper chord tones when >=2 sound) or half-note m2/m9/M7
  if (!pIsCT) {
    let ctCnt = 0;
    let consWithCt = 0;
    let harshBassHalf = false;
    for (const fId of fixedIds) {
      const fP = fixedSlices[fId][b];
      if (fP === null) continue;
      const semiB = mod12(Math.abs(fP - p));
      if (prevChord.pcsSet.has(mod12(fP))) {
        ctCnt++;
        if (semiB === 0 || semiB === 3 || semiB === 4 || semiB === 7 || semiB === 8 || semiB === 9) consWithCt++;
      }
      if (sp && sp.durationSteps >= 2 && (semiB === 1 || semiB === 11)) harshBassHalf = true;
    }
    if ((ctCnt >= 2 && consWithCt === 0) || harshBassHalf) return Infinity;
  }

  for (const fId of fixedIds) {
    const fP = fixedSlices[fId][b];
    if (fP === null) continue;
    if (mod12(fP - p) === 5) {
      const fIsSus = voiceRoles[fId] === 'sp4' && b < (qPerBar === 3 ? 1 : 2) && prevM > 0 && !prevChord.pcsSet.has(mod12(fP));
      if (!fIsSus && !surroundedSteps && !prevChord.isSeventh) return Infinity;
    }
  }
  return figPen;
}

/** The motion of the figure against one fixed voice, into the next downbeat. Infinity: forbidden */
function scoreBridgeMotion(bridge, vSeq, fId, topVoiceId, isNextLast, figPen) {
  const { vId, botVoiceId, state, qPerBar, fixedSlices, keyCtx, numVoices, prevChord, nextChord, activeVoiceIds } = bridge;
  let prevV = null, prevF = null;
  let prevWasP5 = false, prevWasP8 = false;
  const recentP5 = [];
  const recentP8 = [];
  const isOuterPair = (vId === topVoiceId && fId === botVoiceId) || (fId === topVoiceId && vId === botVoiceId);
  const fMeta = state.chosenMeta?.[fId];

  for (let k = 0; k < qPerBar + 1; k++) {
    const curV = vSeq[k];
    const curF = fixedSlices[fId][k];
    if (curV === null || curF === null) continue;
    if (prevV !== null && prevF !== null && (curV !== prevV || curF !== prevF)) {
      // Record exact end beat `k` of EVERY previous P5/P8 interval when pitch pair changes (§43!)
      if (prevWasP5) recentP5.push({ endK: k, v: prevV, f: prevF });
      if (prevWasP8) recentP8.push({ endK: k, v: prevV, f: prevF });

      const prevGap = Math.abs(prevV - prevF);
      const curGap = Math.abs(curV - curF);
      const pm = mod12(prevGap);
      const cm = mod12(curGap);
      const pp8 = pm === 0, cp8 = cm === 0;
      const pp5 = pm === 7 && analyzeInterval(Math.min(prevV, prevF), Math.max(prevV, prevF), keyCtx).simpleGeneric === 5;
      const cp5 = cm === 7 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5;
      const pd5 = pm === 6 && analyzeInterval(Math.min(prevV, prevF), Math.max(prevV, prevF), keyCtx).simpleGeneric === 5;
      if ((pp8 && cp8) || (pp5 && cp5) || (pd5 && cp5)) return Infinity;
      if (numVoices === 2 && pp5 && cm === 6 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5) return Infinity;

      const dV = curV - prevV;
      const dF = curF - prevF;
      // §64 [RED] Suspension resolution doubling via similar motion to 8ve/unison!
      if (k === (qPerBar === 3 ? 1 : 2) && cp8 && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF) && fMeta?.isDissonantSus) {
        return Infinity;
      }
      // §53B [RED] Similar motion into unison on beat 1 (except final cadence upper stepwise) or oblique from minor 2nd
      if (curGap === 0 && prevGap > 0) {
        if (k === qPerBar && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF)) {
          const upperStep = Math.abs(prevV >= prevF ? dV : dF) <= 2;
          if (!(isNextLast && upperStep)) return Infinity;
        } else if ((dV === 0 || dF === 0) && prevGap === 1) {
          return Infinity;
        }
      }
      // §47A [RED] Similar motion into minor 2nd
      if (curGap === 1 && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF)) {
        return Infinity;
      }
      if (k === qPerBar && isOuterPair && prevChord !== nextChord && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF) && (cp5 || cp8) && curV !== curF) {
        const upperStep = (vId === topVoiceId ? Math.abs(dV) : Math.abs(dF)) <= 2;
        if (!(isNextLast && cp8 && upperStep)) {
          if (!upperStep) return Infinity; // R44_HIDDEN_OUT.leap [RED]
          figPen += 540; // R44_HIDDEN_OUT.step [YELLOW]
        }
      }

      // §50/§51 Soft barline overlap & crossing-by-leaps penalty so Stage 1 prefers non-overlapping bridges
      if (k === qPerBar && dV !== 0 && dF !== 0 && Math.sign(dV) === Math.sign(dF)) {
        const vIsUpper = isHigherVoice(vId, fId);
        const prevU = vIsUpper ? prevV : prevF, prevL = vIsUpper ? prevF : prevV;
        const curU = vIsUpper ? curV : curF, curL = vIsUpper ? curF : curV;
        const normalOrd = prevU >= prevL && curU >= curL;
        const crossedOrd = prevL > prevU && curL > curU;
        if (normalOrd || crossedOrd) {
          const hiPrev = normalOrd ? prevU : prevL, loPrev = normalOrd ? prevL : prevU;
          const hiCurr = normalOrd ? curU : curL, loCurr = normalOrd ? curL : curU;
          const strictOv = loCurr > hiPrev || hiCurr < loPrev;
          const touchOv = !strictOv && (loCurr === hiPrev || hiCurr === loPrev);
          const isAdj = Math.abs(activeVoiceIds.indexOf(vId) - activeVoiceIds.indexOf(fId)) === 1;
          if (strictOv || (touchOv && !(numVoices >= 4 && isAdj))) figPen += 420;
        } else if (curL > curU && prevU >= prevL && Math.abs(dV) > 2 && Math.abs(dF) > 2) {
          figPen += 420;
        }
      }

      // §43 Separated 5ths/8ves: outer similar motion with gap < 3q is RED; inner/contrary/gap>=3q is YELLOW
      if (k === qPerBar && cp5) {
        for (const e of recentP5) {
          const gapQ = qPerBar - e.endK;
          if (gapQ < qPerBar && (curV !== e.v || curF !== e.f)) {
            const netContra = Math.sign(curV - e.v) === -Math.sign(curF - e.f) && curV !== e.v;
            if (!(isNextLast && netContra)) {
              if (isOuterPair && !netContra && gapQ < 3) return Infinity;
              figPen += 540;
            }
          }
        }
      }
      if (k === qPerBar && cp8) {
        for (const e of recentP8) {
          const gapQ = qPerBar - e.endK;
          if (gapQ < qPerBar && (curV !== e.v || curF !== e.f)) {
            const netContra = Math.sign(curV - e.v) === -Math.sign(curF - e.f) && curV !== e.v;
            if (!(isNextLast && netContra)) {
              if (isOuterPair && !netContra && gapQ < 3) return Infinity;
              figPen += 540;
            }
          }
        }
      }
    }
    if (k < qPerBar && (prevV === null || curV !== prevV || curF !== prevF)) {
      const dm = mod12(Math.abs(curV - curF));
      prevWasP8 = (dm === 0);
      prevWasP5 = (dm === 7 && analyzeInterval(Math.min(curV, curF), Math.max(curV, curF), keyCtx).simpleGeneric === 5);
    }
    prevV = curV;
    prevF = curF;
  }
  return figPen;
}

function diatonicPosInKey(pitch, keyCtx) {
  return diatonicPos(pitch, keyCtx);
}

function passesMelodicHistory(recent, nextPitch, role, keyCtx, m, measures, extraNextPitch) {
  if (recent.length === 0) return true;

  const seq = extraNextPitch !== null ? [...recent, nextPitch, extraNextPitch] : [...recent, nextPitch];
  const n = seq.length;

  if (n >= 4) {
    const a1 = seq[n - 4], b1 = seq[n - 3], a2 = seq[n - 2], b2 = seq[n - 1];
    if (a1 === a2 && b1 === b2 && a1 !== b1) return false;
  }

  if (n >= 5) {
    const tail5 = seq.slice(-5);
    if (Math.max(...tail5) - Math.min(...tail5) <= 2) return false;
  }

  if (n >= 3) {
    const p0 = seq[n - 3], p1 = seq[n - 2], p2 = seq[n - 1];
    if (p0 !== p1 && p1 !== p2) {
      const iv1 = analyzeInterval(p0, p1, keyCtx);
      const iv2 = analyzeInterval(p1, p2, keyCtx);
      if (role === 'sp1' && iv1.genericInterval >= 6 && Math.sign(iv2.semiSigned) !== -Math.sign(iv1.semiSigned)) {
        return false;
      }
      // §25 [RED]: 6th/8ve leap must also be PREPARED by opposite motion in SP1!
      if (role === 'sp1' && iv2.genericInterval >= 6 && Math.sign(iv1.semiSigned) !== -Math.sign(iv2.semiSigned)) {
        return false;
      }
      if (iv1.genericInterval >= 3 && iv2.genericInterval >= 3 && Math.sign(iv1.semiSigned) === Math.sign(iv2.semiSigned)) {
        const span = Math.abs(p2 - p0);
        const twoThirds = iv1.genericInterval === 3 && iv2.genericInterval === 3;
        if (!twoThirds || span === 6 || span >= 10) return false;
      }
    }
  }

  // §25.3-4 Enforce 6th/8ve leap compensation in SP1 AND SP4 (SP4 allows precompensation per §25 p. 22 Exc.!)
  if ((role === 'sp1' || role === 'sp4') && n >= 2) {
    const remBars = (measures > 0 && m >= 0) ? (measures - 1 - m) : 99;
    const isSp4 = role === 'sp4';
    for (let i = 0; i < n - 1; i++) {
      if (seq[i] === seq[i + 1]) continue;
      const iv = analyzeInterval(seq[i], seq[i + 1], keyCtx);
      if (iv.genericInterval < 6) continue;
      // Skip if adjacent leap is strictly larger
      if (i > 0 && Math.abs(seq[i] - seq[i - 1]) > iv.semiAbs) continue;
      if (i + 2 < n && Math.abs(seq[i + 2] - seq[i + 1]) > iv.semiAbs) continue;

      const posStart = diatonicPosInKey(seq[i], keyCtx);
      const posLand = diatonicPosInKey(seq[i + 1], keyCtx);
      const spanSteps = Math.abs(posLand - posStart);
      const leapDir = Math.sign(seq[i + 1] - seq[i]);
      const maxWin = iv.genericInterval === 6 ? 10 : 14;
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
      const endK = Math.min(n - 1, i + 1 + maxWin);

      for (let k = i + 2; k <= endK; k++) {
        const pos = diatonicPosInKey(seq[k], keyCtx);
        const stepIv = analyzeInterval(seq[k - 1], seq[k], keyCtx);
        const mDir = Math.sign(stepIv.semiSigned);
        if ((pos - posLand) * leapDir > 0) {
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
        const windowExpired = aborted || (n - 1 - (i + 1)) >= maxWin;
        const missingVisits = Math.max(0, minVisited - visited.size);
        const missingRet = bestRet < minRet ? 1 : 0;
        const minNotesNeeded = Math.max(missingVisits, missingRet, hasOppStep ? 0 : 1);
        const notEnoughBarsLeft = remBars === 0 || remBars < minNotesNeeded;
        if (windowExpired || notEnoughBarsLeft) {
          // Check precompensation (anywhere in SP4 per §25 p. 22 Exc., or near end of piece in SP1)
          let preOk = false;
          const isLastOrPenultPair = remBars === 0 && (i + 1) >= n - 2;
          const isLast8Partial5th = remBars === 0 && spanSteps >= 5 && i >= n - 9 && bestRet >= 4 && visited.size >= 2 && hasOppStep;
          if (isSp4 || isLastOrPenultPair || isLast8Partial5th) {
            const preVis = new Set();
            let bestPre = 0;
            let hasPreStep = false;
            for (let k = i - 1; k >= Math.max(0, i - maxWin); k--) {
              const pos = diatonicPosInKey(seq[k], keyCtx);
              const side = (pos - posStart) * leapDir;
              if (side < -1 || (side < 0 && k < i - 1)) break;
              const ivN = analyzeInterval(seq[k], seq[k + 1], keyCtx);
              if (Math.sign(ivN.semiSigned) === -leapDir) {
                if (ivN.genericInterval === 2) hasPreStep = true;
                if (pos >= loPos && pos <= hiPos && pos !== posStart) preVis.add(pos);
                if (side > bestPre) bestPre = side;
              }
            }
            preOk = preVis.size >= minVisited && bestPre >= minRet && hasPreStep;
          }
          if (!preOk) return false;
        }
      }
    }
  }

  // §28A: Check closed 3- and 4-note tritone windows (where following note exists at endIdx+1),
  // plus open windows ending at `n - 1` ONLY on the final measure (`m === measures - 1`) where no next note can resolve it!
  const endIndices = [];
  if (extraNextPitch !== null && n >= 3) endIndices.push(n - 3);
  if (n >= 2) endIndices.push(n - 2);
  if (measures > 0 && m === measures - 1) endIndices.push(n - 1);

  for (const w of [3, 4]) {
    if (n >= w) {
      for (const endIdx of endIndices) {
        const startIdx = endIdx - w + 1;
        if (startIdx < 0) continue;
        const pFirst = seq[startIdx];
        const pLast = seq[endIdx];
        if (Math.abs(pLast - pFirst) !== 6) continue;

        const dir = Math.sign(pLast - pFirst);
        const loTri = Math.min(pFirst, pLast);
        const hiTri = Math.max(pFirst, pLast);
        let mono = true;
        let strictExtrema = true;
        for (let k = startIdx; k < endIdx; k++) {
          const d = Math.sign(seq[k + 1] - seq[k]);
          if (d !== dir) mono = false;
        }
        for (let k = startIdx + 1; k < endIdx; k++) {
          if (seq[k] <= loTri || seq[k] >= hiTri) { strictExtrema = false; break; }
        }
        if (!mono && !strictExtrema) continue;

        const prevIv28 = startIdx > 0 ? analyzeInterval(seq[startIdx - 1], pFirst, keyCtx) : null;
        const prevSameStep = prevIv28 !== null
          && Math.sign(pFirst - seq[startIdx - 1]) === dir
          && prevIv28.genericInterval === 2 && !prevIv28.isAugOrDim;

        if (endIdx < n - 1) {
          const nextIv28 = analyzeInterval(pLast, seq[endIdx + 1], keyCtx);
          const nextSameStep = Math.sign(seq[endIdx + 1] - pLast) === dir
            && nextIv28.genericInterval === 2 && !nextIv28.isAugOrDim;
          if (!prevSameStep && !nextSameStep) return false;
        } else if (!prevSameStep) {
          return false;
        }
      }
    }
  }

  return true;
}

function materializeSkeleton(chain, measures, keyCtx, voiceRoles, entrySteps, qPerBar = 4) {
  const harmonies = chain.map((st, m) => ({
    index: m,
    startStep: m * qPerBar,
    endStep: (m + 1) * qPerBar,
    chord: st.chord,
  }));

  const guideDownbeats = Array.from({ length: measures }, (_, m) => ({ ...chain[m].beat1Pitches }));
  const fixedVoiceNotes = materializeFixedVoiceNotes(chain, measures, voiceRoles, entrySteps, qPerBar);
  const signature = chain.map(s => `${s.chord.label}[${VOICE_IDS.map(v => s.endPitches[v] ?? '-').join(',')}]`).join('|');
  void keyCtx;

  return {
    cost: chain[chain.length - 1].cost,
    harmonies,
    fixedVoiceNotes,
    guideDownbeats,
    signature,
  };
}

function materializeFixedVoiceNotes(chain, measures, voiceRoles, entrySteps, qPerBar = 4) {
  const fixedVoiceNotes = {};
  const endMeasure = chain.length;
  for (const vId of VOICE_IDS) {
    const role = voiceRoles[vId];
    if (!role || role === 'off') continue;

    if (role === 'cantus' || role === 'sp1') {
      fixedVoiceNotes[vId] = chain.map((st, m) => ({
        pitch: st.beat1Pitches[vId],
        startStep: m * qPerBar,
        durationSteps: qPerBar,
      }));
    } else if (role === 'sp4') {
      const notes = [];
      const eStep = entrySteps[vId];
      const startMeas = Math.floor(eStep / qPerBar);

      if (qPerBar === 3) {
        for (let m = startMeas; m < Math.min(endMeasure, measures - 1); m++) {
          const st = chain[m];
          const nextSt = chain[m + 1];
          const nextIsLast = (m + 1) === (measures - 1);
          const nextBroke = nextSt?.chosenMeta?.[vId]?.brokeSync;
          const tiesIntoNext = Boolean(nextSt && !nextIsLast && !nextBroke);
          const b2 = st.chosenMeta?.[vId]?.b2 ?? st.endPitches[vId];
          const b3 = st.endPitches[vId];

          if (m === 0 && st.beat1Pitches[vId] === null) {
            notes.push({ pitch: b3, startStep: 2, durationSteps: tiesIntoNext ? 2 : 1 });
            continue;
          }
          if (m > startMeas && st.chosenMeta?.[vId]?.brokeSync) {
            notes.push({ pitch: st.beat1Pitches[vId], startStep: m * 3, durationSteps: 1 });
          }
          if (!tiesIntoNext && b2 === b3) {
            notes.push({ pitch: b2, startStep: m * 3 + 1, durationSteps: 2 });
          } else {
            notes.push({ pitch: b2, startStep: m * 3 + 1, durationSteps: 1 });
            notes.push({ pitch: b3, startStep: m * 3 + 2, durationSteps: tiesIntoNext ? 2 : 1 });
          }
        }
      } else {
        for (let m = startMeas; m < Math.min(endMeasure, measures - 1); m++) {
          const st = chain[m];
          const nextSt = chain[m + 1];
          const nextIsLast = (m + 1) === (measures - 1);
          const nextBroke = nextSt?.chosenMeta?.[vId]?.brokeSync;

          if (m > startMeas && st.chosenMeta?.[vId]?.brokeSync) {
            notes.push({
              pitch: st.beat1Pitches[vId],
              startStep: m * 4,
              durationSteps: 2,
            });
          }

          const tiesIntoNext = nextSt && !nextIsLast && !nextBroke;
          notes.push({
            pitch: st.endPitches[vId],
            startStep: m * 4 + 2,
            durationSteps: tiesIntoNext ? 4 : 2,
          });
        }
      }

      if (endMeasure === measures) {
        notes.push({
          pitch: chain.at(-1).beat1Pitches[vId],
          startStep: (measures - 1) * qPerBar,
          durationSteps: qPerBar,
        });
      }

      fixedVoiceNotes[vId] = notes;
    }
  }

  return fixedVoiceNotes;
}
