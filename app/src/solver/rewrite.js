/**
 * The given line goes back onto an empty page and the whole setting is written anew, all voices at the same time
 * (writer.js). The searches before this one choose the chords and the first beats and fill in the rest; hardly any
 * such framework can be filled in cleanly where several voices move.
 *
 * Several writers set out at once with different patience, some of them with the lowest voice free to be crossed or
 * with the cantus an octave away. What they bring back has no warning, or they bring back nothing. They begin sparingly,
 * without the freedoms that the rules grant only as seldom as possible (SPARED in validator.js). Those come next. Only
 * when all of this has failed do they accept warnings, as few as possible and only of the kinds in WAYS_OUT (writer.js).
 */
import { VOCAL_RANGES } from '../theory/constants.js';
import { barStepsFor, shortBars } from '../theory/meter.js';
import { buildPiece } from '../theory/score.js';
import { isSongLine } from '../theory/phrase.js';
import { validatePiece } from '../validator/validator.js';
import { evaluateProfile } from '../validator/ruleProfile.js';
import { songHarmonyCost } from './fixedMelody.js';
import { scorePreview } from './preview.js';
import { styleOf } from './refine.js';
import { scoreHarmonyAndProgression } from './skeleton.js';
import { WAYS_OUT, createWriter } from './writer.js';

const HARMONY = 1 / 8; // the harmonic costs of the other searches beside those of the writer
const given = track => track.role === 'cantus' || track.role === 'melody';
const judged = { dissonance: true, includeStrictNotes: false, includeInputWarnings: false, skipDetails: true };

/** The harmonic taste of the other searches, for the writer to choose its chords by. */
export function chordTaste(piece, weight = HARMONY) {
  const song = songHarmonyCost(piece);
  if (song) return (chord, slot, prev, prev2) => song(chord, slot, prev, prev2) * weight;
  const { measures, keyCtx, activeVoiceIds, voices } = piece, bar = piece.totalSteps / measures, bassMoves = voices[activeVoiceIds.at(-1)].role !== 'sp1';
  return (chord, slot, prev, prev2) => {
    if (!prev) return 0;
    // The first of two chords in the penultimate bar still belongs to the bars before the cadence.
    const measure = Math.floor(slot.startStep / bar) - (slot.startStep === (measures - 2) * bar && slot.endStep < (measures - 1) * bar ? 1 : 0);
    return scoreHarmonyAndProgression({ chord: prev, prevChord2: prev2 }, chord, measure, measures, keyCtx, bassMoves) * weight;
  };
}

export const nameOf = ({ code, ruleId, step }) => `${ruleId ?? code}@${step}`;
/**
 * What a finished setting has against the melody of a song alone, no other voice being involved. Usually no
 * accompaniment can heal this: a foreign tone from which the melody leaps, a hymn whose chords change more slowly than
 * its notes. The report shows these findings all the same.
 */
export function faultsOfMelody(piece) {
  const id = piece.activeVoiceIds.find(id => given(piece.voices[id]));
  if (!isSongLine(piece.voices[id].notes, barStepsFor(piece.meter, piece.stepsPerQuarter ?? 1))) return [];
  return [...new Set(validatePiece(piece, judged).violations.filter(({ severity, voices, step }) => severity !== 'green' && step != null && voices?.length === 1 && voices[0] === id).map(nameOf))];
}

/** Whether a finished setting still has a warning, by the usual weights or a personal `profile`. */
export function wantsRewriting(piece, profile = null, sparing = true) {
  if (piece.foundation || piece.measures < 4) return false;
  const v = validatePiece(piece, { ...judged, sparing }), found = profile ? evaluateProfile(v, profile) : v;
  return found.redCount > 0 || found.yellowCount > 0;
}

/**
 * What the writer is given: the line, the roles, the plan of the harmonies. Whole notes "like the cantus" are species 1
 * for it, on the plain grid of a cantus. `shift` moves the given line by octaves.
 */
export function pageOf(piece, shift = 0) {
  const quarter = piece.stepsPerQuarter ?? 1, bar = barStepsFor(piece.meter, quarter), ids = piece.activeVoiceIds;
  const lineId = ids.find(id => given(piece.voices[id])), song = isSongLine(piece.voices[lineId].notes, bar);
  const scale = song || ids.some(id => piece.voices[id].role === 'sp5') ? 1 : 1 / quarter;
  const scaled = ({ pitch, spelling, startStep, durationSteps }, by = 0) => ({ pitch: pitch + by, ...(spelling && !by ? { spelling } : {}), startStep: startStep * scale, durationSteps: durationSteps * scale });
  const voices = Object.fromEntries(ids.map(id => {
    const { role, notes } = piece.voices[id];
    if (id === lineId) return [id, { role: song ? role : 'cantus', notes: notes.map(note => scaled(note, shift)) }];
    return [id, { role: song || role !== 'iso' ? role : 'sp1', notes: song || role === 'sp5' ? notes.map(note => scaled(note)) : [] }];
  }));
  return buildPiece({ measures: piece.measures, keyCtx: piece.keyCtx, voices, stepsPerQuarter: quarter * scale, meter: piece.meter || '4/4', vocalRanges: piece.vocalRanges ?? null,
    ...shortBars(piece, scale), harmonicRhythm: piece.harmonicRhythm, harmonies: piece.harmonies.map(h => ({ chord: h.chord, startStep: h.startStep * scale, endStep: h.endStep * scale })) });
}

/** The way back: the new voices and chords in the roles and on the grid of the piece they were written for. */
export function fairCopy(piece, page, { notes, chords }) {
  const scale = (piece.stepsPerQuarter ?? 1) / (page.stepsPerQuarter ?? 1), byId = new Map(piece.keyCtx.chords.map(chord => [chord.id, chord]));
  const voices = Object.fromEntries(piece.activeVoiceIds.map(id => [id, { role: piece.voices[id].role,
    notes: (given(piece.voices[id]) ? page.voices[id].notes : notes[id]).map(({ pitch, spelling, startStep, durationSteps }) => ({ pitch, ...(spelling ? { spelling } : {}), startStep: startStep * scale, durationSteps: durationSteps * scale })) }]));
  return buildPiece({ measures: piece.measures, keyCtx: piece.keyCtx, voices, stepsPerQuarter: piece.stepsPerQuarter ?? 1, meter: piece.meter || '4/4', vocalRanges: piece.vocalRanges ?? null,
    ...shortBars(piece), harmonicRhythm: piece.harmonicRhythm, harmonies: chords.map(([id, startStep, endStep]) => ({ chord: byId.get(id), startStep: startStep * scale, endStep: endStep * scale })) });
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

/**
 * One writer at work. Between its steps it lets others speak, so that it can be called back. When it has come to nothing
 * before its time is up, it sets out once more with other luck, unless it has as good as tried everything (`exhausted`).
 * With a `licence` it uses all its time to do with fewer and fewer warnings. As long as it has nothing at all it goes on
 * for longer: there is no way after this one, and a slow computer should not end up with a worse score. In a `hurry` the
 * first find will do. `answers`, `rest`: how the voices take up the given line (writer.js). `reached`: how far it got,
 * `isOnItsWay`: it had not met a dead end yet when its time was up.
 */
export async function writeOnce(page, { seed = 1, width, seconds, lowest = true, licence = false, sparing = false, extra = 0, map, atMost = Infinity, hurry = false, given = [], answers = null, rest = null }, { shouldCancel, onPreview, onProgress } = {}) {
  const started = Date.now();
  let best = [], reached = 0, isOnItsWay = true;
  for (let turn = 0, tries = width * TRIES; ; turn++) {
    const deadline = started + seconds * 1000 * (licence && !best.length && atMost === Infinity ? LAST_CHANCE : 1);
    const writer = createWriter(page, { random: generator(seed + 1000 * turn), chordCost: chordTaste(page), lowest, licence, sparing, given, answers, rest });
    const search = writer.writing({ width, enough: SEVERAL, extra, map, atMost: best.length ? best[0].licences - 1 : atMost, tries, deadline, onProgress, onFollow: onPreview && ((state, event) => onPreview(writer, state, event)) });
    let result = null;
    for (let since = Date.now(); !result;) {
      const { done, value } = search.next();
      if (done) { result = value; break; }
      if (Date.now() - since < 40) continue;
      await new Promise(resolve => setTimeout(resolve, 0));
      if (shouldCancel?.()) return { settings: best.map(asSetting), exhausted: false, reached };
      since = Date.now();
    }
    const { settings, report } = result;
    tries -= report.tried;
    reached = Math.max(reached, report.reached);
    isOnItsWay &&= !report.back;
    const exhausted = report.hopeless || report.complete;
    if (settings.length) best = settings.filter(({ licences }) => licences === settings[0].licences);
    if ((settings.length && (hurry || best[0].licences <= 1)) || exhausted || tries <= 0 || Date.now() > deadline - 1000) return { settings: best.map(asSetting), exhausted, reached, isOnItsWay: isOnItsWay && !exhausted };
  }
}

/** Entry point of a helper worker. Only pitches, rhythm and chord names travel back. */
export const runWriteTask = ({ page, options }, shouldCancel) => writeOnce(page, options, { shouldCancel });

const MELODY = 'melody';
const SEVERAL = 12; // finished settings to choose from at the end of one search
const LAST_CHANCE = 4; // how much longer the last way out may take before it has found anything
const TRIES = 4000; // continuations per beginning that goes on: keeps the effort within bounds where the clock says little
/**
 * How the writers set out. First those that find nearly everything within a few seconds, sparingly at first and then
 * with all that the rules allow; then the patient ones; and only when all of them have failed those that accept
 * warnings (`licence`). Some of these allow hardly any from the start, others begin with several and do with fewer and
 * fewer. The chart of the slow voices (`map`) is small or large: now the one leads on, now the other, and under a long
 * song only the small one is ready in time. A way with a `seed` repeats another one with other luck; it only sets out
 * where there are helpers for it.
 */
const QUICK = [{ width: 100, seconds: 6 }, { width: 100, seconds: 8, lowest: false }], MORE = [{ width: 400, seconds: 15 }, { width: 400, seconds: 18, lowest: false },
  { width: 200, seconds: 10, octave: 12 }, { width: 200, seconds: 10, octave: -12 }];
const sparingly = ways => ways.map(way => ({ ...way, sparing: true }));
const SETS = [
  [...sparingly(QUICK), ...sparingly([{ width: 100, seconds: 6, seed: 2 }, ...MORE]), ...QUICK, ...MORE],
  [{ width: 1200, seconds: 25, lowest: false }, { width: 1200, seconds: 25, seed: 3 }, { width: 400, seconds: 15, octave: 12, lowest: false }, { width: 400, seconds: 15, octave: -12, lowest: false }],
  [{ width: 200, seconds: 15, extra: 1 }, { width: 200, seconds: 15, extra: 3, lowest: false, map: 250 }, { width: 100, seconds: 15, extra: 10, lowest: false, map: 250 },
    { width: 600, seconds: 20, extra: 8, lowest: false }, { width: 50, seconds: 15, extra: 5, map: 100, seed: 5 }, { width: 600, seconds: 20, extra: 3, seed: 6 }, { width: 200, seconds: 15, extra: 1, lowest: false, map: 250, seed: 4 }].map(way => ({ ...way, licence: true })),
];
const PATIENCE = { fast: 0.6, standard: 1, thorough: 1.3, deep: 1.6 };

/**
 * New settings without any warning for the given line of `piece`, the best sounding first; none when there are none to
 * be found. `sparing` tells whether they do without the freedoms of SPARED: only where no such setting turned up are
 * there others. `last`: the quick ways have failed already, now the patient ones. `brief`: without the patient ones.
 * When all else has failed the settings have `warnings`, as few as possible, but only those of WAYS_OUT.
 * `barred`: the first tone of the given line, in the octaves in which everything has been tried in vain ("sparingly": only
 * without the freedoms; "despite": even with the faults of the melody granted). MELODY: no way leads past these faults.
 * @returns {Promise<{ settings: { piece, octave, warnings, style }[], sparing: boolean, barred: Set }>}
 */
export async function writeClean(piece, options = {}) {
  try {
    return await writeInManyWays(piece, options);
  } catch (error) {
    if (options.shouldCancel?.()) throw error;
    // The settings of the other searches still stand. The tests look out for this message.
    console.error('Das gemeinsame Schreiben aller Stimmen ist gescheitert.', error);
    return { settings: [], sparing: true, barred: new Set() };
  }
}

async function writeInManyWays(piece, { effort = 'standard', last = false, brief = effort === 'fast', barred = new Set(), autoTranspose = true, workerPool = null, shouldCancel, onProgress, onPreview }) {
  const patience = PATIENCE[effort] ?? 1, lineId = piece.activeVoiceIds.find(id => given(piece.voices[id])), line = piece.voices[lineId].notes.map(note => note.pitch);
  const range = (piece.vocalRanges || VOCAL_RANGES)[lineId], fits = octave => !octave || (autoTranspose && Math.min(...line) + octave >= range.min && Math.max(...line) + octave <= range.max);
  const pages = new Map(), pageFor = octave => pages.get(octave) ?? pages.set(octave, pageOf(piece, octave)).get(octave);
  const found = new Map(), spared = new Map(); // with all freedoms, and without
  const fewest = () => [...found.values(), ...spared.values()].reduce((least, { warnings }) => Math.min(least, warnings), Infinity);
  const isDone = way => fewest() <= (way.licence && !way.hurry ? 1 : Infinity) && found.size + spared.size > 0;
  const triedAll = ({ octave = 0, given = [] }, sparing) => [line[0] + octave, ...(given.length ? ['despite'] : []), ...(sparing ? ['sparingly'] : [])].join(' ');
  const isOpen = way => way.licence || !(barred.has(triedAll(way, false)) || (way.sparing && barred.has(triedAll(way, true))));
  /** What a writer brings back. */
  const accept = (way, { settings, exhausted, reached = 0 }) => {
    const { octave = 0, given = [] } = way;
    if (!given.length) furthest = Math.max(furthest, reached);
    if (exhausted && way.lowest === false && !way.licence) barred.add(triedAll(way, way.sparing));
    for (const setting of settings) {
      const copy = fairCopy(piece, pageFor(octave), setting);
      const warningsOf = view => validatePiece(copy, view).violations.filter(finding => finding.severity !== 'green' && !(finding.voices?.length === 1 && finding.voices[0] === lineId && given.includes(nameOf(finding))));
      const strict = warningsOf({ ...judged, sparing: true }), isSpared = !strict.length, warnings = isSpared ? strict : warningsOf(judged);
      if (warnings.some(({ severity, code }) => severity === 'red' || !WAYS_OUT.has(code))) continue;
      const key = copy.activeVoiceIds.map(id => copy.voices[id].notes.map(note => note.pitch).join()).join('|');
      const pile = isSpared ? spared : found;
      if (!pile.has(key)) pile.set(key, { piece: copy, octave, warnings: warnings.length, style: styleOf(copy, isSpared) });
    }
  };
  const cancelled = () => { if (shouldCancel?.()) throw new Error('Abgebrochen.'); };
  const show = onPreview && scorePreview(onPreview, 'repair');
  const preview = show && ((writer, state, event) => show(writer.sketch(state), event.t));
  const helpers = workerPool?.run && workerPool.size >= 2;

  // Where the melody itself has faults every way may end there. When the first ones do, the rest shall be without any.
  const own = faultsOfMelody(piece), despite = set => set.map(way => ({ ...way, given: own }));
  const endsThere = () => furthest <= Math.max(...own.map(fault => Number(fault.split('@')[1]))) + barStepsFor(piece.meter, piece.stepsPerQuarter ?? 1);
  const others = own.length > 0 && validatePiece(piece, judged).violations.some(finding => finding.severity !== 'green' && !own.includes(nameOf(finding)));
  let furthest = 0;
  const plans = !own.length ? last ? SETS.slice(1) : SETS.slice(0, 1) : !last ? [sparingly(QUICK), SETS[0], despite(SETS[0])] : [SETS[1], ...(others ? SETS.slice(1).map(despite) : [])];
  for (const set of plans) {
    if (own.length && !set[0].given && (barred.has(MELODY) || (set === SETS[0] && endsThere()))) { barred.add(MELODY); continue; }
    const ways = set.filter(way => fits(way.octave ?? 0) && isOpen(way) && (!brief || way.licence || (way.width === 100 && !way.seed))).map(({ seconds, ...way }) => ({ ...way, seconds: seconds * patience, hurry: effort === 'fast' }));
    if (!ways.length) continue;
    if (!helpers) {
      // One after the other: the quick ways of both kinds come before the long ones, in a hurry also the small chart.
      for (const way of ways.filter(way => !way.seed).sort((a, b) => (a.width > 100) - (b.width > 100) || (a.hurry ? !a.map - !b.map : 0))) {
        if (!isOpen(way)) continue;
        const result = await writeOnce(pageFor(way.octave ?? 0), { ...way, atMost: fewest() - 1 }, { shouldCancel, onProgress, onPreview: preview });
        cancelled();
        accept(way, result);
        if (isDone(way)) break;
      }
    } else await together(ways);
    if (found.size || spared.size) break;
  }
  const settings = [...(spared.size ? spared : found).values()].filter(({ warnings }) => warnings === fewest()).sort((a, b) => a.style - b.style);
  return { settings, sparing: spared.size > 0, barred };

  /** All ways at once. As soon as one has arrived the others get about as much time again, then they are called back. */
  async function together(ways) {
    const started = Date.now(), jobs = new Map(), usual = Math.max(...ways.map(({ seconds }) => seconds * 1000));
    let waiting = [...ways], until = Infinity;
    const arrived = (way, result) => {
      accept(way, result);
      if (!isOpen(way)) { waiting = waiting.filter(isOpen); for (const [job, other] of jobs) if (!isOpen(other.way)) job.recall(); }
      if (!isDone(way)) return;
      if (until === Infinity) until = Date.now() + Math.max(1000, (Date.now() - started) * 0.7);
      if (ways.some(way => way.sparing)) waiting = waiting.filter(way => way.sparing); // only these can still improve on it
    };
    const launch = () => {
      while (waiting.length && Date.now() < until) {
        const way = waiting[0], job = workerPool.run('writeScore', { page: pageFor(way.octave ?? 0), options: way });
        if (!job) return;
        waiting.shift();
        jobs.set(job, { way, done: job.then(result => arrived(way, result), () => {}).then(() => { jobs.delete(job); launch(); }) });
      }
    };
    launch();
    // This thread would only wait: it writes along and shows what that looks like.
    const along = { width: 100, seconds: 6 * patience, seed: 7, sparing: ways.some(way => way.sparing), licence: ways.some(way => way.licence), given: ways[0].given, extra: 10, map: ways.some(way => way.licence) ? 40 : undefined, hurry: effort === 'fast' };
    const own = writeOnce(pageFor(0), along, { shouldCancel: () => shouldCancel?.() || Date.now() > until, onProgress, onPreview: preview }).then(result => arrived(along, result));
    const everything = async () => { await own; while (jobs.size) await Promise.all([...jobs.values()].map(({ done }) => done)); };
    const all = everything();
    for (let ended = false; !ended;) {
      ended = await Promise.race([all.then(() => true), new Promise(resolve => setTimeout(resolve, 50, false))]);
      if (Date.now() > until || (found.size && Date.now() - started > usual && ways[0].licence) || shouldCancel?.()) { waiting = []; for (const job of jobs.keys()) job.recall(); }
    }
    cancelled();
  }
}
const asSetting = ({ voices, harmonies, answers }) => ({
  ...(answers ? { answers } : {}),
  notes: Object.fromEntries(Object.entries(voices).filter(([, voice]) => !given(voice)).map(([id, { notes }]) => [id, notes])),
  chords: harmonies.map(({ chord, startStep, endStep }) => [chord.id, startStep, endStep]),
});
