import { diatonicPos, isPitchAllowedForChord, mod12 } from '../theory/key.js';
import { timeBounds } from '../theory/meter.js';
import { replaceVoiceInPiece } from '../theory/score.js';
import { validatePiece } from './judge.js';
import { evaluateProfile } from '../validator/ruleProfile.js';
import { computeMusicalityPenalty } from './musicality.js';
import { WORTHWHILE, styleOf } from './refine.js';
import { roughMoments } from './ear.js';
import { textureIssues } from './texture.js';

const given = track => track.role === 'cantus' || track.role === 'melody';
const costs = ['redCount', 'redCost', 'yellowCost', 'yellowCount', 'greenCost', 'greenCount'];

// Keep both views. A personal downgrade or a Y61 finding visible only in the
// editor must never buy a melodic imitation. Strict annotations cost zero.
export function sameRuleCosts(a, b) {
  return !a.aborted && !b.aborted && costs.every(k => a[k] === b[k]) &&
    (a.styleExceptions?.length ?? 0) === (b.styleExceptions?.length ?? 0);
}

export function position(note, key) {
  const spelling = note.spelling;
  if (spelling && Number.isInteger(spelling.octave) && /^[A-G]$/.test(spelling.step)) {
    return 7 * spelling.octave + 'CDEFGAB'.indexOf(spelling.step);
  }
  return diatonicPos(note.pitch, key);
}

function connected(notes, i) {
  return i + 3 < notes.length && notes[i].endStep === notes[i+1].startStep &&
    notes[i+1].endStep === notes[i+2].startStep && notes[i+2].endStep === notes[i+3].startStep;
}

// A recognizable four-note turn from the given line. Repeated notes and
// unbroken scales would produce numerous incidental matches.
function subject(piece) {
  const voice = piece.activeVoiceIds.find(id => given(piece.voices[id]));
  if (voice == null) return null;
  const notes = piece.voices[voice].notes;
  for (let i = 0; i < 4 && i+3 < notes.length; i++) {
    if (!connected(notes, i)) continue;
    const source = notes.slice(i, i+4);
    const staff = source.map(n => position(n, piece.keyCtx));
    const steps = staff.slice(1).map((p, j) => p - staff[j]);
    if (steps.includes(0) || !steps.some(x => x > 0) || !steps.some(x => x < 0) ||
        new Set(staff).size < 3) continue;
    return { voice, source, offsets: staff.map(p => p - staff[0]) };
  }
  return null;
}

function matchesRhythm(theme, notes, i) {
  if (!connected(notes, i) || notes[i].startStep <= theme.source[0].startStep) return false;
  const a = theme.source[0].durationSteps, b = notes[i].durationSteps;
  return theme.source.every((n, k) => n.durationSteps * b === notes[i+k].durationSteps * a);
}

export function motifReply(piece) {
  const theme = subject(piece);
  if (!theme) return null;
  const limit = (piece.measures - 2) * timeBounds(piece).bar;
  for (const id of piece.activeVoiceIds) {
    const track = piece.voices[id];
    if (given(track)) continue;
    const notes = track.notes;
    for (let i = 0; i+3 < notes.length && notes[i+3].endStep <= limit; i++) {
      if (!matchesRhythm(theme, notes, i)) continue;
      const base = position(notes[i], piece.keyCtx);
      if (theme.offsets.every((d,j) => position(notes[i+j], piece.keyCtx) - base === d)) {
        return { sourceVoice: theme.voice, sourceStep: theme.source[0].startStep,
          voice: id, startStep: notes[i].startStep, endStep: notes[i+3].endStep };
      }
    }
  }
  return null;
}

// Move a pair together, since changing either pitch alone can introduce a
// parallel. Borrow only notes already sung in this voice, with their spelling.
function* exchanges(piece, limitCount) {
  const { bar } = timeBounds(piece);
  const limit = (piece.measures - 2) * bar;
  const theme = subject(piece);
  const ordinary = [];
  for (const id of piece.activeVoiceIds) {
    const {role, notes} = piece.voices[id];
    if (!['sp2', 'sp3', 'sp5', 'iso'].includes(role)) continue;
    const palette = new Map(notes.map(n => [position(n, piece.keyCtx), n]));
    for (let i = 0; i+3 < notes.length && notes[i+3].endStep <= limit; i++) {
      if (!connected(notes, i)) continue;
      const a = notes[i+1], b = notes[i+2];
      if (Math.floor(a.startStep/bar) !== Math.floor((b.endStep-1)/bar)) continue;
      const fits = (x,y) => x && y && (a.pitch !== x.pitch || b.pitch !== y.pitch) &&
        Math.abs(notes[i].pitch-x.pitch) <= 5 && Math.abs(x.pitch-y.pitch) <= 5 &&
        Math.abs(notes[i+3].pitch-y.pitch) <= 5 &&
        isPitchAllowedForChord(mod12(x.pitch), piece.keyCtx, piece.harmonyAtStep[a.startStep]?.chord) &&
        isPitchAllowedForChord(mod12(y.pitch), piece.keyCtx, piece.harmonyAtStep[b.startStep]?.chord);
      const change = (x,y) => {
        const updated = notes.slice();
        updated[i+1] = { ...a, pitch: x.pitch, spelling: x.spelling };
        updated[i+2] = { ...b, pitch: y.pitch, spelling: y.spelling };
        return replaceVoiceInPiece(piece, id, updated);
      };
      if (theme && matchesRhythm(theme, notes, i)) {
        const base = position(notes[i], piece.keyCtx);
        if (position(notes[i+3], piece.keyCtx) === base + theme.offsets[3]) {
          const x = palette.get(base + theme.offsets[1]), y = palette.get(base + theme.offsets[2]);
          if (fits(x,y)) yield change(x,y);
        }
      }
      if (ordinary.length < limitCount && a.durationSteps === b.durationSteps && fits(b,a)) {
        ordinary.push(() => change(b,a));
      }
    }
  }
  for (const swap of ordinary) yield swap();
}

export function review(piece, profile, dissonance, sparing = true) {
  const reference = validatePiece(piece, { dissonance, sparing });
  const display = dissonance ? reference : validatePiece(piece, { dissonance: true, sparing });
  const validation = evaluateProfile(reference, profile);
  const views = [reference, display, validation, evaluateProfile(display, profile)];
  const overlaps = textureIssues(piece, display);
  const rough = roughMoments(piece, display.nctMap);
  const rhythm = reference.violations.filter(v => ['Y21_SP5_RHYTHM','Y21_SP5_QUAVERS'].includes(v.code));
  return { piece, reference, validation, views, rhythmWarnings: rhythm.length, overlaps: overlaps.length,
    clashCost: overlaps.reduce((n,x) => n+x.cost, 0),
    roughCost: rough.reduce((n,x) => n+x.cost, 0) };
}

export function compatible(a, b) {
  if (a.keyCtx.root !== b.keyCtx.root || a.keyCtx.mode !== b.keyCtx.mode ||
      a.keyCtx.musicaFicta !== b.keyCtx.musicaFicta || a.measures !== b.measures ||
      a.meter !== b.meter || a.stepsPerQuarter !== b.stepsPerQuarter ||
      a.pickupSteps !== b.pickupSteps || a.finalSteps !== b.finalSteps ||
      a.harmonicRhythm !== b.harmonicRhythm || a.activeVoiceIds.join() !== b.activeVoiceIds.join()) return false;
  return a.activeVoiceIds.every(id => {
    const x = a.voices[id], y = b.voices[id];
    return x.role === y.role && (!given(x) || (x.notes.length === y.notes.length &&
      x.notes.every((n,i) => n.pitch === y.notes[i].pitch && n.startStep === y.notes[i].startStep &&
        n.durationSteps === y.notes[i].durationSteps && JSON.stringify(n.spelling) === JSON.stringify(y.notes[i].spelling))));
  });
}

function soundKey(piece) {
  return JSON.stringify(piece.activeVoiceIds.map(id =>
    piece.voices[id].notes.map(n => [n.startStep,n.durationSteps,n.pitch])));
}

function lessCostly(a,b) {
  return a.yellowCost < b.yellowCost || (a.yellowCost === b.yellowCost && a.greenCost < b.greenCost);
}

function noWorse(a,b) {
  return costs.every(k=>a[k]<=b[k]) && (a.styleExceptions?.length ?? 0)<=(b.styleExceptions?.length ?? 0);
}

export function preservesTexture(candidate, original) {
  return candidate.rhythmWarnings <= original.rhythmWarnings &&
    candidate.overlaps <= original.overlaps && candidate.clashCost <= original.clashCost &&
    candidate.roughCost <= original.roughCost;
}

// Compare the same two scores in the solver, the editor and both profile views.
// A lower total penalty alone could hide a new warning in another category.
export function improvesDissonance(original, alternative, profile) {
  if (!compatible(original, alternative)) return false;
  const a = review(alternative, profile, false);
  const b = review(original, profile, false);
  return a.views[1].yellowCount < b.views[1].yellowCount && a.views[1].yellowCost < b.views[1].yellowCost &&
    a.views.every((v,i) => !v.aborted && !v.redCount && noWorse(v,b.views[i]) &&
      v.strictNoteCount <= b.views[i].strictNoteCount) &&
    preservesTexture(a,b) &&
    computeMusicalityPenalty(alternative,a.reference) <= computeMusicalityPenalty(original,b.reference) &&
    computeMusicalityPenalty(alternative,a.views[1]) <= computeMusicalityPenalty(original,b.views[1]);
}

export function pickTiedWinner(tied, random = Math.random) {
  const pool = tied.some(x => x.motif) ? tied.filter(x => x.motif) : tied;
  const bestMusic = Math.min(...pool.map(x => x.music));
  const best = pool.filter(x => x.music === bestMusic);
  const pick = best.length === 1 ? 0 : Math.min(best.length - 1, Math.floor(random() * best.length));
  return best[pick];
}

// Only after normal search and repair. Keep the best rule class separate
// from all style decisions: there is no motif bonus in any search score.
export function chooseVariants(result, finalists, { profile, dissonance, effort, sparing = true, shouldCancel, random = Math.random }) {
  if (result.validation.redCount || result.piece.foundation) return;
  const original = review(result.piece, profile, dissonance, sparing);
  if (original.views.some(v => v.aborted || v.redCount)) return;
  const keyOf = (p,sound) => sound + JSON.stringify(p.harmonies.map(h=>[h.startStep,h.endStep,h.chord?.id]));
  const originalSound = soundKey(original.piece);
  const seen = new Set([keyOf(original.piece,originalSound)]);
  const tied = [original];
  const limit = ({ fast: 12, standard: 24, thorough: 40, deep: 56 })[effort] ?? 24;
  let cheaper = false, improvement = null, style = null;
  const soundsAsGood = (piece, tolerance = 0) => styleOf(piece, sparing) <= (style ??= styleOf(original.piece, sparing)) + tolerance;
  function consider(piece) {
    if (shouldCancel?.()) throw new Error('Abgebrochen.');
    const sound = soundKey(piece);
    const key = keyOf(piece,sound);
    if (seen.has(key)) return;
    seen.add(key);
    const candidate = review(piece, profile, dissonance, sparing);
    if (candidate.views.some(v => v.aborted || v.redCount)) return;
    // A saving in even one view vetoes motif selection. A move to a cheaper
    // score is safe only when none of the other views or textures deteriorate
    // and it sounds no worse as a whole.
    const saves = candidate.views.some((v,i) => lessCostly(v, original.views[i]));
    if (saves) cheaper = true;
    if (!preservesTexture(candidate, original)) return;
    if (saves && candidate.views.every((v,i) => noWorse(v,(improvement ?? original).views[i])) && soundsAsGood(piece)) {
      candidate.music = computeMusicalityPenalty(piece,candidate.reference);
      if (!improvement || candidate.views.some((v,i)=>lessCostly(v,improvement.views[i])) ||
          candidate.music < improvement.music) improvement = candidate;
    } else if (sound !== originalSound && candidate.views.every((v,i) => sameRuleCosts(v,original.views[i])) && soundsAsGood(piece, WORTHWHILE)) {
      tied.push(candidate); // an imitation is welcome, but not at the expense of the sound
    }
  }
  for (const p of finalists) if (compatible(result.piece, p)) consider(p);
  let count = 0;
  for (const p of exchanges(result.piece, limit)) {
    if (++count > limit) break;
    consider(p);
  }
  if (cheaper) {
    if (improvement) applyCandidate(result,improvement);
    return;
  }
  if (tied.length === 1) return;
  for (const x of tied) {
    x.motif = motifReply(x.piece);
    x.music = computeMusicalityPenalty(x.piece, x.reference);
  }
  const winner = pickTiedWinner(tied, random);
  if (winner !== original) applyCandidate(result, winner);
  if (winner.motif) result.motif = winner.motif;
}

function applyCandidate(result,winner) {
  result.piece = winner.piece;
  result.keyCtx = winner.piece.keyCtx;
  result.validation = winner.validation;
  result.musicalityPenalty = winner.music;
  if (result.reference) result.reference = winner.reference;
}
