import { timeBounds } from './meter.js';

// Store half-open intervals in eighths from the first sounding grid position.
// Pickup changes and quarter/eighth conversions must not shift a lock.
export function lockWindow(piece,voice,start,end) {
  const scale=2/(piece.stepsPerQuarter??1);
  const origin=timeBounds(piece).start;
  return {voice,start:(start-origin)*scale,end:(end-origin)*scale};
}
export function lockSteps(piece,lock) {
  const scale=(piece.stepsPerQuarter??1)/2;
  const origin=timeBounds(piece).start;
  return [origin+lock.start*scale,origin+lock.end*scale];
}
export function intersects(lock,span) {
  return lock.voice===span.voice && lock.start<span.end && span.start<lock.end;
}
// The parts of [start,end) left after removing `removed` steps at `cut` and
// inserting `inserted` steps there. An insertion splits whatever sounds across it.
export function spliceSpan(start,end,cut,removed,inserted) {
  const before=Math.min(end,cut)-start, after=end-Math.max(start,cut+removed);
  const shift=inserted-removed;
  if (before>0 && after>0) return inserted ? [[start,cut],[cut+inserted,end+shift]] : [[start,end+shift]];
  if (before>0) return [[start,start+before]];
  if (after>0) return [[Math.max(start,cut+removed)+shift,end+shift]];
  return [];
}
// Locks stay on their music when whole bars are inserted or removed.
export function spliceLocks(before,after,locks,at,removed,inserted) {
  const eighths=score=>2/(score.stepsPerQuarter??1);
  const bar=timeBounds(before).bar*eighths(before);
  const oldOrigin=timeBounds(before).start*eighths(before);
  const origin=timeBounds(after).start*eighths(after), end=timeBounds(after).end*eighths(after);
  return locks.flatMap(lock=>spliceSpan(oldOrigin+lock.start,oldOrigin+lock.end,at*bar,removed*bar,inserted*bar)
    .map(([a,b])=>({voice:lock.voice,start:Math.max(origin,a)-origin,end:Math.min(end,b)-origin}))
    .filter(l=>l.end>l.start));
}
export function toggleLock(locks,span) {
  const rest=locks.filter(l=>!intersects(l,span));
  return rest.length===locks.length ? [...locks,span] : rest;
}
function snapshot(piece,lock) {
  const [start,end]=lockSteps(piece,lock);
  const bounds=timeBounds(piece);
  if (start<bounds.start || end>bounds.end || end<=start) throw new Error('Ungültiger Schutzbereich.');
  const chord=lock.voice==='chord';
  const events=chord ? piece.harmonies : piece.voices[lock.voice]?.notes;
  if (!events) return null;
  return events.filter(n=>n.startStep<end && n.endStep>start).map(n=>{
    const span=lockWindow(piece,lock.voice,n.startStep,n.endStep);
    const c=n.chord, p=n.spelling;
    return [span.start,span.end,...(chord
      ? [c.id,c.rootPc,c.rootDeg,c.inversion,c.quality,c.bassPc,c.thirdPc,c.fifthPc,c.seventhPc]
      : [n.pitch,p?.step,p?.alter,p?.octave])];
  });
}
export function assertLocks(before,after,locks=[]) {
  for (const lock of locks) {
    const a=snapshot(before,lock), b=snapshot(after,lock);
    if (!a || !b || JSON.stringify(a)!==JSON.stringify(b))
      throw new Error('Fixierung zuerst lösen · Unlock selection first');
  }
}
