import { scorePreview } from './preview.js';
import { buildVoiceTrack, buildPiece } from '../theory/score.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { isPitchAllowedForChord, mod12 } from '../theory/key.js';
import { assertLocks, intersects, lockWindow } from '../theory/locks.js';
import { validatePiece } from './judge.js';
import { evaluateProfile } from '../validator/ruleProfile.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';
import { textureIssues } from './texture.js';
import { roughMoments } from './ear.js';

function replacePitch(piece,id,n,pitch) {
  const track=piece.voices[id], notes=track.notes.slice();
  notes[n.index]={pitch,startStep:n.startStep,durationSteps:n.durationSteps};
  const voice=buildVoiceTrack(id,track.role,notes,piece.measures,piece.stepsPerQuarter,piece.meter);
  return {...piece,voices:{...piece.voices,[id]:voice}};
}

function describe(piece,reference,profile) {
  const v=evaluateProfile(reference,profile);
  const texture=textureIssues(piece,reference);
  const clashes=texture.reduce((sum,x)=>sum+x.cost,0);
  const music=computeMusicalityPenalty(piece,reference);
  // Songs keep their own weights; their search does not listen for these moments.
  const rough=piece.activeVoiceIds.some(id=>piece.voices[id].role==='melody') ? [] : roughMoments(piece,reference.nctMap);
  const roughness=rough.reduce((sum,x)=>sum+x.cost,0);
  return {piece,reference,validation:v,rough,roughness,texture,clashes,music,style:music+v.greenCost*GREEN_COST_WEIGHT};
}

// Never accept a lateral move or exchange a yellow for a harsher overlap.
function improves(a,b) {
  const x=a.validation,y=b.validation;
  const allowHalfBars=a.piece.harmonicRhythm==='half-bars';
  if (x.redCount>y.redCount || x.redCost>y.redCost ||
      (!allowHalfBars && (x.styleExceptions?.length??0)>(y.styleExceptions?.length??0)) ||
      x.yellowCount>y.yellowCount || x.yellowCost>y.yellowCost ||
      a.clashes>b.clashes || a.texture.length>b.texture.length) return false;
  if (x.redCount<y.redCount || x.redCost<y.redCost) return true;
  if (a.style>b.style) return false;
  return x.yellowCount<y.yellowCount || x.yellowCost<y.yellowCost || a.clashes<b.clashes ||
    (a.roughness<b.roughness && a.style<b.style) ||
    (x.greenCost<y.greenCost && a.style<b.style);
}

function locations(state,locks,manual) {
  const {piece,validation:v,texture}=state;
  const result=new Map();
  const reds=v.violations.filter(x=>x.severity==='red');
  const others=[...texture,...v.violations.filter(x=>x.severity==='yellow'),...state.rough];
  if (manual) others.push(...v.violations.filter(x=>x.severity==='green'));
  const collect=list=>{
    for (const delta of [0,-1,1,-2,2]) for (const issue of list) {
      for (const id of issue.voices?.length ? issue.voices : piece.activeVoiceIds) {
        const track=piece.voices[id];
        if (!track || ['cantus','melody'].includes(track.role)) continue;
        for (const s of [issue.step,issue.fromStep]) {
          if (s==null) continue;
          const st=track.atStep[s];
          if (!st) continue;
          const n=track.notes[st.noteIndex+delta];
          if (!n || locks.some(l=>intersects(l,lockWindow(piece,id,n.startStep,n.endStep)))) continue;
          result.set(id+'/'+n.index,{id,n});
        }
      }
    }
  };
  collect(reds);
  collect(others);
  return [...result.values()];
}

function pitches(piece,id,n,candidateChord = null) {
  const range=piece.vocalRanges?.[id]??VOCAL_RANGES[id];
  const chord=candidateChord ?? piece.harmonyAtStep[n.startStep]?.chord;
  const barSteps = piece.totalSteps / Math.max(1, piece.measures);
  const isFinalBar = Math.floor(n.startStep / barSteps) === piece.measures - 1;
  const opts=[];
  for (let p=range.min;p<=range.max;p++) {
    if (p!==n.pitch && isPitchAllowedForChord(mod12(p), piece.keyCtx, chord, isFinalBar)) opts.push(p);
  }
  const score=p=>Math.abs(p-n.pitch)+(chord?.pcsSet.has(p%12)?0:4);
  return opts.sort((a,b)=>score(a)-score(b));
}

// For a new chord, keep existing notes wherever possible. Move at most two
// structural pitches to nearby chord tones, then recheck the complete piece.
function* reharmonizations(state,locks,preview) {
  const {piece,validation:v}=state;
  const windows=new Set();
  for (const issue of [...state.texture,...v.violations.filter(i=>i.severity!=='green')]) {
    for (const s of [issue.step,issue.fromStep,issue.step-1]) {
      const h=piece.harmonyAtStep[s];
      if (h && !['manual','file'].includes(h.source) &&
        !locks.some(l=>intersects(l,lockWindow(piece,'chord',h.startStep,h.endStep)))) windows.add(h);
    }
  }
  for (const h of windows) {
    preview?.(piece,h.startStep);
    const ids=piece.activeVoiceIds.filter(id=>piece.voices[id].atStep[h.startStep]);
    if (ids.length<2) continue;
    const pitchesAtStart=ids.map(id=>piece.voices[id].atStep[h.startStep].pitch);
    const bottom=Math.min(...pitchesAtStart);
    const barSteps = piece.totalSteps / Math.max(1, piece.measures);
    const hMeas = Math.floor(h.startStep / barSteps);
    const hIsPenult = hMeas === piece.measures - 2;
    const hIsLast = hMeas === piece.measures - 1;
    const proposals=[];
    for (const chord of piece.keyCtx.chords) {
      if (chord.id===h.chord.id || chord.isSeventh) continue;
      if (chord.isMusicaFicta && !((chord.fictaRole === 'cadence' && hIsPenult) || (chord.fictaRole === 'final' && hIsLast))) continue;
      const edits=[];
      for (const id of ids) {
        const track=piece.voices[id],st=track.atStep[h.startStep];
        const n=st.span;
        if (!st.isOnset) continue;
        const fits=p=>st.pitch===bottom ? p%12===chord.bassPc : chord.pcsSet.has(p%12);
        if (fits(n.pitch)) continue;
        if (['cantus','melody'].includes(track.role) ||
            locks.some(l=>intersects(l,lockWindow(piece,id,n.startStep,n.endStep)))) {
          edits.push(null);
          break;
        }
        const alternatives=pitches(piece,id,n,chord).filter(fits).sort((a,b)=>Math.abs(a-n.pitch)-Math.abs(b-n.pitch));
        edits.push(alternatives.length?{id,n,alternatives}:null);
      }
      if (edits.length>2 || edits.includes(null)) continue;
      proposals.push({chord,edits});
    }
    proposals.sort((a,b)=>a.edits.length-b.edits.length);
    for (const {chord,edits} of proposals) {
      const replacement={...h,chord};
      const harmonies=piece.harmonies.map(old=>old===h?replacement:old);
      const harmonyAtStep=piece.harmonyAtStep.slice();
      harmonyAtStep.fill(replacement,h.startStep,h.endStep);
      const base={...piece,harmonies,harmonyAtStep};
      if (!edits.length) yield base;
      else {
        const [a,b]=edits;
        for (const p of a.alternatives.slice(0,2)) {
          const next=replacePitch(base,a.id,a.n,p);
          if (!b) yield next;
          else for (const q of b.alternatives.slice(0,2)) yield replacePitch(next,b.id,b.n,q);
        }
      }
    }
  }
}


// Rhythm-preserving repair operates directly on the displayed score. There
// is no regeneration, octave retry, or fallback that can bypass the locks.
// By hand (`manual`) the findings are reported by the rule text, as everywhere in the interface; the search is sparing.
export async function repairScore(piece,{dissonance,reference=validatePiece(piece,{dissonance}),profile=null,locks=[],
  manual=true,budget=1500,shouldCancel,onProgress,onPreview}={}) {
  const preview = scorePreview(onPreview, 'repair');
  const before=describe(piece,reference,profile);
  let best=before, tested=0;
  const consider=p=>{
    tested++;
    const ref=validatePiece(p, {
      includeStrictNotes: false,
      includeInputWarnings: false,
      skipDetails: true,
      dissonance,
      maxRedCount: profile ? Infinity : best.validation.redCount,
    });
    if (!profile && (ref.redCount>best.validation.redCount || ref.yellowCount>best.validation.yellowCount ||
        ref.yellowCost>best.validation.yellowCost)) return;
    const candidate=describe(p,ref,profile);
    if (improves(candidate,best)) best=candidate;
  };
  const pause=async()=>{
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    onProgress?.(tested,budget);
    await new Promise(resolve=>setTimeout(resolve,0));
  };
  for (let pass=0;pass<(manual?4:2) && tested<budget;pass++) {
    const start=best;
    if (!manual && !best.texture.length && !best.rough.length && !best.validation.redCount && !best.validation.yellowCount) break;
    const chordLimit=tested+Math.floor((budget-tested)/2);
    for (const candidate of reharmonizations(start,locks,preview)) {
      if (tested>=chordLimit) break;
      if (tested%48===0) await pause();
      consider(candidate);
    }
    const targets=locations(best,locks,manual);
    for (const {id,n} of targets) {
      const base=best.piece;
      preview?.(base,n.startStep);
      for (const pitch of pitches(base,id,n).slice(0,manual?10:4)) {
        if (tested>=budget) break;
        if (tested%48===0) await pause();
        consider(replacePitch(base,id,n,pitch));
      }
      if (tested>=budget) break;
    }
    if (start===best && tested<budget) {
      // Joint moves can cross an intermediate parallel or a transient dissonance.
      for (const {id,n} of targets) {
        if (tested>=budget) break;
        const base=best.piece;
        preview?.(base,n.startStep);
        const nearby=targets.filter (t=>t.id===id ? t.n.index===n.index+1 :
          t.id>id && t.n.startStep<n.endStep && n.startStep<t.n.endStep);
        for (const other of nearby.slice(0,3)) {
          for (const p of pitches(base,id,n).slice(0,4)) {
            const temp=replacePitch(base,id,n,p);
            for (const q of pitches(base,other.id,other.n).slice(0,4)) {
              if (tested>=budget) break;
              if (tested%48===0) await pause();
              consider(replacePitch(temp,other.id,other.n,q));
            }
          }
        }
      }
    }
    if (manual && tested<budget) {
      for (const [i,h] of best.piece.harmonies.entries()) {
        if (h.source==='manual' || h.source==='file' ||
            locks.some(l=>intersects(l,lockWindow(piece,'chord',h.startStep,h.endStep)))) continue;
        for (const chord of piece.keyCtx.chords) {
          if (tested>=budget) break;
          if (chord.id===h.chord.id) continue;
          if (tested%48===0) await pause();
          const harmonies=best.piece.harmonies.map((old,j)=>j===i?{...old,chord}:{...old});
          consider(buildPiece({...best.piece,harmonies}));
        }
        if (tested>=budget) break;
      }
    }
    if (start===best) break;
  }
  assertLocks(piece,best.piece,locks);
  if (best!==before) {
    const fullRef=validatePiece(best.piece,{dissonance});
    best={...best,reference:fullRef,validation:evaluateProfile(fullRef,profile)};
  }
  const shown=state=>{
    const byText=validatePiece(state.piece,{dissonance,sparing:false});
    return {...state,reference:byText,validation:evaluateProfile(byText,profile)};
  };
  return manual ? {...shown(best),changed:best!==before,tested,before:shown(before)} : {...best,changed:best!==before,tested,before};
}
