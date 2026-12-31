import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI } from '../src/io/parsers.js';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';
import { comparisonWindow, issueWindow, scoreStep } from '../src/ui/scoreControls.js';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece, replaceVoiceInPiece } from '../src/theory/score.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { chooseVariants, motifReply, pickTiedWinner, sameRuleCosts } from '../src/solver/variants.js';
import { computeMusicalityPenalty, melodicArcBonus, songArrivalCost } from '../src/solver/musicality.js';
import { validatePiece } from '../src/validator/validator.js';

const line = [60,62,64,65,64,62,60].map((pitch,i) => ({pitch,startStep:i,endStep:i+1}));
assert.ok(melodicArcBonus(line) > 0);
assert.equal(melodicArcBonus(line.map((n,i) => i < 3 ? n : {...n,startStep:i+1,endStep:i+2})),0);

for (const bar of [3,4]) {
  const keyCtx = buildKeyContext(0,'major');
  const notes = (pitches, split) => pitches.flatMap((pitch,i) => {
    const startStep = i*bar;
    return split && !i ? [{pitch,startStep,durationSteps:1},{pitch:pitch+2,startStep:1,durationSteps:bar-1}]
      : [{pitch,startStep,durationSteps:bar}];
  });
  const fixture = (role,split,foundation=false) => buildPiece({
    measures:3, keyCtx, meter:bar+'/4', foundation,
    voices:{0:{role,notes:notes([72,74,72],split)},3:{role:'sp1',notes:notes([60,59,60])}},
    harmonies:[0,1,2].map(i=>({startStep:i*bar,endStep:(i+1)*bar,chord:keyCtx.chords[0]})),
  });
  assert.ok(songArrivalCost(fixture('melody',true)) < 0);
  assert.equal(songArrivalCost(fixture('melody',false)),0);
  assert.equal(songArrivalCost(fixture('cantus',true)),0);
  assert.equal(songArrivalCost(fixture('melody',true,true)),0);
}

// A two-quarter phrase ending before a rest. Only the accompaniment that
// approaches in contrary stepwise motion gets the arrival preference.
const keyCtx = buildKeyContext(0,'major');
const shortLine = (pitches,lengths,start=0) => pitches.map((pitch,i)=>{
  const durationSteps=lengths[i], startStep=start;
  start+=durationSteps;
  return {pitch,startStep,durationSteps};
});
const phrase = (bass,role='melody') => buildPiece({
  measures:4,keyCtx,voices:{
    0:{role,notes:[...shortLine([72,74,72],[1,1,2]),...shortLine([74,72],[4,4],8)]},
    3:{role:'sp2',notes:shortLine([bass,60],[2,2])},
  },
  harmonies:[0,1,2,3].map(i=>({startStep:4*i,endStep:4*i+4,chord:keyCtx.chords[0]})),
});
assert.ok(songArrivalCost(phrase(59))<songArrivalCost(phrase(62)));
assert.equal(songArrivalCost(phrase(59,'cantus')),0);

const echo = (lengths,start=8) => buildPiece({
  measures:6,keyCtx,voices:{
    3:{role:'melody',notes:shortLine([62,65,64,62],[2,2,2,2])},
    0:{role:'sp3',notes:shortLine([72,76,74,72],lengths,start)},
  },
});
assert.ok(motifReply(echo([1,1,1,1])));
assert.equal(motifReply(echo([1,1,2,1])),null);
assert.equal(motifReply(echo([1,1,1,1],0)),null);
assert.equal(motifReply(echo([1,1,1,1],16)),null);

// Keep the search budget independent of machine load. The clock runs about as fast as a real one: the writer asks for the
// time twice in a millisecond.
async function example(id) {
  const now = Date.now;
  let t = 0;
  Date.now = () => t += 0.5;
  try {
    return await solveCounterpoint({cantusPitches:PRESET_CANTUS_FIRMI[0].pitches,
      voiceRoles:ENSEMBLE_PRESETS.find(e=>e.id===id).roles, mode:'dorian',effort:'fast'});
  } finally { Date.now = now; }
}
// A setting in which the upper voice answers the opening turn of the cantus, at the price of a warning
// that only the editor shows. The choice between tied versions is tested on it.
const dorian = buildKeyContext(2,'dorian',{musicaFicta:true});
const even = (pitches,length,start=0) => shortLine(pitches,pitches.map(()=>length),start);
const a = buildPiece({
  measures:11,keyCtx:dorian,voices:{
    0:{role:'sp3',notes:[...even([74,69,71,69,67,69,71,72,76,74,72,77,76,74,72,71,69,67,71,72,65,67,69,65,67,69,72,74,67,71,72,74,69,67,65,67,69,71,73],1,1),
      ...even([74],4,40)]},
    2:{role:'sp2',notes:[...even([62,60,57,55,67,65,62,64,59,57,59,60,57,59,62,57,62,61,64],2,2),...even([66],4,40)]},
    3:{role:'cantus',notes:even([50,53,52,50,55,53,57,55,53,52,50],4)},
  },
  harmonies:['i','III','VII6','i','ii6','III','III6','IV','i6','#vii°6','I'].map((label,i)=>
    ({startStep:4*i,endStep:4*i+4,chord:dorian.chords.find(chord=>chord.label===label)})),
});
const result = {piece:a,validation:validatePiece(a),motif:motifReply(a)};
assert.deepEqual(result.motif,{sourceVoice:3,sourceStep:0,voice:0,startStep:8,endStep:12});
{
  // The search itself used to end with this setting. It must not do worse.
  const found = await example('3v_melange');
  assert.equal(found.alternative,undefined);
  const rank = piece => {
    const v = validatePiece(piece,{dissonance:true});
    return {red:v.redCount,yellow:v.yellowCost,green:v.greenCost,music:computeMusicalityPenalty(piece,v)};
  };
  const now = rank(found.piece), before = rank(a);
  for (const field of ['red','yellow','green','music']) assert.ok(now[field]<=before[field],`${field}: ${now[field]} > ${before[field]}`);
}
const swapBar2 = p => {
  const notes = p.voices[0].notes.slice();
  const i = notes.findIndex(n => n.startStep === 9);
  const x = notes[i], y = notes[i+1];
  notes[i] = {...x, pitch: y.pitch, spelling: y.spelling};
  notes[i+1] = {...y, pitch: x.pitch, spelling: x.spelling};
  return replaceVoiceInPiece(p, 0, notes);
};
const b = swapBar2(a);
assert.ok(validatePiece(a,{dissonance:true}).yellowCost>validatePiece(a).yellowCost);
assert.equal(validatePiece(a).yellowCost,0);
assert.equal(motifReply(b),null);
assert.deepEqual([8,9,10,11].map(s=>a.voices[0].atStep[s].pitch),[72,76,74,72]);
assert.deepEqual(a.voices[3].notes,b.voices[3].notes);
assert.deepEqual(comparisonWindow(a,b,result.motif),{voice:0,measure:2,answer:true,from:4,until:16});
assert.equal(comparisonWindow(b,a).measure,2);
assert.deepEqual(issueWindow(a,result.validation,{step:10,fromStep:6,voices:[0]}),[5,12]);
assert.deepEqual(issueWindow(a,result.validation,{step:0,voices:[]}),[0,2]);
assert.deepEqual(issueWindow(a,result.validation,{step:43,voices:[]}),[42,44]);
const held=a.voices[0].atStep[9];
const labels=[];
labels[held.noteIndex]={type:'suspension',resSpanIndex:held.noteIndex+1};
assert.deepEqual(issueWindow(a,{nctMap:new Map([[0,labels]])},{step:9,voices:[0]}),[8,12]);
const quarterGrid = {meter:'3/4',stepsPerQuarter:1,measures:3,pickupSteps:1};
const eighthGrid = {...quarterGrid,stepsPerQuarter:2,pickupSteps:2};
assert.equal(scoreStep(2,quarterGrid,eighthGrid),4);
assert.equal(scoreStep(7,eighthGrid,quarterGrid),3);
assert.equal(scoreStep(-1,eighthGrid,quarterGrid),-1);
for (const dissonance of [false,true]) {
  const v = validatePiece(a,{dissonance});
  assert.equal(v.redCount,0);
  assert.ok(sameRuleCosts(v,validatePiece(b,{dissonance})));
  for (const field of ['redCost','redCount','yellowCost','yellowCount','greenCost','greenCount']) {
    assert.ok(!sameRuleCosts(v,{...v,[field]:v[field]+1}),field);
  }
  assert.ok(!sameRuleCosts(v,{...v,aborted:true}));
}
const rest = replaceVoiceInPiece(a,0,a.voices[0].notes.filter(n=>n.startStep!==9));
assert.equal(motifReply(rest),null);
const untouched = {piece:a,validation:{redCount:1}};
chooseVariants(untouched,[b],{profile:{}});
assert.equal(untouched.alternative,undefined);

// Two more versions tie with each other at 300 yellow points. Only the
// non-motivic third candidate has zero. It must win in either enumeration order.
const raise = p => replaceVoiceInPiece(p,0,p.voices[0].notes.map(n =>
  n.startStep===17 ? {...n,pitch:n.pitch+2,spelling:undefined} : n));
const costlyA=raise(a), costlyB=raise(b);
assert.ok(sameRuleCosts(validatePiece(costlyA),validatePiece(costlyB)));
assert.equal(validatePiece(costlyB).yellowCost,300);
assert.ok(motifReply(costlyA));
for (const finalists of [[b,costlyA],[costlyA,b]]) {
  const test = {piece:costlyB,validation:validatePiece(costlyB)};
  chooseVariants(test,finalists,{profile:{},effort:'fast'});
  assert.equal(test.validation.yellowCost,0);
  assert.equal(test.motif,undefined);
  assert.equal(test.alternative,undefined);
  assert.equal(motifReply(test.piece),null);
}

// When rule-identical candidates have no motif reply, pick the more musical
// one (lower penalty); if musicality is also tied, break the tie randomly.
{
  const worse = { id: 'worse', motif: null, music: 40 };
  const better = { id: 'better', motif: null, music: 10 };
  assert.equal(pickTiedWinner([worse, better], () => 0), better);
  assert.equal(pickTiedWinner([better, worse], () => 0.99), better);

  const tiedA = { id: 'a', motif: null, music: 10 };
  const tiedB = { id: 'b', motif: null, music: 10 };
  assert.equal(pickTiedWinner([tiedA, tiedB], () => 0), tiedA);
  assert.equal(pickTiedWinner([tiedA, tiedB], () => 0.99), tiedB);

  const motifA = { id: 'mA', motif: { voice: 0 }, music: 25 };
  const motifB = { id: 'mB', motif: { voice: 0 }, music: 25 };
  assert.equal(pickTiedWinner([better, motifA, motifB], () => 0), motifA);
  assert.equal(pickTiedWinner([better, motifA, motifB], () => 0.99), motifB);
}

const four = await example('4v_t_cf_melange');
const parallel = replaceVoiceInPiece(four.piece,0,four.piece.voices[0].notes.map(n=>
  [17,18].includes(n.startStep) ? {...n,pitch:four.piece.voices[0].atStep[35-n.startStep].pitch} : n));
assert.ok(validatePiece(parallel).violations.some(v=>v.ruleId==='R42_PAR_5_8.fifths'));
assert.equal(four.validation.redCount,0);
assert.equal(four.alternative,undefined);
console.log('PASS: melodic arcs, song-only arrivals and rule-identical variant selection');
