// Opt-in search on complete settings. Keep the original result available
// until an independently validated setting can take its place.
import { replaceVoiceInPiece } from '../theory/score.js';
import { timeBounds } from '../theory/meter.js';
import { lockWindow } from '../theory/locks.js';
import { validatePiece } from '../validator/validator.js';
import { compatible, motifReply, preservesTexture, review } from './variants.js';
import { cantusSubjects, identifyEntry, planAnswers } from './subjects.js';
import { computeMusicalityPenalty } from './musicality.js';
import { profileRank } from './profileSearch.js';
import { repairScore } from './repair.js';

const budgets = {
  fast:     { settings: 2, trials: 310, repairs: 2 },
  standard: { settings: 3, trials: 500, repairs: 4 },
  thorough: { settings: 4, trials: 680, repairs: 6 },
  deep:     { settings: 5, trials: 880, repairs: 9 },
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

function judge(piece, plans, base, profile) {
  const entries = plans.map(p => identifyEntry(piece, p.subject, p.voice, p.startStep));
  if (entries.some(e => !e)) return null;
  const state = review(piece, profile, false);
  if (!state.views.every((v, i) => withinBudget(v, base.views[i])) || !preservesTexture(state, base)) return null;
  const display = state.views[1];
  if (piece.plannedRest && !display.violations.some(v => v.code === 'Y18_REST')) return null;
  const music = computeMusicalityPenalty(piece, display);
  if (music > base.music + 350 + Math.abs(base.music) * 0.1) return null;
  const style = display.greenCost / 4 + music / 65;
  const strength = plans.reduce((sum, p, i) => sum + (i ? 24 : p.value), 0);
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

async function findAnswers(base, alternatives, subjects, profile, options) {
  const budget = budgets[options.effort] ?? budgets.standard;
  const near = [], accepted = [];
  const retain = (list, item, size) => {
    list.push(item);
    list.sort((a,b) => b.rank - a.rank);
    if (list.length > size) list.pop();
  };
  let best = null, tested = 0;
  const consider = (piece, plans) => {
    const candidate = judge(piece, plans, base, profile);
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
      const screen = validatePiece(piece, { maxRedCount: 1, skipDetails: true, dissonance: true,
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
      if (!validatePiece(next, { maxRedCount: 0, dissonance: true }).redCount) consider(next, [first, plan]);
    }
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

function addBreath(solutions, base, profile, options) {
  let best = null;
  for (const setting of solutions) {
    for (const { trial, announces, measured } of breaths(setting)) {
      checkCancel(options);
      if (validatePiece(trial, { maxRedCount: 0, dissonance: true }).redCount) continue;
      const candidate = judge(trial, setting.plans, base, profile);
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

export async function shapeEntries(result, alternatives, options, profile = {}) {
  checkCancel(options);
  let base = review(result.piece, profile, false);
  const report = { entries: [], restsRequested: Boolean(options.allowInternalRests) };
  const safe = setting => setting.views.every(v => !v.aborted && !v.redCount);
  if (!safe(base)) {
    // Even a custom profile that turns a red rule off cannot admit a red
    // exercise. Try a complete, compatible finalist before falling back.
    base = startingPoints(result.piece, alternatives, 8).slice(1)
      .map(p => review(p, profile, false)).filter(safe)
      .sort((a,b) => a.views[1].yellowCost - b.views[1].yellowCost)[0];
    if (!base) return { ...result, entryReport: { ...report, reason: 'unsafe' } };
  }
  base.music = computeMusicalityPenalty(base.piece, base.views[1]);
  let best = null, accepted = [];
  if (options.imitation) {
    const subjects = cantusSubjects(base.piece);
    if (subjects.length) ({ best, accepted } = await findAnswers(base, alternatives, subjects, profile, options));
    if (!best) report.reason = subjects.length ? 'quality' : 'unsuitable';
  }
  if (options.allowInternalRests) {
    const solutions = best ? [best, ...accepted] : [...accepted, { piece: base.piece, entries: [], plans: [] }];
    const breathing = addBreath(solutions, base, profile, options);
    if (breathing && (!best || better(breathing, best))) best = breathing;
    if (best?.entries.length) delete report.reason;
  }
  checkCancel(options);
  if (!best && base.piece === result.piece) return { ...result, entryReport: report };
  best ??= { piece: base.piece, entries: [], display: base.views[1], validation: base.views[3], music: base.music };
  const { piece, entries, display, validation, music } = best;
  report.entries = entries.sort((a,b) => a.startStep - b.startStep);
  if (piece.plannedRest) report.rest = piece.plannedRest;
  const next = { ...result, piece, keyCtx: piece.keyCtx, validation, musicalityPenalty: music,
    entryReport: report, motif: motifReply(piece) };
  if (next.fallbackTier === 'best_effort') next.fallbackTier = 'expanded';
  if (Object.keys(profile).length) {
    next.reference = display;
    next.score = profileRank(validation, music, piece.harmonicRhythm === 'half-bars');
  }
  return next;
}
