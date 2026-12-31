/**
 * The writer (src/solver/writer.js) has quick rules of its own to sort out hopeless beginnings. They may only say
 * earlier what the checker says anyway: whatever the checker finds clean has to pass them. And what the writer hands in
 * has no warning and keeps the note values that were chosen. It must not overlook a clean setting either: where few
 * voices leave little choice, it finds what there is, says when there is nothing, and only then resorts to a warning.
 */
import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES } from '../src/io/parsers.js';
import { writeClean } from '../src/solver/rewrite.js';
import { WAYS_OUT, createWriter } from '../src/solver/writer.js';
import { buildKeyContext, detectKeyFromMelody } from '../src/theory/key.js';
import { buildPiece, fitCantusToVoiceRange } from '../src/theory/score.js';
import { detectAutoPickup, makeMelodyInput, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { validatePiece } from '../src/validator/validator.js';
import { noteValues } from './note-values.mjs';
import { generator } from './fixtures/unseen.mjs';

const { error } = console;
console.error = (...message) => { throw new Error(message.map(part => part?.stack ?? part).join(' ')); }; // no failure goes unnoticed
const random = generator(31), pick = list => list[Math.floor(random() * list.length)];
const isGiven = track => track.role === 'cantus' || track.role === 'melody';

/** An empty page: the given line, the roles of the others, one chord per bar that the writer replaces. */
function pageOf(id, roles) {
  const given = Object.keys(roles).find(voice => roles[voice] === 'cantus'), preset = PRESET_CANTUS_FIRMI.find(entry => entry.id === id);
  if (preset) return cantusPage(preset.pitches, preset.suggestedMode, roles);
  return songPage(id, roles, given);
}
function cantusPage(line, mode, roles) {
  const given = Object.keys(roles).find(voice => roles[voice] === 'cantus'), { pitches } = fitCantusToVoiceRange(line, Number(given), true, roles);
  const keyCtx = buildKeyContext(pitches.at(-1) % 12, mode), measures = pitches.length;
  return buildPiece({ measures, keyCtx, harmonies: pitches.map((_, bar) => ({ chord: keyCtx.chords[0], startStep: bar * 4, endStep: bar * 4 + 4 })),
    voices: Object.fromEntries(Object.entries(roles).map(([voice, role]) => [voice, { role, notes: voice === given ? pitches.map((pitch, bar) => ({ pitch, startStep: bar * 4, durationSteps: 4 })) : [] }])) });
}
function songPage(id, roles, given) {
  const preset = PRESET_MELODIES.find(entry => entry.id === id), { fixedMelody: song } = makeMelodyInput(detectAutoPickup(parseMelodyDraft(preset.text)), false), bar = (preset.meter === '3/4' ? 3 : 4) * song.stepsPerQuarter;
  const keyCtx = detectKeyFromMelody(song.notes, song.measures, song.stepsPerQuarter, preset.suggestedMode, preset.suggestedTonic ?? 'auto', song.meter ?? '4/4');
  return buildPiece({ measures: song.measures, keyCtx, stepsPerQuarter: song.stepsPerQuarter, meter: song.meter ?? '4/4', pickupSteps: song.pickupSteps, finalSteps: song.finalSteps, harmonicRhythm: preset.suggestedHarmonicRhythm ?? 'strict',
    harmonies: Array.from({ length: song.measures }, (_, m) => ({ chord: keyCtx.chords[0], startStep: m * bar, endStep: m * bar + bar })),
    voices: Object.fromEntries(Object.entries(roles).map(([voice, role]) => [voice, voice === given ? { role: 'melody', notes: song.notes } : { role, notes: [] }])) });
}

const clean = (piece, sparing) => {
  if (validatePiece(piece, { skipDetails: true, maxRedCount: 0 }).redCount) return false; // most are out at once
  const v = validatePiece(piece, { dissonance: true, sparing, skipDetails: true });
  return !v.redCount && !v.yellowCount;
};
let followed = 0;
for (const [id, roles] of [
  ['fux_d_dorian', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }],
  ['a_melodic_minor', { 0: 'sp3', 1: 'sp2', 2: 'cantus', 3: 'sp1' }],
  ['c_major_classic', { 0: 'cantus', 1: 'sp4', 2: 'sp3', 3: 'sp1' }],
  ['e_phrygian_fux', { 0: 'cantus', 4: 'sp1', 1: 'sp2', 2: 'sp1', 3: 'sp1' }],
  ['xmas_o_du_froehliche', { 0: 'cantus', 1: 'sp2', 2: 'sp2', 3: 'sp2' }],
]) {
  const page = pageOf(id, roles), { settings, sparing } = await writeClean(page, { effort: 'fast' }), name = `${id} ${Object.values(roles)}`;
  assert.ok(settings.length > 0, `${name}: nothing found`);
  for (const { piece } of settings) {
    assert.ok(clean(piece, sparing), name);
    assert.deepEqual(noteValues(piece), { wrong: [], divided: 0 }, name);
  }
  // Change single notes, from one clean score to the next. All of them must pass the quick rules from beginning to end.
  for (let { piece } of settings.slice(0, 4)) for (let i = 0; i < 400; i++) {
    const voice = pick(piece.activeVoiceIds.filter(v => !isGiven(piece.voices[v]))), { role, notes } = piece.voices[voice], at = Math.floor(random() * notes.length);
    const pitch = notes[at].pitch + pick([-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]);
    const changed = buildPiece({ ...piece, voices: { ...piece.voices, [voice]: { role, notes: notes.map((note, n) => ({ pitch: n === at ? pitch : note.pitch, startStep: note.startStep, durationSteps: note.durationSteps })) } } });
    if (!clean(changed, false)) continue;
    piece = changed;
    for (const strict of [true, false]) {
      if (strict && !clean(changed, true)) continue;
      followed++;
      const why = {}, objection = createWriter(changed, { slots: false, lowest: false, sparing: strict, why }).follow(changed);
      if (objection) assert.fail(`${name}: the checker accepts this score, the writer refuses it at step ${objection.t}: ${objection.reason} ${Object.keys(why)} ${JSON.stringify(changed.activeVoiceIds.map(v => changed.voices[v].notes.map(note => note.pitch)))}`);
    }
  }
}

// Few voices, little choice: there is a clean setting, but a hasty search passes it by.
for (const [mode, line, roles] of [
  ['phrygian', [57, 55, 53, 58, 57, 64, 62, 58, 57], { 0: 'sp1', 1: 'sp1', 2: 'cantus', 3: 'sp4' }],
  ['lydian', [58, 57, 55, 57, 53, 62, 58, 57, 58, 53, 55, 53, 60, 58], { 0: 'cantus', 3: 'sp4' }],
  ['melodic_minor', [57, 59, 64, 62, 66, 68, 69, 71, 67, 65, 64, 59, 57], { 0: 'cantus', 3: 'sp4' }],
  ['mixolydian', [62, 59, 57, 59, 60, 62, 66, 67, 69, 66, 64, 62], { 0: 'cantus', 1: 'sp1', 3: 'sp4' }],
]) {
  const { settings } = await writeClean(cantusPage(line, mode, roles), { effort: 'standard' });
  assert.ok(settings.some(({ piece }) => clean(piece, false)), `${mode} ${Object.values(roles)}: overlooked`);
}
// Every way has been tried here (the complete count agrees): there is no clean setting. The writer says so, and what it
// hands in instead has a single warning, one of those that count as a way out.
{
  const page = pageOf('a_melodic_minor', { 0: 'sp1', 1: 'cantus', 3: 'sp2' }), first = await writeClean(page, { effort: 'standard' });
  assert.equal(first.settings.length, 0);
  assert.ok(first.barred.size > 0, 'the writer knows that nothing is left to try');
  const { settings } = await writeClean(page, { effort: 'standard', last: true, barred: first.barred });
  assert.equal(settings[0]?.warnings, 1);
  for (const { piece } of settings) {
    const { redCount, violations } = validatePiece(piece, { dissonance: true });
    assert.equal(redCount, 0);
    assert.ok(violations.filter(({ severity }) => severity === 'yellow').every(({ code }) => WAYS_OUT.has(code)));
  }
}
console.error = error;
assert.ok(followed > 100, `only ${followed} clean scores to compare with`);
console.log(`PASS: the writer's quick rules agree with the checker on ${followed} scores`);
