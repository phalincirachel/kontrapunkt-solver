import assert from 'node:assert/strict';
import { parseMusicXMLMelody, parseTextMelody } from '../src/io/parsers.js';
import { exportMidiBytes, exportMusicXML, sliceVoiceIntoMeasures } from '../src/io/musicxml.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { earCost, roughMoments } from '../src/solver/ear.js';
import { computeMusicalityPenalty } from '../src/solver/musicality.js';
import { styleOf } from '../src/solver/refine.js';
import { buildKeyContext, detectKeyFromMelody } from '../src/theory/key.js';
import { buildPiece, buildVoiceTrack, fitMelodyToVoiceRange, normalizeFixedMelody } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';

const options = { mode: 'major', tonic: 0, effort: 'fast', autoTransposeCf: false };
const soprano = { 0: 'melody', 3: 'sp1' };
const spans = notes => notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps }));
const reds = validation => validation.violations.filter(issue => issue.severity === 'red');

const prepared = parseTextMelody('C5:Q. D5:E E5:H~ | E5:Q D5:H. | F5:H A5:H | D5:W | C5:W');
{
  // With three florid voices the original result moved from D5/C4 to E5/D4.
  // Judge both the audible result and the solver's own report on the way out.
  const deep = await solveCounterpoint({
    ...options, fixedMelody: prepared, effort: 'deep', autoTransposeCf: true,
    voiceRoles: { 0: 'cantus', 1: 'sp5', 2: 'sp5', 3: 'sp5' },
  });
  const p = deep.piece;
  const display = validatePiece(p, { dissonance: true });
  assert.deepEqual(spans(p.voices[0].notes), prepared.notes);
  assert.deepEqual(p.activeVoiceIds.map(id => p.voices[id].role), ['melody','sp5','sp5','sp5']);
  assert.deepEqual([display.redCount, display.yellowCount], [0, 0]);
  assert.deepEqual(deep.validation.violations, display.violations);
  assert.ok(display.greenCount <= 1 && display.greenCost <= 18 && display.strictNoteCount <= 2);
  assert.ok(computeMusicalityPenalty(p, display) <= 544 && earCost(p, display.nctMap) < 316);
  assert.ok(!roughMoments(p, display.nctMap).some(x => x.step === 4));
}
{
  // An imitation in the first pass must not veto an already clean second
  // pass. Only the extra repairs are compared against the previous winner.
  const deep = await solveCounterpoint({
    ...options, effort: 'deep', autoTransposeCf: true,
    fixedMelody: parseTextMelody('3/4 | C5:H D5:Q | E5:Q F5:Q E5:Q | G5:H E5:Q | D5:H. | C5:H.'),
    voiceRoles: { 0: 'sp3', 1: 'sp5', 2: 'sp2', 3: 'cantus' },
  });
  const display = validatePiece(deep.piece, { dissonance: true });
  assert.deepEqual([display.redCount, display.yellowCount], [0, 0]);
  assert.ok(styleOf(deep.piece) <= 4759); // what the second pass alone came to, by the measure for finished settings
}
{
  // The default study used to pass generation but show Y61 on beat 3 of bar 1.
  const progress = [];
  const deep = await solveCounterpoint({
    ...options, fixedMelody: prepared, effort: 'deep', autoTransposeCf: true,
    voiceRoles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
    onProgress: info => progress.push(info.percent),
  });
  const display = validatePiece(deep.piece, { dissonance: true });
  assert.equal(deep.effort, 'deep');
  assert.deepEqual(spans(deep.piece.voices[0].notes), prepared.notes);
  assert.deepEqual([display.redCount, display.yellowCount], [0, 0]);
  assert.ok(display.greenCount <= 5 && display.strictNoteCount <= 3);
  assert.equal(progress.at(-1), 100);
  assert.ok(progress.every((n,i) => !i || n >= progress[i-1]));
}
assert.deepEqual(prepared.notes.slice(0, 3), [
  { pitch: 72, startStep: 0, durationSteps: 3 },
  { pitch: 74, startStep: 3, durationSteps: 1 },
  { pitch: 76, startStep: 4, durationSteps: 6 },
]);
assert.throws(() => parseTextMelody('C5:W | D5:H | C5:W'), /vier Viertel/);
assert.throws(() => parseTextMelody('C5:W~ | D5:W | C5:W'), /gleicher Höhe/);
assert.throws(() => parseTextMelody('C5:W | D5:W | C5:W~'), /Überbindung offen/);
assert.throws(() => normalizeFixedMelody({ ...prepared, stepsPerQuarter: 4 }), /Achtelraster/);
assert.throws(() => normalizeFixedMelody({ ...prepared, notes: [prepared.notes[0], { ...prepared.notes[1], startStep: 2 }] }), /überlappen/);
assert.deepEqual(normalizeFixedMelody({ ...prepared, notes: prepared.notes.toReversed() }), prepared);

const pitchDistribution = (lowLength, highLength) => [
  { pitch: 36, startStep: 0, durationSteps: lowLength },
  { pitch: 37, startStep: lowLength, durationSteps: 1 },
  { pitch: 40, startStep: lowLength + 1, durationSteps: highLength },
];
assert.equal(fitMelodyToVoiceRange(pitchDistribution(32, 1), 0).shiftSemitones, 36);
assert.equal(fitMelodyToVoiceRange(pitchDistribution(1, 32), 0).shiftSemitones, 24);

const pickup = parseTextMelody('R:H. G4:Q | C5:H E5:H | D5:H. B4:Q | C5:W');
assert.equal(detectKeyFromMelody(pickup.notes, pickup.measures, pickup.stepsPerQuarter).root, 0);

const input = structuredClone(prepared);
const frames = [];
const result = await solveCounterpoint({ ...options, fixedMelody: input, voiceRoles: soprano,
  onPreview: frame => frames.push(structuredClone(frame)),
});
const { piece, validation } = result;
assert.deepEqual(input, prepared);
assert.deepEqual(reds(validation), []);
assert.deepEqual(spans(piece.voices[0].notes), prepared.notes);
assert.equal(piece.voices[0].atStep[8].isOnset, false);
assert.equal(validation.nctMap.get(0)[2].type, 'suspension');
assert.equal(validation.nctMap.get(0)[2].resPitch, 74);
assert.ok(frames.length > 0);
for (const frame of frames) {
  assert.equal(frame.piece.stepsPerQuarter, 2);
  assert.deepEqual(spans(frame.piece.voices[0].notes), prepared.notes);
}

const xml = exportMusicXML(piece);
assert.match(xml, /<type>quarter<\/type>\s*<dot\/>/);
assert.match(xml, /<tie type="start"\/>/);
assert.match(xml, /<tie type="stop"\/>/);
assert.deepEqual(parseMusicXMLMelody(xml), prepared);
assert.throws(() => parseMusicXMLMelody(xml.replace('<beats>4</beats>', '<beats>5</beats>')), /4\/4- oder 3\/4-Takt/);
assert.throws(() => parseMusicXMLMelody(xml.replace('<beats>4</beats>', '<beats>3</beats>')), /3\/4-Takt/);
assert.equal(new TextDecoder().decode(exportMidiBytes(piece).slice(0, 4)), 'MThd');

const partialPickup = `<score-partwise><part id="P1">
  <measure number="0" implicit="yes"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration></note></measure>
  <measure number="1"><note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration></note></measure>
  <measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>8</duration></note></measure>
  <measure number="3"><note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration></note></measure>
</part></score-partwise>`;
assert.deepEqual(parseMusicXMLMelody(partialPickup), { ...parseTextMelody('R:H. G4:Q | C5:W | D5:W | C5:W'), pickupSteps: 2 });
assert.deepEqual(parseMusicXMLMelody(partialPickup), parseTextMelody('G4:Q | C5:W | D5:W | C5:W'));

const acrossMidpoint = buildVoiceTrack(0, 'melody', [{ pitch: 72, startStep: 3, durationSteps: 3 }], 1, 2);
const notes = sliceVoiceIntoMeasures(acrossMidpoint, 1)[0].filter(event => !event.isRest);
assert.deepEqual(notes.map(note => [note.type, note.dot, note.tieStart, note.tieStop]), [
  ['eighth', false, true, false], ['quarter', false, false, true],
]);

const collision = piece.voices[3].notes.map(note => ({ ...note, pitch: note.startStep === 8 ? 86 : note.pitch }));
const collisionPiece = buildPiece({ ...piece, voices: { ...piece.voices, 3: { role: 'sp1', notes: collision } } });
assert.ok(reds(validatePiece(collisionPiece)).some(issue => issue.code === 'R65_SUS_CLASH' && issue.step === 8));

const context = buildKeyContext(0, 'major');
const chord = context.chords.find(item => item.label === 'I');
const fourthAfterRelease = buildPiece({ measures: 3, keyCtx: context, stepsPerQuarter: 2,
  harmonies: [0, 8, 16].map(startStep => ({ startStep, endStep: startStep + 8, chord })),
  voices: {
    1: { role: 'sp1', notes: [{ pitch: 60, startStep: 0, durationSteps: 8 }] },
    2: { role: 'sp1', notes: [{ pitch: 55, startStep: 0, durationSteps: 8 }] },
    3: { role: 'melody', notes: [{ pitch: 48, startStep: 0, durationSteps: 2 }, { pitch: 48, startStep: 4, durationSteps: 4 }] },
  },
});
assert.ok(reds(validatePiece(fourthAfterRelease)).some(issue => issue.code === 'R54_FOURTH' && issue.step === 2));

const disbalance = durationSteps => buildPiece({ ...fourthAfterRelease, voices: {
  0: { role: 'melody', notes: [{ pitch: 81, startStep: 0, durationSteps }] },
  3: { role: 'sp1', notes: [0, 8, 16].map(startStep => ({ pitch: 41, startStep, durationSteps: 8 })) },
} });
assert.ok(!validatePiece(disbalance(12)).violations.some(issue => issue.code === 'R11_DISBAL_RED'));
assert.ok(validatePiece(disbalance(13)).violations.some(issue => issue.code === 'R11_DISBAL_RED' && issue.severity === 'yellow'));

const separatedOctaves = buildPiece({ measures: 3, stepsPerQuarter: 2, keyCtx: context,
  harmonies: [chord, chord, context.chords.find(item => item.label === 'V')]
    .map((harmony, i) => ({ startStep: i * 8, endStep: (i + 1) * 8, chord: harmony })),
  voices: {
    0: { role: 'melody', notes: [{ pitch: 72, startStep: 0, durationSteps: 8 }, { pitch: 79, startStep: 16, durationSteps: 8 }] },
    3: { role: 'sp1', notes: [48, 52, 43].map((pitch, bar) => ({ pitch, startStep: bar * 8, durationSteps: 8 })) },
  },
});
assert.ok(!reds(validatePiece(separatedOctaves)).some(issue => issue.code === 'R42_PAR_5_8' && issue.step === 16));

const chromaticInput = parseTextMelody('C5:W | F#5:Q F5:H. | C5:W | D5:W | C5:W');
const withChromatic = await solveCounterpoint({ ...options, fixedMelody: chromaticInput, voiceRoles: soprano });
assert.equal(withChromatic.validation.solverRedCount, 0);
assert.deepEqual(withChromatic.validation.inputWarnings.map(warning => warning.code), ['INPUT_CHROMATIC']);
assert.deepEqual(spans(withChromatic.piece.voices[0].notes), chromaticInput.notes);

const needsSplit = parseTextMelody('E5:W | C5:H G4:Q B4:Q | A4:H F4:H | D5:W | C5:W');
const freeRoles = { 0: 'melody', 3: 'sp2' };
const free = await solveCounterpoint({ ...options, fixedMelody: needsSplit, voiceRoles: freeRoles, harmonicRhythm: 'half-bars' });
assert.deepEqual(reds(free.validation), []);
assert.equal(free.validation.validStrict, false);
assert.ok(free.validation.styleExceptions.some(issue => issue.step === 12));
assert.ok(reds(validatePiece({ ...free.piece, harmonicRhythm: 'strict' })).some(issue => issue.code === 'R57_CADENCE' && issue.step === 12));

const strict = await solveCounterpoint({ ...options, fixedMelody: needsSplit, voiceRoles: freeRoles });
assert.ok(reds(strict.validation).some(issue => issue.code === 'R06_NCT' && issue.voices.includes(0)));
assert.equal(strict.validation.inputWarnings.length, 0);

const bassPickup = parseTextMelody('R:H C3:H | F3:H R:Q A3:Q | D3:H F3:H | G3:W | C3:H R:H');
const bass = await solveCounterpoint({ ...options, fixedMelody: bassPickup, voiceRoles: { 0: 'sp4', 3: 'cantus' } });
assert.deepEqual(reds(bass.validation), []);
assert.deepEqual(spans(bass.piece.voices[3].notes), bassPickup.notes);
assert.equal(bass.piece.voices[0].firstOnsetStep, 0);
assert.equal(bass.piece.voices[3].atStep[12], null);
assert.deepEqual(bass.validation.inputWarnings.map(warning => warning.code), ['INPUT_REST', 'INPUT_END_LENGTH']);

const quarterInput = { measures: 4, stepsPerQuarter: 1, notes: [72, 76, 74, 72].map((pitch, bar) => ({
  pitch, startStep: bar * 4, durationSteps: 4,
})) };
const quarter = await solveCounterpoint({ ...options, fixedMelody: quarterInput, voiceRoles: soprano });
assert.deepEqual(spans(quarter.piece.voices[0].notes), quarterInput.notes.map(note => ({
  ...note, startStep: note.startStep * 2, durationSteps: note.durationSteps * 2,
})));

await assert.rejects(() => solveCounterpoint({ ...options, fixedMelody: prepared, voiceRoles: soprano, shouldCancel: () => true }), /Abgebrochen/);
console.log('PASS: test-fixed-melody.mjs (rhythm, ties, actual bass, input diagnostics, harmonic splits and export)');
