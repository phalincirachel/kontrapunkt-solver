/**
 * Comprehensive Multi-CF, Multi-Voice, Multi-Species Benchmark Suite
 * Evaluates the 3-stage Solver strictly against the FROZEN Artinfuser Validator (`validatePiece`).
 */
import { auditRepair } from './repair-audit.mjs';
import { BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';

const VOICE_CONFIGS = [
  // 2-Voice tests (CF in S, A, T, B; SP1-SP4)
  { label: '2v: S=CF, B=SP1', roles: { 0: 'cantus', 1: 'off', 2: 'off', 3: 'sp1' } },
  { label: '2v: S=SP2, B=CF', roles: { 0: 'sp2', 1: 'off', 2: 'off', 3: 'cantus' } },
  { label: '2v: A=CF, T=SP3', roles: { 0: 'off', 1: 'cantus', 2: 'sp3', 3: 'off' } },
  { label: '2v: S=SP4, T=CF', roles: { 0: 'sp4', 1: 'off', 2: 'cantus', 3: 'off' } },

  // 3-Voice Mélange tests (CF in S, A, T, B)
  { label: '3v: S=CF, A=SP2, B=SP1', roles: { 0: 'cantus', 1: 'sp2', 2: 'off', 3: 'sp1' } },
  { label: '3v: S=SP3, A=CF, B=SP1', roles: { 0: 'sp3', 1: 'cantus', 2: 'off', 3: 'sp1' } },
  { label: '3v: S=SP4, T=CF, B=SP2', roles: { 0: 'sp4', 1: 'off', 2: 'cantus', 3: 'sp2' } },
  { label: '3v: S=SP3, T=SP2, B=CF', roles: { 0: 'sp3', 1: 'off', 2: 'sp2', 3: 'cantus' } },

  // 4-Voice Grand Mélange tests (all 6 classic permutations + SP4 + CF in A/T/B!)
  { label: '4v: S=CF, A=SP2, T=SP3, B=SP1', roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { label: '4v: S=CF, A=SP1, T=SP2, B=SP3', roles: { 0: 'cantus', 1: 'sp1', 2: 'sp2', 3: 'sp3' } },
  { label: '4v: S=CF, A=SP3, T=SP2, B=SP1', roles: { 0: 'cantus', 1: 'sp3', 2: 'sp2', 3: 'sp1' } },
  { label: '4v: S=CF, A=SP4, T=SP2, B=SP1', roles: { 0: 'cantus', 1: 'sp4', 2: 'sp2', 3: 'sp1' } },
  { label: '4v: S=SP3, A=CF, T=SP2, B=SP1', roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' } },
  { label: '4v: S=SP2, A=SP4, T=CF, B=SP1', roles: { 0: 'sp2', 1: 'sp4', 2: 'cantus', 3: 'sp1' } },
  { label: '4v: S=SP3, A=SP2, T=SP1, B=CF', roles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' } },
  { label: '4v: S=SP4, A=SP3, T=SP2, B=CF', roles: { 0: 'sp4', 1: 'sp3', 2: 'sp2', 3: 'cantus' } },
];

async function main() {
  console.log('=== ARTINFUSER SOLVER BENCHMARK SUITE ===\n');

  let totalRuns = 0;
  let zeroRedRuns = 0;
  let errorRuns = 0;
  let totalYellow = 0;
  let totalMs = 0;
  const failures = [];

  // Part A: Run all 16 voice configs across representative Major, Melodic Minor, Dorian, Phrygian CFs
  const coreCfs = BENCHMARK_CANTUS_FIRMI.filter(c =>
    ['c_maj_1', 'd_min_fux', 'a_min_1', 'd_dor_fux', 'e_phr_fux'].includes(c.id)
  );

  for (const cf of coreCfs) {
    console.log(`--- CF: ${cf.name} (${cf.mode}) ---`);
    for (const cfg of VOICE_CONFIGS) {
      totalRuns++;
      const t0 = Date.now();
      try {
        const res = await solveCounterpoint({onRepair:auditRepair,
          cantusPitches: cf.pitches,
          voiceRoles: cfg.roles,
          mode: cf.mode,
          tonic: cf.root,
          autoTransposeCf: true,
          effort: 'fast',
        });
        const dt = Date.now() - t0;
        totalMs += dt;
        const v = res.validation;
        totalYellow += v.yellowCount;
        if (v.redCount === 0) {
          zeroRedRuns++;
          console.log(`  PASS | ${cfg.label.padEnd(32)} | red=0 | yellow=${String(v.yellowCount).padStart(2)} (${String(v.yellowCost).padStart(4)}pts) | green=${v.greenCount} | ${dt}ms`);
        } else {
          const redCodes = v.violations.filter(x => x.severity === 'red').map(x => `${x.code}@${x.location}`).join(', ');
          console.log(`  RED! | ${cfg.label.padEnd(32)} | red=${v.redCount} [${redCodes}] | yellow=${v.yellowCount} | ${dt}ms`);
          failures.push({ cf: cf.name, cfg: cfg.label, reason: `RED(${v.redCount}): ${redCodes}`, details: v.violations.filter(x => x.severity === 'red') });
        }
      } catch (err) {
        const dt = Date.now() - t0;
        totalMs += dt;
        errorRuns++;
        console.log(`  ERR! | ${cfg.label.padEnd(32)} | ${err.message} | ${dt}ms`);
        failures.push({ cf: cf.name, cfg: cfg.label, reason: `ERROR: ${err.message}` });
      }
    }
  }

  // Part B: Sweep ALL 15 benchmark CFs in 4-voice Grand Mélange (S=CF/B=CF)
  console.log('\n--- All 15 Benchmark Cantus Firmi (4-Voice Grand Mélange) ---');
  const grandMelangeS = { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' };
  const grandMelangeB = { 0: 'sp3', 1: 'sp4', 2: 'sp1', 3: 'cantus' };

  for (const cf of BENCHMARK_CANTUS_FIRMI) {
    for (const [tag, roles] of [['4v S=CF(1/2/3)', grandMelangeS], ['4v B=CF(1/3/4)', grandMelangeB]]) {
      totalRuns++;
      const t0 = Date.now();
      try {
        const res = await solveCounterpoint({onRepair:auditRepair,
          cantusPitches: cf.pitches,
          voiceRoles: roles,
          mode: cf.mode,
          tonic: cf.root,
          autoTransposeCf: true,
          effort: 'fast',
        });
        const dt = Date.now() - t0;
        totalMs += dt;
        const v = res.validation;
        totalYellow += v.yellowCount;
        if (v.redCount === 0) {
          zeroRedRuns++;
          console.log(`  PASS | ${cf.name.padEnd(26)} | ${tag} | red=0 | yellow=${String(v.yellowCount).padStart(2)} | green=${v.greenCount} | ${dt}ms`);
        } else {
          const redCodes = v.violations.filter(x => x.severity === 'red').map(x => `${x.code}@${x.location}`).join(', ');
          console.log(`  RED! | ${cf.name.padEnd(26)} | ${tag} | red=${v.redCount} [${redCodes}] | ${dt}ms`);
          failures.push({ cf: cf.name, cfg: tag, reason: `RED(${v.redCount}): ${redCodes}`, details: v.violations.filter(x => x.severity === 'red') });
        }
      } catch (err) {
        const dt = Date.now() - t0;
        totalMs += dt;
        errorRuns++;
        console.log(`  ERR! | ${cf.name.padEnd(26)} | ${tag} | ${err.message} | ${dt}ms`);
        failures.push({ cf: cf.name, cfg: tag, reason: `ERROR: ${err.message}` });
      }
    }
  }

  console.log('\n=================================================');
  console.log(`TOTAL RUNS:      ${totalRuns}`);
  console.log(`0-RED STRICT OK: ${zeroRedRuns}/${totalRuns} (${((100 * zeroRedRuns) / totalRuns).toFixed(1)}%)`);
  console.log(`ERRORS/UNSAT:    ${errorRuns}`);
  console.log(`AVG YELLOW/RUN:  ${(totalYellow / Math.max(1, totalRuns - errorRuns)).toFixed(2)}`);
  console.log(`AVG RUNTIME:     ${Math.round(totalMs / totalRuns)}ms`);
  console.log('=================================================');

  if (failures.length > 0) {
    console.log('\nFAILURE BREAKDOWN:');
    for (const f of failures.slice(0, 15)) {
      console.log(` - ${f.cf} | ${f.cfg} => ${f.reason}`);
      if (f.details) {
        for (const d of f.details.slice(0, 3)) {
          console.log(`     ${d.detail}`);
        }
      }
    }
    process.exitCode = 1;
  }
}

main();
