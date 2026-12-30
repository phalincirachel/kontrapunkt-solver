import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKeyContext, spellPitch, analyzeInterval, isPitchAllowedForChord } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';
import { lowerIntervalMaskingCost } from '../src/solver/texture.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { BENCHMARK_CANTUS_FIRMI } from '../src/io/parsers.js';
import { severityInfo } from '../src/ui/i18n.js';
import { issueAbbr } from '../src/ui/diagnostics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

// 1. Psychoacoustic Lower-Interval Limit monotonic behavior
{
  assert.ok(lowerIntervalMaskingCost(43, 47, true) > lowerIntervalMaskingCost(46, 50, true), 'Lower 3rd must cost more');
  assert.ok(lowerIntervalMaskingCost(46, 50, false) > lowerIntervalMaskingCost(55, 59, false), 'Low 3rd (<C3) must outweigh mid-register 3rd');
  assert.equal(lowerIntervalMaskingCost(60, 64, true), 0, 'Mid/high 3rd has 0 masking cost');
  assert.equal(lowerIntervalMaskingCost(43, 55, true), 0, 'Octave in bass has 0 masking cost');
}

// 2. Musica Ficta key contexts, exact diatonic spelling & interior isolation
{
  const dorOff = buildKeyContext(2, 'dorian');
  assert.equal(dorOff.musicaFicta, false);
  assert.equal(dorOff.fictaRaised7Pc, null);
  assert.ok(!dorOff.chords.some(c => c.isMusicaFicta));

  const dor = buildKeyContext(2, 'dorian', { musicaFicta: true });
  assert.equal(dor.musicaFicta, true);
  assert.equal(dor.fictaRaised7Pc, 1); // C#
  assert.equal(dor.fictaPicardyPc, 6); // F#
  assert.ok(!dor.allowedPcs.has(1), 'C# must stay out of general diatonic allowedPcs');
  assert.ok(!dor.allowedPcs.has(6), 'F# must stay out of general diatonic allowedPcs');
  assert.deepEqual(spellPitch(61, dor), { step: 'C', letterIdx: 0, alter: 1, octave: 4, degree: 6, raised: true });
  assert.deepEqual(spellPitch(66, dor), { step: 'F', letterIdx: 3, alter: 1, octave: 4, degree: 2, raised: true });
  const vCad = dor.chords.find(c => c.usesFictaLeadingTone && c.label === 'V');
  const picI = dor.chords.find(c => c.isPicardy && c.label === 'I');
  assert.ok(vCad && picI, 'Dorian Musica Ficta must provide cadential V and final Picardy I');
  assert.equal(isPitchAllowedForChord(1, dor, vCad, false), true);
  assert.equal(isPitchAllowedForChord(1, dor, dor.chords.find(c => c.label === 'i'), false), false);
  assert.equal(isPitchAllowedForChord(6, dor, picI, true), true);
  assert.equal(isPitchAllowedForChord(6, dor, picI, false), false);

  const phr = buildKeyContext(4, 'phrygian', { musicaFicta: true });
  assert.equal(phr.fictaRaised7Pc, null, 'Phrygian must NOT raise b7 (preserves authentic Phrygian clausula)');
  assert.equal(phr.fictaPicardyPc, 8, 'Phrygian supports final Picardy 3rd (G#)');
  assert.equal(spellPitch(68, phr).step, 'G');
  assert.equal(spellPitch(68, phr).alter, 1);

  // Aeolian F -> G# must still be detected as an illegal augmented 2nd!
  const aeo = buildKeyContext(9, 'aeolian', { musicaFicta: true });
  const aug2 = analyzeInterval(65, 68, aeo);
  assert.equal(aug2.genericInterval, 2);
  assert.equal(aug2.isAugOrDim, true);
}

// 3. Musica Ficta end-to-end solving & non-blocking strict-style notes in Dorian
{
  const cfDor = BENCHMARK_CANTUS_FIRMI.find(c => c.id === 'd_dor_fux');
  // 3a. 3-voice Dorian -> cadential subsemitonium V* (C# -> D)
  const resDor3 = await solveCounterpoint({
    cantusPitches: cfDor.pitches,
    voiceRoles: { 0: 'sp3', 1: 'cantus', 3: 'sp1' },
    mode: 'dorian',
    tonic: 2,
    musicaFicta: true,
    effort: 'fast',
  });
  assert.equal(resDor3.validation.redCount, 0, '3v Dorian with Musica Ficta must have 0 RED');
  assert.ok(resDor3.piece.harmonies.at(-2).chord.usesFictaLeadingTone || resDor3.piece.harmonies.at(-1).chord.isPicardy,
    '3v Dorian with Musica Ficta enabled should use cadential V/#vii°6 or Picardy I');
  assert.ok(resDor3.validation.strictNotes.some(n => n.code === 'S_FICTA_LT' || n.code === 'S_FICTA_PICARDY'),
    'Musica Ficta turn must emit non-blocking strict-style note');
  assert.ok(resDor3.validation.strictNotes.every(n => n.severity === 'strict' && n.cost === 0),
    'Strict-style notes must carry severity=strict and cost=0');
  assert.ok(!resDor3.validation.violations.some(v => v.severity === 'strict'),
    'Strict-style notes must stay separate from Artinfuser violations');

  // 3b. 4-voice Dorian -> Picardy third or cadential V*
  const resDor4 = await solveCounterpoint({
    cantusPitches: cfDor.pitches,
    voiceRoles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
    mode: 'dorian',
    tonic: 2,
    musicaFicta: true,
    effort: 'fast',
  });
  assert.equal(resDor4.validation.redCount, 0, '4v Dorian with Musica Ficta must have 0 RED');
  assert.ok(resDor4.validation.strictNotes.some(n => n.code === 'S_FICTA_LT' || n.code === 'S_FICTA_PICARDY'),
    '4v Dorian with Musica Ficta should sound and annotate cadential LT or Picardy third');

  // 3c. Strict diatonic mode (musicaFicta: false) must remain strictly diatonic
  const resStrict = await solveCounterpoint({
    cantusPitches: cfDor.pitches,
    voiceRoles: { 0: 'sp3', 1: 'cantus', 3: 'sp1' },
    mode: 'dorian',
    tonic: 2,
    musicaFicta: false,
    effort: 'fast',
  });
  assert.equal(resStrict.validation.redCount, 0);
  assert.ok(!resStrict.piece.harmonies.some(h => h.chord.isMusicaFicta),
    'musicaFicta: false must keep church modes strictly diatonic');
}

// 4. Illegal interior Musica Ficta chord must still be caught as RED by validator
{
  const dor = buildKeyContext(2, 'dorian', { musicaFicta: true });
  const iCh = dor.chords.find(c => c.label === 'i');
  const vFicta = dor.chords.find(c => c.usesFictaLeadingTone && c.label === 'V');
  const piece = buildPiece({
    measures: 4,
    keyCtx: dor,
    harmonies: [
      { startStep: 0, endStep: 4, chord: iCh },
      { startStep: 4, endStep: 8, chord: vFicta }, // ILLEGAL: interior bar!
      { startStep: 8, endStep: 12, chord: vFicta },
      { startStep: 12, endStep: 16, chord: iCh },
    ],
    voices: {
      0: { role: 'sp1', notes: [
        { pitch: 69, startStep: 0, durationSteps: 4 },
        { pitch: 73, startStep: 4, durationSteps: 4 },
        { pitch: 73, startStep: 8, durationSteps: 4 },
        { pitch: 74, startStep: 12, durationSteps: 4 },
      ] },
      3: { role: 'cantus', notes: [
        { pitch: 50, startStep: 0, durationSteps: 4 },
        { pitch: 45, startStep: 4, durationSteps: 4 },
        { pitch: 45, startStep: 8, durationSteps: 4 },
        { pitch: 50, startStep: 12, durationSteps: 4 },
      ] },
    },
  });
  const v = validatePiece(piece);
  assert.ok(v.violations.some(x => x.code === 'R08_CHORD' && x.step === 4),
    'Validator must reject Musica Ficta cadence chord outside penultimate bar');
}

// 5. UI markup, i18n and diagnostics for Musica Ficta & Strict-style label
{
  assert.match(html, /id="musicaFictaCheck"[^>]*checked/, 'UI must expose Musica Ficta checkbox (checked by default)');
  assert.match(html, /id="badgeStrict"[^>]*data-sev="strict"/, 'UI must expose strict-style toggle pill');
  assert.match(html, /\.severity-strict\b/, 'CSS must style .severity-strict');
  assert.equal(severityInfo('strict', 'de').label, 'Strenger Satz');
  assert.equal(severityInfo('strict', 'en').label, 'Strict style');
  assert.equal(issueAbbr({ code: 'S_FICTA_LT' }, 'de'), '♯');
  assert.equal(issueAbbr({ code: 'S_V7_CADENCE' }, 'de'), 'V7');
}

console.log('PASS: test-improvements.mjs (Lower-Interval Limit, Musica Ficta, strict-style notes & UI checks passed)');
