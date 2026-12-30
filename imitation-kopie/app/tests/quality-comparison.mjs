import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { buildKeyContext, analyzeInterval, mod12 } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from '../src/solver/musicality.js';

// Run from app/. Supply a saved report to compare both versions under the
// current validator and musicality rubric, including after a rubric fix.
const [solverApp = '.', output, suite = 'wide', referencePath, effort = 'fast'] = process.argv.slice(2);
const { solveCounterpoint } = await import(pathToFileURL(resolve(solverApp, 'src/solver/solver.js')).href);
const reference = referencePath ? JSON.parse(readFileSync(referencePath, 'utf8')) : null;
assert.ok(['wide', 'focused'].includes(suite), 'Unbekannte Testmatrix');
const parts = [
  { 0: 'sp3', 3: 'cantus' },
  { 0: 'cantus', 3: 'sp5' },
  { 0: 'sp4', 2: 'cantus' },
  { 0: 'sp3', 1: 'cantus', 3: 'sp1' },
  { 0: 'cantus', 1: 'sp2', 3: 'sp1' },
  { 0: 'sp2', 1: 'sp5', 2: 'cantus' },
  { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' },
  { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' },
  { 0: 'sp3', 1: 'sp4', 2: 'cantus', 3: 'sp1' },
  { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' },
  { 0: 'sp5', 1: 'cantus', 2: 'sp3', 3: 'sp1' },
  { 0: 'sp5', 1: 'sp4', 2: 'sp2', 3: 'cantus' },
];
const modes = [...new Set(BENCHMARK_CANTUS_FIRMI.map(cantus => cantus.mode))];
const cases = [];
for (const [modeIndex, mode] of modes.entries()) {
  const canti = BENCHMARK_CANTUS_FIRMI.filter(cantus => cantus.mode === mode);
  for (let root = 0; root < 12; root++) {
    if (suite === 'focused' && (root + modeIndex * 3) % 4 !== 0) continue;
    const cantus = canti[root % canti.length];
    const shift = mod12(root - cantus.root + 6) - 6;
    cases.push({
      id: `${mode}/${root}/${cantus.id}`, mode, tonic: root,
      cantusPitches: cantus.pitches.map(pitch => pitch + shift),
      voiceRoles: parts[(root + 3 * modeIndex) % parts.length],
    });
  }
}

function pack(piece) {
  return {
    measures: piece.measures, stepsPerQuarter: piece.stepsPerQuarter ?? 1,
    root: piece.keyCtx.root, mode: piece.keyCtx.mode,
    harmonies: piece.harmonies.map(harmony => [harmony.startStep, harmony.endStep, harmony.chord.id]),
    voices: Object.fromEntries(piece.activeVoiceIds.map(id => {
      const { role, notes } = piece.voices[id];
      return [id, { role, notes: notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })) }];
    })),
  };
}

function assess(score) {
  const keyCtx = buildKeyContext(score.root, score.mode);
  const harmonies = score.harmonies.map(([startStep, endStep, chordId]) => ({
    startStep, endStep, chord: keyCtx.chords.find(chord => chord.id === chordId),
  }));
  const piece = buildPiece({ ...score, keyCtx, harmonies });
  const validation = validatePiece(piece);
  const metrics = {
    red: validation.redCount, yellow: validation.yellowCost, yellowCount: validation.yellowCount, green: validation.greenCost,
    music: computeMusicalityPenalty(piece, validation), climaxes: 0, poorClimaxes: 0,
    triplets: 0, neighbors: 0, scalarArcs: 0, cadences: 0, lateLeadingTones: 0,
  };
  for (const id of piece.activeVoiceIds) {
    const { role, notes } = piece.voices[id];
    if (role === 'cantus' || !notes.length) continue;
    const highest = Math.max(...notes.map(note => note.pitch));
    const tops = notes.filter(note => note.pitch === highest);
    metrics.climaxes++;
    if (tops.length !== 1 || tops[0].startStep < 0.22 * piece.totalSteps
      || tops[0].startStep >= piece.totalSteps - 4 * score.stepsPerQuarter) metrics.poorClimaxes++;
    if (role !== 'sp3') continue;
    for (let i = 2; i < notes.length; i++) {
      const [a, b, c] = notes.slice(i - 2, i + 1);
      metrics.triplets++;
      const ab = analyzeInterval(a.pitch, b.pitch, keyCtx);
      const bc = analyzeInterval(b.pitch, c.pitch, keyCtx);
      if (c.pitch === a.pitch && ab.genericInterval === 2 && !ab.isAugOrDim) metrics.neighbors++;
      if (i < 3) continue;
      const prior = analyzeInterval(notes[i - 3].pitch, a.pitch, keyCtx);
      if ([prior, ab, bc].every(iv => iv.genericInterval === 2 && !iv.isAugOrDim
        && Math.sign(iv.semiSigned) === Math.sign(ab.semiSigned))) metrics.scalarArcs++;
    }
  }
  if (keyCtx.hasLeadingTone) {
    const final = piece.totalSteps - 4 * score.stepsPerQuarter;
    const fourthBeat = final - score.stepsPerQuarter;
    metrics.cadences++;
    if (piece.activeVoiceIds.some(id => {
      const sound = piece.voices[id].atStep[fourthBeat];
      const lastSound = piece.voices[id].atStep[final - 1];
      const resolution = piece.voices[id].atStep[final];
      return sound && lastSound?.pitch === sound.pitch && resolution
        && mod12(sound.pitch) === keyCtx.leadingTonePc && resolution.pitch === sound.pitch + 1;
    })) metrics.lateLeadingTones++;
  }
  return metrics;
}

const current = {};
const totals = { before: {}, after: {}, better: 0, tied: 0, worse: 0, redRegressions: [], yellowRegressions: [] };
function addMetrics(total, metrics) {
  for (const [metric, value] of Object.entries(metrics)) total[metric] = (total[metric] ?? 0) + value;
}

for (const { id, ...options } of cases) {
  const start = performance.now();
  const result = await solveCounterpoint({ ...options, effort });
  const elapsed = Math.round(performance.now() - start);
  const score = pack(result.piece);
  const after = assess(score);
  current[id] = { score, elapsed, tier: result.fallbackTier };
  addMetrics(totals.after, { ...after, elapsed });
  if (reference) {
    assert.ok(reference[id], `Referenzfall fehlt: ${id}`);
    const before = assess(reference[id].score);
    addMetrics(totals.before, { ...before, elapsed: reference[id].elapsed });
    const change = after.red - before.red || after.yellow - before.yellow
      || (after.green - before.green) * GREEN_COST_WEIGHT + after.music - before.music;
    totals[change < 0 ? 'better' : (change > 0 ? 'worse' : 'tied')]++;
    if (after.red > before.red) totals.redRegressions.push(id);
    if (after.yellow > before.yellow) totals.yellowRegressions.push(id);
    console.log(`${id} | Rot ${before.red}→${after.red} · Gelb ${before.yellow}→${after.yellow} · ${reference[id].elapsed}→${elapsed} ms`);
  } else {
    console.log(`${id} | Rot ${after.red} · Gelb ${after.yellow} · ${elapsed} ms`);
  }
}
if (output && output !== '-') writeFileSync(output, JSON.stringify(current));
console.log(JSON.stringify({ cases: cases.length, ...totals }));
if (reference) assert.deepEqual(totals.redRegressions, [], 'Zusätzliche rote Verstöße im Vergleich');
