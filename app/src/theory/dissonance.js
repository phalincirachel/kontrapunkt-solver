/**
 * Renaissance dissonance treatment, judged on the sounding intervals alone.
 * Chord labels play no part: a note is dissonant against what really sounds.
 * A dissonance is in order when one voice passes or returns by step on a weak
 * beat against a held note, or when a prepared note is struck against on a
 * strong beat and then resolves (§61-67).
 */
import { mod12, diatonicPos } from './key.js';
import { quartersPerMeasure } from './meter.js';

// Figures the harmonic analysis recognises keep their own rules.
const FIGURES = new Set(['cambiata', 'dnt', 'suspension-ornament', 'pdd', 'anticipation']);

export function dissonantInterval(low, high, lowIsBass) {
  const semi = mod12(high - low);
  return semi === 1 || semi === 2 || semi === 6 || semi === 10 || semi === 11 || (semi === 5 && lowIsBass);
}

export function createDissonanceJudge(piece, { frontier = Infinity } = {}) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const qPerBar = quartersPerMeasure(piece.meter);
  const bar = qPerBar * quarter;
  const { keyCtx, voices } = piece;
  const degrees = (p, q) => diatonicPos(q, keyCtx) - diatonicPos(p, keyCtx);
  const stepBetween = (p, q) => Math.abs(q - p) <= 2 && Math.abs(degrees(p, q)) === 1;
  const leadingTone = keyCtx.leadingTonePc ?? keyCtx.fictaLeadingTonePc;

  function around(v) {
    const notes = voices[v.id].notes, index = v.st.noteIndex, cur = notes[index];
    const prev = notes[index - 1], next = notes[index + 1];
    return {
      notes, index, cur,
      prev: prev && prev.endStep === cur.startStep ? prev : null,
      next: next && next.startStep === cur.endStep ? next : null,
    };
  }

  /** A passing or neighbour note: weak, short, reached and left by step. */
  function passes(v, s) {
    if (!v.st.isOnset || s % bar === 0) return false;
    const { cur, prev, next } = around(v);
    if (cur.durationSteps > (qPerBar === 3 ? quarter : 2 * quarter)) return false;
    if (!prev || !stepBetween(prev.pitch, cur.pitch)) return false;
    if (!next) return cur.endStep >= frontier;
    return stepBetween(cur.pitch, next.pitch);
  }

  /** A suspension: held into a strong beat, resolved by step before the bar ends. */
  function suspends(v, s) {
    if (v.st.isOnset) return false;
    const offset = s % bar;
    if (offset !== 0 && !(qPerBar === 4 && offset === 2 * quarter)) return false;
    const { notes, index, cur, next } = around(v);
    const length = cur.endStep - s;
    if (length > 2 * quarter || cur.endStep > s - offset + bar || s - cur.startStep < length) return false;
    const resolves = note => (degrees(cur.pitch, note.pitch) === -1 && cur.pitch - note.pitch <= 2)
      || (leadingTone != null && mod12(cur.pitch) === leadingTone && note.pitch - cur.pitch === 1);
    if (!next) return cur.endStep >= frontier;
    if (resolves(next)) return true;
    // §64: one short ornament may stand between the suspension and its resolution.
    const later = notes[index + 2];
    return Boolean(later && later.startStep === next.endStep && next.durationSteps <= quarter
      && Math.abs(degrees(cur.pitch, next.pitch)) <= 2 && resolves(later));
  }

  /**
   * a and b are { id, st } with st = voices[id].atStep[s]; bassPitch is the lowest
   * sounding pitch. Returns null, or { kind, voices } with the voice at fault first:
   *  attack   – two voices strike a dissonance together
   *  parallel – one dissonance follows another in similar motion
   *  leap     – a voice leaps into a dissonance
   *  loose    – a dissonance reached by step but not led on as passing or suspension
   *  harsh    – a suspension sounding a minor second or minor ninth
   */
  return function judge(a, b, s, bassPitch, { labels = null, harmony = null } = {}) {
    if (!a.st.isOnset && !b.st.isOnset) return null;
    const low = Math.min(a.st.pitch, b.st.pitch), high = Math.max(a.st.pitch, b.st.pitch);
    const lowIsBass = low === bassPitch;
    if (!dissonantInterval(low, high, lowIsBass)) return null;
    // A tritone between upper voices belongs to a sixth chord when both agree with the bass.
    if (!lowIsBass && mod12(high - low) === 6
      && !dissonantInterval(bassPitch, low, true) && !dissonantInterval(bassPitch, high, true)) return null;
    if (harmony?.chord?.isSeventh) return null;
    if (labels) {
      for (const v of [a, b]) {
        const label = labels.get(v.id)?.[v.st.noteIndex];
        if (label && (FIGURES.has(label.type) || label.rearticulatedMelody)) return null;
      }
    }
    if (a.st.isOnset && b.st.isOnset) {
      const movement = v => { const { prev } = around(v); return prev ? v.st.pitch - prev.pitch : 0; };
      const moveA = movement(a), moveB = movement(b);
      if (moveA * moveB < 0 && passes(a, s) && passes(b, s)) return null;
      let parallel = false;
      if (moveA * moveB > 0) {
        const pa = voices[a.id].atStep[s - 1].pitch, pb = voices[b.id].atStep[s - 1].pitch;
        const lowBefore = Math.min(pa, pb);
        parallel = dissonantInterval(lowBefore, Math.max(pa, pb), lowIsBass);
      }
      return { kind: parallel ? 'parallel' : 'attack', voices: [a.id, b.id] };
    }
    const [moving, held] = a.st.isOnset ? [a, b] : [b, a];
    if (passes(moving, s)) return null;
    if (suspends(held, s)) {
      return high - low === 1 || high - low === 13 ? { kind: 'harsh', voices: [held.id, moving.id] } : null;
    }
    const { prev } = around(moving);
    return { kind: prev && stepBetween(prev.pitch, moving.st.pitch) ? 'loose' : 'leap', voices: [moving.id, held.id] };
  };
}

/** Every badly treated dissonance of a whole score, one entry per voice pair and attack. */
export function dissonanceFaults(piece, { labels = null, frontier = Infinity, from = 0, through = piece.totalSteps } = {}) {
  const judge = createDissonanceJudge(piece, { frontier });
  const ids = piece.activeVoiceIds;
  const faults = [];
  const sounding = [];
  for (let s = from; s < through; s++) {
    sounding.length = 0;
    let bass = Infinity, attack = false;
    for (const id of ids) {
      const st = piece.voices[id].atStep[s];
      if (!st) continue;
      sounding.push({ id, st });
      if (st.pitch < bass) bass = st.pitch;
      attack ||= st.isOnset;
    }
    if (!attack) continue;
    for (let i = 0; i < sounding.length; i++) {
      for (let j = i + 1; j < sounding.length; j++) {
        const fault = judge(sounding[i], sounding[j], s, bass, { labels, harmony: piece.harmonyAtStep?.[s] });
        if (fault) faults.push({ ...fault, step: s });
      }
    }
  }
  return faults;
}
