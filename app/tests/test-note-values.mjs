/** §17: whoever chooses halves hears halves. The validator and an independent check must agree on every note. */
import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { buildPiece } from '../src/theory/score.js';
import { detectAutoPickup, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { validatePiece } from '../src/validator/validator.js';
import { noteValues } from './note-values.mjs';

const rhythmFindings = piece => validatePiece(piece, { dissonance: true }).violations.filter(({ code }) => code === 'R17_RHYTHM' || code === 'Y17_DIVIDED');
const song = (id, voiceRoles) => {
  const preset = PRESET_MELODIES.find(entry => entry.id.endsWith(id));
  return { fixedMelody: detectAutoPickup(parseMelodyDraft(preset.text)), voiceRoles, meter: preset.meter, mode: preset.suggestedMode,
    tonic: preset.suggestedTonic, harmonicRhythm: preset.suggestedHarmonicRhythm, effort: 'fast' };
};
const cantus = (id, voiceRoles) => {
  const preset = PRESET_CANTUS_FIRMI.find(entry => entry.id === id);
  return { cantusPitches: preset.pitches, voiceRoles, mode: preset.suggestedMode, tonic: preset.suggestedTonic ?? 'auto', effort: 'fast' };
};

for (const [name, input] of Object.entries({
  'O du fröhliche, alles in Halben': song('o_du_froehliche', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }),
  'Morgen kommt der Weihnachtsmann, alles in Halben': song('morgen_weihnachtsmann', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }),
  'Stille Nacht im 3/4-Takt, Viertel': song('stille_nacht', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }),
  'Stille Nacht im Rhythmus der Melodie': song('stille_nacht', { 0: 'cantus', 1: 'iso', 2: 'iso', 3: 'iso' }),
  'Es ist ein Ros, Ganze, Halbe und Viertel': song('es_ist_ein_ros', { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' }),
  'Fux in d-Moll, wie der Cantus': cantus('fux_d_minor', { 0: 'cantus', 1: 'iso', 2: 'iso', 3: 'iso' }),
  'Fux in d-Moll, alles in Halben': cantus('fux_d_minor', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }),
  'Fux dorisch, Ganze, Halbe und Viertel': cantus('fux_d_dorian', { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' }),
})) {
  const { piece } = await solveCounterpoint(input), found = noteValues(piece);
  assert.deepEqual(found.wrong, [], name);
  const divided = rhythmFindings(piece);
  assert.ok(divided.every(({ code }) => code === 'Y17_DIVIDED') && divided.length === found.divided, `${name}: every divided whole note is reported`);

  // Hold a note over the next one, or strike it twice: both judges have to notice.
  const bar = piece.totalSteps / piece.measures;
  for (const id of piece.activeVoiceIds) {
    const { role, notes } = piece.voices[id];
    if (role === 'cantus' || role === 'melody') continue;
    const changed = list => buildPiece({ ...piece, voices: Object.fromEntries(piece.activeVoiceIds.map(v => [v, { role: piece.voices[v].role, notes: v === id ? list : piece.voices[v].notes }])) });
    const plain = notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps }));
    for (let i = 1; i < notes.length - 2; i++) {
      if (notes[i].startStep < bar) continue; // an upbeat has its own length
      const held = [...plain.slice(0, i), { ...plain[i], durationSteps: plain[i].durationSteps + plain[i + 1].durationSteps }, ...plain.slice(i + 2)];
      const half = plain[i].durationSteps / 2, struckTwice = [...plain.slice(0, i), { ...plain[i], durationSteps: half }, { ...plain[i], startStep: plain[i].startStep + half, durationSteps: half }, ...plain.slice(i + 1)];
      for (const [what, list] of [['gehalten', held], ...(Number.isInteger(half) ? [['zweimal angeschlagen', struckTwice]] : [])]) {
        const other = changed(list), { wrong, divided: parts } = noteValues(other);
        const reported = rhythmFindings(other).filter(({ voices }) => voices.includes(id));
        assert.equal(reported.length > 0, wrong.length > 0 || parts > 0, `${name}: Stimme ${id}, Note ${i + 1} ${what}`);
      }
    }
  }
}
console.log('PASS: the voices keep the note values that were chosen');
