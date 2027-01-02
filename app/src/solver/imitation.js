/**
 * Writes a point of imitation: every voice that the user has set to "imitation" enters with the subject as it stands
 * (soggetto.js) and then goes on freely in species 5 until all close together; the others sing along in the species chosen for
 * them. First the entries are planned, then the writer (writer.js) composes everything around them at once. Where the whole
 * melody can only be taken up with long distances between the voices, they take up its beginning.
 */
import { VOCAL_RANGES, VOICE_IDS } from '../theory/constants.js';
import { detectKeyFromMelody, mod12 } from '../theory/key.js';
import { barStepsFor, resolveMeter } from '../theory/meter.js';
import { buildPiece, fitMelodyToVoiceRange, normalizeFixedMelody } from '../theory/score.js';
import { entryPlans, unbroken } from '../theory/soggetto.js';
import { evaluateProfile, normalizeProfile } from '../validator/ruleProfile.js';
import { validatePiece } from '../validator/validator.js';
import { computeMusicalityPenalty } from './musicality.js';
import { scorePreview } from './preview.js';
import { styleOf } from './refine.js';
import { closeCost, createWriter } from './writer.js';

export const IMITATION = 'imitation';
const QUARTER = 2; // everything is written in eighths

// --- one plan --------------------------------------------------------------------------------------------------

/** An empty page for this plan: the voices, so many bars, and chords that only hold the place. `along`: who sings along, and in which species. */
function pageFor({ entries }, measures, { keyCtx, lead, voices, along = {}, ranges, quarter, meter }) {
  const bar = barStepsFor(meter, quarter), tonic = keyCtx.chords.find(ch => ch.rootDeg === 0 && ch.inversion === 0 && !ch.isSeventh && !ch.isMusicaFicta);
  const sung = Object.fromEntries(entries.map(({ voice, notes }) => [voice, { role: voice === lead ? 'melody' : 'sp5', notes }]));
  for (const [voice, role] of Object.entries(along)) sung[voice] = { role, notes: [] };
  return buildPiece({ measures, keyCtx, voices: sung, stepsPerQuarter: quarter, meter, vocalRanges: ranges === VOCAL_RANGES ? null : ranges, harmonicRhythm: 'half-bars',
    harmonies: Array.from({ length: measures }, (_, i) => ({ chord: tonic, startStep: i * bar, endStep: (i + 1) * bar })) });
}

/**
 * Which chords are welcome: plain triads, now and then a sixth chord, a diminished one only on its way into the close. They may
 * last over a barline, for the subjects often hold their tones so long, but do not swing to and fro.
 */
const tasteOf = ({ measures, keyCtx }, bar) => (chord, slot, prev, prev2) => {
  const isSame = (a, b) => a && a.rootPc === b.rootPc && a.quality === b.quality, closes = slot.endStep > (measures - 2) * bar;
  let cost = chord.quality === 'dim' ? (closes ? 8 : 18) : chord.inversion ? 4 : 0;
  if (chord.usesFictaLeadingTone ?? chord.isMusicaFicta) cost -= 12; // raised tones only stand in the close, and belong there
  if (slot.endStep === (measures - 1) * bar && chord.rootDeg === 4 && chord.inversion) cost += 60; // no leading tone in the bass of the close
  if (!prev) return cost + (chord.rootPc === keyCtx.root ? 0 : 6);
  if (isSame(prev, chord)) return cost + (prev.inversion === chord.inversion ? 5 : 3);
  if (isSame(prev2, chord)) cost += 4;
  const up = (chord.rootDeg - prev.rootDeg + 7) % 7;
  return cost + [0, 2, 4, 0, 0, 2, 2][up];
};

/**
 * One plan of entries with so many free bars after the last of them; the settings found, the best first. Pauses now and then,
 * so that it can be stopped and a preview can be drawn.
 */
export async function writePoint(plan, free, setting, { random, width = 40, seconds = 10, stall = Infinity, map = undefined, enough = 1, why = null, onProgress = null, onPreview = null, shouldCancel = null }) {
  const bar = barStepsFor(setting.meter, setting.quarter), ends = Math.max(...plan.entries.map(({ notes }) => notes.at(-1).startStep + notes.at(-1).durationSteps));
  const page = pageFor(plan, Math.ceil(ends / bar) + free, setting), quotes = Object.fromEntries(plan.entries.map(({ voice, notes }) => [voice, notes]));
  const writer = createWriter(page, { random, chordCost: tasteOf(page, bar), lowest: true, sparing: true, quotes, why });
  const search = writer.writing({ width, enough, deadline: Date.now() + seconds * 1000, stall, map, onProgress, onFollow: onPreview && ((state, event) => onPreview(writer.sketch(state), event.t)) });
  const latest = Date.now() + 1250 * seconds; // a closer look may take longer than it was given
  let result = null;
  for (let since = Date.now(); !result;) {
    const { done, value } = search.next();
    if (done) result = value;
    else if (Date.now() - since > 40) {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (shouldCancel?.() || Date.now() > latest) return { page, report: {}, pieces: [] };
      since = Date.now();
    }
  }
  const plannedEntries = plan.entries.map(({ voice, notes }) => ({ voice, startStep: notes[0].startStep, endStep: notes.at(-1).startStep + notes.at(-1).durationSteps }));
  return { page, report: result.report, pieces: result.settings.map(({ voices, harmonies, cost }) => ({ cost, piece: buildPiece({ measures: page.measures, keyCtx: page.keyCtx, voices, harmonies, stepsPerQuarter: page.stepsPerQuarter, meter: page.meter,
    vocalRanges: page.vocalRanges ?? null, harmonicRhythm: 'half-bars', plannedEntries }) })) };
}

/** Entry point of a helper worker. Only pitches, rhythm and chord names travel back. */
export async function runImitationTask({ plan, free, setting, seed, ...options }, shouldCancel) {
  const { pieces, report } = await writePoint(plan, free, setting, { ...options, random: generator(seed), shouldCancel });
  return parcel(pieces, report);
}

/**
 * What travels back: the best of the settings by the common measure for finished settings (refine.js), here per bar, and by their
 * close: that of the time has a leading tone and a suspension before it. `hopeless`: whatever luck another try has, there is no way.
 * `blocked`: the step at which no way led on.
 */
const parcel = (pieces, report) => ({ hopeless: Boolean(report.hopeless), blocked: pieces.length ? null : report.blocked ?? null,
  settings: pieces.map(({ cost, piece }) => ({ cost, piece, style: styleOf(piece) / piece.measures + CLOSING * closeCost(piece) })).sort((a, b) => a.style - b.style).slice(0, 3).map(({ cost, piece, style }) => ({ cost, style, measures: piece.measures,
    notes: Object.fromEntries(piece.activeVoiceIds.map(id => [id, piece.voices[id].notes.map(({ pitch, startStep, durationSteps }) => [pitch, startStep, durationSteps])])), chords: piece.harmonies.map(({ chord, startStep, endStep }) => [chord.id, startStep, endStep]) })) });

function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- what is taken up, and when ---------------------------------------------------------------------------------

/**
 * The beginnings of a melody that can stand for it, the longest first. Josquin's subjects have 5 to 12 notes and last 1½ to 6½
 * bars, half of them 3 to 4½; they come to rest on a note that is not short and begins on a half note.
 */
export function headsOf(line, { quarter, bar }) {
  const begin = line[0].startStep - line[0].startStep % bar, half = 2 * quarter, heads = [];
  for (let count = line.length - 1; count >= 4; count--) {
    const last = line[count - 1], bars = (last.startStep + last.durationSteps - begin) / bar;
    if (bars > LONGEST_HEAD || last.durationSteps < half || last.startStep % half || !isLongEnough(count, bars)) continue;
    heads.push(line.slice(0, count));
  }
  return heads.slice(0, 4);
}
const isLongEnough = (count, bars) => bars >= (count > 4 ? 1.5 : count === 4 ? 3 : Infinity);

/** What is tried one after the other. `share`: up to which part of the time. `isCut`: a rest has cut the line short, so it has to be long enough like any beginning. */
function stagesFor(setting, line, isCut = false) {
  const { quarter, meter } = setting, bar = barStepsFor(meter, quarter), bars = (line.at(-1).startStep + line.at(-1).durationSteps - line[0].startStep) / bar, heads = headsOf(line, { quarter, bar });
  const near = [2, 1, 3], whole = bars <= LONGEST_SUBJECT && (isCut ? isLongEnough(line.length, bars) : line.length >= SHORTEST), kept = bars <= LONGEST_LINE;
  const stages = [
    ...(whole ? [{ subject: line, line, distances: near, share: heads.length ? 0.35 : 0.75 }] : []),
    ...(kept ? heads.map((subject, i) => ({ subject, line, distances: near, share: (whole ? 0.35 : 0) + (whole ? 0.3 : 0.6) * (i + 1) / heads.length })) : []),
    ...heads.map((subject, i) => ({ subject, line: subject, distances: near, share: kept ? 0.65 + 0.2 * (i + 1) / heads.length : (i + 1) / heads.length })),
    ...(whole ? [{ subject: line, line, distances: [4, 5], share: 1 }] : []),
  ];
  return stages;
}

/** The plans in turn from groups that differ in distances and intervals, so that the first few are not all alike. */
function inTurn(plans, bar) {
  const groups = new Map(), list = [];
  for (const plan of plans) {
    const key = plan.entries.map(({ notes, steps }) => `${notes[0].startStep / bar}/${((steps % 7) + 7) % 7}`).join(' ');
    groups.set(key, [...(groups.get(key) ?? []), plan]);
  }
  for (let k = 0; list.length < Math.min(plans.length, MOST_PLANS); k++) for (const group of groups.values()) if (group[k]) list.push(group[k]);
  return list;
}

/** What the user has entered, in the register of its voice, with the key and the voices. */
function settingOf({ fixedMelody, cantusPitches, voiceRoles, meter = '4/4', vocalRanges, mode = 'auto', tonic = 'auto', musicaFicta = true, autoTransposeCf = true }) {
  const meterId = resolveMeter(fixedMelody?.meter ?? meter).id, active = VOICE_IDS.filter(id => voiceRoles[id] && voiceRoles[id] !== 'off'), lead = active.find(id => ['cantus', 'melody'].includes(voiceRoles[id]));
  if (lead == null) throw new Error('Genau eine Stimme muss als Cantus Firmus ausgewählt sein.');
  if (active.some(id => voiceRoles[id] === 'iso')) throw new Error(`„Wie Cantus“ verträgt sich nicht mit Imitation: Nach dem Soggetto singt die Vorgabestimme frei weiter.`);
  const bar = barStepsFor(meterId, QUARTER), ranges = vocalRanges || VOCAL_RANGES;
  const melody = fixedMelody ? normalizeFixedMelody(fixedMelody, { preserveSpelling: true, minMeasures: 1 })
    : { measures: cantusPitches.length, stepsPerQuarter: QUARTER, notes: cantusPitches.map((pitch, i) => ({ pitch, startStep: i * bar, durationSteps: bar })) };
  const scale = QUARTER / melody.stepsPerQuarter, notes = melody.notes.map(note => ({ pitch: note.pitch, startStep: note.startStep * scale, durationSteps: note.durationSteps * scale }));
  const fit = fitMelodyToVoiceRange(notes, lead, autoTransposeCf, voiceRoles, ranges), shift = fit.shiftSemitones, root = tonic == null || tonic === 'auto' ? tonic : mod12(Number(tonic) + shift);
  const keyCtx = detectKeyFromMelody(fit.notes, melody.measures, QUARTER, mode, root, meterId, { musicaFicta });
  return { notes: fit.notes.map(({ pitch, startStep, durationSteps }) => ({ pitch, startStep, durationSteps })), shift,
    setting: { keyCtx, lead, voices: active.filter(id => id === lead || voiceRoles[id] === IMITATION), along: Object.fromEntries(active.filter(id => id !== lead && voiceRoles[id] !== IMITATION).map(id => [id, voiceRoles[id]])), ranges, quarter: QUARTER, meter: meterId } };
}

// --- the search -------------------------------------------------------------------------------------------------

/** Whether the user has set a voice to imitation. */
export const wantsImitation = voiceRoles => Object.values(voiceRoles).includes(IMITATION);

/**
 * The point of imitation for the given melody. Throws when there is none: what merely looks like one is not handed out.
 * `entryReport.imitation`: how much of the melody is taken up, and who enters when.
 */
export async function solveImitation(options) {
  const { effort = 'standard', workerPool = null, shouldCancel, onProgress, onPreview, ruleProfile } = options, started = Date.now(), total = (SECONDS[effort] ?? SECONDS.standard) * 1000;
  const { notes, shift, setting } = settingOf(options), line = unbroken(notes), bar = barStepsFor(setting.meter, QUARTER);
  const cancelled = () => { if (shouldCancel?.()) throw new Error('Abgebrochen.'); };
  const report = (share, message) => onProgress?.({ phase: 'skeleton', percent: Math.max(5, Math.min(97, Math.round(share * 100))), message, elapsedMs: Date.now() - started });
  const others = Object.keys(setting.along).map(Number), stages = stagesFor(setting, line, line.length < notes.length);
  if (!stages.length) throw new Error('Für eine Imitation muss die Melodie mit mindestens fünf Tönen ohne Pause beginnen, und der letzte davon darf nicht zu kurz sein.');
  let found = [], chosen = null;
  // First a stage is left as soon as its plans fail alike, then the time that remains is for patience.
  for (const patient of [false, true]) for (const [i, stage] of stages.entries()) {
    const now = Date.now(), until = patient ? now + (started + total - now) / (stages.length - i) : started + total * stage.share;
    if (chosen || now > until - 500) continue;
    stage.plans ??= inTurn(entryPlans(stage.subject, { ...setting, others, bar, distances: stage.distances, line: stage.line }), bar);
    stage.memory ??= { dead: new Set(), lessons: lessonsOf(), turn: 0 };
    if (!stage.plans.length) continue;
    const whole = stage.subject.length === notes.length;
    found = await searchStage(stage.plans, setting, { ...stage.memory, memory: stage.memory, patient, until, last: started + total, more: 1000 * (MORE[effort] ?? MORE.standard), workerPool, shouldCancel, show: onPreview && scorePreview(onPreview, 'florid'),
      tell: () => report((Date.now() - started) / total, whole ? 'Imitation: Einsätze mit der ganzen Melodie …' : 'Imitation: Einsätze mit dem Anfang der Melodie …') });
    cancelled();
    if (found.length) chosen = stage;
  }
  if (!found.length) throw new Error('Zu dieser Melodie und Besetzung wurde keine echte Imitation gefunden, deshalb gibt es keinen Satz. Ein kürzeres Soggetto, weniger imitierende Stimmen oder mehr Sorgfalt können helfen.');

  const { plan, setting: { cost, measures, notes: sung, chords } } = found[0], byId = new Map(setting.keyCtx.chords.map(chord => [chord.id, chord]));
  const roleOf = id => id === setting.lead ? 'melody' : setting.along[id] ?? 'sp5';
  const plannedEntries = plan.entries.map(({ voice, notes: own }) => ({ voice, startStep: own[0].startStep, endStep: own.at(-1).startStep + own.at(-1).durationSteps }));
  const piece = buildPiece({ measures, keyCtx: setting.keyCtx, stepsPerQuarter: QUARTER, meter: setting.meter, vocalRanges: setting.ranges === VOCAL_RANGES ? null : setting.ranges, harmonicRhythm: 'half-bars', plannedEntries,
    voices: Object.fromEntries(Object.entries(sung).map(([id, list]) => [id, { role: roleOf(Number(id)), notes: list.map(([pitch, startStep, durationSteps]) => ({ pitch, startStep, durationSteps })) }])),
    harmonies: chords.map(([id, startStep, endStep]) => ({ chord: byId.get(id), startStep, endStep })) });
  const profile = ruleProfile ? normalizeProfile(ruleProfile) : {}, reference = validatePiece(piece, { dissonance: true }), validation = evaluateProfile(reference, profile), elapsedMs = Date.now() - started;
  onProgress?.({ phase: 'done', percent: 100, message: 'Fertig', elapsedMs });
  const { subject } = chosen, end = subject.at(-1).startStep + subject.at(-1).durationSteps;
  return { piece, keyCtx: piece.keyCtx, validation, ...(Object.keys(profile).length ? { reference } : {}), musicalityPenalty: computeMusicalityPenalty(piece, reference), score: cost, cantusTranspositionSemitones: shift,
    fallbackTier: validation.yellowCount ? 'expanded' : 'strict', effort, elapsedMs, entryReport: { restIgnored: Boolean(options.allowInternalRests), imitation: {
      notes: subject.length, of: notes.length, bars: Math.ceil(end / bar), sung: chosen.line.length, hasRest: line.length < notes.length,
      entries: plan.entries.map(({ voice, steps, notes: own }) => ({ voice, startStep: own[0].startStep, steps })) } } };
}

/**
 * What failures teach: plans with the same first entries mostly get stuck at the same place. `against`: how many tries failed at
 * a place up to which they were like this plan. `doubt` also counts how often the plan itself has been begun.
 */
function lessonsOf() {
  const failures = new Map(), places = new Set(), signs = new Map(), begun = new Map();
  const signOf = (plan, at) => {
    const known = signs.get(plan) ?? signs.set(plan, new Map()).get(plan);
    if (!known.has(at)) known.set(at, `${at}/${plan.entries.filter(({ notes }) => notes[0].startStep <= at).map(({ voice, steps, notes }) => `${voice}:${notes[0].startStep}:${steps}`).join(' ')}`);
    return known.get(at);
  };
  const against = plan => [...places].reduce((sum, at) => sum + (failures.get(signOf(plan, at)) ?? 0), 0);
  return { against, doubt: plan => against(plan) + 2 * (begun.get(plan) ?? 0), begin: plan => begun.set(plan, (begun.get(plan) ?? 0) + 1),
    learn(plan, at) { const sign = signOf(plan, at); places.add(at); failures.set(sign, (failures.get(sign) ?? 0) + 1); } };
}

/**
 * Tries the plans, first all of them for a short while, then the ones that worked out more patiently; those that are like the ones
 * that failed come last, and unless it is `patient` the stage ends with them. Ends some time after the first find. Returns
 * { plan, setting } for every find, the best sounding first.
 */
async function searchStage(plans, setting, { dead, lessons, memory, patient, until, last, more, workerPool, shouldCancel, show, tell }) {
  const began = Date.now(), found = [], jobs = new Map(), ways = [];
  let end = until;
  const isLate = () => Date.now() > end || shouldCancel?.();
  const next = () => {
    const { turn } = memory;
    if (!ways.length) { // once more, with other luck, more time and, every other time, another length
      const open = plans.filter(plan => !dead.has(plan)), good = open.filter(plan => found.some(find => find.plan === plan));
      if (!open.length || turn > 40) return null;
      for (const plan of good.length ? [...good, ...open.slice(0, 2 * good.length)] : open) ways.push({ plan, seed: 100 * turn + plans.indexOf(plan) + 1, free: 3 + turn % 2, seconds: LONGEST_TRY, ...(patient || found.length ? {} : { stall: STALL, map: QUICK_MAP }), enough: good.includes(plan) ? 30 : 4 });
      memory.turn++;
    }
    if (found.length) return ways.shift();
    const doubts = ways.map(({ plan }) => lessons.doubt(plan)), least = Math.min(...doubts);
    return !patient && least >= ALIKE ? null : ways.splice(doubts.indexOf(least), 1)[0];
  };
  const isGivenUp = plan => !patient && !found.length && lessons.against(plan) >= ALIKE;
  const accept = (plan, { hopeless, blocked, settings }) => {
    if (hopeless) dead.add(plan);
    if (blocked != null) lessons.learn(plan, blocked);
    for (const item of settings) found.push({ plan, setting: item, worth: item.style + ORDER * plan.cost });
    if (settings.length && end === until) {
      end = Math.min(last, Date.now() + Math.max(more, 0.6 * (Date.now() - began)));
      ways.length = 0; // from here on the good plans come first
    }
  };
  const taskOf = ({ plan, ...way }) => ({ plan, setting, width: 30, ...way });
  const launch = () => {
    while (workerPool?.size >= 2 && !isLate()) {
      const way = next(), job = way && workerPool.run('writeImitation', taskOf(way));
      if (!job) { if (way) ways.unshift(way); return; }
      lessons.begin(way.plan); jobs.set(job, way.plan);
      job.then(result => accept(way.plan, result), () => {}).then(() => { jobs.delete(job); launch(); });
    }
  };
  // This thread writes along and shows what that looks like.
  let way = next();
  if (way) lessons.begin(way.plan);
  launch();
  while (way && !isLate()) {
    const { plan, free, seed, ...patience } = way;
    tell();
    const { pieces, report } = await writePoint(plan, free, setting, { ...patience, width: 30, random: generator(seed), shouldCancel: () => isLate() || isGivenUp(plan), onPreview: show });
    accept(plan, parcel(pieces, report));
    if ((way = next())) lessons.begin(way.plan);
  }
  while (!isLate() && [...jobs.values()].some(plan => !isGivenUp(plan))) { tell(); await new Promise(resolve => setTimeout(resolve, 50)); }
  end = 0; // whoever comes back now is too late
  for (const job of jobs.keys()) job.recall();
  return found.sort((a, b) => a.worth - b.worth);
}

const SHORTEST = 4; // notes of a melody that is taken up as a whole
const LONGEST_HEAD = 6.5, LONGEST_SUBJECT = 8, LONGEST_LINE = 12; // bars: of a beginning, of a melody taken up as a whole, of one that the given voice sings to its end
const MOST_PLANS = 200;
const ALIKE = 6; // failures at the same place after which a plan with the same beginning is not tried at first; a plan of its own gets three tries
const LONGEST_TRY = 6; // seconds for one plan
const STALL = 1200; // ms without any progress after which a try is given up, unless there is time for patience; those that succeed rarely pause for longer than 900
const QUICK_MAP = 300; // how much of the ways of whole notes and syncopations is charted for such a try: a third, and as many of them succeed
const ORDER = 20, CLOSING = 2; // what the order of the entries (soggetto.js) and the close weigh beside the sound of a bar
const MORE = { fast: 4, standard: 8, thorough: 20, deep: 45 }; // seconds in which the search goes on after the first find, at least
const SECONDS = { fast: 15, standard: 40, thorough: 80, deep: 150 }; // for everything

export { entryPlans };
