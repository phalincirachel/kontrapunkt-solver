/**
 * The ear: one judgement of how conspicuous a moment is, instead of one more list of rules.
 *
 * A rule only says whether something is allowed. A Renaissance composer also weighs whether
 * anyone will notice: Zarlino accepts a dissonance because "the ear barely notices" it, being
 * "not sufficiently stimulated". So every flaw below has a small base cost, and the same three
 * questions decide how much of it counts:
 *   how long does it sound, how exposed are the voices, and does good voice-leading excuse it?
 * That lets a rule give way where nobody hears it and weigh more where everybody does.
 *
 * The figures follow what Josquin, Palestrina and Victoria do (Sigler/Wild/Handelman, ISMIR 2015;
 * Sailor/Sigler, SMT 2017): notes struck together agree unless a third voice accounts for them;
 * neighbour notes turn below (17 : 1); double neighbours and rising cambiatas are hardly found.
 * For sonorities the third is the first note to keep, then the root, last the fifth. Kitson (1907,
 * ch. VIII) asks for full chords on the downbeat and doubles the root first; the ranking is ours.
 *
 * Costs are soft and never outrank a red or yellow finding.
 */
import { createDissonanceJudge, isLightQuarter, joinsHeldTone, rubs } from '../theory/dissonance.js';
import { barStepsFor, timeBounds } from '../theory/meter.js';
import { mod12 } from '../theory/key.js';

export const EAR = Object.freeze({
  // Badly explained dissonances, by the kinds of createDissonanceJudge. A long, exposed one weighs
  // about as much as a green finding (30 x 14), a short one between inner voices a third of it.
  fault: Object.freeze({ attack: 240, parallel: 240, leap: 240, loose: 210, harsh: 24 }),
  // Two quick light notes rubbing against each other, both in order against a held voice
  lightRub: 34,
  // Turning notes that draw attention because the line peaks or jumps on them
  upperNeighbor: 38, doubleNeighbor: 64, risingCambiata: 46,
  // One quarter of a sound without its third, or in a full texture without its fifth
  open: 95, lean: 8,
});

const lengthFactor = quarters => quarters < 1 ? 0.6 : quarters < 2 ? 1 : 1.6;

/** The outer voices are heard first, the soprano most of all. */
function exposure(a, b, topId, botId) {
  const top = a === topId || b === topId, bottom = a === botId || b === botId;
  return top && bottom ? 1.25 : top ? 1.1 : bottom ? 1 : 0.85;
}

/** Whether the outer voices move by contrary step into step s: the motion carries the ear across. */
function carriedByContraryMotion(piece, topId, botId, s) {
  const t0 = piece.voices[topId].atStep[s - 1], t1 = piece.voices[topId].atStep[s];
  const b0 = piece.voices[botId].atStep[s - 1], b1 = piece.voices[botId].atStep[s];
  if (!t0 || !t1 || !b0 || !b1) return false;
  const top = t1.pitch - t0.pitch, bottom = b1.pitch - b0.pitch;
  return top * bottom < 0 && Math.abs(top) <= 2 && Math.abs(bottom) <= 2;
}

/**
 * Listens through a whole score and names every conspicuous moment: { step, voices, kind, cost }.
 * The search uses the sum as a cost and the moments as places worth another try.
 */
export function listen(piece, nctMap) {
  const moments = [];
  const quarter = piece.stepsPerQuarter ?? 1;
  const bar = barStepsFor(piece.meter, quarter);
  const qPerBar = Math.round(bar / quarter);
  const { voices, activeVoiceIds: ids } = piece;
  const topId = ids[0], botId = ids[ids.length - 1];
  const { start, end } = timeBounds(piece);
  const lastBar = (piece.measures - 1) * bar;
  const judge = createDissonanceJudge(piece);
  const notice = (step, voicesHeard, kind, cost) => moments.push({ step, voices: voicesHeard, kind, cost });

  const turns = turningNotes(piece, nctMap);
  let s = start;
  while (s < end) {
    const sounding = [];
    let bass = Infinity;
    for (const id of ids) {
      const st = voices[id].atStep[s];
      if (!st) continue;
      sounding.push({ id, st });
      if (st.pitch < bass) bass = st.pitch;
    }
    let next = s + 1;
    while (next < end && !ids.some(id => voices[id].atStep[next]?.isOnset ||
      voices[id].atStep[next-1]?.span.endStep === next)) next++;

    let clean = true;
    for (let i = 0; i < sounding.length; i++) for (let j = i + 1; j < sounding.length; j++) {
      const a = sounding[i], b = sounding[j];
      if (!rubs(Math.min(a.st.pitch, b.st.pitch), Math.max(a.st.pitch, b.st.pitch), bass)) continue;
      clean = false;
      if (!a.st.isOnset && !b.st.isOnset) continue;
      const overlap = lengthFactor((Math.min(a.st.span.endStep, b.st.span.endStep) - s) / quarter);
      for (const v of [a, b]) {
        const base = v.st.isOnset && turns.get(v.st.span);
        if (!base) continue;
        turns.delete(v.st.span);
        notice(s, [v.id], 'turn', base * lengthFactor(v.st.span.durationSteps / quarter) * exposure(v.id, v.id, topId, botId));
      }
      if (ids.length < 3) continue;
      const fault = judge(a, b, s, bass, { labels: nctMap, harmony: piece.harmonyAtStep?.[s] });
      if (fault) notice(s, fault.voices, fault.kind, EAR.fault[fault.kind] * overlap * exposure(a.id, b.id, topId, botId));
      else if (a.st.isOnset && b.st.isOnset && isLightQuarter(s % bar, quarter, qPerBar)
        && !joinsHeldTone(piece, a, s) && !joinsHeldTone(piece, b, s)
        && !carriedByContraryMotion(piece, a.id, b.id, s)) {
        notice(s, [a.id, b.id], 'lightRub', EAR.lightRub * overlap * exposure(a.id, b.id, topId, botId));
      }
    }

    // What is missing from the sound: only full textures, and not in the first and last bar (§58).
    if (clean && sounding.length >= 3 && s >= start + bar && s < lastBar) {
      const above = new Set(sounding.map(v => mod12(v.st.pitch - bass)));
      const quarters = (next - s) / quarter;
      const light = isLightQuarter(s % bar, quarter, qPerBar);
      if (![3, 4, 8, 9].some(x => above.has(x))) {
        const excused = light && quarters <= 1 && carriedByContraryMotion(piece, topId, botId, s);
        notice(s, sounding.map(v => v.id), 'open',
          EAR.open * quarters * (light ? 0.7 : 1.4) * (excused ? 0.5 : 1) * (1 + (sounding.length - 3) * 0.15));
      } else if (above.size === 2 && !light && sounding.length > 3) {
        notice(s, sounding.map(v => v.id), 'lean', EAR.lean * quarters * (sounding.length - 3));
      }
    }
    s = next;
  }
  return moments;
}

export function earCost(piece, nctMap) {
  let cost = 0;
  for (const moment of listen(piece, nctMap)) cost += moment.cost;
  return Math.round(cost);
}

/** Moments worth going back to, worst first. */
export function roughMoments(piece, nctMap) {
  return listen(piece, nctMap).filter(m => m.cost >= 40).sort((a, b) => b.cost - a.cost);
}

/** Notes whose figure makes them stand out, with their base cost; counted only where they are dissonant. */
function turningNotes(piece, nctMap) {
  const turns = new Map();
  for (const id of piece.activeVoiceIds) {
    if (piece.voices[id].role === 'cantus' || piece.voices[id].role === 'melody') continue;
    const notes = piece.voices[id].notes, labels = nctMap?.get(id);
    for (let i = 1; labels && i < notes.length; i++) {
      const info = labels[i], rises = notes[i].pitch > notes[i - 1].pitch;
      if (info?.type === 'neighbor' && rises) turns.set(notes[i], EAR.upperNeighbor);
      else if (info?.type === 'cambiata' && info.role === 'n1' && rises) turns.set(notes[i], EAR.risingCambiata);
      else if (info?.type === 'dnt' && info.role === 'n1') turns.set(notes[i], EAR.doubleNeighbor);
    }
  }
  return turns;
}
