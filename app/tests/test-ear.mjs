// The ear (ear.js) and the rule exceptions behind it: what a Renaissance listener lets pass, and what stands out.
import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { dissonanceFaults } from '../src/theory/dissonance.js';
import { validatePiece } from '../src/validator/validator.js';
import { computeMusicalityPenalty } from '../src/solver/musicality.js';
import { EAR, earCost, listen, roughMoments } from '../src/solver/ear.js';
import { analyzeMusicalDiagnostics } from './quality-loop.mjs';

const keyCtx = buildKeyContext(0, 'major');
const chord = label => keyCtx.chords.find(c => c.label === label);

/** Bars of [pitch, quarters] lists per voice; one chord label per bar. */
function score(labels, voices) {
  return buildPiece({
    measures: labels.length, keyCtx, meter: '4/4',
    voices: Object.fromEntries(Object.entries(voices).map(([id, [role, notes]]) => {
      let at = 0;
      return [id, { role, notes: notes.map(([pitch, length]) => ({ pitch, startStep: (at += length) - length, durationSteps: length })) }];
    })),
    harmonies: labels.map((label, m) => ({ startStep: m * 4, endStep: m * 4 + 4, chord: chord(label) })),
  });
}
const frame = middle => score(['I', 'I', 'I'], {
  0: ['sp3', [[79, 4], ...middle.top, [79, 4]]],
  1: ['sp3', [[76, 4], ...middle.inner, [76, 4]]],
  3: ['sp1', [[48, 4], [middle.bass ?? 48, 4], [48, 4]]],
});
const kinds = piece => dissonanceFaults(piece, { labels: validatePiece(piece).nctMap }).map(f => f.kind);
const heard = piece => listen(piece, validatePiece(piece).nctMap);
const costOf = (piece, kind) => heard(piece).filter(m => m.kind === kind).reduce((sum, m) => sum + m.cost, 0);
const clusters = piece => validatePiece(piece).violations.filter(v => /cluster/.test(v.ruleId || '')).length;

// Two passing notes in parallel thirds are one motion (§67), not a cluster.
const thirds = frame({ top: [[79, 1], [77, 1], [76, 2]], inner: [[76, 1], [74, 1], [72, 2]] });
assert.deepEqual(kinds(thirds), []);
assert.equal(clusters(thirds), 0);
assert.equal(earCost(thirds, validatePiece(thirds).nctMap), 0, 'nothing in it stands out');
const slowThirds = score(['I', 'I', 'I'], {
  0: ['sp2', [[79, 4], [79, 2], [77, 2], [76, 4]]],
  1: ['sp2', [[76, 4], [76, 2], [74, 2], [72, 4]]],
  3: ['sp1', [[48, 4], [48, 4], [48, 4]]],
});
assert.equal(clusters(slowThirds), 0, 'nor on beat 3 in half notes');

// The inner voice leaping into a second at the same moment: on a light quarter each note is in order
// against the held bass, so it passes, though not unheard. In long notes on beat 3 it is a clash.
const lightly = frame({ top: [[79, 1], [77, 1], [76, 2]], inner: [[72, 1], [67, 1], [72, 2]] });
assert.deepEqual(kinds(lightly), []);
assert.ok(costOf(lightly, 'lightRub') > 0);
const clash = score(['I', 'I', 'I'], {
  0: ['sp2', [[79, 4], [79, 2], [77, 2], [76, 4]]],
  1: ['sp2', [[76, 4], [72, 2], [67, 2], [72, 4]]],
  3: ['sp1', [[48, 4], [48, 4], [48, 4]]],
});
assert.ok(kinds(clash).includes('attack'));
assert.ok(costOf(clash, 'attack') > 3 * costOf(lightly, 'lightRub'));
assert.ok(roughMoments(clash, validatePiece(clash).nctMap).length > 0, 'the search is told where to try again');

// A voice that only joins the tone the bass already holds adds no dissonance of its own.
const over = (bass, before) => score(['I', 'I', 'I'], {
  0: ['sp2', [[79, 4], [76, 2], [74, 2], [72, 4]]],
  1: ['sp2', [[76, 4], [before, 2], [60, 2], [64, 4]]],
  3: ['sp1', [[48, 4], [bass, 4], [48, 4]]],
});
const joins = over(48, 67), alone = over(45, 64);
assert.deepEqual(kinds(joins), []);
assert.ok(kinds(alone).includes('attack'), 'without the held tone the same second is a clash');

// A note that lies until the barline and moves only then is no suspension.
const lies = score(['I', 'I', 'I'], {
  0: ['sp2', [[79, 4], [79, 2], [74, 2], [76, 4]]],
  1: ['sp1', [[72, 4], [72, 4], [71, 4]]],
  3: ['sp1', [[48, 4], [57, 4], [48, 4]]],
});
assert.ok(kinds(lies).includes('leap'));

// Neighbours turn below; the upper one draws attention, the longer the more.
const turn = top => frame({ top, inner: [[64, 4]] });
const below = turn([[72, 1], [71, 1], [72, 2]]), above = turn([[72, 1], [74, 1], [72, 2]]);
assert.equal(costOf(below, 'turn'), 0);
assert.ok(costOf(above, 'turn') > 0);

// Gaps in a chord: the third hurts most, then the root, last the fifth (§58).
const gap = (label, top, inner, bass) => validatePiece(score(['I', label, 'V', 'I'], {
  0: ['sp1', [[76, 4], [top, 4], [71, 4], [72, 4]]],
  1: ['sp1', [[67, 4], [inner, 4], [67, 4], [64, 4]]],
  3: ['sp1', [[48, 4], [bass, 4], [43, 4], [48, 4]]],
})).violations.filter(v => /58/.test(v.sec ?? v.code) && v.step === 4);
const noThird = gap('vi', 69, 64, 57), noRoot = gap('vi6', 76, 64, 48), noFifth = gap('vi', 72, 69, 57);
assert.equal(noThird[0]?.severity, 'yellow');
assert.equal(noRoot[0]?.ruleId, 'G58_FULL_TRIAD.root');
assert.equal(noFifth[0]?.ruleId, 'G58_FULL_TRIAD.fifth');
assert.ok(noThird[0].cost > noRoot[0].cost && noRoot[0].cost > noFifth[0].cost);

// The same order inside the bar, where §58 is silent: an open sound costs more than a lean one, and more the longer it lasts.
const inside = (top, inner) => frame({ top, inner });
const openHalf = inside([[76, 2], [79, 2]], [[67, 2], [72, 2]]), openQuarter = inside([[76, 3], [79, 1]], [[67, 3], [72, 1]]);
assert.ok(costOf(openHalf, 'open') > costOf(openQuarter, 'open') && costOf(openQuarter, 'open') > 0);
assert.ok(EAR.open > EAR.lean);
// The upper note ends after one quarter. No other attack marks the rest.
const fadeAfter = length => score(['I','I','I'],{
  0:['sp3',[[76,4],[79,length]]],1:['sp2',[[67,4],[72,4],[67,4]]],3:['sp1',[[48,4],[48,4],[48,4]]],
});
const fades = fadeAfter(1), holds = fadeAfter(4);
assert.ok(costOf(fades,'open') > 0);
assert.ok(Math.abs(costOf(fades,'open')*4-costOf(holds,'open'))<1e-8);

// Two voices have no texture to fill, and songs keep their own weights.
const duet = score(['I', 'I', 'I'], { 0: ['sp2', [[79, 4], [76, 2], [79, 2], [76, 4]]], 3: ['sp1', [[48, 4], [48, 4], [48, 4]]] });
assert.equal(costOf(duet, 'open'), 0);
assert.equal(analyzeMusicalDiagnostics(duet).onsetAsynchronyPct,null);
const rhythm = inner => score(['I','I','I','I'],{
  0:['sp3',[[76,4],[76,2],[77,2],[76,4],[76,4]]],
  1:['sp2',inner],3:['cantus',[[48,4],[48,4],[48,4],[48,4]]],
});
assert.equal(analyzeMusicalDiagnostics(rhythm([[67,4],[67,2],[69,2],[67,4],[67,4]])).onsetAsynchronyPct,0);
assert.equal(analyzeMusicalDiagnostics(rhythm([[67,4],[67,4],[67,4],[67,4]])).onsetAsynchronyPct,1);
assert.equal(analyzeMusicalDiagnostics(rhythm([[67,4]])).onsetAsynchronyPct,null);
assert.ok(Number.isFinite(computeMusicalityPenalty(clash, validatePiece(clash))));

console.log('PASS: test-ear.mjs (agreeing passing notes, joined tones, lying notes, neighbours, graded chord gaps)');
