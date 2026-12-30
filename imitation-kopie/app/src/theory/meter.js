/**
 * Meter & Time Signature Configuration (extensible beyond 4/4 and 3/4).
 */
export const METERS = Object.freeze({
  '4/4': Object.freeze({
    id: '4/4',
    beats: 4,
    beatType: 4,
    quartersPerBar: 4,
    hasMidpoint: true,
    penultSplitQuarters: Object.freeze([2, 3]),
  }),
  '3/4': Object.freeze({
    id: '3/4',
    beats: 3,
    beatType: 4,
    quartersPerBar: 3,
    hasMidpoint: false,
    penultSplitQuarters: Object.freeze([1, 2]),
  }),
  '2/4': Object.freeze({
    id: '2/4',
    beats: 2,
    beatType: 4,
    quartersPerBar: 2,
    hasMidpoint: false,
    penultSplitQuarters: Object.freeze([1]),
  }),
  '2/2': Object.freeze({
    id: '2/2',
    beats: 2,
    beatType: 2,
    quartersPerBar: 4,
    hasMidpoint: true,
    penultSplitQuarters: Object.freeze([2]),
  }),
  '6/4': Object.freeze({
    id: '6/4',
    beats: 6,
    beatType: 4,
    quartersPerBar: 6,
    hasMidpoint: true,
    penultSplitQuarters: Object.freeze([3]),
  }),
  '3/2': Object.freeze({
    id: '3/2',
    beats: 3,
    beatType: 2,
    quartersPerBar: 6,
    hasMidpoint: false,
    penultSplitQuarters: Object.freeze([2, 4]),
  }),
});

export const ACTIVE_UI_METERS = Object.freeze(['4/4', '3/4']);

export function resolveMeter(meter = '4/4') {
  if (meter && typeof meter === 'object') {
    if (meter.id && Object.hasOwn(METERS, meter.id)) return METERS[meter.id];
    if (Number.isFinite(meter.quartersPerBar)) return meter;
  }
  if (typeof meter === 'string' && Object.hasOwn(METERS, meter)) {
    return METERS[meter];
  }
  return METERS['4/4'];
}

export function quartersPerMeasure(meter = '4/4') {
  return resolveMeter(meter).quartersPerBar;
}

export function barStepsFor(meter = '4/4', stepsPerQuarter = 1) {
  return Math.round(quartersPerMeasure(meter) * stepsPerQuarter);
}

// The grid stays bar-aligned. Only [start, end) is playable and editable.
export function timeBounds(score) {
  const bar = barStepsFor(score.meter, score.stepsPerQuarter ?? 1);
  const start = score.pickupSteps ? bar - score.pickupSteps : 0;
  const end = (score.measures ?? 0) * bar - (score.finalSteps ? bar - score.finalSteps : 0);
  return { bar, start, end };
}

export function shortBars(score, scale = 1) {
  const {bar} = timeBounds(score);
  for (const length of [score.pickupSteps, score.finalSteps]) {
    if (length != null && (!Number.isInteger(length * scale) || length < 0 || length >= bar)) {
      throw new RangeError('Ungültige Länge für Auftakt oder Schlusstakt.');
    }
  }
  return {
    ...(score.pickupSteps ? { pickupSteps: score.pickupSteps * scale } : {}),
    ...(score.finalSteps ? { finalSteps: score.finalSteps * scale } : {}),
  };
}

export function barLabel(score, index, lang = 'de') {
  if (score.pickupSteps && !index) return lang === 'de' ? 'Auftakt' : 'Pickup';
  return String(index + (score.pickupSteps ? 0 : 1));
}
