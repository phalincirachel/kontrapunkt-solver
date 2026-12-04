import './test-theory.mjs';
import './test-validator.mjs';
import assert from 'node:assert/strict';
import { solveCounterpoint } from '../src/solver/solver.js';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';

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
assert.equal(opening.measureOffset, 0);
assert.equal(opening.piece.measures, 1);
assert.ok(opening.piece.voices[0].notes.some(note => note.startStep === 2 && note.endStep === 4),
  'The first unfinished skeleton should preview the suspension preparation');
assert.ok(suspensionFrames.every(frame => frame.piece.measures <= 3), 'Preview frames should contain at most three bars');

console.log('PASS: run-all.mjs (Theory, Validator, and 4-Voice S/A/T/B Integration Tests all passed with 0 red violations!)');
