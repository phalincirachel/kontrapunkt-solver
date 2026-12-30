import assert from 'node:assert/strict';
import { BENCHMARK_CANTUS_FIRMI, PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { measureRhythm, rhythmKey } from '../src/theory/floridRhythm.js';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';

const cantusFirmi = [
  ...PRESET_CANTUS_FIRMI.map(cantus => ({ ...cantus, mode: cantus.suggestedMode, root: 'auto' })),
  ...BENCHMARK_CANTUS_FIRMI.filter(cantus => ['lydian', 'aeolian'].includes(cantus.mode)),
];
const ensembles = [
  ['CF Bass · SP5 Sopran', ENSEMBLE_PRESETS.find(preset => preset.id === '2v_sp5').roles],
  ['CF Sopran · SP5 Bass', { 0: 'cantus', 3: 'sp5' }],
  ['CF Alt · SP5 Tenor · SP1 Bass', { 1: 'cantus', 2: 'sp5', 3: 'sp1' }],
  ['CF Tenor · SP2 Sopran · SP5 Alt', { 0: 'sp2', 1: 'sp5', 2: 'cantus' }],
  ['CF Alt · SP3 und SP1 · SP5 Tenor', { 0: 'sp3', 1: 'cantus', 2: 'sp5', 3: 'sp1' }],
  ['CF Sopran · SP5 Alt · SP3 und SP4', { 0: 'cantus', 1: 'sp5', 2: 'sp3', 3: 'sp4' }],
  ['CF Bass · SP4 Alt · zweimal SP5', { 0: 'sp5', 1: 'sp4', 2: 'sp5', 3: 'cantus' }],
  ['CF Tenor · dreimal SP5', { 0: 'sp5', 1: 'sp5', 2: 'cantus', 3: 'sp5' }],
];

const [part = 'all', effort = 'fast'] = process.argv.slice(2);
assert.ok(['all', 'upper', 'lower'].includes(part));
const selectedCantus = part === 'all' ? cantusFirmi : (part === 'upper' ? cantusFirmi.slice(0, 5) : cantusFirmi.slice(5));
const failures = [];
const rhythmTotals = { eighthPairs: 0, dottedHalves: 0, suspensions: 0 };

for (const cantus of selectedCantus) {
  for (const [label, roles] of ensembles) {
    const tag = `${cantus.id} (${cantus.mode}) · ${label}`;
    try {
      const { piece, validation, fallbackTier, elapsedMs, cantusTranspositionSemitones } = await solveCounterpoint({
        cantusPitches: cantus.pitches, voiceRoles: roles, mode: cantus.mode, tonic: cantus.root, effort,
      });
      assert.equal(piece.stepsPerQuarter, 2, 'Achtelraster fehlt');
      assert.equal(piece.totalSteps, cantus.pitches.length * 8);
      assert.deepEqual(piece.activeVoiceIds, Object.keys(roles).map(Number).filter(id => roles[id] !== 'off'));
      for (const id of piece.activeVoiceIds) {
        const track = piece.voices[id];
        assert.equal(track.role, roles[id]);
        if (roles[id] === 'cantus') {
          assert.deepEqual(track.notes.map(note => note.pitch - cantusTranspositionSemitones), cantus.pitches);
          assert.ok(track.notes.every(({ startStep, durationSteps }) => startStep % 8 === 0 && durationSteps === 8));
        }
        if (roles[id] !== 'sp5') continue;
        const rhythms = Array.from({ length: piece.measures - 2 }, (_, measure) => measureRhythm(track, measure + 1, 2));
        const sounding = rhythms.filter(rhythm => rhythm.lengths.length > 0 && rhythm.rest === 0);
        assert.ok(new Set(sounding.map(rhythmKey)).size >= 2, `Stimme ${id} hat keinen rhythmischen Wechsel`);
        rhythmTotals.eighthPairs += sounding.filter(rhythm => rhythm.lengths.includes(1)).length;
        rhythmTotals.dottedHalves += sounding.filter(rhythm => rhythm.lengths.includes(6)).length;
        rhythmTotals.suspensions += validation.nctMap.get(id).filter(note => note.type === 'suspension').length;
      }
      const errors = validation.violations.filter(issue => issue.severity === 'red'
        || ['Y21_SP5_RHYTHM', 'Y21_SP5_QUAVERS'].includes(issue.code));
      assert.deepEqual(errors.map(issue => [issue.code, issue.location, issue.voices]), []);
      assert.notEqual(fallbackTier, 'best_effort');
      console.log(`PASS | ${tag} | Rot 0 · Gelb ${validation.yellowCount} · ${elapsedMs} ms`);
    } catch (error) {
      failures.push(`${tag}: ${error.message}`);
      console.log(`FAIL | ${failures.at(-1)}`);
    }
  }
}

for (const [metric, count] of Object.entries(rhythmTotals)) {
  assert.ok(count > 0, `Matrix hat ${metric} nicht erzeugt`);
}
const total = selectedCantus.length * ensembles.length;
console.log(`SPEZIES 5: ${total - failures.length}/${total} · ${JSON.stringify(rhythmTotals)}`);
assert.deepEqual(failures, []);
