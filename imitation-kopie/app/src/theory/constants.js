/**
 * Artinfuser Counterpoint Constants & Vocal Ranges (§4, §7, §8, §11, §17-20)
 */

export const VOICE_IDS = Object.freeze([0, 4, 1, 2, 3]);

export const VOICE_RANK = Object.freeze({
  0: 0,
  4: 1,
  1: 2,
  2: 3,
  3: 4,
});

export function isHigherVoice(a, b) {
  return VOICE_RANK[a] < VOICE_RANK[b];
}

export const VOICE_NAMES = Object.freeze({
  0: 'Soprano',
  4: 'Mezzo-Soprano',
  1: 'Alto',
  2: 'Tenor',
  3: 'Bass',
});

export const VOICE_NAMES_DE = Object.freeze({
  0: 'Sopran',
  4: 'Mezzosopran',
  1: 'Alt',
  2: 'Tenor',
  3: 'Bass',
});

/**
 * Exact Artinfuser §11 Vocal Ranges & Register Divisions (Low / Middle / High).
 * Each voice spans a 13th (21 semitones), evenly divided into three registers:
 *  - Soprano:       C4 (60) .. A5 (81) | Low 60..66, Mid 67..75, High 76..81
 *  - Mezzo-Soprano: A3 (57) .. F5 (77) | Low 57..63, Mid 64..71, High 72..77
 *  - Alto:          F3 (53) .. D5 (74) | Low 53..59, Mid 60..68, High 69..74
 *  - Tenor:         C3 (48) .. A4 (69) | Low 48..54, Mid 55..63, High 64..69
 *  - Bass:          F2 (41) .. D4 (62) | Low 41..47, Mid 48..56, High 57..62
 */
export const VOCAL_RANGES = Object.freeze({
  0: Object.freeze({ min: 60, max: 81, lowMax: 66, midMax: 75, name: 'Soprano' }),
  4: Object.freeze({ min: 57, max: 77, lowMax: 63, midMax: 71, name: 'Mezzo-Soprano' }),
  1: Object.freeze({ min: 53, max: 74, lowMax: 59, midMax: 68, name: 'Alto' }),
  2: Object.freeze({ min: 48, max: 69, lowMax: 54, midMax: 63, name: 'Tenor' }),
  3: Object.freeze({ min: 41, max: 62, lowMax: 47, midMax: 56, name: 'Bass' }),
});

export function buildVocalRange(min, max, name = '') {
  const lo = Math.max(0, Math.min(127, Math.round(min)));
  const hi = Math.max(lo + 12, Math.min(127, Math.round(max)));
  const span = hi - lo;
  const third = Math.floor((span + 1) / 3);
  return Object.freeze({
    min: lo,
    max: hi,
    lowMax: lo + third - 1,
    midMax: hi - third,
    name,
  });
}

export function shiftVocalRanges(baseRanges = VOCAL_RANGES, semitones = 0) {
  if (typeof baseRanges === 'number') {
    semitones = baseRanges;
    baseRanges = VOCAL_RANGES;
  }
  if (!semitones) return baseRanges;
  const out = {};
  for (const id of Object.keys(baseRanges)) {
    const r = baseRanges[id];
    out[id] = buildVocalRange(r.min + semitones, r.max + semitones, r.name);
  }
  return Object.freeze(out);
}

/**
 * Returns register index for a pitch in a given voice (§11):
 *  0 = Low, 1 = Middle, 2 = High, -1 = Out of range
 */
export function getVoiceRegister(voiceId, pitch, vocalRanges = VOCAL_RANGES) {
  const r = (vocalRanges || VOCAL_RANGES)[voiceId];
  if (!r || pitch < r.min || pitch > r.max) return -1;
  if (pitch <= r.lowMax) return 0;
  if (pitch <= r.midMax) return 1;
  return 2;
}

/**
 * Supported modes per Artinfuser §4 (all classic + ancient modes except Locrian).
 * Intervals are semitone offsets from tonic for degrees I..VII (0-indexed 0..6).
 */
export const MODES = Object.freeze({
  major: Object.freeze({
    name: 'Major',
    nameDe: 'Dur',
    intervals: Object.freeze([0, 2, 4, 5, 7, 9, 11]),
    type: 'major',
    fifthsOffset: 0,
    hasLeadingTone: true,
    isAncient: false,
  }),
  melodic_minor: Object.freeze({
    name: 'Melodic minor',
    nameDe: 'Melodisch Moll',
    // Natural form base [0, 2, 3, 5, 7, 8, 10]; degrees VI (+9) and VII (+11) also exist as raised variants (§33)
    intervals: Object.freeze([0, 2, 3, 5, 7, 8, 10]),
    ascIntervals: Object.freeze([0, 2, 3, 5, 7, 9, 11]),
    type: 'minor',
    fifthsOffset: -3,
    hasLeadingTone: true,
    isAncient: false,
  }),
  dorian: Object.freeze({
    name: 'Dorian',
    nameDe: 'Dorisch',
    intervals: Object.freeze([0, 2, 3, 5, 7, 9, 10]),
    type: 'minor',
    fifthsOffset: -2,
    hasLeadingTone: false,
    isAncient: true,
  }),
  phrygian: Object.freeze({
    name: 'Phrygian',
    nameDe: 'Phrygisch',
    intervals: Object.freeze([0, 1, 3, 5, 7, 8, 10]),
    type: 'minor',
    fifthsOffset: -4,
    hasLeadingTone: false,
    isAncient: true,
  }),
  lydian: Object.freeze({
    name: 'Lydian',
    nameDe: 'Lydisch',
    intervals: Object.freeze([0, 2, 4, 6, 7, 9, 11]),
    type: 'major',
    fifthsOffset: 1,
    hasLeadingTone: false,
    isAncient: true,
  }),
  mixolydian: Object.freeze({
    name: 'Mixolydian',
    nameDe: 'Mixolydisch',
    intervals: Object.freeze([0, 2, 4, 5, 7, 9, 10]),
    type: 'major',
    fifthsOffset: -1,
    hasLeadingTone: false,
    isAncient: true,
  }),
  aeolian: Object.freeze({
    name: 'Aeolian',
    nameDe: 'Äolisch (Natürlich Moll)',
    intervals: Object.freeze([0, 2, 3, 5, 7, 8, 10]),
    type: 'minor',
    fifthsOffset: -3,
    hasLeadingTone: false,
    isAncient: true,
  }),
});

export const SPECIES_ROLES = Object.freeze(['cantus', 'sp1', 'sp2', 'sp3', 'sp4', 'sp5', 'iso', 'off']);

/**
 * Harmonic consonances in semitones mod 12 (§7):
 * Unison/Octave (0), minor/major 3rd (3, 4), perfect 5th (7), minor/major 6th (8, 9).
 * Perfect 4th (5) is consonant between upper voices, dissonant with lowest sounding voice (§54).
 */
export const CONSONANT_MOD12_WITH_BASS = new Set([0, 3, 4, 7, 8, 9]);
export const CONSONANT_MOD12_UPPER = new Set([0, 3, 4, 5, 7, 8, 9]);
export const PERFECT_CONSONANCES_MOD12 = new Set([0, 7]);
export const IMPERFECT_CONSONANCES_MOD12 = new Set([3, 4, 8, 9]);

export const STEPS_PER_MEASURE = 4; // Quarter-note steps in the original 4/4 search.
export const FLORID_STEPS_PER_QUARTER = 2;

export function isAdjacentUpperPair(upperId, lowerId) {
  return lowerId !== 3 && (
    (upperId === 0 && (lowerId === 4 || lowerId === 1))
    || (upperId === 4 && lowerId === 1)
    || (upperId === 1 && lowerId === 2)
  );
}
