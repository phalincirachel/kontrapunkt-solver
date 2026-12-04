import { FLORID_STEPS_PER_QUARTER, STEPS_PER_MEASURE } from './constants.js';

const BAR = STEPS_PER_MEASURE * FLORID_STEPS_PER_QUARTER;

function rhythm(lengths, options = {}) {
  return { lengths, rest: 0, tieIn: false, tieOut: false, ...options };
}

export const FLORID_ENTRIES = [
  rhythm([2, 2, 2], { rest: 2 }),
  rhythm([2, 2], { rest: 4, discouraged: true }),
  rhythm([2], { rest: 6 }),
  rhythm([2, 4], { rest: 2, tieOut: true }),
  rhythm([4], { rest: 4, tieOut: true }),
  rhythm([4], { rest: 4 }),
];

const FLORID_RHYTHMS = [
  rhythm([4, 4]), rhythm([2, 2, 2, 2]), rhythm([4, 2, 2]),
  rhythm([6, 2]), rhythm([4, 2, 1, 1]), rhythm([6, 1, 1]),
  rhythm([2, 2, 4], { needsThirdBeat: true }), rhythm([2, 1, 1, 4], { needsThirdBeat: true }),
  rhythm([4, 4], { tieOut: true }), rhythm([2, 2, 4], { tieOut: true }),
  rhythm([2, 1, 1, 4], { tieOut: true }),
  rhythm([4, 4], { tieIn: true }), rhythm([4, 4], { tieIn: true, tieOut: true }),
  rhythm([4, 2, 2], { tieIn: true }), rhythm([4, 2, 1, 1], { tieIn: true }),
  // §21 prints five quarters in H~|H Q Q Q. The held quarter and three
  // articulated quarters fill 4/4 and can resolve on beat 2 under §63.
  rhythm([2, 2, 2, 2], { tieIn: true }),
  rhythm([2, 2, 4], { tieIn: true, tieOut: true }),
  // A quarter suspension can be followed by two quaver ornaments (§64).
  rhythm([2, 1, 1, 4], { tieIn: true }), rhythm([2, 1, 1, 4], { tieIn: true, tieOut: true }),
  rhythm([2, 1, 1, 2, 2], { tieIn: true }),
];

export const FLORID_WHOLE = rhythm([BAR]);

export function floridRhythmsForMeasure(piece, voiceId, measure) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const thirdBeat = (measure * STEPS_PER_MEASURE + 2) * quarter;
  const thirdBeatAttack = piece.activeVoiceIds.some(id => id !== voiceId && piece.voices[id].atStep[thirdBeat]?.isOnset);
  const penultimate = measure === piece.measures - 2;
  return FLORID_RHYTHMS.filter(pattern => !pattern.needsThirdBeat || penultimate || thirdBeatAttack);
}

export function measureRhythm(track, measure, stepsPerQuarter) {
  const barSteps = STEPS_PER_MEASURE * stepsPerQuarter;
  const scale = FLORID_STEPS_PER_QUARTER / stepsPerQuarter;
  const start = measure * barSteps;
  const end = start + barSteps;
  const notes = track.notes.filter(note => note.startStep < end && note.endStep > start);
  if (notes.length === 0) return rhythm([], { rest: BAR });
  return rhythm(notes.map(note => (Math.min(note.endStep, end) - Math.max(note.startStep, start)) * scale), {
    rest: Math.max(0, notes[0].startStep - start) * scale,
    tieIn: notes[0].startStep < start,
    tieOut: notes.at(-1).endStep > end,
  });
}

export function rhythmKey({ lengths, rest, tieIn, tieOut }) {
  return `${rest}:${lengths.join(',')}:${Number(tieIn)}:${Number(tieOut)}`;
}
