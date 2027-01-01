import { buildPiece, plannedAt } from './score.js';
import { timeBounds } from './meter.js';
import { intersects, lockWindow, spliceLocks, spliceSpan } from './locks.js';
import { validatePiece } from '../validator/validator.js';
import { exportMidiBytes, exportMusicXML } from '../io/musicxml.js';

// Editor history retains the musical state only. Produce each download on demand.
export function checkedResult(piece, metadata = {}, bpm = 96, reference = validatePiece(piece, { dissonance: true })) {
  const validation = { ...reference, nctByVoice: Object.fromEntries(reference.nctMap) };
  return {
    piece, validation, reference:validation, locks:metadata.locks ?? [],
    revision: (metadata.revision ?? -1) + 1,
    imported: Boolean(metadata.imported), notices: metadata.notices ?? [],
    uncertain: Boolean(metadata.uncertain),
    cantusTranspositionSemitones: metadata.cantusTranspositionSemitones ?? 0,
    fallbackTier: metadata.fallbackTier ?? 'checked',
    elapsedMs: metadata.elapsedMs ?? 0,
    musicalityPenalty: metadata.musicalityPenalty ?? 0,
    get xmlSatb() { return exportMusicXML(piece, 'satb'); },
    get xmlPiano() { return exportMusicXML(piece, 'piano'); },
    get midiBytes() { return exportMidiBytes(piece, bpm); },
  };
}

export function reviseScore(result, changes, bpm = 96, refreshEstimates = false) {
  const grid = score => score.stepsPerQuarter ?? 1;
  const next = { ...result.piece, ...changes };
  if (grid(next) !== grid(result.piece)) Object.assign(next, plannedAt(result.piece, step => step * grid(next) / grid(result.piece)));
  const {start,end} = timeBounds(next);
  for (const id of next.activeVoiceIds) {
    let cursor = start;
    for (const n of next.voices[id].notes) {
      if (n.startStep < cursor || n.startStep+n.durationSteps > end || n.durationSteps < 1)
        throw new RangeError('Überlappung oder Note außerhalb der Partitur.');
      cursor = n.startStep+n.durationSteps;
    }
  }
  // buildPiece assigns indices to harmony spans. Isolate old revisions.
  next.harmonies = next.harmonies.map(h=>({...h}));
  const piece = buildPiece(next);
  // Chords of hand-written bars ('sketch') always follow the notes, unless locked.
  const held = h => (result.locks ?? []).some(l => intersects(l,lockWindow(piece,'chord',h.startStep,h.endStep)));
  const stale = h => (h.source==='sketch' || (refreshEstimates && h.source==='estimated')) && !held(h);
  if (piece.harmonies.some(stale)) {
    const harmonies = piece.harmonies.map(h=>stale(h)
      ? {...h,chord:suggestChord(piece,h.startStep,h.endStep)} : h);
    return checkedResult(buildPiece({...piece,harmonies}), result, bpm);
  }
  return checkedResult(piece, result, bpm);
}

// The score below the input before anything is generated: the given melody in
// its voice, every other part still to be written.
export function sketchScore(score, bpm = 96) {
  const {bar,start,end} = timeBounds(score);
  const harmonies = Array.from({length:score.measures},(_,m)=>({
    startStep:Math.max(start,m*bar), endStep:Math.min(end,(m+1)*bar), chord:score.keyCtx.chords[0], source:'sketch',
  }));
  const result = reviseScore({piece:buildPiece({...score,harmonies})},{},bpm);
  result.revision = 0;
  result.sketch = true;
  return result;
}

// Insert or remove whole bars in every voice, together with chords and locks.
export function spliceBars(result, at, removed, inserted, bpm = 96) {
  const {piece} = result;
  const {bar} = timeBounds(piece);
  if (inserted && !at && piece.pickupSteps) at = 1;
  const measures = piece.measures-removed+inserted;
  if (measures < 1) throw new RangeError('Die Partitur braucht mindestens einen Takt.');
  const pickupSteps = removed && !at ? 0 : piece.pickupSteps || 0;
  // A bar appended behind a short final bar completes it.
  const finalSteps = (removed ? at+removed >= piece.measures : at >= piece.measures) ? 0 : piece.finalSteps || 0;
  const splice = events => events.flatMap(e => spliceSpan(e.startStep,e.endStep,at*bar,removed*bar,inserted*bar)
    .map(([startStep,endStep]) => ({...e,startStep,endStep,durationSteps:endStep-startStep})));
  const voices = {};
  for (const id of piece.activeVoiceIds) {
    voices[id] = {role:piece.voices[id].role,notes:splice(piece.voices[id].notes)};
  }
  const harmonies = splice(piece.harmonies);
  if (inserted && piece.harmonies.length) {
    if (piece.finalSteps && !finalSteps && !removed) harmonies.at(-1).endStep = piece.measures*bar;
    const near = piece.harmonies.findLast(h => h.startStep < at*bar) ?? piece.harmonies[0];
    for (let m=at; m<at+inserted; m++) {
      harmonies.push({chord:near.chord,source:'sketch',startStep:m*bar,endStep:(m+1)*bar});
    }
  }
  const after = {...piece,measures,pickupSteps,finalSteps};
  const locks = spliceLocks(piece,after,result.locks ?? [],at,removed,inserted);
  const plans = plannedAt(piece, step => step < at*bar ? step : Math.max(at*bar, step - removed*bar) + inserted*bar);
  return reviseScore({...result,locks,piece},{voices,harmonies,measures,pickupSteps,finalSteps,...plans},bpm);
}

// Estimate from the actual sounding pitches. Never trade a manual chord for fewer warnings.
export function suggestChord(piece, start, end) {
  const {keyCtx, activeVoiceIds, voices} = piece;
  const bass = activeVoiceIds.at(-1);
  let best, bestCost = Infinity;
  for (const c of keyCtx.chords) {
    let cost = c.isSeventh ? 2 : 0;
    for (let s=start; s<end; s++) {
      const weight = s === start ? end-start+1 : 1;
      for (const id of activeVoiceIds) {
        const note = voices[id].atStep[s];
        if (!note) continue;
        const pc = note.pitch % 12;
        if (!c.pcsSet.has(pc)) cost += weight * 3;
        if (id===bass && pc!==c.bassPc) cost += weight;
      }
    }
    if (cost < bestCost) { best = c; bestCost = cost; }
  }
  return best;
}

export function inferHarmonies(piece, measures = null) {
  const {bar,start,end} = timeBounds(piece);
  const old = piece.harmonies.length ? piece.harmonies : Array.from({length:piece.measures},(_,i)=>({
    startStep: Math.max(start,i*bar), endStep:Math.min(end,(i+1)*bar), source:'estimated',
  }));
  const harmonies = old.map(h=>{
    if ((measures && !measures.includes(Math.floor(h.startStep/bar))) || h.source === 'manual' || h.source === 'file') return {...h};
    return {...h, source:'estimated', chord:suggestChord(piece,h.startStep,h.endStep)};
  });
  const result = buildPiece({...piece,harmonies});
  return {piece:result,validation:validatePiece(result,{dissonance:true})};
}

// Reinterpret barlines without inserting time, deleting rests or rearticulating ties.
// The user chooses the pickup length in eighth notes, even for quarter-grid files.
export function rebarScore(piece, eighths) {
  const scale = 2 / (piece.stepsPerQuarter ?? 1);
  const old = timeBounds(piece);
  const bar = old.bar * scale;
  if (!Number.isInteger(eighths) || eighths < 0 || eighths >= bar)
    throw new RangeError('Ungültiger Auftakt.');
  if (eighths === (piece.pickupSteps || 0) * scale) return piece;
  const start = eighths ? bar - eighths : 0;
  const shift = step => start + (step - old.start) * scale;
  const end = shift(old.end);
  if (end <= bar && start) throw new RangeError('Der erste Volltakt fehlt.');
  const voices = Object.fromEntries(piece.activeVoiceIds.map(id => {
    const {role, notes} = piece.voices[id];
    return [id, { role, notes: notes.map(n => ({
      ...n, startStep: shift(n.startStep), durationSteps: n.durationSteps * scale,
    })) }];
  }));
  const base = buildPiece({...piece, ...plannedAt(piece,shift), stepsPerQuarter: 2, measures: Math.ceil(end/bar),
    pickupSteps: eighths, finalSteps: end % bar, voices, harmonies: []});
  // Estimated chords can be inferred again. Preserve file, manual and generated
  // chord changes at the original sounding instants, including across barlines.
  const fixed = piece.harmonies.filter(h => h.source !== 'estimated').map(h => ({
    ...h, startStep: Math.max(start,shift(h.startStep)), endStep: Math.min(end,shift(h.endStep)),
  })).filter(h => h.startStep < h.endStep);
  const cuts = new Set([start,end]);
  for (let i=bar; i<end; i+=bar) cuts.add(i);
  for (const h of fixed) { cuts.add(h.startStep); cuts.add(h.endStep); }
  const times = [...cuts].sort((a,b)=>a-b);
  const harmonies = times.slice(0,-1).map((startStep,i) => {
    const endStep = times[i+1];
    const h = fixed.find(c=>c.startStep<=startStep && c.endStep>startStep);
    return h ? {...h,startStep,endStep}
      : {startStep,endStep,source:'estimated',chord:suggestChord(base,startStep,endStep)};
  });
  return buildPiece({...base,harmonies});
}
