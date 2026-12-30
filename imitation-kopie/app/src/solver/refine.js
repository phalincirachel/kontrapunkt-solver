/**
 * Second hearing: takes a finished setting and keeps rewriting short passages of it.
 *
 * The earlier stages build a score bar by bar and polish one or two voices at a time under fixed
 * chords. What they leave behind usually needs several things to change together: another chord,
 * and with it two or three voices around it. Here every companion voice and every inner chord is
 * free at once. A passage is disturbed (a new chord, a few new notes, a shifted line) and then
 * settled again note by note, each time judged by the real validator on the whole score.
 *
 * The walk itself may pass through worse scores; the result may not. A score only replaces the
 * incumbent when it has fewer red findings, else a lower yellow cost, else a better sound, and it
 * never pays for one warning with a harsher overlap or with another kind of yellow finding.
 */
import { VOCAL_RANGES } from '../theory/constants.js';
import { barStepsFor } from '../theory/meter.js';
import { diatonicPos, isPitchAllowedForChord, mod12 } from '../theory/key.js';
import { replaceVoiceInPiece, replaceVoicesInPiece } from '../theory/score.js';
import { isSongLine } from '../theory/phrase.js';
import { validatePiece } from '../validator/validator.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT } from './musicality.js';
import { roughMoments } from './ear.js';
import { textureIssues } from './texture.js';
import { scorePreview } from './preview.js';

// Exchange rates of the walk only; the final comparison is strictly by rank.
const RED = 9000, YELLOW = 10;

const given = track => track.role === 'cantus' || track.role === 'melody';

/** Settings of a whole-note cantus firmus. Songs keep their own search and their own weights. */
export function canRefine(piece) {
  if (piece.foundation || piece.measures < 4) return false;
  const line = piece.activeVoiceIds.map(id => piece.voices[id]).find(given);
  return Boolean(line) && !isSongLine(line.notes, barStepsFor(piece.meter, piece.stepsPerQuarter ?? 1));
}

function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function soundOf(piece, ids) {
  let key = '';
  for (const h of piece.harmonies) key += h.chord.id + ',';
  for (const id of ids) {
    key += '|';
    for (const n of piece.voices[id].notes) key += String.fromCharCode(n.pitch, 200 + n.startStep);
  }
  return key;
}

const otherYellows = v => v.violations.reduce((sum, f) =>
  sum + (f.severity === 'yellow' && f.code !== 'Y61_DISSONANCE' ? f.cost : 0), 0);

/**
 * @returns {Promise<{ piece, changed, evaluated }>} the best score found within `budgetMs`
 */
export async function refineScore(piece, { budgetMs = 1500, patience = 1500, seed = 1, shouldCancel, onPreview } = {}) {
  if (!canRefine(piece)) return { piece, changed: false, evaluated: 0 };
  const preview = scorePreview(onPreview, 'repair');
  const random = generator(seed);
  const pick = list => list[Math.floor(random() * list.length)];
  const { keyCtx, measures, activeVoiceIds: ids } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const free = ids.filter(id => !given(piece.voices[id]));
  const fixedId = ids.find(id => given(piece.voices[id]));
  const topId = ids[0], botId = ids.at(-1);
  const ranges = piece.vocalRanges || VOCAL_RANGES;
  const penult = (measures - 2) * bar, last = (measures - 1) * bar;
  let evaluated = 0, windows = 0;

  // --- judging -------------------------------------------------------------------------------
  const memo = new Map();
  const quick = { dissonance: true, includeStrictNotes: false, includeInputWarnings: false, skipDetails: true, collectViolations: false };
  const ruleEnergy = v => v.redCount * RED + v.yellowCost * YELLOW + v.greenCost * GREEN_COST_WEIGHT;
  // Most changes fail within the bars they touch. Hearing only those bars, before and after, says so
  // at half the price; whatever passes is judged on the whole score.
  let passageBase = null, passages = new Map();
  const failsInPassage = (base, candidate, note) => {
    if (passageBase !== base) { passageBase = base; passages = new Map(); }
    const from = Math.floor(note.startStep / bar), to = Math.floor((note.endStep - 1) / bar);
    const window = { ...quick, fromStep: Math.max(0, from - 1) * bar, scoreFromStep: Math.max(0, from - 1) * bar, throughStep: Math.min(measures, to + 2) * bar };
    let before = passages.get(from * 1000 + to);
    if (!before) {
      const v = validatePiece(base, window);
      passages.set(from * 1000 + to, before = { red: v.redCount, energy: ruleEnergy(v) });
    }
    windows++;
    const after = validatePiece(candidate, { ...window, maxRedCount: before.red });
    return after.aborted || ruleEnergy(after) > before.energy + 700;
  };
  const judge = (candidate, limit = Infinity, music = 0, base = null, note = null) => {
    const key = soundOf(candidate, free);
    const known = memo.get(key);
    if (known && (known.exact || known.energy >= limit)) return known;
    if (base && failsInPassage(base, candidate, note)) {
      const result = { energy: limit, exact: false };
      memo.set(key, result);
      return result;
    }
    evaluated++;
    const v = validatePiece(candidate, {
      ...quick, maxRedCount: limit === Infinity ? Infinity : Math.floor((limit + 2000) / RED),
    });
    const styleExceptions = v.styleExceptions?.length ?? 0;
    const rules = ruleEnergy(v) + styleExceptions * RED;
    let result;
    // One changed passage hardly moves the musical index by more than this: do not listen in vain.
    if (v.aborted || rules + music - 450 > limit) {
      result = { energy: v.aborted ? Infinity : rules + music - 450, exact: false };
    } else {
      const sound = computeMusicalityPenalty(candidate, v);
      result = { energy: rules + sound, exact: true, red: v.redCount, yellow: v.yellowCost, exceptions: styleExceptions,
        style: v.greenCost * GREEN_COST_WEIGHT + sound, music: sound };
    }
    if (memo.size > 60000) memo.clear();
    memo.set(key, result);
    return result;
  };
  const ranksBefore = (a, b) => (a.red - b.red || a.exceptions - b.exceptions || a.yellow - b.yellow || a.style - b.style) < 0;
  const inspect = p => {
    const v = validatePiece(p, { dissonance: true, includeStrictNotes: false, includeInputWarnings: false, skipDetails: true });
    const overlaps = textureIssues(p, v);
    return { v, overlaps: overlaps.length, clashes: overlaps.reduce((n, x) => n + x.cost, 0), others: otherYellows(v) };
  };

  let current = { piece, ...judge(piece) };
  const first = inspect(piece);
  let best = current, lastGain = 0, view = first;
  const offerBest = state => {
    if (!ranksBefore(state, best)) return;
    const next = inspect(state.piece);
    if (state.red >= current0.red && (next.overlaps > first.overlaps || next.clashes > first.clashes || next.others > first.others)) return;
    best = state;
    lastGain = evaluated;
  };
  const current0 = current;

  // --- what may be sung ----------------------------------------------------------------------
  const melodic = (a, b) => {
    const d = Math.abs(a - b);
    return d !== 6 && d !== 10 && d !== 11 && d <= 12;
  };
  const optionsCache = new Map();
  const scaleTones = (id, chord, isFinal) => {
    const key = id + ':' + chord.id + ':' + isFinal;
    let list = optionsCache.get(key);
    if (!list) {
      list = [];
      for (let p = ranges[id].min; p <= ranges[id].max; p++) {
        if (isFinal ? chord.pcsSet.has(mod12(p)) : isPitchAllowedForChord(mod12(p), keyCtx, chord, false)) list.push(p);
      }
      optionsCache.set(key, list);
    }
    return list;
  };
  const optionsFor = (p, id, n, reach = 12) => {
    const chord = p.harmonyAtStep[n.startStep]?.chord;
    if (!chord) return [];
    const { notes } = p.voices[id];
    const before = notes[n.index - 1], after = notes[n.index + 1];
    const structural = n.startStep % bar === 0 && id === botId;
    return scaleTones(id, chord, n.startStep >= last).filter(q => q !== n.pitch && Math.abs(q - n.pitch) <= reach
      && (!before || melodic(before.pitch, q)) && (!after || melodic(q, after.pitch))
      && (!structural || mod12(q) === chord.bassPc));
  };
  const withPitches = (p, changes) => {
    const byVoice = {};
    for (const { id, index, pitch } of changes) {
      const notes = byVoice[id] ??= p.voices[id].notes.slice();
      notes[index] = { pitch, startStep: notes[index].startStep, durationSteps: notes[index].durationSteps };
    }
    return replaceVoicesInPiece(p, byVoice);
  };

  // --- settling: every note of the passage takes its best pitch until nothing improves --------
  const settle = (state, fromBar, toBar) => {
    const a = Math.max(0, fromBar) * bar, b = Math.min(measures, toBar + 1) * bar;
    for (let sweep = 0; sweep < 3; sweep++) {
      const places = [];
      for (const id of free) for (const n of state.piece.voices[id].notes) if (n.startStep < b && n.endStep > a) places.push([id, n.index]);
      for (let i = places.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [places[i], places[j]] = [places[j], places[i]];
      }
      const before = state;
      for (const [id, index] of places) {
        const base = state.piece, n = base.voices[id].notes[index];
        for (const pitch of optionsFor(base, id, n)) {
          const next = withPitches(base, [{ id, index, pitch }]);
          const verdict = judge(next, state.energy, state.music, base, n);
          if (verdict.exact && verdict.energy < state.energy) state = { piece: next, ...verdict };
        }
        if (Date.now() > deadline) return state;
      }
      if (state === before) break;
    }
    return state;
  };

  // --- disturbing ----------------------------------------------------------------------------
  const chordChoices = (p, h) => {
    const s = h.startStep, isPenult = s >= penult, cf = p.voices[fixedId].atStep[s]?.pitch;
    const i = p.harmonies.indexOf(h);
    const before = p.harmonies[i - 1]?.chord, after = p.harmonies[i + 1]?.chord;
    return keyCtx.chords.filter(ch => {
      if (ch.id === h.chord.id || cf == null || !ch.pcsSet.has(mod12(cf))) return false;
      if (fixedId === botId && ch.bassPc !== mod12(cf)) return false;
      if (ch.isSeventh && !(isPenult && ids.length >= 4)) return false;
      if (ch.isMusicaFicta && !(ch.fictaRole === 'cadence' && isPenult)) return false;
      if (keyCtx.isAncient && ch.quality === 'dim') return false;
      if (isPenult && !(ch.rootDeg === 4 || ch.rootDeg === 6)) return false;
      return !(ch.rootPc === before?.rootPc && ch.inversion === before.inversion) && !(ch.rootPc === after?.rootPc && ch.inversion === after.inversion);
    });
  };
  const nearest = (list, pitch) => {
    const sorted = list.slice().sort((x, y) => Math.abs(x - pitch) - Math.abs(y - pitch));
    return sorted[Math.min(sorted.length - 1, Math.floor(random() * random() * 3))];
  };
  const changeChord = (p, m) => {
    const inner = p.harmonies.filter(h => h.startStep > 0 && h.endStep <= last && Math.floor(h.startStep / bar) === m && h.source !== 'manual' && h.source !== 'file');
    if (!inner.length) return null;
    const h = pick(inner), choices = chordChoices(p, h);
    if (!choices.length) return null;
    const chord = pick(choices);
    const harmonies = p.harmonies.map(old => old === h ? { ...old, chord } : { ...old });
    const next = replaceVoicesInPiece(p, null, harmonies);
    const changes = [];
    for (const id of free) {
      for (const n of next.voices[id].notes) {
        if (n.startStep < h.startStep || n.startStep >= h.endStep) continue;
        const onBar = n.startStep === h.startStep;
        const pc = mod12(n.pitch);
        if (onBar && id === botId ? pc === chord.bassPc : onBar || n.durationSteps >= 2 * quarter ? chord.pcsSet.has(pc)
          : isPitchAllowedForChord(pc, keyCtx, chord, false)) continue;
        const fits = scaleTones(id, chord, false).filter(q => onBar && id === botId ? mod12(q) === chord.bassPc : chord.pcsSet.has(mod12(q)));
        if (fits.length) changes.push({ id, index: n.index, pitch: nearest(fits, n.pitch) });
      }
    }
    return changes.length ? withPitches(next, changes) : next;
  };
  const changeNotes = (p, m) => {
    const places = [];
    for (const id of free) for (const n of p.voices[id].notes) {
      if (n.startStep < (m + 1) * bar && n.endStep > m * bar) places.push({ id, n });
    }
    if (!places.length) return null;
    const changes = new Map();
    for (let k = 1 + Math.floor(random() * 3); k > 0; k--) {
      const { id, n } = pick(places);
      const list = optionsFor(p, id, n, 7);
      if (list.length) changes.set(id + '/' + n.index, { id, index: n.index, pitch: pick(list) });
    }
    return changes.size ? withPitches(p, [...changes.values()]) : null;
  };
  // A line that sits badly wants to move as a whole: by a step or a third, keeping its shape.
  const shiftLine = (p, m) => {
    const id = pick(free), { notes } = p.voices[id];
    const from = notes.findIndex(n => n.endStep > m * bar);
    if (from < 0) return null;
    const count = 2 + Math.floor(random() * 5), steps = pick([-7, -3, -2, -2, -1, -1, 1, 1, 2, 2, 3, 7]);
    const changes = [];
    for (const n of notes.slice(from, from + count)) {
      const chord = p.harmonyAtStep[n.startStep]?.chord;
      if (!chord) continue;
      const goal = diatonicPos(n.pitch, keyCtx) + steps;
      const pitch = scaleTones(id, chord, n.startStep >= last).find(q => diatonicPos(q, keyCtx) === goal);
      if (pitch == null) return null;
      changes.push({ id, index: n.index, pitch });
    }
    return changes.length ? withPitches(p, changes) : null;
  };
  // Species 4: tie a broken syncopation again, or let one go.
  const changeTie = (p, m) => {
    const id = pick(free.filter(v => p.voices[v].role === 'sp4'));
    if (id == null) return null;
    const { notes } = p.voices[id];
    const line = (m + 1) * bar;
    const i = notes.findIndex(n => n.endStep === line);
    if (i >= 0 && notes[i + 1] && notes[i + 1].startStep === line && line < last && notes[i].durationSteps < bar && notes[i + 1].durationSteps < bar) {
      const pitch = pick([notes[i].pitch, notes[i + 1].pitch]);
      return replaceVoiceInPiece(p, id, [...notes.slice(0, i),
        { pitch, startStep: notes[i].startStep, durationSteps: notes[i].durationSteps + notes[i + 1].durationSteps }, ...notes.slice(i + 2)]);
    }
    return null;
  };

  // --- the walk --------------------------------------------------------------------------------
  const started = Date.now(), deadline = started + budgetMs;
  let targets = [];
  const listen = state => {
    view = inspect(state.piece);
    targets = [];
    const add = (step, weight) => { if (step != null) targets.push({ m: Math.max(0, Math.min(measures - 1, Math.floor(step / bar))), weight }); };
    for (const f of view.v.violations) add(f.step ?? 0, f.severity === 'red' ? 30 : f.severity === 'yellow' ? 14 : f.cost / 14);
    for (const moment of roughMoments(state.piece, view.v.nctMap)) add(moment.step, moment.cost / 60);
    const known = targets.reduce((sum, t) => sum + t.weight, 0);
    for (let m = 0; m < measures; m++) targets.push({ m, weight: Math.max(0.25, known * 0.25 / measures) });
  };
  const target = () => {
    let x = random() * targets.reduce((sum, t) => sum + t.weight, 0);
    for (const t of targets) if ((x -= t.weight) <= 0) return t.m;
    return targets.at(-1).m;
  };
  const hasTies = free.some(id => piece.voices[id].role === 'sp4');

  current = settle(current, 0, measures - 1);
  offerBest(current);
  listen(current);
  let round = 0;
  while (Date.now() < deadline) {
    if (++round % 6 === 0) {
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      preview?.(current.piece, target() * bar);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const idle = evaluated - lastGain;
    if (idle > patience * (best.red ? 6 : best.yellow ? 3 : 1)) break;
    if (current !== best && idle > 0 && round % 40 === 0) { current = best; listen(current); }
    const m = Math.max(0, Math.min(measures - 1, target() + pick([0, 0, 0, -1, 1])));
    const x = random();
    const disturbed = hasTies && x < 0.1 ? changeTie(current.piece, m)
      : x < 0.45 ? changeChord(current.piece, m)
        : x < 0.8 ? changeNotes(current.piece, m) : shiftLine(current.piece, m);
    if (!disturbed) continue;
    const start = judge(disturbed);
    if (!start.exact) continue;
    const settled = settle({ piece: disturbed, ...start }, m - 1, m + 1);
    const heat = (Number(globalThis.process?.env?.HEAT) || 90) * (1 - (Date.now() - started) / budgetMs) + 4;
    if (settled.energy < current.energy || random() < Math.exp((current.energy - settled.energy) / heat)) {
      if (settled.energy === current.energy) continue;
      current = settled;
      offerBest(current);
      listen(current);
    }
  }
  return { piece: best.piece, changed: best !== current0, evaluated, windows, rounds: round };
}
