/**
 * Composes the free voices around notes that are already there: the given melody,
 * locked passages and locked rests. The harmony solver invents its own bass and
 * chords, so splicing locked notes into its result afterwards leaves the other
 * voices written against notes that are no longer sounding. Here every new note is
 * chosen against what really sounds, beat by beat, and the chord labels are read
 * off the finished voices.
 */
import { PREVIEW_INTERVAL_MS } from './preview.js';
import { buildPiece } from '../theory/score.js';
import { VOCAL_RANGES } from '../theory/constants.js';
import { quartersPerMeasure, resolveMeter } from '../theory/meter.js';
import { mod12, diatonicPos } from '../theory/key.js';
import { lockSteps } from '../theory/locks.js';
import { floridEntriesForMeter, floridRhythmsForMeasure } from '../theory/floridRhythm.js';
import { dissonanceFaults, dissonantInterval } from '../theory/dissonance.js';
import { classifyAllVoiceNotes } from '../validator/nct.js';
import { validatePiece } from '../validator/validator.js';
import { isLegalMelodicStepOrLeap, pitchRegisterCost } from './entryPlan.js';

const WIDTH = { fast: 48, standard: 110, thorough: 220, deep: 360 };
const BROKEN = 1000; // a rule that only gives way when nothing else is possible
const isFixedRole = role => role === 'cantus' || role === 'melody';
const nextTick = () => new Promise(resolve => setTimeout(resolve, 0));

function prepare(piece, locks) {
  const factor = 2 / (piece.stepsPerQuarter ?? 1);
  const bar = quartersPerMeasure(piece.meter) * 2;
  const pickupSteps = (piece.pickupSteps || 0) * factor;
  const finalSteps = (piece.finalSteps || 0) * factor;
  const start = pickupSteps ? bar - pickupSteps : 0;
  const end = piece.measures * bar - (finalSteps ? bar - finalSteps : 0);
  const scale = e => ({ ...e, startStep: e.startStep * factor, endStep: e.endStep * factor, durationSteps: (e.endStep - e.startStep) * factor });
  const ids = piece.activeVoiceIds;
  const roles = Object.fromEntries(ids.map(id => [id, piece.voices[id].role]));
  const notes = Object.fromEntries(ids.map(id => [id, piece.voices[id].notes.map(scale)]));
  const windows = voice => locks.filter(l => l.voice === voice).map(l => lockSteps(piece, l).map(s => s * factor));

  // pin[id][s]: undefined = free to compose, null = silent and stays so, else the note.
  const pin = {};
  const pinned = {};
  for (const id of ids) {
    const track = Array(piece.measures * bar).fill(undefined);
    const held = windows(id);
    pinned[id] = isFixedRole(roles[id]) ? notes[id]
      : notes[id].filter(n => held.some(([a, b]) => a < n.endStep && n.startStep < b));
    const silent = isFixedRole(roles[id]) ? [[start, end]] : held;
    for (const [a, b] of silent) for (let s = Math.max(start, a); s < Math.min(end, b); s++) track[s] = null;
    for (const note of pinned[id]) for (let s = note.startStep; s < note.endStep; s++) track[s] = note;
    pin[id] = track;
  }
  const chordWindows = windows('chord');
  const lockedChords = piece.harmonies.map(scale)
    .filter(h => chordWindows.some(([a, b]) => a < h.endStep && h.startStep < b));
  return { piece, factor, bar, start, end, pickupSteps, finalSteps, ids, roles, notes, pin, pinned, lockedChords };
}

function createComposer(setup) {
  const { piece, bar, start, end, ids, roles, pin, pinned, lockedChords } = setup;
  const { keyCtx, measures } = piece;
  const meter = piece.meter || '4/4';
  const qPerBar = quartersPerMeasure(meter);
  const ranges = piece.vocalRanges || VOCAL_RANGES;
  const free = ids.filter(id => !isFixedRole(roles[id]));
  const order = [...free].reverse(); // lowest first, so the real bass is known
  const slot = id => free.indexOf(id);
  const bottom = ids.at(-1), top = ids[0];
  const passLimit = qPerBar === 3 ? 2 : 4;
  // Offsets (eighths) at which §57 lets a second chord enter a cadence bar.
  const splitOffsets = resolveMeter(meter).penultSplitQuarters.map(q => q * 2);
  const leadingTone = keyCtx.leadingTonePc ?? keyCtx.fictaLeadingTonePc;
  const given = ids.filter(id => roles[id] === 'melody' || roles[id] === 'cantus')[0];
  const barStart = m => Math.max(start, m * bar);
  const barEnd = m => Math.min(end, (m + 1) * bar);
  const isStrong = s => s % bar === 0 || (qPerBar === 4 && s % bar === 4);
  const degrees = (a, b) => diatonicPos(b, keyCtx) - diatonicPos(a, keyCtx);
  const isStep = (a, b) => Math.abs(b - a) <= 2 && Math.abs(degrees(a, b)) === 1;
  const stepDown = (a, b) => (degrees(a, b) === -1 && a - b <= 2) || (leadingTone != null && mod12(a) === leadingTone && b - a === 1);
  const obeys = (must, from, to) => !must || (must === 'step' ? isStep(from, to)
    : must === 'down' ? stepDown(from, to) : isStep(from, to) && to > from);

  // What the finished piece would sound at the end of the final bar, if it is given.
  const lastBassPc = (() => {
    const sounding = ids.map(id => pin[id][end - 1]).filter(Boolean).map(n => n.pitch);
    return pin[bottom][end - 1] ? mod12(pin[bottom][end - 1].pitch) : sounding.length ? mod12(Math.min(...sounding)) : keyCtx.root;
  })();

  const pinnedOnsets = Array.from({ length: measures * bar }, () => []);
  for (const id of ids) for (const note of pinned[id]) pinnedOnsets[note.startStep].push({ id, note });

  /** A locked or given note that moves by step in and out on a weak beat. */
  function givenPasses(id, note) {
    if (note.startStep % bar === 0 || note.durationSteps > passLimit) return false;
    const list = pinned[id], i = list.indexOf(note);
    const prev = list[i - 1], next = list[i + 1];
    if (prev && prev.endStep === note.startStep && !isStep(prev.pitch, note.pitch)) return false;
    if (next && next.startStep === note.endStep && !isStep(note.pitch, next.pitch)) return false;
    return true;
  }

  /** The note a voice sounds at step s: { pitch, startStep, endStep } or null. */
  function sounding(state, id, s) {
    const fixed = pin[id][s];
    if (fixed !== undefined) return fixed;
    const line = state.lines[slot(id)];
    return line && line.pitch != null && line.start <= s && s < line.end ? line : null;
  }
  const startOf = note => note.startStep ?? note.start;
  const endOf = note => note.endStep ?? note.end;

  function clashes(a, b, bassPitch) {
    const low = Math.min(a, b), high = Math.max(a, b);
    if (!dissonantInterval(low, high, low === bassPitch)) return false;
    return !(low !== bassPitch && mod12(high - low) === 6
      && !dissonantInterval(bassPitch, low, true) && !dissonantInterval(bassPitch, high, true));
  }

  /**
   * Cost of sounding `pitch` in voice `id` from `from` to `to` against everything
   * already decided. Collects the duties this puts on voices that must resolve.
   */
  function judgeSpan(state, id, pitch, from, to, noteStart, duties) {
    let cost = 0;
    const position = ids.indexOf(id);
    const line = state.lines[slot(id)];
    const attack = noteStart === from;
    const now = [];
    let bass = pitch;
    for (const other of ids) {
      if (other === id) continue;
      const note = sounding(state, other, from);
      if (!note) continue;
      now.push({ other, note });
      if (note.pitch < bass) bass = note.pitch;
    }
    const downbeat = from % bar === 0;
    const measure = Math.floor(from / bar);
    for (const { other, note } of now) {
      const q = note.pitch;
      const above = ids.indexOf(other) < position;
      if (above ? pitch > q : pitch < q) cost += 600 + Math.abs(pitch - q) * 40;
      const theyAttack = startOf(note) === from;
      if (pitch === q) {
        cost += downbeat && measure > 0 && measure < measures - 1 ? 650 : 55;
      }
      if (clashes(pitch, q, bass)) {
        const passing = attack && !theyAttack && !downbeat && to - from <= passLimit
          && line?.end === from && line.pitch != null && isStep(line.pitch, pitch);
        const remaining = endOf(note) - from;
        const suspended = !theyAttack && isStrong(from) && remaining <= 4 && endOf(note) <= barStart(measure) + bar
          && from - startOf(note) >= remaining;
        if (passing) {
          duties.push({ id, must: 'step' });
          cost += from % 2 ? 4 : 22;
        } else if (suspended && resolvable(other, note, duties)) {
          const interval = mod12(Math.max(pitch, q) - Math.min(pitch, q));
          cost -= measure >= measures - 3 ? 60 : 34;
          if (Math.abs(pitch - q) === 1 || Math.abs(pitch - q) === 13 || interval === 6) cost += 260;
        } else {
          cost += attack && line?.pitch != null && !isStep(line.pitch, pitch) ? BROKEN + 100 : BROKEN;
        }
      }
      // Perfect intervals reached from the last step
      const before = state.prev[id], theirs = state.prev[other];
      if (attack && before != null && theirs != null && before !== pitch && theirs !== q) {
        const size = mod12(Math.abs(pitch - q)), old = mod12(Math.abs(before - theirs));
        const similar = (pitch - before) * (q - theirs) > 0;
        if ((size === 0 || size === 7) && size === old) cost += similar ? BROKEN : 420;
        else if (similar && (size === 0 || size === 7)) {
          const outer = (id === top && other === bottom) || (id === bottom && other === top);
          const upper = pitch > q ? Math.abs(pitch - before) : Math.abs(q - theirs);
          cost += outer ? (upper > 2 ? BROKEN : 90) : upper > 2 ? 45 : 6;
        }
      }
      // Fifths or octaves on two successive downbeats
      if (attack && downbeat && state.down[id] != null && state.down[other] != null) {
        const size = mod12(Math.abs(pitch - q));
        if ((size === 0 || size === 7) && size === mod12(Math.abs(state.down[id] - state.down[other]))
          && state.down[id] !== pitch && state.down[other] !== q) cost += 120;
      }
    }
    // Given and locked notes that enter while this note is still sounding
    for (let t = from + 1; t < to; t++) {
      for (const { id: other, note } of pinnedOnsets[t]) {
        if (other === id) continue;
        let low = Math.min(pitch, note.pitch);
        for (const third of ids) {
          if (third === id || third === other) continue;
          const x = sounding(state, third, t);
          if (x && x.pitch < low) low = x.pitch;
        }
        const above = ids.indexOf(other) < position;
        if (above ? pitch > note.pitch : pitch < note.pitch) cost += 600;
        if (!clashes(pitch, note.pitch, low)) continue;
        if (givenPasses(other, note)) {
          const apart = Math.abs(pitch - note.pitch);
          cost += apart === 1 || apart === 13 ? 80 : 10;
          continue;
        }
        const remaining = to - t;
        if (isStrong(t) && remaining <= 4 && to <= barStart(Math.floor(t / bar)) + bar && t - noteStart >= remaining) {
          duties.push({ id, must: 'down' });
          cost -= 20;
          if (Math.abs(pitch - note.pitch) === 1 || Math.abs(pitch - note.pitch) === 13) cost += 260;
        } else cost += BROKEN;
      }
    }
    return cost;
  }

  // A suspended note must step down afterwards; a given one either does or does not.
  function resolvable(id, note, duties) {
    const after = pin[id][endOf(note)];
    if (after) return stepDown(note.pitch, after.pitch);
    if (after === null || !free.includes(id) || endOf(note) >= end) return false;
    duties.push({ id, must: 'down' });
    return true;
  }

  function melodicCost(id, line, pitch, length) {
    let cost = pitchRegisterCost(id, pitch, line?.pitch == null, ranges) * length / 4;
    if (line?.pitch == null) return cost + (mod12(pitch) === keyCtx.root ? 0 : mod12(pitch - keyCtx.root) === 7 ? 4 : 30);
    const from = line.pitch, move = pitch - from, size = Math.abs(move);
    if (size === 0) {
      cost += roles[id] === 'iso' ? 4 : 64;
      if (line.back === pitch) cost += 220;
    } else if (!isLegalMelodicStepOrLeap(from, pitch, keyCtx, false)) cost += 800;
    else if (size > 2) {
      cost += size <= 4 ? 9 : size <= 7 ? (id === bottom ? 8 : 17) : size === 12 ? (id === bottom ? 14 : 30) : 45;
      if (id !== bottom && size >= 8 && move < 0) cost += 60;
    }
    const prior = line.back == null ? 0 : from - line.back;
    if (Math.abs(prior) >= 3 && size >= 3 && Math.sign(move) === Math.sign(prior)) {
      cost += Math.abs(pitch - line.back) >= 10 ? 260 : 45;
    }
    if (Math.abs(prior) >= 5 && !(size <= 2 && Math.sign(move) === -Math.sign(prior))) cost += 18;
    if (line.back === pitch && size) cost += 7;
    if (line.back2 === pitch && line.back3 === from) cost += 24;
    return cost;
  }

  // ---- rhythm ---------------------------------------------------------------

  function freeRuns(id, m) {
    const runs = [];
    for (let s = barStart(m); s < barEnd(m); s++) {
      if (pin[id][s] !== undefined) continue;
      if (runs.length && runs.at(-1)[1] === s) runs.at(-1)[1] = s + 1;
      else runs.push([s, s + 1]);
    }
    return runs;
  }

  function cut(from, lengths, extra = {}) {
    let at = from;
    const items = lengths.map(len => { const item = { at, len }; at += len; return item; });
    return { items, tieIn: 0, tieOut: false, cost: 0, key: (from % bar) + ':' + lengths.join(','), ...extra };
  }

  function fillings(length, role) {
    if (role === 'sp1') return [[length]];
    const units = role === 'sp3' ? [2] : [2, 4, 6];
    const out = [];
    const walk = (left, parts) => {
      if (out.length > 11) return;
      if (!left) { out.push(parts); return; }
      let used = false;
      for (const unit of [...units].reverse()) {
        if (unit <= left) { used = true; walk(left - unit, [...parts, unit]); }
      }
      if (!used) out.push([...parts, left]);
    };
    walk(length, []);
    return out;
  }

  const canTieInto = m => m < measures - 1 && free.length > 0;

  /** The rhythms a free voice may take in bar m. */
  function shapes(id, m, started) {
    const role = roles[id];
    const from = barStart(m), to = barEnd(m), length = to - from;
    const runs = freeRuns(id, m);
    const silent = { items: [], tieIn: 0, tieOut: false, cost: 0, key: '-' };
    if (!runs.length) return [silent];
    const whole = runs.length === 1 && runs[0][0] === from && runs[0][1] === to;
    const out = [];
    const tieable = m + 1 < measures - 1 && pin[id][to] === undefined;
    const upbeat = m === 0 && setup.pickupSteps;
    const rest = !started && m < 2 ? { ...silent, cost: upbeat ? 0 : (m ? 46 : 12) + (id === bottom ? 30 : 0) } : null;

    if (!whole) {
      // Fill what the locks leave open; a note that was tied over may continue.
      const lists = runs.map(([a, b]) => fillings(b - a, role).map(lengths => cut(a, lengths)));
      let combined = lists[0];
      for (const list of lists.slice(1)) {
        combined = combined.flatMap(x => list.slice(0, 4).map(y => ({ ...x, items: [...x.items, ...y.items], key: x.key + '/' + y.key }))).slice(0, 16);
      }
      for (const shape of combined) {
        shape.cost = shape.items.length * 2 + shape.items.filter(i => i.len < 2).length * 30;
        out.push(shape);
        if (runs[0][0] === from && started) out.push({ ...shape, items: shape.items.slice(1), tieIn: shape.items[0].len, key: '~' + shape.key });
        const last = shape.items.at(-1);
        if (tieable && last.at + last.len === to && last.len >= 2 && (role === 'sp5' || role === 'sp4')) out.push({ ...shape, tieOut: true, key: shape.key + '~' });
      }
      if (rest) out.push(rest);
      return out;
    }

    if (length < bar) {
      out.push(cut(from, [length], { cost: upbeat && !started ? 34 : 0 }));
      if (role !== 'sp1' && length >= 4) out.push(cut(from, fillings(length, 'sp3')[0]));
    } else if (m === measures - 1 && role !== 'iso') {
      // The strict species close on one note; only a florid voice may still move.
      out.push(cut(from, [length]));
      if (role === 'sp5') {
        for (let at = 2; at < length; at += 2) out.push(cut(from, [at, length - at], { cost: 26 }));
        if (qPerBar === 3) out.push(cut(from, [2, 2, 2], { cost: 60 }));
      }
    } else if (role === 'sp1') {
      out.push(cut(from, [length]));
    } else if (role === 'sp2') {
      out.push(...(qPerBar === 3 ? [cut(from, [2, 2, 2]), cut(from, [4, 2], { cost: 20 })] : [cut(from, [4, 4])]));
    } else if (role === 'sp3') {
      out.push(cut(from, Array(length / 2).fill(2)));
    } else if (role === 'sp4') {
      const half = qPerBar === 3 ? 2 : 4;
      const rest = Array((length - half) / half).fill(half);
      if (started) out.push({ ...cut(from + half, rest, { tieOut: tieable }), tieIn: half });
      out.push(cut(from, [half, ...rest], { tieOut: tieable, cost: 40 }), cut(from, [half, ...rest], { cost: 90 }));
    } else if (role === 'iso') {
      const rhythm = piece.voices[given].notes
        .map(n => [Math.max(from, n.startStep * setup.factor), Math.min(to, n.endStep * setup.factor)])
        .filter(([a, b]) => a < b);
      out.push({ items: rhythm.map(([a, b]) => ({ at: a, len: b - a })), tieIn: 0, tieOut: false, cost: 0, key: 'iso' });
    } else {
      const grid = { meter, stepsPerQuarter: 2, activeVoiceIds: [], voices: {}, measures };
      for (const pattern of floridRhythmsForMeasure(grid, id, m)) {
        if (pattern.tieIn && !started) continue;
        if (pattern.tieOut && !tieable) continue;
        const shape = cut(from, pattern.lengths, { tieOut: pattern.tieOut });
        shape.key += (pattern.tieOut ? '~' : '');
        if (pattern.tieIn) {
          shape.tieIn = pattern.lengths[0];
          shape.items = shape.items.slice(1);
          shape.key = '~' + shape.key;
        }
        shape.cost = pattern.lengths.filter(len => len === 1).length * 7 + (pattern.lengths.length > 2 ? 4 : 0);
        out.push(shape);
      }
    }
    if (!started) {
      if (rest) out.push(rest);
      if (role === 'sp5' && length === bar && m < measures - 1) {
        out.length = rest ? 0 : out.length;
        if (rest) out.push(rest);
        for (const entry of floridEntriesForMeter(meter)) {
          if (entry.discouraged || (entry.tieOut && !tieable)) continue;
          out.push(cut(from + entry.rest, entry.lengths, { tieOut: entry.tieOut, cost: entry.rest * 3 }));
        }
      } else if (role !== 'iso' && length === bar && m < measures - 1) {
        for (const shape of [...out]) {
          if (shape.items.length > 1 && !shape.tieIn) out.push({ ...shape, items: shape.items.slice(1), cost: shape.cost + 8, key: 'r' + shape.key });
        }
      }
    }
    return out;
  }

  // ---- the search -----------------------------------------------------------

  function chooseShapes(beam, id, m) {
    const i = slot(id), from = barStart(m);
    const next = [];
    for (const state of beam) {
      const line = state.lines[i];
      for (const shape of shapes(id, m, line?.pitch != null)) {
        const open = Boolean(line?.open);
        if (shape.tieIn && (!open || line.end !== from)) continue;
        const duties = [];
        let cost = shape.cost + (shape.key === line?.shape ? 11 : 0);
        const lines = state.lines.slice();
        let updated = { ...(line ?? { pitch: null, start: from, end: from, notes: null }), queue: shape.items, open: false, shape: shape.key, tieOut: shape.tieOut };
        if (shape.tieIn) {
          const note = { pitch: line.pitch, start: line.start, end: from + shape.tieIn, prev: line.notes.prev };
          updated = { ...updated, end: note.end, notes: note };
          lines[i] = updated;
          cost += judgeSpan({ ...state, lines }, id, line.pitch, from, note.end, line.start, duties);
          if (line.must && line.must !== 'down') cost += BROKEN;
          if (!shape.items.length && shape.tieOut) updated = { ...updated, open: true };
          cost -= open ? 16 : 6;
        } else if (open) cost += 34; // the planned tie is dropped and leaves an irregular bar
        lines[i] = updated;
        next.push(applyDuties({ ...state, lines, cost: state.cost + cost }, duties));
      }
    }
    return next;
  }

  function applyDuties(state, duties) {
    if (!duties.length) return state;
    const lines = state.lines.slice();
    let cost = state.cost;
    for (const { id, must } of duties) {
      const i = slot(id);
      if (i < 0 || !lines[i]) continue;
      const before = lines[i].must;
      lines[i] = { ...lines[i], must: before && before !== 'step' ? before : must };
      // A dissonant note cannot also be held over the barline.
      if (must === 'step' && lines[i].tieOut && !lines[i].queue.length) cost += BROKEN;
    }
    return { ...state, lines, cost };
  }

  function pitchPool(id, m) {
    const range = ranges[id], out = [];
    for (let p = range.min; p <= range.max; p++) {
      const pc = mod12(p);
      if (keyCtx.allowedPcs.has(pc) || (keyCtx.musicaFicta && m >= measures - 2
        && ((pc === keyCtx.fictaRaised7Pc && lastBassPc === keyCtx.root)
          || (pc === keyCtx.fictaPicardyPc && m === measures - 1 && lastBassPc === keyCtx.root)))) out.push(p);
    }
    return out;
  }

  function chooseNotes(beam, id, s) {
    const i = slot(id), m = Math.floor(s / bar);
    const pool = pitchPool(id, m);
    const next = [];
    let chose = false;
    for (const state of beam) {
      const line = state.lines[i];
      const item = line?.queue?.[0];
      if (!item || item.at !== s) { next.push(state); continue; }
      chose = true;
      const to = item.at + item.len;
      const lastItem = line.queue.length === 1;
      const tied = lastItem && line.tieOut && to === barEnd(m);
      const after = pin[id][to];
      const options = [];
      for (const pitch of pool) {
        const connected = line.end === s;
        if (line.pitch != null && Math.abs(pitch - line.pitch) > 12) continue;
        const duties = [];
        let cost = melodicCost(id, line, pitch, item.len);
        if (line.pitch != null) {
          if (line.must && !(connected && obeys(line.must, line.pitch, pitch))) cost += BROKEN;
          if (item.len === 1 && !(connected && isStep(line.pitch, pitch))) cost += 320;
          if (line.short && !(connected && isStep(line.pitch, pitch))) cost += 320;
        }
        if (after) {
          if (!isStep(pitch, after.pitch) && !isLegalMelodicStepOrLeap(pitch, after.pitch, keyCtx, true)) cost += 700;
          if (item.len === 1 && !isStep(pitch, after.pitch)) cost += 320;
        }
        const ficta = !keyCtx.allowedPcs.has(mod12(pitch));
        if (ficta) cost += 6;
        const lines = state.lines.slice();
        const note = { pitch, start: s, end: to, prev: line.notes };
        lines[i] = {
          ...line, pitch, start: s, end: to, notes: note, queue: line.queue.slice(1),
          back: line.pitch, back2: line.back, back3: line.back2,
          open: tied, short: item.len === 1,
          must: ficta && mod12(pitch) === keyCtx.fictaRaised7Pc && to < end ? 'up' : null,
        };
        cost += judgeSpan(state, id, pitch, s, to, s, duties);
        options.push({ cost, lines, duties });
      }
      options.sort((a, b) => a.cost - b.cost);
      for (const option of options.slice(0, 9)) {
        next.push(applyDuties({ ...state, lines: option.lines, cost: state.cost + option.cost }, option.duties));
      }
    }
    return chose ? next : beam;
  }

  // Does a given or locked line make sense over this chord? Its other notes must
  // pass, turn or be suspended, the way the validator will read them.
  function lineFits(list, chord, m) {
    const from = barStart(m), to = barEnd(m);
    const inChord = n => chord.pcsSet.has(mod12(n.pitch));
    const joined = (a, b) => a && b && a.endStep === b.startStep && isStep(a.pitch, b.pitch);
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n.endStep <= from || n.startStep >= to || inChord(n)) continue;
      if (n.startStep < from) { // held into the bar: a suspension
        if (list[i + 1] && stepDown(n.pitch, list[i + 1].pitch)) continue;
        return false;
      }
      if (n.startStep === from && m > 0) return false;
      let a = i, b = i;
      while (a > 0 && list[a - 1].startStep >= from && !inChord(list[a - 1]) && joined(list[a - 1], list[a])) a--;
      while (b + 1 < list.length && list[b + 1].startStep < to && !inChord(list[b + 1]) && joined(list[b], list[b + 1])) b++;
      const before = list[a - 1], after = list[b + 1];
      if (!before || !joined(before, list[a])) return false;
      if (after && after.startStep === list[b].endStep) {
        if (!joined(list[b], after)) return false;
        const turns = Math.sign(after.pitch - list[b].pitch) !== Math.sign(list[a].pitch - before.pitch);
        if (turns && !(a === b && after.pitch === before.pitch)) return false;
      }
    }
    return true;
  }

  const pools = [];
  function chordPool(m) {
    if (pools[m]) return pools[m];
    const legal = keyCtx.chords.filter(c => !c.isSeventh && c.quality !== 'aug' && c.inversion < 2
      && (c.quality !== 'dim' || c.inversion !== 0)
      && (!c.isMusicaFicta || (c.fictaRole === 'cadence' && m === measures - 2) || (c.fictaRole === 'final' && m === measures - 1)));
    const fitting = legal.filter(c => ids.every(id => !pinned[id].length || lineFits(pinned[id], c, m)));
    pools[m] = fitting.length ? fitting : legal;
    return pools[m];
  }

  /** Sonority, harmony and bookkeeping once every voice has spoken at step s. */
  function finishStep(state, s) {
    const m = Math.floor(s / bar);
    const downbeat = s % bar === 0;
    const notes = ids.map(id => ({ id, note: sounding(state, id, s) })).filter(x => x.note);
    const prev = {}, down = downbeat ? {} : state.down;
    for (const { id, note } of notes) {
      prev[id] = note.pitch;
      if (downbeat) down[id] = note.pitch;
    }
    let cost = 0;
    let chords = downbeat || s === start ? null : state.chords;
    let split = downbeat ? false : state.split;
    const duties = [];
    const attacks = notes.filter(x => startOf(x.note) === s);
    if (attacks.length && notes.length > 1) {
      const bass = Math.min(...notes.map(x => x.note.pitch));
      const above = notes.map(x => mod12(x.note.pitch - bass));
      const third = above.some(i => i === 3 || i === 4);
      const weight = downbeat ? 1.6 : s % 2 ? 0.3 : 1;
      if (notes.length >= 3) {
        if (!third) cost += 34 * weight;
        if (new Set(above).size === 1) cost += 80 * weight;
      } else if (above.every(i => i === 0 || i === 7)) cost += 24 * weight;
      if (leadingTone != null && notes.filter(x => mod12(x.note.pitch) === leadingTone).length > 1) cost += 130;
      // Where given notes force a fourth over the bass, do not complete the 6/4 chord.
      if (above.includes(5) && above.some(i => i === 8 || i === 9)) cost += 150 * weight;
      const pitches = notes.filter(x => x.id !== bottom).map(x => x.note.pitch);
      for (let k = 1; k < pitches.length; k++) if (pitches[k - 1] - pitches[k] > 12) cost += 14 * weight;
      if (s % 2 === 0 && attacks.length === notes.length && notes.length > 2 && !downbeat) cost += 8;
      if (notes.every(x => endOf(x.note) === end)) {
        const rootBass = mod12(bass) === keyCtx.root;
        if (above.some(i => i === 3) && rootBass) cost += 22;
        if (!third) cost += rootBass ? 0 : 14;
        if (above.some(i => i === 8 || i === 9) && !above.includes(7)) cost += 320; // close in root position
      }
      // One harmony per bar where the voices allow it: notes on the beat that are
      // consonant narrow down which chord the bar can be.
      if (s % 2 === 0) {
        const structural = notes.filter(x => !notes.some(y => y !== x && clashes(x.note.pitch, y.note.pitch, bass)));
        if (structural.length) {
          const pool = chordPool(m);
          const fitting = list => pool.filter(c => list.every(x => c.pcsSet.has(mod12(x.note.pitch))));
          let fits = fitting(structural);
          let narrowed = (chords ?? fits).filter(c => fits.includes(c));
          if (!narrowed.length) {
            // Weak-beat stepwise notes can be heard as passing and leave the chord alone.
            const movers = structural.filter(x => startOf(x.note) === s && passingCandidate(state, x.id, x.note, s));
            const kept = structural.filter(x => !movers.includes(x));
            const without = (chords ?? fitting(kept)).filter(c => kept.every(x => c.pcsSet.has(mod12(x.note.pitch))));
            if (movers.length && without.length) {
              narrowed = without;
              for (const x of movers) if (pin[x.id][s] === undefined) duties.push({ id: x.id, must: 'step' });
              cost += 8 * movers.length;
            } else {
              if (chords) {
                // As the validator allows it: cadence bars, or half bars in a song so marked.
                const allowed = !split && (m >= measures - 2 ? splitOffsets.includes(s % bar)
                  : piece.harmonicRhythm === 'half-bars' && (qPerBar === 3 ? splitOffsets.includes(s % bar) : s % bar === 4));
                cost += allowed ? 70 : 800;
                split = true;
              }
              narrowed = fits;
            }
          }
          if (!narrowed.length) cost += 500;
          chords = narrowed.length ? narrowed : null;
          if (downbeat && chords && !chords.some(c => c.bassPc === mod12(bass))) cost += 120;
        }
      }
      const locked = lockedChords.find(h => s >= h.startStep && s < h.endStep);
      if (locked) {
        for (const x of notes) {
          if (s % 2 === 0 && pin[x.id][s] === undefined && !locked.chord.pcsSet.has(mod12(x.note.pitch))) cost += downbeat ? 500 : 70;
        }
        if (s === locked.startStep && mod12(bass) !== locked.chord.bassPc) cost += 500;
      }
    }
    let entering = 0, moving = 0, busy = 0;
    for (const id of free) {
      if (pin[id][s] !== undefined) continue;
      busy++;
      const line = state.lines[slot(id)];
      const silent = !line || line.pitch == null || !(line.start <= s && s < line.end);
      if (silent && line?.pitch != null) cost += 60; // no holes once a voice has entered
      if (silent && line?.pitch == null && m >= 2) cost += 120;
      if (!silent && line.start === s) {
        moving++;
        if (line.notes && !line.notes.prev) entering++;
      }
    }
    if (entering > 1) cost += 42 * (entering - 1);
    if (s === (setup.pickupSteps ? bar : start) && free.includes(bottom) && pin[bottom][s] === undefined && !prev[bottom]) cost += 90;
    // A florid texture does not stand still on a beat.
    if (s % 2 === 0 && busy > 1 && !moving && m < measures - 1 && free.some(id => roles[id] === 'sp5')) cost += downbeat ? 10 : 34;
    return applyDuties({ ...state, prev, down, chords, split, cost: state.cost + cost }, duties);
  }

  /** A short weak-beat note reached by step, which may turn out to be passing. */
  function passingCandidate(state, id, note, s) {
    if (s % bar === 0 || endOf(note) >= end) return false;
    if (pin[id][s] !== undefined) return givenPasses(id, note);
    const line = state.lines[slot(id)];
    return note.end - note.start <= passLimit && line?.back != null && isStep(line.back, note.pitch);
  }

  // Locked notes of a composed voice also move its line on.
  function takePinned(beam, s) {
    const entering = pinnedOnsets[s].filter(x => free.includes(x.id));
    if (!entering.length) return beam;
    return beam.map(state => {
      const lines = state.lines.slice();
      let cost = state.cost;
      for (const { id, note } of entering) {
        const line = lines[slot(id)];
        if (line?.pitch != null && line.must && !obeys(line.must, line.pitch, note.pitch)) cost += BROKEN;
        lines[slot(id)] = {
          ...line, pitch: note.pitch, start: s, end: note.endStep, queue: line?.queue ?? [], notes: line?.notes ?? null,
          back: line?.pitch, back2: line?.back, back3: line?.back2, open: false, short: note.durationSteps === 1, must: null,
        };
      }
      return { ...state, lines, cost };
    });
  }

  // ---- labels and whole pieces ----------------------------------------------

  function voiceNotes(state, id, through) {
    const out = pinned[id].filter(n => n.startStep < through).map(n => ({
      pitch: n.pitch, ...(n.spelling ? { spelling: n.spelling } : {}),
      startStep: n.startStep, durationSteps: Math.min(n.endStep, through) - n.startStep,
    }));
    if (free.includes(id)) {
      for (let note = state.lines[slot(id)]?.notes; note; note = note.prev) {
        if (note.start >= through) continue;
        out.push({ pitch: note.pitch, startStep: note.start, durationSteps: Math.min(note.end, through) - note.start });
      }
    }
    return out.sort((a, b) => a.startStep - b.startStep);
  }

  function passingLine(voices, note, s, through) {
    if (note.startStep !== s || note.durationSteps > passLimit) return false;
    const list = Object.values(voices).find(v => v.includes(note));
    const i = list.indexOf(note), before = list[i - 1], after = list[i + 1];
    const open = through < end && note.startStep + note.durationSteps >= through;
    return Boolean(before && before.startStep + before.durationSteps === s && isStep(before.pitch, note.pitch)
      && (after ? isStep(note.pitch, after.pitch) : open));
  }

  /** Reads one chord per bar off the voices, a second one only where the notes demand it. */
  function labelHarmonies(voices, through) {
    const at = (id, s) => voices[id].find(n => n.startStep <= s && s < n.startStep + n.durationSteps);
    const harmonies = [];
    let previous = null;
    for (let m = 0; m < measures && barStart(m) < through; m++) {
      const from = barStart(m), to = barEnd(m);
      const pool = chordPool(m);
      const segments = [];
      for (let s = from; s < Math.min(to, through); s += 2) {
        const notes = ids.map(id => at(id, s)).filter(Boolean);
        if (!notes.length) continue;
        const bass = Math.min(...notes.map(n => n.pitch));
        const strong = isStrong(s);
        const structural = notes.filter(n => !notes.some(o => {
          if (o === n || !clashes(n.pitch, o.pitch, bass)) return false;
          const held = n.startStep < s, otherHeld = o.startStep < s;
          if (held !== otherHeld) return strong ? held : !held; // suspension on a strong beat, else the mover passes
          return n.pitch > o.pitch;
        }));
        if (!structural.length) continue;
        const fits = pool.filter(c => structural.every(n => c.pcsSet.has(mod12(n.pitch))));
        const bassNote = structural.find(n => n.pitch === bass);
        const last = segments.at(-1);
        let shared = last ? last.fits.filter(c => fits.includes(c)) : [];
        if (last && !shared.length && s % bar) {
          const kept = structural.filter(n => !passingLine(voices, n, s, through));
          if (kept.length < structural.length) shared = last.fits.filter(c => kept.every(n => c.pcsSet.has(mod12(n.pitch))));
        }
        if (last && shared.length) last.fits = shared;
        else segments.push({ start: last ? s : from, fits, bassPc: bassNote ? mod12(bassNote.pitch) : null, structural });
      }
      if (!segments.length) segments.push({ start: from, fits: pool, bassPc: null, structural: [] });
      for (const [k, segment] of segments.entries()) {
        const score = c => (c.bassPc === segment.bassPc ? 100 : 0) + (c.inversion === 0 ? 10 : 0)
          + ([0, 3, 4].includes(c.rootDeg) ? 3 : 0) + (previous?.rootPc === c.rootPc ? -2 : 0)
          + ((m === 0 || m === measures - 1) && c.rootDeg === 0 && c.inversion === 0 ? 20 : 0)
          + (m === measures - 2 && (c.rootDeg === 4 || (c.rootDeg === 6 && c.inversion === 1)) ? 20 : 0)
          - segment.structural.filter(n => !c.pcsSet.has(mod12(n.pitch))).length * 60;
        const candidates = segment.fits.length ? segment.fits : pool;
        const chord = candidates.reduce((best, c) => score(c) > score(best) ? c : best, candidates[0]);
        harmonies.push({ startStep: segment.start, endStep: segments[k + 1]?.start ?? to, chord });
        previous = chord;
      }
    }
    // Locked chords replace whatever was read at those instants.
    if (!lockedChords.length) return harmonies;
    const open = harmonies.flatMap(h => {
      let parts = [[h.startStep, h.endStep]];
      for (const l of lockedChords) {
        parts = parts.flatMap(([a, b]) => [[a, Math.min(b, l.startStep)], [Math.max(a, l.endStep), b]].filter(([x, y]) => x < y));
      }
      return parts.map(([a, b]) => ({ ...h, startStep: a, endStep: b }));
    });
    return open.concat(lockedChords.filter(l => l.startStep < through).map(l => ({ startStep: l.startStep, endStep: l.endStep, chord: l.chord, source: l.source })))
      .sort((a, b) => a.startStep - b.startStep);
  }

  function build(state, through = end) {
    const voices = Object.fromEntries(ids.map(id => [id, voiceNotes(state, id, through)]));
    return buildPiece({
      measures, stepsPerQuarter: 2, meter,
      ...(setup.pickupSteps ? { pickupSteps: setup.pickupSteps } : {}),
      ...(setup.finalSteps ? { finalSteps: setup.finalSteps } : {}),
      harmonicRhythm: piece.harmonicRhythm, vocalRanges: ranges, keyCtx,
      voices: Object.fromEntries(ids.map(id => [id, { role: roles[id], notes: voices[id] }])),
      harmonies: labelHarmonies(voices, through),
    });
  }

  function prune(states, width) {
    states.sort((a, b) => (a.cost + a.rule) - (b.cost + b.rule));
    const seen = new Set(), counts = new Map(), kept = [], spare = [];
    for (const state of states) {
      const key = state.lines.map(l => l
        ? `${l.pitch}.${l.start}.${l.end}.${l.back}.${l.must}.${l.open}.${l.shape}.${l.queue?.length}` : '_').join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      // Keep different recent bass lines alive, not only variants of the best one.
      const lowest = state.lines.at(-1);
      const family = `${lowest?.pitch}.${lowest?.back}.${lowest?.back2}`;
      const count = counts.get(family) ?? 0;
      if (count >= Math.max(5, width / 5)) spare.push(state);
      else { counts.set(family, count + 1); kept.push(state); }
      if (kept.length >= width) break;
    }
    return kept.length < width ? kept.concat(spare.slice(0, width - kept.length)) : kept;
  }

  return {
    free, order, barStart, barEnd, build, prune, chooseShapes, chooseNotes, takePinned, finishStep,
    initial: () => ({ lines: free.map(() => null), prev: {}, down: {}, chords: null, split: false, cost: 0, rule: 0 }),
  };
}

/**
 * Returns complete scores (eighth grid, locked and given notes untouched), best first.
 * Higher effort also repeats the narrower searches, so it never ends up worse.
 */
export async function composeAround({ piece, locks = [], effort = 'standard', shouldCancel, onProgress, onPreview }) {
  const setup = prepare(piece, locks);
  const composer = createComposer(setup);
  if (!composer.free.length) return [];
  const widths = Object.values(WIDTH).filter(width => width <= (WIDTH[effort] ?? WIDTH.standard));
  const total = widths.reduce((sum, width) => sum + width, 0);
  const found = [], seen = new Set();
  let done = 0;
  for (const width of widths) {
    const results = await search(setup, composer, width, {
      shouldCancel, onPreview,
      onProgress: share => onProgress?.(Math.round(100 * (done + share * width) / total)),
    });
    done += width;
    for (const result of results) {
      const key = JSON.stringify(setup.ids.map(id => result.piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps])));
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(result);
    }
  }
  found.sort((a, b) => a.v.redCount - b.v.redCount || a.faults - b.faults || a.v.yellowCost - b.v.yellowCost
    || a.cost + a.v.greenCost * 0.5 - b.cost - b.v.greenCost * 0.5);
  return found.slice(0, 6).map(x => x.piece);
}

async function search(setup, composer, width, { shouldCancel, onProgress, onPreview }) {
  const { piece, bar, start, end } = setup;
  let beam = [composer.initial()];
  let nextPreview = 0;
  const assessPartial = (state, through, frontier) => {
    const partial = composer.build(state, through);
    const v = validatePiece(partial, {
      throughStep: through, frontierStep: frontier, includeStrictNotes: false, includeInputWarnings: false,
      skipDetails: true, collectViolations: false, dissonance: true,
    });
    const rule = v.redCost / 10 - v.frontierPendingReds * 960 + v.yellowCost * 0.35 + v.greenCost * 0.2
      + (v.styleExceptions?.length ?? 0) * 80;
    return { partial, rule };
  };
  for (let s = start; s < end; s++) {
    const m = Math.floor(s / bar);
    if (s === composer.barStart(m)) {
      if (shouldCancel?.()) throw new Error('Cancelled');
      for (const id of composer.order) beam = composer.prune(composer.chooseShapes(beam, id, m), width);
    }
    beam = composer.takePinned(beam, s);
    for (const id of composer.order) beam = composer.prune(composer.chooseNotes(beam, id, s), width * 2);
    beam = composer.prune(beam.map(state => composer.finishStep(state, s)), width);
    if (s === composer.barEnd(m) - 1 && s < end - 1) {
      const frontier = composer.barStart(m);
      beam = beam.map(state => ({ ...state, rule: assessPartial(state, s + 1, frontier).rule }));
      beam = composer.prune(beam, width);
      onProgress?.((m + 1) / piece.measures);
      if (onPreview && Date.now() >= nextPreview) {
        nextPreview = Date.now() + PREVIEW_INTERVAL_MS;
        onPreview(composer.build(beam[0], s + 1), m * bar);
      }
      await nextTick();
    }
  }
  return beam.slice(0, Math.max(24, Math.ceil(width / 3))).map(state => {
    const score = composer.build(state);
    const v = validatePiece(score, { includeStrictNotes: false, includeInputWarnings: false, skipDetails: true, dissonance: true });
    const labels = classifyAllVoiceNotes(score, score.harmonyAtStep);
    return { piece: score, v, cost: state.cost, faults: dissonanceFaults(score, { labels }).length };
  });
}
