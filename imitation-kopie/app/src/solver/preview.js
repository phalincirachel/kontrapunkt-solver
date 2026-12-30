import { barStepsFor, shortBars } from '../theory/meter.js';

export const PREVIEW_INTERVAL_MS = 85;

// Sample the current complete score without sending its per-step lookup tables.
export function scorePreview(onPreview, phase) {
  if (!onPreview) return null;
  let next = 0;
  return (piece, step) => {
    const now = Date.now();
    if (now < next) return;
    next = now + PREVIEW_INTERVAL_MS;
    const quarter = piece.stepsPerQuarter ?? 1;
    const measure = Math.floor(step / barStepsFor(piece.meter, quarter));
    const voices = {};
    for (const id of piece.activeVoiceIds) {
      const track = piece.voices[id];
      voices[id] = {
        role: track.role, availableMeasures: piece.measures,
        notes: track.notes.map(({ pitch, spelling, startStep, endStep }) => ({ pitch, spelling, startStep, endStep })),
      };
    }
    onPreview({
      phase, outcome: 'searching', focus: [measure, measure],
      piece: {
        ...shortBars(piece), stepsPerQuarter: quarter, meter: piece.meter,
        measures: piece.measures, activeVoiceIds: piece.activeVoiceIds,
        voices, keyCtx: piece.keyCtx,
        harmonies: piece.harmonies.map(h => ({ startStep: h.startStep, label: h.chord.label })),
      },
    });
  };
}
