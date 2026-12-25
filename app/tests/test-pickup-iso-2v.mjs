import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES, parseTextMelody } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { mod12 } from '../src/theory/key.js';
import { isChordToneAtStep } from '../src/validator/nct.js';
import { issueNoteKeys, issueText } from '../src/ui/diagnostics.js';
import { changePickup, detectAutoPickup, formatPickupLength, makeMelodyInput, parseMelodyDraft } from '../src/ui/melodyDraft.js';

// 1. Automatic Auftakt Detection — Positive & Negative Cases
{
  // Explicit preset pickups preserved
  for (const [id, expPickup, expFinal] of [
    ['xmas_o_tannenbaum', 2, 4],
    ['xmas_ihr_kinderlein', 2, 6],
    ['xmas_vom_himmel_hoch', 4, 4],
    ['innsbruck_ich_muss_dich_lassen', 4, undefined],
  ]) {
    const preset = PRESET_MELODIES.find(p => p.id === id);
    assert.ok(preset, `Missing preset ${id}`);
    const parsed = parseMelodyDraft(preset.text);
    const detected = detectAutoPickup(parsed);
    assert.equal(detected.pickupSteps, expPickup, `${id}: expected pickupSteps=${expPickup}`);
    assert.equal(detected.finalSteps, expFinal, `${id}: expected finalSteps=${expFinal}`);
    // Also verify plain full-bar editor drafts (leading rests, no explicit pickupSteps/finalSteps) auto-detect identically
    const { pickupSteps: _p, finalSteps: _f, ...plainDraft } = parsed;
    const redetected = detectAutoPickup(plainDraft);
    assert.equal(redetected.pickupSteps, expPickup, `${id} (plain): expected pickupSteps=${expPickup}`);
    assert.equal(redetected.finalSteps, expFinal, `${id} (plain): expected finalSteps=${expFinal}`);
  }

  // Leading-rest pickup in 3/4 with complementary short final bar
  const lead34 = parseMelodyDraft('3/4 | R:H C4:Q | F4:E F4:E F4:Q G4:Q | A4:H. | G4:Q F4:Q R:Q');
  const det34 = detectAutoPickup(lead34);
  assert.equal(det34.pickupSteps, 2);
  assert.equal(det34.finalSteps, 4);
  assert.equal(det34.notes[0].startStep, 4);

  // Leading-rest pickup in 4/4 (quarter, half, eighth, and complementary 3-quarter)
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H. G4:Q | C5:H E5:H | D5:W | C5:W')).pickupSteps, 2);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H F5:H | E5:H D5:H | C5:W')).pickupSteps, 4);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H. R:E C5:E | D5:H E5:H | C5:W')).pickupSteps, 1);
  const threeQuarter = detectAutoPickup(parseMelodyDraft('R:Q C5:Q D5:Q E5:Q | F5:W | F5:Q R:H.'));
  assert.equal(threeQuarter.pickupSteps, 6);
  assert.equal(threeQuarter.finalSteps, 2);

  // Short note(s) written at start of Bar 0 with trailing silence before a full Bar 1 -> right-aligned
  const shortBar0 = {
    measures: 3,
    stepsPerQuarter: 2,
    meter: '3/4',
    notes: [
      { pitch: 60, startStep: 0, durationSteps: 2 },
      { pitch: 65, startStep: 6, durationSteps: 4 },
      { pitch: 67, startStep: 10, durationSteps: 2 },
      { pitch: 65, startStep: 12, durationSteps: 4 },
    ],
  };
  const detShort = detectAutoPickup(shortBar0);
  assert.equal(detShort.pickupSteps, 2);
  assert.equal(detShort.finalSteps, 4);
  assert.equal(detShort.notes[0].startStep, 4);
  assert.equal(makeMelodyInput(shortBar0, true).fixedMelody.pickupSteps, 2);

  // Negative cases: MUST NOT trigger false pickup detection
  assert.equal(detectAutoPickup(parseMelodyDraft('C4 D4 E4 F4')).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft(PRESET_MELODIES.find(p => p.id === 'xmas_o_du_froehliche').text)).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft(PRESET_MELODIES.find(p => p.id === 'l_homme_arme').text)).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H C5:H~ | C5:Q D5:H. | C5:H')).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H. C5:Q')).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:W | C5:W | D5:W')).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft('R:H C3:H | F3:H R:Q A3:Q | D3:W')).pickupSteps, undefined);
  assert.equal(detectAutoPickup(parseMelodyDraft('C5:Q R:H. | D5:Q R:H. | E5:Q R:H.')).pickupSteps, undefined);

  // changePickup converts leading-rest Bar 0 in place (no extra empty bar inserted)
  const inPlace = changePickup(parseMelodyDraft('R:H. G4:Q | C5:W | D5:W | C5:W'), 2);
  assert.equal(inPlace.measures, 4);
  assert.equal(inPlace.pickupSteps, 2);

  assert.equal(formatPickupLength(1), '1/8');
  assert.equal(formatPickupLength(2), '1/4');
  assert.equal(formatPickupLength(4), '1/2');
}

// 2. Fixed O du fröhliche & New Presets (Innsbruck, L'homme armé)
{
  const odf = PRESET_MELODIES.find(p => p.id === 'xmas_o_du_froehliche');
  const odfParsed = parseTextMelody(odf.text);
  assert.equal(odfParsed.measures, 16);
  // Bar 2: C5:Q. Bb4:E A4:H (no extra Bb4:Q)
  const bar2Notes = odfParsed.notes.filter(n => n.startStep >= 8 && n.startStep < 16);
  assert.deepEqual(bar2Notes.map(n => [n.pitch, n.durationSteps]), [[72, 3], [70, 1], [69, 4]]);
  // Bar 10: Bb4:W, Bar 12: C5:W
  const bar10Notes = odfParsed.notes.filter(n => n.startStep >= 72 && n.startStep < 80);
  const bar12Notes = odfParsed.notes.filter(n => n.startStep >= 88 && n.startStep < 96);
  assert.deepEqual(bar10Notes.map(n => [n.pitch, n.durationSteps]), [[70, 8]]);
  assert.deepEqual(bar12Notes.map(n => [n.pitch, n.durationSteps]), [[72, 8]]);

  const lha = PRESET_MELODIES.find(p => p.id === 'l_homme_arme');
  assert.equal(lha.meter, '3/4');
  assert.equal(lha.suggestedMode, 'dorian');
  const lhaRes = await solveCounterpoint({
    fixedMelody: parseTextMelody(lha.text),
    voiceRoles: { 0: 'melody', 1: 'iso', 2: 'iso', 3: 'iso' },
    harmonicRhythm: lha.suggestedHarmonicRhythm,
    mode: lha.suggestedMode,
    tonic: lha.suggestedTonic,
    effort: 'fast',
  });
  assert.equal(lhaRes.validation.redCount, 0, 'L\'homme armé 4v iso should have 0 RED');

  const inns = PRESET_MELODIES.find(p => p.id === 'innsbruck_ich_muss_dich_lassen');
  assert.equal(inns.meter, '3/4');
  const innsRes = await solveCounterpoint({
    fixedMelody: parseTextMelody(inns.text),
    voiceRoles: { 0: 'melody', 1: 'iso', 2: 'iso', 3: 'iso' },
    harmonicRhythm: inns.suggestedHarmonicRhythm,
    mode: inns.suggestedMode,
    tonic: inns.suggestedTonic,
    effort: 'fast',
  });
  assert.equal(innsRes.validation.redCount, 0, 'Innsbruck 4v iso should have 0 RED');
  assert.equal(innsRes.piece.pickupSteps, 4);
  assert.equal(innsRes.piece.finalSteps, undefined);
  assert.equal(innsRes.piece.voices[3].firstOnsetStep, 2, 'Innsbruck 4v iso bass enters on half-note pickup');
  assert.equal(innsRes.piece.harmonyAtStep[6].chord.rootDeg, 0, 'Innsbruck Bar 1 Beat 1 should open on Tonic I');
  // Every diagnostic (including Y68_SP5_LENGTH) must compute note keys & text without throwing
  for (const issue of [...innsRes.validation.violations, ...(innsRes.validation.strictNotes || [])]) {
    const keys = issueNoteKeys(innsRes.piece, issue, innsRes.validation);
    assert.ok(keys instanceof Set, `issueNoteKeys must return Set for ${issue.code}`);
    assert.equal(typeof issueText(innsRes.piece, issue, 'de'), 'string');
  }
}

// 3. Isorhythmic Variant on Pickup Melody & Whole-Note Cantus Firmus
{
  const ot = PRESET_MELODIES.find(p => p.id === 'xmas_o_tannenbaum');
  const otIso = await solveCounterpoint({
    fixedMelody: parseTextMelody(ot.text),
    voiceRoles: { 0: 'melody', 1: 'iso', 2: 'iso', 3: 'iso' },
    harmonicRhythm: ot.suggestedHarmonicRhythm,
    mode: ot.suggestedMode,
    tonic: ot.suggestedTonic,
    effort: 'fast',
  });
  assert.equal(otIso.validation.redCount, 0, 'O Tannenbaum 4v iso should have 0 RED');
  assert.equal(otIso.piece.pickupSteps, 2);
  assert.equal(otIso.piece.finalSteps, 4);
  for (const vid of [1, 2, 3]) {
    assert.equal(otIso.piece.voices[vid].firstOnsetStep, 4, `O Tannenbaum iso V${vid} should enter on pickup`);
    for (const n of otIso.piece.voices[vid].notes) {
      const alignsMel = Boolean(otIso.piece.voices[0].atStep[n.startStep]?.isOnset);
      const alignsHarm = otIso.piece.harmonyAtStep[n.startStep]?.startStep === n.startStep;
      assert.ok(alignsMel || alignsHarm, `O Tannenbaum iso V${vid} onset ${n.startStep} must align with cantus or harmony`);
    }
  }

  // Whole-note CF with 4v_iso and 2v_iso
  const fux = PRESET_CANTUS_FIRMI[0];
  for (const roles of [
    { 0: 'cantus', 1: 'iso', 2: 'iso', 3: 'iso' },
    { 0: 'cantus', 1: 'iso' },
  ]) {
    const cfIso = await solveCounterpoint({
      cantusPitches: fux.pitches,
      voiceRoles: roles,
      mode: fux.suggestedMode,
      effort: 'fast',
    });
    assert.equal(cfIso.validation.redCount, 0, 'Whole-note CF iso should solve with 0 RED');
  }
}

// 4. True Pickup + 2-Voice Florid Counterpoint Quality (O Tannenbaum S=CF, A=sp5)
{
  const ot = PRESET_MELODIES.find(p => p.id === 'xmas_o_tannenbaum');
  const res = await solveCounterpoint({
    fixedMelody: parseTextMelody(ot.text),
    voiceRoles: { 0: 'melody', 1: 'sp5' },
    harmonicRhythm: ot.suggestedHarmonicRhythm,
    mode: ot.suggestedMode,
    tonic: ot.suggestedTonic,
    effort: 'standard',
  });
  assert.equal(res.validation.redCount, 0, 'O Tannenbaum 2v S=CF A=sp5 should have 0 RED');
  assert.equal(res.piece.pickupSteps, 2);
  assert.equal(res.piece.finalSteps, 4);
  // Solo pickup in Soprano; Alto enters cleanly on Bar 1 Beat 1 (step 6 = true "Eins"), NOT filling Bar 0!
  assert.equal(res.piece.voices[1].firstOnsetStep, 6, 'Alto should enter on Bar 1 Beat 1 after solo pickup');
  assert.equal(res.piece.harmonyAtStep[6].chord.rootDeg, 0, 'Bar 1 Beat 1 must open on Tonic I');

  // Verify no exposed weak-beat tritones (6st) in 2v non-suspension counterpoint
  let exposedTritones = 0;
  for (let s = 6; s < res.piece.totalSteps - 2; s++) {
    const u = res.piece.voices[0].atStep[s];
    const l = res.piece.voices[1].atStep[s];
    if (!u || !l || (!u.isOnset && !l.isOnset)) continue;
    const uNct = res.validation.nctMap.get(0)[u.noteIndex];
    const lNct = res.validation.nctMap.get(1)[l.noteIndex];
    const isSus = (uNct?.type === 'suspension' && uNct.isDissonantSuspension && s >= uNct.susStep)
      || (lNct?.type === 'suspension' && lNct.isDissonantSuspension && s >= lNct.susStep);
    if (!isSus && mod12(Math.abs(u.pitch - l.pitch)) === 6 && (!isChordToneAtStep(uNct, s) || !isChordToneAtStep(lNct, s))) {
      exposedTritones++;
    }
  }
  assert.equal(exposedTritones, 0, '2v O Tannenbaum should have 0 exposed weak-beat tritones');
}

console.log('PASS: test-pickup-iso-2v.mjs (auto-pickup, fixed & new presets, isorhythmic mode, 2v weak-beat quality)');
