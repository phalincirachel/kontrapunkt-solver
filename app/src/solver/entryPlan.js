/**
 * Voice Entry Planner (§18) & Pitch Domain Utilities for Species 1–4
 */
import { VOCAL_RANGES, STEPS_PER_MEASURE, getVoiceRegister } from '../theory/constants.js';
import { quartersPerMeasure } from '../theory/meter.js';
import { mod12, analyzeInterval } from '../theory/key.js';

/**
 * Computes deterministic, zero-penalty initial entry steps (`startStep`) for all active voices (§18):
 *  - 'cantus' & 'sp1': step 0 (Measure 1, Beat 1)
 *  - 'sp2' & 'sp4': step 2 (Measure 1, Beat 3; up to 2 voices simultaneously per §18 Fn. 8; 3rd at step 6 in 4/4, step 5 in 3/4)
 *  - 'sp3': in 4/4: 1, 3, 5; in 3/4: 1, 2, 4
 */
export function computeEntrySteps(voiceRoles, meter = '4/4') {
  const qPerBar = quartersPerMeasure(meter);
  const isThreeFour = qPerBar === 3;
  const entryStep = { 0: null, 4: null, 1: null, 2: null, 3: null };
  let sp24Count = 0;
  let sp3Count = 0;
  let threeFourMoving = 0;

  // Introduce outer/bass voices slightly earlier than inner voices when multiple share a species
  const priorityOrder = [3, 0, 2, 1, 4];

  for (const vId of priorityOrder) {
    const role = voiceRoles[vId];
    if (!role || role === 'off') continue;

    if (role === 'cantus' || role === 'sp1') {
      entryStep[vId] = 0;
    } else if (isThreeFour) {
      if (role === 'sp4') {
        entryStep[vId] = sp24Count < 2 ? 2 : sp24Count < 4 ? 5 : 8;
        sp24Count++;
      } else if (role === 'sp2' || role === 'sp3') {
        entryStep[vId] = [1, 2, 4, 5][threeFourMoving] ?? 4;
        threeFourMoving++;
      }
    } else if (role === 'sp2' || role === 'sp4') {
      entryStep[vId] = sp24Count < 2 ? 2 : sp24Count < 4 ? 6 : 10;
      sp24Count++;
    } else if (role === 'sp3') {
      entryStep[vId] = [1, 3, 5, 7][sp3Count] ?? 5;
      sp3Count++;
    }
  }

  return entryStep;
}

export function canDelaySp3Opening(entrySteps, voiceId, meter = '4/4') {
  if (quartersPerMeasure(meter) === 3) {
    return entrySteps[voiceId] === 1 && !Object.values(entrySteps).includes(2);
  }
  return entrySteps[voiceId] === 1 && !Object.values(entrySteps).includes(3);
}

export function computeMelodyEntrySteps(voiceRoles, melodyId, firstOnsetStep, quarter, needsOpeningAttack = false, meter = '4/4') {
  const entries = computeEntrySteps(voiceRoles, meter);
  entries[melodyId] = firstOnsetStep / quarter;
  if ((firstOnsetStep > 0 || needsOpeningAttack) && !companionAlreadyStarts(entries, melodyId)) {
    const firstCompanion = [3, 0, 2, 1, 4].filter(id => id !== melodyId && entries[id] != null)
      .sort((a, b) => entries[a] - entries[b])[0];
    entries[firstCompanion] = 0;
  }
  for (const id of Object.keys(entries)) {
    if (entries[id] != null) entries[id] *= quarter;
  }
  return entries;
}

function companionAlreadyStarts(entries, melodyId) {
  return Object.entries(entries).some(([id, step]) => Number(id) !== melodyId && step === 0);
}

export function openingHighNoteCost(voiceId, pitch, vocalRanges = VOCAL_RANGES) {
  return pitch >= (vocalRanges || VOCAL_RANGES)[voiceId].max - 1 ? 18 : 0;
}

/**
 * Returns all MIDI pitches inside `voiceId`'s strict vocal range belonging to `allowedPcSet`.
 */
export function getPitchesInRangeForPcs(voiceId, allowedPcSet, vocalRanges = VOCAL_RANGES) {
  const range = (vocalRanges || VOCAL_RANGES)[voiceId];
  const out = [];
  for (let p = range.min; p <= range.max; p++) {
    if (allowedPcSet.has(mod12(p))) out.push(p);
  }
  return out;
}

/**
 * Returns all diatonic pitches in `voiceId`'s range for `keyCtx`.
 */
export function getAllScalePitchesInRange(voiceId, keyCtx, vocalRanges = VOCAL_RANGES) {
  return getPitchesInRangeForPcs(voiceId, keyCtx.allowedPcs, vocalRanges);
}

const LEGAL_LEAP_CACHE = new WeakMap();
let lastLegalKey = null;
let lastLegalTable = null;

function getLegalLeapTable(keyCtx) {
  if (keyCtx === lastLegalKey) return lastLegalTable;
  let table = LEGAL_LEAP_CACHE.get(keyCtx);
  if (!table) {
    table = new Uint8Array(128 * 128);
    LEGAL_LEAP_CACHE.set(keyCtx, table);
  }
  lastLegalKey = keyCtx;
  lastLegalTable = table;
  return table;
}

/**
 * Checks if melodic transition `pA -> pB` is a legal 2-note Artinfuser melodic step/leap (§27).
 */
export function isLegalMelodicStepOrLeap(pA, pB, keyCtx, allowUnison = false) {
  if (pA === pB) return allowUnison;
  const semiAbs = pB > pA ? pB - pA : pA - pB;
  if (semiAbs > 12 || semiAbs === 6 || semiAbs === 10 || semiAbs === 11) return false;
  if (keyCtx && pA >= 0 && pA < 128 && pB >= 0 && pB < 128 && (pA | 0) === pA && (pB | 0) === pB) {
    const table = getLegalLeapTable(keyCtx);
    const idx = (pA << 7) | pB;
    const cached = table[idx];
    if (cached !== 0) return cached === 2;
    const ok = computeLegalMelodicStepOrLeap(pA, pB, semiAbs, keyCtx);
    table[idx] = ok ? 2 : 1;
    return ok;
  }
  return computeLegalMelodicStepOrLeap(pA, pB, semiAbs, keyCtx);
}

function computeLegalMelodicStepOrLeap(pA, pB, semiAbs, keyCtx) {
  const iv = analyzeInterval(pA, pB, keyCtx);
  if (iv.isChromaticSameDegree || iv.isAugOrDim || iv.genericInterval === 7 || iv.genericInterval > 8) {
    return false;
  }
  if (
    semiAbs === 12 &&
    keyCtx.hasLeadingTone &&
    (mod12(pA) === keyCtx.leadingTonePc || mod12(pB) === keyCtx.leadingTonePc)
  ) {
    return false;
  }
  // §34 Melodic minor: VI# never immediately before or after VII natural
  if (keyCtx.isMinor) {
    const pcA = mod12(pA);
    const pcB = mod12(pB);
    if (
      (pcA === keyCtx.raised6Pc && pcB === keyCtx.natural7Pc) ||
      (pcA === keyCtx.natural7Pc && pcB === keyCtx.raised6Pc)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Soft register preference cost (flat middle-register plateau per §11):
 * Gives voices freedom to sing melodically across their entire middle third without magnetizing
 * every measure to a single midpoint pitch, while discouraging extreme range boundaries (G11)
 * and prolonged low/high register extremes (Y11).
 */
export function pitchRegisterCost(voiceId, pitch, isEntry = false, vocalRanges = VOCAL_RANGES) {
  const range = (vocalRanges || VOCAL_RANGES)[voiceId];
  if (!range) return 0;
  if (pitch < range.min || pitch > range.max) {
    const out = pitch < range.min ? range.min - pitch : pitch - range.max;
    return 10000 + out * 500;
  }

  const midCenter = (range.lowMax + 1 + range.midMax) * 0.5;
  let cost = Math.abs(pitch - midCenter) * 0.25;

  // Outer register thirds (Low = 0, High = 2 per §11)
  if (pitch <= range.lowMax) {
    cost += 5 + (range.lowMax - pitch) * 2.2;
  } else if (pitch > range.midMax) {
    cost += 6 + (pitch - range.midMax) * 2.8;
  }

  // Boundary semitones (G11_EXTREME triggers at min..min+1 and max-1..max)
  if (pitch <= range.min + 1 || pitch >= range.max - 1) cost += 245;
  else if (pitch <= range.min + 2 || pitch >= range.max - 2) cost += 20;

  if (isEntry) {
    const entryCenter = voiceId === 3 ? (range.min + range.max) * 0.46 : midCenter;
    const dEntry = Math.abs(pitch - entryCenter);
    if (dEntry > 6) cost += (dEntry - 6) * 5;
    if (voiceId === 3 && pitch >= 59) cost += 75;
  }
  return cost;
}

/**
 * Returns pitches in `voiceId`'s range for `allowedPcSet`, optionally expanding by `margin`
 * semitones ONLY during emergency best-effort fallback when strict range is empty.
 */
export function getPitchesInRangeWithFallback(voiceId, allowedPcSet, margin = 0, vocalRanges = VOCAL_RANGES) {
  const strict = getPitchesInRangeForPcs(voiceId, allowedPcSet, vocalRanges);
  if (strict.length > 0 || margin <= 0) return strict;
  const range = (vocalRanges || VOCAL_RANGES)[voiceId];
  const out = [];
  for (let p = range.min - margin; p <= range.max + margin; p++) {
    if (allowedPcSet.has(mod12(p))) out.push(p);
  }
  return out;
}

/**
 * Checks instantaneous register disbalance across an array of pitches aligned with `activeVoiceIds`.
 */
export function hasRegisterDisbalance(activeVoiceIds, pitchesByVoice, vocalRanges = VOCAL_RANGES) {
  let hasLow = false;
  let hasHigh = false;
  for (const vId of activeVoiceIds) {
    const p = pitchesByVoice[vId];
    if (p == null) continue;
    const reg = getVoiceRegister(vId, p, vocalRanges);
    if (reg === 0) hasLow = true;
    if (reg === 2) hasHigh = true;
  }
  return hasLow && hasHigh;
}

export { STEPS_PER_MEASURE };
