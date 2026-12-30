// End-to-end test of the optional path, independent of the legacy benchmark.
// A missing echo is legitimate, a falsely advertised one is not.
import assert from 'node:assert/strict';
import { PRESET_CANTUS_FIRMI, parseTextMelody } from '../src/io/parsers.js';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { validatePiece } from '../src/validator/validator.js';
import { timeBounds } from '../src/theory/meter.js';
import { diatonicPos } from '../src/theory/key.js';

const presets = PRESET_CANTUS_FIRMI;
assert.equal(new Set(presets.map(x => x.id)).size, 8);
const cases = presets.flatMap(c => ['2v_sp3','3v_melange'].map(ensemble => ({
  name: c.id, ensemble, cantusPitches: c.pitches, mode: c.suggestedMode,
})));
for (const [index, ensemble] of [[0,'4v_s_cf_melange'],[2,'4v_t_cf_melange'],[7,'4v_s_cf_melange'],
  [3,'4v_s_iso'],[0,'2v_sp4'],[0,'2v_sp5']]) {
  const c = presets[index];
  cases.push({name:c.id,ensemble,cantusPitches:c.pitches,mode:c.suggestedMode});
}
cases.push({name:'triple',ensemble:'3v_melange',cantusPitches:presets[3].pitches,mode:'major',meter:'3/4'},
  {name:'rhythmic',ensemble:'2v_sp3', fixedMelody:parseTextMelody('3/4 | C4:H D4:Q | E4:Q F4:Q E4:Q | G4:H E4:Q | D4:H. | C4:H.'), mode:'major'});

function verify({piece,entryReport:report,cantusTranspositionSemitones:transpose}, input, rests) {
  const ref = validatePiece(piece,{dissonance:true});
  assert.equal(ref.redCount,0);
  assert.equal(validatePiece(piece).redCount,0);
  const given = piece.activeVoiceIds.find(id=>['melody','cantus'].includes(piece.voices[id].role));
  const source = piece.voices[given].notes;
  const pitches = input.cantusPitches ?? input.fixedMelody.notes.map(n => n.pitch);
  assert.deepEqual(source.map(n => n.pitch - (transpose ?? 0)),pitches);
  if (input.fixedMelody) {
    const times = (notes, q) => notes.map(n=>[n.startStep/q,n.durationSteps/q]);
    assert.deepEqual(times(source,piece.stepsPerQuarter ?? 1),times(input.fixedMelody.notes,input.fixedMelody.stepsPerQuarter ?? 1));
  }
  for (const e of report.entries) {
    assert.equal(e.sourceVoice,given);
    assert.notEqual(e.voice,given);
    assert.ok(e.startStep > e.sourceStep && e.endStep <= (piece.measures-2)*timeBounds(piece).bar);
    assert.ok(e.count >= 3);
    const sequence = (id,start) => {
      const t = piece.voices[id], first = t.atStep[start];
      assert.ok(first.isOnset);
      const group = t.notes.slice(first.noteIndex, first.noteIndex + e.count);
      assert.equal(group.length,e.count);
      return group.map((n,i)=>{
        if (i) assert.equal(group[i-1].endStep,n.startStep);
        return [diatonicPos(n.pitch,piece.keyCtx)-diatonicPos(first.pitch,piece.keyCtx), n.durationSteps/group[0].durationSteps];
      });
    };
    assert.deepEqual(sequence(given,e.sourceStep),sequence(e.voice,e.startStep));
  }
  if (report.rest) {
    assert.ok(rests);
    const {voice,startStep,endStep} = report.rest;
    assert.notEqual(voice,given);
    assert.ok(piece.voices[voice].atStep.slice(startStep,endStep).every(n=>!n));
    assert.ok(piece.voices[voice].atStep[endStep].isOnset);
    assert.ok(ref.violations.some(i=>i.code === 'Y18_REST' && i.severity === 'yellow'));
  }
  return ref;
}

const rows = [];
const rests = process.argv.includes('--rests');
for (const { name, ensemble, ...input } of cases) {
  const voiceRoles = ENSEMBLE_PRESETS.find(p => p.id===ensemble).roles;
  const real = Date.now;
  let time = 0, solved;
  try {
    Date.now = () => ++time;
    solved = await solveCounterpoint({ ...input, voiceRoles, effort:'fast', imitation:true, allowInternalRests:rests });
  } finally { Date.now = real; }
  const ref = verify(solved,input,rests);
  const { entries, rest, reason } = solved.entryReport;
  rows.push({entries,rest,ref});
  const answers = entries.map(e=>e.count+'@'+e.startStep+(e.firstEntry?'*':'')).join('+');
  console.log(name+'/'+ensemble+' '+(answers||reason)+(rest?' +rest':'')+' R='+ref.redCount+' Y='+ref.yellowCount+' G='+ref.greenCount);
}
const count = test => rows.filter(test).length;
console.log('SUMMARY',JSON.stringify({cases: rows.length, withoutRed:count(r=>!r.ref.redCount),
  clean:count(r=>!r.ref.redCount&&!r.ref.yellowCount), answers:count(r=>r.entries.length),
  opening:count(r=>r.entries.some(e=>!e.sourceStep)), long:count(r=>r.entries.some(e=>e.count>=4)),
  twoAnswers:count(r=>r.entries.length>1), rests:count(r=>r.rest)}));
assert.ok(rows.some(r=>r.entries.some(e=>e.count>=4)));
