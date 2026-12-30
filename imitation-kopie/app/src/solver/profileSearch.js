import { scorePreview } from './preview.js';
import { normalizeProfile, evaluateProfile } from '../validator/ruleProfile.js';
import { validatePiece } from '../validator/validator.js';
import { buildPiece } from '../theory/score.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { GREEN_COST_WEIGHT, computeMusicalityPenalty } from './musicality.js';

export function profileRank(v, music, allowHalfBars = false) {
  const hardStyle = allowHalfBars ? 0 : (v.styleExceptions?.length || 0);
  const softStyle = allowHalfBars ? (v.styleExceptions?.length || 0) * 55 : 0;
  return [v.redCount, v.redCost, hardStyle, v.yellowCost, v.greenCost * GREEN_COST_WEIGHT + music + softStyle];
}
function better(a,b) {
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) return a[i]<b[i];
  return false;
}

// Keep the canonical solver and validator independent of mutable UI settings.
// A personal profile ranks complete proposals from all three search paths.
// The additional pass enumerates pitches independently of the strict figure
// filters, so downgraded rules can actually be violated by a candidate.
export async function searchWithProfile(input, solve) {
  const preview = scorePreview(input.onPreview, 'profile');
  const profile=normalizeProfile(input.ruleProfile);
  const dissonance=input.dissonance || Object.keys(profile).some(id=>id.startsWith('Y61_'));
  const started=Date.now();
  let best;
  const consider=(found,piece,music,shift,tier)=>{
    const reference=dissonance ? validatePiece(piece,{dissonance}) : found;
    const validation=evaluateProfile(reference,profile);
    input.onCandidate?.(validation,piece,music,shift,tier,reference);
    const score=profileRank(validation,music,piece.harmonicRhythm==='half-bars');
    if (!best || better(score,best.score)) {
      best={piece,validation,reference,score,musicalityPenalty:music,keyCtx:piece.keyCtx,
        cantusTranspositionSemitones:shift,fallbackTier:tier};
    }
  };
  const seed=await solve({...input,ruleProfile:null,onCandidate:consider,
    onProgress:info=>{if(info.phase!=='done') input.onProgress?.(info);}});
  consider(seed.validation,seed.piece,seed.musicalityPenalty,seed.cantusTranspositionSemitones,seed.fallbackTier);
  const ids=best.piece.activeVoiceIds.filter(id=>!['cantus','melody'].includes(best.piece.voices[id].role));
  const test=patch=>{
    const p=buildPiece({...best.piece,...patch});
    const v=validatePiece(p,{dissonance});
    consider(v,p,computeMusicalityPenalty(p,v),best.cantusTranspositionSemitones,best.fallbackTier);
  };
  const passes=input.effort==='deep'?3:input.effort==='fast'?1:2;
  for (let pass=0;pass<passes;pass++) {
    const before=best;
    for (const id of ids) {
      if (input.shouldCancel?.()) throw new Error('Abgebrochen.');
      input.onProgress?.({phase:'lns',percent:97+pass,message:'Regelprofil · '+(pass+1)+'/'+passes});
      await new Promise(resolve=>setTimeout(resolve,0));
      const range=(best.piece.vocalRanges||VOCAL_RANGES)[id];
      const indices=best.piece.voices[id].notes.map(n=>n.index);
      if (pass%2) indices.reverse();
      for (const index of indices) {
        const {voices,keyCtx}=best.piece;
        const track=voices[id], n=track.notes[index];
        preview?.(best.piece, n.startStep);
        for (let pitch=range.min;pitch<=range.max;pitch++) {
          if (pitch===n.pitch || !keyCtx.allowedPcs.has(pitch%12)) continue;
          const notes=track.notes.slice();
          notes[index]={pitch,startStep:n.startStep,durationSteps:n.durationSteps};
          test({voices:{...voices,[id]:{role:track.role,notes}}});
        }
      }
    }
    for (const [i,h] of best.piece.harmonies.entries()) {
      if (h.source==='manual' || h.source==='file') continue;
      preview?.(best.piece, h.startStep);
      for (const chord of best.keyCtx.chords) {
        if (chord.id===h.chord.id) continue;
        test({harmonies:best.piece.harmonies.map((old,j)=>j===i?{...old,chord}:{...old})});
      }
    }
    if (best===before) break;
  }
  best.elapsedMs=Date.now()-started;
  if (best.validation.redCount) best.fallbackTier='best_effort';
  else if (best.fallbackTier==='best_effort') best.fallbackTier='expanded';
  input.onProgress?.({phase:'done',percent:100,message:'Fertig',elapsedMs:best.elapsedMs});
  return best;
}
