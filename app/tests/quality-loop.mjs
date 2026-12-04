/**
 * Automated Counterpoint Quality & Musicality Diagnostic Loop
 *
 * Evaluates the solver on:
 *  Part 1: Exact user reference scenarios (`counterpoint_piano(16)` & `(17)` on 'thorough', plus melodic minor & major)
 *  Part 2: Diverse 2–4 voice multi-species ensemble matrix (CF in S, A, T, B; Species 1–4; Major, Melodic Minor, Modes)
 *
 * Tracks both strict Artinfuser rule compliance (Red / Yellow / Green) AND fine contrapuntal aesthetics:
 *  - Bass crossings (Tenor below Bass)
 *  - Cloned florid measures anywhere in the piece (e.g. M3 == M10 or M6 == M9)
 *  - Pitch hammering (single pitch dominating a florid melody)
 *  - Unvocal cadential leaps in upper/florid voices
 *  - 6th/8ve leaps in florid voices (SP2/SP3)
 */
import { PRESET_CANTUS_FIRMI, BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { pitchName } from '../src/theory/key.js';

export function analyzeMusicalDiagnostics(piece) {
  const { measures, totalSteps, activeVoiceIds, voices } = piece;
  const botId = activeVoiceIds[activeVoiceIds.length - 1];

  let bassCrossingSteps = 0;
  let totalCrossingSteps = 0;

  for (let s = 0; s < totalSteps; s++) {
    for (let i = 0; i < activeVoiceIds.length; i++) {
      for (let j = i + 1; j < activeVoiceIds.length; j++) {
        const u = voices[activeVoiceIds[i]].atStep[s];
        const l = voices[activeVoiceIds[j]].atStep[s];
        if (u && l && l.pitch > u.pitch) {
          totalCrossingSteps++;
          if (activeVoiceIds[j] === botId) bassCrossingSteps++;
        }
      }
    }
  }

  let clonedFloridBars = 0;
  let largeFloridLeaps = 0;
  let awkwardUpperCadenceLeaps = 0;
  let maxFloridPitchShare = 0;

  for (const vId of activeVoiceIds) {
    const tr = voices[vId];
    if (tr.role === 'cantus') continue;
    const notes = tr.notes;

    if (tr.role === 'sp2' || tr.role === 'sp3') {
      const seenBars = new Set();
      for (let m = 0; m < measures - 1; m++) {
        const seq = notes
          .filter(n => n.startStep >= m * 4 && n.startStep < (m + 1) * 4)
          .map(n => n.pitch);
        if (seq.length >= 2) {
          const sig = seq.join(',');
          if (seenBars.has(sig)) clonedFloridBars++;
          seenBars.add(sig);
        }
      }

      for (let i = 0; i < notes.length - 1; i++) {
        if (Math.abs(notes[i + 1].pitch - notes[i].pitch) >= 8) largeFloridLeaps++;
      }

      if (notes.length >= 8) {
        const counts = new Map();
        for (const n of notes) counts.set(n.pitch, (counts.get(n.pitch) || 0) + 1);
        const topCount = Math.max(...counts.values());
        const share = topCount / notes.length;
        if (share > maxFloridPitchShare) maxFloridPitchShare = share;
      }
    }

    if (vId !== botId && notes.length >= 2) {
      const pen = notes[notes.length - 2];
      const fin = notes[notes.length - 1];
      if (Math.abs(fin.pitch - pen.pitch) >= 5) awkwardUpperCadenceLeaps++;
    }
  }

  return {
    bassCrossingSteps,
    totalCrossingSteps,
    clonedFloridBars,
    largeFloridLeaps,
    awkwardUpperCadenceLeaps,
    maxFloridPitchShare,
  };
}

const THOROUGH_HERO_CASES = [
  {
    name: 'Ex16: Fux D Dorian | S=CF A=SP2 T=SP3 B=SP1',
    pitches: PRESET_CANTUS_FIRMI[0].pitches,
    mode: 'dorian',
    tonic: 2,
    autoTransposeCf: false,
    roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
  },
  {
    name: 'Ex17: Fux D Dorian | S=SP3 A=CF T=SP2 B=SP1',
    pitches: PRESET_CANTUS_FIRMI[0].pitches,
    mode: 'dorian',
    tonic: 2,
    autoTransposeCf: false,
    roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' },
  },
  {
    name: 'Fux D Mel.Minor   | S=CF A=SP4 T=SP3 B=SP1',
    pitches: PRESET_CANTUS_FIRMI[1].pitches,
    mode: 'melodic_minor',
    tonic: 2,
    autoTransposeCf: true,
    roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' },
  },
  {
    name: 'Fux D Mel.Minor   | S=SP3 A=SP4 T=SP2 B=CF',
    pitches: PRESET_CANTUS_FIRMI[1].pitches,
    mode: 'melodic_minor',
    tonic: 2,
    autoTransposeCf: true,
    roles: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' },
  },
  {
    name: 'C Major Classic   | S=SP3 A=SP2 T=CF B=SP1',
    pitches: BENCHMARK_CANTUS_FIRMI[0].pitches,
    mode: 'major',
    tonic: 0,
    autoTransposeCf: true,
    roles: { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' },
  },
  {
    name: 'A Mel.Minor       | S=SP4 A=CF T=SP3 B=SP1',
    pitches: BENCHMARK_CANTUS_FIRMI[6].pitches,
    mode: 'melodic_minor',
    tonic: 9,
    autoTransposeCf: true,
    roles: { 0: 'sp4', 1: 'cantus', 2: 'sp3', 3: 'sp1' },
  },
  {
    name: 'F Major Fux       | S=CF A=SP2 T=SP3 B=SP1',
    pitches: BENCHMARK_CANTUS_FIRMI[3].pitches,
    mode: 'major',
    tonic: 5,
    autoTransposeCf: true,
    roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
  },
  {
    name: 'E Phrygian Fux    | S=SP3 A=SP2 T=SP1 B=CF',
    pitches: BENCHMARK_CANTUS_FIRMI[11].pitches,
    mode: 'phrygian',
    tonic: 4,
    autoTransposeCf: true,
    roles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' },
  },
];

const STANDARD_MATRIX_CFS = BENCHMARK_CANTUS_FIRMI.filter(c =>
  ['c_maj_1', 'g_maj_1', 'd_min_fux', 'a_min_1', 'd_dor_fux', 'e_phr_fux', 'g_mix_fux', 'a_aeo_fux'].includes(c.id)
);

const MATRIX_ENSEMBLES = [
  { tag: '4v S=CF(2/3/1)', roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { tag: '4v S=CF(4/3/1)', roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { tag: '4v A=CF(3/2/1)', roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' } },
  { tag: '4v T=CF(3/2/1)', roles: { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' } },
  { tag: '4v B=CF(3/4/2)', roles: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { tag: '3v B=CF(3/-/2)', roles: { 0: 'sp3', 1: 'off', 2: 'sp2', 3: 'cantus' } },
  { tag: '2v B=CF(3/-/-)', roles: { 0: 'sp3', 1: 'off', 2: 'off', 3: 'cantus' } },
];

async function runQualitySuite() {
  console.log('=========================================================================');
  console.log('  ARTINFUSER QUALITY & MUSICALITY EVALUATION LOOP');
  console.log('=========================================================================\n');

  console.log('--- PART 1: THOROUGH ("Gründlich") HERO CASES ---');
  let heroRed = 0, heroYellow = 0, heroGreen = 0, heroMusic = 0;
  let heroBassCross = 0, heroCloned = 0, heroCadLeaps = 0, heroBigLeaps = 0;

  for (const hc of THOROUGH_HERO_CASES) {
    const res = await solveCounterpoint({
      cantusPitches: hc.pitches,
      voiceRoles: hc.roles,
      mode: hc.mode,
      tonic: hc.tonic,
      autoTransposeCf: hc.autoTransposeCf,
      effort: 'thorough',
    });
    const v = res.validation;
    const d = analyzeMusicalDiagnostics(res.piece);
    heroRed += v.redCount;
    heroYellow += v.yellowCount;
    heroGreen += v.greenCount;
    heroMusic += res.musicalityPenalty;
    heroBassCross += d.bassCrossingSteps;
    heroCloned += d.clonedFloridBars;
    heroCadLeaps += d.awkwardUpperCadenceLeaps;
    heroBigLeaps += d.largeFloridLeaps;

    console.log(
      `  ${hc.name.padEnd(44)} | R=${v.redCount} Y=${v.yellowCount}(${String(v.yellowCost).padStart(3)}) G=${v.greenCount} | mus=${String(res.musicalityPenalty).padStart(4)} | ` +
      `bassX=${d.bassCrossingSteps} clone=${d.clonedFloridBars} bigLp=${d.largeFloridLeaps} cadLp=${d.awkwardUpperCadenceLeaps} topP=${(d.maxFloridPitchShare * 100).toFixed(0)}% | ${res.elapsedMs}ms`
    );
    if (hc.name.startsWith('Ex16') || hc.name.startsWith('Ex17')) {
      console.log(`    Harmonies: ${res.piece.harmonies.map((h, i) => `M${i + 1}:${h.chord.label}`).join(' ')}`);
      for (const id of res.piece.activeVoiceIds) {
        const tr = res.piece.voices[id];
        if (tr.role === 'cantus') continue;
        console.log(`    V${id}(${tr.role}): ${tr.notes.map(n => pitchName(n.pitch, res.keyCtx)).join(' ')}`);
      }
      for (const iss of v.violations) {
        console.log(`    -> [${iss.severity.toUpperCase()}] ${iss.sec} @ ${iss.location}: ${iss.detail}`);
      }
    }
  }

  console.log('\n--- PART 2: 56-CASE MULTI-VOICE / MULTI-MODE MATRIX ("Standard") ---');
  let total = 0, zeroRed = 0, zeroYellow = 0;
  let sumRed = 0, sumYellow = 0, sumYellowCost = 0, sumGreen = 0, sumMusic = 0, sumMs = 0;
  let sumBassCross = 0, sumCloned = 0, sumBigLeaps = 0, sumCadLeaps = 0;
  const redFailures = [];
  const yellowHotspots = new Map();

  for (const cf of STANDARD_MATRIX_CFS) {
    for (const ens of MATRIX_ENSEMBLES) {
      total++;
      const res = await solveCounterpoint({
        cantusPitches: cf.pitches,
        voiceRoles: ens.roles,
        mode: cf.mode,
        tonic: cf.root,
        autoTransposeCf: true,
        effort: 'standard',
      });
      const v = res.validation;
      const d = analyzeMusicalDiagnostics(res.piece);
      if (v.redCount === 0) zeroRed++;
      else redFailures.push({ cf: cf.name, ens: ens.tag, red: v.redCount, violations: v.violations.filter(x => x.severity === 'red') });
      if (v.yellowCount === 0) zeroYellow++;

      sumRed += v.redCount;
      sumYellow += v.yellowCount;
      sumYellowCost += v.yellowCost;
      sumGreen += v.greenCount;
      sumMusic += res.musicalityPenalty;
      sumMs += res.elapsedMs;
      sumBassCross += d.bassCrossingSteps;
      sumCloned += d.clonedFloridBars;
      sumBigLeaps += d.largeFloridLeaps;
      sumCadLeaps += d.awkwardUpperCadenceLeaps;

      for (const iss of v.violations) {
        if (iss.severity === 'yellow' || iss.severity === 'red') {
          yellowHotspots.set(iss.code, (yellowHotspots.get(iss.code) || 0) + 1);
        }
      }
    }
  }

  console.log('=========================================================================');
  console.log(`  HERO (8 Thorough):  Red=${heroRed} | Yellow=${heroYellow} | Green=${heroGreen} | AvgMusic=${Math.round(heroMusic / THOROUGH_HERO_CASES.length)} | BassX=${heroBassCross} | Cloned=${heroCloned} | BigLp=${heroBigLeaps} | CadLp=${heroCadLeaps}`);
  console.log(`  MATRIX (${total} Runs):   0-Red=${zeroRed}/${total} (${((100 * zeroRed) / total).toFixed(1)}%) | 0-Yellow=${zeroYellow}/${total} (${((100 * zeroYellow) / total).toFixed(1)}%) | AvgYellow=${(sumYellow / total).toFixed(2)} (${Math.round(sumYellowCost / total)}pts) | AvgGreen=${(sumGreen / total).toFixed(2)}`);
  console.log(`  MUSICALITY MATRIX:  AvgMusic=${Math.round(sumMusic / total)} | BassCrossSteps=${sumBassCross} | ClonedBars=${sumCloned} | Florid6th8veLeaps=${sumBigLeaps} | UpperCadLeaps=${sumCadLeaps} | AvgTime=${Math.round(sumMs / total)}ms`);
  console.log('  RULE HOTSPOTS:     ', [...yellowHotspots.entries()].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k}:${c}`).join(', ') || 'None');
  console.log('=========================================================================');

  if (redFailures.length > 0) {
    console.log('\nRED VIOLATIONS DETAIL:');
    for (const rf of redFailures) {
      console.log(`  * ${rf.cf} | ${rf.ens}: ${rf.violations.map(x => `${x.code}@${x.location} (${x.detail})`).join(' ; ')}`);
    }
    process.exitCode = 1;
  }
}

runQualitySuite();
