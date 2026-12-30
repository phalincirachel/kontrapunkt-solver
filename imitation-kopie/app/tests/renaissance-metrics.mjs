/**
 * How close a score comes to the dissonance treatment and sonority of Josquin to Palestrina.
 * Judged from the sounding intervals, not from the solver's own weights, so that a change
 * to the weights cannot improve these figures just by moving the goalposts.
 *
 * Reference (Sigler/Wild/Handelman, ISMIR 2015; Sailor/Sigler, SMT 2017 – 2,100 movements):
 *   share of all dissonances: passing 35-59 %, suspension 25-26 %, lower neighbour 4-10 %,
 *   upper neighbour < 1 % (17 lower for each upper), cambiata about 1-8 %, rising cambiata ~0.
 *   Dissonant notes 11-16 %. Two passing notes at once are the third most common structure,
 *   but they agree with each other; two notes clashing among themselves are both short and weak.
 */
import { barStepsFor } from '../src/theory/meter.js';
import { diatonicPos, mod12 } from '../src/theory/key.js';

const DISSONANT = new Set([1, 2, 6, 10, 11]);

/** Whether two sounding notes grate: a fourth or tritone covered by a consonant bass does not. */
export function grates(low, high, bass) {
  const semi = mod12(high - low);
  if (low === bass) return DISSONANT.has(semi) || semi === 5;
  if (semi === 5) return false;
  if (semi === 6) return ![3, 9].includes(mod12(low - bass)) || ![9, 3].includes(mod12(high - bass));
  return DISSONANT.has(semi);
}

export function renaissanceMetrics(piece) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const four = bar === 4 * quarter;
  const { voices, activeVoiceIds: ids, keyCtx } = piece;
  const degrees = (a, b) => diatonicPos(b, keyCtx) - diatonicPos(a, keyCtx);
  const out = {
    notes: 0, dissonant: 0, passing: 0, suspension: 0, retardation: 0, lowerNeighbor: 0, upperNeighbor: 0, halfNeighbor: 0,
    cambiata: 0, risingCambiata: 0, doubleNeighbor: 0, other: 0,
    pairsAgree: 0, pairsShortClash: 0, pairsMixedClash: 0, piles: 0, bareAttack: 0,
    strong: 0, strongOpen: 0, strongNoFifth: 0, strongFull: 0, weak: 0, weakOpen: 0, time: 0, openTime: 0, noFifthTime: 0, leanTime: 0,
  };

  const around = (id, st) => {
    const notes = voices[id].notes, i = st.noteIndex;
    return [notes[i - 2], notes[i - 1], notes[i], notes[i + 1], notes[i + 2]];
  };
  const shape = (id, st) => {
    const [, prev, cur, next, after] = around(id, st);
    if (!prev || !next) return 'other';
    const a = degrees(prev.pitch, cur.pitch), b = degrees(cur.pitch, next.pitch);
    const c = after ? degrees(next.pitch, after.pitch) : 0;
    if (Math.abs(a) === 1 && a === b) return 'passing';
    if (a === -1 && b === 1) return 'lowerNeighbor';
    if (a === 1 && b === -1) return 'upperNeighbor';
    if (a === -1 && b === -2 && c === 1) return 'cambiata';
    if (a === 1 && b === 2 && c === -1) return 'risingCambiata';
    if (Math.abs(a) === 1 && b === -2 * a) return 'doubleNeighbor';
    if (Math.abs(b) === 1 && a === -2 * b) return 'doubleNeighbor';
    return 'other';
  };

  const counted = new Set();
  const count = (id, st, kind) => {
    const key = id + '/' + st.noteIndex;
    if (counted.has(key)) return;
    counted.add(key);
    out.dissonant++;
    out[kind]++;
    if (kind.endsWith('Neighbor') && kind !== 'doubleNeighbor' && voices[id].notes[st.noteIndex].durationSteps >= 2 * quarter) out.halfNeighbor++;
  };

  for (const id of ids) out.notes += voices[id].notes.length;
  for (let s = 0; s < piece.totalSteps; s++) {
    const sounding = ids.map(id => ({ id, st: voices[id].atStep[s] })).filter(v => v.st);
    if (sounding.length < 2) continue;
    const bass = Math.min(...sounding.map(v => v.st.pitch));
    const strong = s % bar === 0 || (four && s % bar === 2 * quarter);
    const attack = sounding.some(v => v.st.isOnset);

    // Voices at fault here: the moving one on a weak beat, the held one on a strong beat.
    const faulty = new Map();
    for (let i = 0; i < sounding.length; i++) for (let j = i + 1; j < sounding.length; j++) {
      const a = sounding[i], b = sounding[j];
      if (!grates(Math.min(a.st.pitch, b.st.pitch), Math.max(a.st.pitch, b.st.pitch), bass)) continue;
      if (!a.st.isOnset && !b.st.isOnset) continue;
      if (a.st.isOnset !== b.st.isOnset) {
        const [moving, held] = a.st.isOnset ? [a, b] : [b, a];
        const [, , cur, next] = around(held.id, held.st);
        const resolved = next && Math.abs(degrees(cur.pitch, next.pitch)) === 1;
        // Prepared on a weaker beat and resolved on a weaker beat: a whole note that merely lies there is no suspension.
        const barEnd = s - s % bar + bar;
        const suspended = strong && cur.startStep < s && cur.startStep !== barEnd - bar && resolved && cur.endStep < barEnd;
        if (suspended) faulty.set(held.id, [held, degrees(cur.pitch, next.pitch) === -1 ? 'suspension' : 'retardation']);
        else if (!faulty.has(moving.id)) faulty.set(moving.id, [moving, null]);
        continue;
      }
      // Struck together: the voice that moves on by step is the dissonance, unless a third voice covers the other.
      const melodic = v => !['other'].includes(shape(v.id, v.st));
      const covered = v => sounding.some(o => o.id !== v.id && !o.st.isOnset && mod12(o.st.pitch) === mod12(v.st.pitch));
      const [first, second] = melodic(a) && !(melodic(b) && covered(a)) ? [a, b] : [b, a];
      if (!faulty.has(first.id) && !faulty.has(second.id)) faulty.set(first.id, [first, null]);
      if (sounding.length > 2 && !covered(a) && !covered(b)) out.bareAttack++;
    }
    for (const [v, kind] of faulty.values()) count(v.id, v.st, kind ?? shape(v.id, v.st));

    // Several foreign notes at once. The label of the harmony only decides which notes are foreign.
    const chord = piece.harmonyAtStep?.[s]?.chord;
    if (attack && chord && sounding.length >= 3) {
      const foreign = sounding.filter(v => !chord.pcsSet.has(mod12(v.st.pitch)) && !(strong && !v.st.isOnset));
      if (foreign.length > 2) out.piles++;
      for (let i = 0; i < foreign.length; i++) for (let j = i + 1; j < foreign.length; j++) {
        const a = foreign[i], b = foreign[j];
        if (!a.st.isOnset && !b.st.isOnset) continue;
        if (!grates(Math.min(a.st.pitch, b.st.pitch), Math.max(a.st.pitch, b.st.pitch), bass)) out.pairsAgree++;
        else if (Math.max(a.st.span.durationSteps, b.st.span.durationSteps) <= quarter) out.pairsShortClash++;
        else out.pairsMixedClash++;
      }
    }

    // Sonority inside the piece: is the third there, is the fifth or sixth there?
    const inside = s >= bar && s < piece.totalSteps - bar;
    if (!inside || sounding.length < 3) continue;
    let clean = true;
    for (let i = 0; i < sounding.length && clean; i++) for (let j = i + 1; j < sounding.length && clean; j++) {
      const p = sounding[i].st.pitch, q = sounding[j].st.pitch;
      if (grates(Math.min(p, q), Math.max(p, q), bass)) clean = false;
    }
    out.time++;
    const above = new Set(sounding.map(v => mod12(v.st.pitch - bass)));
    const open = clean && ![3, 4, 8, 9].some(x => above.has(x));
    const lean = clean && !open && above.size === 2;
    if (open) out.openTime++;
    if (lean) out.leanTime++;
    if (!attack || s % quarter) continue;
    if (strong) {
      out.strong++;
      if (open) out.strongOpen++;
      else if (lean) out.strongNoFifth++;
      else if (clean) out.strongFull++;
    } else {
      out.weak++;
      if (open) out.weakOpen++;
    }
  }
  return out;
}

const NAMES = { 0: 'S', 4: 'M', 1: 'A', 2: 'T', 3: 'B' };

/** A plain text score, one line per voice, for reading by eye. */
export function textScore(piece, spell) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const width = quarter === 2 ? 3 : 5;
  const lines = [];
  const chords = Array(piece.totalSteps).fill('');
  for (const h of piece.harmonies) chords[h.startStep] = h.chord.label;
  const line = (head, cell) => {
    let text = head;
    for (let s = 0; s < piece.totalSteps; s++) text += (s % bar === 0 ? '|' : '') + cell(s).padEnd(width);
    lines.push(text);
  };
  for (const id of piece.activeVoiceIds) line(NAMES[id] + ' ' + piece.voices[id].role.slice(0, 3).padEnd(4), s => {
    const st = piece.voices[id].atStep[s];
    return !st ? '' : st.isOnset ? spell(st.pitch) : '-';
  });
  let label = 'Akk.  ', col = 0;
  for (let s = 0; s < piece.totalSteps; s++) {
    if (s % bar === 0) { label = label.padEnd(6 + s * width + s / bar) + '|'; }
    if (chords[s]) label = label.padEnd(6 + s * width + Math.floor(s / bar) + 1) + chords[s];
  }
  lines.push(label);
  return lines.join('\n');
}
