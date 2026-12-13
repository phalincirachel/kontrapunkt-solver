import { isChordToneAtStep } from '../validator/nct.js';

// A stylistic preference, independent of rule colours. Evaluate the sounding
// pair, including held notes. Two moving quarters and consonant pairs are free.
export function overlapCost(a,b,step,quarter,interval,bass) {
  if (![1,2,6,10,11].includes(interval) && !(bass && interval===5)) return 0;
  if (!a.info || !b.info || isChordToneAtStep(a.info,step) || isChordToneAtStep(b.info,step)) return 0;
  const suspension = a.info.type==='suspension' || b.info.type==='suspension';
  const x = a.st.span.durationSteps, y = b.st.span.durationSteps;
  const mixed = Math.min(x,y)<=quarter && Math.max(x,y)>=2*quarter;
  if (!suspension && !mixed) return 0;
  const harsh = interval===1 || interval===11 || interval===6;
  return (suspension ? 170 : 260) + (harsh ? 140 : 0) + (bass ? 70 : 0);
}

export function textureIssues(piece,validation) {
  const issues=[];
  if (piece.numVoices<3) return issues;
  for (let s=0;s<piece.totalSteps;s++) {
    const notes=[];
    let low=Infinity;
    for (const id of piece.activeVoiceIds) {
      const st=piece.voices[id].atStep[s];
      if (!st) continue;
      low=Math.min(low,st.pitch);
      const info=validation.nctMap.get(id)?.[st.noteIndex];
      if (info && !isChordToneAtStep(info,s)) notes.push({id,st,info});
    }
    for (let i=0;i<notes.length;i++) for (let j=i+1;j<notes.length;j++) {
      const a=notes[i], b=notes[j];
      if (!(a.st.isOnset || b.st.isOnset || a.info.susStep===s || b.info.susStep===s)) continue;
      const interval=Math.abs(a.st.pitch-b.st.pitch)%12;
      const cost=overlapCost(a,b,s,piece.stepsPerQuarter??1,interval,Math.min(a.st.pitch,b.st.pitch)===low);
      if (cost) issues.push({step:s,voices:[a.id,b.id],cost});
    }
  }
  return issues;
}
