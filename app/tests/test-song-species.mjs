/** Strict species under a song: what the song's own harmony asks for is allowed there, and only there. */
import assert from 'node:assert/strict';
import { PRESET_MELODIES } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { detectAutoPickup, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { validatePiece } from '../src/validator/validator.js';

const keyCtx = buildKeyContext(0, 'major');
const chord = label => keyCtx.chords.find(entry => entry.label === label);
/** Notes and chords one after the other, in quarters. */
const line = list => { let step = 0; return list.map(([pitch, durationSteps]) => ({ pitch, durationSteps, startStep: (step += durationSteps) - durationSteps })); };
const harmonies = list => { let step = 0; return list.map(([label, length]) => ({ chord: chord(label), startStep: step, endStep: step += length })); };
const piece = (measures, chords, voices) => buildPiece({ measures, keyCtx, harmonies: harmonies(chords),
  voices: Object.fromEntries(Object.entries(voices).map(([id, [role, notes]]) => [id, { role, notes: line(notes) }])) });
const found = (score, code) => validatePiece(score).violations.filter(issue => issue.code === code);

// §17 The whole note of species 1 divides only where the song brings a new chord, and not without a word.
{
  const chords = [['I', 4], ['IV', 2], ['V', 2], ['I', 4]];
  const song = ['melody', [[64, 2], [67, 2], [69, 2], [67, 2], [67, 4]]];
  const divided = [[48, 4], [53, 2], [55, 2], [48, 4]];
  const underSong = piece(3, chords, { 0: song, 3: ['sp1', divided] });
  assert.deepEqual(found(underSong, 'R17_RHYTHM'), []);
  assert.deepEqual(found(underSong, 'Y17_DIVIDED').map(issue => [issue.severity, issue.step]), [['yellow', 6]]);
  assert.ok(found(piece(3, [['I', 4], ['IV', 4], ['I', 4]], { 0: song, 3: ['sp1', divided] }), 'R17_RHYTHM').length > 0,
    'without a new chord the whole note stays whole');
  assert.ok(found(piece(3, chords, { 0: ['cantus', [[64, 4], [69, 4], [67, 4]]], 3: ['sp1', divided] }), 'R17_RHYTHM').length > 0,
    'against a cantus in whole notes species 1 is note against note');
}

// §17 A second broken syncopation within ten bars is reported in yellow, as the rule says; the first one is green.
{
  const measures = 9;
  // Half notes tied over every barline, struck again at the given bars.
  const score = (...struckAgain) => {
    const notes = [{ pitch: 72, startStep: 2, durationSteps: 2 }];
    for (let bar = 1; bar < measures - 1; bar++) {
      const pitch = notes.at(-1).pitch, next = pitch === 72 ? 67 : 72;
      if (struckAgain.includes(bar)) notes.push({ pitch: 64, startStep: bar * 4, durationSteps: 2 });
      else notes.at(-1).durationSteps += 2;
      notes.push({ pitch: next, startStep: bar * 4 + 2, durationSteps: 2 });
    }
    notes.push({ pitch: 72, startStep: (measures - 1) * 4, durationSteps: 4 });
    return buildPiece({ measures, keyCtx, harmonies: harmonies(Array.from({ length: measures }, () => ['I', 4])),
      voices: { 0: { role: 'sp4', notes }, 3: { role: 'cantus', notes: line(Array.from({ length: measures }, () => [48, 4])) } } });
  };
  const series = (...bars) => found(score(...bars), 'Y17_SYNC_SERIES').map(issue => issue.severity);
  assert.deepEqual(series(2), []);
  assert.deepEqual(series(2, 4), ['yellow']);
  assert.deepEqual(series(2, 4, 6), ['yellow', 'yellow']);
}

// §69 The Renaissance cambiata: a light dissonance left by a third to a chord tone, then a step back.
{
  const chords = [['I', 4], ['I', 4], ['IV', 4], ['I', 4]];
  const bass = ['cantus', [[48, 4], [48, 4], [53, 4], [48, 4]]];
  const cambiata = [[76, 4], [72, 2], [71, 1], [67, 1], [69, 4], [67, 4]];
  const nonChord = (notes, role = 'sp5') => found(piece(4, chords, { 0: [role, notes], 3: bass }), 'R06_NCT').filter(issue => issue.step >= 4 && issue.step < 8);
  assert.deepEqual(nonChord(cambiata), []);
  assert.ok(nonChord(cambiata, 'sp3').length > 0, 'only free rhythm knows this figure');
  assert.ok(nonChord([[76, 4], [72, 1], [71, 2], [67, 1], [69, 4], [67, 4]]).length > 0, 'the dissonance is short');
  assert.ok(nonChord([[76, 3], [72, 1], [71, 1], [67, 3], [69, 4], [67, 4]]).length > 0, 'and never on the downbeat');
}

// §8 Below four voices the closing dominant may keep the seventh that the song sings.
{
  const chords = [['I', 4], ['V7', 4], ['I', 4]];
  const voices = song => ({ 0: ['melody', song], 1: ['sp1', [[60, 4], [59, 4], [60, 4]]], 3: ['sp1', [[48, 4], [43, 4], [48, 4]]] });
  assert.deepEqual(found(piece(3, chords, voices([[67, 2], [64, 2], [65, 2], [65, 2], [64, 4]])), 'R08_CHORD'), []);
  assert.ok(found(piece(3, chords, voices([[67, 2], [64, 2], [62, 2], [62, 2], [64, 4]])), 'R08_CHORD').length > 0);
}

// Mixed species under songs that change their harmony inside the bar.
for (const [id, voiceRoles] of [
  ['tannenbaum', { 0: 'melody', 1: 'sp1', 2: 'sp3', 3: 'sp1' }],
  ['innsbruck', { 0: 'melody', 3: 'sp4' }],
  ['stille_nacht', { 0: 'melody', 2: 'sp2', 3: 'sp1' }],
]) {
  const preset = PRESET_MELODIES.find(entry => entry.id.includes(id));
  const result = await solveCounterpoint({ fixedMelody: detectAutoPickup(parseMelodyDraft(preset.text)), voiceRoles, meter: preset.meter,
    mode: preset.suggestedMode, tonic: preset.suggestedTonic, harmonicRhythm: preset.suggestedHarmonicRhythm, effort: 'fast' });
  const red = validatePiece(result.piece, { dissonance: true }).violations.filter(issue => issue.severity === 'red');
  assert.deepEqual(red.map(issue => [issue.code, issue.location]), [], id);
}
console.log('PASS: strict species under songs');
