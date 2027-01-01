// Opt-in search on complete settings. Keep the original result available
// until an independently validated setting can take its place.
import { replaceVoiceInPiece } from '../theory/score.js';
import { timeBounds } from '../theory/meter.js';
import { lockWindow } from '../theory/locks.js';
import { validatePiece } from './judge.js';
import { compatible, motifReply, preservesTexture, review } from './variants.js';
import { cantusSubjects, identifyEntry, planAnswers } from './subjects.js';
import { computeMusicalityPenalty } from './musicality.js';
import { profileRank } from './profileSearch.js';
import { repairScore } from './repair.js';
import { rebuild, refineScore } from './refine.js';
import { evaluateProfile } from '../validator/ruleProfile.js';

const budgets = {
  fast:     { settings: 2, trials: 310, repairs: 2, fits: 2, ms: 300 },
  standard: { settings: 3, trials: 500, repairs: 4, fits: 4, ms: 500 },
  thorough: { settings: 4, trials: 680, repairs: 6, fits: 5, ms: 700 },
  deep:     { settings: 5, trials: 880, repairs: 9, fits: 6, ms: 900 },
};

function checkCancel(options) {
  if (options.shouldCancel?.()) throw new Error('Abgebrochen.');
}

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

function judge(piece, plans, base, profile, sparing) {
  const entries = plans.map(p => identifyEntry(piece, p.subject, p.voice, p.startStep));
  if (entries.some(e => !e)) return null;
  const state = review(piece, profile, false, sparing);
  if (!state.views.every((v, i) => withinBudget(v, base.views[i])) || !preservesTexture(state, base)) return null;
  const display = state.views[1];
  if (piece.plannedRest && !display.violations.some(v => v.code === 'Y18_REST')) return null;
  const music = computeMusicalityPenalty(piece, display);
  if (music > base.music + 350 + Math.abs(base.music) * 0.1) return null;
  const style = display.greenCost / 4 + music / 65;
  const strength = plans.reduce((sum, p, i) => sum + (i ? 24 : p.value), 0);
  // An answer has to be worth what it takes from the sound: three notes from the middle of the melody hardly ever are.
  if (plans.length && strength < style - base.views[1].greenCost / 4 - base.music / 65) return null;
  return { piece, plans, entries, display, validation: state.views[3], music,
    warnings: warnings(display), personal: warnings(state.views[3]), value: strength - style };
}

function better(a, b) {
  if (!a) return false;
  if (!b) return true;
  return (a.warnings.count - b.warnings.count || a.warnings.cost - b.warnings.cost ||
          a.personal.count - b.personal.count || a.personal.cost - b.personal.cost ||
          b.value - a.value) < 0;
}

function insertAnswer(piece, plan) {
  const notes = piece.voices[plan.voice].notes.slice();
  notes.splice(plan.index, plan.remove, ...plan.answer);
  if (plan.delayEntry) notes.splice(0, plan.index);
  return replaceVoiceInPiece(piece, plan.voice, notes);
}

// Prefer independent melodic material to a long list of minor variations
// from the first harmony search. Keep settings with a different Cantus out.
function startingPoints(original, alternatives, limit) {
  const settings = [], seen = new Set();
  for (const p of [original, ...alternatives]) {
    if (p !== original && (!compatible(p, original) || p.foundation)) continue;
    const key = p.activeVoiceIds.map(id => p.voices[id].notes.map(n => n.pitch + '/' + n.startStep).join()).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    settings.push(p);
    if (settings.length === limit) break;
  }
  return settings;
}

// Reserve part of the budget for answers outside the head and for short
// subjects, otherwise a perfectly singable fallback may never be tried.
function shortlist(plans, count) {
  const long = plans.filter(p => p.answer.length >= 4);
  const short = plans.filter(p => p.answer.length === 3 && !p.delayEntry);
  const head = long.filter(p => p.subject.phrase[0].index === 0 && !p.delayEntry);
  const delayed = long.filter(p => p.delayEntry);
  const later = long.filter(p => p.subject.phrase[0].index > 0);
  const first = delayed.slice(0, Math.ceil(count * .18));
  const choices = [...first, ...head.slice(0, Math.ceil(count * .55) - first.length), ...later.slice(0, Math.ceil(count * .25)),
                   ...short.slice(0, Math.ceil(count * .20))];
  return choices.length >= count ? choices : [...new Set([...choices, ...plans])].slice(0, count);
}

async function polish(piece, plans, options, profile, budget) {
  const { bar, end } = timeBounds(piece);
  const cadence = (piece.measures - 2) * bar;
  const locks = [...piece.activeVoiceIds, 'chord'].map(id => lockWindow(piece, id, cadence, end));
  for (const plan of plans) {
    const last = plan.answer.at(-1);
    locks.push(lockWindow(piece, plan.voice, plan.startStep, last.startStep + last.durationSteps));
  }
  const repaired = await repairScore(piece, { dissonance: true, manual: false, budget, locks,
    shouldCancel: options.shouldCancel, profile: Object.keys(profile).length ? profile : null });
  return repaired.changed && compatible(repaired.piece, piece) ? repaired.piece : null;
}

/**
 * Lets the other notes and the harmony adapt to the answers, which stay as they are. An answer that did not fit at
 * first may do so afterwards, and one that did sounds better. Helpers walk several ways at the same time.
 */
async function adapt(candidates, { ms }, { workerPool, shouldCancel, onPreview }, sparing) {
  const helpers = workerPool?.size >= 2 ? workerPool.size : 0, copies = helpers ? Math.max(1, Math.ceil(2 * helpers / candidates.length)) : 1;
  const walks = candidates.flatMap(({ piece, plans }) => Array.from({ length: copies }, (_, i) => ({ piece, plans, seed: i + 1,
    held: plans.map(({ voice, startStep, answer }) => ({ voice, startStep, endStep: answer.at(-1).startStep + answer.at(-1).durationSteps })) })));
  const task = ({ piece, seed, held }) => ({ piece, budgetMs: ms, seed, limits: null, sparing, songs: true, held });
  if (helpers) {
    const results = await workerPool.map(walks, 'refineScore', task, { shouldCancel });
    return results.flatMap((result, i) => result ? [{ plans: walks[i].plans, piece: rebuild(walks[i].piece, result) }] : []);
  }
  const found = [];
  for (const walk of walks) {
    const { piece, ...options } = task(walk), { changed, piece: adapted } = await refineScore(piece, { ...options, shouldCancel, onPreview });
    if (changed) found.push({ plans: walk.plans, piece: adapted });
  }
  return found;
}

/** The most characteristic answers first, those that already fit before those that do not yet; at most two of the same place. */
function worthAdapting(accepted, near, count) {
  const strength = ({ plans: [plan], piece }) => plan.value - (accepted.some(a => a.piece === piece) ? 0 : 15), places = new Map();
  return [...accepted, ...near.map(({ piece, plan }) => ({ piece, plans: [plan] }))].sort((a, b) => strength(b) - strength(a)).filter(({ plans: [plan] }) => {
    const place = plan.voice + '/' + plan.startStep, used = places.get(place) ?? 0;
    places.set(place, used + 1);
    return used < 2;
  }).slice(0, count);
}

async function findAnswers(base, alternatives, subjects, profile, options, sparing) {
  const budget = budgets[options.effort] ?? budgets.standard;
  const near = [], accepted = [];
  const retain = (list, item, size) => {
    list.push(item);
    list.sort((a,b) => b.rank - a.rank);
    if (list.length > size) list.pop();
  };
  let best = null, tested = 0;
  const consider = (piece, plans) => {
    const candidate = judge(piece, plans, base, profile, sparing);
    if (!candidate) return;
    if (plans.length === 1) retain(accepted, { ...candidate, rank: candidate.value }, 6);
    if (better(candidate, best)) best = candidate;
  };
  const settings = startingPoints(base.piece, alternatives, budget.settings);
  for (const setting of settings) {
    checkCancel(options);
    const plans = shortlist(planAnswers(setting, subjects), budget.trials);
    for (const plan of plans) {
      if (++tested % 64 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
        checkCancel(options);
      }
      const piece = insertAnswer(setting, plan);
      const screen = validatePiece(piece, { maxRedCount: 1, skipDetails: true, dissonance: true, sparing,
        includeInputWarnings: false, includeStrictNotes: false });
      if (screen.aborted) continue;
      if (withinBudget(screen, base.views[1])) consider(piece, [plan]);
      else if (plan.answer.length >= 4 && screen.yellowCount <= base.views[1].yellowCount + 1) {
        retain(near, { piece, plan, rank: plan.estimate - 12 * screen.redCount - 5 * screen.yellowCount }, 24);
      }
    }
    if (best?.entries[0].count >= 5 && best.plans[0].subject.phrase[0].index === 0 &&
        !best.warnings.count && accepted.length >= 4) break;
  }

  const fitting = worthAdapting(accepted, near, budget.fits);
  if (fitting.length) for (const { piece, plans } of await adapt(fitting, budget, options, sparing)) consider(piece, plans);

  // A single neighbouring tone or chord can prevent an otherwise good
  // entrance. Protect both the sung answer and the closing cadence.
  if (!best || best.entries[0].count === 3 || best.warnings.count > 0) {
    for (const { piece, plan } of near.slice(0, budget.repairs)) {
      checkCancel(options);
      const improved = await polish(piece, [plan], options, profile, 95);
      if (improved) consider(improved, [plan]);
    }
  }

  // A second, staggered entrance may share the same subject. Generate it
  // against the changed score so the voices hear one another.
  if (best && base.piece.numVoices >= 3) {
    const one = best;
    const first = one.plans[0];
    const separation = timeBounds(one.piece).bar / 2;
    // Two answers may continue differently after a shared four-note head.
    const related = subjects.filter(s => s.phrase[0] === first.subject.phrase[0] &&
      (s === first.subject || Math.min(first.answer.length, s.phrase.length) >= 4));
    const more = planAnswers(one.piece, related).filter(p => p.voice !== first.voice &&
      Math.abs(p.startStep - first.startStep) >= separation && Math.abs(p.startStep - first.startStep) <= 6 * separation);
    for (const plan of more.slice(0, 160)) {
      checkCancel(options);
      const next = insertAnswer(one.piece, plan);
      if (!validatePiece(next, { maxRedCount: 0, dissonance: true, sparing }).redCount) consider(next, [first, plan]);
    }
    if (best !== one) for (const { piece, plans } of await adapt([best], budget, options, sparing)) consider(piece, plans);
  }
  if (best?.warnings.count) {
    const improved = await polish(best.piece, best.plans, options, profile, 100 + budget.repairs * 35);
    if (improved) consider(improved, best.plans);
  }
  // A phrase break can make the approach to a preferred subject singable
  // even when a continuous line failed. Validate the entire setting again.
  if (options.allowInternalRests) {
    for (const { piece, plan } of near) {
      if (plan.delayEntry) continue;
      const entry = identifyEntry(piece, plan.subject, plan.voice, plan.startStep);
      if (entry) accepted.push({ piece, entries: [entry], plans: [plan], retry: true });
    }
  }
  return { best, accepted };
}

function* breaths(setting) {
  const { piece, entries } = setting;
  const { bar } = timeBounds(piece);
  const quarter = piece.stepsPerQuarter ?? 1;
  const limit = (piece.measures - 2) * bar;
  for (const voice of piece.activeVoiceIds) {
    const { role, notes } = piece.voices[voice];
    if (['cantus', 'melody', 'sp4'].includes(role)) continue;
    for (let i = 2; i < notes.length - 1; i++) {
      const after = notes[i], end = after.startStep;
      if (end >= limit || end % quarter) continue;
      const announces = entries.some(e => e.voice === voice && e.startStep === end);
      if (setting.retry && !announces) continue;
      if (!announces && end % bar) continue;
      for (let j = i - 1; j > 0; j--) {
        const before = notes[j - 1], start = notes[j].startStep;
        if (start < bar || end - start > (piece.numVoices === 2 ? bar / 2 : bar)) break;
        if (start % quarter || end - start < quarter || (end - start < bar / 2 && !announces && piece.numVoices > 2)) continue;
        if (before.crossesBarline || after.crossesBarline || before.pitch === after.pitch ||
            Math.abs(before.pitch - after.pitch) > 7 || notes.slice(j, i).some(n => n.crossesBarline)) continue;
        if (entries.some(e => e.voice === voice && start < e.endStep && e.startStep < end)) continue;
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
        yield { trial, announces, measured: end - start === bar / 2 };
      }
    }
  }
}

function addBreath(solutions, base, profile, options, sparing) {
  let best = null;
  for (const setting of solutions) {
    for (const { trial, announces, measured } of breaths(setting)) {
      checkCancel(options);
      if (validatePiece(trial, { maxRedCount: 0, dissonance: true, sparing }).redCount) continue;
      const candidate = judge(trial, setting.plans, base, profile, sparing);
      if (!candidate) continue;
      const { voice, startStep, endStep } = trial.plannedRest;
      const labels = candidate.display.nctMap.get(voice);
      const spans = trial.voices[voice].atStep;
      if (![startStep - 1, endStep].every(s => labels?.[spans[s].noteIndex]?.type === 'chord')) continue;
      // When both options are on, prefer a rest that actually introduces
      // the subject. Elsewhere require a real saving in existing warnings.
      if (setting.entries.length && !announces && candidate.warnings.count >= base.views[1].yellowCount) continue;
      candidate.value += (announces ? 24 : 0) + (measured ? 3 : 0);
      if (better(candidate, best)) best = candidate;
    }
  }
  return best;
}

/** One search under one reading of the rules: `sparing` does without the freedoms of SPARED (validator.js). */
async function search(piece, alternatives, options, profile, sparing) {
  let base = review(piece, profile, false, sparing);
  const safe = setting => setting.views.every(v => !v.aborted && !v.redCount);
  if (!safe(base)) {
    // Even a custom profile that turns a red rule off cannot admit a red
    // exercise. Try a complete, compatible finalist before falling back.
    base = startingPoints(piece, alternatives, 8).slice(1)
      .map(p => review(p, profile, false, sparing)).filter(safe)
      .sort((a,b) => a.views[1].yellowCost - b.views[1].yellowCost)[0];
    if (!base) return { reason: 'unsafe' };
  }
  base.music = computeMusicalityPenalty(base.piece, base.views[1]);
  let best = null, accepted = [], reason;
  if (options.imitation) {
    const subjects = cantusSubjects(base.piece);
    if (subjects.length) ({ best, accepted } = await findAnswers(base, alternatives, subjects, profile, options, sparing));
    if (!best) reason = subjects.length ? 'quality' : 'unsuitable';
  }
  if (options.allowInternalRests) {
    const solutions = best ? [best, ...accepted] : [...accepted, { piece: base.piece, entries: [], plans: [] }];
    const breathing = addBreath(solutions, base, profile, options, sparing);
    if (breathing && (!best || better(breathing, best))) best = breathing;
    if (best?.entries.length) reason = undefined;
  }
  checkCancel(options);
  return { base, best, reason };
}

/**
 * Looks for a voice that takes up a phrase of the given line (`imitation`), and for one rest inside a voice
 * (`allowInternalRests`). Where nothing suitable is found, the setting stays as it is and the report says why.
 * Like every search it begins sparingly (judge.js), unless the setting itself could not do without the freedoms: then they
 * would count as warnings that a real one might take the place of. What is reported follows the rule text.
 */
export async function shapeEntries(result, alternatives, options, profile = {}) {
  checkCancel(options);
  const report = { entries: [], restsRequested: Boolean(options.allowInternalRests) };
  const count = sparing => validatePiece(result.piece, { dissonance: true, sparing }).yellowCount, sparing = count(true) === count(false);
  let found = await search(result.piece, alternatives, options, profile, sparing);
  if (sparing && (found.reason === 'unsafe' || found.reason === 'quality')) found = await search(result.piece, alternatives, options, profile, false);
  const { base, best, reason } = found;
  if (reason) report.reason = reason;
  if (!best && (!base || base.piece === result.piece)) return { ...result, entryReport: report };
  const { piece, entries } = best ?? { piece: base.piece, entries: [] };
  report.entries = entries.sort((a,b) => a.startStep - b.startStep);
  if (piece.plannedRest) report.rest = piece.plannedRest;
  const reference = validatePiece(piece, { dissonance: true, sparing: false }), validation = evaluateProfile(reference, profile);
  const music = computeMusicalityPenalty(piece, reference);
  const next = { ...result, piece, keyCtx: piece.keyCtx, validation, musicalityPenalty: music,
    entryReport: report, motif: motifReply(piece) };
  if (next.fallbackTier === 'best_effort') next.fallbackTier = 'expanded';
  if (Object.keys(profile).length) {
    next.reference = reference;
    next.score = profileRank(validation, music, piece.harmonicRhythm === 'half-bars');
  }
  return next;
}
