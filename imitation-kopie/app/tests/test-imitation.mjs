import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { exportMidiBytes, exportMusicXML } from '../src/io/musicxml.js';
import { importMusicXML } from '../src/io/musicxmlImport.js';
import { importMidi } from '../src/io/timedImport.js';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece, replaceVoiceInPiece } from '../src/theory/score.js';
import { timeBounds } from '../src/theory/meter.js';
import { checkedResult, reviseScore } from '../src/theory/checkedScore.js';
import { cantusSubjects, identifyEntry, planAnswers } from '../src/solver/subjects.js';
import { shapeEntries } from '../src/solver/imitation.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { validatePiece } from '../src/validator/validator.js';

const keyCtx = buildKeyContext(0, 'major');
function line(pitches, startStep, lengths) {
  return pitches.map((pitch, i) => {
    const n = { pitch, startStep, durationSteps: lengths[i] };
    startStep += lengths[i];
    return n;
  });
}
const given = line([62,65,64,62], 0, [2,2,2,2]);
const reply = line([72,76,74,72], 6, [1,1,1,1]);
const fixture = (source = given, answer = reply) => buildPiece({ keyCtx, measures: 8, meter: '3/4',
  voices: { 3: { role: 'melody', notes: source }, 0: { role: 'sp3', notes: answer } } });
const subject = cantusSubjects(fixture())[0];
assert.equal(subject.phrase.length, 4);
const match = identifyEntry(fixture(), subject, 0, 6);
assert.equal(match.ratio, .5);
assert.equal(match.exact, false);
assert.equal(match.firstEntry, true);
assert.equal(identifyEntry(fixture(), subject, 3, 0), null);
assert.equal(identifyEntry(fixture(given, line([72,76,74,72], 0, [1,1,1,1])), subject, 0, 0), null);
for (const changes of [{ pitch: 75, spelling: {step:'D',octave:5,alter:1} }, { startStep: 8 }, { durationSteps: 2 }]) {
  const wrong = reply.map((n,i) => i === 1 ? {...n, ...changes} : n);
  assert.equal(identifyEntry(fixture(given, wrong), subject, 0, 6), null);
}
assert.equal(cantusSubjects(fixture(given.map((n,i) => i < 2 ? n : { ...n, startStep:n.startStep+1 }))).length, 0);
assert.equal(cantusSubjects(fixture(line([60,60,60,60],0,[1,1,1,1]))).length, 0);
assert.equal(cantusSubjects(fixture(line([60,62,64],0,[1,1,1]))).length, 0);
assert.equal(cantusSubjects(fixture(given.slice(0,3)))[0].phrase.length, 3);
const strong = line([62,65,64,62,67], 6, [2,2,2,2,2]);
const late = fixture([...line([60,60,60],0,[2,1,1]),...strong]);
assert.equal(cantusSubjects(late)[0].phrase[0].startStep, 6);
const narrow = { ...fixture(), vocalRanges:{0:{min:74,max:74}} };
assert.equal(planAnswers(narrow, [subject]).length, 0);

// A frozen setting makes the two staggered entries independent of timing
// and the randomly chosen finalists of the ordinary solver.
function setting(key, chords, parts) {
  const voices = {};
  for (const [id,role,start,unit,pitches] of parts) {
    voices[id] = { role, notes: line(pitches,start,pitches.map((_,i)=>i === pitches.length-1 ? 4 : unit)) };
  }
  const piece = buildPiece({ keyCtx: key, measures: chords.length, voices,
    harmonies: chords.map((id,i)=>({startStep:4*i,endStep:4*i+4,chord:key.chords.find(c=>c.id===id)})) });
  const validation = validatePiece(piece,{dissonance:true});
  assert.equal(validation.redCount,0);
  return {piece,validation};
}
const quartet = setting(keyCtx,[0,3,4,2,8,11,7,0,2,9,0],[
  [0,'cantus',0,4,[72,74,76,77,79,76,81,79,77,74,72]],
  [1,'sp2',2,2,[67,65,69,71,72,74,72,71,67,69,67,65,60,67,64,62,65,67,65,64]],
  [2,'sp3',3,1,[60,57,55,57,53,55,57,55,67,62,60,62,65,62,60,57,59,60,62,64,62,60,59,57,65,64,62,60,59,57,55,59,57,55,57,59,62,64]],
  [3,'sp1',0,4,[48,53,52,50,43,48,45,48,50,47,48]],
]);
const pair = await shapeEntries(quartet,[],{imitation:true,effort:'fast'});
assert.deepEqual(pair.entryReport.entries.map(e=>[e.voice,e.startStep,e.count]),[[1,6,4],[2,18,5]]);
assert.ok(pair.entryReport.entries[0].firstEntry);
assert.equal(pair.validation.redCount + pair.validation.yellowCount,0);
assert.equal(quartet.piece.voices[1].firstOnsetStep,2);
const trio = setting(buildKeyContext(7,'major'),[0,2,4,11,6,1,12,9,0],[
  [0,'sp3',3,1,[74,72,71,69,64,62,64,66,62,64,67,69,71,67,66,64,66,67,71,69,71,72,71,69,72,74,76,74,69,67]],
  [2,'sp2',2,2,[62,57,55,54,50,55,54,52,55,50,52,54,55,57,50,55]],
  [3,'cantus',0,4,[43,45,47,43,48,47,45,42,43]],
]);
const reentry = await shapeEntries(trio,[],{imitation:true,allowInternalRests:true,effort:'fast'});
assert.ok(reentry.entryReport.rest);
assert.equal(reentry.entryReport.rest.voice,reentry.entryReport.entries[0].voice);
assert.equal(reentry.entryReport.rest.endStep,reentry.entryReport.entries[0].startStep);
assert.equal(reentry.validation.redCount,0);
assert.equal(reentry.validation.yellowCount,1);

const cf = PRESET_CANTUS_FIRMI.find(c => c.id === 'fux_d_dorian');
const args = { cantusPitches:cf.pitches, mode:cf.suggestedMode, voiceRoles:{0:'sp3',3:'cantus'}, effort:'fast' };
const sound = p => p.activeVoiceIds.map(id => p.voices[id].notes.map(n =>
  [n.pitch,n.startStep/(p.stepsPerQuarter ?? 1),n.durationSteps/(p.stepsPerQuarter ?? 1)]));

async function run(options) {
  const real = Date.now;
  let tick = 0;
  try {
    Date.now = () => ++tick;
    return await solveCounterpoint({ ...args, ...options });
  } finally { Date.now = real; }
}
const ordinary = await run({});
assert.equal(ordinary.entryReport, undefined);
const original = sound(ordinary.piece);
const plain = await run({ imitation:false, allowInternalRests:false });
assert.deepEqual(sound(plain.piece), original);
assert.deepEqual(plain.validation.violations, ordinary.validation.violations);

const imitated = await run({ imitation:true });
const answer = imitated.entryReport.entries[0];
assert.ok(answer && answer.count >= 4 && answer.startStep > answer.sourceStep);
const limit = (imitated.piece.measures - 2) * timeBounds(imitated.piece).bar;
assert.ok(answer.endStep <= limit);
assert.equal(imitated.piece.plannedRest, undefined);
assert.equal(imitated.validation.redCount, 0);
assert.equal(imitated.validation.yellowCount, 0);
const both = await shapeEntries(ordinary, [], { ...args, imitation:true, allowInternalRests:true });
assert.ok(both.entryReport.entries.length);
assert.equal(validatePiece(both.piece, {dissonance:true}).redCount, 0);
const breathing = await shapeEntries(ordinary, [], { ...args, allowInternalRests:true });
const { piece, entryReport } = breathing;
assert.equal(entryReport.entries.length, 0);
assert.ok(entryReport.rest);
const { voice, startStep, endStep } = entryReport.rest;
assert.equal(voice, 0);
assert.ok(startStep >= 4 && endStep < limit);
assert.ok(piece.voices[voice].atStep[startStep - 1]);
assert.ok(piece.voices[voice].atStep[endStep].isOnset);
assert.ok(piece.voices[voice].atStep.slice(startStep, endStep).every(n => n === null));
const check = checkedResult(piece);
assert.equal(check.reference.redCount, 0);
assert.deepEqual(check.reference.violations.filter(v=>v.severity==='yellow').map(v=>v.code), ['Y18_REST']);
assert.equal(reviseScore(check,{}).reference.redCount, 0);
const redRhythm = p => validatePiece(p).violations.some(v => v.code === 'R17_RHYTHM' && v.severity === 'red');
assert.ok(redRhythm({...piece,plannedRest:null}));
assert.ok(redRhythm({...piece,plannedRest:{...piece.plannedRest,voice:3}}));
assert.ok(redRhythm({...piece,plannedRest:{...piece.plannedRest,endStep:endStep+1}}));
assert.ok(redRhythm(replaceVoiceInPiece(piece,0,piece.voices[0].notes.slice(0,-1))));
assert.ok(redRhythm(replaceVoiceInPiece(piece,3,piece.voices[3].notes.filter(n=>n.index!==2))));
const strict = await shapeEntries(ordinary, [], { ...args, allowInternalRests:true }, {Y18_REST:{severity:'red',cost:10000}});
assert.equal(strict.piece.plannedRest, undefined);
const reimported = [await importMusicXML(exportMusicXML(piece)), await importMusicXML(exportMusicXML(piece,'piano')),
  importMidi(exportMidiBytes(piece))];
for (const file of reimported) assert.deepEqual(sound(file.data.piece), sound(piece));
for (const score of [imitated, breathing, both]) {
  assert.deepEqual(score.piece.voices[3].notes, ordinary.piece.voices[3].notes);
  assert.deepEqual(score.piece.voices[3].notes.map(n=>n.pitch-score.cantusTranspositionSemitones), cf.pitches);
  assert.deepEqual(validatePiece(score.piece,{dissonance:true}).violations,score.validation.violations);
}
assert.deepEqual(sound(ordinary.piece),original);
await assert.rejects(shapeEntries(ordinary, [], {imitation:true,shouldCancel:()=>true}),/Abgebrochen/);
console.log('PASS: test-imitation.mjs (subject, generation, §18, profile, editor, MusicXML and MIDI)');
