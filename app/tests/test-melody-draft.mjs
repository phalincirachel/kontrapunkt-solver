import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import {
  changeDraftMeter, draftFromPitches, editTie, formatMelodyDraft, insertDraftBar, makeMelodyInput, parseMelodyDraft,
  removeDraftBar, transposeDraft, writeDraftEvent,
} from '../src/ui/melodyDraft.js';

const plain = parseMelodyDraft('C4 D4 E4');
const whole = parseMelodyDraft('C4:W | D4:W | E4:W');
assert.deepEqual(makeMelodyInput(plain), { cantusPitches: [60, 62, 64] });
assert.deepEqual(makeMelodyInput(whole), makeMelodyInput(plain));
assert.equal(formatMelodyDraft(parseMelodyDraft('Db4 H4 B4')), 'Db4 B4 Bb4');
assert.throws(() => parseMelodyDraft('C4 nope'), /kein Notenname/);
assert.throws(() => makeMelodyInput(parseMelodyDraft('C4:Q')), /mindestens 3/);

const florid = parseMelodyDraft('R:H C5:H~ | C5:Q D5:H. | C5:H');
assert.equal(formatMelodyDraft(florid), 'R:H C5:H~ | C5:Q D5:H. | C5:H R:H');
assert.deepEqual(parseMelodyDraft(formatMelodyDraft(florid)), florid);
assert.equal(makeMelodyInput(florid, true).harmonicRhythm, 'half-bars');
assert.equal(makeMelodyInput(florid, false).harmonicRhythm, 'strict');
assert.deepEqual(makeMelodyInput(florid).fixedMelody, florid);

const blank = draftFromPitches([]);
const withRest = writeDraftEvent(blank, 0, 3, null);
const withNote = writeDraftEvent(withRest, 3, 5, { pitch: 72 });
assert.deepEqual(withNote.notes, [{ pitch: 72, startStep: 3, durationSteps: 5 }]);
assert.deepEqual(parseMelodyDraft(formatMelodyDraft(withNote)), withNote);
assert.throws(() => writeDraftEvent(withNote, 2, 4, { pitch: 74 }), /bereits eine Note/);
assert.deepEqual(withRest.notes, []);

const untied = parseMelodyDraft('C5:H E5:H | E5:H D5:H | C5:W');
const tied = editTie(untied, 4, 4);
assert.equal(formatMelodyDraft(tied), 'C5:H E5:H~ | E5:H D5:H | C5:W');
assert.deepEqual(editTie(tied, 8, 4), untied);
assert.throws(() => editTie(untied, 0, 4), /gleicher Höhe/);

const inserted = insertDraftBar(tied, 1);
assert.equal(inserted.measures, 4);
assert.equal(formatMelodyDraft(inserted), 'C5:H E5:H | R:W | E5:H D5:H | C5:W');
assert.deepEqual(removeDraftBar(inserted, 1), untied);
assert.deepEqual(removeDraftBar(insertDraftBar(florid, 3), 3), florid);

// Meter conversion (4/4 <-> 3/4) & formatting
const threeFour = parseMelodyDraft('3/4 | C5:Q D5:Q E5:Q | F5:H E5:Q | C5:H.');
assert.equal(threeFour.meter, '3/4');
assert.equal(threeFour.measures, 3);
assert.equal(formatMelodyDraft(threeFour), '3/4 | C5:Q D5:Q E5:Q | F5:H E5:Q | C5:H.');
const cfThreeFour = changeDraftMeter(plain, '3/4');
assert.equal(cfThreeFour.meter, '3/4');
assert.equal(makeMelodyInput(cfThreeFour).meter, '3/4');
assert.deepEqual(cfThreeFour.notes.map(n => [n.startStep, n.durationSteps]), [[0, 6], [6, 6], [12, 6]]);
const backFourFour = changeDraftMeter(cfThreeFour, '4/4');
assert.equal(backFourFour.meter, undefined);
assert.deepEqual(makeMelodyInput(backFourFour), makeMelodyInput(plain));

// Transposition (+5 into F major, octave shift, and out-of-range guard)
const fKey = buildKeyContext(5, 'major');
const transposedF = transposeDraft(parseMelodyDraft('C5:H D5:Q E5:Q | F5:W | C5:W'), 5, fKey);
assert.deepEqual(transposedF.notes.map(n => n.pitch), [77, 79, 81, 82, 77]);
assert.equal(transposedF.notes[3].spelling.step, 'B');
assert.equal(transposedF.notes[3].spelling.alter, -1);
const transposedOctDown = transposeDraft(transposedF, -12);
assert.deepEqual(transposedOctDown.notes.map(n => n.pitch), [65, 67, 69, 70, 65]);
assert.throws(() => transposeDraft(parseMelodyDraft('C5:W'), 70), /Tonbereich/);

console.log('PASS: test-melody-draft.mjs (shared input, typed rhythm, safe edits, ties, meters and transposition)');
