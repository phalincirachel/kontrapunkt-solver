import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES } from '../src/io/parsers.js';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece, replaceVoiceInPiece } from '../src/theory/score.js';
import { canRefine, refineFinalists, refineScore, runRefineTask } from '../src/solver/refine.js';
import { runElaborateSkeletonTask, runFloridTask, runPolishTask, runSkeletonTask, solveCounterpoint } from '../src/solver/solver.js';
import { solveStructuralSkeletons } from '../src/solver/skeleton.js';
import { computeEntrySteps } from '../src/solver/entryPlan.js';
import { createFixedMeasureWorkerContext, runFixedMeasureGroupTask } from '../src/solver/fixedMelody.js';
import { validatePiece } from '../src/validator/validator.js';
import { WorkerPool, attachHelperPort } from '../src/worker/solverPool.js';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const line = (piece, id) => piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps]);
const findings = (piece, options) => validatePiece(piece, options).violations.map(f => [f.ruleId, f.step, f.voices, f.severity, f.cost, f.message]);
const judge = piece => validatePiece(piece, { dissonance: true });
const noWorse = (after, before) => after.redCount < before.redCount
  || (after.redCount === before.redCount && after.yellowCost <= before.yellowCost && after.yellowCount <= before.yellowCount);

// A clumsy setting: the inner voices leap about under a cantus that must stay as it is.
const keyCtx = buildKeyContext(2, 'dorian');
const chord = (deg, inversion = 0) => keyCtx.chords.find(c => c.rootDeg === deg && c.inversion === inversion && !c.isSeventh && !c.isMusicaFicta);
const wholes = pitches => pitches.map((pitch, i) => ({ pitch, startStep: 4 * i, durationSteps: 4 }));
const degrees = [0, 3, 0, 2, 3, 4, 0];
const clumsy = buildPiece({ keyCtx, measures: 7,
  harmonies: degrees.map((d, i) => ({ chord: chord(d), startStep: 4 * i, endStep: 4 * i + 4, source: 'solver' })),
  voices: { 0: { role: 'cantus', notes: wholes([74, 74, 77, 77, 74, 76, 74]) }, 1: { role: 'sp1', notes: wholes([69, 62, 69, 65, 67, 64, 69]) },
    3: { role: 'sp1', notes: wholes([50, 55, 50, 53, 55, 57, 50]) } } });

// --- Stage 4 never makes a score worse, leaves the cantus alone and reports what it returns
assert.equal(canRefine(clumsy), true);
{
  const before = judge(clumsy), untouched = line(clumsy, 0);
  const { piece, changed } = await refineScore(clumsy, { budgetMs: 400, seed: 7 });
  assert.equal(changed, true, 'something here can be improved');
  assert.ok(noWorse(judge(piece), before));
  assert.deepEqual(line(piece, 0), untouched);
  assert.deepEqual(line(clumsy, 0), untouched);

  const again = await refineScore(piece, { budgetMs: 150, seed: 8 });
  assert.ok(noWorse(judge(again.piece), judge(piece)));

  const wire = structuredClone(await runRefineTask({ piece: structuredClone(clumsy), budgetMs: 300, seed: 7 }));
  assert.deepEqual(Object.keys(wire.notes), ['1', '3'], 'only the companion voices travel');
  assert.equal(wire.chords.length, clumsy.harmonies.length);
}
{
  const pool = { size: 3, map: async (items, type, build) => {
    assert.equal(type, 'refineScore');
    const out = [];
    for (const [i, item] of items.entries()) out.push(await runRefineTask(structuredClone(build({ ...item }, i))));
    return out;
  } };
  const better = await refineFinalists(clumsy, [], { effort: 'fast', workerPool: pool });
  assert.ok(better && noWorse(judge(better), judge(clumsy)));
  assert.ok(better.harmonies.every(h => keyCtx.chords.includes(h.chord)), 'chords of this key again, not copies');
}
// --- Voices in the rhythm of the cantus: warnings remain here, and there is no search for other harmonies
{
  const contexts = new Map();
  const handlers = {
    refineScore: runRefineTask, polishScore: runPolishTask,
    initFixedContext: init => void contexts.set(init.ctxId, createFixedMeasureWorkerContext(init)),
    evalFixedGroup: task => runFixedMeasureGroupTask(contexts.get(task.ctxId), task),
    clearFixedContext: ({ ctxId }) => contexts.delete(ctxId),
  };
  const pool = { size: 3, broadcast: async (type, payload) => [handlers[type](payload)], map: async (items, type, build) => {
    const out = [];
    for (const [i, item] of items.entries()) out.push(await handlers[type](structuredClone(build(item, i))));
    return out;
  } };
  const { pitches, suggestedMode } = PRESET_CANTUS_FIRMI.find(cf => cf.id === 'fux_d_minor');
  const messages = new Set();
  const { validation } = await solveCounterpoint({ cantusPitches: pitches, mode: suggestedMode, effort: 'thorough', workerPool: pool,
    voiceRoles: { 0: 'cantus', 1: 'iso', 2: 'iso', 3: 'iso' }, onProgress: info => messages.add(info.message) });
  assert.equal(validation.redCount, 0);
  assert.ok(![...messages].some(text => text.includes('Andere Harmonien')));
}
// --- A check that may stop early says the same as a complete one: too dear or not
{
  const quick = { dissonance: true, includeStrictNotes: false, skipDetails: true, collectViolations: false };
  const cost = v => v.redCount * 10000 + v.yellowCost + v.greenCost;
  let stopped = 0, complete = 0;
  for (const id of [1, 3]) for (const n of clumsy.voices[id].notes) for (const step of [-4, -2, -1, 1, 2, 3]) {
    const notes = clumsy.voices[id].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps }));
    notes[n.index].pitch += step;
    for (const window of [{}, { fromStep: 8, scoreFromStep: 8, throughStep: 20 }]) {
      const all = cost(validatePiece(replaceVoiceInPiece(clumsy, id, notes), { ...quick, ...window }));
      for (const limit of [all - 1, all, all / 2, 20000]) {
        const fresh = replaceVoiceInPiece(clumsy, id, notes);
        const early = validatePiece(fresh, { ...quick, ...window, stopWhen: tally => cost(tally) > limit });
        assert.equal(Boolean(early.aborted), all > limit);
        if (early.aborted) stopped++; else { complete++; assert.equal(cost(early), all); }
        // What an interrupted check has seen is not mistaken for all there is.
        assert.equal(cost(validatePiece(fresh, { ...quick, ...window })), all);
      }
    }
  }
  assert.ok(stopped > 100 && complete > 100);
}
// Songs keep their own search.
assert.equal(canRefine(buildPiece({ ...clumsy, voices: { ...clumsy.voices, 0: { role: 'melody',
  notes: [74, 76, 77, 76, 74, 72, 74, 76, 77, 79, 77, 76, 74, 74].map((pitch, i) => ({ pitch, startStep: 2 * i, durationSteps: 2 })) } } })), false);

// --- The validator remembers unchanged voices and pairs. A score built from scratch must be judged the same.
{
  const fresh = piece => buildPiece({ keyCtx, measures: piece.measures, harmonies: piece.harmonies.map(h => ({ ...h })),
    voices: Object.fromEntries(piece.activeVoiceIds.map(id => [id, { role: piece.voices[id].role,
      notes: piece.voices[id].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })) }])) });
  let piece = clumsy;
  for (const [id, index, pitch] of [[1, 2, 65], [3, 3, 41], [1, 4, 71], [1, 2, 69], [3, 1, 43], [1, 1, 67]]) {
    piece = replaceVoiceInPiece(piece, id, piece.voices[id].notes.map((n, i) => ({ pitch: i === index ? pitch : n.pitch, startStep: n.startStep, durationSteps: n.durationSteps })));
    for (const options of [{}, { dissonance: true }]) assert.deepEqual(findings(piece, options), findings(fresh(piece), options));
  }
}

// --- A helper finds exactly the skeletons the main thread finds
{
  const { pitches, suggestedMode } = PRESET_CANTUS_FIRMI[0];
  const voiceRoles = { 0: 'cantus', 1: 'sp4', 3: 'sp1' };
  const key = buildKeyContext(2, suggestedMode, { musicaFicta: true });
  const task = { measures: pitches.length, voiceRoles, cantusPitches: pitches, cantusVoiceId: 0, entrySteps: computeEntrySteps(voiceRoles, '4/4'),
    maxSkeletons: 6, beamWidth: 90, tier: 'expanded' };
  const own = solveStructuralSkeletons({ ...task, keyCtx: key });
  const sent = structuredClone(runSkeletonTask({ ...task, vocalRanges: null, keySpec: { root: key.root, mode: key.mode, musicaFicta: true } }));
  assert.ok(own.length > 0);
  assert.deepEqual(sent.map(s => s.harmonies.map(h => h.chordId)), own.map(s => s.harmonies.map(h => h.chord.id)));
  assert.deepEqual(sent.map(s => [s.cost, s.fixedVoiceNotes, s.guideDownbeats]), own.map(s => [s.cost, s.fixedVoiceNotes, s.guideDownbeats]));
}

// --- Errands: one helper is away, the others share the rest
{
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const channels = Array.from({ length: 3 }, () => new MessageChannel());
  const served = [0, 0, 0];
  channels.forEach(({ port2 }, i) => attachHelperPort(port2, { async echo({ ms, value }) {
    served[i]++;
    await wait(ms);
    if (value === 'broken') throw new Error('broken');
    return value;
  }, async patient(_task, recalled) {
    for (let i = 0; i < 400; i++) {
      if (recalled()) throw new Error('recalled');
      await wait(5);
    }
    return 'never recalled';
  } }));
  const pool = new WorkerPool(channels.map(c => c.port1));
  let back = false;
  const errand = pool.run('echo', { ms: 300, value: 'errand' }).then(value => { back = true; return value; });
  assert.deepEqual(await pool.map([1, 2, 3, 4, 5], 'echo', value => ({ ms: 5, value })), [1, 2, 3, 4, 5]);
  assert.equal(back, false, 'nobody waits for the helper that is away');
  assert.equal(await errand, 'errand');
  assert.deepEqual(served.slice().sort(), [1, 2, 3]);
  const all = [1, 2, 3].map(value => pool.run('echo', { ms: 10, value }));
  assert.equal(pool.run('echo', { ms: 1, value: 4 }), null, 'nobody idle');
  assert.deepEqual(await pool.map([6, 7], 'echo', value => ({ ms: 1, value })), [6, 7]);
  assert.deepEqual(await Promise.all(all), [1, 2, 3]);
  await assert.rejects(pool.run('echo', { ms: 1, value: 'broken' }), /broken/);
  await wait(1);
  assert.deepEqual(await pool.map([8], 'echo', value => ({ ms: 1, value })), [8]);
  // A result nobody wants any more: the helper is told, stops and is free for the next task.
  const unwanted = pool.run('patient', {});
  unwanted.recall();
  await assert.rejects(unwanted, /recalled/);
  await wait(1);
  assert.equal(pool.errands.size, 0);
  const cancelled = [1, 2, 3].map(() => pool.run('patient', {}));
  cancelled.forEach(job => job.catch(() => {}));
  pool.clearPending();
  await wait(1);
  assert.deepEqual(await pool.map([1, 2, 3], 'echo', value => ({ ms: 1, value })), [1, 2, 3], 'free again after a cancelled run');
  for (const { port1, port2 } of channels) { port1.close(); port2.close(); }
}

// --- Species 5 with helpers: only where the first foundation leaves something to be desired are the others
// searched, all at once, and they survive the journey
for (const [cantusPitches, voiceRoles, further] of [
  [[62, 65, 64, 62, 65, 64, 62], { 0: 'sp5', 1: 'sp1', 3: 'cantus' }, 0],
  [[62, 69, 67, 65, 64, 62], { 0: 'sp5', 2: 'cantus', 3: 'sp4' }, 6], // three plans, each laid by the ordinary search and by the writer
]) {
  const channels = Array.from({ length: 6 }, () => new MessageChannel());
  const asked = [];
  const note = (type, run) => (task, recalled) => { asked.push(type); return run(task, recalled); };
  channels.forEach(({ port2 }) => attachHelperPort(port2, {
    searchSkeletons: note('skeletons', runSkeletonTask), elaborateSkeleton: note('elaborate', runElaborateSkeletonTask),
    polishScore: note('polish', runPolishTask), refineScore: note('refine', runRefineTask), searchFlorid: note('florid', runFloridTask),
  }));
  const workerPool = new WorkerPool(channels.map(c => c.port1));
  const { piece, validation } = await solveCounterpoint({ cantusPitches, mode: 'dorian', voiceRoles, effort: 'standard', workerPool });
  assert.equal(validation.redCount, 0);
  assert.equal(asked.filter(type => type === 'florid').length, further, 'one for each further foundation');
  assert.ok(piece.harmonies.every(h => piece.keyCtx.chords.includes(h.chord)), 'chords belong to the key of the score');
  assert.equal(workerPool.errands.size, 0, 'nobody is still away');
  for (const { port1, port2 } of channels) { port1.close(); port2.close(); }
}

// --- The whole way: a two-voice and a four-voice setting come out clean
for (const voiceRoles of [{ 0: 'sp2', 3: 'cantus' }, { 0: 'cantus', 1: 'sp1', 2: 'sp1', 3: 'sp1' }]) {
  const { piece, validation } = await solveCounterpoint({ cantusPitches: PRESET_CANTUS_FIRMI[0].pitches, mode: 'dorian', voiceRoles, effort: 'fast' });
  assert.equal(validation.redCount, 0);
  assert.equal(judge(piece).yellowCount, 0, JSON.stringify(voiceRoles));
}

// --- Two songs are not offered at the moment; their data stays
assert.deepEqual(PRESET_MELODIES.filter(p => p.disabled).map(p => p.id).sort(), ['innsbruck_ich_muss_dich_lassen', 'l_homme_arme']);

// --- index.html announces exactly the modules the page itself will load
{
  const reached = new Set();
  const visit = file => {
    if (reached.has(file)) return;
    reached.add(file);
    const code = fs.readFileSync(path.join(appRoot, file), 'utf8');
    for (const [, a, b] of code.matchAll(/^\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]|\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/gm)) {
      visit(path.posix.normalize(path.posix.join(path.posix.dirname(file), a ?? b)));
    }
  };
  visit('src/ui/main.js');
  const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const announced = [...html.matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(announced).size, announced.length);
  for (const file of announced) assert.ok(reached.has(file), `${file} is announced but never loaded`);
  const later = [...reached].filter(file => !announced.includes(file));
  assert.ok(!later.some(file => file.startsWith('src/ui/')), `missing: ${later}`);
}
console.log('PASS: second hearing, helpers and page start');
