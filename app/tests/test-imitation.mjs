/** Imitation and the rest within a voice: what counts as an answer, what the solver delivers, what edits leave of it. */
import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES, PRESET_SOGGETTI } from '../src/io/parsers.js';
import { exportMidiBytes, exportMusicXML } from '../src/io/musicxml.js';
import { importMusicXML } from '../src/io/musicxmlImport.js';
import { importMidi } from '../src/io/timedImport.js';
import { VOCAL_RANGES } from '../src/theory/constants.js';
import { buildKeyContext, diatonicPos } from '../src/theory/key.js';
import { replaceVoiceInPiece } from '../src/theory/score.js';
import { timeBounds } from '../src/theory/meter.js';
import { checkedResult, reviseScore, spliceBars } from '../src/theory/checkedScore.js';
import { continuationsOf, followsSubject, returnsOf, shapesOf, subjectOf } from '../src/theory/soggetto.js';
import { identifyAnswer, shapeEntries } from '../src/solver/imitation.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { validatePiece } from '../src/validator/validator.js';
import { makeMelodyInput, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { noteValues } from './note-values.mjs';

const major = buildKeyContext(0, 'major'), dorian = buildKeyContext(2, 'dorian');
const line = (pitches, length = 4) => pitches.map((pitch, i) => ({ pitch, startStep: i * length, durationSteps: length }));

// --- what counts as the beginning of a melody, and as an answer to it
{
  const { notes, merged } = subjectOf([...line([60, 60, 64, 62], 1), { pitch: 65, startStep: 5, durationSteps: 1 }]);
  assert.deepEqual([notes.map(({ pitch }) => pitch), merged], [[60, 64, 62], true], 'repeated tones count once, a rest ends it');
  const follow = (subject, keyCtx, free) => { const shapes = shapesOf(subjectOf(line(subject)), keyCtx, free); return pitches => followsSubject(line(pitches, 2), shapes, keyCtx); };

  const fux = [62, 65, 64, 62, 67, 65], answer = follow(fux, dorian);
  assert.deepEqual([[69, 72, 71, 69], [67, 71, 69, 67, 72], [57, 60, 59, 57, 62, 60]].map(pitches => answer(pitches).count), [4, 5, 6], 'on any degree, an octave away as well');
  assert.equal(answer([69, 72, 71, 72]).count, 3);
  assert.equal(answer([69, 66, 67, 69]).count, 1, 'contrary motion is no answer by itself');
  assert.deepEqual(['inverted', 'from'].map(key => follow(fux, dorian, true)([69, 65, 67, 69]).shape[key]), [true, 0], 'but a shape one may look for');

  // The fifth between the final and its dominant may be answered with a fourth, no other leap may.
  const fifth = follow([60, 67, 65, 64, 62], major);
  assert.deepEqual([fifth([67, 74, 72, 71, 69]).count, fifth([67, 72, 71, 69, 67]).count, fifth([67, 72, 71, 69, 67]).shape.tonal], [5, 5, true]);
  assert.equal(fifth([65, 70, 69, 67]).count, 1, 'only from the dominant');
  assert.equal(follow([62, 69, 67, 65], major)([69, 74, 72, 71]).count, 1);
}

// --- ways for the given line to sing on: in its scale, without a leap too wide, home by step
for (const { id, pitches, suggestedMode } of PRESET_CANTUS_FIRMI) {
  const keyCtx = buildKeyContext(pitches.at(-1) % 12, suggestedMode, { musicaFicta: true });
  for (const bars of [2, 3, 5, 8]) for (const way of continuationsOf(line(pitches), bars, keyCtx, VOCAL_RANGES[0]).slice(0, 3)) {
    const places = [pitches.at(-1), ...way].map(pitch => diatonicPos(pitch, keyCtx)), moves = places.slice(1).map((place, i) => place - places[i]);
    assert.equal(way.length, bars, id);
    assert.ok(way.at(-1) % 12 === keyCtx.root && Math.abs(moves.at(-1)) === 1 && moves.every(move => move && Math.abs(move) <= 4), `${id}: ${way}`);
  }
}

// A melody in mixed values goes on in its own rhythm: whole bars of it, never from the middle of a tone, closing as before.
const study = PRESET_MELODIES.find(({ id }) => id === 'florid_study'), florid = makeMelodyInput(parseMelodyDraft(study.text), false);
for (const bars of [2, 3, 4, 5, 6, 8]) {
  const { notes } = florid.fixedMelody, ways = returnsOf(notes, bars, { bar: 8, start: 0, end: 40 }, major, VOCAL_RANGES[0]);
  assert.ok(ways.length >= (bars > 2 ? 2 : 1), `${bars} bars`);
  for (const way of ways) {
    assert.equal(way.sources.length, bars);
    assert.deepEqual([way.notes[0].startStep, way.notes.reduce((sum, note) => sum + note.durationSteps, 0)], [40, bars * 8]);
    assert.deepEqual(way.notes.slice(-2).map(({ pitch, durationSteps }) => [pitch, durationSteps]), [[74, 8], [72, 8]]);
    assert.ok(way.sources[0] !== 1, 'bar 2 begins with a tied note');
  }
}

// --- the solver: whoever asks for imitation gets it, in every voice, clean and in the values that were chosen
const cf = PRESET_CANTUS_FIRMI.find(({ id }) => id === 'fux_d_dorian');
const ask = (voiceRoles, options) => solveCounterpoint({ cantusPitches: cf.pitches, mode: cf.suggestedMode, effort: 'fast', voiceRoles, ...options });
const lineIn = piece => piece.activeVoiceIds.find(id => ['cantus', 'melody'].includes(piece.voices[id].role));
const yellow = piece => validatePiece(piece, { dissonance: true }).violations.filter(({ severity }) => severity === 'yellow').map(({ code }) => code);
const results = {};
for (const [name, voiceRoles] of Object.entries({ iso: { 0: 'cantus', 1: 'iso' }, whole: { 0: 'cantus', 2: 'sp1' }, melange: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' }, tied: { 0: 'sp4', 2: 'cantus' }, florid: { 0: 'sp5', 3: 'cantus' } })) {
  const { piece, entryReport: { entries, added, missing }, validation, cantusTranspositionSemitones: by = 0 } = results[name] = await ask(voiceRoles, { imitation: true }), given = lineIn(piece);
  assert.equal(missing, undefined, name);
  assert.deepEqual(entries.map(({ voice }) => voice).sort(), piece.activeVoiceIds.filter(id => id !== given), `${name}: every voice answers`);
  assert.deepEqual([validation.redCount, yellow(piece), noteValues(piece).wrong], [0, [], []], name);
  const { notes } = piece.voices[given], { bar } = timeBounds(piece);
  assert.deepEqual(notes.slice(0, cf.pitches.length).map(({ pitch }) => pitch - by), cf.pitches, `${name}: the melody stays`);
  assert.equal(piece.measures, cf.pitches.length + added);
  for (const entry of entries) {
    assert.deepEqual(identifyAnswer(piece, entry.voice, entry.startStep), entry);
    assert.ok(entry.count >= 4 && entry.startStep > entry.sourceStep && entry.endStep <= (piece.measures - 1) * bar, name);
    if (['whole', 'iso'].includes(name)) assert.equal(piece.voices[entry.voice].notes[0].startStep, entry.startStep, 'silent until then');
  }
  assert.equal(new Set(entries.map(({ startStep }) => startStep)).size, entries.length, 'one after the other');
}

// The same with that melody, whose first tie would be red by §58 as long as it sings alone. Five bars have no room for three florid answers.
for (const voiceRoles of [{ 0: 'cantus', 1: 'sp5', 2: 'sp5', 3: 'sp5' }, { 0: 'sp3', 3: 'cantus' }, { 0: 'sp5', 3: 'cantus' }]) {
  const { piece, entryReport: { entries, added } } = await solveCounterpoint({ ...florid, voiceRoles, mode: study.suggestedMode, tonic: study.suggestedTonic, effort: 'fast', imitation: true }), name = JSON.stringify(voiceRoles);
  const { redCount, yellowCount } = validatePiece(piece, { dissonance: true }), sung = piece.voices[lineIn(piece)].notes, by = sung[0].pitch - florid.fixedMelody.notes[0].pitch;
  assert.equal(entries.length, piece.numVoices - 1, `${name}: every voice answers`);
  assert.deepEqual([redCount, yellowCount, noteValues(piece).wrong], [0, 0, []], name);
  assert.deepEqual(florid.fixedMelody.notes.map(({ pitch, startStep, durationSteps }) => [pitch + by, startStep, durationSteps]), sung.slice(0, florid.fixedMelody.notes.length).map(({ pitch, startStep, durationSteps }) => [pitch, startStep, durationSteps]));
  assert.equal(piece.measures, florid.fixedMelody.measures + added);
}

// The soggetti of the interface. The line may move by octaves to make room, but only where the user lets it.
for (const [i, { id, text, suggestedMode, suggestedTonic }] of PRESET_SOGGETTI.entries()) {
  const line = makeMelodyInput(parseMelodyDraft(text), true), first = line.fixedMelody.notes, autoTransposeCf = i > 0;
  const result = await solveCounterpoint({ ...line, voiceRoles: { 0: 'cantus', 1: 'sp2', 3: 'sp3' }, mode: suggestedMode, tonic: suggestedTonic, effort: 'fast', imitation: true, autoTransposeCf });
  const { piece, entryReport: { entries }, cantusTranspositionSemitones: by = 0 } = result, { redCount, yellowCount } = validatePiece(piece, { dissonance: true });
  assert.equal(entries.length, 2, `${id}: every voice answers`);
  assert.deepEqual([redCount, yellowCount, noteValues(piece).wrong], [0, 0, []], id);
  assert.deepEqual(piece.voices[lineIn(piece)].notes.slice(0, first.length).map(({ pitch, startStep, durationSteps }) => [pitch - by, startStep, durationSteps]), first.map(({ pitch, startStep, durationSteps }) => [pitch, startStep, durationSteps]), id);
  assert.ok(by % 12 === 0 && (autoTransposeCf || !by), id);
}

// --- §18: such a rest is allowed for the answer only, also after the score was edited
{
  const result = checkedResult(results.whole.piece), isRed = ({ piece }) => validatePiece(piece).violations.some(({ code }) => code === 'R17_RHYTHM');
  const [{ startStep }] = result.piece.plannedEntries, voices = id => result.piece.voices[id].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep: startStep * 2, durationSteps: durationSteps * 2 }));
  assert.ok(!isRed(result) && startStep > 0);
  assert.ok(isRed({ piece: { ...result.piece, plannedEntries: undefined } }));
  const finer = reviseScore(result, { stepsPerQuarter: 2, voices: Object.fromEntries(result.piece.activeVoiceIds.map(id => [id, { role: result.piece.voices[id].role, notes: voices(id) }])),
    harmonies: result.piece.harmonies.map(({ chord, startStep, endStep }) => ({ chord, startStep: startStep * 2, endStep: endStep * 2 })) });
  assert.equal(finer.piece.plannedEntries[0].startStep, 2 * startStep);
  assert.ok(!isRed(finer), 'on the finer grid of the editor as well');
  const longer = spliceBars(result, result.piece.measures, 0, 1);
  assert.equal(longer.piece.plannedEntries[0].startStep, startStep);
  const notes = result.piece.voices[2].notes, other = replaceVoiceInPiece(result.piece, 2, notes.map((note, i) => i === 1 ? { ...note, pitch: note.pitch + (notes[1].pitch > notes[0].pitch ? -5 : 5) } : note));
  assert.ok(isRed({ piece: other }), 'whoever no longer answers should have begun at once');
}

// --- one rest within a voice, by itself and before an answer
{
  const { piece, entryReport, validation } = await ask({ 0: 'sp3', 3: 'cantus' }, { allowInternalRests: true }), { rest } = entryReport, { bar } = timeBounds(piece);
  assert.deepEqual([entryReport.entries, rest.voice, piece.measures], [[], 0, cf.pitches.length]);
  assert.deepEqual([validation.redCount, yellow(piece)], [0, ['Y18_REST']]);
  assert.ok(rest.startStep >= bar && rest.endStep - rest.startStep <= bar && rest.endStep < (piece.measures - 2) * bar);
  const { atStep, notes } = piece.voices[0];
  assert.ok(atStep[rest.startStep - 1] && atStep[rest.endStep].isOnset && atStep.slice(rest.startStep, rest.endStep).every(sound => sound === null));
  const isRed = changed => validatePiece(changed).violations.some(({ code, severity }) => code === 'R17_RHYTHM' && severity === 'red');
  for (const plannedRest of [null, { ...rest, voice: 3 }, { ...rest, endStep: rest.endStep + 1 }]) assert.ok(isRed({ ...piece, plannedRest }));
  assert.ok(isRed(replaceVoiceInPiece(piece, 0, notes.slice(0, -1))));
  assert.equal(reviseScore(checkedResult(piece), {}).reference.redCount, 0);
  const sound = score => score.activeVoiceIds.map(id => score.voices[id].notes.map(({ pitch, startStep, durationSteps }) => [pitch, startStep / (score.stepsPerQuarter ?? 1), durationSteps / (score.stepsPerQuarter ?? 1)]));
  for (const file of [await importMusicXML(exportMusicXML(piece)), await importMusicXML(exportMusicXML(piece, 'piano')), importMidi(exportMidiBytes(piece))]) assert.deepEqual(sound(file.data.piece), sound(piece));

  const both = await ask({ 0: 'cantus', 1: 'sp2', 3: 'sp1' }, { imitation: true, allowInternalRests: true });
  assert.equal(both.entryReport.entries.length, 2);
  assert.deepEqual(yellow(both.piece), both.entryReport.rest ? ['Y18_REST'] : []);
  if (both.entryReport.rest) assert.ok(both.entryReport.entries.some(({ voice, startStep }) => voice === both.entryReport.rest.voice && startStep === both.entryReport.rest.endStep), 'the rest announces an answer');
}

// --- without the two options nothing of this happens
{
  const real = Date.now;
  const run = async options => { let tick = 0; try { Date.now = () => ++tick; return await ask({ 0: 'sp3', 3: 'cantus' }, options); } finally { Date.now = real; } };
  const ordinary = await run({}), plain = await run({ imitation: false, allowInternalRests: false }), pitches = ({ piece }) => piece.activeVoiceIds.map(id => piece.voices[id].notes.map(({ pitch, startStep }) => [pitch, startStep]));
  assert.equal(ordinary.entryReport, undefined);
  assert.deepEqual(pitches(plain), pitches(ordinary));
  assert.deepEqual(plain.validation.violations, ordinary.validation.violations);
  await assert.rejects(shapeEntries(ordinary, { imitation: true, shouldCancel: () => true }), /Abgebrochen/);
}
console.log('PASS: test-imitation.mjs (subject, answers, added bars, §18, rest, editor, MusicXML and MIDI)');
