/**
 * One rest within a voice, where the user allows it (`allowInternalRests`): a yellow finding by §18 (`Y18_REST`), the only
 * one. All voices are written anew around it (writer.js); where no such setting turns up, or none that sounds as well as the
 * one without, the rest is cut out of the finished setting.
 */
import { replaceVoiceInPiece } from '../theory/score.js';
import { timeBounds } from '../theory/meter.js';
import { validatePiece } from './judge.js';
import { motifReply, preservesTexture, review } from './variants.js';
import { computeMusicalityPenalty } from './musicality.js';
import { scorePreview } from './preview.js';
import { profileRank } from './profileSearch.js';
import { canRefine, refineFinalists, styleOf } from './refine.js';
import { fairCopy, faultsOfMelody, nameOf, pageOf, writeOnce } from './rewrite.js';
import { evaluateProfile } from '../validator/ruleProfile.js';

const isGiven = role => role === 'cantus' || role === 'melody';

function checkCancel(options) {
  if (options.shouldCancel?.()) throw new Error('Abgebrochen.');
}

// --- written anew with a rest --------------------------------------------------------------------------------

/** The places where this voice could be silent: at most a whole bar long, never in the cadence, and not before it has sung a phrase. */
function placesFor(page, voice) {
  const { bar } = timeBounds(page), quarter = page.stepsPerQuarter ?? 1, { role } = page.voices[voice], unit = role === 'sp1' ? bar : bar === 3 * quarter ? quarter : 2 * quarter, found = [];
  for (let end = 2 * bar; end < (page.measures - 2) * bar; end += unit) for (let length = unit; length <= bar; length += unit) {
    if (end - length >= (role === 'sp1' ? 3 * bar : bar * 3 / 2)) found.push({ voice, startStep: end - length, endStep: end });
  }
  return found;
}

/** Tries the places for a rest in this voice one after the other, far apart, until one of them works out. */
async function writeWithRest(page, { voice, seed = 1, seconds, ...way }, hooks) {
  const until = Date.now() + seconds * 1000, places = placesFor(page, voice);
  for (let turn = seed - 1; places.length && Date.now() < until && !hooks.shouldCancel?.(); turn++) {
    const rest = places[turn * (places.length % 7 ? 7 : 5) % places.length];
    const { settings } = await writeOnce(page, { ...way, seed, rest, seconds: Math.min(ONE_PLACE, Math.max(1, (until - Date.now()) / 1000)) }, hooks);
    if (settings.length) return settings.map(setting => ({ ...setting, rest }));
  }
  return [];
}

/** Entry point of a helper worker. */
export const runRestTask = ({ page, options }, shouldCancel) => writeWithRest(page, options, { shouldCancel });

/** The settings with a rest, and nothing else against them, that sound about as well as the one without, the best first. */
async function rewritten(base, options, profile) {
  const { effort = 'standard', workerPool = null, shouldCancel, onPreview } = options, patience = PATIENCE[effort] ?? 1, page = pageOf(base), own = faultsOfMelody(base), scale = (base.stepsPerQuarter ?? 1) / (page.stepsPerQuarter ?? 1);
  const personal = Object.keys(profile).length ? profile : null, show = onPreview && scorePreview(onPreview, 'repair'), preview = show && ((writer, state, event) => show(writer.sketch(state), event.t)), found = new Map();
  const accept = settings => {
    for (const setting of settings) {
      const piece = fairCopy(base, page, setting), key = piece.activeVoiceIds.map(id => piece.voices[id].notes.map(note => note.pitch + '/' + note.startStep).join()).join('|');
      if (found.has(key)) continue;
      piece.plannedRest = { voice: setting.rest.voice, startStep: setting.rest.startStep * scale, endStep: setting.rest.endStep * scale };
      const isClean = sparing => {
        const v = validatePiece(piece, { dissonance: true, sparing });
        return (personal ? evaluateProfile(v, personal) : v).violations.every(finding => finding.severity === 'green' || (finding.code === 'Y18_REST' && finding.severity === 'yellow') || own.includes(nameOf(finding)));
      };
      const sparing = isClean(true);
      if (sparing || isClean(false)) found.set(key, { piece, sparing, worth: styleOf(piece, sparing) + (sparing ? 0 : FREEDOM_COST) });
    }
  };
  const voices = base.activeVoiceIds.filter(id => isRestful(base, id)), ways = [1, 2].flatMap(seed => voices.map(voice => ({ voice, seed, width: 100, seconds: TRY * patience, lowest: false, sparing: true, hurry: true, given: own })));
  const until = Date.now() + ALL * patience * 1000, jobs = new Set(), isLate = () => Date.now() > until || shouldCancel?.();
  const launch = () => {
    while (ways.length && !isLate()) {
      const way = ways.shift(), job = workerPool?.size >= 2 ? workerPool.run('writeRest', { page, options: way }) : null;
      if (!job) { ways.unshift(way); return; }
      jobs.add(job); job.then(accept, () => {}).then(() => { jobs.delete(job); launch(); });
    }
  };
  launch();
  while (ways.length && !isLate()) accept(await writeWithRest(page, ways.shift(), { shouldCancel: isLate, onPreview: preview }));
  while (jobs.size) {
    await new Promise(resolve => setTimeout(resolve, 50));
    if (isLate()) { ways.length = 0; for (const job of jobs) { job.recall(); jobs.delete(job); } }
  }
  checkCancel(options);
  return [...found.values()].sort((a, b) => a.worth - b.worth)
    .filter(({ piece, sparing }) => styleOf(piece, sparing) <= styleOf(base, sparing) + REST_TOLERANCE || validatePiece(base, { dissonance: true, sparing }).yellowCount);
}

/** The best of them with its free notes heard once more. */
async function polished([best, ...others], { effort, workerPool, shouldCancel, onPreview }) {
  const rivals = others.filter(({ sparing }) => sparing === best.sparing).map(({ piece }) => piece);
  const piece = await refineFinalists(best.piece, rivals, { effort, sparing: best.sparing, songs: !canRefine(best.piece), workerPool, shouldCancel, onPreview });
  return piece?.plannedRest && validatePiece(piece, { dissonance: true }).violations.some(({ code }) => code === 'Y18_REST') ? { ...best, piece } : best;
}

// A rest would break the chain of suspensions, and voices in mixed values have their rhythm handed in.
const isRestful = (piece, id) => ['sp1', 'sp2', 'sp3'].includes(piece.voices[id].role) || (piece.voices[id].role === 'iso' && canRefine(piece));
const REST_TOLERANCE = 350; // how much worse a setting with a rest may sound than the one without
const FREEDOM_COST = 100; // what the freedoms of the rule text (SPARED in validator.js) have to be worth
const ONE_PLACE = 1.2, TRY = 4, ALL = 10; // seconds for one place, for one voice, for everything
const PATIENCE = { fast: 0.7, standard: 1, thorough: 1.3, deep: 1.6 };

// --- cut out of the finished setting --------------------------------------------------------------------------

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
    if (isGiven(role) || role === 'sp4') continue;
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

/** Lets one voice of a finished setting rest for a while where that works out. `entryReport.rest` tells where. */
export async function allowRest(result, options, profile = {}) {
  checkCancel(options);
  const base = result.piece, settings = await rewritten(base, options, profile), count = sparing => validatePiece(base, { dissonance: true, sparing }).yellowCount;
  const { piece } = settings.length ? await polished(settings, options) : { piece: withBreath(base, options, profile, count(true) === count(false)) ?? base};
  const report = piece.plannedRest ? { rest: piece.plannedRest } : {};
  if (piece === base) return { ...result, entryReport: report };
  const reference = validatePiece(piece, { dissonance: true, sparing: false }), validation = evaluateProfile(reference, profile), music = computeMusicalityPenalty(piece, reference);
  const next = { ...result, piece, keyCtx: piece.keyCtx, validation, musicalityPenalty: music, entryReport: report, motif: motifReply(piece) };
  if (next.fallbackTier === 'best_effort') next.fallbackTier = 'expanded';
  if (Object.keys(profile).length) {
    next.reference = reference;
    next.score = profileRank(validation, music, piece.harmonicRhythm === 'half-bars');
  }
  return next;
}
