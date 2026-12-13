// Run from app/. Each JSON line is a complete pair. Resume by reusing the same output file.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';
import { MODES, VOICE_IDS, VOCAL_RANGES, buildVocalRange } from '../src/theory/constants.js';
import { measureRhythm, rhythmKey } from '../src/theory/floridRhythm.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { validatePiece } from '../src/validator/validator.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from '../src/solver/musicality.js';

const modes = Object.keys(MODES);
const meters = ['4/4', '3/4'];
const phrases = [
  [[0,2,1,0],[0,3,1,0]],
  [[0,1,2,1,0],[0,3,2,1,0]],
  [[0,2,3,2,1,0],[0,1,3,2,1,0]],
  [[0,1,2,3,2,1,0],[0,2,1,3,2,1,0]],
  [[0,1,2,4,3,2,1,0],[0,2,3,4,3,2,1,0]],
];
const pitches = (degrees, mode, root) => degrees.map(d => 60 + root + MODES[mode].intervals[d]);
const core = [];
for (const mode of modes) for (const meter of meters) for (let theme = 0; theme < 2; theme++) {
  for (const { id, roles } of ENSEMBLE_PRESETS) {
    const n = core.length;
    const tonic = (n + Math.floor(n / 12) * 5) % 12;
    const cantusPitches = pitches(phrases[(n + Math.floor(n / 12)) % 5][theme], mode, tonic);
    core.push({ id: 'core-' + n + '-' + id, input: { meter, mode, tonic, voiceRoles: roles, cantusPitches } });
  }
}
const pilot = meters.flatMap((meter, k) => ENSEMBLE_PRESETS.map(({id,roles}) => ({
  id: 'pilot-' + k + '-' + id, input: { meter, mode: k ? 'dorian' : 'major', tonic: k * 2,
    voiceRoles: roles, cantusPitches: k ? [62,65,64,67,65,64,62] : [60,62,64,65,64,62,60] },
})));
// A seeded shuffle avoids coupling species to voice count or cantus position.
let seed = 193;
const random = limit => {
  seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2**32) * limit);
};
const used = new Set(ENSEMBLE_PRESETS.map(e=>VOICE_IDS.map(id=>e.roles[id]).join()));
const extra = Array.from({length: 96}, (_, n) => {
  const meter = meters[n % 2], mode = modes[n % 7], tonic = (n * 7) % 12;
  const cf = n % 5;
  let voiceRoles, key;
  do {
    voiceRoles = { [VOICE_IDS[cf]]: 'cantus' };
    const pool = VOICE_IDS.filter(id=>id!==VOICE_IDS[cf]);
    const count = 1 + (Math.floor(n / 5) % 4);
    for (let j = 0; j < count; j++) voiceRoles[pool.splice(random(pool.length),1)[0]] = 'sp' + (1 + random(5));
    key = VOICE_IDS.map(id=>voiceRoles[id] || 'off').join();
  } while (used.has(key));
  used.add(key);
  const input = { meter, mode, tonic, voiceRoles };
  const line = pitches(n < 5 ? [0,1,0] : phrases[n % 5][n % 2], mode, tonic);
  if (n % 3 === 1) input.vocalRanges = Object.fromEntries(VOICE_IDS.map(id => {
    const r = VOCAL_RANGES[id];
    return [id, buildVocalRange(r.min + 2, r.max - 2, r.name)];
  }));
  if (n < 48) input.cantusPitches = line;
  else {
    const bar = Number(meter[0]) * 2;
    const pickupSteps = n >= 72 ? 1 + (n % (bar - 1)) : 0;
    const notes = line.map((pitch, m) => ({ pitch, startStep: m * bar, durationSteps: bar }));
    if (pickupSteps) Object.assign(notes[0], {startStep: bar - pickupSteps, durationSteps: pickupSteps});
    notes[1].durationSteps -= 2;
    notes.splice(2, 0, {pitch: line[0], startStep: 2 * bar - 2, durationSteps: 2});
    input.fixedMelody = { notes, meter, measures: line.length, stepsPerQuarter: 2, pickupSteps };
    input.harmonicRhythm = n % 4 < 2 ? 'strict' : 'half-bars';
  }
  return { id: 'extra-' + n, input };
});
const all = core.concat(extra);
assert.equal(core.length, 336);
assert.equal(all.length, 432);
for (const {input} of [...all, ...pilot]) {
  const length = input.cantusPitches?.length ?? input.fixedMelody.measures;
  assert.ok(length >= 3 && length <= 8);
}
const groups = {
  smoke: [pilot[8], pilot[7], extra[0], extra[5], extra[48], extra[80]],
  pilot, core, extra, all, training: all.filter((_, i) => i % 9 !== 7), holdout: all.filter((_, i) => i % 9 === 7),
};
const [group = 'smoke', limit = '6', clock = 'real', output = '.checks/' + group + '-' + clock + '.jsonl', repetitions = '1'] = process.argv.slice(2);
assert.ok(Object.hasOwn(groups, group) && ['real','fixed'].includes(clock));
assert.ok(Number.isInteger(+limit) && +limit >= 0 && Number.isInteger(+repetitions) && +repetitions > 0);
const rows = existsSync(output) ? readFileSync(output,'utf8').trim().split(/\r?\n/).filter(Boolean).map(s => JSON.parse(s)) : [];
const cases = groups[group];
assert.ok(rows.every(row => row.clock === clock && cases.some(c => c.id === row.id && JSON.stringify(c.input) === JSON.stringify(row.input))));
const pending = Array.from({length:+repetitions}, (_, repeat) => cases.map((c,i) => ({ ...c, repeat, reverse: (repeat + i) % 2 })))
  .flat().filter(c => !rows.some(row => row.id === c.id && row.repeat === c.repeat)).slice(0,+limit);
const coverage = list => Object.fromEntries(Object.entries({
  mode: x=>x.mode, meter:x=>x.meter, tonic:x=>x.tonic, bars:x=>x.cantusPitches?.length ?? x.fixedMelody.measures,
  roles:x=>VOICE_IDS.map(id=>x.voiceRoles[id] || 'off').join('/'), cf:x=>VOICE_IDS.find(id=>x.voiceRoles[id]==='cantus'),
  rhythm:x=>x.harmonicRhythm || 'cantus', pickup:x=>x.fixedMelody?.pickupSteps || 0,
}).map(([name, get])=>[name, new Set(list.map(c=>get(c.input))).size]));
console.log({catalog:cases.length, coverage:coverage(cases), pending:pending.length, clock});

async function run(input, effort) {
  const now = Date.now;
  let ticks = 0;
  if (clock === 'fixed') Date.now = () => ticks++;
  try {
    const start = performance.now(), phases = [];
    let firstCleanMs = null;
    const r = await solveCounterpoint({ ...input, effort,
      onProgress: ({phase}) => {
        if (phase !== phases.at(-1)?.[0]) phases.push([phase, Math.round(performance.now()-start)]);
      },
      onCandidate: validation => {
        if (!validation.redCount) firstCleanMs ??= Math.round(performance.now()-start);
      },
    });
    const ms = Math.round(performance.now()-start);
    const p = r.piece, q = p.stepsPerQuarter ?? 1;
    const v = validatePiece(p), music = computeMusicalityPenalty(p, v);
    const score = [v.redCount, v.yellowCost, GREEN_COST_WEIGHT * v.greenCost + music];
    const notes = Object.fromEntries(p.activeVoiceIds.map(id=>[id,p.voices[id].notes.map(n=>[n.pitch,n.startStep/q,n.durationSteps/q])]));
    const chords = p.harmonies.map(h=>[h.chord.label,h.startStep/q,h.endStep/q]);
    const cf = p.activeVoiceIds.find(id=>input.voiceRoles[id]==='cantus');
    const shift = r.cantusTranspositionSemitones;
    const expected = input.fixedMelody?.notes.map(n=>[n.pitch+shift,n.startStep/2,n.durationSteps/2])
      ?? input.cantusPitches.map((pitch,i)=>[pitch+shift,i*Number(input.meter[0]),Number(input.meter[0])]);
    const sp5 = p.activeVoiceIds.filter(id=>p.voices[id].role==='sp5');
    const rhythms = sp5.map(id=>new Set(Array.from({length:p.measures},(_,i)=>rhythmKey(measureRhythm(p.voices[id],i,q,p.meter)))).size);
    return { ms, phases, firstCleanMs: firstCleanMs ?? (!v.redCount ? ms : null), score, music, green:v.greenCost, notes, chords, shift,
      tier:r.fallbackTier, inputPreserved: JSON.stringify(notes[cf])===JSON.stringify(expected), rhythms,
      rhythmWarnings:v.violations.filter(x=>x.code.includes('SP5')).length,
      otherIssues:v.violations.filter(x=>!x.voices.some(id=>sp5.includes(id))).length,
      extraHarmonies:v.styleExceptions?.length || 0, issues:v.violations.map(x=>[x.code,x.step,x.voices]) };
  } catch (e) { return {error:e.message}; }
  finally { Date.now = now; }
}
if (pending.length) {
  mkdirSync(dirname(output),{recursive:true});
  for (const effort of ['thorough','deep']) await run(pilot[8].input,effort);
}
for (const item of pending) {
  const row = {...item,clock};
  for (const effort of item.reverse ? ['deep','thorough'] : ['thorough','deep']) row[effort] = await run(item.input, effort);
  const a = row.thorough, b = row.deep;
  if (a.error || b.error) row.verdict = 'error';
  else {
    const diff = b.score[0]-a.score[0] || b.score[1]-a.score[1] || b.score[2]-a.score[2];
    row.verdict = diff < 0 ? 'win' : diff > 0 ? 'loss' : JSON.stringify([a.notes,a.chords])===JSON.stringify([b.notes,b.chords]) ? 'same' : 'tie';
  }
  appendFileSync(output, JSON.stringify(row)+'\n');
  rows.push(row);
  console.log(item.id, row.verdict, a.error ?? a.ms, b.error ?? b.ms);
}
console.log({measured:rows.length, coverage:coverage(rows), results:Object.fromEntries(['win','tie','same','loss','error'].map(v=>[v,rows.filter(r=>r.verdict===v).length]))});
for (const effort of ['thorough','deep']) {
  const sorted = rows.filter(r=>!r[effort].error).sort((a,b)=>a[effort].ms-b[effort].ms);
  if (!sorted.length) continue;
  const at = p => sorted[Math.ceil(sorted.length*p)-1]?.[effort].ms;
  console.log(effort,{medianMs: (at(.5) + sorted[Math.floor(sorted.length/2)]?.[effort].ms)/2, p95Ms:at(.95), slowest:sorted.at(-1)?.id});
}
for (const r of rows) {
  if (r.verdict==='error' || !r.deep.inputPreserved || !r.thorough.inputPreserved || r.verdict==='loss' ||
      (r.deep.tier==='best_effort' && r.thorough.tier!=='best_effort')) {
    console.warn('Check', r.id, r.thorough.error || r.thorough.score, r.deep.error || r.deep.score);
    if (r.verdict==='error' || !r.deep.inputPreserved || !r.thorough.inputPreserved) process.exitCode = 1;
  }
}
