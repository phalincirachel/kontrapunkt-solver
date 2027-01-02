/**
 * The two wishes of the user about the entries of the voices.
 *
 * `imitation`: every voice enters with the beginning of the given line (its soggetto, soggetto.js) and goes along with it
 * for as long as that goes well, at least for four notes; then it sings on freely. All voices are written together around
 * these answers (writer.js), because hardly any finished setting has room for them. Where the entries need more time, the
 * given line sings on for some bars. Several writers set out at once, each with a length and a continuation of its own.
 *
 * `allowInternalRests`: one rest within a voice, a yellow finding by §18. Before an answer it lets a voice sing from the
 * first bar on; by itself it is written into the setting in the same way, or cut out of the finished one.
 */
import { buildPiece, replaceVoiceInPiece } from '../theory/score.js';
import { FLORID_STEPS_PER_QUARTER, VOCAL_RANGES } from '../theory/constants.js';
import { measureRhythm } from '../theory/floridRhythm.js';
import { shortBars, timeBounds } from '../theory/meter.js';
import { LEAST_ANSWER, continuationsOf, followsSubject, returnsOf, shapesOf, staffPosition, subjectOf } from '../theory/soggetto.js';
import { isSongLine } from '../theory/phrase.js';
import { validatePiece } from './judge.js';
import { motifReply, preservesTexture, review } from './variants.js';
import { computeMusicalityPenalty } from './musicality.js';
import { scorePreview } from './preview.js';
import { profileRank } from './profileSearch.js';
import { canRefine, refineFinalists, styleOf } from './refine.js';
import { fairCopy, faultsOfMelody, nameOf, pageOf, writeOnce } from './rewrite.js';
import { createWriter } from './writer.js';
import { evaluateProfile } from '../validator/ruleProfile.js';

const given = track => track.role === 'cantus' || track.role === 'melody';
const lineOf = piece => piece.activeVoiceIds.find(id => given(piece.voices[id]));
const isSong = piece => isSongLine(piece.voices[lineOf(piece)].notes, timeBounds(piece).bar);
const answering = (piece, silent = []) => piece.activeVoiceIds.filter(id => !given(piece.voices[id]) && !silent.includes(id));
const plainNote = ({ pitch, spelling, startStep, durationSteps }) => ({ pitch, ...(spelling ? { spelling } : {}), startStep, durationSteps });

function checkCancel(options) {
  if (options.shouldCancel?.()) throw new Error('Abgebrochen.');
}

// --- what a helper does -----------------------------------------------------------------------------------

/**
 * How each voice shall answer, from what it could sing at all: the beginning of the line as it stands, else after an
 * upbeat, else in contrary motion or a turn from further on. `wide`: whatever it could sing. So may tied notes at once where
 * others answer too: they can hardly rise by step. Null when one of them cannot.
 */
function answersOf(page, silent, wide, rest = null) {
  const by = Object.fromEntries(silent.map(id => [id, null])), writer = createWriter(page, { sparing: true, lowest: false, answers: { least: LEAST_ANSWER, by }, rest });
  const several = answering(page, silent).length > 1;
  const plain = writer.shapes.reduce((bits, { from, inverted }, i) => bits | (from || inverted ? 0 : 1 << i), 0), others = 2 ** writer.shapes.length - 1 - plain;
  for (const id of answering(page, silent)) {
    const isFree = wide || (page.voices[id].role === 'sp4' && several), upbeats = ['sp1', 'sp4', 'sp5', 'iso'].includes(page.voices[id].role) ? 0 : UPBEAT;
    let mask = writer.singable(id, plain), upbeat = 0;
    if (!mask && upbeats) { mask = writer.singable(id, plain, upbeats); upbeat = upbeats; }
    if (rest?.voice === id && !mask) return null; // no rest for anything less than the beginning itself
    if (!mask || isFree) { const more = writer.singable(id, others); if (!mask) upbeat = 0; mask |= more; }
    if (!mask) return null;
    by[id] = { mask, upbeat: wide ? upbeats : upbeat, isPlain: (mask & plain) > 0 };
  }
  return { least: LEAST_ANSWER, by };
}

/** How a voice in species 5 may sing its answer: the entries of §18, each with the bars of §21 that follow best. `held`: tied over. */
const FLORID_ANSWERS = [
  [[4], [4, 4], [4, 4]], [[2, 2, 2], [4, 4]], // in halves, in quarters
  [[2], [4, 2, 2]], [[2, 4], { held: [2, 2, 2, 2] }], [[4], { held: [2, 2, 2, 2] }], // after an upbeat, with a syncopation, with a long first note
];
const FLORID_ANSWERS_3_4 = [[[2, 2], [2, 2, 2]], [[2], [2, 2, 2]], [[4], [2, 2, 2]]];

/** The rhythm of a voice in species 5 that rests until it answers in this bar. Then follows what it was given for the other bars. */
function floridEntry(page, id, entry, answer) {
  const { bar } = timeBounds(page), three = bar === 3 * page.stepsPerQuarter, bars = [];
  for (let m = entry; m < page.measures; m++) {
    const own = answer[m - entry], { lengths, rest, tieIn } = own ? { lengths: own.held ?? own, tieIn: Boolean(own.held) } : measureRhythm(page.voices[id], m, page.stepsPerQuarter, page.meter);
    bars.push(own || (lengths.length && !rest) ? { lengths, tieIn } : { lengths: three ? [4, 2] : [4, 4] });
  }
  return floridNotes(page, bars, entry);
}

/** Notes (of any pitch) for these bars of species 5, counted in eighths, the first of them in measure `entry`. */
function floridNotes(page, bars, entry) {
  const { bar } = timeBounds(page), scale = FLORID_STEPS_PER_QUARTER / page.stepsPerQuarter, full = bar * scale, three = full === 6, notes = [];
  for (const [i, { lengths, tieIn }] of bars.entries()) {
    let at = (entry + i + 1) * full - lengths.reduce((sum, length) => sum + length, 0);
    for (const [j, length] of lengths.entries()) {
      if (!j && tieIn && bars[i - 1]?.lengths.at(-1) >= (three ? 2 : 4)) notes.at(-1).durationSteps += length; // tied over as before
      else notes.push({ pitch: 60, startStep: at, durationSteps: length });
      at += length;
    }
  }
  return notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep: startStep / scale, durationSteps: durationSteps / scale }));
}

const withNotes = (page, notes) => buildPiece({ ...page, voices: Object.fromEntries(page.activeVoiceIds.map(id => [id, { role: page.voices[id].role, notes: notes[id] ?? page.voices[id].notes.map(plainNote) }])) });

/**
 * The places where this voice could enter in species 5, or come back after a rest, and what belongs to them. `pick` takes
 * one of them after the other, far apart, that keeps off the other entries (`starts`) and where the voice can answer. Only
 * then is it found out what can be sung there (`answer`), which takes time. `free`: it answers nothing.
 */
function entriesOf(page, id, { wide, rests, free }) {
  const others = answering(page).filter(other => other !== id), { bar } = timeBounds(page), quarter = page.stepsPerQuarter ?? 1, found = [];
  const consider = (start, notes, rest) => found.push({ start, notes, rest, answer: free ? null : undefined });
  const answerOf = entry => entry.answer === undefined ? (entry.answer = answersOf(entry.notes ? withNotes(page, { [id]: entry.notes }) : page, others, wide, entry.rest)?.by[id] ?? false) : entry.answer;
  if (rests) {
    // §18: at most a whole bar long, never in the cadence, and not before the voice has sung a phrase.
    const { role } = page.voices[id], three = bar === 3 * quarter, value = free ? 0 : role === 'sp1' ? bar : role === 'sp2' && !three ? 2 * quarter : quarter, unit = role === 'sp1' ? bar : three ? quarter : 2 * quarter;
    const phrase = role === 'sp1' ? 3 * bar : bar * 3 / 2;
    for (let end = 2 * bar; end < (page.measures - 2) * bar && end + LEAST_ANSWER * value <= (page.measures - 2) * bar; end += unit) for (let length = unit; length <= bar; length += unit) {
      if (end - length >= phrase) consider(end, null, { voice: id, startStep: end - length, endStep: end });
    }
  } else for (let entry = 1; entry + 2 < page.measures; entry++) for (const answer of bar === 3 * quarter ? FLORID_ANSWERS_3_4 : FLORID_ANSWERS) {
    if (entry + answer.length >= page.measures) continue; // the cadence is free
    const notes = floridEntry(page, id, entry, answer);
    consider(notes[0].startStep, notes, null);
  }
  return { pick(turn, starts) {
    const open = found.filter(({ start, answer }) => answer !== false && starts.every(other => Math.abs(other - start) >= bar / 2));
    let second = null;
    for (let k = 0, at = turn * (open.length % 7 ? 7 : 5); k < open.length && !(second && k >= LOOK_FOR_PLAIN); k++) {
      const entry = open[(at + k) % open.length], answer = answerOf(entry);
      if (answer === null || answer && (wide || answer.isPlain)) return entry;
      if (answer) second ??= entry;
    }
    return second;
  } };
}
const LOOK_FOR_PLAIN = 8; // places that are looked at for the plain beginning before something else will do

/** Writes one page with answers. Species 5 and a voice with a `rest` set out from several entries, one after the other. */
async function writeAnswers(page, { silent = [], wide = false, rest = null, seconds, seed = 1, ...way }, hooks) {
  const until = Date.now() + seconds * 1000, special = answering(page).filter(id => id === rest || (page.voices[id].role === 'sp5' && !silent.includes(id)));
  const write = (paper, answers, more) => writeOnce(paper, { ...way, ...more, seed, answers }, hooks), left = () => Math.max(1, (until - Date.now()) / 1000), none = { settings: [], exhausted: true };
  const usual = answersOf(page, [...silent, ...special], wide); // the other voices do not depend on the entries of these
  if (!usual) return none;
  if (!special.length) return write(page, usual, { seconds: left() });
  const entries = special.map(id => entriesOf(page, id, { wide, rests: id === rest, free: silent.includes(id) }));
  let result = none;
  for (let turn = seed - 1; Date.now() < until && !result.settings.length && !hooks.shouldCancel?.(); turn++) {
    const notes = {}, by = { ...usual.by }, starts = [];
    let silence = null;
    for (const [i, id] of special.entries()) {
      const entry = entries[i].pick(turn + 3 * i, starts);
      if (!entry) return turn < seed + 3 ? none : result;
      if (entry.notes) notes[id] = entry.notes;
      silence ??= entry.rest; by[id] = entry.answer; starts.push(entry.start);
    }
    for (const id of silent) by[id] = null;
    result = await write(withNotes(page, notes), silent.length === answering(page).length ? null : { least: LEAST_ANSWER, by }, { seconds: Math.min(ONE_ENTRY, left()), rest: silence });
    if (result.settings.length && silence) for (const setting of result.settings) setting.rest = silence;
  }
  return result;
}

/** Entry point of a helper worker. */
export const runAnswerTask = ({ page, options }, shouldCancel) => writeAnswers(page, options, { shouldCancel });

const UPBEAT = 4; // quarters that may precede the answer where a species cannot begin with it
const ONE_ENTRY = 1.2; // seconds for one entry of a voice in species 5 or after a rest: where it is a good one this is soon found

// --- imitation ----------------------------------------------------------------------------------------------

/**
 * `piece` with a given line that sings on for these tones. Voices in species 5 keep their rhythm, the cadence moves to
 * the new end.
 */
function lengthened(piece, tones) {
  if (tones.notes) return sungAgain(piece, tones);
  const more = tones.length, { bar } = timeBounds(piece), line = lineOf(piece);
  if (!more) return piece;
  const shift = ({ startStep, durationSteps }, bars) => ({ startStep: startStep + bars * bar, durationSteps });
  const cadence = (piece.measures - 2) * bar, middle = Math.max(bar, cadence - more * bar);
  const voices = Object.fromEntries(piece.activeVoiceIds.map(id => {
    const { role, notes } = piece.voices[id];
    if (id === line) return [id, { role, notes: [...notes.map(plainNote), ...tones.map((pitch, i) => ({ pitch, startStep: (piece.measures + i) * bar, durationSteps: bar }))] }];
    if (role !== 'sp5') return [id, { role, notes: [] }];
    // The bars before the cadence are heard twice: only their rhythm counts.
    const early = notes.filter(({ startStep }) => startStep < cadence), again = notes.filter(({ startStep }) => startStep >= middle && startStep < cadence).map(note => ({ pitch: note.pitch, ...shift(note, (cadence - middle) / bar) }));
    const late = notes.filter(({ startStep }) => startStep >= cadence).map(note => ({ pitch: note.pitch, ...shift(note, more) }));
    const all = [...early.map(plainNote), ...again, ...late].sort((a, b) => a.startStep - b.startStep);
    return [id, { role, notes: all.filter((note, i) => !all[i + 1] || note.startStep + note.durationSteps <= all[i + 1].startStep) }];
  }));
  const last = piece.harmonies.at(-1);
  return buildPiece({ measures: piece.measures + more, keyCtx: piece.keyCtx, voices, stepsPerQuarter: piece.stepsPerQuarter ?? 1, meter: piece.meter || '4/4', vocalRanges: piece.vocalRanges ?? null,
    harmonicRhythm: piece.harmonicRhythm, harmonies: [...piece.harmonies.map(({ chord, startStep, endStep }) => ({ chord, startStep, endStep })), ...tones.map((_, i) => ({ chord: last.chord, startStep: (piece.measures + i) * bar, endStep: (piece.measures + i + 1) * bar }))] });
}

/** The same with a melody in mixed values (returnsOf). Chords and species 5 get what they had in the bars that are heard again. */
function sungAgain(piece, { notes: added, sources }) {
  const { bar, end } = timeBounds(piece), line = lineOf(piece), more = sources.length, last = piece.measures - 1, three = bar === 3 * (piece.stepsPerQuarter ?? 1);
  const voices = Object.fromEntries(piece.activeVoiceIds.map(id => {
    const { role, notes } = piece.voices[id];
    if (id === line) return [id, { role, notes: [...notes.map(plainNote), ...added] }];
    if (role !== 'sp5') return [id, { role, notes: [] }];
    // The former last bar becomes one like any other; the new last one is as it was.
    const plain = { lengths: three ? [4, 2] : [4, 4] }, rhythmOf = m => { const { lengths, rest, tieIn } = measureRhythm(piece.voices[id], m, piece.stepsPerQuarter, piece.meter); return lengths.length && !rest && m < last && !(piece.pickupSteps && !m) ? { lengths, tieIn } : plain; };
    const early = notes.filter(({ startStep }) => startStep < last * bar).map(plainNote).map(note => ({ ...note, durationSteps: Math.min(note.durationSteps, last * bar - note.startStep) }));
    const late = notes.filter(({ startStep }) => startStep >= last * bar).map(note => ({ ...plainNote(note), startStep: note.startStep + more * bar }));
    return [id, { role, notes: [...early, ...floridNotes(piece, end % bar ? sources.map(rhythmOf) : [plain, ...sources.slice(0, -1).map(rhythmOf)], last), ...late] }];
  }));
  const harmonies = piece.harmonies.map(({ chord, startStep, endStep }) => ({ chord, startStep, endStep: Math.min(end, endStep) })), chordAt = step => piece.harmonyAtStep[step];
  for (let at = end, n = 0; n < more; n++) for (let step = 0; step < bar;) {
    const from = sources[n] * bar + (end % bar) + step, span = chordAt(from) ?? piece.harmonies.at(-1), length = Math.max(1, Math.min(bar - step, (chordAt(from) ? span.endStep : from + bar) - from));
    harmonies.push({ chord: span.chord, startStep: at, endStep: at + length });
    at += length; step += length;
  }
  return buildPiece({ measures: piece.measures + more, ...shortBars(piece), keyCtx: piece.keyCtx, voices, stepsPerQuarter: piece.stepsPerQuarter ?? 1, meter: piece.meter || '4/4', vocalRanges: piece.vocalRanges ?? null, harmonicRhythm: piece.harmonicRhythm, harmonies });
}

/** `piece` with the given line an octave higher or lower, or null where its singer does not get there. */
function inOctave(piece, octave) {
  if (!octave) return piece;
  const line = lineOf(piece), notes = piece.voices[line].notes.map(({ pitch, startStep, durationSteps }) => ({ pitch: pitch + octave, startStep, durationSteps })), { min, max } = (piece.vocalRanges || VOCAL_RANGES)[line];
  return notes.every(({ pitch }) => pitch >= min && pitch <= max) ? withNotes(piece, { [line]: notes }) : null;
}

/**
 * Where a voice takes up the given line: `count` notes from `startStep` on, in the shape of its notes from `sourceStep`
 * on. `degree`: how many steps of the scale the answer begins above it (0 to 6), `exact`: whether every interval is the
 * same to the semitone. Null when the notes there do not follow it.
 */
export function identifyAnswer(piece, voice, startStep) {
  const line = lineOf(piece), notes = piece.voices[voice].notes, first = notes.findIndex(note => note.startStep === startStep);
  if (first < 0) return null;
  // Only what was heard before can be answered, and the beginning counts before any other turn.
  const subject = subjectOf(piece.voices[line].notes), heard = shapesOf(subject, piece.keyCtx, true).filter(({ from }) => subject.notes[from].startStep < startStep);
  const follow = shapes => followsSubject(notes.slice(first), shapes, piece.keyCtx), beginning = heard.length ? follow(heard.filter(({ from, inverted }) => !from && !inverted)) : { count: 0 };
  const { count, shape } = beginning.count >= LEAST_ANSWER || !heard.length ? beginning : follow(heard);
  if (count < LEAST_ANSWER) return null;
  const source = subject.notes.slice(shape.from), answer = subjectOf(notes.slice(first)).notes;
  const last = answer[count - 1], end = notes.find(note => note.startStep > last.startStep)?.startStep ?? last.startStep + last.durationSteps;
  return { voice, startStep, endStep: end, count, sourceVoice: line, sourceStep: source[0].startStep,
    degree: ((staffPosition(answer[0], piece.keyCtx) - staffPosition(source[0], piece.keyCtx)) % 7 + 7) % 7,
    exact: !shape.inverted && answer.slice(0, count).every((note, i) => note.pitch - answer[0].pitch === source[i].pitch - source[0].pitch),
    ...(shape.tonal ? { tonal: true } : {}), ...(shape.inverted ? { inverted: true } : {}), ...(shape.from ? { from: shape.from } : {}) };
}

/**
 * What the answers of a setting lack, on the scale of styleOf: the plainer, the longer and the closer to the original, the
 * better. The voices enter at short distances, like for the writer: none waits much longer than two bars (of `bar` steps)
 * after the one before.
 */
function shortcomings(entries, silent, more, bar) {
  const each = entries.map(({ count, degree, tonal, inverted, from, startStep }, i) => LONG_WAIT * Math.max(0, (startStep - (entries[i - 1]?.startStep ?? 0)) / bar - 2) + (from ? 130 : 0) + (inverted ? 170 : 0) + (tonal ? 15 : 0) + [0, 50, 35, 0, 0, 35, 50][degree] - 20 * Math.min(4, count - LEAST_ANSWER));
  return each.reduce((sum, cost) => sum + cost, 0) + silent.length * 1000 + more * 15;
}

/**
 * Everything the writers shall try; the lower its `order`, the more desirable. Where not all voices can answer, any turn
 * of the line will soon do; when it comes to the `last` voice whatever it could sing comes first. There each way gets
 * more time, and very different lengths and octaves are tried early. `octaves`: where the given line may lie, as it is
 * (0) first; in another one the other voices may have more room.
 */
function waysToAnswer(piece, silent, { extendable, rests, last, octaves }) {
  const ways = [];
  const voices = answering(piece, silent), florid = voices.filter(id => piece.voices[id].role === 'sp5').length, isBig = florid > 1 || voices.length > 3; // there is much more to try then
  const isTight = voices.length > 3 && voices.some(id => piece.voices[id].role === 'sp4'); // four answers around tied notes: seldom can all of them be plain
  const song = isSong(piece); // it has more to offer as it is, and is lengthened more reluctantly
  for (const octave of octaves) for (const more of extendable ? LENGTHS : [0]) for (let which = 0; which < (more ? CONTINUATIONS : song ? 3 : 1); which++) for (const wide of [false, true]) {
    const order = (song && more ? 2 : 0) + (last ? FAR_APART.indexOf(more) + which * 3 + (wide ? 0 : 1.5) : more * 0.7 + which * 1.5 + (wide ? (silent.length ? 1 : isTight ? 2 : 4) : 0)) + (octave && !last ? OTHER_OCTAVE : 0);
    ways.push({ octave, more, which: more ? which : 0, seed: more ? 1 : which + 1, wide, silent, rest: null, seconds: isBig || last ? 2 * TRY : TRY, order });
  }
  // One of the voices may sing from the first bar on and rest before its answer.
  if (rests) ways.push(...answering(piece, silent).filter(id => isRestful(piece, id)).flatMap((rest, i) => ways.filter(({ which, wide }) => !which && !wide).map(way => ({ ...way, rest, order: way.order + 1 + i * 0.5 }))));
  return ways;
}

/**
 * Everything that is needed to write the setting `base` anew in many ways at once: `run` sets out on them, `best` returns
 * the settings without a warning that came back, the best first. The rest within a voice is the one warning allowed.
 * `furthest`: the ways without so many voices that came to no end in their time, those that got furthest first.
 * What the writers report also tells where the next ones set out: where others got far on such a page (`promise`).
 */
function workshop(base, options, profile) {
  const { effort = 'standard', workerPool = null, shouldCancel, onPreview, onProgress } = options, patience = PATIENCE[effort] ?? 1, line = lineOf(base);
  const papers = new Map(), continuations = new Map(), helpers = workerPool?.run && workerPool.size >= 2, found = new Map(), unfinished = [], reports = [], florid = answering(base).some(id => base.voices[id].role === 'sp5'), own = faultsOfMelody(base), song = isSong(base);
  const personal = Object.keys(profile).length ? profile : null, show = onPreview && scorePreview(onPreview, 'repair'), preview = show && ((writer, state, event) => show(writer.sketch(state), event.t));

  /** The piece in this octave with so many more bars and its page for the writer; null when the line has no such continuation. */
  function paperFor({ octave, more, which }) {
    const key = placeOf({ octave, more, which }), bars = octave + '/' + more;
    if (!papers.has(key)) {
      const source = inOctave(base, octave), { notes } = source.voices[line], range = (base.vocalRanges || VOCAL_RANGES)[line];
      if (more && !continuations.has(bars)) continuations.set(bars, song ? returnsOf(notes, more, timeBounds(base), base.keyCtx, range) : continuationsOf(notes, more, base.keyCtx, range));
      const tones = more ? continuations.get(bars)[which] : [], longer = tones && lengthened(source, tones);
      papers.set(key, longer ? { piece: longer, page: pageOf(longer) } : null);
    }
    return papers.get(key);
  }
  /** Takes in what a writer brings back, if it is what was asked for. */
  function accept(way, { settings }) {
    const { piece, page } = paperFor(way), scale = (piece.stepsPerQuarter ?? 1) / (page.stepsPerQuarter ?? 1);
    for (const setting of settings) {
      const copy = fairCopy(piece, page, setting), key = copy.activeVoiceIds.map(id => copy.voices[id].notes.map(note => note.pitch + '/' + note.startStep).join()).join('|');
      const entries = (setting.answers ?? []).map(({ voice, startStep }) => identifyAnswer(copy, voice, startStep * scale));
      if (found.has(key) || entries.some(entry => !entry)) continue;
      entries.sort((a, b) => a.startStep - b.startStep);
      if (entries.length) copy.plannedEntries = entries.map(({ voice, startStep, endStep }) => ({ voice, startStep, endStep }));
      if (setting.rest) copy.plannedRest = { voice: setting.rest.voice, startStep: setting.rest.startStep * scale, endStep: setting.rest.endStep * scale };
      const isClean = sparing => {
        const v = validatePiece(copy, { dissonance: true, sparing });
        return (personal ? evaluateProfile(v, personal) : v).violations.every(finding => finding.severity === 'green' || (finding.code === 'Y18_REST' && finding.severity === 'yellow') || own.includes(nameOf(finding)));
      };
      const sparing = isClean(true);
      if (!sparing && !isClean(false)) continue;
      const lack = shortcomings(entries, way.silent, way.more, timeBounds(copy).bar) + (song && way.more ? SONG_LONGER : 0) + (setting.rest ? REST_COST : 0);
      found.set(key, { piece: copy, entries, sparing, lack, way, worth: styleOf(copy, sparing) * (song ? base.measures / copy.measures : 1) + lack + (sparing ? 0 : FREEDOM_COST) }); // a melody in mixed values costs much in every bar
    }
  }
  /** Writes down how far this one got, and what need not be tried any more because of it. */
  function note(way, { settings, reached = 0, exhausted, isOnItsWay }, waiting) {
    const far = reached / paperFor(way).page.totalSteps, share = Math.max(isOnItsWay ? ON_ITS_WAY : 0, far), isSame = other => keyOf(other) === keyOf(way);
    reports.push({ way, share, exhausted });
    if (share && !exhausted) unfinished.push({ way, share, far });
    if (exhausted && !settings.length && !florid && !way.rest) for (let i = waiting.length - 1; i >= 0; i--) if (isSame(waiting[i])) waiting.splice(i, 1); // other luck does not help
  }
  /**
   * How far a writer may get on this way, 0 to 1, judging by the others: the more they have in common, the more that counts.
   * As long as little is known about it, it is given credit.
   */
  function promise(way) {
    let sum = CREDIT, all = CREDIT;
    for (const { way: other, share, exhausted } of reports) {
      const alike = other.wide === way.wide, weight = (keyOf(other) === keyOf(way) ? 10 : 1) * 2 ** -Math.abs(other.more - way.more) * (other.octave === way.octave ? 1 : 0.2) * (alike ? 1 : 0.5) * (other.silent.join() === way.silent.join() ? 1 : 0.5);
      sum += alike && exhausted && !florid ? 0 : weight * share; // where everything has been tried in vain the neighbours will hardly do
      all += weight;
    }
    return sum / all;
  }
  /** Takes the next way out of those that wait. */
  function next(waiting) {
    const ranks = waiting.map(way => (way.order ?? 0) - PROMISE * promise(way));
    return waiting.splice(ranks.indexOf(Math.min(...ranks)), 1)[0];
  }
  /** As many ways at a time as there are helpers. Once one has arrived the others get about as much time again. */
  async function run(wanted, seconds) {
    const started = Date.now(), jobs = new Map(), waiting = wanted.filter(way => paperFor(way)), isLate = () => Date.now() > until;
    let until = started + seconds * patience * 1000;
    // Not every find is what one hopes for: with an inversion or a turn from further on the search goes on for a while.
    // Alone this thread is content with the first setting in which all voices take up the beginning as it stands.
    const isPoor = () => Math.min(...[...found.values()].map(({ lack, way }) => lack - 1000 * way.silent.length)) >= 100;
    const more = time => Math.max(isPoor() ? 2 * TRY * patience * 1000 : 0, helpers ? Math.max(1500, time * 0.7) : 0);
    const arrived = (way, result) => { accept(way, result); note(way, result, waiting); if (found.size) until = Math.min(until, Date.now() + more(Date.now() - started)); };
    const report = () => onProgress?.(Math.min(0.9, (Date.now() - started) / Math.max(1, until - started)));
    const optionsOf = ({ silent, wide, seed, rest, seconds = TRY }) => ({ silent, wide, seed, rest, width: 100, seconds: seconds * patience, lowest: false, sparing: true, hurry: true, given: own });
    const launch = () => {
      while (waiting.length && !isLate()) {
        const way = next(waiting), job = workerPool.run('writeAnswers', { page: paperFor(way).page, options: optionsOf(way) });
        if (!job) { waiting.push(way); return; }
        jobs.set(job, job.then(result => arrived(way, result), () => {}).then(() => { jobs.delete(job); launch(); }));
      }
    };
    if (helpers) launch();
    // This thread writes along and shows what that looks like.
    while (waiting.length && !isLate() && !shouldCancel?.()) {
      const way = next(waiting);
      report();
      arrived(way, await writeAnswers(paperFor(way).page, optionsOf(way), { shouldCancel: () => shouldCancel?.() || (isLate() && found.size > 0), onPreview: preview }));
    }
    const everything = (async () => { while (jobs.size) await Promise.all([...jobs.values()]); })();
    for (let ended = !jobs.size; !ended;) {
      report();
      ended = await Promise.race([everything.then(() => true), new Promise(resolve => setTimeout(resolve, 50, false))]);
      if (isLate() || shouldCancel?.()) { waiting.length = 0; for (const job of jobs.keys()) job.recall(); }
    }
    checkCancel(options);
  }
  return { run, best: () => [...found.values()].sort((a, b) => a.worth - b.worth), furthest: count => unfinished.filter(({ way }) => way.silent.length === count).sort((a, b) => b.share - a.share || b.far - a.far).map(({ way }) => way) };
}
const placeOf = ({ octave, more, which }) => [octave, more, which].join('/'), keyOf = way => [placeOf(way), way.wide, way.silent, way.rest].join(' ');

/** All choices of so many of these voices. */
const choicesOf = (voices, count) => !count ? [[]] : voices.flatMap((id, i) => choicesOf(voices.slice(i + 1), count - 1).map(others => [id, ...others]));

/**
 * All voices answer the given line. Only where no such setting turns up do some of them go their usual way, as few as
 * possible.
 */
async function withAnswers(base, options, profile) {
  const { run, best, furthest } = workshop(base, options, profile), voices = answering(base), extendable = isSong(base) ? base.measures >= 4 : canRefine(base) && !base.pickupSteps && !base.finalSteps;
  const octaves = (options.autoTransposeCf === false ? [0] : [0, 12, -12]).filter(octave => inOctave(base, octave));
  for (let count = 0; count < voices.length && !best().length; count++) {
    const last = count > 0 && count === voices.length - 1, ways = choicesOf(voices, count).flatMap(silent => waysToAnswer(base, silent, { extendable, rests: options.allowInternalRests, last, octaves }));
    const alone = options.workerPool?.size >= 2 ? 1 : 2; // this thread needs more time without helpers
    await run(ways, (last ? 45 : count ? 20 : 30) * alone);
    // Before another voice is given up, the ways that led furthest get more time, most of all when it is the last one.
    if (!best().length) await run(furthest(count).slice(0, AGAIN).map((way, i) => ({ ...way, seconds: SECOND_TRY, order: i * PROMISE })), (last ? 90 : count ? 20 : 45) * alone);
  }
  return best();
}

/** One voice is silent for a while, nobody has to answer anything. */
async function withRest(base, options, profile) {
  const { run, best } = workshop(base, options, profile), voices = answering(base);
  await run([1, 2].flatMap(seed => voices.filter(id => isRestful(base, id)).map(rest => ({ octave: 0, more: 0, which: 0, seed, wide: false, silent: voices, rest }))), 10);
  return best().filter(({ piece, sparing }) => styleOf(piece, sparing) <= styleOf(base, sparing) + REST_TOLERANCE || validatePiece(base, { dissonance: true, sparing }).yellowCount);
}

// A rest would break the chain of suspensions, and voices in mixed values have their rhythm handed in.
const isRestful = (piece, id) => ['sp1', 'sp2', 'sp3'].includes(piece.voices[id].role) || (piece.voices[id].role === 'iso' && canRefine(piece));
const REST_TOLERANCE = 350; // how much worse a setting with a rest may sound than the one without
const SONG_LONGER = 60; // what it has to be worth that a melody in mixed values sings some bars again
const FREEDOM_COST = 100; // what the freedoms of the rule text (SPARED in validator.js) have to be worth
const LONG_WAIT = 20; // what every bar costs that a voice enters too late
const REST_COST = 90; // what a yellow finding for the rest has to be worth
const LENGTHS = [0, 2, 3, 4, 5, 6, 7, 8]; // whole notes the given line may sing on for
const CONTINUATIONS = 3; // different ones of each length
const FAR_APART = [0, 4, 8, 6, 2, 7, 3, 5]; // the same lengths in another order
const OTHER_OCTAVE = 2; // how much later the given line is tried in another octave
const TRY = 4, SECOND_TRY = 16; // seconds for one way
const AGAIN = 14; // ways that get a second try
const CREDIT = 1; // every way sets out as if so many others like it had arrived, so that none is forgotten
const ON_ITS_WAY = 0.7; // how far a writer is trusted to get that had not met a dead end yet when its time was up (0 to 1)
const PROMISE = 10; // what it counts for the order of the ways how far others got on the same page
const PATIENCE = { fast: 0.7, standard: 1, thorough: 1.3, deep: 1.6 };

/** The best setting with its free notes heard once more; the answers stay as they are. */
async function polished([best, ...others], { effort, workerPool, shouldCancel, onPreview }) {
  const rivals = others.filter(({ way, lack, sparing }) => way.more === best.way.more && way.which === best.way.which && way.octave === best.way.octave && lack <= best.lack && sparing === best.sparing).map(({ piece }) => piece);
  const piece = await refineFinalists(best.piece, rivals, { effort, sparing: best.sparing, songs: !canRefine(best.piece), workerPool, shouldCancel, onPreview });
  if (!piece || (piece.plannedRest && !validatePiece(piece, { dissonance: true }).violations.some(({ code }) => code === 'Y18_REST'))) return best;
  const entries = (piece.plannedEntries ?? []).map(({ voice, startStep }) => identifyAnswer(piece, voice, startStep));
  return entries.every(Boolean) ? { ...best, piece, entries } : best;
}

// --- one rest within a voice ------------------------------------------------------------------------------

// §18 is the one requested departure. Count it in every delivered report.
// Compare the other warnings separately to ensure that no additional
// dissonance, rhythm or voice-leading problem is bought with a pause.
function warnings(validation) {
  const rest = validation.violations.find(v => v.code === 'Y18_REST' && v.severity === 'yellow');
  return { count: validation.yellowCount - (rest ? 1 : 0), cost: validation.yellowCost - (rest?.cost ?? 0) };
}

function withinBudget(view, original) {
  if (view.aborted || view.redCount || (view.styleExceptions?.length ?? 0) > (original.styleExceptions?.length ?? 0)) return false;
  const { count, cost } = warnings(view);
  return count <= original.yellowCount && cost <= original.yellowCost &&
    view.greenCount <= original.greenCount + 3 && view.greenCost <= original.greenCost + 85;
}

/** All places where a rest might stand: settled before and after, never over a suspension, never so that a voice is left alone. */
function* breaths(piece) {
  const { bar } = timeBounds(piece);
  const quarter = piece.stepsPerQuarter ?? 1;
  const limit = (piece.measures - 2) * bar;
  for (const voice of piece.activeVoiceIds) {
    const { role, notes } = piece.voices[voice];
    if (['cantus', 'melody', 'sp4'].includes(role)) continue;
    for (let i = 2; i < notes.length - 1; i++) {
      const after = notes[i], end = after.startStep;
      if (end >= limit || end % bar) continue;
      for (let j = i - 1; j > 0; j--) {
        const before = notes[j - 1], start = notes[j].startStep;
        if (start < bar || end - start > (piece.numVoices === 2 ? bar / 2 : bar)) break;
        if (start % quarter || end - start < quarter || (end - start < bar / 2 && piece.numVoices > 2)) continue;
        if (before.crossesBarline || after.crossesBarline || before.pitch === after.pitch ||
            Math.abs(before.pitch - after.pitch) > 7 || notes.slice(j, i).some(n => n.crossesBarline)) continue;
        // Never interrupt a suspension, leave silence or expose a lone
        // line in a texture of three or more parts.
        let supported = true;
        for (let step = start; step < end; step++) {
          const sounding = piece.activeVoiceIds.filter(id => id !== voice && piece.voices[id].atStep[step]);
          if (sounding.length < Math.min(2, piece.numVoices - 1)) supported = false;
        }
        if (!supported) continue;
        const chordAt = (note, step) => piece.harmonyAtStep[step]?.chord.pcsSet.has(note.pitch % 12);
        if (!chordAt(before, start - 1) || !chordAt(after, end)) continue;
        const edited = notes.slice();
        edited.splice(j, i - j);
        const trial = replaceVoiceInPiece(piece, voice, edited);
        trial.plannedRest = { voice, startStep: start, endStep: end };
        yield { trial, measured: end - start === bar / 2 };
      }
    }
  }
}

/** The finished setting with a few of its notes left out for one rest, or null. */
function withBreath(piece, options, profile, sparing) {
  const base = review(piece, profile, false, sparing);
  if (base.views.some(view => view.aborted || view.redCount)) return null;
  const music = computeMusicalityPenalty(piece, base.views[1]);
  let best = null;
  for (const { trial, measured } of breaths(piece)) {
    checkCancel(options);
    if (validatePiece(trial, { maxRedCount: 0, dissonance: true, sparing }).redCount) continue;
    const state = review(trial, profile, false, sparing), display = state.views[1];
    if (!state.views.every((view, i) => withinBudget(view, base.views[i])) || !preservesTexture(state, base) || !display.violations.some(({ code }) => code === 'Y18_REST')) continue;
    const { voice, startStep, endStep } = trial.plannedRest, labels = display.nctMap.get(voice), spans = trial.voices[voice].atStep;
    if (![startStep - 1, endStep].every(step => labels?.[spans[step].noteIndex]?.type === 'chord')) continue;
    const { count, cost } = warnings(display), sound = computeMusicalityPenalty(trial, display);
    if (sound > music + 350 + Math.abs(music) * 0.1) continue;
    const order = [count, cost, display.greenCost / 4 + sound / 65 - (measured ? 3 : 0)];
    if (!best || order.map((x, i) => x - best.order[i]).find(Boolean) < 0) best = { piece: trial, order };
  }
  return best?.piece ?? null;
}

/**
 * Fulfils the two wishes for a finished setting. `report.entries`: who takes up the given line where (identifyAnswer),
 * `report.added`: how many bars it sings on for, `report.rest`: the rest within a voice.
 */
export async function shapeEntries(result, options, profile = {}) {
  checkCancel(options);
  const report = { entries: [] };
  let { piece } = result, sparing = true, octave = 0;
  if (options.imitation) {
    const settings = await withAnswers(piece, options, profile);
    if (settings.length) {
      const best = await polished(settings, options);
      checkCancel(options);
      report.added = best.piece.measures - piece.measures;
      ({ piece, entries: report.entries, sparing, way: { octave } } = best);
    } else report.missing = true;
  }
  if (options.allowInternalRests && !report.entries.length) {
    const settings = await withRest(piece, options, profile), count = sparing => validatePiece(piece, { dissonance: true, sparing }).yellowCount;
    if (settings.length) ({ piece, sparing } = await polished(settings, options));
    else piece = withBreath(piece, options, profile, count(true) === count(false)) ?? piece;
  }
  if (piece.plannedRest) report.rest = piece.plannedRest;
  if (piece === result.piece) return { ...result, entryReport: report };
  const reference = validatePiece(piece, { dissonance: true, sparing: false }), validation = evaluateProfile(reference, profile);
  const music = computeMusicalityPenalty(piece, reference);
  const next = { ...result, piece, keyCtx: piece.keyCtx, validation, musicalityPenalty: music, entryReport: report, motif: motifReply(piece) };
  if (octave) next.cantusTranspositionSemitones = (result.cantusTranspositionSemitones ?? 0) + octave;
  if (report.entries.length) next.fallbackTier = sparing ? 'strict' : 'expanded';
  else if (next.fallbackTier === 'best_effort') next.fallbackTier = 'expanded';
  if (Object.keys(profile).length) {
    next.reference = reference;
    next.score = profileRank(validation, music, piece.harmonicRhythm === 'half-bars');
  }
  return next;
}
