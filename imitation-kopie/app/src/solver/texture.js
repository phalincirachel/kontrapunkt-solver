import { isChordToneAtStep } from '../validator/nct.js';

/**
 * Psychoacoustic Lower-Interval Limit / Minimum Masking penalty (Huron 2001/2016; Harrison & Pearce 2020).
 * O(1) lookup penalizing rough close intervals in low registers (below E3 / C3 / A2).
 * Strictly Band-3 soft cost — never rejects a valid voicing.
 */
export function lowerIntervalMaskingCost(loPitch, hiPitch, isStrongBeat = false) {
  if (loPitch == null || hiPitch == null) return 0;
  const dist = hiPitch - loPitch;
  if (dist <= 0 || dist > 7) return 0;
  let c = 0;
  if (dist === 3 || dist === 4) {
    if (loPitch < 45) c = 62;
    else if (loPitch < 48) c = 34;
    else if (loPitch < 52) c = 10;
  } else if (dist === 5 || dist === 6) {
    if (loPitch < 41) c = 48;
    else if (loPitch < 45) c = 26;
  } else if (dist === 7) {
    if (loPitch < 43) c = 16;
  } else if (dist === 2) {
    if (loPitch < 48) c = 52;
    else if (loPitch < 55) c = 20;
  } else if (dist === 1 && loPitch < 52) {
    c = 28;
  }
  return isStrongBeat ? Math.round(c * 1.25) : c;
}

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
