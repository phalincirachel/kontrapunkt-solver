import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import {
  changeDraftMeter, draftFromPitches, editTie, formatMelodyDraft, insertDraftBar, makeMelodyInput, parseMelodyDraft,
  removeDraftBar, transposeDraft, writeDraftEvent, overwriteEvent, editPickedEvents, pickedClip,
} from '../src/ui/melodyDraft.js';
import { adjacentPick, eighthGrid, hitAnchor, nearestGrid, pickAt, togglePick } from '../src/ui/staffInteraction.js';
import { applyEditorDrafts } from '../src/ui/resultEditor.js';
import { buildPiece } from '../src/theory/score.js';
import { sliceVoiceIntoMeasures } from '../src/io/musicxml.js';

{
  const draft = parseMelodyDraft('C4:H. D4:Q | E4:H F4:H');
  const item = pickAt(draft,0,6,{noteIndex:1});
  const resized = editPickedEvents(draft,[item],'duration',4);
  assert.deepEqual(resized.notes.map(n=>[n.startStep,n.durationSteps]),[[0,6],[6,4],[10,2],[12,4]]);
  assert.equal(draft.notes[1].durationSteps,2);
  const keyCtx = buildKeyContext(0,'major');
  const piece = buildPiece({keyCtx,measures:2,voices:{
    0:{role:'sp1',notes:draft.notes.map(n=>({...n,startStep:n.startStep/2,durationSteps:n.durationSteps/2}))},
    3:{role:'cantus',notes:[{pitch:48,startStep:0,durationSteps:4},{pitch:50,startStep:4,durationSteps:4}]},
  },harmonies:[0,4].map(startStep=>({startStep,endStep:startStep+4,chord:keyCtx.chords[0]}))});
  const changed = applyEditorDrafts({piece},new Map([[0,resized]]),96);
  const [first,second] = sliceVoiceIntoMeasures(changed.piece.voices[0],2);
  assert.equal(first.at(-1).tieStart,true);
  assert.equal(second[0].tieStop,true);
  assert.equal(second[0].dur,1);
  assert.match(changed.xmlSatb,/tie type="start"/);
  const offbeat = overwriteEvent(draft,3,2,{pitch:65});
  assert.deepEqual(offbeat.notes.slice(0,3).map(n=>[n.startStep,n.durationSteps]),[[0,3],[3,2],[5,1]]);
  const lifted = applyEditorDrafts({piece},new Map([[0,offbeat]]),96).piece;
  assert.equal(lifted.stepsPerQuarter,2);
  assert.equal(lifted.voices[3].notes[1].startStep,8);
  assert.equal(lifted.harmonies[1].startStep,8);
  const longer = overwriteEvent(draft,14,4,{pitch:67});
  const extended = applyEditorDrafts({piece},new Map([[0,longer]]),96).piece;
  assert.equal(extended.measures,3);
  assert.equal(extended.harmonies.at(-1).endStep,12);
  const other = pickAt(draft,0,12,{noteIndex:3});
  const picks = togglePick([item],other,true);
  assert.deepEqual(togglePick(picks,item,true),[other]);
  assert.deepEqual(editPickedEvents(draft,picks,'delete').notes.map(n=>n.pitch),[60,64]);
  assert.deepEqual(pickedClip(draft,picks).clip.notes.map(n=>n.startStep),[0,6]);
  const rest = {x:40,y:20,step:2,event:{isRest:true,dur:2}};
  assert.equal(hitAnchor([rest],40,20),rest);
  assert.equal(hitAnchor([rest],65,20),undefined);
  assert.deepEqual(adjacentPick([{measure:0,anchors:[rest]}],draft,0,8,1,0,1),{voice:0,start:2,end:4,rest:true});
  const grid = eighthGrid({stepX:[10,30,50,70],right:98},1);
  assert.equal(nearestGrid(grid,40,0,8),3);
  assert.equal(nearestGrid(grid,5,6,8),6);
}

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
