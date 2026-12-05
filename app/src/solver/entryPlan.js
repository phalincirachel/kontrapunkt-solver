/**
 * Voice Entry Planner (§18) & Pitch Domain Utilities for Species 1–4
 */
import { VOCAL_RANGES, STEPS_PER_MEASURE, getVoiceRegister } from '../theory/constants.js';
import { mod12, analyzeInterval } from '../theory/key.js';

/**
 * Computes deterministic, zero-penalty initial entry steps (`startStep`) for all active voices (§18):
 *  - 'cantus' & 'sp1': step 0 (Measure 1, Beat 1)
 *  - 'sp2' & 'sp4': step 2 (Measure 1, Beat 3; up to 2 voices simultaneously per §18 Fn. 8; 3rd at step 6)
 *  - 'sp3': 1st SP3 at step 1 (after q-rest), 2nd SP3 at step 3 (after h+q rest), 3rd SP3 at step 5 (Measure 2 Beat 2)
 */
export function computeEntrySteps(voiceRoles) {
  const entryStep = { 0: null, 1: null, 2: null, 3: null };
  let sp24Count = 0;
  let sp3Count = 0;

  // Introduce outer/bass voices slightly earlier than inner voices when multiple share a species
  const priorityOrder = [3, 0, 2, 1];

  for (const vId of priorityOrder) {
    const role = voiceRoles[vId];
    if (!role || role === 'off') continue;

    if (role === 'cantus' || role === 'sp1') {
      entryStep[vId] = 0;
    } else if (role === 'sp2' || role === 'sp4') {
      if (sp24Count < 2) entryStep[vId] = 2;
      else entryStep[vId] = 6;
      sp24Count++;
    } else if (role === 'sp3') {
      if (sp3Count === 0) entryStep[vId] = 1;
      else if (sp3Count === 1) entryStep[vId] = 3;
      else entryStep[vId] = 5;
      sp3Count++;
    }
  }

  return entryStep;
}

export function canDelaySp3Opening(entrySteps, voiceId) {
  return entrySteps[voiceId] === 1 && !Object.values(entrySteps).includes(3);
}

export function computeMelodyEntrySteps(voiceRoles, melodyId, firstOnsetStep, quarter, needsOpeningAttack = false) {
  const entries = computeEntrySteps(voiceRoles);
  entries[melodyId] = firstOnsetStep / quarter;
  if ((firstOnsetStep > 0 || needsOpeningAttack) && !companionAlreadyStarts(entries, melodyId)) {
    const firstCompanion = [3, 0, 2, 1].filter(id => id !== melodyId && entries[id] != null)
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

export function openingHighNoteCost(voiceId, pitch) {
  return pitch >= VOCAL_RANGES[voiceId].max - 1 ? 18 : 0;
}

/**
 * Returns all MIDI pitches inside `voiceId`'s strict vocal range belonging to `allowedPcSet`.
 */
export function getPitchesInRangeForPcs(voiceId, allowedPcSet) {
  const range = VOCAL_RANGES[voiceId];
  const out = [];
  for (let p = range.min; p <= range.max; p++) {
    if (allowedPcSet.has(mod12(p))) out.push(p);
  }
  return out;
}

/**
 * Returns all diatonic pitches in `voiceId`'s range for `keyCtx`.
 */
export function getAllScalePitchesInRange(voiceId, keyCtx) {
  return getPitchesInRangeForPcs(voiceId, keyCtx.allowedPcs);
}

/**
 * Checks if melodic transition `pA -> pB` is a legal 2-note Artinfuser melodic step/leap (§27).
 */
export function isLegalMelodicStepOrLeap(pA, pB, keyCtx, allowUnison = false) {
  if (pA === pB) return allowUnison;
  const semiAbs = Math.abs(pB - pA);
  if (semiAbs > 12 || semiAbs === 6 || semiAbs === 10 || semiAbs === 11) return false;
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
export function pitchRegisterCost(voiceId, pitch, isEntry = false) {
  const range = VOCAL_RANGES[voiceId];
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
export function getPitchesInRangeWithFallback(voiceId, allowedPcSet, margin = 0) {
  const strict = getPitchesInRangeForPcs(voiceId, allowedPcSet);
  if (strict.length > 0 || margin <= 0) return strict;
  const range = VOCAL_RANGES[voiceId];
  const out = [];
  for (let p = range.min - margin; p <= range.max + margin; p++) {
    if (allowedPcSet.has(mod12(p))) out.push(p);
  }
  return out;
}

/**
 * Checks instantaneous register disbalance across an array of pitches aligned with `activeVoiceIds`.
 */
export function hasRegisterDisbalance(activeVoiceIds, pitchesByVoice) {
  let hasLow = false;
  let hasHigh = false;
  for (const vId of activeVoiceIds) {
    const p = pitchesByVoice[vId];
    if (p == null) continue;
    const reg = getVoiceRegister(vId, p);
    if (reg === 0) hasLow = true;
    if (reg === 2) hasHigh = true;
  }
  return hasLow && hasHigh;
}

export { STEPS_PER_MEASURE };
