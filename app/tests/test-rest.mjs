/** The rest within a voice: what the solver delivers, what §18 says to it, what edits and files leave of it. */
import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { exportMidiBytes, exportMusicXML } from '../src/io/musicxml.js';
import { importMusicXML } from '../src/io/musicxmlImport.js';
import { importMidi } from '../src/io/timedImport.js';
import { replaceVoiceInPiece } from '../src/theory/score.js';
import { timeBounds } from '../src/theory/meter.js';
import { checkedResult, reviseScore, spliceBars } from '../src/theory/checkedScore.js';
import { allowRest } from '../src/solver/rest.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { validatePiece } from '../src/validator/validator.js';

const cf = PRESET_CANTUS_FIRMI.find(({ id }) => id === 'fux_d_dorian');
const ask = (voiceRoles, options) => solveCounterpoint({ cantusPitches: cf.pitches, mode: cf.suggestedMode, effort: 'fast', voiceRoles, ...options });
const yellow = piece => validatePiece(piece, { dissonance: true }).violations.filter(({ severity }) => severity === 'yellow').map(({ code }) => code);

// --- one rest within a voice
{
  const { piece, entryReport, validation } = await ask({ 0: 'sp3', 3: 'cantus' }, { allowInternalRests: true }), { rest } = entryReport, { bar } = timeBounds(piece);
  assert.deepEqual([rest.voice, piece.measures], [0, cf.pitches.length]);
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
}

// --- without the option nothing of this happens
{
  const real = Date.now;
  const run = async options => { let tick = 0; try { Date.now = () => ++tick; return await ask({ 0: 'sp3', 3: 'cantus' }, options); } finally { Date.now = real; } };
  const ordinary = await run({}), plain = await run({ allowInternalRests: false }), pitches = ({ piece }) => piece.activeVoiceIds.map(id => piece.voices[id].notes.map(({ pitch, startStep }) => [pitch, startStep]));
  assert.equal(ordinary.entryReport, undefined);
  assert.deepEqual(pitches(plain), pitches(ordinary));
  await assert.rejects(allowRest(ordinary, { shouldCancel: () => true }), /Abgebrochen/);
}
console.log('PASS: test-rest.mjs (rest, §18, editor, MusicXML and MIDI)');
