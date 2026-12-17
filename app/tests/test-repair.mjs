import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { assertLocks, lockWindow, toggleLock } from '../src/theory/locks.js';
import { harmonicLeapException } from '../src/theory/barLeap.js';
import { makeChord } from '../src/theory/harmonyEdit.js';
import { repairScore } from '../src/solver/repair.js';
import { textureIssues } from '../src/solver/texture.js';
import { validatePiece } from '../src/validator/validator.js';
import { evaluateProfile, normalizeProfile } from '../src/validator/ruleProfile.js';

const keyCtx=buildKeyContext(0,'major');
const chord=deg=>keyCtx.chords.find(c=>c.rootDeg===deg && c.inversion===0);
const notes=pitches=>pitches.map((pitch,i)=>({pitch,startStep:4*i,durationSteps:4}));
function score(top,bass,degrees) {
  return buildPiece({keyCtx,measures:degrees.length,
    harmonies:degrees.map((d,i)=>({chord:chord(d),startStep:4*i,endStep:4*i+4})),
    voices:{0:{role:'sp1',notes:notes(top)},3:{role:'sp1',notes:notes(bass)}}});
}
const p=score([72,67,69,65,66,72],[48,48,50,53,55,48],[0,0,1,3,4,0]);
const locked=[lockWindow(p,0,4,12),lockWindow(p,3,4,12),lockWindow(p,'chord',0,24)];
const parallel=v=>v.violations.some(i=>i.ruleId==='R42_PAR_5_8.fifths' && i.step===8);
const repaired=await repairScore(p,{locks:locked});
assert.ok(parallel(repaired.before.reference) && parallel(repaired.reference),'Preserve the locked parallel fifths');
assert.ok(repaired.validation.redCount<repaired.before.validation.redCount,'Fix an independent error');
assert.notEqual(repaired.piece.voices[0].atStep[16].pitch,66);
assert.equal(p.voices[0].atStep[16].pitch,66);
assertLocks(p,repaired.piece,locked);
const complete=[0,3,'chord'].map(id=>lockWindow(p,id,0,24));
const unchanged=await repairScore(p,{locks:complete});
assert.equal(unchanged.changed,false);
assert.equal(unchanged.tested,0);

const tied=buildPiece({...p,voices:{...p.voices,0:{role:'sp4',notes:[
  {pitch:67,startStep:2,durationSteps:4,spelling:{step:'G',alter:0,octave:4}}]}}});
const spans=[lockWindow(tied,0,0,2),lockWindow(tied,0,4,6)];
for (const patch of [{pitch:69},{durationSteps:3},{spelling:{step:'F',alter:2,octave:4}},{startStep:1}]) {
  const alt=buildPiece({...tied,voices:{...tied.voices,0:{role:'sp4',notes:[{...tied.voices[0].notes[0],...patch}]}}});
  assert.throws(()=>assertLocks(tied,alt,spans));
}
const filled=buildPiece({...tied,voices:{...tied.voices,0:{role:'sp4',notes:[{pitch:62,startStep:0,durationSteps:2},...tied.voices[0].notes]}}});
assert.throws(()=>assertLocks(tied,filled,spans));
assert.deepEqual(toggleLock(spans,spans[0]),[spans[1]]);
const i64=makeChord(keyCtx,0,'major',2);
assert.equal(harmonicLeapException(chord(0),i64),false);
assert.equal(harmonicLeapException(i64,chord(4)),true);
assert.equal(harmonicLeapException(chord(0),makeChord(keyCtx,0,'major',1)),true);
const invalid=buildPiece({...p,harmonies:p.harmonies.map((h,i)=>i===1?{...h,chord:i64}:h)});
assert.throws(()=>assertLocks(p,invalid,locked));
assertLocks(invalid,(await repairScore(invalid,{locks:locked,budget:64})).piece,locked);

const example=score([64,67,65,67,64],[48,55,53,55,48],[0,4,3,4,0]);
const reference=validatePiece(example);
for (const code of ['G32_CLIMAX','G57_ENTRY','G57_END','G26_OPEN_LEAP']) {
  assert.equal(reference.violations.find(v=>v.code===code)?.severity,'green',code);
}
assert.ok(!reference.violations.some(v=>v.code==='Y26_BAR_LEAP' && v.measure===2), 'opening 3rd/5th should not trigger yellow Y26_BAR_LEAP');
const openingFourth=validatePiece(score([64,65,64,62,60],[43,48,45,47,48],[4,0,3,4,0]));
assert.ok(!openingFourth.violations.some(v=>v.code==='G26_OPEN_LEAP' || (v.code==='Y26_BAR_LEAP' && v.measure===2)), 'opening 4th (G2->C3) across barline should be allowed cleanly');
const profile=normalizeProfile({Y26_BASS_ENTRY:{severity:'yellow',cost:150}});
assert.ok(profile.G26_OPEN_LEAP, 'legacy Y26_BASS_ENTRY profile key migrates to G26_OPEN_LEAP');
assert.equal(evaluateProfile(reference,profile).yellowCount,reference.yellowCount+1);
assert.ok(normalizeProfile({'Y32_MELODY.climax':{severity:'red',cost:42}})['G32_CLIMAX.top']);
const cantus=buildPiece({...example,voices:{...example.voices,0:{role:'cantus',notes:example.voices[0].notes}}});
assert.ok(!validatePiece(cantus).violations.some(v=>v.code==='G32_CLIMAX' && v.voices.includes(0)));

for (const grid of [1,2]) {
  const collision=(type,pitch,duration=2)=>{
    const event=(pitch,start,len)=>({pitch,startStep:start*grid,durationSteps:len*grid});
    const piece=buildPiece({keyCtx,measures:1,stepsPerQuarter:grid,voices:{
      0:{role:'sp2',notes:[event(74,4-duration,duration)]},
      1:{role:'sp3',notes:[event(pitch,3,1)]},
      3:{role:'sp1',notes:[event(48,0,4)]},
    }});
    const nctMap=new Map([[0,[{type,isDissonantSuspension:true,susStep:2*grid}]],[1,[{type:'neighbor'}]],[3,[{type:'chord'}]]]);
    return textureIssues(piece,{nctMap});
  };
  assert.equal(collision('neighbor',72).length,1);
  assert.equal(collision('suspension',73).length,1);
  assert.equal(collision('passing',71).length,0);
  assert.equal(collision('neighbor',72,1).length,0);
  assert.equal(collision('chord',72).length,0);
}
// Beat 3 A4 against the passing quarter line. Beat 4 B4 is also
// a neighbor, producing a second. Only these two beats may be edited.
{
  const notes=(seq,dur=4)=>seq.flatMap((pitch,i)=>pitch==null?[]:[{pitch,startStep:i*dur,durationSteps:dur}]);
  const voices={
   0:{role:'sp3',notes:[...notes([null,null,null,72,76,74,72,71,72,74,76,77,79,77,76,74,71,72,74,71],1),{pitch:72,startStep:20,durationSteps:4}]},
   1:{role:'sp2',notes:[...notes([null,64,67,69,67,64,65,62,62,65],2),{pitch:64,startStep:20,durationSteps:4}]},
   3:{role:'cantus',notes:notes([48,48,48,50,55,48])}
  };
  const p=buildPiece({keyCtx,measures:6,voices,harmonies:[0,0,0,1,4,0].map((deg,i)=>({startStep:4*i,endStep:4*i+4,chord:keyCtx.chords.find(c=>c.rootDeg===deg)}))});
  const v=validatePiece(p);
  for (const id of [0,1]) assert.equal(v.nctMap.get(id)[p.voices[id].atStep[7].noteIndex].type,'neighbor');
  assert.equal(textureIssues(p,v)[0].step,7);
  const r=await repairScore(p,{locks:[lockWindow(p,'chord',0,24),...[0,1].flatMap(id=>[lockWindow(p,id,0,6),lockWindow(p,id,8,24)])]});
  assert.equal(r.texture.length,0);
  assert.ok(r.validation.redCount<r.before.validation.redCount);
}
console.log('PASS: protected fifths, repairs, rests, ties, harmony, profile, leaps, climax and overlapping non-chord notes');
