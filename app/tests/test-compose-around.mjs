import assert from 'node:assert/strict';
import { composeAround } from '../src/solver/composeAround.js';
import { recompose, openBars } from '../src/solver/recompose.js';
import { buildPiece } from '../src/theory/score.js';
import { buildKeyContext } from '../src/theory/key.js';
import { inferHarmonies } from '../src/theory/checkedScore.js';
import { assertLocks, lockWindow } from '../src/theory/locks.js';
import { dissonanceFaults } from '../src/theory/dissonance.js';
import { validatePiece } from '../src/validator/validator.js';

const BAR = 8; // eighth grid, 4/4
const keyCtx = buildKeyContext(0, 'major', { musicaFicta: true });
/** [[pitch or null, eighths], ...] as a note list. */
const line = list => {
  let at = 0;
  return list.flatMap(([pitch, length]) => {
    const note = { pitch, startStep: at, durationSteps: length };
    at += length;
    return pitch == null ? [] : [note];
  });
};
const score = (voices, measures) => inferHarmonies(buildPiece({ measures, stepsPerQuarter: 2, keyCtx,
  voices: Object.fromEntries(Object.entries(voices).map(([id, [role, notes]]) => [id, { role, notes: line(notes) }])),
  harmonies: [] })).piece;
const kinds = piece => dissonanceFaults(piece).map(f => f.kind);

// Dissonance is judged on the sounding notes alone.
{
  const duet = upper => score({ 0: ['melody', upper], 3: ['sp5', [[48, 8], [48, 8]]] }, 2);
  assert.deepEqual(kinds(duet([[64, 2], [62, 2], [60, 4], [64, 8]])), [], 'a passing tone is in order');
  assert.deepEqual(kinds(duet([[67, 2], [62, 2], [64, 4], [64, 8]])), ['leap'], 'a leap into a second is not');
  assert.deepEqual(kinds(duet([[64, 2], [62, 6], [64, 8]])), ['loose'], 'a held dissonance is not passing');

  // 4-3 suspension: C is prepared, held over the new bass G, and resolves to B.
  const suspension = score({ 0: ['melody', [[67, 4], [72, 8], [71, 4]]], 3: ['sp5', [[48, 8], [55, 8]]] }, 2);
  assert.deepEqual(kinds(suspension), []);

  // Two sevenths in a row: the first is struck by both voices, the second moves on in parallel.
  const sevenths = score({ 0: ['melody', [[72, 8], [74, 4], [72, 4]]], 3: ['sp5', [[48, 8], [52, 4], [50, 4]]] }, 2);
  assert.deepEqual(kinds(sevenths), ['attack', 'parallel']);
  const issues = validatePiece(sevenths, { dissonance: true }).violations.map(v => v.code);
  assert.ok(issues.some(code => ['Y61_DISSONANCE', 'R67_VERT_DISS', 'Y46_DISS_MOTION', 'R06_NCT', 'Y67_NCT_CLASH'].includes(code)));
  // Fresh generation searches without the analyzer's extra rule.
  assert.ok(!validatePiece(sevenths).violations.some(v => v.code === 'Y61_DISSONANCE'));
}

// A second entry in the bass is locked; the other parts are composed around it.
{
  const theme = [[67, 4], [72, 4], [71, 2], [69, 2], [67, 4], [69, 4], [71, 4], [72, 8], [74, 4], [72, 4], [71, 8], [72, 8]];
  const piece = score({
    0: ['melody', theme],
    1: ['sp5', []],
    2: ['sp5', []],
    3: ['sp5', [[null, 16], [53, 4], [55, 4], [48, 4], [52, 4]]],
  }, 8);
  const locks = [lockWindow(piece, 3, 2 * BAR, 4 * BAR)];
  const given = JSON.stringify(piece);
  const results = await composeAround({ piece, locks, effort: 'fast' });
  assert.ok(results.length > 0);
  assert.equal(JSON.stringify(piece), given, 'the input is not modified');
  const best = results[0];
  assertLocks(piece, best, locks);
  assert.deepEqual(best.voices[0].notes.map(n => n.pitch), piece.voices[0].notes.map(n => n.pitch));
  assert.equal(openBars(best, locks), 0);
  assert.deepEqual(dissonanceFaults(best), [], 'every dissonance is passing or suspended');
  assert.ok(best.voices[1].notes.length > 4 && best.voices[2].notes.length > 4);
  for (let s = 0; s < best.totalSteps; s++) {
    const pitches = best.activeVoiceIds.map(id => best.voices[id].atStep[s]?.pitch).filter(p => p != null);
    // Alto and tenor may cross briefly (§50); the outer voices stay outside.
    assert.equal(Math.max(...pitches), pitches[0], 'nothing above the soprano at step ' + s);
    assert.equal(Math.min(...pitches), pitches.at(-1), 'nothing below the bass at step ' + s);
  }

  const frames = [];
  const chosen = await recompose({ piece, locks, effort: 'fast', onPreview: f => frames.push(f) });
  assert.ok(chosen, 'recomposing with a locked entry must yield a result');
  assertLocks(piece, chosen.piece, locks);
  assert.equal(openBars(chosen.piece, locks), 0);
  for (const { piece: shown } of frames) {
    assert.deepEqual(shown.voices[3].notes.filter(n => n.startStep >= 2 * BAR && n.startStep < 4 * BAR).map(n => n.pitch),
      [53, 55, 48, 52], 'every preview shows the locked entry');
  }
}

console.log('PASS: test-compose-around.mjs (dissonance treatment and composing around locked notes)');
