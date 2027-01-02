import assert from 'node:assert/strict';
import { solveCounterpoint } from '../src/solver/solver.js';
import { solveSpeciesFive } from '../src/solver/speciesFive.js';
import { canDelaySp3Opening, computeEntrySteps } from '../src/solver/entryPlan.js';
import { generateVoiceMeasureFigures } from '../src/solver/figures.js';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { buildKeyContext, mod12 } from '../src/theory/key.js';

// One file after the other: static imports would interleave the tests, and their time budgets with them.
for (const file of [
  'test-theory.mjs',
  'test-checker.mjs',
  'test-repair.mjs',
  'test-recompose.mjs',
  'test-compose-below.mjs',
  'test-compose-around.mjs',
  'test-validator.mjs',
  'test-rule-text.mjs',
  'test-rule-help.mjs',
  'test-ear.mjs',
  'test-variants.mjs',
  'test-rest.mjs',
  'test-imitation.mjs',
  'test-fixed-melody.mjs',
  'test-songs.mjs',
  'test-song-species.mjs',
  'test-note-values.mjs',
  'test-writer.mjs',
  'test-melody-draft.mjs',
  'test-tasks-1-5.mjs',
  'test-tasks-6-8.mjs',
  'test-tasks-9-13.mjs',
  'test-improvements.mjs',
  'test-pickup-iso-2v.mjs',
  'test-refine.mjs',
  'test-legal.mjs',
]) await import(`./${file}`);

// Both §18 openings must reach the same next downbeat, with no collision
// when another moving voice already has the late entry.
{
  const keyCtx = buildKeyContext(0, 'major');
  const chord = keyCtx.chords.find(chord => chord.label === 'I');
  const nextChord = keyCtx.chords.find(chord => chord.label === 'V');
  const entrySteps = computeEntrySteps({ 0: 'sp3', 2: 'sp2', 3: 'cantus' });
  const options = {
    vId: 0, m: 0, measures: 4, role: 'sp3', chord, nextChord, pStart: null, pNext: 71,
    keyCtx, entryStep: entrySteps[0],
  };
  const figures = generateVoiceMeasureFigures({ ...options, allowLateSp3Entry: canDelaySp3Opening(entrySteps, 0) });
  assert.deepEqual([...new Set(figures.map(figure => figure.spans[0].startStep))].sort(), [1, 3]);
  const withOtherSp3 = computeEntrySteps({ 0: 'sp3', 2: 'sp3', 3: 'cantus' });
  assert.equal(canDelaySp3Opening(withOtherSp3, 0), false);
  for (const figure of figures) {
    for (let beat = 0; beat < 4; beat++) {
      assert.equal(Boolean(figure.onsetMask & (1 << beat)), figure.spans.some(span => span.startStep === beat));
      const pitch = figure.pitchesByBeat[beat];
      assert.equal(Boolean(figure.ctMask & (1 << beat)), pitch !== null && chord.pcsSet.has(mod12(pitch)));
    }
  }
}

// Quick end-to-end integration test across S, A, T, B Cantus Firmus placements & Species 1-4
const cf = PRESET_CANTUS_FIRMI[0].pitches;
const quickConfigs = [
  { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
  { 0: 'sp4', 1: 'cantus', 2: 'sp2', 3: 'sp1' },
  { 0: 'sp2', 1: 'sp4', 2: 'cantus', 3: 'sp1' },
  { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' },
];

const suspensionFrames = [];
for (const roles of quickConfigs) {
  const res = await solveCounterpoint({
    cantusPitches: cf,
    voiceRoles: roles,
    mode: 'dorian',
    effort: 'fast',
    onPreview: roles[0] === 'sp4' ? frame => suspensionFrames.push(structuredClone(frame)) : null,
  });
  assert.equal(res.validation.redCount, 0, `Expected 0 red violations for ${JSON.stringify(roles)}`);
}

const opening = suspensionFrames[0];
assert.equal(opening.phase, 'skeleton');
assert.deepEqual(opening.focus, [0, 0]);
assert.equal(opening.piece.voices[0].availableMeasures, 1);
assert.ok(opening.piece.voices[0].notes.some(note => note.startStep === 2 && note.endStep === 4),
  'The first unfinished skeleton should preview the suspension preparation');
for (const { piece } of suspensionFrames) {
  assert.equal(piece.measures, cf.length, 'Every preview should contain the entire score');
  const { notes } = piece.voices[1];
  assert.equal(notes.length, cf.length, 'Every preview should contain the whole cantus');
  const shift = notes[0].pitch - cf[0];
  assert.deepEqual(notes.map(note => note.pitch), cf.map(pitch => pitch + shift));
}

const mixedSettings = { cantusPitches: cf, mode: 'dorian', effort: 'fast' };
const foundation = await solveCounterpoint({ ...mixedSettings, voiceRoles: { 0: 'sp2', 2: 'sp1', 3: 'cantus' } });
const mixedFrames = [];
const mixed = await solveSpeciesFive({
  ...mixedSettings,
  voiceRoles: { 0: 'sp5', 2: 'sp1', 3: 'cantus' },
  onPreview: frame => mixedFrames.push(frame),
}, async () => foundation);
assert.equal(mixed.validation.redCount, 0, 'Expected a clean SP5/SP1/CF score');
assert.equal(mixed.piece.stepsPerQuarter, 2);
assert.ok(mixedFrames.length > 0);
assert.ok(mixedFrames.every(({ piece }) => piece.stepsPerQuarter === 2 && piece.voices[3].notes.length === cf.length));
for (const id of [2, 3]) {
  const expected = foundation.piece.voices[id].notes.map(n => [n.pitch, n.startStep * 2, n.durationSteps * 2]);
  const actual = mixed.piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps]);
  assert.deepEqual(actual, expected, 'The florid search must preserve the fixed accompaniment');
}

console.log('PASS: run-all.mjs (theory, rules and S/A/T/B integration for Species 1–5)');
