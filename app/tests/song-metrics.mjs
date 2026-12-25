/**
 * Musical figures for a harmonised song that do not come from the solver's own scoring,
 * so that a change to the weights cannot improve them just by moving the goalposts.
 */
import { barStepsFor } from '../src/theory/meter.js';
import { mod12 } from '../src/theory/key.js';
import { phraseEndNotes } from '../src/theory/phrase.js';
import { isChordToneAtStep } from '../src/validator/nct.js';

const share = (part, whole) => whole ? part / whole : 0;

export function songMetrics(piece, validation) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const { harmonies, voices, activeVoiceIds, keyCtx } = piece;
  const melodyId = activeVoiceIds.find(id => voices[id].role === 'melody');
  const melody = voices[melodyId];
  const companions = activeVoiceIds.filter(id => id !== melodyId);
  const bass = voices[activeVoiceIds.at(-1)];
  const out = {};

  // Chord vocabulary, weighted by sounding time.
  let time = 0, pillars = 0, weak = 0, inverted = 0;
  for (const { chord, startStep, endStep } of harmonies) {
    const length = endStep - startStep;
    time += length;
    const minorKey = keyCtx.isMinor || keyCtx.isAncient;
    if (chord.inversion === 0 && [0, 3, 4].includes(chord.rootDeg)) pillars += length;
    if (chord.inversion === 1) inverted += length;
    if (chord.quality === 'dim' || (chord.rootDeg === 2 && !minorKey) || (chord.inversion === 1 && [2, 5].includes(chord.rootDeg))) weak += length;
  }
  out.pillars = share(pillars, time);
  out.weak = share(weak, time);
  out.inverted = share(inverted, time);

  let retro = 0;
  for (let i = 1; i < harmonies.length; i++) {
    const from = harmonies[i - 1].chord.rootDeg, to = harmonies[i].chord.rootDeg;
    if ((from === 4 && (to === 3 || to === 1)) || (from === 1 && to === 0) || (from === 2 && to === 0) || (from === 6 && ![0, 2, 5].includes(to) && !keyCtx.isAncient)) retro++;
  }
  out.retro = retro;

  // Where the line comes to rest: a cadence, not just any chord.
  const at = step => harmonies.findIndex(h => step >= h.startStep && step < h.endStep);
  const ends = [...phraseEndNotes(melody.notes, bar, quarter), melody.notes.at(-1)];
  let cadences = 0;
  for (const note of ends) {
    const i = at(note.startStep), chord = harmonies[i].chord, before = harmonies[i - 1]?.chord;
    if (chord.inversion !== 0) continue;
    if (chord.rootDeg === 4 || (chord.rootDeg === 5 && before?.rootDeg === 4)) cadences++;
    else if (chord.rootDeg === 0 && (!before || [0, 3, 4, 6].includes(before.rootDeg))) cadences++;
    else if ((keyCtx.isMinor || keyCtx.isAncient) && [2, 6, 3].includes(chord.rootDeg)) cadences++;
  }
  out.cadence = share(cadences, ends.length);
  const close = harmonies.at(-2)?.chord;
  out.finalV = Number(Boolean(close && close.inversion === 0 && (close.rootDeg === 4 || (keyCtx.mode === 'phrygian' && close.rootDeg === 6))));

  // Melody notes tied over a barline: is the held tone struck by a second chord without need?
  let ties = 0, restruck = 0, carried = 0;
  for (const [i, note] of melody.notes.entries()) {
    const barline = (Math.floor(note.startStep / bar) + 1) * bar;
    if (note.startStep % bar === 0 || note.endStep <= barline) continue;
    ties++;
    const h = harmonies[at(barline)];
    const info = validation.nctMap.get(melodyId)[i];
    if (h.startStep === barline && isChordToneAtStep(info, barline)) restruck++;
    if (h.startStep <= note.startStep) carried++;
  }
  Object.assign(out, { ties, tieRestruck: restruck, tieCarried: carried });

  // Same pitch struck again although neither the chord nor the melody asks for it.
  let onsets = 0, hammered = 0, moves = 0, span = 0, wide = 0;
  for (const id of companions) {
    for (const [i, note] of voices[id].notes.entries()) {
      const previous = voices[id].notes[i - 1];
      onsets++;
      if (!previous) continue;
      const distance = Math.abs(note.pitch - previous.pitch);
      moves++;
      span += distance;
      if (distance >= 8) wide++;
      if (!distance && at(note.startStep) === at(previous.startStep) && !melody.atStep[note.startStep]?.isOnset) hammered++;
    }
  }
  out.hammered = share(hammered, onsets);
  out.motion = share(span, moves);
  out.wide = wide;

  let stressed = 0, sixFour = 0, open = 0;
  const strong = step => step % bar === 0 || (bar === 4 * quarter && step % bar === 2 * quarter);
  for (const [i, note] of melody.notes.entries()) {
    const info = validation.nctMap.get(melodyId)[i];
    const h = harmonies[at(note.startStep)];
    if ((strong(note.startStep) || h.startStep === note.startStep) && !isChordToneAtStep(info, note.startStep) && info?.type !== 'suspension-ornament') stressed++;
  }
  for (let step = 0; step < piece.totalSteps; step++) {
    const h = piece.harmonyAtStep[step];
    if (!h || (!strong(step) && h.startStep !== step)) continue;
    const low = bass.atStep[step];
    const sounding = activeVoiceIds.map(id => voices[id].atStep[step]).filter(Boolean);
    if (!low || sounding.length < 3) continue;
    if (mod12(low.pitch) === h.chord.fifthPc) sixFour++;
    if (!sounding.some(note => mod12(note.pitch) === h.chord.thirdPc)) open++;
  }
  return Object.assign(out, { stressed, sixFour, open });
}
