import assert from 'node:assert/strict';
import { exportMidiBytes, exportMusicXML } from '../src/io/musicxml.js';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES, parseTextMelody } from '../src/io/parsers.js';
import { computeMusicalityPenalty } from '../src/solver/musicality.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { shiftVocalRanges } from '../src/theory/constants.js';
import { buildKeyContext } from '../src/theory/key.js';
import { barStepsFor } from '../src/theory/meter.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';

// 1. 3/4 Meter end-to-end across Species 1–5 + XML & MIDI export
{
  const cf = [60, 62, 64, 65, 64, 62, 60];
  for (const [label, voiceRoles] of [
    ['SP1', { 0: 'cantus', 1: 'sp1', 2: 'sp1', 3: 'sp1' }],
    ['SP2', { 0: 'cantus', 1: 'sp2', 3: 'sp1' }],
    ['SP3', { 0: 'cantus', 1: 'sp3', 3: 'sp1' }],
    ['SP4', { 0: 'cantus', 1: 'sp4', 3: 'sp1' }],
    ['SP5', { 0: 'cantus', 2: 'sp5', 3: 'sp1' }],
  ]) {
    const res = await solveCounterpoint({
      cantusPitches: cf,
      voiceRoles,
      meter: '3/4',
      mode: 'major',
      effort: 'fast',
    });
    assert.equal(res.piece.meter, '3/4', `${label}: expected meter 3/4`);
    assert.equal(res.validation.redCount, 0, `${label} 3/4: expected 0 RED`);
    const q = res.piece.stepsPerQuarter ?? 1;
    const bar = barStepsFor('3/4', q);
    assert.equal(res.piece.totalSteps, cf.length * bar);

    if (voiceRoles[2] === 'sp5') {
      const sp5Notes = res.piece.voices[2].notes;
      const finalBarNotes = sp5Notes.filter(n => n.startStep >= (cf.length - 1) * bar);
      assert.equal(finalBarNotes.length, 1, 'SP5 3/4 final bar must contain exactly 1 whole/dotted-half note');
      assert.equal(finalBarNotes[0].startStep, (cf.length - 1) * bar);
      assert.equal(finalBarNotes[0].durationSteps, bar);
    }

    const xml = exportMusicXML(res.piece, 'satb');
    assert.match(xml, /<beats>3<\/beats>/, `${label} MusicXML should emit 3/4 time signature`);
    assert.equal(new TextDecoder().decode(exportMidiBytes(res.piece).slice(0, 4)), 'MThd');
  }

  const fixed34 = parseTextMelody('3/4 | C5:Q D5:Q E5:Q | F5:H E5:Q | D5:H. | C5:H.');
  const fixedRes = await solveCounterpoint({
    fixedMelody: fixed34,
    voiceRoles: { 0: 'melody', 1: 'sp2', 3: 'sp1' },
    mode: 'major',
    tonic: 0,
    effort: 'fast',
  });
  assert.equal(fixedRes.piece.meter, '3/4');
  assert.equal(fixedRes.validation.redCount, 0, '3/4 fixed melody should solve with 0 RED');
}

// 2. SP5 final-measure whole-note guarantee in 4/4 (Task 4 bug fix)
{
  const cf = PRESET_CANTUS_FIRMI[0].pitches;
  const sp5Res = await solveCounterpoint({
    cantusPitches: cf,
    voiceRoles: { 0: 'sp5', 2: 'sp1', 3: 'cantus' },
    mode: 'dorian',
    effort: 'standard',
  });
  assert.equal(sp5Res.validation.redCount, 0);
  const bar = barStepsFor('4/4', sp5Res.piece.stepsPerQuarter ?? 1);
  const finalStart = (cf.length - 1) * bar;
  const finalNotes = sp5Res.piece.voices[0].notes.filter(n => n.startStep >= finalStart);
  assert.equal(finalNotes.length, 1, 'SP5 4/4 final measure must only have a single whole note');
  assert.equal(finalNotes[0].startStep, finalStart);
  assert.equal(finalNotes[0].durationSteps, bar);
}

// 3. Diminishing-returns capped idiom rewards & saturation penalty (Task 4)
{
  const keyCtx = buildKeyContext(0, 'major');
  const I = keyCtx.chords.find(c => c.label === 'I');
  const V = keyCtx.chords.find(c => c.label === 'V');
  const buildCambiataPiece = (numCambiatas) => {
    const measures = numCambiatas + 3;
    const harmonies = Array.from({ length: measures }, (_, m) => ({
      startStep: m * 4,
      endStep: (m + 1) * 4,
      chord: m === measures - 2 ? V : I,
    }));
    const bassNotes = Array.from({ length: measures }, (_, m) => ({
      pitch: m === measures - 2 ? 43 : 48,
      startStep: m * 4,
      durationSteps: 4,
    }));
    const topNotes = [];
    for (let m = 0; m < measures - 1; m++) {
      if (m < numCambiatas) {
        topNotes.push(
          { pitch: 76, startStep: m * 4, durationSteps: 1 },
          { pitch: 74, startStep: m * 4 + 1, durationSteps: 1 },
          { pitch: 71, startStep: m * 4 + 2, durationSteps: 1 },
          { pitch: 72, startStep: m * 4 + 3, durationSteps: 1 },
        );
      } else {
        const p = m === measures - 2 ? 71 : 76;
        topNotes.push(
          { pitch: p, startStep: m * 4, durationSteps: 2 },
          { pitch: m === measures - 2 ? 71 : 72, startStep: m * 4 + 2, durationSteps: 2 },
        );
      }
    }
    topNotes.push({ pitch: 72, startStep: (measures - 1) * 4, durationSteps: 4 });
    const piece = buildPiece({
      measures,
      keyCtx,
      voices: { 0: { role: 'sp3', notes: topNotes }, 3: { role: 'cantus', notes: bassNotes } },
      harmonies,
    });
    const validation = validatePiece(piece);
    return { piece, validation, penalty: computeMusicalityPenalty(piece, validation) };
  };
  const one = buildCambiataPiece(1);
  const four = buildCambiataPiece(4);
  assert.ok(Number.isFinite(one.penalty) && Number.isFinite(four.penalty));
  assert.ok(one.validation.nctMap.get(0).some(info => info.type === 'cambiata'), 'Should classify Cambiata');
  assert.ok(four.penalty > one.penalty, 'Excessive Cambiata repetition must incur saturation penalty rather than unlimited bonus');
}

// 4. Dynamic Vocal Ranges & High Transposed Keys (Task 5)
{
  const shiftedRanges = shiftVocalRanges(4);
  const cfHigh = [64, 66, 68, 69, 71, 68, 73, 71, 69, 66, 64].map(p => p + 4); // G#4..E#5 -> shifted ranges needed
  const res = await solveCounterpoint({
    cantusPitches: cfHigh,
    voiceRoles: { 0: 'cantus', 1: 'sp2', 3: 'sp1' },
    vocalRanges: shiftedRanges,
    mode: 'major',
    tonic: 8,
    autoTransposeCf: false,
    effort: 'fast',
  });
  assert.equal(res.validation.redCount, 0, 'Should solve transposed CF cleanly with shifted vocalRanges');
  assert.deepEqual(res.piece.vocalRanges, shiftedRanges);
}

// 5. All 7 Full-Length Christmas Carols (Task 2)
{
  const xmasPresets = PRESET_MELODIES.filter(p => p.id.startsWith('xmas_'));
  assert.equal(xmasPresets.length, 7, 'Expected 7 authentic full Christmas carols');
  for (const preset of xmasPresets) {
    const parsed = parseTextMelody(preset.text);
    assert.ok(parsed.measures >= 8, `${preset.id}: expected full melody length >= 8 bars, got ${parsed.measures}`);
    if (preset.id === 'xmas_stille_nacht' || preset.id === 'xmas_o_tannenbaum') {
      assert.equal(preset.meter, '3/4');
      assert.equal(parsed.meter, '3/4');
      assert.equal(preset.suggestedTonic, preset.id === 'xmas_stille_nacht' ? 0 : 5);
    } else {
      assert.equal(preset.meter, '4/4');
      assert.equal(preset.suggestedTonic, 5, `${preset.id}: expected F major (5)`);
    }
    const res = await solveCounterpoint({
      fixedMelody: parsed,
      voiceRoles: { 0: 'melody', 1: 'sp2', 2: 'sp2', 3: 'sp2' },
      harmonicRhythm: preset.suggestedHarmonicRhythm || 'strict',
      mode: preset.suggestedMode || 'major',
      tonic: preset.suggestedTonic,
      autoTransposeCf: true,
      effort: 'fast',
    });
    assert.equal(res.validation.solverRedCount, 0, `${preset.id}: expected 0 solver RED (got ${res.validation.solverRedCount})`);
  }
}

console.log('PASS: test-tasks-1-5.mjs (3/4, SP5 final bar, capped idiom rewards, dynamic vocalRanges, 7 full Christmas carols)');
