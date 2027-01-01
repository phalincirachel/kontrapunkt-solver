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
 * incumbent when it has fewer red findings, else a lower yellow cost without more yellow findings,
 * else a better sound, and it never pays for that with a harsher overlap of foreign notes.
 *
 * With helper workers several finished settings are heard at the same time, and the most promising
 * ones once more: a single walk stays in the neighbourhood it started from.
 */
import { VOCAL_RANGES } from '../theory/constants.js';
import { barStepsFor } from '../theory/meter.js';
import { diatonicPos, isPitchAllowedForChord, mod12 } from '../theory/key.js';
import { replaceVoiceInPiece, replaceVoicesInPiece } from '../theory/score.js';
import { isSongLine } from '../theory/phrase.js';
import { validatePiece } from './judge.js';
import { computeMusicalityPenalty, GREEN_COST_WEIGHT, GREEN_EMPHASIS } from './musicality.js';
import { earCost, roughMoments } from './ear.js';
import { generateVoiceMeasureFigures } from './figures.js';
import { textureIssues } from './texture.js';
import { scorePreview } from './preview.js';

// Exchange rates of the walk only; the final comparison is strictly by rank. HEAT says how much worse a
// step may be at the start, PAIR how often a standing warning is tackled with two notes at once.
const RED = 9000, YELLOW = 10, HEAT = 90, PAIR = 0.35;
// A clean setting is left alone when a whole round of walks has gained less than this.
export const WORTHWHILE = 60;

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

// Names a score by what sounds. Voices and harmonies are never edited in place, so each is spelled out once.
const SPELLED = new WeakMap();
function soundOf(piece, ids) {
  let key = SPELLED.get(piece.harmonies);
  if (key === undefined) SPELLED.set(piece.harmonies, key = piece.harmonies.map(h => h.chord.id).join());
  for (const id of ids) {
    const track = piece.voices[id];
    let line = SPELLED.get(track);
    if (line === undefined) {
      line = '|';
      for (const n of track.notes) line += String.fromCharCode(n.pitch, 200 + n.startStep);
      SPELLED.set(track, line);
    }
    key += line;
  }
  return key;
}

const quick = { dissonance: true, includeStrictNotes: false, includeInputWarnings: false, skipDetails: true, collectViolations: false, emphasis: GREEN_EMPHASIS };
const greenEnergy = v => (v.greenCost + v.emphasisCost) * GREEN_COST_WEIGHT;
const ruleEnergy = v => v.redCount * RED + v.yellowCost * YELLOW + greenEnergy(v);

/** The musical index. In the search for songs it leaves out the roughness (ear.js); between finished settings that counts too. */
const musicOf = (piece, v) => computeMusicalityPenalty(piece, v) + (piece.activeVoiceIds.some(id => piece.voices[id].role === 'melody') ? earCost(piece, v.nctMap) : 0);

/** Free notes of a song (§67) that the strict style avoids. With two chords in a bar they weigh little, as in the search for songs. */
const freedoms = (piece, v) => { const n = v.styleExceptions?.length ?? 0, light = piece.harmonicRhythm === 'half-bars'; return { hard: light ? 0 : n, soft: light ? n * 55 : 0 }; };

/** Everything by which two finished scores are compared. */
function standing(piece, sparing = true) {
  const v = validatePiece(piece, { ...quick, sparing, collectViolations: true });
  const overlaps = textureIssues(piece, v), { hard, soft } = freedoms(piece, v), music = musicOf(piece, v) + soft;
  return { v, red: v.redCount, exceptions: hard, yellow: v.yellowCost, yellows: v.yellowCount,
    style: greenEnergy(v) + music, plain: v.greenCost * GREEN_COST_WEIGHT + music,
    overlaps: overlaps.length, clashes: overlaps.reduce((n, x) => n + x.cost, 0) };
}

const compare = (a, b) => a.red - b.red || a.exceptions - b.exceptions || a.yellow - b.yellow || a.style - b.style;

/** How a setting sounds as a whole. All choices between finished settings go by this measure. */
export const styleOf = (piece, sparing = true) => standing(piece, sparing).style;

/** Whether setting `a` is better than `b`: fewer warnings come first, then the sound. */
export function surpasses(a, b, sparing = true) {
  const x = standing(a, sparing), y = standing(b, sparing);
  return (x.red - y.red || x.yellows - y.yellows || compare(x, y)) < 0;
}

/**
 * At no point worse than the setting `first` the search began with. Unless a warning goes for it, that
 * includes the plain measure of the earlier stages, without the extra weight on audible green findings.
 */
const holds = (a, first) => a.red < first.red
  || (a.red === first.red && a.yellows <= first.yellows && a.overlaps <= first.overlaps && a.clashes <= first.clashes
    && (a.yellow < first.yellow || a.plain <= first.plain));
const improves = (a, b, first) => compare(a, b) < 0 && holds(a, first);

/**
 * One walk from one setting. `held`: passages { voice, startStep, endStep } that stay as they are, by default the answers
 * to the given line (imitation.js).
 * @returns {Promise<{ piece, changed, evaluated }>} the best score found within `budgetMs`
 */
export async function refineScore(piece, { budgetMs = 1500, patience = null, seed = 1, limits = null, sparing = true, songs = false, held = piece.plannedEntries ?? [], shouldCancel, onPreview } = {}) {
  if (!songs && !canRefine(piece)) return { piece, changed: false, evaluated: 0 };
  const isHeld = (id, from, to) => held.some(({ voice, startStep, endStep }) => voice === id && startStep < to && from < endStep);
  const preview = scorePreview(onPreview, 'repair');
  const random = generator(seed);
  const pick = list => list[Math.floor(random() * list.length)];
  const { keyCtx, measures, activeVoiceIds: ids } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const free = ids.filter(id => !given(piece.voices[id]));
  const fixedId = ids.find(id => given(piece.voices[id]));
  const botId = ids.at(-1);
  const ranges = piece.vocalRanges || VOCAL_RANGES;
  const penult = (measures - 2) * bar, last = (measures - 1) * bar;
  // How long a walk may go on without finding anything: the more notes, the longer.
  patience ??= 250 + 4 * free.reduce((sum, id) => sum + piece.voices[id].notes.length, 0);
  let evaluated = 0;

  // --- judging -------------------------------------------------------------------------------
  const memo = new Map();
  // Most changes fail within the bars they touch. Hearing only those bars, before and after, says so
  // at half the price; whatever passes is judged on the whole score.
  let passageBase = null, passages = new Map();
  const failsInPassage = (base, candidate, note) => {
    if (passageBase !== base) { passageBase = base; passages = new Map(); }
    const from = Math.floor(note.startStep / bar), to = Math.floor((note.endStep - 1) / bar);
    const window = { ...quick, sparing, fromStep: Math.max(0, from - 1) * bar, scoreFromStep: Math.max(0, from - 1) * bar, throughStep: Math.min(measures, to + 2) * bar };
    let before = passages.get(from * 1000 + to);
    if (!before) {
      const v = validatePiece(base, window);
      passages.set(from * 1000 + to, before = { red: v.redCount, energy: ruleEnergy(v) });
    }
    // Findings only ever add up: beyond this the rest need not be heard.
    const tooDear = tally => ruleEnergy(tally) > before.energy + 700;
    return Boolean(validatePiece(candidate, { ...window, maxRedCount: before.red, stopWhen: tooDear }).aborted);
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
    const maxRedCount = limit === Infinity ? Infinity : Math.floor((limit + 2000) / RED);
    // One changed passage hardly moves the musical index by more than this: do not listen in vain.
    const tooDear = tally => ruleEnergy(tally) + music - 450 > limit;
    const v = validatePiece(candidate, { ...quick, sparing, maxRedCount, stopWhen: limit === Infinity ? null : tooDear });
    const { hard, soft } = freedoms(piece, v);
    const rules = ruleEnergy(v) + hard * RED + soft;
    let result;
    if (v.aborted || rules + music - 450 > limit) {
      result = { energy: v.redCount > maxRedCount ? Infinity : rules + music - 450, exact: false };
    } else {
      const sound = musicOf(candidate, v);
      result = { energy: rules + sound, exact: true, red: v.redCount, yellow: v.yellowCost, exceptions: hard,
        style: greenEnergy(v) + sound + soft, music: sound };
    }
    if (memo.size > 60000) memo.clear();
    memo.set(key, result);
    return result;
  };

  let current = { piece, ...judge(piece) };
  const first = limits ?? standing(piece, sparing);
  let best = current, bestHolds = holds(standing(piece, sparing), first), lastGain = 0;
  const offerBest = state => {
    if (bestHolds && compare(state, best) >= 0) return;
    // A rival may begin with more warnings than the winner. Any progress counts until it has caught up.
    const good = holds(standing(state.piece, sparing), first);
    if (good === bestHolds ? compare(state, best) >= 0 : !good) return;
    best = state;
    bestHolds = good;
    lastGain = evaluated;
  };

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
  /** What this note could be instead. `open` names a neighbour that is going to change as well. */
  const optionsFor = (p, id, n, reach = 12, open = null) => {
    const chord = p.harmonyAtStep[n.startStep]?.chord;
    if (!chord || isHeld(id, n.startStep, n.endStep)) return [];
    const { notes } = p.voices[id];
    const before = notes[n.index - 1], after = notes[n.index + 1];
    const structural = n.startStep % bar === 0 && id === botId;
    return scaleTones(id, chord, n.startStep >= last).filter(q => q !== n.pitch && Math.abs(q - n.pitch) <= reach
      && (!before || before === open || melodic(before.pitch, q)) && (!after || after === open || melodic(q, after.pitch))
      && (!structural || mod12(q) === chord.bassPc));
  };
  // The commonest reasons to drop a change can be seen without building the score. Only what the
  // validator would certainly mark red counts here; everything else is left to it.
  const place = Object.fromEntries(ids.map((id, i) => [id, i]));
  const sung = new Array(piece.totalSteps + 1).fill(null);
  /** Parallels, clashing chord tones, fourths over the bass and crossings that `spans` would bring into this voice. */
  const clashesPlainly = (p, id, spans) => {
    const own = p.voices[id].atStep, start = spans[0].startStep, end = spans.at(-1).startStep + spans.at(-1).durationSteps;
    for (const n of spans) sung.fill(n.pitch, n.startStep, n.startStep + n.durationSteps);
    if (start > 0) sung[start - 1] = own[start - 1]?.pitch ?? null;
    if (end < p.totalSteps) sung[end] = own[end]?.pitch ?? null;
    const stop = end < p.totalSteps ? end + 1 : end;
    for (let s = start; s < stop; s++) {
      const pitch = sung[s], last = s > 0 ? sung[s - 1] : null;
      if (pitch === null) continue;
      let low = pitch;
      for (const other of ids) if (other !== id) low = Math.min(low, p.voices[other].atStep[s]?.pitch ?? low);
      const { chord } = p.harmonyAtStep[s], inChord = chord.pcsSet.has(pitch % 12);
      for (const other of ids) {
        if (other === id) continue;
        const track = p.voices[other].atStep, st = track[s];
        if (!st) continue;
        const interval = Math.abs(st.pitch - pitch) % 12;
        if ((interval === 0 || interval === 7) && last !== null) {
          const was = track[s - 1];
          if (was && (was.pitch !== st.pitch || last !== pitch) && Math.abs(last - was.pitch) % 12 === interval) return true;
        }
        if (s >= end) continue;
        const apart = place[other] - place[id];
        if ((apart > 1 || apart < -1 || ids.length === 2) && (apart > 0 ? st.pitch > pitch : st.pitch < pitch)) return true;
        if (!inChord || chord.isSeventh || st.span.crossesBarline || !chord.pcsSet.has(st.pitch % 12)) continue;
        if (interval === 1 || interval === 2 || interval === 10 || interval === 11) return true;
        if (interval === 5 && s === start && Math.min(st.pitch, pitch) === low && s % bar === 0) return true;
      }
    }
    return false;
  };
  const upper = id => id !== botId;
  /** Three notes in a row: two leaps that outline a dissonance, or a large leap that is not turned back. */
  const leapsBadly = (x, y, z, id) => {
    const a = y - x, b = z - y;
    const wideIn = a >= 8 || a <= -8, wideOut = b >= 8 || b <= -8;
    if ((wideIn || wideOut) && upper(id) && piece.voices[id].role !== 'sp4' && a * b >= 0) return true;
    if (a * b <= 0 || Math.abs(a) < 3 || Math.abs(b) < 3) return false;
    const span = Math.abs(z - x);
    return span >= 10 || (span === 6 && !['sp1', 'sp4'].includes(piece.voices[id].role));
  };
  /** A foreign note must be reached and left by step, or by a third within a figure. */
  const hangsLoose = (p, n, before, pitch, after) => {
    const h = p.harmonyAtStep[n.startStep];
    if (h.chord.pcsSet.has(pitch % 12)) return false;
    if (before === null || after === null || n.durationSteps >= bar) return true;
    const a = Math.abs(pitch - before), b = Math.abs(after - pitch);
    return a === 0 || b === 0 || a > 4 || b > 4 || (a > 2 && b > 2) || (h.startStep === n.startStep && (a > 2 || b > 2));
  };
  const plainlyWrong = (p, id, n, pitch) => {
    const { notes } = p.voices[id], i = n.index;
    const p1 = notes[i - 1]?.pitch ?? null, p2 = notes[i - 2]?.pitch ?? null, n1 = notes[i + 1]?.pitch ?? null, n2 = notes[i + 2]?.pitch ?? null;
    if (quarter === 1) {
      if (hangsLoose(p, n, p1, pitch, n1)) return true;
      if (p1 !== null && hangsLoose(p, notes[i - 1], p2, p1, pitch)) return true;
      if (n1 !== null && hangsLoose(p, notes[i + 1], pitch, n1, n2)) return true;
      if (p1 !== null && p2 !== null && leapsBadly(p2, p1, pitch, id)) return true;
      if (p1 !== null && n1 !== null && leapsBadly(p1, pitch, n1, id)) return true;
      if (n1 !== null && n2 !== null && leapsBadly(pitch, n1, n2, id)) return true;
    }
    return !n.crossesBarline && clashesPlainly(p, id, [{ pitch, startStep: n.startStep, durationSteps: n.durationSteps }]);
  };
  // Species 4: the same note on both sides of a barline is one syncopation, not a repetition.
  const tied = notes => {
    const line = [];
    for (const n of notes) {
      const a = line.at(-1);
      if (a && a.pitch === n.pitch && n.startStep % bar === 0 && n.startStep < last && a.durationSteps < bar && n.durationSteps < bar) {
        line[line.length - 1] = { pitch: a.pitch, startStep: a.startStep, durationSteps: a.durationSteps + n.durationSteps };
      } else line.push(n);
    }
    return line;
  };
  const withPitches = (p, changes) => {
    const byVoice = {};
    for (const { id, index, pitch } of changes) {
      const notes = byVoice[id] ??= p.voices[id].notes.slice();
      notes[index] = { pitch, startStep: notes[index].startStep, durationSteps: notes[index].durationSteps };
    }
    for (const id in byVoice) if (piece.voices[id].role === 'sp4') byVoice[id] = tied(byVoice[id]);
    return replaceVoicesInPiece(p, byVoice);
  };

  // A bar of species 2 or 3 as a whole: passing notes and neighbours only make sense together.
  const figured = quarter === 1 ? free.filter(id => ['sp2', 'sp3'].includes(piece.voices[id].role)) : [];
  function* figuresFor(p, id, m) {
    const from = m * bar, track = p.voices[id], here = track.atStep[from], chord = p.harmonyAtStep[from]?.chord;
    if (m >= measures - 1 || !here?.isOnset || track.atStep[from + bar - 1]?.span.endStep !== from + bar || !chord
      || p.harmonyAtStep[from + bar - 1].chord !== chord || isHeld(id, from, from + bar)) return;
    const before = track.notes[here.noteIndex - 1], next = track.atStep[from + bar];
    const nextChord = p.harmonyAtStep[from + bar]?.chord;
    const head = track.notes.slice(0, here.noteIndex), tail = track.notes.slice(track.atStep[from + bar - 1].noteIndex + 1);
    const now = track.notes.slice(head.length, track.notes.length - tail.length);
    const clean = !clashesPlainly(p, id, now);
    for (const pStart of scaleTones(id, chord, false)) {
      if (!chord.pcsSet.has(mod12(pStart)) || (id === botId && mod12(pStart) !== chord.bassPc)
        || Math.abs(pStart - (before ?? here).pitch) > 9 || (before && !melodic(before.pitch, pStart))) continue;
      const figures = generateVoiceMeasureFigures({ vId: id, role: track.role, m, measures, chord, nextChord, pStart, pNext: next?.pitch,
        entryStep: track.notes[0].startStep, keyCtx, isLowestVoice: id === botId, meter: piece.meter || '4/4', vocalRanges: ranges });
      for (const { spans } of figures.slice(0, 10)) {
        if (spans.length === now.length && spans.every((n, i) => n.pitch === now[i].pitch)) continue;
        if (clean && clashesPlainly(p, id, spans)) continue;
        yield replaceVoiceInPiece(p, id, [...head, ...spans, ...tail]);
      }
    }
  }

  // --- settling: every note of the passage takes its best pitch until nothing improves --------
  const settle = (state, fromBar, toBar) => {
    const a = Math.max(0, fromBar) * bar, b = Math.min(measures, toBar + 1) * bar;
    for (let sweep = 0; sweep < 3; sweep++) {
      const places = [];
      for (const id of free) for (const n of state.piece.voices[id].notes) if (n.startStep < b && n.endStep > a) places.push([id, n.index]);
      for (const id of figured) for (let m = a / bar; m < b / bar; m++) places.push([id, -1, m]);
      for (let i = places.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [places[i], places[j]] = [places[j], places[i]];
      }
      const before = state;
      for (const [id, index, m] of places) {
        if (index < 0) {
          const base = state.piece, passage = { startStep: m * bar, endStep: (m + 1) * bar };
          for (const next of figuresFor(base, id, m)) {
            const verdict = judge(next, state.energy, state.music, base, passage);
            if (verdict.exact && verdict.energy < state.energy) state = { piece: next, ...verdict };
          }
          if (Date.now() > deadline) return state;
          continue;
        }
        const base = state.piece, n = base.voices[id].notes[index];
        if (!n) continue; // two notes have been tied meanwhile
        // Where something is plainly wrong already, a new pitch may be wrong too and still be a step forward.
        const clean = !plainlyWrong(base, id, n, n.pitch);
        for (const pitch of optionsFor(base, id, n)) {
          if (clean && plainlyWrong(base, id, n, pitch)) continue;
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
        if (isHeld(id, n.startStep, n.endStep)) return null;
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
      if (isHeld(id, n.startStep, n.endStep)) return null;
      if (!chord) continue;
      const goal = diatonicPos(n.pitch, keyCtx) + steps;
      const pitch = scaleTones(id, chord, n.startStep >= last).find(q => diatonicPos(q, keyCtx) === goal);
      if (pitch == null) return null;
      changes.push({ id, index: n.index, pitch });
    }
    return changes.length ? withPitches(p, changes) : null;
  };
  // Species 4: let a syncopation go where it stands in the way (equal notes are tied again by themselves).
  const changeTie = (p, m) => {
    const id = pick(free.filter(v => p.voices[v].role === 'sp4')), { notes } = p.voices[id], line = (m + 1) * bar;
    const i = notes.findIndex(n => n.startStep < line && n.endStep > line);
    if (i < 0) return null;
    const { pitch, startStep, endStep } = notes[i];
    if (isHeld(id, startStep, endStep)) return null;
    const halves = [{ pitch, startStep, durationSteps: line - startStep }, { pitch, startStep: line, durationSteps: endStep - line }];
    const k = random() < 0.6 ? 1 : 0, near = k ? notes[i + 1] : notes[i - 1];
    const chord = p.harmonyAtStep[halves[k].startStep]?.chord;
    if (!chord) return null;
    const list = scaleTones(id, chord, false).filter(q => q !== pitch && Math.abs(q - pitch) <= 7 && chord.pcsSet.has(mod12(q))
      && (!near || melodic(near.pitch, q)) && (k === 0 || id !== botId || mod12(q) === chord.bassPc));
    if (!list.length) return null;
    halves[k].pitch = pick(list);
    return replaceVoiceInPiece(p, id, [...notes.slice(0, i), ...halves, ...notes.slice(i + 1)]);
  };

  // Where a warning stands, one note alone seldom helps: a repetition only goes when its neighbour moves
  // along, or the voice that stands in its way. All pairs of new pitches for two such notes are tried.
  const changePair = (state, warning) => {
    // Often the harmony is what forces the hand: then another chord comes first.
    const here = Math.floor((warning.step ?? 0) / bar);
    const p = (random() < 0.5 && changeChord(state.piece, Math.max(1, here - (random() < 0.5 ? 1 : 0)))) || state.piece;
    const singing = warning.voices.filter(id => free.includes(id));
    const a = singing.length ? pick(singing) : pick(free), noteA = p.voices[a].atStep[Math.min(p.totalSteps - 1, Math.max(0, (warning.step ?? 0) - (random() < 0.4 ? 1 : 0)))]?.span;
    if (!noteA) return null;
    const line = p.voices[a].notes, partners = [];
    for (const n of [line[noteA.index - 1], line[noteA.index + 1]]) if (n) partners.push([a, n], [a, n]);
    for (const id of free) {
      if (id !== a) for (const n of p.voices[id].notes) if (n.startStep < noteA.endStep && n.endStep > noteA.startStep) partners.push([id, n]);
    }
    if (!partners.length) return null;
    const [b, noteB] = pick(partners);
    const passage = { startStep: Math.min(noteA.startStep, noteB.startStep), endStep: Math.max(noteA.endStep, noteB.endStep) };
    let best = null, limit = state.energy + 2500 + (p === state.piece ? 0 : 6000);
    for (const pitchA of [noteA.pitch, ...optionsFor(p, a, noteA, 9, a === b ? noteB : null)]) {
      const half = pitchA === noteA.pitch ? p : withPitches(p, [{ id: a, index: noteA.index, pitch: pitchA }]);
      const other = half.voices[b].notes[noteB.index];
      if (other?.startStep !== noteB.startStep) continue; // tied to its neighbour meanwhile
      for (const pitchB of optionsFor(half, b, other, 9)) {
        if (plainlyWrong(half, b, other, pitchB)) continue;
        const next = withPitches(half, [{ id: b, index: other.index, pitch: pitchB }]);
        const now = next.voices[a].atStep[noteA.startStep].span;
        if (pitchA !== noteA.pitch && plainlyWrong(next, a, now, now.pitch)) continue;
        const verdict = p === state.piece ? judge(next, limit, state.music, p, passage) : judge(next, limit, state.music);
        if (!verdict.exact || verdict.energy >= limit) continue;
        best = { piece: next, ...verdict };
        limit = verdict.energy;
      }
    }
    return best;
  };

  // --- the walk --------------------------------------------------------------------------------
  const started = Date.now(), deadline = started + budgetMs;
  let targets = [], warnings = [];
  const listen = state => {
    const { v } = standing(state.piece, sparing);
    warnings = v.violations.filter(f => f.severity === 'yellow' || f.severity === 'red');
    targets = [];
    const add = (step, weight) => { if (step != null) targets.push({ m: Math.max(0, Math.min(measures - 1, Math.floor(step / bar))), weight }); };
    for (const f of v.violations) add(f.step ?? 0, f.severity === 'red' ? 30 : f.severity === 'yellow' ? 14 : f.cost / 14);
    for (const moment of roughMoments(state.piece, v.nctMap)) add(moment.step, moment.cost / 60);
    const known = targets.reduce((sum, t) => sum + t.weight, 0);
    for (let m = 0; m < measures; m++) targets.push({ m, weight: Math.max(0.25, known * 0.25 / measures) });
  };
  const target = () => {
    let x = random() * targets.reduce((sum, t) => sum + t.weight, 0);
    for (const t of targets) if ((x -= t.weight) <= 0) return t.m;
    return targets.at(-1).m;
  };
  const hasTies = free.some(id => piece.voices[id].role === 'sp4');

  /** Goes on from `settled`, always when it is better and sometimes when it is not. */
  const take = settled => {
    const heat = HEAT * (1 - (Date.now() - started) / budgetMs) + 4;
    const change = settled.energy - current.energy;
    if (change === 0 || (change > 0 && random() >= Math.exp(-change / heat))) return;
    current = settled;
    offerBest(current);
    listen(current);
  };

  current = settle(current, 0, measures - 1);
  offerBest(current);
  listen(current);
  let round = 0, rested = Date.now();
  while (Date.now() < deadline) {
    round++;
    if (Date.now() - rested > 40) {
      rested = Date.now();
      if (shouldCancel?.()) throw new Error('Abgebrochen.');
      preview?.(current.piece, target() * bar);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    const idle = evaluated - lastGain;
    if (idle > patience * (best.red ? 6 : best.yellow ? 3 : 1)) break;
    if (current !== best && idle > 0 && round % 60 === 0) { current = best; listen(current); }
    let m = Math.max(0, Math.min(measures - 1, target() + pick([0, 0, 0, -1, 1])));
    const x = random();
    if (warnings.length && random() < PAIR) {
      const warning = pick(warnings), found = changePair(current, warning);
      if (!found) continue;
      m = Math.max(0, Math.min(measures - 1, Math.floor((warning.step ?? 0) / bar)));
      take(settle(found, m - 1, m + 1));
      continue;
    }
    const disturbed = hasTies && x < 0.1 ? changeTie(current.piece, m)
      : x < 0.45 ? changeChord(current.piece, m)
        : x < 0.8 ? changeNotes(current.piece, m) : shiftLine(current.piece, m);
    if (!disturbed) continue;
    const start = judge(disturbed);
    if (!start.exact) continue;
    take(settle({ piece: disturbed, ...start }, m - 1, m + 1));
  }
  return { piece: best.piece, changed: best.piece !== piece, evaluated, rounds: round };
}

/** Entry point of a helper worker. Only pitches, rhythm and chord names travel back. */
export async function runRefineTask({ piece, budgetMs, seed, limits, sparing, songs, held }) {
  const { changed, piece: found } = await refineScore(piece, { budgetMs, seed, limits, sparing, songs, held });
  if (!changed) return null;
  return {
    notes: Object.fromEntries(found.activeVoiceIds.filter(id => !given(found.voices[id])).map(id =>
      [id, found.voices[id].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps }))])),
    chords: found.harmonies.map(h => h.chord.id),
  };
}

/** The setting `piece` with what a helper has found for it. */
export function rebuild(piece, { notes, chords }) {
  const byId = new Map(piece.keyCtx.chords.map(chord => [chord.id, chord]));
  return replaceVoicesInPiece(piece, notes, piece.harmonies.map((h, i) => ({ ...h, chord: byId.get(chords[i]) ?? h.chord })));
}

// What happens in each round: `walks` per helper, from the best `from` settings of different origin, `ms` each.
// The first round hears many settings briefly, the next ones the most promising at length. `more` rounds
// follow while the last one still found something. Without helpers: `alone` walks.
const HEARINGS = {
  fast: { rounds: [{ walks: 1, from: 6, ms: 350 }], more: 0, alone: [350] },
  standard: { rounds: [{ walks: 2, from: 12, ms: 400 }, { walks: 1, from: 3, ms: 800 }], more: 2, alone: [800, 800] },
  thorough: { rounds: [{ walks: 2, from: 12, ms: 660 }, { walks: 1, from: 3, ms: 1150 }], more: 2, alone: [1300, 1300, 1300] },
  deep: { rounds: [{ walks: 2, from: 12, ms: 960 }, { walks: 1, from: 3, ms: 1600 }], more: 2, alone: [1950, 1950, 1950] },
};

// Long walks only pay against warnings. A clean setting gets short rounds, at least two of them, and more
// as long as they are worthwhile: that way a slow computer finds as much, it only takes longer.
const CALM = { rounds: [{ walks: 2, from: 12, ms: 200 }, { walks: 1, from: 3, ms: 400 }], least: 2, most: 7 };

/**
 * Hears the winner of the search and its rivals once more and returns the best score, or null when
 * the winner stays what it is. `followed`: remaining warnings will be tackled with other harmonies, so
 * no further rounds are spent on them here. `sparing`: whether the freedoms of SPARED (validator.js) count as warnings.
 * `songs`: song settings too. Their own search does without it, but what the writer writes under a song needs it.
 */
export async function refineFinalists(winner, rivals, { effort, workerPool = null, followed = false, sparing = true, songs = false, shouldCancel, onProgress, onPreview } = {}) {
  if (!songs && !canRefine(winner)) return null;
  const plan = HEARINGS[effort] ?? HEARINGS.standard;
  const first = standing(winner, sparing);
  const ids = winner.activeVoiceIds;
  const field = new Map([[soundOf(winner, ids), { piece: winner, ...first }]]);
  const fixed = ids.filter(id => given(winner.voices[id]));
  const line = piece => piece.keyCtx.root + piece.keyCtx.mode + fixed.map(id => piece.voices[id].notes.map(n => n.pitch));
  for (const piece of rivals) {
    const key = soundOf(piece, ids);
    if (field.has(key) || line(piece) !== line(winner)) continue;
    const entry = { piece, ...standing(piece, sparing) };
    if (entry.red <= first.red) field.set(key, entry);
  }
  for (const [i, entry] of [...field.values()].entries()) entry.origin = i;
  let best = field.get(soundOf(winner, ids));
  const { v: _verdict, ...limits } = first;
  const helpers = workerPool?.size >= 2 ? workerPool.size : 0;
  const alone = ms => ({ walks: 1, from: 1, ms });
  const long = helpers ? { rounds: plan.rounds, most: plan.rounds.length + plan.more } : { rounds: plan.alone.map(alone), most: plan.alone.length };
  const calm = effort === 'fast' ? long : helpers ? CALM : { rounds: HEARINGS.standard.alone.map(alone), least: 1, most: long.most };
  for (let round = 0, before = null; ; round++) {
    const clean = !best.red && !best.yellow, { rounds, least = rounds.length, most } = clean ? calm : long;
    const promising = () => clean ? before.yellow || before.style - best.style >= WORTHWHILE : !followed && best !== before;
    if (round >= most || (round >= least && !promising())) break;
    before = best;
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    const report = part => onProgress?.(Math.min(1, (round + part) / (rounds.length + 2)));
    report(0);
    const { walks: perHelper, from, ms: budgetMs } = rounds[Math.min(round, rounds.length - 1)];
    // The best setting of every origin first: near twins would only walk the same ground.
    const ranking = [...field.values()].sort(compare), origins = new Set();
    const leaders = ranking.filter(entry => !origins.has(entry.origin) && origins.add(entry.origin));
    const starts = leaders.slice(0, from);
    const walks = Array.from({ length: Math.max(1, helpers) * perHelper }, (_, i) => ({ start: starts[i % starts.length], seed: round * 100 + i + 1 }));
    const own = ms => refineScore(starts[0].piece, { budgetMs: ms, seed: round * 100 + 99, limits, sparing, songs, shouldCancel, onPreview });
    let found;
    if (helpers) {
      // While the helpers search, this thread would only wait. It walks along and shows what that looks like.
      const shown = onPreview ? own(budgetMs * perHelper) : null;
      shown?.catch(() => {});
      const results = await workerPool.map(walks, 'refineScore', ({ start, seed }) => ({ piece: start.piece, budgetMs, seed, limits, sparing, songs }), {
        shouldCancel, onItemDone: (_result, _index, done, total) => report(done / total),
      });
      found = results.map((result, i) => result && rebuild(walks[i].start.piece, result));
      if (shown) {
        found.push((await shown).piece);
        walks.push({ start: starts[0] });
      }
    } else found = [(await own(budgetMs)).piece];
    for (const [i, piece] of found.entries()) {
      if (!piece) continue;
      const key = soundOf(piece, ids);
      if (field.has(key)) continue;
      const entry = { piece, ...standing(piece, sparing), origin: walks[i].start.origin };
      field.set(key, entry);
      if (improves(entry, best, first)) best = entry;
    }
  }
  for (const entry of field.values()) if (improves(entry, best, first)) best = entry;
  return best.piece === winner ? null : best.piece;
}
