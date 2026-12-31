/**
 * Do the voices sing the note values that were chosen? "Halves" are halves, "like the cantus" is struck with the cantus.
 *
 * Written independently of the validator on purpose. Once the rule text, the validator, the search and the sound measure
 * were loosened together, songs came out in rhythms nobody had asked for, and no test noticed. So do not import the
 * answer from the program here, and do not adapt this file to its results.
 */
import { quartersPerMeasure } from '../src/theory/meter.js';

/** @returns {{ wrong: string[], divided: number }} notes of a wrong value; whole notes divided at a new chord under a song (§17) */
export function noteValues(piece) {
  const quarter = piece.stepsPerQuarter ?? 1, beats = quartersPerMeasure(piece.meter), bar = beats * quarter;
  const line = piece.activeVoiceIds.map(id => piece.voices[id]).find(({ role }) => role === 'cantus' || role === 'melody');
  const song = line.notes.some(note => note.durationSteps !== bar);
  const first = piece.pickupSteps ? 1 : 0, last = piece.measures - 1, wrong = [];
  // The last bar is one long note, or two where the song closes on a second chord.
  const lastChord = piece.harmonies.at(-1).startStep, closing = song && lastChord > last * bar ? lastChord : null;
  let divided = 0;
  for (const id of piece.activeVoiceIds) {
    const { role, notes } = piece.voices[id];
    if (role === 'cantus' || role === 'melody') continue;
    const say = (step, what) => wrong.push(`Stimme ${id} (${role}) Takt ${Math.floor(step / bar) + 1} Schlag ${(step % bar) / quarter + 1}: ${what}`);
    for (let i = 1; i < notes.length; i++) if (notes[i].startStep !== notes[i - 1].startStep + notes[i - 1].durationSteps) say(notes[i].startStep, 'Pause in der Stimme');
    const entry = notes[0].startStep, struck = new Set(notes.map(note => note.startStep));
    for (let m = first; m <= last; m++) {
      const expected = {
        sp1: [0], sp2: beats === 3 ? [0, 1, 2] : [0, 2], sp3: Array.from({ length: beats }, (_, beat) => beat),
        iso: line.notes.map(note => note.startStep / quarter - m * beats).filter(beat => beat >= 0 && beat < beats),
      }[role];
      if (!expected) continue; // species 4 and 5 choose their values themselves
      for (let step = m * bar; step < (m + 1) * bar; step++) {
        if (step < entry) continue;
        const usual = expected.includes(step / quarter - m * beats), ends = m === last && role !== 'iso';
        const wanted = ends ? step === m * bar : usual, sung = struck.has(step);
        if (wanted === sung || (ends && sung && closing !== null && (step === closing || (step < closing && usual)))) continue;
        // §17, species 2: "suspension is allowed in penultimate measure if it resolves to a leading tone."
        if (role === 'sp2' && wanted && m === last - 1 && step === m * bar) {
          const { hasLeadingTone, leadingTonePc } = piece.keyCtx, next = notes.find(note => note.startStep > step);
          if (hasLeadingTone && next?.pitch % 12 === leadingTonePc) continue;
        }
        if (role === 'sp1' && song && sung && piece.harmonies.some(harmony => harmony.startStep === step)) { divided++; continue; }
        say(step, sung ? 'zusätzlicher Einsatz' : 'kein neuer Ton');
      }
    }
  }
  return { wrong, divided };
}
