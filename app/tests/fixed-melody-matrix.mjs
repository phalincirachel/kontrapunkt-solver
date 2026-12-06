import assert from 'node:assert/strict';
import { BENCHMARK_CANTUS_FIRMI, parseTextMelody } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { buildKeyContext, mod12 } from '../src/theory/key.js';
import { measureRhythm, rhythmKey } from '../src/theory/floridRhythm.js';
import { validatePiece } from '../src/validator/validator.js';

const modes = ['major', 'melodic_minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian'];
const ensembles = [
  { 0: 'melody', 3: 'sp1' },
  { 0: 'sp4', 2: 'melody', 3: 'sp1' },
  { 0: 'sp3', 1: 'melody', 2: 'sp2', 3: 'sp1' },
  { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'melody' },
  { 0: 'melody', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
];
const drafts = [
  [0, 0, 3], [1, 3, 1], [2, 4, 4],
  [3, 8, 6], [2, 14, 1], [1, 15, 1],
  [0, 16, 8], [1, 24, 8], [0, 32, 8],
];
const cases = [];

for (const [modeIndex, mode] of modes.entries()) {
  const { root } = BENCHMARK_CANTUS_FIRMI.find(cantus => cantus.mode === mode);
  const { baseScalePcs } = buildKeyContext(root, mode);
  const fixedMelody = { measures: 5, stepsPerQuarter: 2, notes: drafts.map(([degree, startStep, durationSteps]) => ({
    pitch: 60 + root + mod12(baseScalePcs[degree] - root), startStep, durationSteps,
  })) };
  for (const voiceRoles of ensembles) cases.push({ fixedMelody, voiceRoles, mode, tonic: root });
  const floridVoices = modeIndex % 2 === 0
    ? { 0: 'melody', 1: 'sp5', 2: 'sp5', 3: 'sp5' }
    : { 0: 'sp5', 1: 'sp5', 2: 'sp5', 3: 'melody' };
  cases.push({ fixedMelody, voiceRoles: floridVoices, mode, tonic: root, effort: 'standard' });
}

const floridMixed = parseTextMelody('C5:Q. D5:E E5:H~ | E5:Q D5:H. | F5:H A5:H | D5:W | C5:W');
cases.push({ fixedMelody: floridMixed, voiceRoles: { 0: 'melody', 3: 'sp5' }, mode: 'major', tonic: 0 });
cases.push({ fixedMelody: floridMixed, voiceRoles: { 0: 'melody', 1: 'sp5', 2: 'sp3', 3: 'sp1' }, mode: 'major', tonic: 0 });
const bassWithRests = parseTextMelody('R:H C3:H | F3:H R:Q A3:Q | D3:H F3:H | G3:W | C3:H R:H');
cases.push({ fixedMelody: bassWithRests, voiceRoles: { 0: 'sp4', 3: 'melody' }, mode: 'major', tonic: 0 });
cases.push({ fixedMelody: bassWithRests, voiceRoles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'melody' },
  mode: 'major', tonic: 0, effort: 'standard', autoTransposeCf: false });
cases.push({ fixedMelody: parseTextMelody('D4:W | F4:Q G4:E F4:E D4:H | E4:W | D4:W | G4:H. F4:E E4:E | F4:W | A4:W | G4:W | F4:W | E4:W | D4:W'),
  voiceRoles: { 0: 'sp3', 1: 'sp2', 2: 'melody', 3: 'sp1' }, mode: 'dorian', tonic: 2, effort: 'standard' });

const failures = [];
let yellowTotal = 0;
for (const [index, options] of cases.entries()) {
  const tag = `${options.mode} · ${Object.entries(options.voiceRoles).map(([id, role]) => `${id}=${role}`).join('/')}`;
  try {
    const result = await solveCounterpoint({ effort: 'fast', ...options });
    const { piece, validation } = result;
    const fixedId = piece.activeVoiceIds.find(id => piece.voices[id].role === 'melody');
    const actual = piece.voices[fixedId].notes.map(({ pitch, startStep, durationSteps }) => ({
      pitch: pitch - result.cantusTranspositionSemitones, startStep, durationSteps,
    }));
    assert.deepEqual(actual, options.fixedMelody.notes);
    assert.equal(piece.stepsPerQuarter, 2);
    assert.equal(piece.keyCtx.mode, options.mode);
    assert.equal(piece.keyCtx.root, mod12(options.tonic + result.cantusTranspositionSemitones));
    assert.ok(piece.harmonyAtStep.every(Boolean));
    assert.equal(validatePiece(piece).redCount, validation.solverRedCount);
    assert.deepEqual(validation.violations.filter(issue => issue.severity === 'red').map(issue => [issue.code, issue.location, issue.voices]), []);
    assert.notEqual(result.fallbackTier, 'best_effort');
    assert.ok(!validation.violations.some(issue => issue.code === 'Y21_SP5_RHYTHM' || issue.code === 'Y21_SP5_QUAVERS'));
    for (const id of piece.activeVoiceIds.filter(id => piece.voices[id].role === 'sp5')) {
      const rhythms = Array.from({ length: piece.measures - 2 }, (_, measure) => rhythmKey(measureRhythm(piece.voices[id], measure + 1, 2)));
      assert.ok(new Set(rhythms).size >= 2, 'Spezies 5 hat keinen rhythmischen Wechsel');
    }
    yellowTotal += validation.yellowCost;
    console.log(`PASS ${index + 1} · ${tag} · Rot 0 · Gelb ${validation.yellowCost} · ${result.elapsedMs} ms`);
  } catch (error) {
    failures.push(`${tag} · ${error.message}`);
    console.log(`FAIL ${index + 1} · ${failures.at(-1)}`);
  }
}

console.log(`VORGABEMELODIE: ${cases.length - failures.length}/${cases.length} ohne Rot · Gelb gesamt ${yellowTotal}`);
assert.deepEqual(failures, []);
