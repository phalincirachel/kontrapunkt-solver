// The core of the imitation (imitation.js) before the independent referee, who reads nothing but notes and values.
import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import { VOCAL_RANGES } from '../src/theory/constants.js';
import { entryPlans, headsOf, writePoint } from '../src/solver/imitation.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { quotedPassages } from '../src/theory/soggetto.js';
import { replaceVoiceInPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';
import { faultsOf } from './imitation-referee.mjs';
import { noteValues } from './note-values.mjs';

const line = (...notes) => { let t = 0; return notes.map(([pitch, durationSteps]) => { const note = { pitch, startStep: t, durationSteps }; t += durationSteps; return note; }); };
const scaleOf = keyCtx => [...keyCtx.baseScalePcs].sort((a, b) => a - b);

// --- the referee himself: he has to refuse what is no imitation --------------------------------------------
{
  const subject = line([67, 4], [72, 8], [72, 4], [74, 4], [76, 4], [72, 8]), at = (notes, by, steps) => notes.map(note => ({ ...note, pitch: note.pitch - steps, startStep: note.startStep + by }));
  const until = (notes, end) => { const last = notes.at(-1); return [...notes.slice(0, -1), { ...last, durationSteps: end - last.startStep }]; };
  const second = change => faultsOf({ voices: [until(subject, 48), until(change(at(subject, 16, 12)), 48)], subject }).join('\n');
  assert.doesNotMatch(second(x => x), /Soggettos|setzt/, 'a true answer is one');
  assert.match(second(notes => notes.map((note, i) => i === 1 ? { ...note, durationSteps: 4 } : i === 2 ? { ...note, startStep: note.startStep - 4, durationSteps: 8 } : note)), /Notenwert 2 des Soggettos/, 'other values are no imitation');
  assert.match(second(notes => notes.map((note, i) => i === 4 ? { ...note, pitch: 62 } : note)), /Ton 5 des Soggettos/, 'another tone is no imitation');
  assert.match(second(notes => notes.map(note => ({ ...note, startStep: note.startStep + 4 }))), /anderen Zählzeit/, 'another beat is no imitation');
  assert.match(second(notes => notes.map(note => ({ ...note, pitch: note.pitch + 2 }))), /weder auf Einklang/, 'nor is another degree');
  assert.match(faultsOf({ voices: [line([72, 8], [74, 8]), at(line([72, 8]), 8, 12)], subject: line([72, 8]) }).join(), /Einsatz auf einer Dissonanz/, 'nobody enters on a dissonance');
}

// --- real subjects: every voice sings all of it, and nothing the referee or the rules could object to --------
const SUBJECTS = [
  { name: 'study', key: [0, 'major'], lead: 0, distances: [4], subject: line([72, 3], [74, 1], [76, 6], [74, 6], [77, 4], [81, 4], [74, 8], [72, 8]) },
  { name: 'Ave Maria', key: [0, 'major'], lead: 0, subject: line([67, 4], [72, 8], [72, 4], [74, 4], [76, 4], [72, 8]) },
  { name: 'Christe', key: [2, 'dorian'], lead: 3, subject: line([48, 8], [50, 4], [53, 6], [52, 1], [50, 1], [52, 4], [50, 8]) },
  { name: 'Virgo prudentissima', key: [7, 'dorian'], lead: 0, subject: line([67, 8], [70, 8], [67, 4], [65, 4], [70, 4], [72, 4], [74, 4]) },
];
for (const { name, key, lead, subject, distances } of SUBJECTS) {
  const keyCtx = buildKeyContext(...key, { musicaFicta: true }), setting = { keyCtx, lead, voices: [0, 1, 2, 3], ranges: VOCAL_RANGES, quarter: 2, meter: '4/4' };
  const plans = entryPlans(subject, { ...setting, bar: 8, ...(distances ? { distances } : {}) });
  assert.ok(plans.length, `${name}: there are ways to enter`);
  let piece = null, seed = 1;
  for (const plan of plans.slice(0, 8)) if ((piece = (await writePoint(plan, 3, setting, { random: () => (seed = seed * 16807 % 2147483647) / 2147483647, width: 30, seconds: 8 })).pieces[0]?.piece)) break;
  assert.ok(piece, `${name}: a setting is found`);
  assert.deepEqual(faultsOf({ voices: piece.activeVoiceIds.map(id => piece.voices[id].notes), subject, scale: scaleOf(keyCtx) }), [], `${name}: the referee`);
  const { violations, strictNotes } = validatePiece(piece, { dissonance: true });
  assert.deepEqual(violations.filter(({ severity }) => severity !== 'green').map(({ code, step }) => `${code}@${step}`), [], `${name}: the rules`);
  // What is suspended for the subject is told in blue, and only while a voice sings the subject.
  const blue = strictNotes.filter(({ code }) => code === 'S_SOGGETTO'), passages = quotedPassages(piece);
  assert.equal(passages.length, 4, `${name}: every voice sings the subject note for note`);
  assert.ok(blue.every(({ voices: [voice], step }) => passages.some(passage => passage.voice === voice && step < passage.endStep && step > passage.startStep - 8)), `${name}: nothing else is suspended`);
  if (name !== 'Virgo prudentissima') assert.ok(blue.length, `${name}: blue notes`);
  if (name !== 'Ave Maria') continue;
  // Any voice may hold the last tone on, the given one too: the others still sing its subject.
  for (const { voice, endStep } of passages) {
    const { notes } = piece.voices[voice], held = notes.filter(note => note.startStep < endStep).map(note => note.startStep + note.durationSteps >= endStep ? { ...note, durationSteps: note.durationSteps + 4 } : note);
    assert.equal(quotedPassages(replaceVoiceInPiece(piece, voice, held)).length, 4, 'the last tone is held on');
  }
  // One tone changed, and it is no quotation any more: then the rules hold again.
  const { voice } = passages[1], notes = piece.voices[voice].notes.map((note, i) => i === 4 ? { ...note, pitch: note.pitch + 12 } : note), altered = replaceVoiceInPiece(piece, voice, notes);
  assert.ok(!quotedPassages(altered).some(passage => passage.voice === voice));
  assert.ok(validatePiece(altered).violations.some(({ code, voices: who }) => code === 'R31_REPEAT_RED' && who[0] === voice), 'a repeated tone is a warning again');
}
assert.deepEqual(entryPlans([{ pitch: 67, startStep: 0, durationSteps: 8 }, { pitch: 74, startStep: 12, durationSteps: 4 }], { keyCtx: buildKeyContext(0, 'major'), lead: 0, voices: [0, 1], ranges: VOCAL_RANGES, quarter: 2, bar: 8 }), [], 'a subject with a rest in it is refused, not altered');

// --- how much of a melody is taken up ---------------------------------------------------------------------------
{
  const study = line([72, 3], [74, 1], [76, 6], [74, 6], [77, 4], [81, 4], [74, 8], [72, 8]), heads = headsOf(study, { quarter: 2, bar: 8 });
  assert.deepEqual(heads.map(head => head.length), [7, 6, 5], 'the beginnings that come to rest, the longest first');
  assert.deepEqual(headsOf(line([60, 8], [62, 8], [64, 8]), { quarter: 2, bar: 8 }), [], 'three notes are no subject');
}

// --- as the interface asks for it: a choice for each voice -------------------------------------------------------
{
  const ave = { fixedMelody: { measures: 4, stepsPerQuarter: 2, notes: SUBJECTS[1].subject }, harmonicRhythm: 'strict', mode: 'major', tonic: 0, effort: 'fast' };
  const { piece, entryReport: { imitation }, validation } = await solveCounterpoint({ ...ave, voiceRoles: { 0: 'cantus', 1: 'imitation', 2: 'sp3', 3: 'sp1', 4: 'off' } });
  assert.deepEqual([validation.redCount, validation.yellowCount], [0, 0], 'two imitate, two sing along: no warning');
  assert.deepEqual(imitation.entries.map(({ voice }) => voice), [0, 1], 'only the chosen voice imitates');
  assert.deepEqual(piece.activeVoiceIds.map(id => piece.voices[id].role), ['melody', 'sp5', 'sp3', 'sp1']);
  assert.deepEqual(noteValues(piece).wrong, [], 'those who sing along keep their values');
  assert.ok([2, 3].every(id => piece.voices[id].notes[0].startStep < 8), 'and begin in the first bar');
  assert.deepEqual(faultsOf({ voices: piece.activeVoiceIds.map(id => piece.voices[id].notes), subject: SUBJECTS[1].subject.slice(0, imitation.notes), along: [2, 3] }), []);
  await assert.rejects(solveCounterpoint({ ...ave, voiceRoles: { 0: 'cantus', 1: 'imitation', 2: 'iso', 3: 'off', 4: 'off' } }), /Wie Cantus/);
  // Nothing that only looks like an imitation is handed out.
  const wild = line([60, 4], [71, 4], [61, 4], [72, 4], [62, 4], [73, 4]);
  await assert.rejects(solveCounterpoint({ ...ave, fixedMelody: { measures: 3, stepsPerQuarter: 2, notes: wild }, voiceRoles: { 0: 'cantus', 1: 'imitation', 2: 'imitation', 3: 'off', 4: 'off' } }), /keine echte Imitation/);
  // A melody that breaks off after one note has no subject: one note is nothing that others could take up.
  const broken = [{ pitch: 62, startStep: 0, durationSteps: 8 }, ...SUBJECTS[1].subject.map(note => ({ ...note, startStep: note.startStep + 12 }))];
  await assert.rejects(solveCounterpoint({ ...ave, fixedMelody: { measures: 6, stepsPerQuarter: 2, notes: broken }, voiceRoles: { 0: 'cantus', 1: 'imitation', 2: 'off', 3: 'off', 4: 'off' } }), /fünf Tönen ohne Pause/);
  // Species 5 alone never asks for imitation.
  const florid = await solveCounterpoint({ ...ave, voiceRoles: { 0: 'cantus', 1: 'sp5', 2: 'off', 3: 'off', 4: 'off' } });
  assert.ok(!florid.entryReport?.imitation && !florid.piece.plannedEntries, 'florid is florid');
}

console.log('PASS: points of imitation stand before the independent referee');
