/**
 * Writes all free voices of a score at once, from the first note to the last, and keeps only beginnings that
 * have neither a red nor a yellow finding.
 *
 * The other searches first choose the chords and the first beats and fill in the rest afterwards. Where several
 * voices move, hardly any such framework can be filled in cleanly, and no amount of polishing gets out of it.
 * Here every new note is judged together with everything that sounds before and beside it, and the freedoms the
 * rules leave (when a voice enters, where a syncopation pauses, how the last cadence is prepared) are part of
 * the search.
 *
 * Quick rules (written out below, each of them a rule of the validator) sort out most continuations. The
 * validator itself judges every beginning at the end of each bar and the finished score: it alone decides what
 * counts as clean.
 */
import { VOCAL_RANGES, getVoiceRegister } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure, resolveMeter } from '../theory/meter.js';
import { diatonicPos, expectedTritoneResolutionPcs, getIntervalLookup, isPitchAllowedForChord, mod12, modulatingProgression } from '../theory/key.js';
import { buildVoiceTrack } from '../theory/score.js';
import { followsHeldNotes, isChoraleSong, isSongLine, notesHeldOverBars } from '../theory/phrase.js';
import { isLegalMelodicStepOrLeap } from './entryPlan.js';
import { validatePiece } from '../validator/validator.js';
import { classifyAllVoiceNotes } from '../validator/nct.js';
import { undecidedAt } from './undecided.js';
import { FLORID_RHYTHMS, FLORID_RHYTHMS_3_4 } from '../theory/floridRhythm.js';

/**
 * With a `licence` these warnings are accepted, as few as possible: a second pause in a chain of syncopations, a divided
 * whole note under a song (§17), and from three voices on a tone struck twice in a row (§31).
 */
export const WAYS_OUT = new Set(['Y17_SYNC_SERIES', 'Y17_DIVIDED', 'R31_REPEAT_RED']);

const isGiven = role => role === 'cantus' || role === 'melody';
const HISTORY = 17; // the longest rule about a single line looks back 15 notes
const sign = Math.sign, abs = Math.abs;
const isSecond = semi => semi === 1 || semi === 2 || semi === 10 || semi === 11;

function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * §17, §18: when a voice may enter (`enters`) or go on resting (`waits`), how long a note begun at t may last,
 * and how many notes at least (`left`) and at most (`most`) follow a note that ends at t.
 */
function rhythmOf({ role, notes }, { free, quarter: q, half, bar, qPerBar, measures, total, keyCtx, licence }) {
  const lastBar = (measures - 1) * bar, penult = lastBar - bar, three = qPerBar === 3;
  if (!free || !['sp1', 'sp2', 'sp3', 'sp4'].includes(role)) {
    const lengths = new Map(notes.map(note => [note.startStep, [note.durationSteps]])), first = notes[0]?.startStep, count = t => notes.filter(note => note.startStep >= t).length;
    return { times: [...lengths.keys()], enters: t => t === first, waits: t => t < first, lengths: t => lengths.get(t) ?? [], left: count, most: count };
  }
  const whole = [total - lastBar], unit = role === 'sp3' || three ? q : half, grid = role === 'sp1' ? bar : unit;
  const times = Array.from({ length: lastBar / grid + 1 }, (_, i) => i * grid);
  const bars = t => (lastBar - t) / bar + 1, units = t => (lastBar - t) / unit + 1;
  if (role === 'sp1') return { times, enters: t => t === 0, waits: () => false, lengths: t => t === lastBar ? whole : [bar], left: bars, most: bars };
  // Never on the first beat; in halves and suspensions in 4/4 always after half a bar.
  const latest = Math.min(lastBar - bar, role === 'sp3' ? 2 * bar : 3 * bar);
  const enters = t => t % bar !== 0 && t % unit === 0 && t < latest, waits = t => t < latest - unit;
  if (role === 'sp4') {
    // Every pause makes two notes out of one. The last place for it is the barline of the penultimate bar.
    const pauses = t => t > penult ? 0 : licence ? 2 : 1;
    const one = [q], two = [half], tie = three ? [2 * q, 3 * q] : [bar], tieOrPause = [...tie, unit], ending = three ? [q, 2 * q] : two;
    return {
      times, enters, waits,
      left: t => Math.ceil(bars(t)), most: t => t >= lastBar ? Math.ceil(bars(t)) : Math.ceil(bars(t)) * (three ? 2 : 1) + pauses(t),
      /** `pause`: whether the chain of syncopations may be broken here (§17). */
      lengths: (t, pause) => {
        if (t === lastBar) return whole;
        const offset = t % bar;
        if (offset === bar - unit && t < lastBar - unit) return pause ? tieOrPause : tie;
        return three ? (t === penult + q ? ending : one) : two;
      },
    };
  }
  // §17: the last note before the penultimate bar may be tied over if it resolves into the leading tone.
  const plain = [unit], closing = role === 'sp2' && keyCtx.hasLeadingTone ? [unit, 2 * unit] : plain;
  return { times, enters, waits, lengths: t => t === lastBar ? whole : t === penult - unit ? closing : plain, left: t => units(t) - (closing.length > 1 && t < penult ? 1 : 0), most: units };
}

/** How long the notes of a species are, or null where nothing but the rhythm handed in tells. */
const valueOf = (role, { quarter: q, half, bar, qPerBar }) => role === 'iso' || role === 'sp5' ? null : role === 'sp1' || role === 'sp4' ? bar : role === 'sp3' || qPerBar === 3 ? q : half;

/**
 * The same under a song. Every voice keeps the values it was given: whole notes fill the bar, halves are halves,
 * "as the melody" is struck with every note of the melody. Only an upbeat and the last bar have their own length.
 */
function songRhythmOf({ role }, { quarter: q, half, bar, qPerBar, lastBar, finish, start, pickup, onsets, closes, licence }) {
  const three = qPerBar === 3, full = pickup ? bar : 0; // the first complete bar
  const ending = new Map(closes.map((t, i) => [t, [(closes[i + 1] ?? finish) - t]]));
  if (role === 'iso') {
    const index = new Map(onsets.map((t, i) => [t, i])), count = t => onsets.length - (index.get(t) ?? onsets.length);
    return { times: onsets, enters: t => t === onsets[0], waits: t => t < onsets[0], lengths: t => index.has(t) ? [(onsets[index.get(t) + 1] ?? finish) - t] : [], left: count, most: count };
  }
  const unit = role === 'sp1' ? bar : role === 'sp3' || three ? q : half, tied = role === 'sp4';
  const times = new Set(pickup ? [start] : []);
  for (let t = full; t < lastBar; t += unit) times.add(t);
  for (const t of closes) times.add(t);
  if (role === 'sp1' && licence) {
    // §17: where one bar needs two chords without a common tone the whole note divides at the new chord.
    const cuts = three ? [q, 2 * q] : [half];
    for (let t = full; t < lastBar; t += bar) for (const cut of cuts) times.add(t + cut);
    const enters = t => (pickup && t === start) || t === full, left = t => t >= lastBar ? closes.filter(x => x >= t).length : t < full ? 1 + (lastBar - full) / bar + closes.length : Math.ceil((lastBar - t) / bar) + closes.length;
    return { times: [...times], enters, waits: t => t < full, left, most: t => 2 * left(t), divides: true,
      lengths: t => ending.get(t) ?? (t < full ? [full - t] : (t - full) % bar === 0 ? [bar, ...cuts] : [bar - (t - full) % bar]) };
  }
  const latest = role === 'sp1' ? full : full + bar - unit, enters = t => (pickup && t === start) || (t >= full && t <= latest && (t - full) % unit === 0), waits = t => t < latest;
  const notes = t => t >= lastBar ? closes.filter(x => x >= t).length : t < full ? 1 + (lastBar - full) / unit + closes.length : (lastBar - t) / unit + closes.length;
  if (!tied) return { times: [...times], enters, waits, lengths: t => ending.get(t) ?? (t < full ? [full - t] : [unit]), left: notes, most: notes };
  const one = [unit], tie = three ? [2 * q, 3 * q] : [bar], tieOrPause = [...tie, unit], penult = lastBar - bar, close = three ? [q, 2 * q] : one;
  const bars = t => t >= lastBar ? closes.filter(x => x >= t).length : Math.ceil((lastBar - Math.max(t, full)) / bar) + closes.length;
  return {
    times: [...times], enters, waits, left: bars, most: t => t >= lastBar ? bars(t) : bars(t) * (three ? 2 : 1) + (t > penult ? 0 : 2) + (licence ? 1 : 0),
    lengths: (t, pause) => {
      if (ending.has(t)) return ending.get(t);
      if (t < full) return [full - t];
      if (t % bar === bar - unit && t < lastBar - unit) return pause ? tieOrPause : tie;
      return three && t === penult + q ? close : one;
    },
  };
}

/** What a bar of species 5 may go on with (§21), by what it has so far: a tie into it ('~') and the lengths of its notes in eighths. */
const goesOnWith = patterns => {
  const ways = new Map();
  for (const { lengths, tieIn, tieOut } of patterns) lengths.forEach((length, i) => {
    const key = (tieIn ? '~' : '') + lengths.slice(0, i).join(), list = ways.get(key) ?? [], out = tieOut && i === lengths.length - 1;
    if (!list.some(way => way.length === length && way.out === out)) ways.set(key, [...list, { length, out }]);
  });
  return ways;
};
const FLORID_WAYS = goesOnWith(FLORID_RHYTHMS), FLORID_WAYS_3_4 = goesOnWith(FLORID_RHYTHMS_3_4);

/**
 * The rhythm of a voice that is silent, then sings these notes as they stand (`quote`) and after that goes on in the values
 * of species 5, which it chooses for itself. Only the last note of the quotation may be held on.
 */
function quotingRhythm(quote, { quarter, bar, qPerBar, measures, total }) {
  const first = quote[0]?.startStep ?? 0, { startStep: lastStart, durationSteps: lastLength } = quote.at(-1) ?? { startStep: -1, durationSteps: 1 }, end = lastStart + lastLength, lastBar = (measures - 1) * bar, unit = quarter / 2, full = bar / unit, half = 4;
  const ways = qPerBar === 3 ? FLORID_WAYS_3_4 : FLORID_WAYS, byStart = new Map(quote.map((note, i) => [note.startStep, { ...note, i }])), known = new Map();
  const offsets = new Set((qPerBar === 3 ? FLORID_RHYTHMS_3_4 : FLORID_RHYTHMS).flatMap(({ lengths }) => lengths.map((_, i) => lengths.slice(0, i).reduce((sum, length) => sum + length, 0) * unit)));
  const times = [...byStart.keys()];
  for (let t = end; t < lastBar; t += unit) if (offsets.has(t % bar)) times.push(t);
  times.push(lastBar);
  /** The ways on from this note, which ends at t: how long the next one may be. */
  const after = (note, t) => {
    if (t === lastBar) return [total - lastBar];
    if (!note && t % bar) return [bar - t % bar, bar - t % bar + 2 * quarter]; // §18: after a rest, tied over or not
    const from = t - t % bar, lengths = [];
    let x = note;
    for (; x && x.end > from; x = x.up) lengths.unshift((x.end - Math.max(x.start, from)) / unit);
    let tied = false;
    for (let y = note; y && y.end > from; y = y.up) tied = y.start < from;
    const key = (tied ? '~' : '') + lengths.join(), room = full - t % bar / unit, closes = t + room * unit >= lastBar, name = key + (closes ? '!' : '');
    if (known.has(name)) return known.get(name);
    // Where a quotation ends in the middle of a bar, the rest of it is filled in plainly.
    const open = ways.get(key) ?? (room % 2 ? [{ length: 1 }] : [2, 4, 6].filter(length => length <= room).map(length => ({ length })).concat(room === half ? { length: half, out: true } : []));
    const found = open.flatMap(({ length, out }) => !out ? [length] : closes ? [] : [2, 4].filter(more => more <= length).map(more => length + more)).map(length => length * unit);
    if (!key) found.push(bar); // a whole note, seldom
    known.set(name, found);
    return found;
  };
  const held = quote.length && (() => { // the last note of the quotation
    const room = (bar - end % bar) % bar, inBar = Math.min(lastLength, room ? end % bar : bar), more = end >= lastBar ? [] : room ? [2, 4].map(x => x * unit).filter(x => x <= room) : end < lastBar - bar || qPerBar === 3 ? [2, 4].map(x => x * unit).filter(x => x <= inBar) : [2 * unit];
    /** Whether the bars through which it sounds still have one of the rhythms of §21 when it lasts until `to`. */
    const inOrder = to => {
      for (let from = lastStart - lastStart % bar; from < to; from += bar) {
        const inside = [...quote.slice(0, -1), { startStep: lastStart, durationSteps: to - lastStart }].filter(note => note.startStep < from + bar && note.startStep + note.durationSteps > from);
        const lengths = inside.map(note => (Math.min(note.startStep + note.durationSteps, from + bar) - Math.max(note.startStep, from)) / unit), tieIn = inside[0].startStep < from, isFull = to >= from + bar, tieOut = to > from + bar;
        if (!(qPerBar === 3 ? FLORID_RHYTHMS_3_4 : FLORID_RHYTHMS).some(r => r.tieIn === tieIn && lengths.every((length, i) => r.lengths[i] === length) && (!isFull || (r.lengths.length === lengths.length && r.tieOut === tieOut)))) return false;
      }
      return true;
    };
    return [lastLength, ...more.map(x => lastLength + x).filter(length => inOrder(lastStart + length))];
  })();
  const bars = t => t >= total ? 0 : Math.ceil((lastBar - Math.max(t, end)) / bar) + 1, sung = t => quote.filter(note => note.startStep >= t).length;
  const latest = quote.length ? first : 2 * quarter; // without a quotation it begins at once or after half a bar
  return { times, enters: t => t === first || (t === latest && qPerBar === 4), waits: t => t < latest, left: t => sung(t) + bars(t), most: t => sung(t) + (t >= lastBar ? bars(t) : 5 * bars(t)),
    lengths: (t, pause, note) => !byStart.has(t) ? after(note, t) : t === lastStart ? held : [byStart.get(t).durationSteps] };
}

/** A voice in a point of imitation: it takes up the subject (`quote`), or sings along in its own species from the first bar on. */
function partOf(id, v, part, quote, frame, range, n) {
  const role = quote || part === 'melody' ? 'sp5' : part, usual = role === 'sp5' ? null : rhythmOf({ role, notes: [] }, { ...frame, free: true });
  return { id, v, role, part, given: false, silence: null, quote, ends: quote ? quote.at(-1).startStep + quote.at(-1).durationSteps : 0, lost: new Set(), pure: role === 'sp5', florid: false, melody: false,
    range, isBass: v === n - 1, isTop: v === 0, homophonic: false, roots: new Map(), notes: [], moves: role !== 'sp1',
    rhythm: usual ? { ...usual, enters: t => t < frame.bar && usual.enters(t), waits: t => usual.waits(t) && usual.times.some(x => x > t && x < frame.bar && usual.enters(x)) } : quotingRhythm(quote ?? [], frame) };
}

/** Everything about the score that stays the same: voices, times at which something may happen, where chords may change. */
function planOf(score, { slots = true, licence = false, rest = null, quotes = null }) {
  const quarter = score.stepsPerQuarter ?? 1, half = 2 * quarter, bar = barStepsFor(score.meter, quarter), { keyCtx, measures } = score;
  const ids = score.activeVoiceIds, n = ids.length, total = score.totalSteps, ranges = score.vocalRanges || VOCAL_RANGES, qPerBar = quartersPerMeasure(score.meter);
  const melodyId = quotes ? null : ids.find(id => score.voices[id].role === 'melody'), pickup = score.pickupSteps || 0, lastBar = (measures - 1) * bar;
  const song = melodyId != null && isSongLine(score.voices[melodyId].notes, bar);
  const chorale = isChoraleSong(song, ids.filter(id => id !== melodyId).map(id => score.voices[id].role));
  const free = !quotes && melodyId == null && !pickup && total === measures * bar && measures > 3;
  const finish = score.finalSteps ? lastBar + score.finalSteps : total; // the last bar of a song may be shorter
  const sung = melodyId != null ? score.voices[melodyId].notes : [], start = pickup ? bar - pickup : 0;
  // Where the last bar still has two chords the last note is struck again with the second one.
  const strict = song && slots, closing = strict ? splitOfLastBar(score, sung, { quarter, qPerBar, lastBar, finish }) : null;
  const frame = { free, strict, quarter, half, bar, qPerBar, measures, total, finish, keyCtx, lastBar, start, pickup, licence: licence && (strict || free),
    onsets: sung.map(note => note.startStep), closes: closing == null ? [lastBar] : [lastBar, closing] };
  const voices = ids.map((id, v) => {
    const { role, notes } = score.voices[id], given = isGiven(role);
    if (quotes) return partOf(id, v, role, quotes[id] ?? null, frame, ranges[id], n);
    const usual = given ? null : strict && role !== 'sp5' ? songRhythmOf(score.voices[id], frame) : rhythmOf(score.voices[id], frame), silence = rest?.voice === id ? rest : null;
    // A voice with a rest begins in the first bar; while it is silent it sings no notes.
    const skips = t => t <= silence.startStep ? Math.round((silence.endStep - silence.startStep) / valueOf(role, frame)) : 0;
    const rhythm = !silence ? usual : { ...usual, enters: t => t < bar && usual.enters(t), waits: t => t < bar && usual.waits(t) && usual.times.some(x => x > t && x < bar && usual.enters(x)), left: t => usual.left(t) - skips(t), most: t => usual.most(t) - skips(t) };
    return { id, v, role, part: role, given, silence, florid: role === 'sp5' || role === 'melody', melody: role === 'melody', range: ranges[id], isBass: v === n - 1, isTop: v === 0,
      homophonic: chorale && role !== 'melody', roots: new Map(), rhythm, notes, moves: !given && role !== 'sp1' };
  });

  // Where a chord may begin and how long it may last. In songs the template decides, else §57: one chord to the bar, two before the last.
  const template = score.harmonies.map(h => ({ start: Math.max(0, h.startStep), end: Math.min(total, h.endStep), chord: h.chord }));
  const spans = new Map();
  const span = (start, end, kind) => {
    // A song may itself sing the seventh of its closing dominant (§8).
    const tones = new Set(song ? sung.filter(note => note.startStep < end && note.startStep + note.durationSteps > start).map(note => note.pitch % 12) : []);
    spans.set(start, [...(spans.get(start) ?? []), { start, end, kind, sung: tones, chord: template.find(h => start >= h.start && start < h.end)?.chord }]);
  };
  if (quotes) {
    // One chord to the bar or two, as in all florid settings of a melody; the first one is not bound to the tonic.
    const cuts = qPerBar === 3 ? [quarter, 2 * quarter] : [half];
    for (let b = 0; b < measures; b++) span(b * bar, (b + 1) * bar, b === measures - 1 ? 'last' : b === measures - 2 ? 'penult' : 'inner');
    for (let b = 0; b < measures - 1; b++) for (const cut of cuts) { span(b * bar, b * bar + cut, 'inner'); span(b * bar + cut, (b + 1) * bar, b === measures - 2 ? 'penult' : 'inner'); }
  } else if (free) {
    for (let b = 0; b < measures; b++) span(b * bar, (b + 1) * bar, b === 0 ? 'first' : b === measures - 1 ? 'last' : b === measures - 2 ? 'penult' : 'inner');
    for (const q of resolveMeter(score.meter).penultSplitQuarters) { span(lastBar - bar, lastBar - bar + q * quarter, 'inner'); span(lastBar - bar + q * quarter, lastBar, 'penult'); }
  } else if (strict) {
    // A song may change its chord in the middle of a bar, and a note tied over the barline may take its chord along (§57, §59).
    const halves = score.harmonicRhythm === 'half-bars', splits = qPerBar === 3 ? [quarter, 2 * quarter] : [half];
    const together = ids.every(id => id === melodyId || score.voices[id].role === 'iso'); // nobody strikes where the song holds on
    const held = (halves || together) && followsHeldNotes(song, ids.filter(id => id !== melodyId).map(id => score.voices[id].role)) ? notesHeldOverBars(sung, measures, bar) : [];
    const grid = qPerBar === 4 && ids.some(id => score.voices[id].role === 'sp2') ? half : quarter;
    const cuts = Array.from({ length: measures - 1 }, (_, b) => {
      const inside = b === 0 && pickup ? [] : [...(halves || b === measures - 2 ? splits : []), ...(b === measures - 2 && qPerBar === 4 ? [3 * quarter] : [])].map(o => b * bar + o);
      for (const t of [held[b + 1]?.startStep, held[b] ? held[b].startStep + held[b].durationSteps : null]) if (t != null && t % grid === 0 && t > b * bar && t < (b + 1) * bar) inside.push(t);
      return [...new Set(inside)];
    });
    const kindOf = (from, to) => to === lastBar && closing == null ? 'penult' : (pickup ? from === bar : from === start) ? 'first' : 'inner';
    cuts.forEach((inside, b) => {
      const from = b === 0 ? start : b * bar, to = (b + 1) * bar;
      span(from, to, kindOf(from, to));
      for (const cut of inside) {
        span(from, cut, kindOf(from, cut)); span(cut, to, kindOf(cut, to));
        if (held[b + 1]) for (const next of cuts[b + 1] ?? []) span(cut, next, 'inner');
      }
      if (held[b + 1]) for (const next of cuts[b + 1] ?? []) span(from, next, kindOf(from, next));
    });
    if (closing == null) span(lastBar, template.at(-1).end, 'last');
    else { span(lastBar, closing, 'penult'); span(closing, template.at(-1).end, 'last'); }
    for (const [t, list] of spans) spans.set(t, list.filter((x, i) => list.findIndex(y => y.end === x.end) === i));
  } else {
    // Under a song the penultimate chord is the one that ends at the last barline, unless the last bar has two chords.
    const end = template.at(-1).end, split = melodyId != null && template.length > 1 && template.at(-1).start > lastBar;
    const isPenult = (h, i) => melodyId == null || split ? i === template.length - 2 : h.end === lastBar;
    template.forEach((h, i) => span(h.start, h.end, h.end === end ? 'last' : isPenult(h, i) ? 'penult' : (pickup ? h.start === bar : i === 0) ? 'first' : 'inner'));
  }

  const times = new Set(spans.keys());
  for (const voice of voices) for (const t of voice.given ? voice.notes.map(note => note.startStep) : voice.rhythm.times) times.add(t);
  // A song may breathe: the end of a phrase counts as a moment as well.
  if (melodyId != null) for (const note of sung) if (note.startStep + note.durationSteps < total) times.add(note.startStep + note.durationSteps);
  const steps = [...times].filter(t => t < finish).sort((a, b) => a - b);
  const at = (voice, t) => t >= 0 && t < total ? score.voices[voice.id].atStep[t] : null;
  const events = steps.map((t, k) => ({
    k, t, next: steps[k + 1] ?? total, bar: Math.floor(t / bar), offset: t % bar,
    given: voices.map(voice => voice.given ? at(voice, t)?.pitch ?? 0 : 0),
    before: voices.map(voice => voice.given ? at(voice, t - 1)?.pitch ?? 0 : 0),
    struck: voices.map(voice => voice.given && at(voice, t)?.isOnset ? 1 : 0),
    begin: voices.map(voice => voice.given ? at(voice, t)?.span.startStep ?? 0 : 0),
    end: voices.map(voice => voice.given ? at(voice, t)?.span.endStep ?? 0 : 0),
    after: voices.map(voice => voice.given ? at(voice, at(voice, t)?.span.endStep ?? -1)?.pitch ?? 0 : 0),
    prior: voices.map(voice => voice.given ? at(voice, (at(voice, t)?.span.startStep ?? 0) - 1)?.pitch ?? 0 : 0),
    stepwise: null,
  }));
  return { ...frame, score, ids, n, voices, spans, template, events, song, chorale, melodyId, pickup, hasFlorid: Boolean(quotes) || voices.some(v => v.florid), last: measures - 1, lastBar,
    movers: voices.filter(v => v.moves).map(v => v.v) };
}

/** The step in the last bar of a song at which its final chord begins, if the melody arrives there late; else null. */
function splitOfLastBar(score, sung, { quarter, qPerBar, lastBar, finish }) {
  const tonic = new Set(score.keyCtx.chords.filter(ch => ch.rootDeg === 0 && ch.inversion === 0 && !ch.isSeventh).flatMap(ch => [...ch.pcsSet]));
  const at = t => sung.find(note => note.startStep <= t && note.startStep + note.durationSteps > t);
  const given = score.harmonies.at(-1).startStep;
  if (given > lastBar && given < finish) return given;
  const first = at(lastBar);
  if (!first || tonic.has(first.pitch % 12)) return null;
  return (qPerBar === 3 ? [quarter, 2 * quarter] : [2 * quarter]).map(o => lastBar + o).find(t => t < finish && tonic.has((at(t)?.pitch ?? -1) % 12)) ?? null;
}

/** One voice up to a certain note. Beginnings share their notes, so every line is judged only once. */
class Note {
  constructor(up, start, dur, pitch, ct, onRoot, sameRoot, dh) {
    this.up = up; this.i = up ? up.i + 1 : 0; this.start = start; this.dur = dur; this.end = start + dur;
    this.pitch = pitch; this.ct = ct; this.onRoot = onRoot; this.sameRoot = sameRoot; this.dh = dh;
    this.kids = null; this.options = null; this.landings = null; this.track = null; // what was worked out for it
    this.cost = 0; this.sig = 0; this.outline = 0; this.line = 0; // three names: by what matters most for its future, by the last two notes, by all of them
    this.octaves = 0; this.near = 0; this.owed = 0; this.licences = 0; // §25: octave leaps so far, leaps close by, leaps not balanced yet
    this.echo = !up ? 8 : up.pitch !== pitch ? Math.min(8, up.echo + 1) : 0; // §31: notes since the last repeated one
    this.pause = -99; this.earlier = -99; // §17: the bars at which the chain of syncopations was broken last and before that
  }
}

/**
 * Of `score` the given line, the roles and, in songs, the plan of the harmonies count; its other notes only where
 * a voice is florid, for their rhythm. chordCost: what a chord costs beside its neighbours. lowest: nobody sings
 * below the lowest voice. licence: where nothing else is possible the warnings of WAYS_OUT are accepted, as few as possible.
 * given: what the melody of a song has against it by itself, whatever is sung with it (`faultsOfMelody` in rewrite.js).
 * sparing: without the freedoms that the rules grant only as seldom as possible (SPARED in validator.js).
 * slots: under a song too the values come from the species, not from the notes handed in. why: an object that
 * collects how often each rule refused something.
 * rest: { voice, startStep, endStep } where a voice in whole notes, halves or quarters is silent for a while (§18).
 * quotes: for a point of imitation, by voice: the notes with which it enters, exactly as they shall be sung (imitation.js).
 * Until then it is silent, afterwards it goes on freely in the values of species 5. A voice without a quotation sings along
 * from the first bar on, in the species of its own. What a quotation is as a line is not
 * judged, only how it sounds with the others. These settings are stricter about dissonances than the validator: no two voices
 * strike one together, short notes pass by step off the half notes, tied ones resolve by step downwards, and every voice
 * enters in consonance with all that sounds.
 */
export function createWriter(score, { random = generator(1), noise = 2, slots = true, chordCost = null, why = null, lowest = true, licence = false, sparing = false, given = [], rest = null, quotes = null } = {}) {
  const plan = planOf(score, { slots, licence, rest, quotes }), pure = Boolean(quotes);
  const { quarter, half, bar, qPerBar, measures, total, finish, keyCtx, ids, n, voices, spans, events, song, chorale, hasFlorid, last, lastBar } = plan, ranges = score.vocalRanges || VOCAL_RANGES;
  const three = qPerBar === 3, iv = getIntervalLookup(keyCtx), pos = p => diatonicPos(p, keyCtx);
  const isStep = (a, b) => { const d = abs(a - b); return (d === 1 || d === 2) && iv(a, b).genericInterval === 2; };
  const fifth = (a, b) => abs(a - b) % 12 === 7 && iv(Math.min(a, b), Math.max(a, b)).simpleGeneric === 5;
  const dimFifth = (a, b) => abs(a - b) % 12 === 6 && iv(Math.min(a, b), Math.max(a, b)).simpleGeneric === 5;
  /** §27: in minor the line may fall from the third to the raised leading tone if the tonic follows. */
  const toLeadingTone = (a, b) => keyCtx.isMinor && a - b === 4 && mod12(a) === keyCtx.baseScalePcs[2] && mod12(b) === keyCtx.raised7Pc;
  const clash = chromaticPairs(keyCtx), anyClash = clash.some(Boolean);
  let tally = why;
  const reject = rule => { if (tally) tally[rule] = (tally[rule] ?? 0) + 1; };

  // --- one voice by itself -------------------------------------------------------------------------------

  // The line as arrays, newest note first: pitches, chord tones, lengths, beginnings, sizes of the steps between them.
  const q = new Int16Array(HISTORY), c = new Uint8Array(HISTORY), D = new Int32Array(HISTORY), T = new Int32Array(HISTORY);
  const leapAt = new Uint8Array(HISTORY), gen = new Uint8Array(HISTORY);
  const refused = new Map(); // for `follow`: the rule that refused a note, by voice, time and pitch
  let m = 0, left = 0, most = 0; // how many notes are known, and how many at least and at most will follow
  let made = 0; // how many notes were made so far, for the sake of the memory

  const mayRepeat = plan.licence && n >= 3;
  /** The first rule that this line breaks for good with its newest note, or null. */
  function lineFault(voice, note) {
    const { role, isBass, homophonic } = voice;
    m = 0;
    for (let x = note; x && m < HISTORY; x = x.up) { q[m] = x.pitch; c[m] = x.ct ? 1 : 0; D[m] = x.dur; T[m] = x.start; m++; }
    left = voice.rhythm.left(note.end); most = voice.rhythm.most(note.end);
    const start = note.start, isLast = note.end >= finish, quoted = pure && start < voice.ends;
    if (!note.ct) {
      // Foreign notes: never first or last, never where a chord begins, short, and reached by step (or inside a figure of four notes).
      if (m === 1 || isLast || D[0] > half || D[0] > D[1] || role === 'sp1') return 'R06_NCT';
      if (role === 'sp4' && Math.floor(start / bar) !== Math.floor((note.end - 1) / bar)) return 'R06_NCT';
      if (voice.pure && (D[0] > quarter || start % half === 0)) return 'R06_NCT';
    }
    if (m === 1) return null;
    const d0 = q[0] - q[1], x0 = iv(q[1], q[0]);
    if (quoted) { /* its steps and leaps are those of the subject */ } else if (d0 === 0) {
      if (role === 'sp1') {
        // §31: one repeat within ten whole notes; the two halves of a divided bar are none.
        const fills = x => (x.start % bar === 0 || !x.up) && (x.end % bar === 0 || x.end >= finish);
        if (sparing || !fills(note) || !fills(note.up) || (note.up.echo < 8 && !mayRepeat)) return 'Y31';
      } else if (role === 'iso') {
        if (note.dh && ((m > 2 && q[2] === q[1] && note.up.dh) || !chorale)) return 'Y31';
      } else {
        if (!chorale) { if (!mayRepeat || role === 'sp5' || (m > 2 && q[2] === q[0])) return 'R31'; }
        else {
          let j = 1; while (j + 1 < m && q[j + 1] === q[0]) j++;
          if (note.end - T[j] > bar) return 'R31';
        }
      }
    } else if (!isLegalMelodicStepOrLeap(q[1], q[0], keyCtx, true) && !(toLeadingTone(q[1], q[0]) && !isLast)) return 'R27';
    if (voice.pure && !quoted && Math.min(D[0], D[1]) < quarter && !isStep(q[1], q[0])) return 'Y21'; // eighths come and go by step
    if (!quoted && m > 2 && toLeadingTone(q[2], q[1]) && !(d0 === 1 && mod12(q[0]) === keyCtx.root)) return 'R27';
    // §17: halves tied into the penultimate bar resolve into the leading tone.
    if (role === 'sp2' && (plan.free || pure) && T[1] < lastBar - bar && note.up.end > lastBar - bar && mod12(q[0]) !== keyCtx.leadingTonePc) return 'R17';

    // Foreign notes: how they are reached and left (§66, §68, §69).
    const loose = role === 'sp5' && !pure; // its ornamented suspensions and cambiatas are left to the validator
    const x1 = m > 2 ? iv(q[2], q[1]) : null, d1 = m > 2 ? q[1] - q[2] : 0;
    if (!c[0]) {
      if (x0.genericInterval === 3) {
        if (!(m > 2 && !c[1] && c[2] && x1.genericInterval === 2 && D[0] === quarter && D[1] === quarter) && !(loose && D[1] > quarter)) return 'R06_NCT';
      } else if (x0.genericInterval !== 2 || x0.isAugOrDim) return 'R06_NCT';
      else if (!c[1] && !(loose && D[1] > quarter) && sign(d0) !== sign(d1)) return 'R06_NCT';
    }
    if (!c[1] && m > 2) {
      if (c[0]) {
        if (x0.genericInterval !== 2 || x0.isAugOrDim) {
          if (!(loose && x0.genericInterval === 3 && D[1] <= quarter)) return 'R06_NCT';
        } else if (x1.genericInterval === 3) {
          if (sign(d0) === sign(d1) && !loose) return 'R06_NCT';
          if (!loose && m > 3 && sign(q[2] - q[3]) !== sign(d1) && q[0] !== q[3]) return 'R06_NCT';
        } else if (sign(d0) !== sign(d1)) {
          if (!loose && (!c[2] || q[0] !== q[2])) return 'R06_NCT';
          if (D[1] >= half) return 'Y66';
        }
      } else if (x0.genericInterval === 2 && x1.genericInterval === 3) return 'R06_NCT';
    }

    // §26: a wide leap over the barline comes from the other side.
    if (!quoted && m > 2 && start % bar === 0 && x0.genericInterval >= 5 && !isBass && !note.sameRoot && sign(d1) !== -sign(d0)) return 'Y26';

    if (keyCtx.isMinor && !quoted) {
      const pc0 = mod12(q[0]), pc1 = mod12(q[1]);
      if (sparing) { // §35: the raised sixth rises, the natural seventh falls, by step
        if (c[0] && !isLast && ((pc0 === keyCtx.raised6Pc && !(d0 > 0 && d0 <= 2)) || (pc0 === keyCtx.natural7Pc && !(d0 < 0 && d0 >= -2)))) return 'Y35';
        if (c[1] && ((pc1 === keyCtx.raised6Pc && !(d0 > 0 && d0 <= 2)) || (pc1 === keyCtx.natural7Pc && !(d0 < 0 && d0 >= -2)))) return 'Y35';
      }
      if ((pc0 === keyCtx.raised6Pc && pc1 === keyCtx.natural7Pc) || (pc0 === keyCtx.natural7Pc && pc1 === keyCtx.raised6Pc)) return 'Y35'; // §34
      if (m > 2 && (clash[pc0] & (1 << mod12(q[2]))) && note.dh + note.up.dh <= 1) return 'Y35';
    }

    // §25, §27: leaps.
    const known = Math.min(m - 1, HISTORY - 1); // number of known steps, newest first: from q[j + 1] to q[j]
    let x = note;
    for (let j = 0; j < known; j++) {
      gen[j] = iv(q[j + 1], q[j]).genericInterval;
      leapAt[j] = gen[j] >= 3 && !(homophonic && isBass && x.dh && x.onRoot && x.up.onRoot) ? 1 : 0;
      x = x.up;
    }
    const thirdsPair = role === 'sp1' || role === 'sp4' || role === 'sp5';
    if (quoted) { if (note.end >= voice.ends) for (let j = 0; j < known; j++) if (gen[j] >= 5 && balance(voice, note, j, j + 1, gen[j]) < 0) voice.lost.add(note.i - j); return null; }
    const isLost = j => pure && voice.lost.has(note.i - j); // a leap of the subject that nothing can balance any more
    if (abs(d0) === 12 && note.octaves > 1) return 'Y25_LARGE';
    if (gen[0] >= 3 && known > 1 && gen[1] >= 3) {
      if (sign(d0) === sign(d1)) {
        if (!(thirdsPair && gen[0] === 3 && gen[1] === 3)) return 'R25_SPAN';
        if (known > 2 && gen[2] >= 3 && sign(q[2] - q[3]) === sign(d0)) return 'Y25_SERIES';
      } else if (gen[0] >= 6 && gen[1] >= 6) return 'Y25_SIXTHS';
    }
    if (gen[0] >= 6 && (role === 'sp2' || role === 'sp3') && known > 2 && gen[1] < 6 && (gen[2] >= 6 || (known > 3 && gen[3] >= 6))) return 'Y25_LARGE';
    const short = j => role === 'sp5' ? D[j] <= quarter : D[j] === quarter;
    if (role !== 'sp4') {
      if (gen[0] >= 6 && known > 1 && sign(d1) !== -sign(d0)
        && !(known > 2 && gen[1] === 2 && short(2) && q[3] === q[1] && (known < 4 || sign(q[3] - q[4]) === -sign(d0)))) return 'R25_PREP';
      if (gen[0] >= 6 && known === 1 && isLast) return 'R25_PREP';
      if (known > 1 && gen[1] >= 6 && sign(d0) !== -sign(d1) && !(gen[0] === 2 && short(0))) return 'R25_RES';
      if (known > 2 && gen[2] >= 6) {
        const leap = sign(q[2] - q[3]);
        if (sign(d1) !== -leap && q[0] !== q[2]) return 'R25_RES';
      }
      if (known > 3 && gen[3] >= 6 && sign(q[2] - q[3]) !== -sign(q[3] - q[4]) && sign(d0) !== -sign(q[3] - q[4])) return 'R25_RES';
    }
    const strict = role === 'sp2' || role === 'sp3';
    if (leapAt[0]) {
      let run = 0, thirds = 0, near = 0;
      while (run < known && leapAt[run]) { if (gen[run] === 3) thirds++; run++; }
      const most = role === 'sp5' ? 3 : 2;
      if (run > most && run - Math.min(thirds, role === 'sp1' || role === 'sp4' ? 2 : 1) > most) return 'Y25_SERIES';
      for (let j = 0; j < Math.min(9, known); j++) near += leapAt[j];
      if (near > (strict ? 6 : 8)) return 'Y25_DENSITY';
      for (let j = 9; j < Math.min(14, known); j++) near += leapAt[j];
      if (known >= 14 && near > (strict ? 8 : 10)) return 'Y25_DENSITY';
    }
    for (let j = 0; j < known; j++) {
      if (isLost(j)) continue;
      if (gen[j] >= 6) { if (balance(voice, note, j, j + 1, gen[j]) < 0) return 'R25_COMP'; }
      else if (thirdsPair && gen[j] === 3 && gen[j + 1] === 3 && j + 1 < known && sign(q[j] - q[j + 1]) === sign(q[j + 1] - q[j + 2])
        && balance(voice, note, j, j + 2, 5) < 0) return 'Y25_SERIES';
    }

    for (const size of [3, 4]) {
      if (m > size && tritone(1, size)) return 'R28';
      if (isLast && m >= size && tritone(0, size)) return 'R28';
      for (let j = 2; j + size <= m && Math.floor(T[j] / bar) === Math.floor(start / bar); j++) if (q[j] === q[0] && tritone(j, size, true)) return 'R28';
    }
    if (motif(note, 3) || motif(note, 4)) return 'Y32_REPEAT';
    if (m > 3 && q[0] === q[2] && q[1] === q[3] && q[0] !== q[1] && D[3] === D[1]
      && (role === 'sp1' || role === 'sp4' || role === 'sp2' || (role === 'sp5' && D[2] === D[3]))
      && !(homophonic && isBass && note.onRoot && note.up.onRoot && note.up.up.onRoot && note.up.up.up.onRoot && note.dh && note.up.dh && note.up.up.dh)) return 'R32_REPEAT';
    if (m > 4 && !homophonic) {
      let lo = q[0], hi = q[0];
      for (let j = 1; j < 5; j++) { if (q[j] < lo) lo = q[j]; if (q[j] > hi) hi = q[j]; }
      if (hi - lo <= 2 && !(role === 'iso' && note.end - T[4] < 2 * bar)) return 'R32_STAGNATION';
    }
    return null;
  }

  /** §25.2-4: 1 when the leap from q[from] to q[land] is balanced, 0 while it still can be, -1 when it is too late. */
  function balance(voice, note, land, from, size) {
    const posFrom = pos(q[from]), posLand = pos(q[land]), span = abs(posLand - posFrom);
    if (span < 4) return 1;
    const dir = sign(q[land] - q[from]), window = size <= 5 ? 8 : size === 6 ? 10 : 14, least = Math.max(2, span - (span <= 5 ? 2 : 3));
    const back = span >= 7 ? span - 2 : span - 1, lo = Math.min(posFrom, posLand), hi = Math.max(posFrom, posLand);
    let seen = 0, visited = 0, best = 0, step = false, broken = false, w = 1;
    for (let j = land - 1; j >= 0 && w <= window; j--, w++) {
      const p = pos(q[j]), move = sign(q[j] - q[j + 1]);
      const neighbour = w === 1 && D[j] === quarter && abs(p - posLand) === 1 && (j === 0 || q[j - 1] === q[land]);
      if (!neighbour && (p - posLand) * dir > 0) { broken = true; break; }
      if (move === -dir) {
        if (gen[j] === 2) step = true;
        if (p >= lo && p <= hi && p !== posLand && !(seen & (1 << (p - lo)))) { seen |= 1 << (p - lo); visited++; }
        best = Math.max(best, (posLand - p) * dir);
      }
      if (visited >= least && best >= back && step) return 1;
    }
    const room = broken ? 0 : Math.max(0, Math.min(window - w + 1, most)); // notes that can still balance it
    const reach = (places, way) => room >= Math.max(places - visited, best >= way ? 0 : 1, step ? 0 : 1);
    if (reach(least, back)) return 0;
    // Near the end and in species 4 the way to the leap may balance it.
    const mayCount = voice.role === 'sp4' || land + left <= 1 || (span >= 5 && from + left <= 8 && reach(2, 4));
    return mayCount && prepared(note, from, dir, window, least, back, lo, hi) ? 0 : -1;
  }

  /** §25 (exceptions): whether the way to the leap from q[from] already filled the space it opens. */
  function prepared(note, from, dir, window, least, back, lo, hi) {
    let next = note;
    for (let j = 0; j < from; j++) next = next.up;
    const start = pos(next.pitch);
    let seen = 0, visited = 0, best = 0, step = false;
    for (let x = next.up, k = 1; x && k <= window; next = x, x = x.up, k++) {
      const p = pos(x.pitch), side = (p - start) * dir;
      if (side < -1 || (side < 0 && k > 1)) break;
      if (sign(next.pitch - x.pitch) !== -dir) continue;
      if (iv(x.pitch, next.pitch).genericInterval === 2) step = true;
      if (p >= lo && p <= hi && p !== start && !(seen & (1 << (p - lo)))) { seen |= 1 << (p - lo); visited++; }
      best = Math.max(best, side);
    }
    return visited >= least && best >= back && step;
  }

  /** §32Ab, §32Ac: whether the group of `size` notes that ends here is heard for the third time, at once or on the same beat. */
  function motif(note, size) {
    if (note.i < 2 * size) return false;
    const line = [];
    for (let x = note; x; x = x.up) line.push(x); // newest first
    let same = 3 * size <= line.length;
    for (let j = 0; j < 2 * size && same; j++) same = line[j].pitch === line[j + size].pitch && (j % size === 0 || line[j].dur === line[j + size].dur);
    if (same) return true;
    const beat = line[size - 1].start % bar;
    let count = 0, free = line.length; // counted from the beginning, groups that overlap only once
    for (let j = line.length - size; j >= 0; j--) {
      if (j + size > free || line[j + size - 1].start % bar !== beat) continue;
      let equal = true;
      for (let i = 0; i < size && equal; i++) equal = line[j + i].pitch === line[i].pitch;
      if (equal) { count++; free = j; }
    }
    return count === 3 && free === 0;
  }

  /** §28: whether `size` notes ending at q[end] outline a tritone that stays unresolved; `repeated`: its last tone returns in the bar. */
  function tritone(end, size, repeated = false) {
    const lastP = q[end], firstP = q[end + size - 1];
    if (abs(lastP - firstP) !== 6) return false;
    const dir = sign(lastP - firstP);
    let mono = true, inside = true;
    for (let j = end; j < end + size - 1; j++) if (sign(q[j] - q[j + 1]) !== dir) mono = false;
    for (let j = end + 1; j < end + size - 1; j++) if (q[j] <= Math.min(firstP, lastP) || q[j] >= Math.max(firstP, lastP)) inside = false;
    if (!mono && !inside) return false;
    const hasBefore = m > end + size, before = hasBefore ? q[end + size] : 0, hasAfter = end > 0, after = hasAfter ? q[end - 1] : 0;
    const sameBefore = hasBefore && sign(firstP - before) === dir && isStep(before, firstP);
    const sameAfter = hasAfter && sign(after - lastP) === dir && isStep(lastP, after);
    const resolved = hasBefore && hasAfter && expectedTritoneResolutionPcs(mod12(firstP), keyCtx).includes(mod12(before)) && abs(firstP - before) <= 2
      && expectedTritoneResolutionPcs(mod12(lastP), keyCtx).includes(mod12(after)) && abs(after - lastP) <= 2;
    if (!sameBefore && !sameAfter) return !repeated && !(hasBefore && hasAfter && sign(firstP - before) === -dir && sign(after - lastP) === -dir && resolved);
    const again = repeated || (hasAfter && after === lastP && Math.floor(T[end - 1] / bar) === Math.floor(T[end] / bar));
    return (D[end] > D[end + 1] || again) && !resolved;
  }

  /** What the newest note costs the ear, and how much the line still owes. */
  function lineCost(voice, note) {
    const { range } = voice, p = note.pitch;
    let cost = 0;
    if (p <= range.min + 1 || p >= range.max - 1) cost += 28;
    else cost += Math.max(0, range.lowMax - 2 - p, p - range.midMax - 2) * 1.2;
    if (!note.up) return cost + abs(p - (range.min + range.max) / 2) * 0.5;
    const g = gen[0];
    cost += g === 1 ? 8 : g === 2 ? 0 : g === 3 ? 4 : g === 4 ? 7 : g === 5 ? 12 : g === 6 ? 22 : 26;
    if (g >= 3 && m > 2 && gen[1] >= 3) cost += 7;
    let owed = 0, near = 0;
    const known = Math.min(m - 1, HISTORY - 1);
    for (let j = 0; j < Math.min(8, known); j++) near += leapAt[j];
    for (let j = 0; j < known; j++) if (gen[j] >= 5 && balance(voice, note, j, j + 1, gen[j]) === 0) owed++;
    cost += Math.max(0, near - 4) * 3 + owed * 2;
    if (note.pause === Math.floor(note.end / bar) && voice.role === 'sp4') cost += 8;
    note.owed = owed; note.near = near;
    return cost;
  }

  /** What it costs that the line (q) turns on the spot instead of going somewhere. */
  function circling() {
    let lo = q[0], hi = q[0], cost = 0;
    for (let j = 1; j < Math.min(m, 7); j++) { if (q[j] < lo) lo = q[j]; if (q[j] > hi) hi = q[j]; if (q[j] === q[0]) cost += j === 2 ? 2.5 : 1.5; }
    return cost + (m > 6 ? Math.max(0, 7 - (hi - lo)) * 1.2 : 0);
  }

  function extend(voice, up, start, dur, pitch, ct, onRoot, sameRoot, dh) {
    const kids = up ? up.kids ??= new Map() : voice.roots;
    const key = pitch + 128 * ((ct ? 1 : 0) + (onRoot ? 2 : 0) + (sameRoot ? 4 : 0) + 8 * dh) + 4096 * dur + (up ? 0 : 1048576 * start);
    let note = kids.get(key);
    if (note !== undefined) return note;
    note = new Note(up, start, dur, pitch, ct, onRoot, sameRoot, dh);
    note.octaves = (up?.octaves ?? 0) + (up && abs(pitch - up.pitch) === 12 ? 1 : 0);
    made++;
    const breaks = voice.role === 'sp4' && note.end % bar === 0 && note.end < lastBar; // a barline that species 4 reaches without a tied note
    if (breaks) { note.pause = note.end / bar; note.earlier = up?.pause ?? -99; } else if (up) { note.pause = up.pause; note.earlier = up.earlier; }
    const fault = lineFault(voice, note);
    if (fault) {
      reject(fault);
      if (why) refused.set(`${voice.id}/${start}/${pitch}`, fault);
      kids.set(key, null);
      return null;
    }
    note.cost = lineCost(voice, note);
    if (voice.pure && start >= voice.ends && start < lastBar) note.cost += VALUE_COST[dur * 2 / quarter] ?? 0;
    if (voice.pure && start >= voice.ends) note.cost += circling();
    if (pure && pitch % 12 === keyCtx.root && start < lastBar - half && note.end > lastBar - half && note.end < lastBar) note.cost -= CLAUSE; // may become the suspension of the close
    if (voice.pure && dur === bar && start % bar === 0 && start >= voice.ends && start < lastBar) note.cost += WHOLE_COST;
    note.licences = up?.licences ?? 0;
    if (plan.licence) {
      const again = up && up.pitch === pitch && !chorale && (voice.role !== 'sp1' || up.echo < 8);
      const divided = voice.rhythm.divides && start % bar === 0 && start >= plan.pickup && start < lastBar && dur < bar;
      if (again || divided || (voice.role === 'sp4' && breaks && note.pause - note.earlier < 10)) { note.licences++; note.cost += LICENCE; }
    }
    // Lines that agree in this have the same future: the last three notes, leaps on the way out of the windows, open leaps.
    let sig = pitch * 32 + (dur / quarter);
    sig = (sig * 131 + (up ? up.pitch : 0)) | 0;
    sig = (sig * 131 + (up?.up ? up.up.pitch : 0)) | 0;
    sig = (sig * 131 + (ct ? 1 : 0) + (up?.ct ? 2 : 0) + Math.min(3, Math.max(0, note.near - 4)) * 4 + (note.octaves ? 16 : 0)) | 0;
    if (voice.role === 'sp4') { const now = Math.floor(note.end / bar); sig = (sig * 131 + Math.min(10, now - note.pause) + (plan.licence ? 11 * Math.min(10, now - note.earlier) : 0)) | 0; }
    if (voice.role === 'sp1') sig = (sig * 131 + note.echo) | 0;
    if (note.owed) for (let j = 0; j < Math.min(m - 1, HISTORY - 1); j++) if (gen[j] >= 6 && balance(voice, note, j, j + 1, gen[j]) === 0) sig = (sig * 131 + j * 32 + q[j]) | 0;
    note.sig = sig; note.line = Math.imul((up?.line ?? 7) ^ sig, 0x01000193) + start | 0;
    note.outline = ((pitch * 32 + (dur / quarter)) * 131 + (up ? up.pitch : 0)) * 32 + (ct ? 1 : 0) + (up?.ct ? 2 : 0) + (voice.role === 'sp4' ? 4 * Math.min(7, Math.max(0, Math.floor(note.end / bar) - note.pause - 3)) : 0);
    kids.set(key, note);
    return note;
  }

  // --- what sounds together ------------------------------------------------------------------------------

  // The moment under construction, by voice: pitch now and before, struck now, chord tone, held into a dissonance, beginning and end of the note.
  const P = new Int16Array(5), Q = new Int16Array(5), O = new Uint8Array(5), C = new Uint8Array(5), S = new Uint8Array(5), B = new Int32Array(5), E = new Int32Array(5);
  const chosen = new Array(5).fill(null);
  let ev = null, state = null, chord = null, harmony = null, opens = false, before = null, v7 = false;
  // Of the given melody: whether its foreign tone is no suspension (2: a plain passing or neighbour note), and how its suspension resolves.
  const G = new Uint8Array(5), R = new Int16Array(5);
  let crew = -1, whole = true; // the voices that take part, as bits: all of them, or only some for the chart of the ways ahead
  /**
   * What a voice owes for something that was let through (BITS each): how its next note has to be reached. By step;
   * by step in the same direction; by a third; as the resolution of a suspension; by a step down; by a step up.
   * Two voices that owe a step up or down (both bits) have to part.
   */
  const STEP = 1, ONWARD = 2, THIRD = 4, FALL = 8, DROP = 16, LIFT = 32, PART = DROP | LIFT, BITS = 6, DUTY = 63;
  let duties = 0;
  const owe = (v, duty) => { if (!voices[v].given) duties |= duty << (BITS * v); };
  const owes = (list, v) => (list >> (BITS * v)) & DUTY;
  // Whether a given voice reaches and leaves its note by step: a foreign tone can then only be passing or a neighbour.
  for (const e of events) e.stepwise = voices.map((_, v) => Boolean(e.prior[v] && e.after[v] && isStep(e.prior[v], e.given[v]) && isStep(e.given[v], e.after[v])));
  /** Whether p is a way on from this note that pays what the voice owes. */
  function pays(note, p, dur, duty) {
    const d = p - note.pitch;
    if (duty & (STEP | ONWARD) && !isStep(note.pitch, p)) return false;
    if (duty & ONWARD && (d > 0) !== (note.pitch > note.up.pitch)) return false;
    if (duty & THIRD && iv(note.pitch, p).genericInterval !== 3) return false;
    if (duty & FALL && (dur > quarter || pure) && !falls(note.pitch, p)) return false; // a short note may be an ornament (§64)
    return !(duty & PART) || (d !== 0 && abs(d) <= 2 && Boolean(duty & (d > 0 ? LIFT : DROP)));
  }

  const has = (ch, p) => ch.pcsSet.has(p % 12) || (ch.seventhPc != null && ch.seventhPc === p % 12);
  const current = v => O[v] || !state ? chosen[v] : state.notes[v];
  const steppedInto = v => { const from = voices[v].given ? ev.prior[v] : current(v)?.up?.pitch ?? 0; return from !== 0 && from !== P[v] && abs(P[v] - from) <= 2; };
  /** A short note off the beat, reached by step; where the next note is not known yet, it is trusted to leave by step. */
  const passes = v => O[v] && ev.offset !== 0 && E[v] - B[v] <= (three ? quarter : half) && Q[v] && isStep(Q[v], P[v])
    && (!voices[v].given || (ev.after[v] && isStep(P[v], ev.after[v])));
  /** Whether a held note may be the prepared dissonance of a strong beat. */
  const suspends = v => !O[v] && (ev.offset === 0 || (qPerBar === 4 && ev.offset === half)) && E[v] - ev.t <= half
    && E[v] < ev.t - ev.offset + bar && ev.t - B[v] >= E[v] - ev.t
    && (!voices[v].given || !ev.after[v] || falls(P[v], ev.after[v]) || abs(ev.after[v] - P[v]) <= 4);
  /** A step down, or the leading tone up into the tonic; in a point of imitation only the step down. */
  const falls = (p, next) => p > next ? isStep(p, next) : !pure && next - p === 1 && p % 12 === keyCtx.leadingTonePc;
  const joins = v => { for (let w = 0; w < n; w++) if (w !== v && P[w] && !O[w] && P[w] % 12 === P[v] % 12 && E[w] >= E[v]) return true; return false; };
  const lightQuarter = () => qPerBar === 4 ? ev.offset % half !== 0 : ev.offset !== 0;
  /** The second foreign note of a double neighbour or cambiata, and the foreign notes of a florid line: judged by the validator. */
  const inFigure = v => !C[v] && (voices[v].melody ? !S[v] && G[v] !== 2 : voices[v].florid || (O[v] && state?.notes[v] && !state.notes[v].ct && abs(P[v] - Q[v]) > 2));
  /** Whether such a figure may begin with this foreign note. */
  const opensFigure = v => !C[v] && passes(v) && !voices[v].given && E[v] - B[v] === quarter && state.notes[v].ct;

  /** §61–§67 by the sounding intervals alone: two notes that rub, at least one of them struck now. */
  function rubFault(u, l) {
    if (pure) {
      if (voices[u].pure && voices[l].pure) return pureFault(u, l);
      if ((O[u] && !chosen[u]?.up) || (O[l] && !chosen[l]?.up)) return 'R48';
    }
    if (chord.isSeventh || inFigure(u) || inFigure(l)) return null;
    let least = -1; // what the two owe whichever way out they take
    const way = (du, dl) => { const both = du | (dl << BITS); least = least < 0 ? both : least & both; };
    if (O[u] && O[l]) {
      const a = passes(u), b = passes(l);
      if (a && b && (P[u] - Q[u]) * (P[l] - Q[l]) < 0) way(STEP, STEP);
      if (a && joins(l)) way(STEP, 0);
      if (b && joins(u)) way(0, STEP);
      if (lightQuarter() && E[u] - B[u] <= quarter && E[l] - B[l] <= quarter) {
        for (let w = 0; w < n; w++) {
          if (w === u || w === l || !P[w] || O[w]) continue;
          const uRubs = harsh(u, w), lRubs = harsh(l, w);
          if ((!uRubs || a) && (!lRubs || b)) way(uRubs ? STEP : 0, lRubs ? STEP : 0);
        }
      }
      if (opensFigure(u)) way(THIRD, 0);
      if (opensFigure(l)) way(0, THIRD);
    } else {
      const first = O[u] === 1, moving = first ? u : l, held = first ? l : u, only = duty => first ? way(duty, 0) : way(0, duty);
      if (passes(moving)) only(STEP);
      if (opensFigure(moving)) only(THIRD);
      if (suspends(held)) { if (first) way(0, FALL); else way(FALL, 0); }
    }
    if (least < 0) return 'Y61';
    if (!voices[u].florid) owe(u, least & DUTY); else owe(u, least & STEP);
    if (!voices[l].florid) owe(l, least >> BITS); else owe(l, (least >> BITS) & STEP);
    return null;
  }
  /** The same for a point of imitation: one voice holds while the other one passes, or the held one resolves. */
  function pureFault(u, l) {
    if (O[u] && O[l]) return 'ZUSAMMEN';
    const moving = O[u] ? u : l, held = O[u] ? l : u;
    if (!chosen[moving]?.up) return 'R48';
    if (passes(moving) && ev.offset % half !== 0 && E[moving] - B[moving] <= quarter) { owe(moving, STEP); return null; }
    if (!suspends(held)) return 'Y61';
    owe(held, FALL);
    return null;
  }
  /** Whether the given voice only passes here: by what is known of the melody, or between two steps. */
  const stepping = v => ev.stepwise[v] || (G[v] !== 0 && (plain(v) || !labelled(v)));
  const labelled = v => harmony.sings?.known.has(B[v]) ?? false;
  const plain = v => G[v] === 2 || (labelled(v) && ['passing', 'neighbor'].includes(harmony.sings.known.get(B[v]).type));
  const harsh = (v, w) => { const semi = abs(P[v] - P[w]) % 12; return isSecond(semi) || semi === 6; };

  /** §37–§53: two voices u above l on their way from the last moment to this one. */
  function pairFault(u, l) {
    const pu = P[u], pl = P[l], ou = O[u], ol = O[l], qu = Q[u], ql = Q[l], adjacent = l === u + 1, outer = u === 0 && l === n - 1, onBar = ev.offset === 0;
    if (pl > pu) {
      if (lowest && l === n - 1) return 'R50_BASS';
      if (!adjacent || n === 2 || ((n < 5 || sparing) && (ev.bar === 0 || ev.bar === last))) { if (ou || ol || (hasFlorid && onBar)) return 'R50'; }
      else if (qu && ql && ql <= qu && pu !== qu && pl !== ql && (pu > qu) === (pl > ql) && abs(pu - qu) > 2 && abs(pl - ql) > 2) return 'Y50';
    }
    if (pu === pl && (ou || ol || onBar)) {
      if (onBar && ev.bar !== 0 && ev.bar !== last && (sparing || !(adjacent && !outer && (n >= 5 || (n === 4 && l === n - 1))))) return 'Y53';
      if (qu && ql && qu !== ql) {
        const du = pu - qu, dl = pl - ql;
        if (du && dl && (du > 0) === (dl > 0)) { if (!(ev.bar === last && onBar && abs(qu >= ql ? du : dl) <= 2)) return 'Y53'; }
        else if ((!du || !dl) && abs(qu - ql) <= (sparing ? 2 : 1)) return 'Y53';
      }
    }
    const semi = abs(pu - pl) % 12, second = isSecond(semi), dominant = v7 && (semi === 10 || semi === 2);
    if ((semi === 1 || semi === 11) && !v7 && (begins(u) || begins(l))) return 'R48';
    if (pu === pl && ((ou && inNeighbour(u)) || (ol && inNeighbour(l)))) return 'R68';
    if ((ou || ol || opens) && second && C[u] && C[l] && !dominant) return 'R67_CHORD';
    if (!ou && !ol) return null;
    if (second) { const fault = rubFault(u, l); if (fault) return fault; }
    const free = !C[u] && !C[l] && !S[u] && !S[l] && (!voices[u].given || G[u]) && (!voices[l].given || G[l]), contrary = qu && ql && (pu - qu) * (pl - ql) < 0;
    if (free) {
      if (second && !dominant && qu && ql && !contrary) return 'R67_CHORD';
      if (semi === 6 && !(ou && ol && contrary)) return 'R67_CHORD';
      if (semi === 0) {
        const weak = qPerBar === 4 ? ev.offset % half !== 0 : ev.offset !== 0;
        if (!(weak && pu !== pl && ou && ol && contrary)) return 'R52_NCT';
        if (goesOn(u) < 0 || goesOn(l) < 0) return 'R52_NCT';
        owe(u, ONWARD); owe(l, ONWARD);
      }
    }
    if (!qu || !ql || (pu === qu && pl === ql)) return null;
    const du = pu - qu, dl = pl - ql, similar = du !== 0 && dl !== 0 && (du > 0) === (dl > 0);
    if (ou && ol && similar) {
      const normal = qu >= ql && pu >= pl, crossed = ql > qu && pl > pu;
      if (normal || crossed) {
        const hiBefore = normal ? qu : ql, loBefore = normal ? ql : qu, hi = normal ? pu : pl, lo = normal ? pl : pu;
        const past = lo > hiBefore || hi < loBefore, touch = !past && (lo === hiBefore || hi === loBefore);
        if ((past || (touch && !(n >= 4 && adjacent))) && !(n >= 5 && adjacent)) return 'Y50';
      }
      if (second && !dominant && (abs(pu - pl) <= 2 || outer)) return 'Y46';
    }
    const wasSecond = abs(qu - ql) === 1 || abs(qu - ql) === 2;
    if (wasSecond && (abs(pu - pl) === 1 || abs(pu - pl) === 2)) return 'Y46';
    if (outer && wide7(qu, ql) && wide7(pu, pl)) return 'Y46';
    const eighth = semi === 0, isFifth = semi === 7 && fifth(pu, pl);
    if (!eighth && !isFifth) return n === 2 && fifth(qu, ql) && dimFifth(pu, pl) ? 'R42' : null;
    if (eighth ? abs(qu - ql) % 12 === 0 : fifth(qu, ql) || dimFifth(qu, ql)) return 'R42';
    if (similar && pu !== pl) {
      if (outer && opens && !(eighth && ev.bar === last && onBar && abs(du) <= 2)) return 'R44';
      if (sparing && !outer && abs(du) > 2 && abs(dl) > 2 && !(before && (before.pcsSet.has(pu % 12) || before.pcsSet.has(pl % 12)))) return 'Y44'; // §45B
    }
    return apart(u, l, eighth) ? 'R43' : null;
  }
  /** §66: whether the foreign note struck now passes on in one direction: -1 no, 0 if its next note does so, 1 yes. */
  const goesOn = v => !Q[v] || !isStep(Q[v], P[v]) ? -1 : !voices[v].given ? 0 : ev.stepwise[v] && (P[v] > Q[v]) === (ev.after[v] > P[v]) ? 1 : -1;
  /** Whether a voice other than the cantus strikes its first note now. */
  const begins = v => O[v] === 1 && (voices[v].given ? voices[v].melody && !Q[v] && B[v] === voices[v].notes[0].startStep : chosen[v]?.up === null);
  /** §68: whether the note before this one belongs to a double neighbour. */
  const inNeighbour = v => {
    const back = chosen[v]?.up, first = back?.up;
    if (voices[v].given || !back || !first || back.ct) return false;
    if (!C[v]) return abs(P[v] - back.pitch) > 2 && (P[v] > back.pitch) !== (back.pitch > first.pitch);
    return Boolean(first.up) && !first.ct && abs(back.pitch - first.pitch) > 2 && first.up.pitch === P[v];
  };
  const wide7 = (a, b) => { const x = abs(a - b), y = x % 12; return y === 10 || y === 11 || (x >= 13 && (y === 1 || y === 2)); };

  /** §43: the same perfect interval less than a bar before, with something else in between. */
  function apart(u, l, eighth) {
    const pu = P[u], pl = P[l], t = ev.t;
    let au = Q[u], al = Q[l], from = state;
    const begin = () => { while (from.up && from.up.P[u] === au && from.up.P[l] === al) from = from.up; }; // back to where (au, al) began
    begin();
    let next = events[from.k].t; // where the interval after the one looked at begins
    for (from = from.up; from; from = from.up) {
      au = from.P[u]; al = from.P[l];
      if (!au || !al) return false;
      begin();
      if (t - next >= bar) return false;
      const at = events[from.k];
      if ((eighth ? abs(au - al) % 12 === 0 : fifth(au, al)) && !(au === pu && al === pl) && harmony.index - from.harmony.index <= 1) {
        const nu = pu - au, nl = pl - al, contrary = nu !== 0 && nl !== 0 && (nu > 0) !== (nl > 0);
        if (ev.offset === 0) {
          if (!(ev.bar === last && contrary)) return true;
        } else if (!(n >= 5 || at.offset !== ev.offset || (contrary && !(O[u] && O[l]))
          || !C[u] || !C[l] || !((from.tones >> u) & (from.tones >> l) & 1)
          || (at.offset !== 0 && ((struck(from, u) && !struck(from, l) && !O[u] && O[l]) || (!struck(from, u) && struck(from, l) && O[u] && !O[l]))))) {
          // Only tones that merely pass through do no harm. Whether they do may depend on the next note.
          const kinds = [through(u), through(l), wentThrough(u, from, at), wentThrough(l, from, at)];
          if (!kinds.includes(1)) {
            const open = kinds.flatMap((kind, i) => kind === 0 ? [i % 2 ? l : u] : []);
            if (!open.length) return true;
            if (open.every(v => v === open[0])) owe(open[0], ONWARD);
          }
        }
      }
      next = at.t;
    }
    return false;
  }
  const struck = (s, v) => (s.on >> v) & 1;
  /** §43B: whether the note struck now is a short one off the beat within a line of steps: 1 yes, 0 if it goes on like that, -1 no. */
  const through = v => {
    if (!O[v] || ev.offset === 0 || E[v] - B[v] > quarter || !Q[v] || !isStep(Q[v], P[v])) return -1;
    if (!voices[v].given) return 0;
    return ev.after[v] && isStep(P[v], ev.after[v]) && (P[v] > Q[v]) === (ev.after[v] > P[v]) ? 1 : -1;
  };
  /** The same for the note that began at that earlier moment. */
  function wentThrough(v, s, at) {
    if (at.offset === 0 || !struck(s, v)) return -1;
    if (voices[v].given) {
      const before = at.before[v], p = at.given[v], after = at.after[v];
      return at.end[v] - at.begin[v] <= quarter && before && after && isStep(before, p) && isStep(p, after) && (p > before) === (after > p) ? 1 : -1;
    }
    const x = s.notes[v];
    if (!x.up || x.dur > quarter || !isStep(x.up.pitch, x.pitch)) return -1;
    let y = current(v);
    while (y && y.up !== x) y = y.up;
    if (!y) return 0;
    return isStep(x.pitch, y.pitch) && (x.pitch > x.up.pitch) === (y.pitch > x.pitch) ? 1 : -1;
  }

  /** §6–§8, §52–§58, §64, §65: everything that sounds now, all voices together. */
  function chordFault() {
    let bass = -1, sounding = 0;
    for (let v = 0; v < n; v++) if (P[v]) { sounding++; if (bass < 0 || P[v] <= P[bass]) bass = v; }
    if (sounding < 2) return null;
    if (pure && whole && sounding === n && ev.offset === 0 && ev.bar !== last && allWhole()) return 'Y21';
    const lasting = lastingFault(); if (lasting) return lasting;
    if (!whole && bass !== n - 1) bass = -1; // the lowest tone is not known
    const low = bass < 0 ? 0 : P[bass], onBar = ev.offset === 0;
    if (bass >= 0) for (let v = 0; v < n; v++) {
      if (!P[v] || v === bass) continue;
      const semi = (P[v] - low) % 12;
      if (!(O[v] || O[bass] || opens)) continue;
      if (semi === 0 && !C[v] && !C[bass] && !S[v] && !S[bass] && (!voices[v].given || G[v]) && (!voices[bass].given || G[bass])) return 'R52_NCT';
      if (semi === 6 && C[v] && C[bass]) return 'R55';
      if (semi === 5 && !S[v] && !S[bass] && !v7) {
        // §54: a fourth above the bass only in passing: the bass goes by steps, or the upper note is a foreign one.
        if (onBar) return 'R54';
        if (C[v]) {
          if (voices[bass].given ? !stepping(bass) : !steppedInto(bass)) return 'R54';
          owe(bass, STEP);
        }
        if (!C[v] && !C[bass] && (!voices[v].given || G[v]) && (!voices[bass].given || G[bass]) && !(O[v] && O[bass] && Q[v] && Q[bass] && (P[v] - Q[v]) * (low - Q[bass]) < 0)) return 'R67_CHORD';
      }
      if ((semi === 5 || semi === 6) && (O[v] || O[bass])) { const fault = v < bass ? rubFault(v, bass) : rubFault(bass, v); if (fault) return fault; }
    }
    // A tritone between upper voices rubs unless both agree with the bass.
    const agrees = v => { const semi = (P[v] - low) % 12; return !isSecond(semi) && semi !== 5 && semi !== 6; };
    if (bass >= 0) for (let u = 0; u < n; u++) for (let l = u + 1; l < n; l++) {
      if (u === bass || l === bass || !P[u] || !P[l] || !(O[u] || O[l]) || abs(P[u] - P[l]) % 12 !== 6 || (agrees(u) && agrees(l))) continue;
      const fault = rubFault(u, l); if (fault) return fault;
    }
    if (keyCtx.isAncient && !chord.isMusicaFicta) {
      for (let u = 0; u < n; u++) for (let l = u + 1; l < n; l++) if (P[u] && P[l] && C[u] && C[l] && (O[u] || O[l] || opens) && abs(P[u] - P[l]) % 12 === 6) return 'R55';
    } else if (chord.quality === 'dim' || chord.isSeventh) {
      // §52: a doubled tone of the tritone is allowed only where both holders can part by step.
      for (let u = 0; u < n; u++) {
        if (!P[u] || !C[u]) continue;
        let twin = -1, more = false, tritoneSounds = false;
        for (let l = 0; l < n; l++) {
          if (l === u || !P[l] || !C[l]) continue;
          const semi = abs(P[u] - P[l]) % 12;
          if (semi === 0) { if (twin >= 0) more = true; twin = l; }
          if (semi === 6) tritoneSounds = true;
        }
        if (twin > u && tritoneSounds && (more || !partFrom(u, twin))) return 'Y52';
      }
    }
    // Suspensions: nothing doubles them, nothing sounds their resolution too close (§52, §65).
    for (let v = 0; v < n; v++) {
      if (!S[v] || (voices[v].given && !R[v])) continue;
      const p = P[v], ways = R[v] ? [R[v]] : resolutions(p, E[v] >= harmony.end);
      if (!ways.length) return 'R06_SUS';
      for (let w = 0; w < n; w++) if (w !== v && P[w] && (opens || O[w]) && P[w] % 12 === p % 12) return 'R52_SUS';
      const open = ways.filter(res => !resolutionSounds(v, p, res, bass));
      if (!open.length || !voices[v].florid && !mayGo(v, (open.some(res => res < p) ? DROP : 0) | (open.some(res => res > p) ? LIFT : 0))) return 'R65';
    }
    if (whole && sounding >= 3) { const fault = crowdFault(bass); if (fault) return fault; }
    if (!opens) return null;
    if (!whole && bass >= 0 && C[bass] && low % 12 !== chord.bassPc) return 'R08';
    // §58: the chord is complete enough where it begins; its lowest tone is the one it is named after.
    let pcs = 0, tones = 0, lowTone = 999, unsure = false, struckTone = false;
    for (let v = 0; v < n; v++) {
      if (!P[v]) continue;
      if (C[v]) { pcs |= 1 << P[v] % 12; tones++; lowTone = Math.min(lowTone, P[v]); }
      else if (S[v] && (R[v] || !voices[v].given)) for (const res of R[v] ? [R[v]] : resolutions(P[v])) pcs |= 1 << res % 12;
      else if (voices[v].given && !G[v]) unsure = true;
      if (C[v] && O[v]) struckTone = true;
    }
    if (hasFlorid && !struckTone && !unsure && whole) return 'R58';
    if (!whole && !unsure && harmony.kind !== 'first' && harmony.kind !== 'last' && n >= 3) {
      // §58: the voices that are still missing here have to supply what the chord lacks.
      const third = pcs & (1 << chord.thirdPc) ? 0 : 1, root = pcs & (1 << chord.rootPc) ? 0 : 1, fif = pcs & (1 << chord.fifthPc) ? 0 : 1;
      const lacks = harmony.kind !== 'penult' ? third + (root && fif ? 1 : 0) : chord.isSeventh ? third + root + (pcs & (1 << chord.seventhPc) || harmony.sung.has(chord.seventhPc) ? 0 : 1) : third + root + fif;
      let others = 0;
      for (let v = 0; v < n; v++) if (!voices[v].given && !((crew >> v) & 1)) others++;
      if (lacks > others) return 'Y58';
    }
    if (!whole) return finishChord();
    if (!unsure) {
      if (!C[bass] && S[bass] ? tones >= (singer ? 1 : 2) && !(R[bass] ? [R[bass]] : resolutions(low)).some(res => res % 12 === chord.bassPc) : tones >= 2 && lowTone % 12 !== chord.bassPc) return 'R08';
      if (harmony.kind !== 'first' && harmony.kind !== 'last' && sounding >= 3) {
        const third = pcs & (1 << chord.thirdPc), root = pcs & (1 << chord.rootPc), fif = pcs & (1 << chord.fifthPc);
        if (!third || (!root && !fif)) return 'Y58';
        if (harmony.kind === 'penult' && (chord.isSeventh ? !root || !(pcs & (1 << chord.seventhPc) || harmony.sung.has(chord.seventhPc)) : !root || !fif)) return 'Y58';
      }
    }
    return finishChord();
  }

  /** §21: whether all voices strike a whole note at once, one of them of its own choice. */
  function allWhole() {
    let free = false;
    for (let v = 0; v < n; v++) { if (!O[v] || E[v] - B[v] !== bar) return false; if (voices[v].pure && ev.t >= voices[v].ends) free = true; }
    return free;
  }

  /** §67: foreign notes that crowd, a foreign bass without hold, a half tone against the chord. */
  function crowdFault(bass) {
    let count = 0, struckNow = false, editable = false, tones = 0, together = true;
    const middle = qPerBar === 4 && ev.offset === half, low = P[bass];
    for (let v = 0; v < n; v++) {
      if (!P[v]) continue;
      if (C[v]) { tones++; continue; }
      if (S[v]) continue;
      if (voices[v].given && !G[v]) return null; // whether the song may do this depends on its next note: left to the validator
      count++; if (!voices[v].given) editable = true;
      if (O[v]) struckNow = true;
      if (voices[v].given ? !O[v] || (labelled(v) && !plain(v)) : !passes(v)) together = false;
    }
    if (!count || !(struckNow || middle)) return null;
    const foreign = v => P[v] && !C[v] && !S[v];
    if (count >= 2 && editable) {
      for (let u = 0; u < n && together; u++) if (foreign(u)) for (let l = u + 1; l < n; l++) if (foreign(l)) { const semi = abs(P[u] - P[l]) % 12; if (isSecond(semi) || semi === 6 || (semi === 5 && Math.min(P[u], P[l]) === low)) together = false; }
      if (!together) {
        let pairs = 0, severe = false, hard = false;
        for (let u = 0; u < n; u++) {
          if (!foreign(u)) continue;
          for (let l = 0; l < n; l++) {
            if (l === u || !P[l] || (!C[l] && ids[l] < ids[u])) continue;
            const raw = abs(P[u] - P[l]), semi = raw % 12, onBass = Math.min(P[u], P[l]) === low;
            if (!(isSecond(semi) || semi === 6 || (semi === 5 && onBass))) continue;
            pairs++;
            if (raw === 1 || raw === 13 || semi === 11 || (semi === 6 && onBass)) severe = true;
            else if (raw === 2) hard = true;
          }
        }
        if (severe || hard || pairs >= 3 || (middle && pairs >= 2)) return 'R67_CROWD';
      }
    }
    if (foreign(bass) && !voices[bass].given && (O[bass] || middle)) {
      let hold = 0, against = 0, sharp = false;
      for (let v = 0; v < n; v++) {
        if (!P[v] || v === bass) continue;
        const raw = P[v] - low, semi = raw % 12;
        if (isSecond(semi) || semi === 5 || semi === 6) { against++; if (C[v] && (raw === 1 || raw === 13 || semi === 11)) sharp = true; }
        else if (C[v]) hold++;
      }
      if ((tones >= 2 && !hold) || sharp || (E[bass] - B[bass] >= half && against >= 2)) return 'R67_BASS';
    }
    for (let v = 0; v < n; v++) {
      if (!foreign(v)) continue;
      for (let w = 0; w < n; w++) {
        const raw = abs(P[v] - P[w]);
        if (!P[w] || !C[w] || (raw !== 1 && raw !== 13) || !(O[v] || O[w] || middle)) continue;
        // The melody may rub in passing, unless another voice leaps into it or the bass strikes against it.
        if (!voices[v].given || (raw === 1 ? O[w] && Q[w] && abs(P[w] - Q[w]) >= 3 : w === bass && O[w])) return 'Y67';
      }
    }
    return null;
  }

  function finishChord() {
    // §52: one leading tone is enough where the chord begins.
    const lt = chord.usesFictaLeadingTone ? keyCtx.fictaRaised7Pc : keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null;
    if (lt != null && chord.rootDeg !== 2) {
      let holders = 0;
      for (let v = 0; v < n; v++) if (P[v] && C[v] && P[v] % 12 === lt) holders++;
      if (holders > 1 && plan.movers.length && !(n >= 5 && !sparing && !(P[n - 1] && C[n - 1] && P[n - 1] % 12 === lt))) return 'R52_LT';
    }
    if (!before) return null;
    // §39: not all voices in one direction.
    let together = whole && n >= 3 && ev.bar !== last && chord.inversion !== 1, dir = 0, count = 0;
    for (let v = 0; v < n && together; v++) {
      if (!P[v]) continue;
      count++;
      const d = Q[v] && O[v] ? sign(P[v] - Q[v]) : 0;
      if (!d || (dir && d !== dir)) together = false;
      dir = d;
    }
    if (together && count >= 3) return 'Y39';
    if (whole && harmony.kind === 'last' && keyCtx.hasLeadingTone && !ledHome()) return 'R57_LT';
    // §6: the leading tone leads into the tonic. §52: two of them part.
    const ltBefore = before.usesFictaLeadingTone ? keyCtx.fictaRaised7Pc : keyCtx.hasLeadingTone ? keyCtx.leadingTonePc : null;
    if (ltBefore != null) {
      let up = false, stuck = false, leaders = 0, rises = false, sinks = false, stays = -1;
      for (let v = 0; v < n; v++) {
        if (!Q[v] || Q[v] % 12 !== ltBefore || !((state.tones >> v) & 1)) continue;
        leaders++;
        if (!O[v]) { stays = v; continue; }
        const d = P[v] - Q[v];
        if (d > 0 && d <= 2) rises = true; else if (d < 0 && d >= -2) sinks = true;
        if (d === 1) up = true;
        else if (!voices[v].given) { if (d < 0 && isStep(Q[v], P[v]) && C[v]) stuck = true; else if (chord.rootDeg === 0 && isLeading(before)) return 'Y06'; }
      }
      if (whole && stuck && !up && chord.rootDeg === 0 && isLeading(before)) return 'Y06';
      if (leaders > 1 && !(rises && sinks) && !(before.rootDeg === 2 && chord.rootDeg !== 0) && !(n >= 5 && !sparing && Q[n - 1] % 12 !== ltBefore)) {
        if (stays < 0 || (!rises && !sinks && leaders === 2) || ((rises || sinks) && leaders === 2 && !mayGo(stays, rises ? DROP : LIFT))) return 'R52_LT';
      }
    }
    return null;
  }
  /** §57B: the chord before the last one sounds the leading tone, unless the bass goes from the fifth degree to the first. */
  function ledHome() {
    let s = state;
    for (;; s = s.up) {
      for (let v = 0; v < n; v++) if ((s.tones >> v) & 1 && s.P[v] % 12 === keyCtx.leadingTonePc) return true;
      if (!s.up || s.up.harmony !== state.harmony) break;
    }
    return before.rootDeg === 4 && before.inversion === 0 && s.P[n - 1] % 12 === before.rootPc && P[n - 1] % 12 === keyCtx.root;
  }
  const isLeading = ch => ch.rootDeg === 4 || ch.rootDeg === 6 || ch.rootDeg === 2;

  /** §55C, §8: whether the voice leads the tone of a tritone or a seventh on into the new chord as it has to. */
  function leadsOn(v) {
    if (!Q[v] || !P[v]) return true;
    const p = P[v], from = Q[v];
    if (before.isSeventh && from % 12 === before.seventhPc && ((state.tones >> v) & 1)) return (from - p === 1 || from - p === 2) && chord.pcsSet.has(p % 12);
    if (!((state.tri >> v) & 1) || p === from) return true;
    const goals = expectedTritoneResolutionPcs(from % 12, keyCtx).filter(pc => chord.pcsSet.has(pc));
    return !goals.length || (goals.includes(p % 12) && abs(p - from) <= 2);
  }

  /** Leaves the voice only these ways (a step down, a step up) for its next note. False if it cannot take any of them. */
  function mayGo(v, ways) {
    if (voices[v].given) { const d = ev.after[v] - P[v]; return !ev.after[v] || (d !== 0 && abs(d) <= 2 && Boolean(ways & (d > 0 ? LIFT : DROP))); }
    const old = owes(duties, v) & PART, left = old ? old & ways : ways;
    if (!left) return false;
    if (left !== PART) duties = (duties & ~(PART << (BITS * v))) | (left << (BITS * v));
    return true;
  }

  /** §52: two holders of a tone of the tritone part by step, and the falling one came by step. False if they cannot. */
  function partFrom(u, l) {
    const may = (v, dir) => { if (voices[v].given) { const d = ev.after[v] - P[v]; return ev.after[v] !== 0 && d !== 0 && abs(d) <= 2 && sign(d) === dir; } const old = owes(duties, v) & PART; return !old || Boolean(old & (dir > 0 ? LIFT : DROP)); };
    const first = steppedInto(u) && may(u, -1) && may(l, 1), second = steppedInto(l) && may(l, -1) && may(u, 1);
    if (!first && !second) return false;
    const clear = v => { if (!voices[v].given) duties &= ~(PART << (BITS * v)); };
    clear(u); clear(l);
    owe(u, first && second ? PART : first ? DROP : LIFT); owe(l, first && second ? PART : first ? LIFT : DROP);
    return true;
  }

  /** Of two voices that have to part (§52) the second one learns its way from the first. */
  function partFault() {
    let one = -1, other = -1;
    for (let v = 0; v < n; v++) if (state && (owes(state.duties, v) & PART) === PART) { if (one < 0) one = v; else other = v; }
    if (other < 0) return null;
    if (O[one] && O[other]) return (P[one] > Q[one]) === (P[other] > Q[other]) ? 'Y52' : null;
    if (O[one] || O[other]) {
      const gone = O[one] ? one : other, rest = O[one] ? other : one, way = P[gone] > Q[gone] ? DROP : LIFT;
      if (owes(duties, rest) & PART & way) duties = (duties & ~(PART << (BITS * rest))) | (way << (BITS * rest)); else return 'Y52';
    }
    return null;
  }

  /** §11, §50, §31: what may not last too long, and all voices striking their notes again. */
  function lastingFault() {
    let low = false, high = false, until = total, again = true;
    for (let v = 0; v < n; v++) {
      if (!O[v] || P[v] !== Q[v]) again = false;
      if (!P[v]) continue;
      const register = getVoiceRegister(ids[v], P[v], ranges);
      if (register === 0) low = true; else if (register === 2) high = true;
      if (E[v] < until) until = E[v];
      if (v && P[v - 1] && P[v] > P[v - 1]) {
        const since = state?.crossed && state.crossed[v] >= 0 ? state.crossed[v] : ev.t;
        if (Math.min(E[v], E[v - 1]) - since > (n >= 5 && !sparing ? 2 : 1) * bar + half) return 'R50';
      }
    }
    if (whole && again && !(singer && !opens && (chorale || hasIso))) return 'R31_ALL';
    return low && high && until - (state && state.uneven >= 0 ? state.uneven : ev.t) > 6 * quarter ? 'R11' : null;
  }

  /** §36B: both forms of a degree close together in different voices. */
  function crossRelation() {
    for (let v = 0; v < n; v++) {
      if (!O[v] || !C[v] || !clash[P[v] % 12]) continue;
      for (let w = 0; w < n; w++) {
        if (w === v || !(voices[w].given || (crew >> w) & 1)) continue;
        let until = ev.t;
        for (let s = state; s && ev.t - until < bar - 1; until = events[s.k].t, s = s.up) {
          const p = s.P[w];
          if (!p || !has(s.chord, p)) continue;
          if (P[w] && P[w] % 12 === p % 12) break;
          if (clash[P[v] % 12] & (1 << p % 12)) { if (harmony.index - s.harmony.index <= 1) return 'Y35'; break; }
        }
      }
    }
    return null;
  }

  /** The tones into which a tied foreign tone may resolve: a step down, or the leading tone up. `later`: only in the next chord. */
  function resolutions(p, later = false) {
    const ways = [];
    for (const d of [1, 2]) if (isStep(p, p - d) && (later || (has(chord, p - d) && isPitchAllowedForChord((p - d) % 12, keyCtx, chord, ev.bar === last)))) ways.push(p - d);
    if (!pure && keyCtx.hasLeadingTone && p % 12 === keyCtx.leadingTonePc && (later || has(chord, p + 1)) && (p + 1) % 12 === keyCtx.root) ways.push(p + 1);
    return ways;
  }

  /** §65: whether another voice already sounds the tone into which the suspension p resolves. */
  function resolutionSounds(v, p, res, bass) {
    for (let w = 0; w < n; w++) {
      if (w === v || !P[w] || !(opens || O[w]) || P[w] % 12 !== res % 12) continue;
      const wide = p - P[w] > 2;
      if (wide && w === bass && !(pure && p - res === 1)) continue;
      if (wide && n >= 4 && !pure) { let between = false; for (let x = 0; x < n; x++) if (P[x] > P[w] && P[x] < p && C[x]) between = true; if (between) continue; }
      return true;
    }
    return false;
  }

  /** §63B, §64: the moment a suspension resolves. */
  function resolutionFault(v) {
    const p = P[v], from = Q[v];
    let prep = state; // the moment the suspension was struck
    while (prep.up && prep.up.notes[v] === state.notes[v]) prep = prep.up;
    let eve = state; // the last moment before it became a dissonance
    while (eve && eve.harmony === state.harmony) eve = eve.up;
    for (let w = 0; w < n; w++) {
      if (w === v || !P[w] || !prep.P[w]) continue;
      const semi = abs(p - P[w]) % 12, foreign = !C[w] && !S[w] && (isSecond(semi) || semi === 6);
      if (O[w]) {
        if (Q[w] && semi === 0 && P[w] !== Q[w] && (P[w] > Q[w]) === (p > from)) return 'R64';
        if (foreign) return 'R64';
      } else if (semi === 7 || semi === 0) {
        if (abs(from - prep.P[w]) % 12 === semi || (eve?.P[w] && abs(from - eve.P[w]) % 12 === semi)) return 'Y63';
      } else if (foreign) return 'R64';
    }
    return null;
  }

  const closesIn = test => { for (let v = 0; v < n; v++) if (P[v] && test(v)) return true; return false; };
  /** Whether p is the tone below the final one, by a half tone or a whole one as the mode has it. */
  const isBelowRoot = (p, root) => root % 12 === keyCtx.root && (root - p === 1 || root - p === 2);
  /** How well the voices of a point of imitation take turns: somebody always moves, not all of them at once, and the close has its suspension. */
  function flowCost(count) {
    let struckNow = 0, quick = 0, cost = 0;
    for (let v = 0; v < n; v++) if (O[v]) { struckNow++; if (E[v] - B[v] < quarter) quick++; }
    if (count > 1 && ev.t < lastBar && ev.offset % quarter === 0) cost += struckNow ? 0 : ev.offset % half === 0 ? IDLE : IDLE / 3;
    if (count > 2 && struckNow === count && ev.t < lastBar) cost += TOGETHER;
    if (quick > 1) cost += QUICK_PAIR;
    if (ev.t === lastBar) {
      // The close of the time: one voice ties the final over into a dissonance, steps down from it and back up; another one comes down to it.
      const up = v => O[v] && isBelowRoot(Q[v], P[v]), tied = v => { const note = chosen[v]?.up, held = note?.up; return Boolean(held) && held.pitch === P[v] && held.end === note.start && held.end > state.harmony.start && held.start < state.harmony.start; };
      cost += closesIn(v => up(v) && tied(v)) ? 0 : closesIn(up) ? NO_TIE : NO_CLOSE;
      if (keyCtx.fictaRaised7Pc != null && !closesIn(v => up(v) && P[v] - Q[v] === 1)) cost += NO_RAISE;
      let thirds = 0; for (let v = 0; v < n; v++) if (P[v] && P[v] % 12 !== chord.rootPc && P[v] % 12 !== chord.fifthPc) thirds++;
      if (thirds > 1) cost += TWO_THIRDS;
      if (!closesIn(v => O[v] && P[v] % 12 === keyCtx.root && Q[v] > P[v] && isStep(Q[v], P[v]))) cost += NO_FALL;
    }
    return cost;
  }

  /** How good this moment sounds, beyond the rules. */
  function momentCost() {
    let cost = 0, bass = -1, top = -1, pcs = 0, count = 0;
    for (let v = 0; v < n; v++) if (P[v]) { if (top < 0) top = v; bass = v; count++; pcs |= 1 << P[v] % 12; }
    if (opens && count >= 3 && harmony.kind !== 'first' && harmony.kind !== 'last') {
      if (!(pcs & (1 << chord.fifthPc))) cost += 14;
      if (!(pcs & (1 << chord.rootPc))) cost += 26;
    }
    if (ev.offset === 0 && top !== bass && Q[top] && Q[bass] && (P[top] - Q[top]) * (P[bass] - Q[bass]) > 0) cost += 10; // §37
    let low = false, high = false;
    for (let v = 0; v < n; v++) {
      if (!P[v]) { cost += 3 * (ev.next - ev.t) / quarter; continue; } // a rest is no way to save effort
      if (P[v] <= voices[v].range.lowMax) low = true; else if (P[v] > voices[v].range.midMax) high = true;
      if (v + 1 < n && P[v + 1]) {
        const gap = P[v] - P[v + 1];
        if (gap < 0) cost += 12;
        else if (gap > 12 && v + 2 < n) cost += (gap - 12) * 1.5;
      }
    }
    if (low && high) cost += 6;
    if (ev.next === total) {
      if (P[bass] % 12 !== keyCtx.root) cost += 40;
      if (P[top] % 12 !== keyCtx.root) cost += 30;
    }
    if (pure) cost += flowCost(count);
    return cost;
  }

  // --- the way into the last chord ----------------------------------------------------------------------

  const landingEvent = events.find(e => e.t === lastBar);
  // Under a song only where its last bar is a single note, and with the major third where the template closes that way.
  const landsAtOnce = plan.free || pure || (plan.strict && events.at(-1) === landingEvent && voices.every(v => !v.given || landingEvent.struck[v.v]) && landingEvent.next === total);
  const closing = landsAtOnce ? keyCtx.chords.find(ch => ch.rootDeg === 0 && ch.inversion === 0 && !ch.isMusicaFicta && !ch.isSeventh && Boolean(ch.isPicardy) === Boolean(!plan.free && spans.get(lastBar)?.[0].chord.isPicardy)
    && voices.every(v => !v.given || has(ch, landingEvent.given[v.v]))) ?? null : null;
  /** The last notes to which this one may go on when it lasts until the last barline. */
  function landings(voice, note) {
    if (note.landings) return note.landings;
    const out = [], length = finish - lastBar;
    for (let p = Math.max(voice.range.min, note.pitch - 12); p <= Math.min(voice.range.max, note.pitch + 12); p++) {
      if (!has(closing, p) || (voice.isBass && p % 12 !== closing.bassPc) || !isPitchAllowedForChord(p % 12, keyCtx, closing, true)) continue;
      if (extend(voice, note, lastBar, length, p, true, p % 12 === closing.rootPc, false, 2)) out.push(p);
    }
    return note.landings = out;
  }
  const goal = new Int16Array(5), lasting = [];
  /**
   * The last chord is known from the start. Whatever will sound until the last barline has to be able to go on
   * into it together, whatever the quicker voices do in between; otherwise this beginning leads nowhere.
   */
  function cannotLand() {
    lasting.length = 0;
    for (let v = 0; v < n; v++) if (P[v] && E[v] === lastBar) lasting.push(v);
    return lasting.length > 0 && !lands(0);
  }
  function lands(j) {
    if (j === lasting.length) return true;
    const v = lasting[j], voice = voices[v];
    for (const p of voice.given ? [landingEvent.given[v]] : landings(voice, current(v))) {
      let fits = true;
      for (let i = 0; i < j && fits; i++) fits = landTogether(lasting[i], v, goal[lasting[i]], p);
      if (!fits) continue;
      goal[v] = p;
      if (lands(j + 1)) return true;
    }
    return false;
  }
  /** §42–§53 for two voices u above l that step together into the last chord. */
  function landTogether(u, l, pu, pl) {
    const qu = P[u], ql = P[l], du = pu - qu, dl = pl - ql, similar = du !== 0 && dl !== 0 && (du > 0) === (dl > 0), outer = u === 0 && l === n - 1;
    if (pl > pu) return false;
    if (pu === pl && similar && abs(qu >= ql ? du : dl) > 2) return false;
    if (pu === pl && !similar && qu !== ql && (!du || !dl) && abs(qu - ql) <= (sparing ? 2 : 1)) return false;
    if (similar && qu >= ql && !(n >= 5 && l === u + 1) && (pl > qu || pu < ql || ((pl === qu || pu === ql) && !(n >= 4 && l === u + 1)))) return false;
    const eighth = abs(pu - pl) % 12 === 0;
    if (!eighth && !(abs(pu - pl) % 12 === 7 && fifth(pu, pl))) return true;
    if ((du || dl) && (eighth ? abs(qu - ql) % 12 === 0 : fifth(qu, ql) || dimFifth(qu, ql))) return false;
    return !(similar && pu !== pl && outer && !(eighth && abs(du) <= 2));
  }

  // --- beginnings of the score --------------------------------------------------------------------------

  const quick = { dissonance: true, includeStrictNotes: false, includeInputWarnings: false, skipDetails: true, collectViolations: false, sparing };
  const anyFinding = found => found.yellowCount > 0 || found.redCount > 0;
  const emptyTracks = Object.fromEntries(voices.map(v => [v.id, buildVoiceTrack(v.id, v.part, [], measures, quarter, score.meter || '4/4')]));

  function trackOf(voice, note) {
    if (!note) return emptyTracks[voice.id];
    if (note.track) return note.track;
    const base = trackOf(voice, note.up), startBar = Math.floor(note.start / bar);
    const span = { index: note.i, voiceId: voice.id, pitch: note.pitch, startStep: note.start, durationSteps: note.dur, endStep: note.end,
      crossesBarline: startBar !== Math.floor((note.end - 1) / bar), nctType: null };
    const atStep = base.atStep.slice();
    for (let s = note.start; s < note.end && s < total; s++) atStep[s] = { pitch: note.pitch, noteIndex: note.i, span, isOnset: s === note.start, isSustained: s > note.start, isTiedAcrossBar: Math.floor(s / bar) > startBar };
    return note.track = { ...base, notes: [...base.notes, span], atStep, firstOnsetStep: base.firstOnsetStep ?? note.start };
  }

  const firstChords = new Map();
  /** The chords chosen so far and one more. Beginnings with the same chords share them. */
  function harmonyAfter(up, span, ch) {
    const kids = up ? up.kids ??= new Map() : firstChords, id = ch.id + '/' + span.end;
    let node = kids.get(id);
    if (node) return node;
    const index = up ? up.index + 1 : 0, trace = [recent(ch.id + '/' + span.start + '-' + span.end)];
    for (let i = 0; i < 3; i++) trace.push(recent(trace[0] + '|' + (up?.trace[i] ?? 0)));
    node = { chord: ch, start: span.start, end: span.end, kind: span.kind, sung: span.sung, index, up, entry: { index, startStep: span.start, endStep: span.end, chord: ch }, trace, pair: trace[1], kids: null, sings: undefined, score: null };
    kids.set(id, node);
    return node;
  }
  const harmonyAt = (h, step) => { while (h.start > step && h.up) h = h.up; return h; };
  /** The chords as the validator reads them. Always the same objects for the same chords, so it recognises its own results. */
  function writtenOut(h) {
    if (h.score) return h.score;
    const list = [], atStep = new Array(total).fill(null);
    for (let x = h; x; x = x.up) list.unshift(x.entry);
    for (let t = h.end; spans.has(t);) { // chords to come: placeholders on which no finding may rest
      const next = spans.get(t)[0];
      list.push({ index: list.length, startStep: t, endStep: next.end, chord: next.chord });
      t = next.end;
    }
    for (const x of list) for (let t = x.startStep; t < x.endStep; t++) atStep[t] = x;
    return h.score = { list, atStep };
  }
  const recentIds = new Map(), chordIds = new Map(keyCtx.chords.map((ch, i) => [ch, i])), songNotes = new Map(), sungUnder = new Map(), followers = new Map();
  /** A number for the last one, two, three or four chords: what depends on them alone is worked out once. */
  function recent(text) { let id = recentIds.get(text); if (id === undefined) recentIds.set(text, id = recentIds.size + 1); return id; }

  const singer = voices.find(v => v.melody) ?? null, hasIso = voices.some(v => v.role === 'iso');
  /**
   * §6, §61–§70 for the given melody alone: what each of its notes is under these chords, as far as that is known
   * already. Null when a note can no longer be justified, whatever follows.
   */
  function sings(h) {
    if (h.sings !== undefined) return h.sings;
    let notes = songNotes.get(h.trace[3]);
    if (!notes) {
      let from = h;
      for (let i = 0; i < 3 && from.up; i++) from = from.up;
      songNotes.set(h.trace[3], notes = singer.notes.filter(note => note.endStep > from.start && note.startStep < h.end)
        .map(note => note.endStep <= h.end ? note : { ...note, endStep: h.end, durationSteps: h.end - note.startStep }));
    }
    const key = h.trace[3] + '/' + (notes.length ? harmonyAt(h, notes[0].startStep).trace[0] : 0);
    let known = sungUnder.get(key);
    if (known === undefined) sungUnder.set(key, known = singsWith(h, notes));
    if (!known) reject('MELODIE');
    return h.sings = known;
  }
  function singsWith(h, notes) {
    const alone = { measures, stepsPerQuarter: quarter, ...(plan.pickup ? { pickupSteps: plan.pickup } : {}), ...(score.meter ? { meter: score.meter } : {}), keyCtx,
      activeVoiceIds: [singer.id], voices: { [singer.id]: { voiceId: singer.id, role: 'melody', notes } } };
    const chords = [];
    for (let x = h; x; x = x.up) { for (let t = x.start; t < x.end; t++) chords[t] = x.entry; if (!notes.length || x.start <= notes[0].startStep) break; }
    const labels = classifyAllVoiceNotes(alone, chords, { allowPotentialPreparation: true }).get(singer.id);
    const known = new Map(), since = h.up ? h.up.start : 0;
    const first = singer.notes.findIndex(note => note.startStep === notes[0]?.startStep);
    /** Whether nothing that follows can still justify this foreign note. */
    const hopeless = i => {
      const note = notes[i], prev = singer.notes[first + i - 1], next = singer.notes[first + i + 1];
      if (!prev || !next || prev.endStep !== note.startStep || note.endStep !== next.startStep) return note.endStep === singer.notes[first + i].endStep;
      const inward = iv(prev.pitch, note.pitch).genericInterval, outward = iv(note.pitch, next.pitch).genericInterval, first1 = harmonyAt(h, note.startStep).start === note.startStep;
      if (outward > 3 || (first1 && inward !== 1 && outward !== 1) || Boolean(notes[i + 3])) return true;
      const { durationSteps: length } = singer.notes[first + i];
      if (length > half || (length > prev.durationSteps && inward !== 1 && outward !== 1)) return true;
      if (outward === 3) return inward !== 2 || (i > 0 && labels[i - 1]?.type !== 'chord');
      if (labels[i + 1]?.type === 'chord') return true;
      return outward === 2 && inward !== 2 && inward !== 1 && !(inward === 3 && (i === 0 || labels[i - 1]?.type !== 'chord'));
    };
    for (let i = 0; i < notes.length; i++) {
      const note = notes[i], info = labels[i];
      if (i === 0 && note.startStep !== singer.notes[0].startStep) continue;
      if (info.type !== 'invalid_nct') known.set(note.startStep, info);
      if (note.startStep < since || excusedAt.has(note.startStep)) continue;
      const wrong = info.type === 'invalid_nct' ? keyCtx.allowedPcs.has(mod12(note.pitch)) && hopeless(i)
        : info.type === 'pdd' || (info.type === 'anticipation' && !info.interiorMelody) || info.unusualResolution || info.unusualFigureLengths || info.downbeatException;
      const lateLeadingTone = note.endStep === lastBar && keyCtx.hasLeadingTone && mod12(note.pitch) === keyCtx.leadingTonePc && info.type !== 'chord';
      if (wrong || lateLeadingTone) return null;
    }
    return { known };
  }

  // The voices that take up the line of the one that begins: it alone may tie a note over the barline while it is alone (§58).
  const plannedEntries = pure ? voices.filter(v => v.quote && !isGiven(v.part)).map(v => ({ voice: v.id, startStep: v.quote[0].startStep, endStep: v.ends })) : null;
  function scoreOf(s) {
    s.tracks ??= Object.fromEntries(voices.map(v => [v.id, v.given ? score.voices[v.id] : trackOf(v, s.notes[v.v])]));
    const { list, atStep } = writtenOut(s.harmony);
    return { ...score, voices: s.tracks, harmonies: list, harmonyAtStep: atStep, ...(rest ? { plannedRest: rest } : {}), ...(pure ? { plannedEntries } : {}) };
  }

  const excused = new Set(given), excusedAt = new Set(given.map(fault => Number(fault.split('@')[1])));
  /** Whether this finding is about the line of a quotation alone. */
  const isQuoted = (code, step, ids) => pure && ids?.length === 1 && (OF_A_LINE.test(code) || code === 'Y63_SP5_RES') && voices.some(v => v.quote && v.id === ids[0] && step < v.ends && step >= v.quote[0].startStep - v.quote[0].startStep % bar);
  const accepted = !licence && !given.length && !rest && !pure ? null : (code, sub, step, ids) => isQuoted(code, step, ids) || (licence && WAYS_OUT.has(code)) || (rest && code === 'Y18_REST')
    || (ids?.length === 1 && ids[0] === singer?.id && excused.has(`${sub ? code + '.' + sub : code}@${step}`));
  /** Whether the validator finds nothing red or yellow in this beginning. */
  function isClean(s, e) {
    const piece = scoreOf(s);
    let options = accepted ? { ...quick, undecided: accepted } : quick;
    if (e.next < total) {
      const counts = Object.fromEntries(voices.map(v => { const note = s.notes[v.v]; return [v.id, v.given ? v.notes.length : note ? note.i + 1 + v.rhythm.left(note.end) : v.rhythm.left(e.t)]; }));
      const open = undecidedAt(piece, e.t, counts);
      options = { ...quick, throughStep: e.next, undecided: accepted ? (...finding) => accepted(...finding) || open(...finding) : open };
    }
    const found = validatePiece(piece, { ...options, stopWhen: anyFinding, ...(options === quick ? { maxRedCount: 0 } : {}) });
    if (found.aborted || anyFinding(found)) {
      if (tally) {
        const all = validatePiece(piece, { ...options, collectViolations: true });
        reject('PRÜFER ' + [...new Set(all.violations.filter(f => f.severity !== 'green').map(f => f.ruleId || f.code))].sort().join('+'));
      }
      return false;
    }
    s.cost += (found.greenCost - s.green) * GREEN;
    s.green = found.greenCost;
    if (pure && e.offset === 0) s.cost += MONOTONE * voices.filter(v => v.pure && e.t > v.ends && e.t >= 3 * bar && isMonotone(piece.voices[v.id].notes, e.t)).length;
    return true;
  }
  /** Whether the three bars before this barline have one and the same rhythm, ties included. */
  function isMonotone(notes, t) {
    const rhythmOfBar = from => notes.filter(({ startStep, durationSteps }) => startStep < from + bar && startStep + durationSteps > from).map(({ startStep, durationSteps }) => `${Math.max(0, startStep - from)}-${Math.min(bar, startStep + durationSteps - from)}`).join();
    const last = rhythmOfBar(t - bar);
    return last !== '' && last === rhythmOfBar(t - 2 * bar) && last === rhythmOfBar(t - 3 * bar);
  }

  const quoting = voices.filter(({ quote }) => quote);
  /** Whether the notes of the quotations can be sung over this chord: as its tones, in passing, or held into it and resolved. */
  function fitsQuotes(ch, { start, end }) {
    const others = start < bar ? [] : voices.filter(({ quote }) => !quote), begun = quoting.filter(({ quote }) => quote[0].startStep <= start), low = begun.length + others.length > 1 ? begun.at(-1) : null, lowest = low && others.every(({ v }) => v < low.v) ? low : null;
    return quoting.every(voice => voice.quote.every((note, i) => {
      const { quote } = voice, from = note.startStep, to = from + note.durationSteps, prev = quote[i - 1], next = quote[i + 1], isLowest = voice === lowest;
      if (to <= start || from >= end) return true;
      if (has(ch, note.pitch)) return !isLowest || from > start || ch.bassPc === note.pitch % 12;
      if (from >= start) return from > start && i > 0 && note.durationSteps <= quarter && from % half !== 0 && isStep(prev.pitch, note.pitch) && (!next || isStep(note.pitch, next.pitch));
      return to < end && to - start <= half && start - from >= to - start && (!next || (falls(note.pitch, next.pitch) && has(ch, next.pitch) && (!isLowest || ch.bassPc === next.pitch % 12)));
    }));
  }

  /** The chords that may stand in this place after what came before, with what they cost. */
  function chordsAt(e, s) {
    const up = s?.harmony ?? null, prev = up?.chord ?? null;
    const known = up ? followers.get(up.trace[3]) : firstOptions;
    if (known) return known;
    const out = [];
    for (const span of spans.get(e.t) ?? []) {
      const isPenult = span.kind === 'penult', isLast = span.kind === 'last';
      for (const ch of keyCtx.chords) {
        if (ch.inversion === 2 || (ch.quality === 'dim' && ch.inversion === 0) || ch.quality === 'aug') continue;
        if (pure && (ch.isSeventh || !fitsQuotes(ch, span))) continue;
        if (ch.isSeventh && !(isPenult && (n >= 4 || span.sung.has(ch.seventhPc)))) continue;
        if (ch.isMusicaFicta && !(ch.fictaRole === 'cadence' ? isPenult : isLast)) continue;
        if (((span.kind === 'first' && !song) || isLast) && (ch.rootDeg !== 0 || ch.inversion !== 0)) continue;
        if (isPenult && keyCtx.hasLeadingTone && !ch.pcsSet.has(keyCtx.leadingTonePc)) continue;
        if (isPenult && !(ch.rootDeg === 4 || (ch.rootDeg === 6 && (ch.inversion === 1 || (keyCtx.mode === 'phrygian' && ch.quality !== 'dim'))))) continue;
        if (isLast && ch.isPicardy && span.chord && !span.chord.isPicardy) continue;
        // A song may hold its note into a chord in which it is foreign, or strike it as an accent the template already allows for.
        if (voices.some(v => v.given && e.given[v.v] && (has(ch, e.given[v.v]) ? v.isBass && e.given[v.v] % 12 !== ch.bassPc : !v.melody || (e.struck[v.v] && ch !== span.chord)))) continue;
        if (prev && prev.rootPc === ch.rootPc && prev.quality === ch.quality && prev.inversion === ch.inversion && (!(song || pure) || ((plan.strict || pure) && span.start % bar !== 0))) continue;
        if (prev && modulatingProgression(prev, ch, keyCtx) === 'A') continue;
        if (singer && !sings(harmonyAfter(up, span, ch))) continue;
        out.push({ chord: ch, span, cost: chordCost ? chordCost(ch, { startStep: span.start, endStep: span.end }, prev, up?.up?.chord ?? null) : 0 });
      }
    }
    if (up) followers.set(up.trace[3], out); else firstOptions = out;
    return out;
  }
  let firstOptions = null;

  const eventAt = new Map(events.map(e => [e.t, e])), holding = [];
  /**
   * Whether some chord can follow this one that takes in every note held beyond it: as a tone of its own, or as a
   * suspension that has room to resolve.
   */
  function heldTonesFit() {
    holding.length = 0;
    for (let v = 0; v < n; v++) if (P[v] && !voices[v].given && !voices[v].florid && E[v] > harmony.end) holding.push(v);
    const next = holding.length ? eventAt.get(harmony.end) : null;
    if (!next) return true;
    return chordsAt(next, { harmony }).some(({ chord: ch, span }) => holding.every(v => {
      if (has(ch, P[v])) return !voices[v].isBass || ch.bassPc === P[v] % 12;
      const rest = E[v] - next.t;
      if (rest > next.t - B[v] || (next.offset === 0 ? rest > half || E[v] >= span.end : rest > quarter)) return false;
      return [1, 2].some(d => isStep(P[v], P[v] - d) && has(ch, P[v] - d)) || (keyCtx.hasLeadingTone && P[v] % 12 === keyCtx.leadingTonePc && has(ch, P[v] + 1));
    }));
  }

  /** The notes with which a voice may go on from its last note under this chord. */
  function notesFor(voice, note, e, sameRoot, dh, must, duty) {
    const until = harmony.end; // a divided whole note changes with the chord
    const key = (chordIds.get(chord) * 64) + (opens ? 1 : 0) + (sameRoot ? 2 : 0) + dh * 4 + (must ? 16 : 0) + (e.bar === last ? 32 : 0) + 131072 * 64 * (duty + (voice.rhythm.divides ? 64 * ((until - e.t) / quarter) : 0));
    const cache = note ? note.options ??= new Map() : (voice.entries ??= new Map()), fullKey = note ? key : key + 131072 * e.k;
    let list = cache.get(fullKey);
    if (list) return list;
    list = [];
    const quoted = voice.quote?.find(({ startStep }) => startStep === e.t) ?? null;
    const lengths = voice.rhythm.lengths(e.t, !note || e.bar + 1 - (plan.licence ? note.earlier : note.pause) >= 10, note);
    for (let p = voice.range.min; p <= voice.range.max; p++) {
      if (quoted ? p !== quoted.pitch : note && abs(p - note.pitch) > 12) continue;
      const inChord = has(chord, p);
      if ((!inChord && opens) || !isPitchAllowedForChord(p % 12, keyCtx, chord, e.bar === last)) continue;
      if (must && !(inChord && (note.pitch - p === 1 || note.pitch - p === 2 || p - note.pitch === 1))) continue;
      for (const dur of lengths) {
        if (duty && !pays(note, p, dur, duty)) continue;
        if (voice.silence && e.t < voice.silence.startStep && e.t + dur > voice.silence.startStep) continue;
        if (voice.rhythm.divides && dur < bar && e.t >= plan.pickup && e.t < lastBar && e.t + dur !== until) continue;
        const next = extend(voice, note, e.t, dur, p, inChord, p % 12 === chord.rootPc, sameRoot, dh);
        if (next) list.push(next);
      }
    }
    cache.set(fullKey, list);
    return list;
  }

  const lists = new Array(5).fill(null), moving = [];
  const SAME = [{ chord: null, span: null, cost: 0 }];

  /** Hands every continuation of one beginning at the next moment to `take`. Returns false when nothing happens in it there. */
  function continueState(s, e, take, only = null, rail = null) {
    ev = e; state = s; opens = !s || s.harmony.end === e.t;
    moving.length = 0;
    let given = false;
    for (let v = n - 1; v >= 0; v--) { // the bass first
      const voice = voices[v], note = s?.notes[v] ?? null;
      if (voice.given) { if (e.struck[v]) given = true; Q[v] = e.before[v]; continue; }
      if (!((crew >> v) & 1)) { Q[v] = 0; continue; }
      Q[v] = note ? note.pitch : 0;
      if (note ? note.end === e.t ? e.t !== voice.silence?.startStep : voice.silence?.endStep === e.t && note.end < e.t : voice.rhythm.enters(e.t)) moving.push(v);
      else if (!note && !voice.rhythm.waits(e.t)) return true;
    }
    // Somebody besides the whole notes has to begin in the first bar.
    if (whole && plan.free && e.t === bar && plan.movers.length && !plan.movers.some(v => s.notes[v])) return true;
    if (!opens && !moving.length && !given) return false;

    for (const option of opens ? chordsAt(e, s) : SAME) {
      chord = option.chord ?? s.chord;
      harmony = opens ? harmonyAfter(s?.harmony ?? null, option.span, chord) : s.harmony;
      if (rail && opens && (chord !== rail.harmony.chord || harmony.end !== rail.harmony.end)) continue;
      if (singer && !sings(harmony)) continue;
      if (only && opens && !(chord === only.chord && option.span.end === only.chordEnd)) continue;
      before = opens ? s?.chord ?? null : chord; duties = s ? s.duties : 0;
      for (const v of moving) duties &= ~(DUTY << (BITS * v));
      v7 = Boolean(chord.isSeventh && e.bar === last - 1 && (n >= 4 || harmony.sung.has(chord.seventhPc)));
      const sameRoot = Boolean(e.offset === 0 && s && s.chord.rootPc === chord.rootPc);
      let bad = null;
      for (let v = 0; v < n && !bad; v++) {
        const voice = voices[v], note = s?.notes[v] ?? null;
        S[v] = 0; G[v] = 0; R[v] = 0; chosen[v] = null;
        if (voice.given) { readGiven(v, e, harmony); if (before && opens && !leadsOn(v)) bad = 'R55'; continue; }
        if (note && note.end > e.t) { P[v] = note.pitch; O[v] = 0; B[v] = note.start; E[v] = note.end; }
        else { P[v] = 0; O[v] = 0; }
        C[v] = P[v] && has(chord, P[v]) ? 1 : 0;
        if (before && opens && P[v] && !leadsOn(v)) bad = 'R55';
        if (!P[v] || C[v] || O[v]) continue;
        if (opens || s.S[v]) {
          // A held tone turns foreign: only a suspension that has room to resolve may do so (§61–§64).
          const rest = note.end - e.t, prepared = e.t - note.start;
          if (opens && !voice.florid && (rest > prepared || (e.offset === 0 ? rest > half || rest >= bar || note.end >= harmony.end : rest > quarter))) bad = 'R06_SUS';
          S[v] = 1;
        }
      }
      for (let u = 0; u < n && !bad; u++) if (P[u]) for (let l = u + 1; l < n && !bad; l++) if (P[l] && !(voices[u].given && voices[l].given)) bad = pairFault(u, l);
      for (let j = 0; j < moving.length && !bad; j++) {
        const v = moving[j], voice = voices[v], note = s?.notes[v] ?? null;
        const must = Boolean(note && s.S[v] && !voice.florid); // the tone after a suspension is its resolution
        let list = notesFor(voice, note, e, sameRoot, note ? Math.min(2, harmony.index - s.born[v]) : 0, must, note ? owes(s.duties, v) : 0);
        if (only) list = list.filter(x => x.pitch === only.pitches[v] && x.dur === only.lengths[v]);
        const laid = rail && (slow >> v) & 1 ? rail.picked?.[v] ?? null : undefined;
        if (laid !== undefined) list = laid ? list.filter(x => x.pitch === laid.pitch && x.dur === laid.dur) : [];
        const waits = !note && voice.rhythm.waits(e.t) && !(only && only.pitches[v]) && !laid;
        if (waits) list = [...list, null];
        if (!list.length) bad = 'KEINE ' + voice.role + (only ? ' ' + refused.get(`${voice.id}/${e.t}/${only.pitches[v]}`) : '');
        lists[j] = list;
      }
      if (bad) { reject(bad); if (only) only.reason ??= bad; continue; }
      if (pure && !only) thinOut();
      assign(0, (s ? s.cost : 0) + option.cost, take, only);
    }
    return true;
  }

  /** Where several voices of a point of imitation move at once, only the better notes of each are tried together, of every length some. */
  function thinOut() {
    const room = ROOM[moving.length];
    for (let j = 0; j < moving.length; j++) {
      const list = lists[j];
      if (list.length <= room) continue;
      const count = new Map(), order = list.map(note => ({ note, cost: note ? note.cost + random() * 4 * noise : 0 })).sort((a, b) => a.cost - b.cost);
      for (const item of order) { const key = item.note?.dur ?? 0, c = count.get(key) ?? 0; count.set(key, c + 1); item.cost += c * 1.5; }
      lists[j] = order.sort((a, b) => a.cost - b.cost).slice(0, room).map(({ note }) => note);
    }
  }

  function assign(j, cost, take, only) {
    if (j === moving.length) {
      let fault = partFault() ?? chordFault() ?? (anyClash ? crossRelation() : null);
      for (let i = 0; i < j && !fault; i++) if (state?.S[moving[i]] && !voices[moving[i]].florid) fault = resolutionFault(moving[i]);
      if (!fault && !heldTonesFit()) fault = 'BINDUNG';
      if (!fault && closing && ev.t < lastBar && ev.t >= lastBar - bar && cannotLand()) fault = 'SCHLUSS';
      if (fault) { reject(fault); if (only) only.reason = fault; return; }
      take(state, harmony, whole ? cost + momentCost() : cost);
      return;
    }
    const v = moving[j], soFar = duties;
    for (const note of lists[j]) {
      chosen[v] = note; duties = soFar;
      if (!note) { P[v] = 0; O[v] = 0; C[v] = 0; assign(j + 1, cost, take, only); continue; }
      P[v] = note.pitch; O[v] = 1; C[v] = note.ct ? 1 : 0; B[v] = note.start; E[v] = note.end;
      let fault = before && opens && !leadsOn(v) ? 'R55' : null;
      for (let w = 0; w < n && !fault; w++) if (w !== v && P[w]) fault = w < v ? pairFault(w, v) : pairFault(v, w);
      if (fault) { reject(fault); if (only) only.reason = fault; continue; }
      assign(j + 1, cost + note.cost, take, only);
    }
    P[v] = 0; O[v] = 0; C[v] = 0; chosen[v] = null; duties = soFar;
  }

  /** What a given voice sounds at moment e under the chords up to h. */
  function readGiven(v, e, h) {
    const p = P[v] = e.given[v];
    O[v] = e.struck[v]; B[v] = e.begin[v]; E[v] = e.end[v]; C[v] = 0; S[v] = 0; G[v] = 0; R[v] = 0;
    if (!p) return;
    const info = voices[v].melody ? h.sings?.known.get(B[v]) : null, tone = has(h.chord, p);
    if (!info) { // not certain yet: its next note decides
      if (voices[v].melody && keyCtx.allowedPcs.has(p % 12) && !has(harmonyAt(h, B[v]).chord, p)) G[v] = e.stepwise[v] ? 2 : 1;
      else if (tone) C[v] = 1;
      else if (!O[v]) S[v] = 1;
    } else if (info.type === 'chord') { if (tone) C[v] = 1; else S[v] = 1; }
    else if (info.type === 'suspension') { if (e.t < info.susStep) C[v] = 1; else { S[v] = 1; R[v] = info.resPitch; } }
    else G[v] = (info.type === 'passing' || info.type === 'neighbor') && !info.rearticulatedMelody ? 2 : 1;
  }

  /** What the moment under construction would be as a beginning of its own; `picked` holds the new notes by voice. */
  function makeState(s, e, h, cost, picked, owed) {
    const notes = new Array(n), born = new Array(n), pitches = new Array(n), tied = new Array(n);
    let on = 0, tones = 0, tri = 0, low = false, high = false, crossed = null;
    for (let v = 0; v < n; v++) {
      const note = picked[v] ?? s?.notes[v] ?? null, { given } = voices[v];
      notes[v] = note; born[v] = picked[v] ? h.index : s?.born[v] ?? 0;
      if (given) readGiven(v, e, h);
      const p = pitches[v] = given ? e.given[v] : note?.pitch ?? 0;
      tied[v] = note && note.ct && !has(h.chord, p) ? 1 : 0;
      if (given ? e.struck[v] : picked[v]) on |= 1 << v;
      if (!p) continue;
      if (given ? C[v] : note.ct && !tied[v]) tones |= 1 << v;
      const register = getVoiceRegister(ids[v], p, ranges);
      if (register === 0) low = true; else if (register === 2) high = true;
      if (v && pitches[v - 1] && p > pitches[v - 1]) (crossed ??= new Array(n).fill(-1))[v] = s?.crossed && s.crossed[v] >= 0 ? s.crossed[v] : e.t;
    }
    // Which notes that sound now took part in a tritone of this chord (§55C)?
    if ((h.chord.quality === 'dim' || h.chord.isSeventh) && (!keyCtx.isAncient || h.chord.isMusicaFicta)) {
      if (s && s.harmony === h) tri = s.tri & ~on;
      for (let u = 0; u < n; u++) if ((tones >> u) & 1) for (let l = u + 1; l < n; l++) if ((tones >> l) & 1 && abs(pitches[u] - pitches[l]) % 12 === 6) tri |= (1 << u) | (1 << l);
    }
    return { up: s, k: e.k, notes, born, harmony: h, chord: h.chord, cost, P: pitches, S: tied, on, tones, tri, duties: owed, crossed,
      uneven: low && high ? (s && s.uneven >= 0 ? s.uneven : e.t) : -1, green: s?.green ?? 0, tracks: null, open: s?.open ?? 0 };
  }

  /** §43: which pairs form a perfect fifth or octave at the last barline. Beginnings that differ in it have different futures. */
  function perfectPairs(pitches) {
    let sig = 0;
    for (let u = 0; u < n; u++) for (let l = u + 1; l < n; l++) { const semi = pitches[u] && pitches[l] ? abs(pitches[u] - pitches[l]) % 12 : 1; sig = sig * 3 + (semi === 0 ? 1 : semi === 7 ? 2 : 0); }
    return sig;
  }

  // --- the ways ahead ------------------------------------------------------------------------------------

  // The voices on the chart: whole and tied notes. Where only two or three voices sing there is room for all of them, except
  // for quarters beside syncopations: together they have so many ways that the chart would leave out most.
  const few = n <= 3 && !song && !hasFlorid && !['sp3', 'sp4'].every(role => voices.some(v => v.role === role));
  const slow = voices.reduce((bits, v) => bits | (v.role === 'sp1' || v.role === 'sp4' || (few && !v.given) ? 1 << v.v : 0), 0);
  /**
   * What the chords and some of the voices (bits) have come to, as one number: beginnings that agree in it have the same
   * ways ahead for these voices. EXACT: as good as certain. OUTLINE: as far as the last two notes tell. MIXED: exact for
   * whole notes only, whose leaps take many bars to balance. PITCHES: by the last note alone.
   */
  let grain = MIXED; // how closely the chart of the slow voices looks
  function partKey(bits, detail, s, h, picked) {
    let a = h.pair, b = 7;
    if (bits) for (let v = 0; v < n; v++) if ((bits >> v) & 1) {
      const note = picked?.[v] ?? s?.notes[v] ?? null;
      const sig = !note ? 0 : detail === PITCHES ? note.pitch : detail === OUTLINE || (detail === MIXED && voices[v].role !== 'sp1') ? note.outline : note.sig;
      a = Math.imul(a ^ sig, 0x01000193); b = (Math.imul(b, 31) + sig) | 0;
    }
    return (a >>> 0) * 2097152 + (b & 2097151);
  }
  /**
   * The given line, the chords and some of the voices by themselves, from the first moment to the last. Returns for every
   * moment what the best way to the end costs from each kind of beginning that has one. `guess` tells what it will cost
   * by what is known already (undefined: there is no way), `most` how many beginnings go on at each moment.
   * `complete`: nothing was left out, so what is missing leads nowhere.
   */
  function* chart({ bits, detail = EXACT, most, guess = null, over }) {
    const levels = [];
    let here = [null], complete = detail === EXACT, cut = false, steps = 0;
    crew = bits; whole = voices.every(v => v.given || (bits >> v.v) & 1);
    for (const e of events) {
      const found = new Map();
      for (const from of here) {
        const s = from?.state ?? null, soFar = s ? s.cost : 0;
        const add = (h, cost, picked) => {
          const key = partKey(bits, detail, s, h, picked), old = found.get(key);
          if (!old) {
            const left = guess ? guess(e.k, s, h, picked) : 0;
            found.set(key, left === undefined ? null : { key, cost, left, from: s, harmony: h, picked, duties, ways: from ? [from, cost - soFar] : [], state: null, ahead: Infinity });
          } else {
            if (from) old.ways.push(from, cost - soFar);
            if (cost < old.cost) { old.cost = cost; old.from = s; old.harmony = h; old.picked = picked; old.duties = duties; }
          }
        };
        if (!continueState(s, e, (_, h, cost) => add(h, cost, chosen.slice(0, n)))) add(s.harmony, s.cost, null);
        if ((++steps & 31) === 0) yield;
      }
      let list = [...found.values()].filter(Boolean);
      if (list.length > most) { // the best ones, but of every pair of chords
        const count = new Map();
        for (const node of list.sort((x, y) => x.cost + x.left - y.cost - y.left)) { const c0 = count.get(node.harmony.pair) ?? 0; count.set(node.harmony.pair, c0 + 1); node.order = node.cost + node.left + c0 * PLACE; }
        list.sort((x, y) => x.order - y.order); list.length = most; complete = false; cut = true;
      }
      for (const node of list) node.state = node.picked ? makeState(node.from, e, node.harmony, node.cost, node.picked, node.duties) : node.from;
      levels.push(list); here = list;
      if (!list.length) break;
      if (over()) { complete = false; break; }
    }
    crew = -1; whole = true;
    const reached = levels.length === events.length && here.length > 0;
    for (const node of here) node.ahead = reached ? 0 : Infinity;
    for (let k = levels.length - 1; k > 0; k--) for (const node of levels[k]) if (node.ahead < Infinity) {
      for (let i = 0; i < node.ways.length; i += 2) { const ahead = node.ahead + node.ways[i + 1]; if (ahead < node.ways[i].ahead) node.ways[i].ahead = ahead; }
    }
    const best = here.reduce((x, y) => !x || y.cost < x.cost ? y : x, null);
    return { reached, complete, cut, blocked: reached ? null : events[levels.length - 1].t, nodes: levels, licences: best?.state.notes.reduce((sum, note) => sum + (note?.licences ?? 0), 0) ?? 0,
      levels: levels.map(list => new Map(list.filter(node => node.ahead < Infinity).map(node => [node.key, node.ahead]))) };
  }
  /**
   * What lies ahead for the slow voices (whole and tied notes) and the chords. In them one bar decides about the next;
   * a search that only sees what lies behind it would notice too late that they cannot arrive. First the chords alone,
   * then every voice in whole notes by itself, then all of them together, twice if they are many, each step led by the
   * ones before.
   */
  function* waysAhead(most, over) {
    const chords = yield* chart({ bits: 0, most: Infinity, over });
    chords.nodes = null; // only the costs are needed from here on
    const base = (k, s, h, picked) => chords.levels[k].get(partKey(0, EXACT, s, h, picked)), alone = [];
    if (!chords.reached || !slow) return { ...chords, guess: null, ahead: base };
    for (let v = 0; v < n; v++) if (voices[v].role === 'sp1' && slow !== 1 << v) {
      const one = yield* chart({ bits: 1 << v, most, guess: base, over });
      if (!one.reached) return one;
      alone.push({ bits: 1 << v, levels: one.levels, cut: one.cut });
    }
    const guess = (k, s, h, picked) => {
      const least = base(k, s, h, picked);
      if (least === undefined) return undefined;
      let sum = least;
      for (const { bits, levels, cut } of alone) {
        const cost = levels[k].get(partKey(bits, EXACT, s, h, picked));
        sum += cost !== undefined ? cost - least : cut ? UNSEEN : HOPELESS;
      }
      return sum;
    };
    let all = yield* chart({ bits: slow, detail: grain, most, guess, over });
    if (all.cut) {
      // Once more, led by what the first round learned about the chords and the last note of each voice.
      const near = all.levels.map(() => new Map()), first = all;
      first.nodes.forEach((list, k) => { for (const node of list) if (node.ahead < Infinity) { const key = partKey(slow, PITCHES, node.from, node.harmony, node.picked), old = near[k].get(key); if (old === undefined || node.ahead < old) near[k].set(key, node.ahead); } });
      first.nodes = null;
      const second = yield* chart({ bits: slow, detail: grain, most, over, guess: (k, s, h, picked) => {
        const left = guess(k, s, h, picked);
        if (left === undefined || !first.reached) return left;
        const seen = near[k].get(partKey(slow, PITCHES, s, h, picked));
        return seen === undefined ? left + UNSEEN : Math.max(left, seen);
      } });
      if (second.reached) {
        for (const [k, level] of (first.reached ? first.levels : []).entries()) for (const [key, ahead] of level) if (!(second.levels[k].get(key) <= ahead)) second.levels[k].set(key, ahead);
        all = { ...second, cut: true, licences: first.reached ? Math.min(first.licences, second.licences) : second.licences };
      }
    }
    all.nodes = null;
    all.levels.forEach((level, k) => { for (const [key, ahead] of level) net[k].set(key, ahead); });
    return { ...all, guess, ahead: (k, s, h, picked) => {
      const cost = all.levels[k].get(partKey(slow, grain, s, h, picked));
      if (cost !== undefined) return cost;
      const left = guess(k, s, h, picked);
      return left === undefined ? undefined : left + (all.cut ? UNSEEN : HOPELESS);
    } };
  }

  let net = null; // what lies ahead of the slow voices, by moment and way; Infinity: nothing
  const givenOnes = voices.reduce((bits, v) => bits | (v.given ? 1 << v.v : 0), 0), slowOnly = voices.every(v => v.given || (slow >> v.v) & 1);
  let explored = 0, limit = 0;
  /** The same beginning without its quick voices. */
  function slowPart(s) {
    if (slowOnly) return s;
    const part = givenOnes | slow, only = (list, none) => list.map((x, v) => (part >> v) & 1 ? x : none), sounding = only(s.P, 0);
    let low = false, high = false;
    for (let v = 0; v < n; v++) if (sounding[v]) { const register = getVoiceRegister(ids[v], sounding[v], ranges); if (register === 0) low = true; else if (register === 2) high = true; }
    return { ...s, notes: only(s.notes, null), P: sounding, S: only(s.S, 0), on: s.on & part, tones: s.tones & part, tri: s.tri & part, duties: 0, uneven: low && high ? s.uneven : -1, tracks: null };
  }
  /**
   * What the best way to the end that is found first costs the slow voices from this beginning on (Infinity: there is
   * none; NaN: not found out yet). The chart knows its own ways; where the search takes others, the chart grows from
   * there. Every way is followed only once.
   */
  function onward(s, k, guess) {
    if (k === events.length - 1) return 0;
    const key = partKey(slow, grain, s, s.harmony, null), known = net[k].get(key);
    if (known !== undefined) return known;
    if (explored >= limit) return NaN;
    explored++;
    const e = events[k + 1], kids = new Map(), was = crew, all = whole;
    crew = slow; whole = slowOnly;
    const moved = continueState(s, e, (_, h, cost) => {
      const picked = chosen.slice(0, n), id = partKey(slow, grain, s, h, picked), old = kids.get(id);
      if (!old || cost < old.cost) kids.set(id, { id, cost, step: cost - s.cost, harmony: h, picked, duties });
    });
    crew = was; whole = all;
    let best = Infinity, sure = true;
    if (!moved) { best = onward(s, k + 1, guess); sure = !Number.isNaN(best); }
    else {
      const open = [];
      for (const kid of kids.values()) {
        const ahead = net[k + 1].get(kid.id);
        if (ahead !== undefined) best = Math.min(best, kid.step + ahead);
        else { const left = k + 1 === events.length - 1 ? 0 : guess(k + 1, s, kid.harmony, kid.picked); if (left !== undefined) { kid.order = kid.step + left; open.push(kid); } }
      }
      open.sort((x, y) => x.order - y.order);
      let more = CLOSER; // once a way is known, a few others may still be better
      for (const kid of open) {
        if (best < Infinity && (kid.order >= best || more-- <= 0)) break;
        const ahead = onward(makeState(s, e, kid.harmony, kid.cost, kid.picked, kid.duties), k + 1, guess);
        if (Number.isNaN(ahead)) { sure = false; break; }
        best = Math.min(best, kid.step + ahead);
      }
    }
    if (sure || best < Infinity) net[k].set(key, best); else return NaN;
    return best;
  }

  // --- the search ----------------------------------------------------------------------------------------

  /**
   * width: how many beginnings go on together; enough: how many finished settings are wanted; tries, deadline: how
   * many continuations and how much time there is; extra: how many more licences than the slow voices need by
   * themselves, but never more than `atMost`; map: how many beginnings of the slow voices the first look charts.
   *
   * Every beginning is continued before it is kept: one that leads nowhere takes no place away from the others.
   * What finds no place waits. When nothing leads on any more, the search goes back to what waits: first a
   * little way, then twice as far each time, because the reason for a dead end often lies bars before it. Sounds
   * that were already followed count as repeated, so each attempt takes a different way. In the end everything
   * has been tried, unless the time runs out.
   *
   * The chart of the slow voices leaves things out and takes similar beginnings for the same. When the search comes to
   * nothing on it before its time is up, it starts again with a closer look, and what seemed hopeless waits at the end
   * of the line instead of being dropped.
   *
   * `stall`: for a quick try, which ends when nothing has led any further for so long (ms) and for half as long as the
   * way there took, and which does not start again.
   * A generator, so that whoever runs it can pause or stop it: it yields many times a second.
   */
  function* writing({ tries = Infinity, deadline = Infinity, stall = Infinity, map = LOOKS[0].map, onProgress = null, ...options } = {}) {
    const report = { tried: 0, judged: 0, back: 0, deepest: 0, reached: 0, blocked: null, of: events.length, noWay: false, hopeless: false, complete: false };
    let began = 0, moved = Infinity; // when the writing began, and when it last got further
    const isQuick = stall < Infinity, isStuck = () => Date.now() - moved > Math.max(stall, (moved - began) / 2);
    const isLate = () => report.tried > tries || Date.now() > deadline || (isQuick && isStuck()), over = () => made > MEMORY || isLate();
    let ways = UNGUIDED, settings = null;
    for (const look of LOOKS) {
      made = 0; for (const voice of voices) voice.roots.clear(); // the whole memory for this look
      if (look.map) {
        const before = { grain, net };
        grain = look.grain; net = events.map(() => new Map());
        const chart = yield* waysAhead(look === LOOKS[0] ? map : look.map, over);
        report.noWay = !chart.reached;
        if (!report.deepest) report.blocked = chart.blocked;
        report.hopeless = chart.complete && (report.noWay || chart.licences > (options.atMost ?? Infinity));
        if (chart.reached) ways = chart; else ({ grain, net } = before);
        if (report.hopeless && (chart.reached || pure)) break; // without chords there is nothing to look for
      }
      if (isQuick) began = moved = Date.now();
      if (!report.noWay || look.apart) settings = yield* writingOnce({ ...options, onProgress: isQuick ? (k, of) => { moved = Date.now(); onProgress?.(k, of); } : onProgress }, look, ways, report, over);
      if (settings || isLate() || isQuick) break;
    }
    return { settings: settings ?? [], report };
  }
  const UNGUIDED = { licences: 0, guess: null, ahead: () => 0 };
  /** One look; null when it has come to nothing before its time was up. */
  function* writingOnce({ width = 100, enough = 1, extra = 0, atMost = Infinity, onProgress = null, onFollow = null }, { careful = false, apart = false }, ways, report, over) {
    const budget = Math.min(ways.licences + extra, atMost), began = Date.now(), finishedStates = [], levels = events.map(() => ({ items: [], at: 0, followed: new Set(), heard: new Map(), lanes: new Map() }));
    let hits = [], growing = 0, lost = false;
    const collect = (s, h, cost, picked) => { report.tried++; hits.push({ cost: noise ? cost + random() * noise : cost, from: s, harmony: h, picked, duties, key: 0, here: 0, lane: 0, ahead: 0, order: 0 }); };
    const take = (s, h, cost) => collect(s, h, cost, chosen.slice(0, n));
    /** All ways on from this beginning at moment e, in `hits`. */
    const expand = (s, e) => { hits = []; if (!continueState(s, e, take)) collect(s, s.harmony, s.cost, null); return hits.length; };

    /** Two keys: beginnings with the same `key` have the same future, those with the same `here` sound alike at this moment. */
    const identify = (item, e) => {
      const { from: s, harmony: h, picked } = item, barline = e.offset === 0;
      let h1 = h.pair, h2 = (barline || !s ? 0 : s.open) + item.duties * 7 + (s && s.uneven >= 0 ? e.t - s.uneven : 0), here = h.pair;
      for (let v = 0; v < n; v++) {
        const note = picked?.[v] ?? s?.notes[v] ?? null, sig = !note ? 0 : apart ? note.line : note.sig;
        h1 = Math.imul(h1 ^ sig, 0x01000193); h2 = (Math.imul(h2, 31) + sig) | 0;
        here = (here * 131 + (voices[v].given ? e.given[v] : note ? note.pitch : 0)) % 1099511627689;
      }
      item.key = (h1 >>> 0) * 2097152 + (h2 & 2097151); item.here = here;
    };
    /** What the slow voices still need from here on; undefined when they cannot arrive. */
    const aheadOf = (item, k) => {
      const ahead = chartedAhead(item, k);
      return ahead === undefined && careful && ways.guess && ways.guess(k, item.from, item.harmony, item.picked) !== undefined ? HOPELESS : ahead;
    };
    const chartedAhead = (item, k) => {
      const { from: s, harmony: h, picked } = item;
      if (!ways.guess) return ways.ahead(k, s, h, picked);
      let ahead = net[k].get(partKey(slow, grain, s, h, picked));
      if (ahead === undefined && ways.guess(k, s, h, picked) !== undefined) {
        const now = Date.now(); // at most this part of the time goes into the chart
        if (growing < 1000 + SHARE * (now - began)) {
          limit = explored + GROWTH;
          ahead = onward(slowPart(picked ? makeState(s, events[k], h, item.cost, picked, item.duties) : s), k, ways.guess);
          growing += Date.now() - now;
        }
        if (ahead === undefined || Number.isNaN(ahead)) ahead = ways.ahead(k, s, h, picked);
      }
      return ahead === Infinity ? undefined : ahead;
    };
    /** Adds new ways to those that already wait at this level; the best one of each kind, the most promising first. */
    function* arrange(k, found) {
      const level = levels[k], best = new Map(), open = [];
      for (const [i, item] of found.entries()) {
        if ((i & 255) === 255) yield;
        identify(item, events[k]);
        const ahead = aheadOf(item, k);
        if (ahead === undefined) { if (slow) lost = true; continue; }
        item.ahead = ahead;
        if (plan.licence && item.cost + ahead >= (budget + 1) * LICENCE) { lost = true; continue; }
        open.push(item);
      }
      for (const list of [level.items.slice(level.at), open]) for (const item of list) {
        const old = best.get(item.key);
        if ((!old || old.cost > item.cost) && !level.followed.has(item.key)) best.set(item.key, item);
      }
      const items = [...best.values()].sort((x, y) => x.cost + x.ahead - y.cost - y.ahead), count = new Map(), crowded = new Map();
      for (const item of items) {
        const c0 = count.get(item.here) ?? level.heard.get(item.here) ?? 0; count.set(item.here, c0 + 1);
        item.lane = partKey(slow, OUTLINE, item.from, item.harmony, item.picked);
        const c1 = crowded.get(item.lane) ?? level.lanes.get(item.lane) ?? 0; crowded.set(item.lane, c1 + 1);
        item.order = item.cost + item.ahead + c0 * SPREAD + c1 * CROWD;
      }
      items.sort((x, y) => x.order - y.order);
      if (items.length > WAITING * width) { items.length = WAITING * width; lost = true; }
      level.items = items; level.at = 0;
    }
    const waiting = k => levels[k].at < levels[k].items.length;

    expand(null, events[0]);
    yield* arrange(0, hits);
    for (let k = 0, far = 1; ;) {
      const e = events[k], barline = e.offset === 0, after = events[k + 1] ?? null, level = levels[k], next = [];
      let kept = 0;
      if (k > report.deepest) { report.deepest = k; report.reached = e.t; report.blocked = events[k + 1]?.t ?? null; far = 1; onProgress?.(k + 1, events.length); }
      while (waiting(k) && kept < width) {
        if ((level.at & 15) === 15) { yield; if (over()) return outcome(); }
        const item = level.items[level.at]; level.items[level.at++] = null;
        level.followed.add(item.key); level.heard.set(item.here, (level.heard.get(item.here) ?? 0) + 1); level.lanes.set(item.lane, (level.lanes.get(item.lane) ?? 0) + 1);
        const s = item.picked ? makeState(item.from, e, item.harmony, item.cost, item.picked, item.duties) : item.from;
        if (barline) s.open = perfectPairs(s.P);
        if (after && !expand(s, after)) continue;
        if (barline || !after) {
          const { cost } = s;
          report.judged++;
          if (!isClean(s, e)) continue;
          onFollow?.(s, e);
          if (after) for (const hit of hits) hit.cost += s.cost - cost;
          else finishedStates.push(s);
        }
        kept++;
        if (after) for (const hit of hits) next.push(hit);
      }
      if (finishedStates.length >= enough) return outcome();
      if (after && kept) { yield* arrange(k + 1, next); if (waiting(k + 1)) { k++; continue; } }
      // Nothing leads on from here.
      report.back++;
      let to = Math.max(0, k - far);
      far = far > k ? 1 : far * 2;
      while (to >= 0 && !waiting(to)) to--;
      if (to < 0) for (to = 0; to < events.length && !waiting(to);) to++;
      if (to >= events.length) { report.hopeless = careful && !lost; report.complete = apart && !lost; return report.complete || finishedStates.length ? outcome() : null; }
      k = to;
    }
    function outcome() {
      finishedStates.sort((x, y) => x.cost - y.cost);
      return finishedStates.map(finished);
    }
  }
  /** The same without a pause. */
  function write(options) {
    const search = writing(options);
    for (;;) { const { done, value } = search.next(); if (done) return value; }
  }

  function finished(s) {
    const { voices: tracks } = scoreOf(s);
    return { voices: Object.fromEntries(voices.map(v => [v.id, { role: v.part, notes: tracks[v.id].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })) }])),
      harmonies: writtenOut(s.harmony).list.map(({ chord: ch, startStep, endStep }) => ({ chord: ch, startStep, endStep })), cost: s.cost, green: s.green, licences: s.notes.reduce((sum, note) => sum + (note?.licences ?? 0), 0) };
  }

  /** What a beginning sounds like, for a preview: the notes of every voice and the chords. */
  function sketch(s) {
    const { voices: tracks, harmonies } = scoreOf(s);
    return { ...score, voices: tracks, harmonies: harmonies.filter(h => h.startStep < s.harmony.end) };
  }

  /** For tests: whether a finished score would have been found, and if not, which rule stands in the way at which moment. */
  function follow(target, judgeAll = true, all = false, path = false) {
    let s = null;
    const faults = [], passed = [];
    for (const e of events) {
      const h = target.harmonyAtStep[e.t], at = voices.map(v => target.voices[v.id].atStep[e.t]);
      const only = { chord: h?.chord, chordEnd: h?.endStep, pitches: at.map(x => x?.pitch ?? 0), lengths: at.map(x => x?.span.durationSteps ?? 0), reason: null };
      let hit = null;
      if (!continueState(s, e, (from, node, cost) => { hit = makeState(from, e, node, cost, chosen.slice(0, n), duties); }, only)) hit = s;
      if (!hit && all) { // go on as if nothing had happened, to see every objection
        faults.push(`T${e.bar + 1}/${e.offset / quarter + 1} ${only.reason}`);
        hit = forced(s, e, only);
      }
      if (!hit) return { k: e.k, t: e.t, reason: only.reason ?? 'unbekannt', of: events.length };
      if (!all && (judgeAll || e.offset === 0 || e.next >= total) && !isClean(hit, e)) return { k: e.k, t: e.t, reason: 'Prüfer', of: events.length };
      if (e.offset === 0) hit.open = perfectPairs(hit.P);
      s = hit; passed.push({ s, e });
    }
    return path ? passed : all ? faults : null;
  }

  function forced(s, e, only) {
    const opensNow = !s || s.harmony.end === e.t, span = opensNow ? spans.get(e.t).find(x => x.end === only.chordEnd) : null;
    const h = opensNow ? harmonyAfter(s?.harmony ?? null, span, only.chord) : s.harmony, picked = new Array(n).fill(null);
    for (const { v, given, isBass } of voices) {
      const note = s?.notes[v] ?? null;
      if (given || !only.pitches[v] || (note && note.end > e.t)) continue;
      picked[v] = new Note(note, e.t, only.lengths[v], only.pitches[v], has(h.chord, only.pitches[v]), only.pitches[v] % 12 === h.chord.rootPc, false, note ? Math.min(2, h.index - s.born[v]) : 0, isBass);
    }
    return makeState(s, e, h, 0, picked, 0);
  }

  return { write, writing, follow, sketch, plan };
}

const CLOSER = 1, GROWTH = 500, SHARE = 0.4; // how the chart grows: ways compared beyond the first one, steps for one question, part of the time
const EXACT = 0, OUTLINE = 1, MIXED = 2, PITCHES = 3; // how closely the slow voices are told apart, see partKey
/**
 * How the search looks ahead, look after look. `map`: how many beginnings of the slow voices are charted at each moment.
 * `careful`: what the chart holds to be hopeless is tried too, in the end. When that comes to nothing the case is as good
 * as `hopeless`. `apart`: no two beginnings pass for the same any more; that search is `complete`.
 */
const LOOKS = [{ grain: MIXED, map: 1000 }, { grain: EXACT, map: 50000, careful: true }, { careful: true, apart: true }];
const UNSEEN = 100, HOPELESS = 5e6; // for a way of the slow voices that the charts do not know, and one that most likely cannot be
const PLACE = 0.2; // how much each further beginning with the same chords has to be better to be charted
const SPREAD = 6, CROWD = 0.3; // the same for what is followed: per beginning that sounds alike now, and per one with the same slow voices
const WAITING = 8; // beginnings that may wait at each moment, as a multiple of the width
const MEMORY = 1.5e6; // notes that may be remembered at a time
const LICENCE = 1e5; // keeps to the values asked for wherever that is possible
// For points of imitation: what the values of species 5 cost (by eighths), a whole bar without motion, moments in which nobody or
// everybody moves, a third bar in the same rhythm, eighths in two voices, a close with a suspension; how many notes of each voice are tried when several move.
const VALUE_COST = { 1: 1.5, 3: 2, 4: 0.5, 6: 0.5, 8: 1.5 }, WHOLE_COST = 9, IDLE = 9, MONOTONE = 15, TOGETHER = 6, QUICK_PAIR = 4, CLAUSE = 30, NO_TIE = 70, NO_CLOSE = 110, NO_FALL = 25, NO_RAISE = 30, TWO_THIRDS = 25, ROOM = [0, 60, 22, 12, 9, 7];
/** What the close of a finished score lacks of the close of the time, weighed as in `flowCost`. */
export function closeCost({ voices, activeVoiceIds, harmonies, keyCtx }) {
  const { startStep: from, endStep: end } = harmonies.at(-2), lines = activeVoiceIds.map(id => voices[id].notes).filter(notes => notes.length > 1 && notes.at(-1).startStep === end);
  const rise = notes => notes.at(-1).pitch % 12 === keyCtx.root ? notes.at(-1).pitch - notes.at(-2).pitch : 0, up = lines.filter(notes => rise(notes) === 1 || rise(notes) === 2);
  const isTied = ([held, note, last]) => held?.pitch === last.pitch && held.startStep < from && held.startStep + held.durationSteps > from && held.startStep + held.durationSteps === note.startStep;
  return (up.some(notes => isTied(notes.slice(-3))) ? 0 : up.length ? NO_TIE : NO_CLOSE) + (keyCtx.fictaRaised7Pc != null && !up.some(notes => rise(notes) === 1) ? NO_RAISE : 0)
    + (lines.some(notes => rise(notes) === -1 || rise(notes) === -2) ? 0 : NO_FALL);
}
const OF_A_LINE = /^[RYG](2[1-9]|3[12])_/; // findings about a single line: §21 to §32
const GREEN = 0.14; // what a green finding of the validator weighs beside the costs of this search

/** For every pitch class the set (as bits) of those that form a false relation with it in this key (§36). */
function chromaticPairs(keyCtx) {
  const table = new Array(12).fill(0);
  const pair = (a, b) => { if (a != null && b != null) { table[a] |= 1 << b; table[b] |= 1 << a; } };
  if (keyCtx.isMinor) { pair(keyCtx.natural6Pc, keyCtx.raised6Pc); pair(keyCtx.natural7Pc, keyCtx.raised7Pc); }
  if (keyCtx.musicaFicta) { pair(keyCtx.natural7Pc, keyCtx.fictaRaised7Pc); pair(keyCtx.baseScalePcs[2], keyCtx.fictaPicardyPc); }
  return table;
}
