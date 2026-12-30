import { auditRepair } from './repair-audit.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { detectKey, mod12 } from '../src/theory/key.js';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';

const [action, path, solverApp = '.', presetPrefix = ''] = process.argv.slice(2);
const { solveCounterpoint } = await import(pathToFileURL(resolve(solverApp, 'src/solver/solver.js')).href);
const reference = action === '--compare' ? JSON.parse(readFileSync(path, 'utf8')) : null;
const results = {};
const differences = [];
const presets = PRESET_CANTUS_FIRMI.filter(cantus => cantus.id.startsWith(presetPrefix));
assert.ok(presets.length > 0, 'Keine Cantus-Vorlagen für den gewählten Filter');

for (const cantus of presets) {
  assert.ok(cantus.pitches.length >= 3 && cantus.pitches.every(p => Number.isInteger(p) && p >= 0 && p <= 127), cantus.id);
  const keyCtx = detectKey(cantus.pitches, cantus.suggestedMode);
  assert.equal(mod12(cantus.pitches.at(-1)), keyCtx.root, cantus.id);
  assert.ok(Math.abs(cantus.pitches.at(-2) - cantus.pitches.at(-1)) <= 2, cantus.id);
  const statedBars = cantus.name.match(/\((\d+) Takte\)$/)?.[1];
  if (statedBars) assert.equal(cantus.pitches.length, Number(statedBars), cantus.id);

  for (const ensemble of ENSEMBLE_PRESETS.filter(preset => !Object.values(preset.roles).includes('sp5'))) {
    const id = `${cantus.id}/${ensemble.id}`;
    const realDateNow = Date.now;
    let simulatedTime = 0;
    const start = performance.now();
    let result;
    // Stable time budgets make the legacy comparison independent of CPU load.
    Date.now = () => simulatedTime++;
    try {
      result = await solveCounterpoint({onRepair:auditRepair,
        cantusPitches: cantus.pitches, voiceRoles: ensemble.roles,
        mode: cantus.suggestedMode, effort: 'standard',
      });
    } finally {
      Date.now = realDateNow;
    }
    const { piece, validation } = result;
    const cf = piece.activeVoiceIds.find(id => ensemble.roles[id] === 'cantus');
    assert.deepEqual(piece.voices[cf].notes.map(note => note.pitch - result.cantusTranspositionSemitones), cantus.pitches, id);
    const score = piece.activeVoiceIds.map(id => piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps]));
    const harmonies = piece.harmonies.map(h => [h.chord.label, h.startStep, h.endStep]);
    const fingerprint = createHash('sha256').update(JSON.stringify([score, harmonies, validation.violations])).digest('hex');
    results[id] = {
      red: validation.redCount, yellow: validation.yellowCost, green: validation.greenCost,
      musicality: result.musicalityPenalty, tier: result.fallbackTier, fingerprint,
    };
    if (validation.redCount > 0) {
      console.log(validation.violations.filter(issue => issue.severity === 'red')
        .map(issue => `${issue.code}@${issue.location} [${issue.voices.join(',')}]`).join(' · '));
    }
    if (reference) {
      try { assert.deepEqual(results[id], reference[id]); } catch { differences.push(id); }
    }
    console.log(`${id} | R=${validation.redCount} Y=${validation.yellowCount} G=${validation.greenCount} | ${result.fallbackTier} | ${Math.round(performance.now() - start)} ms`);
  }
}

if (action === '--write') writeFileSync(path, JSON.stringify(results, null, 2));
if (reference) assert.deepEqual(differences, [], 'Legacy scores or validation changed');
else if (action !== '--write') assert.ok(Object.values(results).every(entry => entry.red === 0));
console.log(`PRESETS: ${Object.values(results).filter(entry => entry.red === 0).length}/${Object.keys(results).length} ohne Rot`);
