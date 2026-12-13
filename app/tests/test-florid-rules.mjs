import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { exportMidiBytes, exportMusicXML, sliceVoiceIntoMeasures } from '../src/io/musicxml.js';
import { validatePiece } from '../src/validator/validator.js';

const keyCtx = buildKeyContext(0, 'major');
const chord = label => {
  const found = keyCtx.chords.find(candidate => candidate.label === label);
  assert.ok(found, label);
  return found;
};
const makeNotes = rows => rows.map(([startStep, durationSteps, pitch]) => ({ startStep, durationSteps, pitch }));
const melody = [[4, 4, 79], [8, 6, 76], [14, 1, 74], [15, 1, 72], [16, 4, 71], [20, 4, 74], [24, 8, 72]];
const build = (soprano, bass = [48, 48, 43, 48], labels = ['I', 'I', 'V', 'I']) => buildPiece({
  measures: 4, keyCtx, stepsPerQuarter: 2,
  harmonies: labels.map((label, m) => ({ startStep: m * 8, endStep: (m + 1) * 8, chord: chord(label) })),
  voices: {
    0: { role: 'sp5', notes: makeNotes(soprano) },
    3: { role: 'cantus', notes: makeNotes(bass.map((pitch, m) => [m * 8, 8, pitch])) },
  },
});

const piece = build(melody);
const validation = validatePiece(piece);
assert.deepEqual(validation.violations.filter(issue => issue.severity === 'red'), []);
assert.equal(validation.nctMap.get(0)[2].type, 'passing');
assert.equal(piece.voices[0].atStep[15].isOnset, true);
assert.ok(!validation.violations.some(issue => issue.code.startsWith('Y21_SP5')));

// §21/§25 report a leap between the quavers, at the exact eighth-grid position.
const inappropriateQuaver = melody.map(row => row[0] === 15 ? [15, 1, 77] : row);
const quaverIssue = validatePiece(build(inappropriateQuaver)).violations.find(issue => issue.code === 'Y21_SP5_QUAVERS');
assert.equal(quaverIssue.step, 14);
assert.equal(quaverIssue.severity, 'yellow');

// The final whole note is the norm. §19 assigns a yellow warning to other SP5 endings.
const alternateEnding = [...melody.slice(0, -1), [24, 4, 72], [28, 4, 76]];
const endingValidation = validatePiece(build(alternateEnding));
assert.ok(endingValidation.violations.some(issue => issue.code === 'Y19_SP5_END' && issue.severity === 'yellow'));
assert.ok(!endingValidation.violations.some(issue => issue.code === 'R17_RHYTHM'));

// §66 permits a neighboring tone on the downbeat when the harmony repeats.
const downbeatNeighbor = build([melody[0], [8, 2, 77], [10, 2, 79], [12, 2, 72], [14, 2, 76], ...melody.slice(4)]);
const neighborValidation = validatePiece(downbeatNeighbor);
assert.equal(neighborValidation.nctMap.get(0)[1].type, 'neighbor');
assert.ok(neighborValidation.violations.some(issue => issue.code === 'Y66_SP5_DOWNBEAT' && issue.step === 8));

// §64: an E–D suspension with two stepwise quaver ornaments, D–C–D.
const suspension = build([[4, 6, 76], [10, 1, 74], [11, 1, 72], [12, 4, 74], [16, 4, 71], [20, 4, 74], [24, 8, 72]],
  [48, 43, 43, 48], ['I', 'V', 'V', 'I']);
const suspensionValidation = validatePiece(suspension);
const analyzed = suspensionValidation.nctMap.get(0);
assert.equal(analyzed[0].type, 'suspension');
assert.equal(analyzed[0].susStep, 8);
assert.equal(analyzed[0].resSpanIndex, 3);
assert.equal(analyzed[2].type, 'suspension-ornament');
assert.equal(suspension.voices[0].atStep[8].isOnset, false);
assert.ok(suspensionValidation.violations.some(issue => issue.code === 'Y63_SP5_RES'));
const ornamentSlices = sliceVoiceIntoMeasures(suspension.voices[0], suspension.measures);
assert.equal(ornamentSlices[0].at(-1).tieStart, true);
assert.equal(ornamentSlices[1][0].tieStop, true);
assert.ok(exportMusicXML(suspension, 'satb').includes('<tie type="stop"/>'));

// §21's five-quarter transcription resolves as one tied and three articulated quarters.
const fourQuarters = build([[4, 6, 76], [10, 2, 74], [12, 2, 71], [14, 2, 74], [16, 4, 71], [20, 4, 74], [24, 8, 72]],
  [48, 43, 43, 48], ['I', 'V', 'V', 'I']);
const regularSuspension = validatePiece(fourQuarters);
assert.equal(regularSuspension.nctMap.get(0)[0].type, 'suspension');
assert.ok(!regularSuspension.violations.some(issue => issue.code === 'Y21_SP5_RHYTHM' && issue.step === 8));

// §42: at step 15, fifths in two moving voices are just as audible as at a quarter boundary.
const fifths = buildPiece({
  ...piece,
  voices: {
    ...piece.voices,
    2: { role: 'sp5', notes: makeNotes([[12, 2, 55], [14, 1, 55], [15, 1, 53], [16, 8, 55], [24, 8, 52]]) },
  },
});
const fifth = validatePiece(fifths).violations.find(issue => issue.code === 'R42_PAR_5_8' && issue.step === 15 && issue.voices.includes(2));
assert.equal(fifth.location, 'Takt 2, Schlag 4 und');

// §50 permits a short crossing of neighbouring parts in a three-part texture.
const crossingVoices = {
  2: { role: 'sp5', notes: makeNotes([[8, 5, 59], [13, 1, 52], [14, 2, 55]]) },
  3: { role: 'sp1', notes: makeNotes([[8, 8, 55]]) },
};
const threeParts = buildPiece({ ...piece, voices: { 0: piece.voices[0], ...crossingVoices } });
const shortCrossing = validatePiece(threeParts).violations.find(issue => issue.code === 'G50_CROSSING');
assert.equal(shortCrossing.step, 13);
assert.equal(shortCrossing.severity, 'green');
assert.deepEqual(shortCrossing.voices, [2, 3]);

const twoParts = buildPiece({ ...piece, voices: crossingVoices });
assert.ok(validatePiece(twoParts).violations.some(issue => issue.code === 'R50_CROSS_RED' && issue.step === 13));

// §58 requires an attack at a change of harmony, including inside the penultimate bar.
const splitHarmonies = [...piece.harmonies.slice(0, 2),
  { startStep: 16, endStep: 22, chord: chord('V') },
  { startStep: 22, endStep: 24, chord: chord('V6') },
  piece.harmonies.at(-1),
].map(harmony => ({ ...harmony }));
const split = buildPiece({ ...piece, harmonies: splitHarmonies });
assert.ok(validatePiece(split).violations.some(issue => issue.code === 'R58_AMBIGUOUS' && issue.step === 22));

// Dotted halves and quavers fill exactly eight divisions in every exported measure.
const xml = exportMusicXML(piece, 'satb');
assert.ok(xml.includes('<divisions>2</divisions>'));
assert.ok(xml.includes('<duration>6</duration><type>half</type><dot/>'));
assert.equal((xml.match(/<type>eighth<\/type>/g) ?? []).length, 2);
const xmlMeasures = [...xml.matchAll(/<measure\b[^>]*>(.*?)<\/measure>/g)];
assert.equal(xmlMeasures.length, 8);
for (const measure of xmlMeasures) {
  const duration = [...measure[1].matchAll(/<duration>(\d+)<\/duration>/g)].reduce((sum, match) => sum + Number(match[1]), 0);
  assert.equal(duration, 8);
}
assert.ok(exportMusicXML(piece, 'piano').includes('<backup><duration>8</duration></backup>'));

// Read the MIDI note-on ticks in the first voice after the conductor track.
function midiOnsets(score) {
  const midi = Buffer.from(exportMidiBytes(score, 120));
  assert.equal(midi.readUInt16BE(12), 480);
  const start = 22 + midi.readUInt32BE(18);
  const end = start + 8 + midi.readUInt32BE(start + 4);
  let position = start + 8;
  let tick = 0;
  const onsets = [];
  while (position < end) {
    let byte;
    let delta = 0;
    do {
      byte = midi[position++];
      delta = (delta << 7) + (byte & 127);
    } while (byte & 128);
    tick += delta;
    const status = midi[position++];
    if (status === 0xff) {
      const type = midi[position++];
      if (type === 0x2f) break;
      assert.equal(type, 3, 'Expected a track name before the notes');
      const length = midi[position++];
      assert.ok(length < 128);
      position += length;
      continue;
    }
    if ((status & 0xf0) === 0xc0) { position++; continue; }
    const pitch = midi[position++];
    const velocity = midi[position++];
    if ((status & 0xf0) === 0x90 && velocity > 0) onsets.push([tick, pitch]);
  }
  return onsets;
}

assert.deepEqual(midiOnsets(piece), melody.map(([start, , pitch]) => [start * 240, pitch]));
assert.ok(midiOnsets(suspension).every(([tick]) => tick !== 8 * 240));
console.log('PASS: test-florid-rules.mjs (rhythm, suspension ornaments, eighth-position parallels, SATB/Piano XML and MIDI)');
