/**
 * Multi-Variant Counterpoint Quality Matrix
 * Covers 2–5 voices, S/M/A/T/B CF placements, SP1–SP5 & mixed species, 4/4 & 3/4,
 * fixed melodies, and ALL 7 modes (major, melodic_minor, dorian, phrygian, lydian, mixolydian, aeolian).
 */
import { BENCHMARK_CANTUS_FIRMI, PRESET_MELODIES, parseTextMelody } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { analyzeMusicalDiagnostics } from './quality-loop.mjs';

const byId = Object.fromEntries(BENCHMARK_CANTUS_FIRMI.map(c => [c.id, c]));
const melById = Object.fromEntries(PRESET_MELODIES.map(m => [m.id, m]));

const CASES = [
  // --- 2 Voices across modes & species ---
  { label: '2v Major S=SP1 B=CF',            cf: byId.c_maj_1,   roles: { 0: 'sp1', 3: 'cantus' } },
  { label: '2v Dorian S=CF B=SP2',           cf: byId.d_dor_fux, roles: { 0: 'cantus', 3: 'sp2' } },
  { label: '2v Phrygian S=SP3 B=CF',         cf: byId.e_phr_fux, roles: { 0: 'sp3', 3: 'cantus' } },
  { label: '2v Lydian S=SP4 T=CF',           cf: byId.f_lyd_1,   roles: { 0: 'sp4', 2: 'cantus' } },
  { label: '2v Mixolydian S=SP5 B=CF',       cf: byId.g_mix_fux, roles: { 0: 'sp5', 3: 'cantus' } },
  { label: '2v Aeolian A=CF T=SP3',          cf: byId.a_aeo_fux, roles: { 1: 'cantus', 2: 'sp3' } },
  { label: '2v MelMin S=SP3 B=CF (3/4)',     cf: byId.d_min_fux, roles: { 0: 'sp3', 3: 'cantus' }, meter: '3/4' },

  // --- 3 Voices across modes & placements ---
  { label: '3v Major S=CF A=SP2 B=SP1',      cf: byId.g_maj_1,   roles: { 0: 'cantus', 1: 'sp2', 3: 'sp1' } },
  { label: '3v Dorian S=SP3 A=CF B=SP1',     cf: byId.d_dor_fux, roles: { 0: 'sp3', 1: 'cantus', 3: 'sp1' } },
  { label: '3v Phrygian S=SP4 T=CF B=SP2',   cf: byId.e_phr_fux, roles: { 0: 'sp4', 2: 'cantus', 3: 'sp2' } },
  { label: '3v Lydian S=SP3 T=SP2 B=CF',     cf: byId.f_lyd_1,   roles: { 0: 'sp3', 2: 'sp2', 3: 'cantus' } },
  { label: '3v Mixolydian S=SP5 A=SP1 B=CF', cf: byId.g_mix_fux, roles: { 0: 'sp5', 1: 'sp1', 3: 'cantus' } },
  { label: '3v Aeolian S=SP2 A=SP5 T=CF',    cf: byId.a_aeo_fux, roles: { 0: 'sp2', 1: 'sp5', 2: 'cantus' } },
  { label: '3v MelMin S=SP3 T=CF B=SP1(3/4)',cf: byId.a_min_1,   roles: { 0: 'sp3', 2: 'cantus', 3: 'sp1' }, meter: '3/4' },

  // --- 4 Voices across ALL 7 modes & S/A/T/B CF ---
  { label: '4v Major S=CF A=SP2 T=SP3 B=SP1',     cf: byId.c_maj_1,   roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { label: '4v Major S=SP3 A=SP4 T=SP2 B=CF',     cf: byId.f_maj_1,   roles: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { label: '4v MelMin S=CF A=SP4 T=SP3 B=SP1',    cf: byId.d_min_fux, roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { label: '4v MelMin S=SP4 A=CF T=SP3 B=SP1',    cf: byId.a_min_1,   roles: { 0: 'sp4', 1: 'cantus', 2: 'sp3', 3: 'sp1' } },
  { label: '4v Dorian S=SP3 A=CF T=SP2 B=SP1',    cf: byId.d_dor_fux, roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' } },
  { label: '4v Dorian S=CF A=SP5 T=SP3 B=SP1',    cf: byId.d_dor_fux, roles: { 0: 'cantus', 1: 'sp5', 2: 'sp3', 3: 'sp1' } },
  { label: '4v Phrygian S=SP3 A=SP2 T=SP1 B=CF',  cf: byId.e_phr_fux, roles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' } },
  { label: '4v Lydian S=SP2 A=SP3 T=CF B=SP1',    cf: byId.f_lyd_1,   roles: { 0: 'sp2', 1: 'sp3', 2: 'cantus', 3: 'sp1' } },
  { label: '4v Mixolydian S=SP3 A=SP4 T=SP1 B=CF',cf: byId.g_mix_fux, roles: { 0: 'sp3', 1: 'sp4', 2: 'sp1', 3: 'cantus' } },
  { label: '4v Aeolian S=SP3 A=SP2 T=CF B=SP1',   cf: byId.a_aeo_fux, roles: { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' } },
  { label: '4v Major S=SP5 A=SP4 T=SP5 B=CF',     cf: byId.c_maj_1,   roles: { 0: 'sp5', 1: 'sp4', 2: 'sp5', 3: 'cantus' } },
  { label: '4v Major S=CF A=SP2 T=SP3 B=SP1(3/4)',cf: byId.g_maj_1,   roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' }, meter: '3/4' },

  // --- 5 Voices (SSATB) across modes & species ---
  { label: '5v Major S=CF M=SP1 A=SP2 T=SP3 B=SP1',     cf: byId.c_maj_1,   roles: { 0: 'cantus', 4: 'sp1', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { label: '5v Dorian S=SP2 M=CF A=SP1 T=SP3 B=SP1',    cf: byId.d_dor_fux, roles: { 0: 'sp2', 4: 'cantus', 1: 'sp1', 2: 'sp3', 3: 'sp1' } },
  { label: '5v MelMin S=SP3 M=SP1 A=SP4 T=SP2 B=CF',    cf: byId.d_min_fux, roles: { 0: 'sp3', 4: 'sp1', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { label: '5v Phrygian S=SP2 M=SP1 A=SP3 T=SP1 B=CF',  cf: byId.e_phr_fux, roles: { 0: 'sp2', 4: 'sp1', 1: 'sp3', 2: 'sp1', 3: 'cantus' } },
  { label: '5v Mixolydian S=SP5 M=SP1 A=SP2 T=SP1 B=CF',cf: byId.g_mix_fux, roles: { 0: 'sp5', 4: 'sp1', 1: 'sp2', 2: 'sp1', 3: 'cantus' } },

  // --- Fixed Melodies (4/4 & 3/4) ---
  { label: 'Fixed 4v Florid Study (4/4)',   melody: melById.florid_study,      roles: { 0: 'cantus', 1: 'sp2', 2: 'sp1', 3: 'sp1' } },
  { label: 'Fixed 4v O Tannenbaum (3/4)',   melody: melById.xmas_o_tannenbaum, roles: { 0: 'cantus', 1: 'sp1', 2: 'sp2', 3: 'sp1' } },
];

const effort = process.argv[2] || 'fast';
const musicaFictaArg = process.argv.includes('--no-ficta') ? false : undefined;

const totals = {
  runs: 0, zeroRed: 0, zeroYellow: 0, red: 0, yellow: 0, yellowCost: 0, green: 0, music: 0, ms: 0,
  bassX: 0, cloned: 0, bigLp: 0, cadLp: 0, lowMask: 0, jepp: 0, weakClim: 0, sp5Dead: 0,
  pulsePar: 0, contour: 0, asyncSum: 0, asyncN: 0, imp2vSum: 0, imp2vN: 0, inv1Sum: 0, ficta: 0, strictNotes: 0,
};

console.log(`=== MULTI-VARIANT QUALITY MATRIX (${CASES.length} diverse runs, effort=${effort}) ===`);

for (const tc of CASES) {
  totals.runs++;
  const opts = tc.melody
    ? {
        fixedMelody: parseTextMelody(tc.melody.text),
        voiceRoles: tc.roles,
        mode: tc.melody.suggestedMode || 'auto',
        tonic: tc.melody.suggestedTonic ?? 'auto',
        effort,
      }
    : {
        cantusPitches: tc.cf.pitches,
        voiceRoles: tc.roles,
        mode: tc.cf.mode,
        tonic: tc.cf.root,
        meter: tc.meter || '4/4',
        autoTransposeCf: true,
        effort,
      };
  if (musicaFictaArg !== undefined) opts.musicaFicta = musicaFictaArg;

  const res = await solveCounterpoint(opts);
  const v = res.validation;
  const d = analyzeMusicalDiagnostics(res.piece);
  const strictCount = v.strictNotes?.length ?? 0;

  if (v.redCount === 0) totals.zeroRed++;
  if (v.yellowCount === 0) totals.zeroYellow++;
  totals.red += v.redCount;
  totals.yellow += v.yellowCount;
  totals.yellowCost += v.yellowCost;
  totals.green += v.greenCount;
  totals.music += res.musicalityPenalty;
  totals.ms += res.elapsedMs;
  totals.bassX += d.bassCrossingSteps;
  totals.cloned += d.clonedFloridBars;
  totals.bigLp += d.largeFloridLeaps;
  totals.cadLp += d.awkwardUpperCadenceLeaps;
  totals.lowMask += d.lowRegisterMaskingCount;
  totals.jepp += d.jeppesenQuarterUpLeaps;
  totals.weakClim += d.climaxOnWeakShortNote;
  totals.sp5Dead += d.sp5DeadStops;
  totals.pulsePar += d.pulseLevelParallels;
  totals.contour += d.contourCloneCount;
  if (d.onsetAsynchronyPct != null) { totals.asyncSum += d.onsetAsynchronyPct; totals.asyncN++; }
  totals.inv1Sum += d.firstInversionPct;
  totals.ficta += d.fictaCadences;
  totals.strictNotes += strictCount;
  if (d.imperfectConsonancePct2v != null) { totals.imp2vSum += d.imperfectConsonancePct2v; totals.imp2vN++; }

  const flag = v.redCount > 0 ? 'RED!' : 'PASS';
  console.log(
    `  ${flag} | ${tc.label.padEnd(44)} | R=${v.redCount} Y=${String(v.yellowCount).padStart(2)} G=${String(v.greenCount).padStart(2)} S=${strictCount} | ` +
    `mus=${String(res.musicalityPenalty).padStart(4)} | mask=${String(d.lowRegisterMaskingCount).padStart(2)} jepp=${String(d.jeppesenQuarterUpLeaps).padStart(2)} ` +
    `wC=${d.climaxOnWeakShortNote} dead=${d.sp5DeadStops} pPar=${d.pulseLevelParallels} cCl=${d.contourCloneCount} ` +
    `asy=${d.onsetAsynchronyPct == null ? '   -' : String(Math.round(d.onsetAsynchronyPct * 100)).padStart(3)+'%'} inv1=${String(Math.round(d.firstInversionPct * 100)).padStart(2)}% ` +
    `fic=${d.fictaCadences} | ${res.elapsedMs}ms`
  );
}

const n = totals.runs;
console.log('================================================================================');
console.log(`  SUMMARY (${n} variants): 0-Red=${totals.zeroRed}/${n} (${((100 * totals.zeroRed) / n).toFixed(1)}%) | 0-Yellow=${totals.zeroYellow}/${n} | AvgY=${(totals.yellow / n).toFixed(2)} (${Math.round(totals.yellowCost / n)}pts) | AvgG=${(totals.green / n).toFixed(2)} | AvgMs=${Math.round(totals.ms / n)}ms`);
console.log(`  QUALITY METRICS:      AvgMusic=${Math.round(totals.music / n)} | LowMask=${totals.lowMask} | JeppQUp=${totals.jepp} | WeakClimax=${totals.weakClim} | SP5Dead=${totals.sp5Dead} | PulsePar=${totals.pulsePar} | ContourClones=${totals.contour}`);
const asyncRate = totals.asyncN ? Math.round(totals.asyncSum/totals.asyncN*100)+'%' : '-';
console.log(`  BALANCE & STYLE:      BassX=${totals.bassX} | ClonedBars=${totals.cloned} | BigLp=${totals.bigLp} | CadLp=${totals.cadLp} | AvgAsync=${asyncRate} (n=${totals.asyncN}) | 2vImperf=${totals.imp2vN ? Math.round((totals.imp2vSum / totals.imp2vN) * 100) : '-'}% | AvgInv1=${Math.round((totals.inv1Sum / n) * 100)}% | Ficta=${totals.ficta} | StrictNotes=${totals.strictNotes}`);
console.log('================================================================================');
if (totals.red > 0) process.exitCode = 1;
