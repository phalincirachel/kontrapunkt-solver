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
import { pathToFileURL } from 'node:url';
import { PRESET_CANTUS_FIRMI, BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { barStepsFor } from '../src/theory/meter.js';
import { mod12, pitchName } from '../src/theory/key.js';

export function analyzeMusicalDiagnostics(piece) {
  const { measures, totalSteps, activeVoiceIds, voices, harmonies } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(piece.meter, quarter);
  const qPerBar = Math.round(barSteps / quarter);
  const topId = activeVoiceIds[0];
  const botId = activeVoiceIds[activeVoiceIds.length - 1];

  let bassCrossingSteps = 0;
  let totalCrossingSteps = 0;
  let lowRegisterMaskingCount = 0;
  let pulseLevelParallels = 0;

  for (let s = 0; s < totalSteps; s++) {
    const isBeat1 = s % barSteps === 0;
    for (let i = 0; i < activeVoiceIds.length; i++) {
      for (let j = i + 1; j < activeVoiceIds.length; j++) {
        const u = voices[activeVoiceIds[i]].atStep[s];
        const l = voices[activeVoiceIds[j]].atStep[s];
        if (!u || !l) continue;
        if (l.pitch > u.pitch) {
          totalCrossingSteps++;
          if (activeVoiceIds[j] === botId) bassCrossingSteps++;
        }
        if (isBeat1 || u.isOnset || l.isOnset) {
          const lo = Math.min(u.pitch, l.pitch);
          const hi = Math.max(u.pitch, l.pitch);
          const d = hi - lo;
          if ((d === 3 || d === 4) && lo < 48) lowRegisterMaskingCount++;
          else if ((d === 5 || d === 6) && lo < 45) lowRegisterMaskingCount++;
          else if (d === 2 && lo < 48) lowRegisterMaskingCount++;
        }
      }
    }
  }

  for (let m = 1; m < measures; m++) {
    const sPrev = (m - 1) * barSteps;
    const sCurr = m * barSteps;
    const t0 = voices[topId].atStep[sPrev], b0 = voices[botId].atStep[sPrev];
    const t1 = voices[topId].atStep[sCurr], b1 = voices[botId].atStep[sCurr];
    if (t0 && b0 && t1 && b1 && (t1.pitch !== t0.pitch || b1.pitch !== b0.pitch)) {
      const i0 = mod12(Math.abs(t0.pitch - b0.pitch));
      const i1 = mod12(Math.abs(t1.pitch - b1.pitch));
      if ((i0 === 7 && i1 === 7) || (i0 === 0 && i1 === 0)) {
        const netContra = Math.sign(t1.pitch - t0.pitch) === -Math.sign(b1.pitch - b0.pitch);
        if (!(m === measures - 1 && netContra)) pulseLevelParallels++;
      }
    }
  }

  let imperfectConsonancePct2v = null;
  if (activeVoiceIds.length === 2 && measures >= 4) {
    let imp = 0, tot = 0;
    for (let m = 1; m < measures - 1; m++) {
      const s = m * barSteps;
      const u = voices[topId].atStep[s], l = voices[botId].atStep[s];
      if (!u || !l) continue;
      tot++;
      if ([3, 4, 8, 9].includes(mod12(Math.abs(u.pitch - l.pitch)))) imp++;
    }
    if (tot > 0) imperfectConsonancePct2v = imp / tot;
  }

  let clonedFloridBars = 0;
  let largeFloridLeaps = 0;
  let awkwardUpperCadenceLeaps = 0;
  let maxFloridPitchShare = 0;
  let jeppesenQuarterUpLeaps = 0;
  let climaxOnWeakShortNote = 0;
  let sp5DeadStops = 0;
  let contourCloneCount = 0;

  for (const vId of activeVoiceIds) {
    const tr = voices[vId];
    if (tr.role === 'cantus' || tr.role === 'melody') continue;
    const notes = tr.notes;

    if (notes.length >= 3) {
      const hi = Math.max(...notes.map(n => n.pitch));
      const highs = notes.filter(n => n.pitch === hi);
      if (highs.length === 1) {
        const cn = highs[0];
        const beat = (cn.startStep % barSteps) / quarter;
        const weakBeat = qPerBar === 4 ? (beat % 2 !== 0) : (beat !== 0);
        if (weakBeat && cn.durationSteps <= quarter) climaxOnWeakShortNote++;
      }
    }

    if (tr.role === 'sp3' || tr.role === 'sp5') {
      for (let i = 0; i < notes.length - 1; i++) {
        const a = notes[i], b = notes[i + 1];
        const move = b.pitch - a.pitch;
        const beat = (a.startStep % barSteps) / quarter;
        const strongBeat = qPerBar === 4 ? (beat === 0 || beat === 2) : (beat === 0);
        if (a.durationSteps === quarter && strongBeat && move >= 3) jeppesenQuarterUpLeaps++;
        if (i > 0 && a.durationSteps === quarter && notes[i - 1].durationSteps === quarter) {
          const prevMove = a.pitch - notes[i - 1].pitch;
          if (prevMove > 0 && prevMove <= 2 && move >= 4) jeppesenQuarterUpLeaps++;
        }
      }
      const contourCounts = new Map();
      for (let m = 0; m < measures - 1; m++) {
        const seq = notes
          .filter(n => n.startStep >= m * barSteps && n.startStep < (m + 1) * barSteps)
          .map(n => n.pitch);
        if (seq.length >= 4) {
          const sig = `${Math.sign(seq[1] - seq[0])},${Math.sign(seq[2] - seq[1])},${Math.sign(seq[3] - seq[2])}`;
          contourCounts.set(sig, (contourCounts.get(sig) || 0) + 1);
        }
      }
      for (const cnt of contourCounts.values()) {
        if (cnt >= 3) contourCloneCount += cnt - 2;
      }
    }

    if (tr.role === 'sp5') {
      for (let m = 1; m < measures - 1; m++) {
        const bStart = m * barSteps;
        const firstNote = notes.find(n => n.startStep === bStart);
        if (firstNote && firstNote.durationSteps >= 2 * quarter) {
          const prev1 = notes.find(n => n.endStep === bStart);
          const prev2 = prev1 ? notes.find(n => n.endStep === prev1.startStep) : null;
          if (prev1 && prev2 && prev1.durationSteps <= quarter && prev2.durationSteps <= quarter) sp5DeadStops++;
        }
      }
    }

    if (tr.role === 'sp2' || tr.role === 'sp3' || tr.role === 'sp5') {
      const seenBars = new Set();
      for (let m = 0; m < measures - 1; m++) {
        const seq = notes
          .filter(n => n.startStep >= m * barSteps && n.startStep < (m + 1) * barSteps)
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

  // Onset asynchrony across moving voices
  const movingVoices = activeVoiceIds.filter(id => !['cantus', 'melody', 'sp1'].includes(voices[id].role));
  let asyncSlots = 0, activeSlots = 0;
  if (activeVoiceIds.length >= 3 && movingVoices.length >= 2 && measures >= 4) {
    for (let m = 1; m < measures - 1; m++) {
      for (let q = 1; q < qPerBar; q++) {
        const s = m * barSteps + q * quarter;
        let onsets = 0, sounding = 0;
        for (const id of movingVoices) {
          const note = voices[id].atStep[s];
          if (note) sounding++;
          if (note?.isOnset) onsets++;
        }
        if (sounding >= 2 && onsets > 0) {
          activeSlots++;
          if (onsets < sounding) asyncSlots++;
        }
      }
    }
  }
  const onsetAsynchronyPct = activeSlots > 0 ? asyncSlots / activeSlots : null;

  const interiorChords = (harmonies || []).slice(1, -1).map(h => h.chord).filter(Boolean);
  const firstInversionPct = interiorChords.length
    ? interiorChords.filter(c => c.inversion === 1).length / interiorChords.length
    : 0;
  const fictaCadences = (harmonies || []).filter(h => h.chord?.isMusicaFicta).length;

  return {
    bassCrossingSteps,
    totalCrossingSteps,
    clonedFloridBars,
    largeFloridLeaps,
    awkwardUpperCadenceLeaps,
    maxFloridPitchShare,
    lowRegisterMaskingCount,
    jeppesenQuarterUpLeaps,
    climaxOnWeakShortNote,
    sp5DeadStops,
    onsetAsynchronyPct,
    pulseLevelParallels,
    imperfectConsonancePct2v,
    contourCloneCount,
    firstInversionPct,
    fictaCadences,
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
  let heroMask = 0, heroJepp = 0, heroWeakClim = 0, heroPulsePar = 0, heroContour = 0;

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
    heroMask += d.lowRegisterMaskingCount;
    heroJepp += d.jeppesenQuarterUpLeaps;
    heroWeakClim += d.climaxOnWeakShortNote;
    heroPulsePar += d.pulseLevelParallels;
    heroContour += d.contourCloneCount;

    console.log(
      `  ${hc.name.padEnd(44)} | R=${v.redCount} Y=${v.yellowCount}(${String(v.yellowCost).padStart(3)}) G=${v.greenCount} | mus=${String(res.musicalityPenalty).padStart(4)} | ` +
      `mask=${d.lowRegisterMaskingCount} jepp=${d.jeppesenQuarterUpLeaps} wClm=${d.climaxOnWeakShortNote} async=${d.onsetAsynchronyPct == null ? '-' : Math.round(d.onsetAsynchronyPct * 100)+'%'} inv1=${Math.round(d.firstInversionPct * 100)}% | ${res.elapsedMs}ms`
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
  let sumMask = 0, sumJepp = 0, sumWeakClim = 0, sumPulsePar = 0, sumContour = 0, sumAsync = 0, sumImp2v = 0, countImp2v = 0;
  const redFailures = [];
  let countAsync = 0;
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
      sumMask += d.lowRegisterMaskingCount;
      sumJepp += d.jeppesenQuarterUpLeaps;
      sumWeakClim += d.climaxOnWeakShortNote;
      sumPulsePar += d.pulseLevelParallels;
      sumContour += d.contourCloneCount;
      if (d.onsetAsynchronyPct != null) { sumAsync += d.onsetAsynchronyPct; countAsync++; }
      if (d.imperfectConsonancePct2v != null) { sumImp2v += d.imperfectConsonancePct2v; countImp2v++; }

      for (const iss of v.violations) {
        if (iss.severity === 'yellow' || iss.severity === 'red') {
          yellowHotspots.set(iss.code, (yellowHotspots.get(iss.code) || 0) + 1);
        }
      }
    }
  }

  console.log('=========================================================================');
  console.log(`  HERO (8 Thorough):  Red=${heroRed} | Yellow=${heroYellow} | Green=${heroGreen} | AvgMusic=${Math.round(heroMusic / THOROUGH_HERO_CASES.length)} | BassX=${heroBassCross} | Cloned=${heroCloned} | BigLp=${heroBigLeaps} | CadLp=${heroCadLeaps} | Mask=${heroMask} | Jepp=${heroJepp} | WClm=${heroWeakClim} | PulsePar=${heroPulsePar} | CClone=${heroContour}`);
  console.log(`  MATRIX (${total} Runs):   0-Red=${zeroRed}/${total} (${((100 * zeroRed) / total).toFixed(1)}%) | 0-Yellow=${zeroYellow}/${total} (${((100 * zeroYellow) / total).toFixed(1)}%) | AvgYellow=${(sumYellow / total).toFixed(2)} (${Math.round(sumYellowCost / total)}pts) | AvgGreen=${(sumGreen / total).toFixed(2)}`);
  console.log(`  MUSICALITY MATRIX:  AvgMusic=${Math.round(sumMusic / total)} | BassCrossSteps=${sumBassCross} | ClonedBars=${sumCloned} | Florid6th8veLeaps=${sumBigLeaps} | UpperCadLeaps=${sumCadLeaps} | AvgTime=${Math.round(sumMs / total)}ms`);
  const asyncRate = countAsync ? Math.round(sumAsync/countAsync*100)+'%' : '-';
  console.log(`  ADVANCED METRICS:   LowMask=${sumMask} | JeppQUp=${sumJepp} | WeakClimax=${sumWeakClim} | PulsePar=${sumPulsePar} | ContourClones=${sumContour} | AvgAsync=${asyncRate} (n=${countAsync}) | 2vImperf=${countImp2v ? Math.round((sumImp2v / countImp2v) * 100) : '-'}%`);
  console.log('  RULE HOTSPOTS:     ', [...yellowHotspots.entries()].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k}:${c}`).join(', ') || 'None');
  console.log('=========================================================================');

  if (heroRed || redFailures.length > 0) {
    console.log('\nRED VIOLATIONS DETAIL:');
    for (const rf of redFailures) {
      console.log(`  * ${rf.cf} | ${rf.ens}: ${rf.violations.map(x => `${x.code}@${x.location} (${x.detail})`).join(' ; ')}`);
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runQualitySuite();
}
