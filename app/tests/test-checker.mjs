import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { timeBounds } from '../src/theory/meter.js';
import { makeChord, changeHarmony } from '../src/theory/harmonyEdit.js';
import { reviseScore, checkedResult } from '../src/theory/checkedScore.js';
import { exportMusicXML, exportMidiBytes } from '../src/io/musicxml.js';
import { importMusicXML, assembleImport } from '../src/io/musicxmlImport.js';
import { importMidi, importAbc } from '../src/io/timedImport.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { parseMelodyDraft, formatMelodyDraft, changePickup, insertDraftBar, removeDraftBars, pasteDraftRange } from '../src/ui/melodyDraft.js';
import { applyVoiceNotesToPiece } from '../src/ui/resultEditor.js';
import { assignParts } from '../src/ui/scoreControls.js';
import { issueText, issueNoteKeys, issueOrigin } from '../src/ui/diagnostics.js';
import { ARTINFUSER_RULES, validatePiece } from '../src/validator/validator.js';
import { PROFILE_RULES, evaluateProfile, normalizeProfile } from '../src/validator/ruleProfile.js';
import { RULE_SOURCE } from '../src/ui/ruleSource.js';

const keyCtx = buildKeyContext(0,'major');
const tonic = keyCtx.chords[0];
{
  const notes = [52,55,53,52].map((pitch,i)=>({pitch,startStep:4*i,durationSteps:4}));
  const tenor = buildPiece({keyCtx,measures:4,voices:{2:{role:'cantus',notes}}});
  const treble = exportMusicXML(tenor);
  const bass = exportMusicXML(tenor,'satb','bass');
  assert.match(treble,/<clef><sign>G<\/sign><line>2<\/line><clef-octave-change>-1<\/clef-octave-change>/);
  assert.match(bass,/<clef><sign>F<\/sign><line>4<\/line>/);
  assert.equal(treble.replace(/<clef>.*?<\/clef>/,''),bass.replace(/<clef>.*?<\/clef>/,''));
  for (const xml of [treble,bass]) {
    const imported = await importMusicXML(xml);
    assert.deepEqual(imported.draft.notes.map(n=>n.pitch),notes.map(n=>n.pitch));
  }
}
const packed = assembleImport({
  meterId:'4/4',maxBarCount:2,barLengths:[4,4],
  rawStreams:new Map([[0,{partName:'Piano',partIdx:0,staffNum:1,voiceNum:1,
    events:[[48,0,4],[67,1,1],[69,2,2],[50,4,4],[71,4,4]].map(([pitch,onsetQ,durQ],seq)=>({pitch,onsetQ,durQ,seq}))}]]),
});
assert.equal(packed.kind,'polyphony');
assert.equal(packed.data.uncertain,true);
assert.deepEqual(packed.importedTracks.map(t=>t.draft.notes.map(n=>n.pitch)),[[67,69,71],[48,50]]);
const signature = piece=>piece.activeVoiceIds.map(id=>[id,piece.voices[id].role,piece.voices[id].notes.map(n=>
  [n.pitch,n.startStep*2/(piece.stepsPerQuarter||1),n.durationSteps*2/(piece.stepsPerQuarter||1)])]);

for (const meter of ['4/4','3/4']) {
  const bar=Number(meter[0])*2;
  for (const len of [1,2,3,bar-1]) {
    const notes=[{pitch:67,startStep:bar-len,durationSteps:len+2},
      {pitch:65,startStep:bar+2,durationSteps:bar-2},{pitch:62,startStep:bar*2,durationSteps:bar},
      {pitch:60,startStep:bar*3,durationSteps:bar-2}];
    const voices={0:{role:'melody',notes},3:{role:'sp1',notes:[48,43,48].map((pitch,i)=>({pitch,startStep:bar*(i+1),durationSteps:i===2?bar-2:bar}))}};
    const piece=buildPiece({measures:4,keyCtx,voices,meter,stepsPerQuarter:2,pickupSteps:len,finalSteps:bar-2});
    for (const format of ['satb','piano']) {
      const xml=exportMusicXML(piece,format);
      assert.match(xml,/measure number="0" implicit="yes"/);
      const r=await importMusicXML(xml);
      assert.deepEqual(signature(r.data.piece),signature(piece));
      assert.equal(r.cantusDraft.pickupSteps,len);
      assert.equal(r.cantusDraft.finalSteps,bar-2);
      assert.deepEqual(parseMelodyDraft(formatMelodyDraft(r.cantusDraft)).notes,notes);
      const mono=await importMusicXML(exportMusicXML({...piece,activeVoiceIds:[0]}));
      assert.equal(mono.kind,'melody');
      assert.deepEqual(mono.draft.notes.map(n=>n.startStep),[bar-len,bar+2,bar*2,bar*3]);
      assert.equal(mono.draft.notes.at(-1).durationSteps,bar-2);
    }
    const midi=importMidi(exportMidiBytes(piece));
    assert.deepEqual(signature(midi.data.piece),signature(piece));
    const full=changePickup({measures:4,meter,stepsPerQuarter:2,pickupSteps:len,notes},0);
    assert.equal(timeBounds(full).start,0);
    const rest=await importMusicXML(exportMusicXML({...piece,pickupSteps:0,activeVoiceIds:[0]}));
    assert.equal(rest.draft.pickupSteps,undefined);
    assert.equal(rest.draft.notes[0].startStep,bar-len);
  }
  const whole=bar===8?'W':'H.';
  const draft=parseMelodyDraft(meter+' | G4:Q | C5:'+whole+' | D5:'+whole+' | C5:'+whole);
  const piece=buildPiece({...draft,keyCtx,voices:{0:{role:'melody',notes:draft.notes}}});
  const mono=await importMusicXML(exportMusicXML(piece));
  assert.deepEqual(mono.draft.notes.map(n=>n.startStep),[bar-2,bar,2*bar,3*bar]);
  assert.equal(mono.draft.notes.at(-1).durationSteps,bar);
}

const lines = [[67,69,67],[60,62,60]];
const voices = Object.fromEntries([0,3].map((id,i)=>[id,{role:i?'melody':'sp1',
  notes:lines[i].map((pitch,m)=>({pitch,startStep:m*4,durationSteps:4}))}]));
const harmonies=[0,1,0].map((d,i)=>({chord:keyCtx.chords.find(c=>c.rootDeg===d),startStep:i*4,endStep:i*4+4}));
const original=buildPiece({keyCtx,voices,harmonies,measures:3});
const imported=await importMusicXML(exportMusicXML(original));
assert.equal(imported.cantusVoiceId,3);
assert.deepEqual(signature(imported.data.piece),signature(original));
assert.equal(imported.data.fallbackTier,'checked');
const free=assignParts(imported.data,[{id:0,target:0,role:'sp1'},{id:3,target:3,role:'sp1'}],0,'major');
const issue=free.reference.violations.find(v=>v.code==='R42_PAR_5_8');
assert.ok(issue);
assert.doesNotMatch(issueText(free.piece,issue,'de'),/§/);

{
  const voice = (...notes) => ({role:'sp1',notes:notes.map(([pitch,startStep,durationSteps]) =>
    ({pitch,startStep,durationSteps}))});
  const part = buildPiece({keyCtx,measures:3,voices:{
    0:voice([65,0,2],[67,2,2],[69,4,4],[72,8,4]),
    1:voice([60,0,4],[62,4,4],[64,8,4]),
    3:voice([40,0,4],[41,4,4],[53,8,4]),
  }});
  const motion = {code:'G37_SIMILAR',voices:[0,3],step:4,severity:'green'};
  assert.deepEqual(issueNoteKeys(part,motion),new Set(['0:1','0:2','3:0','3:1']));
  assert.match(issueText(part,motion,'de'),/steigen.*Terz.*G4–E2 → A4–F2/);
  assert.match(issueText(part,motion,'en'),/rise.*third.*Contrary motion/);
  assert.match(issueText(part,{...motion,step:8},'de'),/Verdeckte Quinte/);
  assert.match(issueText(part,{...motion,step:8},'en'),/Hidden fifth/);
  assert.deepEqual(issueNoteKeys(part,{...motion,code:'R54_FOURTH'}),new Set(['0:2','3:1']));
  const separated = {...motion,code:'R43_BATTUTA',step:8,fromStep:0};
  assert.equal(issueOrigin(part,separated),0);
  assert.deepEqual(issueNoteKeys(part,separated),new Set(['0:0','0:3','3:0','3:2']));
}
const fixed=applyVoiceNotesToPiece(free.piece,0,[voices[0].notes[0],{...voices[0].notes[1],pitch:65},voices[0].notes[2]]);
assert.ok(!fixed.validation.violations.some(v=>v.code==='R42_PAR_5_8'));
const manual=makeChord(keyCtx,4,'major',2);
const edited=reviseScore(free,{harmonies:changeHarmony(free.piece,2,4,manual)});
assert.ok(edited.validation.violations.some(v=>v.code==='R08_CHORD' && v.step===2));
const parts = edited.piece.activeVoiceIds.map(id=>({id,target:id,role:edited.piece.voices[id].role}));
const shifted = assignParts(edited,parts,0,'major',1);
assert.equal(shifted.piece.pickupSteps,1);
assert.equal(shifted.piece.finalSteps,7);
assert.equal(shifted.piece.voices[0].notes[0].crossesBarline,true);
const rebared = assignParts(shifted,parts,0,'major',0);
assert.deepEqual(signature(rebared.piece),signature(edited.piece));
assert.equal(rebared.piece.harmonyAtStep[4].source,'manual');
assert.equal(rebared.piece.harmonyAtStep[4].chord.rootPc,manual.rootPc);
const next=applyVoiceNotesToPiece(edited.piece,0,fixed.piece.voices[0].notes,[0,1],96,edited);
assert.equal(next.piece.harmonyAtStep[3].source,'manual');
assert.equal(next.piece.harmonyAtStep[3].chord.label,manual.label);
assert.equal(free.piece.harmonies.length,3);
const restored=await importMusicXML(next.xmlPiano);
assert.equal(restored.data.piece.harmonyAtStep[3].chord.label,manual.label);
assert.deepEqual(signature(restored.data.piece),signature(next.piece));
const abc=importAbc('X:1\nM:3/4\nL:1/4\nK:C\nV:S\nG|C3|D3|C3|\nV:B\nz|C,3|G,3|C,3|');
assert.equal(abc.kind,'polyphony');
assert.deepEqual(abc.cantusDraft.notes.map(n=>n.startStep),[4,6,12,18]);
const sample=await importMusicXML(readFileSync(new URL('./fixtures/piano-38.musicxml',import.meta.url)));
assert.equal(sample.cantusVoiceId,null);
assert.deepEqual(sample.importedTracks.map(t=>t.draft.notes.length),[20,21,19,17]);
assert.deepEqual(signature((await importMusicXML(sample.data.xmlPiano)).data.piece),signature(sample.data.piece));

assert.equal(RULE_SOURCE.length,71);
assert.deepEqual(new Set(PROFILE_RULES.map(r=>r.code)),new Set(Object.keys(ARTINFUSER_RULES)));
assert.equal(new Set(PROFILE_RULES.map(r=>r.id)).size,PROFILE_RULES.length);
assert.throws(()=>normalizeProfile({fake:{severity:'red',cost:5}}));
assert.equal(issue.ruleId,'R42_PAR_5_8.fifths');
const profile=normalizeProfile({[issue.ruleId]:{severity:'yellow',cost:250}});
const value=evaluateProfile(free.reference,profile);
const count=free.reference.violations.filter(v=>v.ruleId===issue.ruleId).length;
assert.equal(value.redCount,free.reference.redCount-count);
assert.equal(value.yellowCost,free.reference.yellowCost+count*250);
assert.equal(evaluateProfile(free.reference,{}),free.reference);
assert.deepEqual(free.reference.violations,validatePiece(free.piece).violations);
assert.equal(checkedResult(free.piece).reference.redCount,free.reference.redCount);
for (const meter of ['3/4','4/4']) {
  const full=meter==='3/4'?'H.':'W';
  const fixedMelody=parseMelodyDraft(meter+' | G4:E | C5:'+full+' | D5:'+full+' | C5:'+full);
  const {start,bar}=timeBounds(fixedMelody);
  assert.equal(insertDraftBar(fixedMelody,0).notes[0].startStep,start);
  assert.equal(removeDraftBars(fixedMelody,0).pickupSteps,undefined);
  const short={...fixedMelody,finalSteps:bar-1};
  assert.equal(removeDraftBars(short,3).finalSteps,undefined);
  assert.throws(()=>pasteDraftRange(short,3*bar,{lengthSteps:bar,notes:[]}));
  for (const role of ['sp1','sp2','sp3','sp4','sp5']) {
    const {piece,validation}=await solveCounterpoint({fixedMelody,voiceRoles:{0:'cantus',3:role},mode:'major',tonic:0,effort:'fast'});
    assert.equal(validation.redCount,0);
    assert.deepEqual(piece.voices[0].notes.map(n=>n.startStep),[start,bar,2*bar,3*bar]);
    assert.ok(piece.voices[3].firstOnsetStep>=start);
    assert.equal(piece.harmonies[0].startStep,start);
  }
}
const ownRules={G37_SIMILAR:{severity:'red',cost:9000},R31_REPEAT_RED:{severity:'green',cost:1},G32_CLIMAX:{severity:'yellow',cost:300}};
let candidates=0;
const proposal=await solveCounterpoint({cantusPitches:[60,64,62,60],voiceRoles:{0:'cantus',3:'sp2'},
  onCandidate:(_,piece)=>{assert.ok(piece?.voices[0]?.notes.length);candidates++;},
  mode:'major',tonic:0,effort:'fast',ruleProfile:ownRules});
assert.ok(candidates>0);
assert.deepEqual(proposal.reference.violations,validatePiece(proposal.piece).violations);
// The reference keeps the original rules; the validation is the profile's view of the same score.
const viewed=evaluateProfile(proposal.reference,normalizeProfile(ownRules));
for (const key of ['redCount','yellowCost','greenCost']) assert.equal(proposal.validation[key],viewed[key]);
assert.deepEqual(proposal.piece.voices[0].notes.map(n=>n.pitch-proposal.cantusTranspositionSemitones),[60,64,62,60]);
console.log('PASS: checker, pickup, ABC/MIDI/XML, parts, editing and reference profiles');
