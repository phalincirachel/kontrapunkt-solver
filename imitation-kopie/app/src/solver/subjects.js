// A subject is a single phrase of the *given* line. Staff intervals and
// duration ratios survive octave adaptation, modal answers and diminution.
import { VOCAL_RANGES } from '../theory/constants.js';
import { diatonicPos, isPitchAllowedForChord, mod12 } from '../theory/key.js';
import { timeBounds } from '../theory/meter.js';
import { position } from './variants.js';

function connected(notes) {
  return notes.every((n, i) => !i || n.startStep === notes[i - 1].endStep);
}

export function cantusSubjects(piece) {
  const voice = piece.activeVoiceIds.find(id => ['cantus', 'melody'].includes(piece.voices[id].role));
  if (voice == null) return [];
  const { notes } = piece.voices[voice];
  const { bar } = timeBounds(piece);
  const limit = (piece.measures - 2) * bar;
  const subjects = [];
  for (let i = 0; i + 2 < notes.length && notes[i].startStep < limit; i++) {
    for (let count = 6; count >= 3; count--) {
      const phrase = notes.slice(i, i + count);
      if (phrase.length !== count || !connected(phrase)) continue;
      const staff = phrase.map(n => position(n, piece.keyCtx));
      const offsets = staff.map(p => p - staff[0]);
      const steps = staff.slice(1).map((p, j) => p - staff[j]);
      const leap = steps.some(d => Math.abs(d) >= 2);
      const turn = steps.some(d => d < 0) && steps.some(d => d > 0);
      // A three-note scale, oscillation or single repeated pitch is too
      // commonplace to count as an audible answer in a flowing upper voice.
      if (new Set(staff).size < 3 || (count === 3 && !leap) ||
          steps.filter(d => !d).length > 1 || steps.some(d => Math.abs(d) > 4)) continue;
      const head = i === 0;
      const afterRest = !head && notes[i - 1].endStep < phrase[0].startStep;
      const value = (head ? 40 : afterRest ? 24 : Math.max(0, 15 - 3 * i)) +
        (count === 3 ? -34 : 11 * (count - 4)) + (turn ? 9 : 0) + (leap ? 6 : 0);
      subjects.push({ voice, phrase, offsets, staffStart: staff[0], value });
    }
  }
  // Reserve space for short fallback subjects even in long, varied songs.
  const sorted = subjects.sort((a, b) => b.value - a.value);
  return [...sorted.filter(s => s.phrase.length > 3).slice(0, 15),
          ...sorted.filter(s => s.phrase.length === 3).slice(0, 6)];
}

// Inspect the final sounding spans, independently of how the proposal arose.
// Disallow cuts inside a tie, silent holes and replies in the source voice.
export function identifyEntry(piece, subject, voice, startStep) {
  const { phrase, offsets } = subject;
  if (voice === subject.voice || startStep <= phrase[0].startStep) return null;
  const track = piece.voices[voice];
  const onset = track.atStep[startStep];
  if (!onset?.isOnset) return null;
  const notes = track.notes.slice(onset.noteIndex, onset.noteIndex + phrase.length);
  if (notes.length !== phrase.length || !connected(notes)) return null;
  const base = position(notes[0], piece.keyCtx);
  if (!notes.every((note, i) =>
      position(note, piece.keyCtx) - base === offsets[i] &&
      note.durationSteps * phrase[0].durationSteps === phrase[i].durationSteps * notes[0].durationSteps)) return null;
  const semitones = notes[0].pitch - phrase[0].pitch;
  return { sourceVoice: subject.voice, sourceStep: phrase[0].startStep, voice, startStep,
    endStep: notes.at(-1).endStep, count: notes.length, semitones,
    firstEntry: onset.noteIndex === 0,
    exact: notes.every((n, i) => n.pitch - phrase[i].pitch === semitones),
    ratio: notes[0].durationSteps / phrase[0].durationSteps };
}

function register(piece, id) {
  const { min, max } = piece.vocalRanges?.[id] ?? VOCAL_RANGES[id];
  const pitches = new Map();
  for (let p = min; p <= max; p++) {
    if (piece.keyCtx.baseScalePcs.includes(mod12(p))) pitches.set(diatonicPos(p, piece.keyCtx), p);
  }
  return pitches;
}

// Use the rhythm that the solver wrote. In species 5 we can also replace a
// complete group between two attacks with a new proportional rhythm.
function* windows(piece, id, subject, limit, bar) {
  const { notes, role } = piece.voices[id];
  const { phrase } = subject;
  const maxDelay = Math.max(4 * bar, phrase.at(-1).endStep - phrase[0].startStep);
  for (const n of notes) {
    if (n.startStep <= phrase[0].startStep) continue;
    if (n.startStep >= limit || n.startStep > phrase[0].startStep + maxDelay) break;
    const durations = new Set([n.durationSteps]);
    if (role === 'sp5') {
      for (const factor of [1, 0.5, 0.25, 2]) durations.add(phrase[0].durationSteps * factor);
    }
    for (const first of durations) {
      const ratio = first / phrase[0].durationSteps;
      if (ratio < 0.125 || ratio > 2) continue;
      let end = n.startStep;
      const rhythm = phrase.map(note => {
        const startStep = end;
        const durationSteps = note.durationSteps * first / phrase[0].durationSteps;
        end += durationSteps;
        return { startStep, durationSteps };
      });
      if (end > limit || end <= phrase[1].startStep || (ratio < 1 && n.startStep < phrase[1].startStep) ||
          !rhythm.every(a => Number.isInteger(a.durationSteps))) continue;
      const next = piece.voices[id].atStep[end];
      if (!next?.isOnset) continue;
      const old = notes.slice(n.index, next.noteIndex);
      if (!connected(old)) continue;
      const same = old.length === rhythm.length && old.every((a, j) => a.durationSteps === rhythm[j].durationSteps);
      if (!same && role !== 'sp5') continue;
      yield { index: n.index, remove: old.length, rhythm };
    }
  }
}

// A late *first* entry is distinct from a rest inside a sounding part.
// Only delay the beginning of a moving part to a normal §18 entry beat.
function canOpenHere(piece, id, subject, start, bar) {
  const role = piece.voices[id].role;
  const quarter = piece.stepsPerQuarter ?? 1;
  if (subject.phrase[0].index || piece.pickupSteps || start >= bar * 3 ||
      !['sp2', 'sp3', 'sp5'].includes(role) || start % quarter || !(start % bar)) return false;
  if (role === 'sp2' && bar === 4 * quarter && start % bar !== 2 * quarter) return false;
  if (piece.numVoices === 2 && start >= bar * 2) return false;
  for (let s = 0; s < start; s++) {
    const remaining = piece.activeVoiceIds.filter(v => v !== id && piece.voices[v].atStep[s]);
    if (!remaining.length || (s >= bar && piece.numVoices > 2 && remaining.length < 2)) return false;
  }
  return true;
}

function transpositions(piece, id, pitches, subject, window, bar) {
  const { phrase, offsets } = subject;
  const { index, remove, rhythm } = window;
  const start = rhythm[0].startStep;
  const track = piece.voices[id];
  const previous = track.notes[index - 1], next = track.notes[index + remove];
  const canDelay = previous && canOpenHere(piece, id, subject, start, bar);
  const voiceOrder = piece.activeVoiceIds.indexOf(id);
  const results = [];
  for (const [pos, pitch] of pitches) {
    const answer = [];
    let cost = 0;
    for (let j = 0; j < rhythm.length; j++) {
      const n = rhythm[j];
      const p = pitches.get(pos + offsets[j]);
      const chord = piece.harmonyAtStep[n.startStep]?.chord;
      if (p == null || !isPitchAllowedForChord(mod12(p), piece.keyCtx, chord)) break;
      const crosses = piece.activeVoiceIds.some((v, order) => {
        if (v === id) return false;
        const t = piece.voices[v].atStep[n.startStep];
        if (!t) return false;
        return order < voiceOrder ? t.pitch < p : t.pitch > p;
      });
      if (crosses) break;
      if (!chord?.pcsSet.has(mod12(p))) cost += n.startStep % bar === 0 ? 34 : 6;
      cost += Math.abs(p - track.atStep[n.startStep].pitch);
      answer.push({ ...n, pitch: p });
    }
    if (answer.length !== rhythm.length) continue;
    const before = previous ? Math.abs(previous.pitch - pitch) : 2;
    const after = Math.abs(next.pitch - answer.at(-1).pitch);
    if (after > 12) continue;
    const boundary = distance => distance === 0 ? 24 : Math.max(0, distance - 2) * 4;
    cost += boundary(after);
    const span = mod12(pitch - phrase[0].pitch);
    const perfect = [0, 5, 7].includes(span);
    const exact = answer.every((n, i) => n.pitch - pitch === phrase[i].pitch - phrase[0].pitch);
    const delay = start - phrase[0].startStep;
    const ratio = rhythm[0].durationSteps / phrase[0].durationSteps;
    const value = subject.value + (perfect ? 14 : 0) + (exact ? 7 : 0) +
      (ratio === 1 ? 12 : ratio === .5 ? 7 : 0) +
      (index === 0 ? 25 : 0) + (delay % bar === 0 ? 8 : 0) +
      (start < phrase.at(-1).endStep ? 7 : 0) - Math.floor(delay * 2 / bar);
    const plan = { voice: id, subject, index, remove, answer, startStep: start, value };
    if (before <= 12) results.push({ ...plan, estimate: value - cost - boundary(before) });
    if (canDelay) results.push({ ...plan, delayEntry: true, value: value + 24, estimate: value + 8 - cost });
  }
  return results;
}

export function planAnswers(piece, subjects) {
  const { bar } = timeBounds(piece);
  const limit = (piece.measures - 2) * bar;
  const plans = [];
  for (const id of piece.activeVoiceIds) {
    if (['cantus', 'melody'].includes(piece.voices[id].role)) continue;
    const pitches = register(piece, id);
    for (const subject of subjects) {
      for (const window of windows(piece, id, subject, limit, bar)) {
        plans.push(...transpositions(piece, id, pitches, subject, window, bar));
      }
    }
  }
  // Keep the longest and most characteristic explanation of identical sounds.
  const seen = new Set();
  return plans.sort((a, b) => b.estimate - a.estimate).filter(p => {
    const key = [p.voice, p.startStep, p.delayEntry, ...p.answer.flatMap(n => [n.pitch, n.durationSteps])].join();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
