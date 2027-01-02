/**
 * The beginning of the given line as a subject (soggetto) that other voices take up, one after the other.
 *
 * An answer may begin on any degree. Its steps on the staff stay the same and its semitones follow the mode: Zarlino's
 * *imitatione*. Where they stay the same as well it is a *fuga*. A leap between the final and the fifth above it may also
 * be answered the other way round, a fifth with a fourth: what later was called a tonal answer, known from Josquin's time on.
 */
import { diatonicPos, mod12 } from './key.js';

export const LEAST_ANSWER = 4; // with fewer notes nobody recognizes a melody

/** The place of a note on the staff; its written name counts where there is one. */
export function staffPosition({ pitch, spelling }, keyCtx) {
  if (spelling && Number.isInteger(spelling.octave) && /^[A-G]$/.test(spelling.step)) return 7 * spelling.octave + 'CDEFGAB'.indexOf(spelling.step);
  return diatonicPos(pitch, keyCtx);
}

const degreeOf = (position, keyCtx) => ((position - diatonicPos(keyCtx.root, keyCtx)) % 7 + 7) % 7;
const endOf = note => note.startStep + note.durationSteps;

/**
 * The notes of the given line that make up its subject: up to the first rest, every tone that is struck several times in a
 * row counted once (`merged` tells whether there are such tones).
 */
export function subjectOf(line) {
  const notes = [];
  let merged = false;
  for (const [i, note] of line.entries()) {
    if (i && endOf(line[i - 1]) !== note.startStep) break;
    if (i && line[i - 1].pitch === note.pitch) { merged = true; continue; }
    notes.push(note);
  }
  return { notes, merged };
}

/** Whether these staff steps can be told from a mere scale or a see-saw. */
const isTelling = steps => {
  const moves = steps.slice(1).map((step, i) => step - steps[i]);
  return new Set(steps).size >= 3 && (moves.some(move => Math.abs(move) > 1) || (moves.some(move => move > 0) && moves.some(move => move < 0)));
};

/**
 * The shapes an answer may have: staff steps counted from its first note, `from` which note of the subject on, and whether
 * it may begin at a certain place. The first shape keeps every interval of the beginning. `tonal` answers a fifth with a
 * fourth or the reverse. With `free` there are also those that help where a species cannot sing the beginning as it is:
 * `inverted`, in contrary motion (syncopations cannot rise by step, but they love to fall), and telling turns from
 * further on in the melody.
 */
export function shapesOf(subject, keyCtx, free = false) {
  const places = subject.notes.map(note => staffPosition(note, keyCtx)), steps = places.map(place => place - places[0]), anywhere = () => true;
  const shapes = [{ steps, from: 0, startsAt: anywhere }];
  for (let i = 1; i < Math.min(3, steps.length); i++) {
    const leap = steps[i] - steps[i - 1], from = degreeOf(places[i - 1], keyCtx), to = degreeOf(places[i], keyCtx);
    if (Math.abs(leap) !== 3 && Math.abs(leap) !== 4) continue;
    if (!(from === 0 && to === 4) && !(from === 4 && to === 0)) break;
    const change = Math.sign(leap) * (7 - 2 * Math.abs(leap)), before = steps[i - 1];
    shapes.push({ steps: steps.map((step, j) => j < i ? step : step + change), from: 0, tonal: true, startsAt: place => degreeOf(place + before, keyCtx) === to });
    break;
  }
  if (!free) return shapes;
  const mirrored = list => list.map(step => 0 - step);
  shapes.push({ steps: mirrored(steps), from: 0, inverted: true, startsAt: anywhere });
  for (let from = 1; from + LEAST_ANSWER <= steps.length && shapes.length < 24; from++) {
    const later = steps.slice(from).map(step => step - steps[from]);
    if (!isTelling(later.slice(0, LEAST_ANSWER))) continue;
    shapes.push({ steps: later, from, startsAt: anywhere }, { steps: mirrored(later), from, inverted: true, startsAt: anywhere });
  }
  return shapes;
}

/**
 * Ways for a cantus to sing on for so many more whole notes when its answers need the room, the best first: the beginning
 * of the melody once more where it joins on and closes well, else a leap that steps fill again, a step above or below the
 * final before the end.
 */
export function continuationsOf(line, bars, keyCtx, range) {
  const places = new Map(), pitches = line.map(note => note.pitch), low = Math.max(range.min, Math.min(...pitches) - 2), high = Math.min(range.max, Math.max(...pitches) + 2);
  for (let p = low; p <= high; p++) if (keyCtx.baseScalePcs.includes(mod12(p))) places.set(diatonicPos(p, keyCtx), p);
  const shape = line.map(note => staffPosition(note, keyCtx)), last = shape.at(-1), final = diatonicPos(keyCtx.root, keyCtx), found = [];
  const isFinal = place => (place - final) % 7 === 0;
  const again = [[shape[0], 1], [shape[0], 0]].map(([first, skip]) => shape.slice(skip, skip + bars).map(place => place + (skip ? last - first : 0))); // joined to the last note, or after it
  const extend = (way, cost) => {
    const now = way.length ? way.at(-1) : last, before = way.length > 1 ? way.at(-2) : way.length ? last : shape.at(-2), rest = bars - way.length;
    if (!rest) {
      const isAgain = again.some(other => other.length === bars && other.every((place, i) => place === way[i]));
      found.push({ cost: cost - (isAgain && bars > 2 ? 12 : 0), way });
      return;
    }
    for (const place of places.keys()) {
      const move = place - now, size = Math.abs(move), turned = Math.sign(now - before) !== Math.sign(move), leapt = Math.abs(now - before);
      if (!move || size > 4 || Math.abs(places.get(place) - (places.get(now) ?? pitches.at(-1))) === 6) continue;
      if (rest === 1 && (!isFinal(place) || (move !== -1 && !(move === 1 && keyCtx.hasLeadingTone && mod12(places.get(now)) === keyCtx.leadingTonePc)))) continue;
      if (leapt > 2 && (size > 2 || !turned)) continue; // a leap is filled again
      if (size > 1 && leapt > 1 && !turned) continue;
      const earlier = way.length > 2 ? way.at(-3) : way.length === 2 ? last : shape.at(-4 + way.length);
      if (place === before && now === earlier) continue; // no see-saw
      extend([...way, place], cost + [0, 0, 3, 5, 6][size] + (place === before ? 6 : 0) + (rest > 1 && isFinal(place) ? 7 : 0) + (rest === 1 && move === 1 ? 3 : 0) + (turned || size === 1 ? 0 : 3));
    }
  };
  if (bars <= 8) extend([], 0);
  return found.sort((a, b) => a.cost - b.cost).map(({ way }) => way.map(place => places.get(place)));
}

/**
 * The same for a melody in mixed values. It keeps its own rhythm and sings its last bars again, or its beginning or some
 * other bars before the two of its close, the former also on other degrees. `notes`: what it adds, `sources`: the bar each new bar comes from.
 */
export function returnsOf(line, bars, { bar, start, end }, keyCtx, range) {
  const places = new Map(), pitches = line.map(note => note.pitch), low = Math.max(range.min, Math.min(...pitches) - 2), high = Math.min(range.max, Math.max(...pitches) + 2);
  for (let p = low; p <= high; p++) if (keyCtx.baseScalePcs.includes(mod12(p))) places.set(diatonicPos(p, keyCtx), p);
  /** What is sung from one time to another, `up` steps higher; null where the scale has no such tone. */
  const passage = (from, to, up = 0) => {
    if (line.some(note => note.startStep < from && endOf(note) > from)) return null; // never from the middle of a tone
    const notes = line.filter(note => note.startStep < to && endOf(note) > from).map(note => {
      const at = Math.max(from, note.startStep), { spelling } = note, pitch = up ? places.get(staffPosition(note, keyCtx) + up) : note.pitch;
      return { pitch, ...(spelling && !up ? { spelling } : {}), startStep: at - from, durationSteps: Math.min(to, endOf(note)) - at };
    });
    const isOwn = ({ pitch }) => keyCtx.baseScalePcs.includes(mod12(pitch));
    return !notes.length || notes.some(({ pitch }) => pitch === undefined) || (up && !line.filter(note => note.startStep < to && endOf(note) > from).every(isOwn)) ? null : { notes, from, length: to - from };
  };
  const joined = (a, b) => {
    const size = Math.abs(staffPosition(a, keyCtx) - staffPosition(b, keyCtx)), semitones = Math.abs(a.pitch - b.pitch);
    return semitones === 6 || semitones > 12 || (size > 4 && size !== 7) ? Infinity : size === 7 ? 6 : [4, 0, 1, 3, 4][size];
  };
  const found = new Map();
  const sing = (passages, cost) => {
    if (passages.some(part => !part)) return;
    const notes = [], sources = [];
    let at = end, before = line.at(-1);
    for (const part of passages) {
      cost += part.notes[0].startStep ? 0 : joined(before, part.notes[0]);
      notes.push(...part.notes.map(note => ({ ...note, startStep: at + note.startStep })));
      for (let step = 0; step < part.length; step += bar) sources.push(Math.floor((part.from + step) / bar));
      at += part.length; before = part.notes.at(-1);
    }
    const key = notes.map(note => note.pitch + '/' + note.startStep).join();
    if (cost < Infinity && !(found.get(key)?.cost <= cost)) found.set(key, { cost, notes, sources });
  };
  const length = bars * bar, close = 2 * bar, head = length - close;
  if (end - length >= start) sing([passage(end - length, end)], 0);
  if (head > 0) for (let from = start + ((end - start) % bar); from + head <= end - close; from += bar) {
    sing([passage(from, from + head), passage(end - close, end)], from === start ? 2 : 5);
    if (from === start) for (const up of [-4, -3, -2, -1, 1, 2, 3, 4]) sing([passage(from, from + head, up), passage(end - close, end)], 6 + Math.abs(up));
  }
  // Short melodies need more than they have: their head as a sequence, step by step or in thirds.
  for (const part of [bar, 2 * bar]) if (head >= 2 * part && head % part === 0) for (const by of [-2, -1, 1, 2]) for (const first of [0, by]) {
    sing([...Array.from({ length: head / part }, (_, i) => passage(start, start + part, first + i * by)), passage(end - close, end)], 9 + Math.abs(by));
  }
  return [...found.values()].sort((a, b) => a.cost - b.cost);
}

/** How many notes from the first one on go along with one of the shapes; `shape` is the one that does so the longest. */
export function followsSubject(notes, shapes, keyCtx) {
  const places = subjectOf(notes).notes.map(note => staffPosition(note, keyCtx));
  let best = { count: 0, shape: shapes[0] };
  for (const shape of shapes) {
    if (!places.length || !shape.startsAt(places[0])) continue;
    let count = 0;
    while (count < places.length && count < shape.steps.length && places[count] - places[0] === shape.steps[count]) count++;
    if (count > best.count) best = { count, shape };
  }
  return best;
}

/**
 * §58: whether the given line is still alone at this step because the voices that were asked to imitate it have not begun.
 * In an unfinished score `plannedEntries` also lists those whose entry is not known yet.
 */
export function singsAlone(piece, step) {
  return Boolean(piece.plannedEntries?.length) && piece.activeVoiceIds.every(id => {
    const { role, notes } = piece.voices[id];
    return role === 'cantus' || role === 'melody' || !(notes[0]?.startStep <= step);
  });
}

const knownShapes = new WeakMap(); // by the notes of the given line

/**
 * §18: whether this voice, in whole notes, rests at first because it enters with the subject (`plannedEntries`, set where
 * imitation was asked for). In an unfinished score the notes written so far have to go along with it.
 */
export function entersWithSubject(piece, voiceId, complete = true) {
  const entry = piece.plannedEntries?.find(({ voice }) => voice === voiceId), { notes } = piece.voices[voiceId];
  if (!entry || entry.startStep !== notes[0]?.startStep) return false;
  const line = piece.activeVoiceIds.map(id => piece.voices[id]).find(({ role }) => role === 'cantus' || role === 'melody');
  if (!line || line.voiceId === voiceId || entry.startStep <= line.notes[0]?.startStep) return false;
  if (!knownShapes.has(line.notes)) knownShapes.set(line.notes, shapesOf(subjectOf(line.notes), piece.keyCtx));
  const { count } = followsSubject(notes.slice(0, LEAST_ANSWER), knownShapes.get(line.notes), piece.keyCtx);
  return count >= (complete ? LEAST_ANSWER : Math.min(LEAST_ANSWER, notes.length));
}
