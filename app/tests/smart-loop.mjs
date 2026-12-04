/**
 * Token-Saving, High-Signal Diagnostic & Audit Loop for the Artinfuser Counterpoint Solver
 *
 * Usage:
 *   node tests/smart-loop.mjs [--effort=fast|standard|thorough] [--full] [--inspect=N]
 *
 * Outputs a compact (~35 line) high-signal breakdown of:
 *   1. Strict Red / Yellow / Green counts + per-rule & per-role hotspot attribution
 *   2. Independent sanity cross-check to detect ANY analyzer blind spots
 *   3. Top worst cases with exact measure-by-measure details for rapid diagnosis
 */
import { PRESET_CANTUS_FIRMI, BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { pitchName, mod12 } from '../src/theory/key.js';
import { VOCAL_RANGES, STEPS_PER_MEASURE } from '../src/theory/constants.js';

const args = process.argv.slice(2);
const effortArg = args.find(a => a.startsWith('--effort='))?.split('=')[1] || 'standard';
const subsetArg = args.find(a => a.startsWith('--subset='))?.split('=')[1] || 'all';
const inspectCount = Number(args.find(a => a.startsWith('--inspect='))?.split('=')[1] || 3);

const byId = (id) => BENCHMARK_CANTUS_FIRMI.find(c => c.id === id);

const CORE_CASES = [
  // 8 Hero cases
  { tag: 'H1:D-Dor S=CF(2/3/1)', pitches: PRESET_CANTUS_FIRMI[0].pitches, mode: 'dorian', tonic: 2, autoT: false, roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { tag: 'H2:D-Dor A=CF(3/2/1)', pitches: PRESET_CANTUS_FIRMI[0].pitches, mode: 'dorian', tonic: 2, autoT: false, roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' } },
  { tag: 'H3:D-Min S=CF(4/3/1)', pitches: PRESET_CANTUS_FIRMI[1].pitches, mode: 'melodic_minor', tonic: 2, autoT: true, roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { tag: 'H4:D-Min B=CF(3/4/2)', pitches: PRESET_CANTUS_FIRMI[1].pitches, mode: 'melodic_minor', tonic: 2, autoT: true, roles: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'cantus' } },
  { tag: 'H5:C-Maj T=CF(3/2/1)', pitches: byId('c_maj_1').pitches, mode: 'major', tonic: 0, autoT: true, roles: { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' } },
  { tag: 'H6:A-Min A=CF(4/3/1)', pitches: byId('a_min_1').pitches, mode: 'melodic_minor', tonic: 9, autoT: true, roles: { 0: 'sp4', 1: 'cantus', 2: 'sp3', 3: 'sp1' } },
  { tag: 'H7:F-Maj S=CF(2/3/1)', pitches: byId('f_maj_1').pitches, mode: 'major', tonic: 5, autoT: true, roles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' } },
  { tag: 'H8:E-Phr B=CF(3/2/1)', pitches: byId('e_phr_fux').pitches, mode: 'phrygian', tonic: 4, autoT: true, roles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' } },

  // 12 Diverse stress cases (2v, 3v, 4v; SP1/2/3/4; Major/Minor/Modes; Bass SP2/SP3/SP4)
  { tag: 'S1:C-Maj 4v S=CF(1/2/3)', pitches: byId('c_maj_1').pitches, mode: 'major', tonic: 0, autoT: true, roles: { 0: 'cantus', 1: 'sp1', 2: 'sp2', 3: 'sp3' } },
  { tag: 'S2:G-Maj 4v T=CF(2/4/1)', pitches: byId('g_maj_1').pitches, mode: 'major', tonic: 7, autoT: true, roles: { 0: 'sp2', 1: 'sp4', 2: 'cantus', 3: 'sp1' } },
  { tag: 'S3:G-Mix 4v S=CF(4/3/1)', pitches: byId('g_mix_fux').pitches, mode: 'mixolydian', tonic: 7, autoT: true, roles: { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' } },
  { tag: 'S4:A-Aeo 4v A=CF(3/2/1)', pitches: byId('a_aeo_fux').pitches, mode: 'aeolian', tonic: 9, autoT: true, roles: { 0: 'sp3', 1: 'cantus', 2: 'sp2', 3: 'sp1' } },
  { tag: 'S5:F-Lyd 4v B=CF(3/2/1)', pitches: byId('f_lyd_1').pitches, mode: 'lydian', tonic: 5, autoT: true, roles: { 0: 'sp3', 1: 'sp2', 2: 'sp1', 3: 'cantus' } },
  { tag: 'S6:D-Min 3v B=CF(3/-/2)', pitches: byId('d_min_fux').pitches, mode: 'melodic_minor', tonic: 2, autoT: true, roles: { 0: 'sp3', 1: 'off', 2: 'sp2', 3: 'cantus' } },
  { tag: 'S7:C-Maj 3v S=CF(4/-/1)', pitches: byId('c_maj_1').pitches, mode: 'major', tonic: 0, autoT: true, roles: { 0: 'cantus', 1: 'sp4', 2: 'off', 3: 'sp1' } },
  { tag: 'S8:E-Phr 3v T=CF(4/-/2)', pitches: byId('e_phr_fux').pitches, mode: 'phrygian', tonic: 4, autoT: true, roles: { 0: 'sp4', 1: 'off', 2: 'cantus', 3: 'sp2' } },
  { tag: 'S9:A-Min 2v B=CF(3/-/-)', pitches: byId('a_min_1').pitches, mode: 'melodic_minor', tonic: 9, autoT: true, roles: { 0: 'sp3', 1: 'off', 2: 'off', 3: 'cantus' } },
  { tag: 'S10:D-Dor 2v T=CF(4/-/-)', pitches: byId('d_dor_fux').pitches, mode: 'dorian', tonic: 2, autoT: true, roles: { 0: 'sp4', 1: 'off', 2: 'cantus', 3: 'off' } },
  { tag: 'S11:G-Maj 2v B=CF(2/-/-)', pitches: byId('g_maj_1').pitches, mode: 'major', tonic: 7, autoT: true, roles: { 0: 'sp2', 1: 'off', 2: 'off', 3: 'cantus' } },
  { tag: 'S12:C-Maj 4v S=CF(1/1/1)', pitches: byId('c_maj_1').pitches, mode: 'major', tonic: 0, autoT: true, roles: { 0: 'cantus', 1: 'sp1', 2: 'sp1', 3: 'sp1' } },
];

/**
 * Independent raw invariant checker — cross-verifies that `validatePiece` has ZERO blind spots!
 */
function independentAudit(piece, validation) {
  const blindSpots = [];
  const { measures, totalSteps, activeVoiceIds, voices, harmonies, keyCtx } = piece;
  const hasCode = (code, step = null) => validation.violations.some(v =>
    v.code === code && (step === null || Math.abs((v.step ?? -99) - step) <= 1)
  );

  // 1. Check strict range on all non-CF voices
  for (const vId of activeVoiceIds) {
    if (voices[vId].role === 'cantus') continue;
    const r = VOCAL_RANGES[vId];
    for (const sp of voices[vId].notes) {
      if ((sp.pitch < r.min || sp.pitch > r.max) && !hasCode('R11_RANGE', sp.startStep)) {
        blindSpots.push(`UNCAUGHT R11_RANGE V${vId}@s${sp.startStep}`);
      }
      if (!keyCtx.allowedPcs.has(mod12(sp.pitch)) && !hasCode('R27_MEL_INT', sp.startStep)) {
        blindSpots.push(`UNCAUGHT NON-DIATONIC V${vId}@s${sp.startStep}`);
      }
    }
  }

  // 2. Check downbeat-to-downbeat 5ths/8ves across adjacent measures (independent of `validator.js` events loop)
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const u = activeVoiceIds[i], l = activeVoiceIds[j];
      for (let m = 1; m < measures; m++) {
        const s0 = (m - 1) * 4, s1 = m * 4;
        const u0 = voices[u].atStep[s0], l0 = voices[l].atStep[s0];
        const u1 = voices[u].atStep[s1], l1 = voices[l].atStep[s1];
        if (!u0 || !l0 || !u1 || !l1) continue;
        if (u0.pitch === u1.pitch && l0.pitch === l1.pitch) continue;
        const m0 = mod12(Math.abs(u0.pitch - l0.pitch));
        const m1 = mod12(Math.abs(u1.pitch - l1.pitch));
        if ((m0 === 0 && m1 === 0) || (m0 === 7 && m1 === 7)) {
          const isFinalContra = m === measures - 1 && Math.sign(u1.pitch - u0.pitch) === -Math.sign(l1.pitch - l0.pitch);
          if (!isFinalContra && !hasCode('R42_PAR_5_8', s1) && !hasCode('R43_BATTUTA', s1)) {
            blindSpots.push(`UNCAUGHT B1->B1 ${m0 === 0 ? 'P8' : 'P5'} V${u}/V${l}@M${m + 1}`);
          }
        }
      }
    }
  }

  // 3. Check beat-1 bass matches chord.bassPc (when bass isn't a dissonant suspension)
  for (let m = 0; m < measures; m++) {
    const s = m * 4;
    const h = harmonies[m];
    const sounding = activeVoiceIds.map(v => ({ v, st: voices[v].atStep[s] })).filter(x => x.st);
    if (sounding.length < 2 || !h?.chord) continue;
    sounding.sort((a, b) => a.st.pitch - b.st.pitch);
    const low = sounding[0];
    const lowNct = validation.nctMap.get(low.v)?.[low.st.noteIndex];
    if (lowNct?.type === 'chord' && mod12(low.st.pitch) !== h.chord.bassPc && !hasCode('R08_CHORD', s)) {
      blindSpots.push(`UNCAUGHT BASS_INV M${m + 1} ${pitchName(low.st.pitch, keyCtx)} vs ${h.chord.label}`);
    }
  }

  // 4. Check no immediate repeated pitch in SP2/SP3/SP4
  for (const vId of activeVoiceIds) {
    const role = voices[vId].role;
    if (role === 'cantus' || role === 'sp1') continue;
    const ns = voices[vId].notes;
    for (let k = 1; k < ns.length; k++) {
      if (ns[k].pitch === ns[k - 1].pitch) {
        const prevT = validation.nctMap.get(vId)?.[k - 1]?.type;
        if (prevT !== 'anticipation' && !hasCode('R31_REPEAT_RED', ns[k].startStep)) {
          blindSpots.push(`UNCAUGHT REPEAT V${vId}(${role})@s${ns[k].startStep}`);
        }
      }
    }
  }

  // 5. Independent check for §43 beat-3/beat-4 same-beat similar-motion chord-tone 5ths/8ves (including SP4 prep & stepwise CF!)
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const u = activeVoiceIds[i], l = activeVoiceIds[j];
      for (let m = 1; m < measures; m++) {
        for (const beatOff of [2, 3]) {
          const s0 = (m - 1) * 4 + beatOff;
          const s1 = m * 4 + beatOff;
          const u0 = voices[u].atStep[s0], l0 = voices[l].atStep[s0];
          const u1 = voices[u].atStep[s1], l1 = voices[l].atStep[s1];
          if (!u0 || !l0 || !u1 || !l1) continue;
          if (!u0.isOnset && !l0.isOnset) continue;
          if (!u1.isOnset && !l1.isOnset) continue;
          if (u0.pitch === u1.pitch && l0.pitch === l1.pitch) continue;
          const dU = u1.pitch - u0.pitch;
          const dL = l1.pitch - l0.pitch;
          if (dU === 0 || dL === 0 || Math.sign(dU) !== Math.sign(dL)) continue; // similar motion only
          const m0 = mod12(Math.abs(u0.pitch - l0.pitch));
          const m1 = mod12(Math.abs(u1.pitch - l1.pitch));
          if (!((m0 === 0 && m1 === 0) || (m0 === 7 && m1 === 7))) continue;
          const h0 = harmonies[m - 1]?.chord, h1 = harmonies[m]?.chord;
          if (!h0 || !h1) continue;
          const allCT = h0.pcsSet.has(mod12(u0.pitch)) && h0.pcsSet.has(mod12(l0.pitch))
            && h1.pcsSet.has(mod12(u1.pitch)) && h1.pcsSet.has(mod12(l1.pitch));
          if (!allCT) continue;
          const dblObl = (u0.isOnset && !l0.isOnset && !u1.isOnset && l1.isOnset)
            || (!u0.isOnset && l0.isOnset && u1.isOnset && !l1.isOnset);
          if (dblObl) continue;
          const isUniPassQ = (vId, st, step) => {
            const sp = voices[vId].notes[st.noteIndex];
            if (!sp || sp.startStep !== step || sp.durationSteps > 1 || sp.crossesBarline) return false;
            const prev = voices[vId].notes[st.noteIndex - 1];
            const next = voices[vId].notes[st.noteIndex + 1];
            if (!prev || !next) return false;
            const a = sp.pitch - prev.pitch, b = next.pitch - sp.pitch;
            return Math.abs(a) >= 1 && Math.abs(a) <= 2 && Math.abs(b) >= 1 && Math.abs(b) <= 2 && Math.sign(a) === Math.sign(b);
          };
          if (isUniPassQ(u, u0, s0) || isUniPassQ(l, l0, s0) || isUniPassQ(u, u1, s1) || isUniPassQ(l, l1, s1)) continue;
          if (!hasCode('R42_PAR_5_8', s1) && !hasCode('R43_BATTUTA', s1) && !hasCode('Y43_UPBEAT_5_8', s1)) {
            blindSpots.push(`UNCAUGHT §43 B${beatOff + 1}->B${beatOff + 1} ${m0 === 0 ? 'P8' : 'P5'} V${u}/V${l}@M${m + 1}`);
          }
        }
      }
    }
  }

  // 6. Independent check for §50 strict voice overlapping (including leaving unison by similar motion!)
  for (let i = 0; i < activeVoiceIds.length; i++) {
    for (let j = i + 1; j < activeVoiceIds.length; j++) {
      const u = activeVoiceIds[i], l = activeVoiceIds[j];
      for (let s = 1; s < totalSteps; s++) {
        const u1 = voices[u].atStep[s], l1 = voices[l].atStep[s];
        const u0 = voices[u].atStep[s - 1], l0 = voices[l].atStep[s - 1];
        if (!u1 || !l1 || !u0 || !l0 || !u1.isOnset || !l1.isOnset) continue;
        const dU = u1.pitch - u0.pitch, dL = l1.pitch - l0.pitch;
        if (dU === 0 || dL === 0 || Math.sign(dU) !== Math.sign(dL)) continue;
        if (u0.pitch >= l0.pitch && u1.pitch >= l1.pitch && (l1.pitch > u0.pitch || u1.pitch < l0.pitch)) {
          if (!hasCode('Y50_OVERLAP', s)) {
            blindSpots.push(`UNCAUGHT §50 OVERLAP V${u}/V${l}@s${s}`);
          }
        }
      }
    }
  }

  return blindSpots;
}

async function run() {
  const cases = subsetArg === 'hero' ? CORE_CASES.slice(0, 8) : CORE_CASES;
  const stats = {
    total: cases.length,
    zeroRed: 0, zeroYellow: 0, zeroAll: 0,
    sumRed: 0, sumYellow: 0, sumYellowCost: 0, sumGreen: 0, sumGreenCost: 0, sumMusic: 0, sumMs: 0,
    redMap: new Map(), yellowMap: new Map(), greenMap: new Map(),
    roleMap: new Map(), // code -> Map(role -> count)
    blindSpots: [],
    results: [],
  };

  for (const tc of cases) {
    const res = await solveCounterpoint({
      cantusPitches: tc.pitches,
      voiceRoles: tc.roles,
      mode: tc.mode,
      tonic: tc.tonic,
      autoTransposeCf: tc.autoT,
      effort: effortArg,
    });
    const v = res.validation;
    const bs = independentAudit(res.piece, v);
    if (bs.length > 0) stats.blindSpots.push({ tag: tc.tag, bs });

    if (v.redCount === 0) stats.zeroRed++;
    if (v.redCount === 0 && v.yellowCount === 0) stats.zeroYellow++;
    if (v.redCount === 0 && v.yellowCount === 0 && v.greenCount === 0) stats.zeroAll++;

    stats.sumRed += v.redCount;
    stats.sumYellow += v.yellowCount;
    stats.sumYellowCost += v.yellowCost;
    stats.sumGreen += v.greenCount;
    stats.sumGreenCost += v.greenCost;
    stats.sumMusic += res.musicalityPenalty;
    stats.sumMs += res.elapsedMs;

    for (const iss of v.violations) {
      const m = iss.severity === 'red' ? stats.redMap : (iss.severity === 'yellow' ? stats.yellowMap : stats.greenMap);
      m.set(iss.code, (m.get(iss.code) || 0) + 1);
      if (!stats.roleMap.has(iss.code)) stats.roleMap.set(iss.code, new Map());
      const rm = stats.roleMap.get(iss.code);
      const rKey = (iss.voices && iss.voices.length > 0)
        ? iss.voices.map(id => res.piece.voices[id]?.role || '?').join('+')
        : 'chord';
      rm.set(rKey, (rm.get(rKey) || 0) + 1);
    }

    stats.results.push({ tc, res });
  }

  const fmtMap = (m) => [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([code, cnt]) => {
      const rm = stats.roleMap.get(code);
      const topRoles = rm ? [...rm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, c]) => `${r}:${c}`).join(',') : '';
      return `${code}=${cnt}(${topRoles})`;
    })
    .join(' | ') || 'NONE';

  console.log(`=== SMART-LOOP (${effortArg}, N=${stats.total}) ===`);
  console.log(`0-RED: ${stats.zeroRed}/${stats.total} | 0-YEL: ${stats.zeroYellow}/${stats.total} | 0-ALL: ${stats.zeroAll}/${stats.total} | AvgR=${(stats.sumRed / stats.total).toFixed(2)} AvgY=${(stats.sumYellow / stats.total).toFixed(2)}(${Math.round(stats.sumYellowCost / stats.total)}pt) AvgG=${(stats.sumGreen / stats.total).toFixed(2)}(${Math.round(stats.sumGreenCost / stats.total)}pt) AvgMus=${Math.round(stats.sumMusic / stats.total)} AvgMs=${Math.round(stats.sumMs / stats.total)}`);
  console.log(`RED   : ${fmtMap(stats.redMap)}`);
  console.log(`YELLOW: ${fmtMap(stats.yellowMap)}`);
  console.log(`GREEN : ${fmtMap(stats.greenMap)}`);
  console.log(`BLIND SPOTS: ${stats.blindSpots.length === 0 ? '0 (CLEAN)' : JSON.stringify(stats.blindSpots)}`);

  console.log('\nPER-CASE:');
  for (const { tc, res } of stats.results) {
    const v = res.validation;
    const flag = v.redCount > 0 ? '!' : (v.yellowCount > 0 ? '~' : (v.greenCount > 0 ? '.' : '*'));
    console.log(` ${flag} ${tc.tag.padEnd(23)} | R=${v.redCount} Y=${String(v.yellowCount).padStart(2)} G=${String(v.greenCount).padStart(2)} | mus=${String(res.musicalityPenalty).padStart(4)} | ${res.fallbackTier.padEnd(8)} | ${res.elapsedMs}ms`);
  }

  // Inspect top worst cases (sorted by red, yellow, green)
  const worst = [...stats.results]
    .sort((a, b) => (b.res.validation.redCount - a.res.validation.redCount)
      || (b.res.validation.yellowCost - a.res.validation.yellowCost)
      || (b.res.validation.greenCost - a.res.validation.greenCost))
    .slice(0, inspectCount);

  console.log(`\nTOP ${inspectCount} WORST CASES DETAIL:`);
  for (const { tc, res } of worst) {
    const v = res.validation;
    console.log(`-- ${tc.tag} (R=${v.redCount} Y=${v.yellowCount} G=${v.greenCount}) --`);
    console.log(`   H: ${res.piece.harmonies.map((h, i) => `M${i + 1}:${h.chord.label}`).join(' ')}`);
    for (const iss of v.violations.slice(0, 12)) {
      console.log(`   [${iss.severity[0].toUpperCase()}] ${iss.code} ${iss.sec} @ ${iss.location}: ${iss.detail}`);
    }
  }
}

run();
