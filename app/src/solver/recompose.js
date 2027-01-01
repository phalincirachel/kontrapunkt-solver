import { solveCounterpoint } from './solver.js';
import { composeAround } from './composeAround.js';
import { repairScore } from './repair.js';
import { timeBounds } from '../theory/meter.js';
import { buildPiece, plannedAt } from '../theory/score.js';
import { assertLocks, lockSteps } from '../theory/locks.js';
import { validatePiece } from './judge.js';
import { evaluateProfile } from '../validator/ruleProfile.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';
import { textureIssues } from './texture.js';
import { scorePreview } from './preview.js';

const resolution = piece => piece.stepsPerQuarter ?? 1;
const fixed = track => ['cantus','melody'].includes(track.role);

// Both scores use the same pickup and final bar. Work on the finer grid so
// neither an edited eighth nor a new florid figure has to be rounded.
function scaled(events, factor) {
  return events.map(e => ({...e,startStep:e.startStep*factor,endStep:e.endStep*factor,
    durationSteps:(e.endStep-e.startStep)*factor}));
}

function spliceEvents(old, fresh, windows) {
  const protectedEvents = old.filter(e=>windows.some(([a,b])=>a<e.endStep && e.startStep<b));
  // A lock through a tied note protects the entire note. Empty windows
  // are kept too, since they may represent protected rests.
  const excluded = windows.concat(protectedEvents.map(e=>[e.startStep,e.endStep])).sort((a,b)=>a[0]-b[0]);
  const result = protectedEvents.slice();
  for (const event of fresh) {
    let start = event.startStep;
    const add = end => {
      if (end>start) result.push({...event,startStep:start,endStep:end,durationSteps:end-start});
    };
    for (const [a,b] of excluded) {
      if (a>=event.endStep) break;
      if (b<=start) continue;
      add(a);
      start=b;
    }
    add(event.endStep);
  }
  return result.sort((a,b)=>a.startStep-b.startStep);
}

export function combineScores(piece, donor, locks) {
  const stepsPerQuarter = Math.max(resolution(piece),resolution(donor));
  const a=stepsPerQuarter/resolution(piece), b=stepsPerQuarter/resolution(donor);
  if (piece.measures!==donor.measures || (piece.meter??'4/4')!==(donor.meter??'4/4') ||
      ['pickupSteps','finalSteps'].some(k=>(piece[k]||0)*a!==(donor[k]||0)*b))
    throw new Error('Incompatible bar lengths');
  const windows=id=>locks.filter(l=>l.voice===id).map(l=>lockSteps(piece,l).map(s=>s*a));
  const voices={};
  for (const id of piece.activeVoiceIds) {
    const track=piece.voices[id], notes=scaled(track.notes,a);
    voices[id]={role:track.role,notes:fixed(track) ? notes :
      spliceEvents(notes,scaled(donor.voices[id].notes,b),windows(id))};
  }
  const harmonies=spliceEvents(scaled(piece.harmonies,a),scaled(donor.harmonies,b),windows('chord'));
  const result=buildPiece({...piece,...plannedAt(piece,step=>step*a),voices,harmonies,stepsPerQuarter,
    pickupSteps:piece.pickupSteps*a||0,finalSteps:piece.finalSteps*a||0});
  assertLocks(piece,result,locks);
  return result;
}

// A composed voice may rest before it enters. Any other silent bar, unless it
// was locked as a rest, has not been written yet.
export function openBars(piece, locks=[]) {
  const {bar,start,end}=timeBounds(piece);
  const given=piece.activeVoiceIds.map(id=>piece.voices[id]).find(fixed);
  const sounds=(track,a,b)=>track.notes.some(n=>n.startStep<b && n.endStep>a);
  let open=0;
  for (const id of piece.activeVoiceIds) {
    const track=piece.voices[id];
    if (fixed(track)) continue;
    const held=locks.filter(l=>l.voice===id).map(l=>lockSteps(piece,l)).sort((a,b)=>a[0]-b[0]);
    const entry=track.notes[0]?.startStep;
    for (let m=Math.floor(start/bar);m<piece.measures;m++) {
      const from=Math.max(start,m*bar), to=Math.min(end,(m+1)*bar);
      if (from>=to || sounds(track,from,to) || (m<2 && to<=entry)) continue;
      // An isorhythmic voice has nothing to say where the given melody rests.
      if (track.role==='iso' && given && !sounds(given,from,to)) continue;
      if (held.reduce((at,[a,b])=>a<=at && b>at ? b : at,from)<to) open++;
    }
  }
  return open;
}

// Intermediate states come from a solver that knows nothing about the locks.
// Show them the way they would be merged: locked passages stay where they are.
export function lockedPreview(frame,piece,locks) {
  const from=frame.piece;
  const stepsPerQuarter=Math.max(resolution(piece),resolution(from));
  const a=stepsPerQuarter/resolution(piece), b=stepsPerQuarter/resolution(from);
  const windows=id=>locks.filter(l=>l.voice===id).map(l=>lockSteps(piece,l).map(s=>s*a));
  const voices={};
  for (const id of piece.activeVoiceIds) {
    const track=piece.voices[id], notes=scaled(track.notes,a), held=windows(id);
    const fresh=from.voices[id];
    voices[id]={role:track.role,
      notes:fixed(track) ? notes : spliceEvents(notes,scaled(fresh?.notes??[],b),held),
      availableMeasures:fixed(track) || held.length ? piece.measures : fresh?.availableMeasures};
  }
  const chords=windows('chord');
  const inside=step=>chords.some(([x,y])=>step>=x && step<y);
  const harmonies=from.harmonies.map(h=>({startStep:h.startStep*b,label:h.label}))
    .filter(h=>!inside(h.startStep))
    .concat(piece.harmonies.filter(h=>inside(h.startStep*a))
      .map(h=>({startStep:h.startStep*a,label:h.chord.label})));
  return {...frame,piece:{stepsPerQuarter,meter:piece.meter,measures:piece.measures,
    pickupSteps:piece.pickupSteps*a||0,finalSteps:piece.finalSteps*a||0,
    activeVoiceIds:piece.activeVoiceIds,keyCtx:piece.keyCtx,voices,harmonies}};
}

function signature(piece) {
  const q=resolution(piece);
  return JSON.stringify(piece.activeVoiceIds.map(id=>piece.voices[id].notes.map(n=>
    [n.pitch,n.startStep/q,n.durationSteps/q])));
}

// Badly treated dissonances, as far as the chosen rules count them.
const dissonances = v => v.violations.filter(x=>x.code==='Y61_DISSONANCE' && x.severity!=='green').length;

function assess(piece,profile,locks) {
  const reference=validatePiece(piece,{dissonance:true}), v=evaluateProfile(reference,profile);
  const texture=textureIssues(piece,reference);
  const music=computeMusicalityPenalty(piece,reference);
  const allowHalfBars=piece.harmonicRhythm==='half-bars';
  const hardStyle=allowHalfBars ? 0 : (v.styleExceptions?.length??0);
  const softStyle=allowHalfBars ? (v.styleExceptions?.length??0)*55 : 0;
  const overlaps=texture.reduce((sum,t)=>sum+t.cost,0);
  // `plain` orders candidates as if the dissonance rule did not exist.
  const extra=v.violations.filter(x=>x.code==='Y61_DISSONANCE');
  const without=(severity,value)=>extra.reduce((sum,x)=>x.severity===severity ? sum-(value?x.cost:1) : sum,
    value ? v[severity+'Cost'] : v[severity+'Count']);
  return {piece,reference,music,open:openBars(piece,locks),
    rank:[v.redCount,v.redCost,dissonances(v),v.yellowCount,v.yellowCost,texture.length,overlaps,hardStyle,
      music+GREEN_COST_WEIGHT*v.greenCost+softStyle],
    plain:[v.redCount,v.redCost,without('yellow'),without('yellow',true),texture.length,overlaps,hardStyle,
      music+GREEN_COST_WEIGHT*without('green',true)+softStyle]};
}
const ordered = key => (x,y) => {
  if (x.open!==y.open) return x.open-y.open;
  for (let i=0;i<x[key].length;i++) if (x[key][i]!==y[key][i]) return x[key][i]-y[key][i];
  return 0;
};
const compare = ordered('rank'), comparePlain = ordered('plain');

export async function recompose({piece,locks,profile,effort='standard',shouldCancel,onProgress,onPreview}) {
  assertLocks(piece,piece,locks);
  const ids=piece.activeVoiceIds, anchors=ids.filter(id=>fixed(piece.voices[id]));
  if (anchors.length!==1 || piece.measures<3 || ids.length<2) throw new Error('Invalid cantus');
  const anchor=piece.voices[anchors[0]], q=resolution(piece);
  const bar=piece.totalSteps/piece.measures;
  const regular=anchor.role==='cantus' && !piece.pickupSteps && !piece.finalSteps &&
    anchor.notes.length===piece.measures && anchor.notes.every((n,i)=>n.startStep===i*bar && n.durationSteps===bar);
  const input=regular ? {cantusPitches:anchor.notes.map(n=>n.pitch)} :
    {fixedMelody:{measures:piece.measures,stepsPerQuarter:q,meter:piece.meter,
      pickupSteps:piece.pickupSteps,finalSteps:piece.finalSteps,notes:anchor.notes},
      harmonicRhythm:piece.harmonicRhythm};
  const [limit,budget]=({fast:[2,500],standard:[3,1500],thorough:[5,3500],deep:[7,6500]})[effort];
  const baseline=assess(piece,profile,locks), original=signature(piece);
  const show=onPreview && (frame=>onPreview(lockedPreview(frame,piece,locks)));
  const showMerge=scorePreview(onPreview,'splice');
  // Locked notes or chords in the composed parts must be composed around.
  const constrained=locks.some(l=>l.voice==='chord' || !fixed(piece.voices[l.voice]));
  if (shouldCancel?.()) throw new Error('Cancelled');
  // Each source of candidates keeps its own list, so that a new one never crowds
  // the others out of the seam and polishing passes.
  const pool=[], own=[], aware=[], seen=new Set();
  let best=null;
  let alternateBest=null;
  // The list of the plain search is filled as before, so that its joins and
  // polishing passes still find everything they used to find.
  function collect(donor,at=null,list=pool,size=limit) {
    if (!donor || shouldCancel?.()) return;
    const candidate=combineScores(piece,donor,locks);
    const notes=signature(candidate);
    if (notes===original) return;
    const key=(list===pool ? 0 : list===aware ? 1 : 2)+notes+JSON.stringify(candidate.harmonies.map(h=>[h.startStep,h.chord.id]));
    if (seen.has(key)) return;
    seen.add(key);
    if (at!=null) showMerge?.(candidate,at*candidate.totalSteps/candidate.measures);
    const assessed=assess(candidate,profile,locks);
    consider(assessed);
    list.push(assessed);
    list.sort(list===pool ? comparePlain : compare);
    if (list.length>size) list.pop();
  }
  const composedShare=constrained ? 30 : 0;
  if (constrained) {
    try {
      const composed=await composeAround({piece,locks,effort,shouldCancel,
        onPreview:scorePreview(show,'recompose'),
        onProgress:percent=>onProgress?.(Math.round(percent*composedShare/100))});
      for (const candidate of composed) collect(candidate,null,own,2);
    } catch (error) {
      if (shouldCancel?.() || error.message==='Cancelled') throw error;
      console.warn('composeAround failed, using the harmony solver only',error);
    }
  }
  // The harmony solver invents its own bass and chords. Its results, spliced
  // around the locks, are a second source of candidates.
  async function harmonize(list,from,to,dissonance=false) {
    try {
      const solved=await solveCounterpoint({...input,effort,shouldCancel,meter:piece.meter,
        voiceRoles:Object.fromEntries(ids.map(id=>[id,piece.voices[id].role])),
        vocalRanges:piece.vocalRanges,mode:piece.keyCtx.mode,tonic:piece.keyCtx.root,
        musicaFicta:Boolean(piece.keyCtx.musicaFicta),
        autoTransposeCf:false,ruleProfile:profile,onPreview:show,donor:true,dissonance,
        onProgress:info=>onProgress?.(from+Math.round(info.percent*(to-from)/100)),
        onCandidate:(_,donor)=>collect(donor,null,list)});
      collect(solved.piece,null,list);
    } catch (error) {
      if (!pool.length && !own.length || shouldCancel?.()) throw error;
    }
  }
  const settled=()=>best && !best.rank[2];
  await harmonize(pool,composedShare,constrained ? 55 : 70);
  // Around locks, also search while judging the dissonances, unless a clean
  // version is already there.
  if (constrained && !settled()) await harmonize(aware,55,70,true);
  // Preserve complete phrases on either side of a join. Only cross at
  // boundaries where no voice sustains a note and no harmony is split.
  const {start,end}=timeBounds(piece);
  const slices=(score,m)=>{
    const step=m*score.totalSteps/score.measures;
    return score.harmonyAtStep[step]?.startStep<step ||
      ids.some(id=>score.voices[id].atStep[step]?.span.startStep<step);
  };
  for (const list of [pool,aware]) for (const {piece:donor} of list.slice()) {
    const seams=[start];
    for (let m=1;m<piece.measures;m++) {
      if (!slices(piece,m) && !slices(donor,m)) seams.push(m*bar);
    }
    seams.push(end);
    // Limit expensive whole-score evaluations on long imported scores.
    const stride=Math.max(1,Math.ceil((seams.length-1)/(limit*12)));
    for (let i=0;i<seams.length-1;i+=stride) {
      if (shouldCancel?.()) throw new Error('Cancelled');
      const left=seams[i], right=seams[Math.min(seams.length-1,i+stride)];
      for (const [from,to] of [[left,right],[left,end],[start,right]]) {
        const keep=[];
        for (const voice of [...ids,'chord']) {
          if (start<from) keep.push({voice,start:0,end:(from-start)*2/q});
          if (to<end) keep.push({voice,start:(to-start)*2/q,end:(end-start)*2/q});
        }
        if (keep.length) collect(combineScores(piece,donor,keep),Math.floor(from/bar),list);
      }
    }
  }
  function consider(candidate) {
    if (signature(candidate.piece)===original || candidate.open>baseline.open) return;
    // A half-written score breaks few rules only because little sounds in it.
    // It is no yardstick for a version that fills the empty bars.
    const completes=candidate.open<baseline.open;
    // Fewer errors or fewer badly treated dissonances make a version better even
    // where lesser findings differ. Otherwise nothing may get worse.
    const hard=[0,1,2].map(i=>candidate.rank[i]-baseline.rank[i]).find(x=>x) ?? 0;
    if (!completes && (hard>0 || (!hard && (
        candidate.reference.yellowCost>baseline.reference.yellowCost ||
        candidate.rank.slice(3, 8).some((x, i) => x > baseline.rank[i+3]))))) return;
    assertLocks(piece,candidate.piece,locks);
    if (completes || hard<0 || candidate.rank[8] <= baseline.rank[8]) {
      if (!best || compare(candidate,best)<0) best=candidate;
    } else if (baseline.reference.redCount === 0
      && candidate.reference.greenCost <= Math.max(baseline.reference.greenCost, 60)) {
      if (!alternateBest || compare(candidate,alternateBest)<0) alternateBest=candidate;
    }
  }
  const polish=[...pool.map(c=>({c,dissonance:false})),
    ...[...aware,...own].map(c=>({c,dissonance:true}))];
  async function improve(c,dissonance,i,count) {
    if (shouldCancel?.()) throw new Error('Cancelled');
    const polished=await repairScore(c.piece,{dissonance,reference:dissonance ? c.reference : undefined,
      locks,profile,shouldCancel,budget:Math.ceil(budget/Math.max(1,pool.length)),onPreview:show,
      onProgress:(n,max)=>onProgress?.(70+Math.floor(30*(i+n/max)/count))});
    if (polished.changed) consider(assess(polished.piece,profile,locks));
  }
  for (const [i,{c,dissonance}] of polish.entries()) await improve(c,dissonance,i,polish.length+1);
  if (best?.rank[2]) await improve(best,true,polish.length,polish.length+1);
  if (shouldCancel?.()) throw new Error("Cancelled");
  const found=best ?? alternateBest;
  // The search was sparing; what is shown follows the rule text.
  return found && {...found,reference:validatePiece(found.piece,{dissonance:true,sparing:false})};
}
