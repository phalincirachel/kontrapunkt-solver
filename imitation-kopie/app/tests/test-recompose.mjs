import assert from 'node:assert/strict';
import {solveCounterpoint} from '../src/solver/solver.js';
import {recompose,combineScores} from '../src/solver/recompose.js';
import {buildPiece} from '../src/theory/score.js';
import {lockWindow,assertLocks} from '../src/theory/locks.js';

const options={cantusPitches:[62,65,64,62,67,65,69,67,65,64,62],
  voiceRoles:{0:'cantus',3:'sp2'},effort:'fast',mode:'dorian',tonic:2};
const {piece}=await solveCounterpoint(options);
const locks=[lockWindow(piece,3,4,8),lockWindow(piece,'chord',4,8)];
const trial=await recompose({piece,locks,effort:'fast'});
assert.ok(trial);
assertLocks(piece,trial.piece,locks);
assert.notDeepEqual(trial.piece.voices[3].notes,piece.voices[3].notes);
const broken=buildPiece({...piece,voices:{...piece.voices,3:{role:'sp2',
  notes:piece.voices[3].notes.map(n=>n.startStep>=8?{...n,pitch:72}:n)}}});
const original=JSON.stringify(broken);
const result=await recompose({piece:broken,locks,effort:'fast'});
assert.ok(result);
assertLocks(broken,result.piece,locks);
assert.equal(JSON.stringify(broken),original);
assert.equal(result.reference.redCount,0);
assert.deepEqual(result.piece.voices[0].notes,piece.voices[0].notes);
// A protected rest and a tied note cross the grid conversion and a barline.
const edited=buildPiece({...piece,voices:{...piece.voices,3:{role:'sp5',notes:[
  {pitch:51,startStep:3,durationSteps:3,spelling:{step:'E',alter:-1,octave:3}},
  {pitch:53,startStep:7,durationSteps:1},
]}}});
const protectedSpans=[lockWindow(edited,3,0,2),lockWindow(edited,3,4,5),
  lockWindow(edited,'chord',4,8)];
const donor=buildPiece({...piece,stepsPerQuarter:2,voices:{...piece.voices,
  3:{role:'sp5',notes:[{pitch:48,startStep:0,durationSteps:16}]}
},harmonies:piece.harmonies.map(h=>({...h,startStep:h.startStep*2,endStep:h.endStep*2}))});
const joined=combineScores(edited,donor,protectedSpans);
assertLocks(edited,joined,protectedSpans);
assert.deepEqual(joined.voices[3].notes.map(n=>[n.startStep,n.durationSteps]),[[4,2],[6,6],[12,4]]);
assert.equal(await recompose({piece,locks:[lockWindow(piece,3,0,piece.totalSteps)],effort:'fast'}),null);
await assert.rejects(recompose({piece,locks,effort:'fast',shouldCancel:()=>true}));
console.log('PASS full recomposition, quality gate, rest, tie, chords and cancellation');
