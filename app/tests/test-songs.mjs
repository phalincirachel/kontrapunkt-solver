/** Songs with notes tied over the barline: the harmony belongs to the tone, not to the barline. */
import assert from 'node:assert/strict';
import { PRESET_MELODIES, parseTextMelody } from '../src/io/parsers.js';
import { exportMusicXML } from '../src/io/musicxml.js';
import { importMusicXML } from '../src/io/musicxmlImport.js';
import { createFixedMeasureWorkerContext, runFixedMeasureGroupTask } from '../src/solver/fixedMelody.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { isChoraleSong, notesHeldOverBars } from '../src/theory/phrase.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';
import { WorkerPool, attachHelperPort } from '../src/worker/solverPool.js';
import { songMetrics } from './song-metrics.mjs';

const BAR = 3;
const codes = (piece, options) => validatePiece(piece, options).violations.map(issue => issue.code);
const count = (list, code) => list.filter(entry => entry === code).length;

// Innsbruck in 3/4 moves against its bars; a hymn without ties does not.
{
  const melody = id => parseTextMelody(PRESET_MELODIES.find(preset => preset.id === id).text);
  const barsWithTie = song => notesHeldOverBars(song.notes, song.measures, BAR * song.stepsPerQuarter)
    .flatMap((note, bar) => note ? [bar] : []);
  assert.ok(barsWithTie(melody('innsbruck_ich_muss_dich_lassen')).length >= 8);
  assert.deepEqual(barsWithTie(melody('xmas_stille_nacht')), []);
}

assert.equal(isChoraleSong(true, ['sp2', 'iso', 'sp2']), true);
assert.equal(isChoraleSong(true, ['sp2']), false, 'a single companion is a counterpoint, not a chord part');
assert.equal(isChoraleSong(true, ['sp2', 'sp5']), false);
assert.equal(isChoraleSong(false, ['sp2', 'sp2']), false, 'a cantus in whole notes is no song');

const fixedMelody = parseTextMelody('3/4 | F4:H G4:Q | A4:Q C5:H~ | C5:Q Bb4:H~ | Bb4:Q A4:H | C5:H Bb4:Q | A4:Q G4:H | F4:H.');
const solve = (voiceRoles, options = {}) => solveCounterpoint({ fixedMelody, voiceRoles, mode: 'major', tonic: 5,
  harmonicRhythm: 'half-bars', effort: 'fast', autoTransposeCf: false, ...options });
const quarterOf = piece => piece.stepsPerQuarter ?? 1;
const barOf = (piece, step) => Math.floor(step / (BAR * quarterOf(piece)));
const crossing = piece => piece.harmonies.filter(h => barOf(piece, h.startStep) !== barOf(piece, h.endStep - 1));
const chords = piece => piece.harmonies.map(h => [h.chord.label, h.startStep / quarterOf(piece), h.endStep / quarterOf(piece)]);
const roles = piece => piece.activeVoiceIds.map(id => piece.voices[id].role);

const iso = await solve({ 0: 'melody', 1: 'iso', 2: 'iso', 3: 'iso' });
{
  const { piece, validation } = iso;
  const metrics = songMetrics(piece, validation);
  assert.equal(validation.redCount, 0);
  assert.equal(metrics.ties, 2);
  assert.equal(metrics.tieRestruck, 0, 'no second chord under a tied note without need');
  assert.ok(crossing(piece).length > 0, 'a chord lies over the barline together with the song');

  const restored = (await importMusicXML(exportMusicXML(piece))).data;
  assert.deepEqual(chords(restored.piece), chords(piece));
  assert.deepEqual(roles(restored.piece), roles(piece));
  assert.equal(restored.validation.redCount, 0);
}

// The browser spreads the search over helper workers. They must judge every bar like the main thread. `donor` keeps to the
// search for songs itself: what the writer brings afterwards depends on how many helpers write at the same time.
{
  const contexts = new Map();
  const handlers = {
    initFixedContext: init => { contexts.set(init.ctxId, createFixedMeasureWorkerContext(init)); return true; },
    evalFixedGroup: task => runFixedMeasureGroupTask(contexts.get(task.ctxId), task),
    clearFixedContext: ({ ctxId }) => contexts.delete(ctxId),
  };
  const channels = [new MessageChannel(), new MessageChannel()];
  for (const { port2 } of channels) attachHelperPort(port2, handlers);
  const workerPool = new WorkerPool(channels.map(channel => channel.port1));
  const notes = piece => piece.activeVoiceIds.map(id => piece.voices[id].notes.map(note => [note.pitch, note.startStep, note.durationSteps]));
  // Counted time: the search budgets must not depend on how busy the computer is.
  const realDateNow = Date.now;
  const timed = async (...args) => {
    let ticks = 0;
    Date.now = () => ticks++;
    return solve(...args);
  };
  try {
    for (const voices of [{ 0: 'melody', 1: 'sp2', 2: 'sp2', 3: 'sp2' }, { 0: 'melody', 1: 'sp5', 3: 'sp2' }]) {
      const [direct, shared] = [await timed(voices, { donor: true }), await timed(voices, { donor: true, workerPool })];
      assert.deepEqual(chords(shared.piece), chords(direct.piece));
      assert.deepEqual(notes(shared.piece), notes(direct.piece));
    }
  } finally {
    Date.now = realDateNow;
    for (const { port1, port2 } of channels) { port1.close(); port2.close(); }
  }
}

// The exceptions hold only where the song itself is tied, and only for chord parts.
{
  const plain = parseTextMelody('3/4 | F4:H G4:Q | A4:Q C5:H | C5:Q Bb4:H | Bb4:Q A4:H | C5:H Bb4:Q | A4:Q G4:H | F4:H.');
  const { piece } = iso;
  const step = crossing(piece)[0].startStep;
  const withMelody = (notes, role = 'iso') => buildPiece({ ...piece, voices: Object.fromEntries(piece.activeVoiceIds.map(id =>
    [id, id === 0 ? { role: 'melody', notes } : { role, notes: piece.voices[id].notes }])) });
  const found = (score, code) => validatePiece(score).violations.filter(issue => issue.code === code).length;
  assert.equal(found(withMelody(fixedMelody.notes), 'R57_CADENCE'), 0);
  assert.ok(found(withMelody(plain.notes), 'R57_CADENCE') > 0, `struck again at the barline, the chord from step ${step} may not cross it`);
}

// A florid setting is built on a plain foundation; tones that chord parts may hold there do not fit species 2.
{
  const { piece, validation } = await solve({ 0: 'melody', 1: 'sp5', 2: 'sp2', 3: 'sp2' });
  assert.equal(validation.redCount, 0);
  assert.ok([2, 3].every(id => piece.voices[id].notes.slice(0, -1).every(note => note.durationSteps === quarterOf(piece))));
}
console.log('PASS: songs with tied notes');
