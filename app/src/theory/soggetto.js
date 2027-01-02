/**
 * A point of imitation as Josquin wrote them: one voice after the other sings the whole subject, in its own note values, from
 * its first note on and on the same beat, at the unison, octave, fifth or fourth. (In 148 such openings of his time, 430
 * entries: 81 % keep every note value, 97 % stand in one of these intervals, 99 % enter in consonance with all voices.)
 */
import { lockWindow } from './locks.js';
import { VOICE_IDS } from './constants.js';
import { diatonicPos, getIntervalLookup, mod12 } from './key.js';

const endOf = note => note.startStep + note.durationSteps;

/** The subject so many steps of the scale higher, or null where the key has no such tone. Raised and lowered tones stay so. */
export function movedBy(subject, steps, keyCtx) {
  if (!steps) return subject;
  const places = new Map();
  for (let pitch = 0; pitch < 128; pitch++) if (keyCtx.baseScalePcs.includes(mod12(pitch))) places.set(diatonicPos(pitch, keyCtx), pitch);
  const moved = subject.map(note => {
    const place = diatonicPos(note.pitch, keyCtx), pitch = places.get(place + steps) + note.pitch - places.get(place);
    return { ...note, pitch };
  });
  return moved.every(({ pitch }) => keyCtx.allowedPcs.has(mod12(pitch))) ? moved : null;
}

/**
 * Whether a line may take these steps: none wider than an octave, no tritone, no seventh. Repeated tones are welcome. Nor does
 * it outline a tritone within four notes that the subject itself has not (C D F from F upwards: F G B).
 */
function isSingable(notes, keyCtx, subject = notes) {
  const iv = getIntervalLookup(keyCtx), isTritone = (line, i, j) => Math.abs(line[i].pitch - line[j].pitch) === 6;
  for (let i = 0; i < notes.length; i++) for (let j = i + 2; j < Math.min(notes.length, i + 4); j++) if (isTritone(notes, i, j) && !isTritone(subject, i, j)) return false;
  return notes.every((note, i) => {
    if (!i) return true;
    const size = Math.abs(note.pitch - notes[i - 1].pitch), { genericInterval, isAugOrDim } = iv(notes[i - 1].pitch, note.pitch);
    return size <= 12 && genericInterval !== 7 && !(isAugOrDim && size > 0);
  });
}

/**
 * Whether two voices that sing these notes agree: what they strike together is consonant, a dissonance passes by step off the
 * half notes or is held over and resolved by step downwards, no perfect interval follows its like, and they do not meet on one
 * tone at a barline. `isBass(t)`: whether the lower one is the lowest voice that sounds then; above it a fourth is a dissonance.
 */
export function agree(upper, lower, isBass, keyCtx, { quarter, bar }) {
  const iv = getIntervalLookup(keyCtx), half = 2 * quarter, isStep = (a, b) => a !== b && Math.abs(a - b) <= 2 && iv(a, b).genericInterval === 2;
  const at = (notes, t) => notes.findIndex(note => note.startStep <= t && endOf(note) > t), rubs = (semi, t) => [1, 2, 10, 11].includes(semi) || ((semi === 5 || semi === 6) && isBass(t));
  const onsets = [...new Set([...upper, ...lower].map(({ startStep }) => startStep))].sort((a, b) => a - b);
  let before = null, crossed = 0;
  for (const t of onsets) {
    const i = at(upper, t), j = at(lower, t);
    if (i < 0 || j < 0) { before = null; continue; }
    const a = upper[i], b = lower[j], semi = mod12(a.pitch - b.pitch), newA = a.startStep === t, newB = b.startStep === t;
    if (a.pitch < b.pitch && ++crossed > 2) return false;
    if (a.pitch === b.pitch && t % bar === 0) return false; // §53
    if (rubs(semi, t)) {
      if (newA && newB) return false;
      const [notes, k, other, l] = newA ? [upper, i, lower, j] : [lower, j, upper, i], note = notes[k], held = other[l], onBeat = t % half === 0;
      const passes = !onBeat && note.durationSteps <= quarter && k > 0 && isStep(notes[k - 1].pitch, note.pitch) && (!notes[k + 1] || isStep(note.pitch, notes[k + 1].pitch));
      const resolves = onBeat && k > 0 && endOf(held) - t <= half && t - held.startStep >= endOf(held) - t && endOf(held) % bar !== 0 
        // §65: into no tone that sounds already, unless in the bass far below
        && (!other[l + 1] || (isStep(held.pitch, other[l + 1].pitch) && other[l + 1].pitch < held.pitch && (mod12(other[l + 1].pitch - note.pitch) !== 0 || (held.pitch - note.pitch > 2 && isBass(t)))));
      if (!passes && !resolves) return false;
    }
    if (before && newA && newB && (semi === 0 || semi === 7)) {
      const moved = a.pitch !== before.a && b.pitch !== before.b;
      if (moved && mod12(before.a - before.b) === semi) return false;
      if (moved && isBass(t) && (a.pitch > before.a) === (b.pitch > before.b) && Math.abs(a.pitch - before.a) > 2) return false;
    }
    before = { a: a.pitch, b: b.pitch };
  }
  return true;
}

/** The notes up to the first rest: what comes after it cannot be imitated yet. */
export function unbroken(notes) {
  const gap = notes.findIndex((note, i) => i > 0 && endOf(notes[i - 1]) !== note.startStep);
  return gap < 0 ? notes : notes.slice(0, gap);
}

/**
 * The ways in which all `voices` (from the highest to the lowest) can enter with the subject, the best first. `lead` begins,
 * as it stands. Each way lists { voice, steps, notes } in the order of the entries; `cost` is low for short, even or paired
 * distances and for answers at the octave and the fifth or fourth in turn. Subjects with a rest in them have no plan yet.
 * line: what the lead sings when the subject is only its beginning. others: the voices that sing along without imitating.
 */
export function entryPlans(subject, { voices, lead, ranges, keyCtx, quarter, bar, distances = [2, 1, 3], line = subject, others = [] }) {
  if (!subject.length || unbroken(line).length < line.length || subject.some((note, i) => note !== line[i])) return [];
  const found = [], length = endOf(subject.at(-1)) - subject[0].startStep, moved = new Map();
  const sung = steps => { if (!moved.has(steps)) { const notes = movedBy(subject, steps, keyCtx); moved.set(steps, notes && isSingable(notes, keyCtx, subject) ? notes : null); } return moved.get(steps); };
  const entry = (voice, steps, by) => {
    const notes = sung(steps), { min, max } = ranges[voice];
    return notes?.every(({ pitch }) => pitch >= min && pitch <= max) ? { voice, steps, notes: notes.map(note => ({ ...note, startStep: note.startStep + by })) } : null;
  };
  const at = ({ notes }) => notes[0].startStep, place = ({ voice }) => VOICE_IDS.indexOf(voice), lowest = Math.max(-1, ...others.map(voice => place({ voice })));
  /** Whether two entries agree, as far as `entries` tell who sings below them; `until`: from then on others may have joined. */
  const fits = (a, b, entries, until = Infinity) => {
    const [upper, lower] = place(a) < place(b) ? [a, b] : [b, a], below = Math.min(lowest > place(lower) ? bar : Infinity, ...entries.filter(other => place(other) > place(lower)).map(at));
    return agree(upper.notes, lower.notes, t => t < below && t < until, keyCtx, { quarter, bar });
  };
  const kind = steps => ((steps % 7) + 7) % 7;
  const grow = (entries, cost) => {
    if (entries.length === voices.length && !entries.every((a, i) => entries.every((b, j) => j <= i || fits(a, b, entries)))) return;
    if (entries.length === voices.length) return void found.push({ entries, cost: cost + shapeCost(entries.map(at), bar) });
    const last = entries.at(-1);
    for (const voice of voices) if (!entries.some(other => other.voice === voice)) for (const distance of distances) for (const steps of ANSWERS) {
      const next = entry(voice, steps, at(last) - subject[0].startStep + distance * bar);
      if (!next || !entries.every(other => fits(other, next, [...entries, next], at(next) + Math.min(...distances) * bar))) continue;
      const alone = distance * bar >= length ? ALONE : 0; // the voice before has finished already: no overlap
      grow([...entries, next], cost + alone + DISTANCE_COST[distance] + (kind(steps) ? FIFTH_COST : 0) + (kind(steps) && kind(steps) === kind(last.steps) ? SAME_COST : 0) + neighbourCost(voices, entries, voice));
    }
  };
  const { min, max } = ranges[lead], first = line.every(({ pitch }) => pitch >= min && pitch <= max) ? { voice: lead, steps: 0, notes: line } : null;
  if (first) grow([first], 0);
  return found.sort((a, b) => a.cost - b.cost);
}
/** Even distances are as good as pairs (a, b, a). */
function shapeCost(starts, bar) {
  const gaps = starts.slice(1).map((start, i) => (start - starts[i]) / bar);
  return gaps.every(gap => gap === gaps[0]) || (gaps.length === 3 && gaps[0] === gaps[2] && gaps[1] >= gaps[0]) ? 0 : UNEVEN;
}
/** The voices rather enter in order, or in pairs, than jump over one another. */
const neighbourCost = (voices, entries, voice) => entries.length > 1 && Math.abs(voices.indexOf(voice) - voices.indexOf(entries.at(-1).voice)) > 2 ? 1 : 0;
const ANSWERS = [0, -7, 7, -14, 14, -3, -4, 3, 4, -10, -11, 10, 11]; // steps of the scale: unison and octaves, fourths and fifths
const DISTANCE_COST = { 1: 1, 2: 0, 3: 1.5, 4: 3, 5: 4 }, ALONE = 4, FIFTH_COST = 1, SAME_COST = 2, UNEVEN = 1.5;

/**
 * The passages in which a voice of a finished point of imitation sings the subject note for note, the given one included:
 * { voice, startStep, endStep }. Nobody else has any. They are read from the notes, so a passage that was changed is none.
 * Any voice may hold the last tone on beyond its passage.
 */
export function quotedPassages(piece) {
  const entries = piece.plannedEntries ?? [], lead = entries.find(({ voice }) => piece.voices[voice]?.role === 'melody');
  if (!lead) return [];
  const passage = ({ voice, startStep, endStep }) => (piece.voices[voice]?.notes ?? []).filter(note => note.startStep >= startStep && note.startStep < endStep).map(note => ({ ...note, durationSteps: Math.min(note.durationSteps, endStep - note.startStep) }));
  const model = passage(lead), place = ({ pitch }) => diatonicPos(pitch, piece.keyCtx);
  const isLiteral = entry => {
    const notes = passage(entry), last = notes.length - 1;
    return last > 0 && last < model.length && notes.every((note, i) => place(note) - place(notes[0]) === place(model[i]) - place(model[0]) && note.startStep - notes[0].startStep === model[i].startStep - model[0].startStep && note.durationSteps === model[i].durationSteps);
  };
  const answers = entries.filter(entry => entry !== lead && isLiteral(entry));
  return answers.length ? [lead, ...answers] : [];
}

/** Locks that keep the entries of a point of imitation, with the silence before them, when a part of it is written anew. */
export function entryLocks(piece) {
  return (piece.plannedEntries ?? []).filter(({ voice }) => !['cantus', 'melody'].includes(piece.voices[voice]?.role)).map(({ voice, endStep }) => lockWindow(piece, voice, 0, endStep));
}

/**
 * §58: whether the given line is still alone at this step because the voices that were asked to imitate it have not begun.
 * In an unfinished score `plannedEntries` also lists those whose entry is not known yet, in a finished one the given line too.
 */
export function singsAlone(piece, step) {
  return Boolean(piece.plannedEntries?.length) && piece.activeVoiceIds.every(id => {
    const { role, notes } = piece.voices[id];
    return role === 'cantus' || role === 'melody' || !(notes[0]?.startStep <= step);
  });
}
