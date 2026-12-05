import { parseTextMelody, parseMusicXMLMelody } from '../io/parsers.js';
import { sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { STEPS_PER_MEASURE, FLORID_STEPS_PER_QUARTER } from '../theory/constants.js';
import { spellPitch } from '../theory/key.js';
import { buildVoiceTrack, normalizeFixedMelody } from '../theory/score.js';

export const EDITOR_QUARTER = FLORID_STEPS_PER_QUARTER;
export const EDITOR_BAR = STEPS_PER_MEASURE * EDITOR_QUARTER;
export const EDITOR_DURATIONS = { whole: 8, half: 4, quarter: 2, eighth: 1 };

const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const TEXT_DURATIONS = { whole: 'W', half: 'H', quarter: 'Q', eighth: 'E' };

export function staffPosition(spelling) {
  return spelling.octave * 7 + spelling.letterIdx;
}

export function noteAtPosition(position, alter) {
  const octave = Math.floor(position / 7);
  const letterIdx = position - octave * 7;
  const spelling = { step: LETTERS[letterIdx], octave, letterIdx, alter };
  return { pitch: (octave + 1) * 12 + NATURAL[letterIdx] + alter, spelling };
}

export function writtenPitch(note) {
  return note.spelling ?? spellPitch(note.pitch);
}

export function noteLabel(note) {
  const { step, alter, octave } = writtenPitch(note);
  return `${step}${alter < 0 ? 'b'.repeat(-alter) : '#'.repeat(alter)}${octave}`;
}

export function draftFromPitches(pitches) {
  return { measures: pitches.length, stepsPerQuarter: EDITOR_QUARTER,
    notes: pitches.map((pitch, bar) => ({ pitch, startStep: bar * EDITOR_BAR, durationSteps: EDITOR_BAR })) };
}

export function isWholeNoteCantus({ measures, notes }) {
  return notes.length > 0 && notes.length === measures && notes.every(({ startStep, durationSteps }, bar) =>
    startStep === bar * EDITOR_BAR && durationSteps === EDITOR_BAR);
}

export function makeMelodyInput(draft, halfBars) {
  const melody = normalizeFixedMelody(draft);
  return isWholeNoteCantus(melody) ? { cantusPitches: melody.notes.map(note => note.pitch) }
    : { fixedMelody: melody, harmonicRhythm: halfBars ? 'half-bars' : 'strict' };
}

export function parseMelodyDraft(text) {
  const input = text.trim();
  if (!input) return draftFromPitches([]);
  if (input.startsWith('<')) return parseMusicXMLMelody(input, { draft: true });
  if (input.includes(':')) return parseTextMelody(input, { draft: true });

  const tokens = input.split(/[\s,;|]+/).filter(Boolean);
  const germanB = tokens.some(token => /^h/i.test(token));
  let reference = 62;
  const notes = tokens.map((token, bar) => {
    const match = /^([A-H])(##|bb|#|b|is|es|s)?(-?\d+)?$/i.exec(token);
    if (!match) throw new Error(`„${token}“ ist kein Notenname.`);
    const letter = match[1].toUpperCase();
    const letterIdx = LETTERS.indexOf(letter === 'H' ? 'B' : letter);
    const accidental = match[2]?.toLowerCase();
    const alter = { '##': 2, bb: -2, '#': 1, b: -1, is: 1, es: -1, s: -1 }[accidental]
      ?? (germanB && letter === 'B' ? -1 : 0);
    const octave = match[3] == null ? Math.round((reference - NATURAL[letterIdx] - alter) / 12) - 1 : Number(match[3]);
    const note = noteAtPosition(octave * 7 + letterIdx, alter);
    if (note.pitch < 0 || note.pitch > 127) throw new RangeError(`„${token}“ liegt außerhalb des MIDI-Tonumfangs.`);
    reference = note.pitch;
    return { ...note, startStep: bar * EDITOR_BAR, durationSteps: EDITOR_BAR };
  });
  return { measures: notes.length, stepsPerQuarter: EDITOR_QUARTER, notes };
}

export function formatMelodyDraft(draft) {
  if (isWholeNoteCantus(draft)) return draft.notes.map(noteLabel).join(' ');
  const track = buildVoiceTrack(0, 'melody', draft.notes, draft.measures, EDITOR_QUARTER);
  return sliceVoiceIntoMeasures(track, draft.measures).map(events => events.map(event => {
    const pitch = event.isRest ? 'R' : noteLabel(draft.notes[event.noteIndex]);
    return `${pitch}:${TEXT_DURATIONS[event.type]}${event.dot ? '.' : ''}${event.tieStart ? '~' : ''}`;
  }).join(' ')).join(' | ');
}

export function noteAtStep(notes, step) {
  return notes.find(note => note.startStep <= step && endStep(note) > step);
}

export function endStep(note) {
  return note.startStep + note.durationSteps;
}

/** Timed edits replace the selected event and keep the following onsets in place. */
export function writeDraftEvent(draft, startStep, durationSteps, note) {
  const end = startStep + durationSteps;
  const retained = draft.notes.filter(span => span.startStep !== startStep);
  if (retained.some(span => span.startStep < end && endStep(span) > startStep)) {
    throw new Error('Dort liegt bereits eine Note. Wähle einen kürzeren Notenwert oder lösche sie zuerst.');
  }
  if (note && (note.pitch < 0 || note.pitch > 127)) throw new RangeError('Diese Tonhöhe liegt außerhalb des MIDI-Tonumfangs.');
  if (note) retained.push({ ...note, startStep, durationSteps });
  retained.sort((a, b) => a.startStep - b.startStep);
  return { ...draft, notes: retained, measures: Math.max(draft.measures, Math.ceil(end / EDITOR_BAR)) };
}

export function tieBoundary(note, step = note.startStep) {
  const firstBarline = (Math.floor(note.startStep / EDITOR_BAR) + 1) * EDITOR_BAR;
  const boundary = Math.max(firstBarline, Math.floor(step / EDITOR_BAR) * EDITOR_BAR);
  return boundary < endStep(note) ? boundary : null;
}

export function editTie(draft, step, length) {
  const note = noteAtStep(draft.notes, step);
  const end = endStep(note);
  const boundary = tieBoundary(note, step);
  if (boundary != null) {
    const first = writeDraftEvent(draft, note.startStep, boundary - note.startStep, note);
    return writeDraftEvent(first, boundary, end - boundary, note);
  }
  const next = draft.notes.find(span => span.startStep === end);
  if (next && next.pitch !== note.pitch) throw new Error('Ein Haltebogen verbindet zwei Töne gleicher Höhe.');
  const score = next ? { ...draft, notes: draft.notes.filter(span => span !== next) } : draft;
  return writeDraftEvent(score, note.startStep, note.durationSteps + (next?.durationSteps ?? length), note);
}

export function insertDraftBar(draft, measure) {
  const start = measure * EDITOR_BAR;
  const notes = draft.notes.flatMap(note => {
    if (note.startStep >= start) return { ...note, startStep: note.startStep + EDITOR_BAR };
    if (endStep(note) <= start) return note;
    return [{ ...note, durationSteps: start - note.startStep },
      { ...note, startStep: start + EDITOR_BAR, durationSteps: endStep(note) - start }];
  });
  return { ...draft, notes, measures: draft.measures + 1 };
}

export function removeDraftBar(draft, measure) {
  const start = measure * EDITOR_BAR;
  const end = start + EDITOR_BAR;
  const notes = draft.notes.flatMap(note => {
    if (endStep(note) <= start) return note;
    if (note.startStep >= end) return { ...note, startStep: note.startStep - EDITOR_BAR };
    const durationSteps = Math.max(0, start - note.startStep) + Math.max(0, endStep(note) - end);
    return durationSteps > 0 ? { ...note, startStep: Math.min(start, note.startStep), durationSteps } : [];
  });
  return { ...draft, notes, measures: draft.measures - 1 };
}
