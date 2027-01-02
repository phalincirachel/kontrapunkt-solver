/**
 * Core Score / Piece Representation for Multi-Voice Species Counterpoint (Species 1–4, extensible to 5).
 * Pure data structures & fast O(1) step-indexed accessors shared by Validator, Solver, and Exporters.
 */
import { VOCAL_RANGES, VOICE_IDS, isHigherVoice } from './constants.js';
import { shortBars, timeBounds, barStepsFor, quartersPerMeasure, resolveMeter } from './meter.js';

/**
 * Creates a VoiceTrack from an ordered list of NoteSpans in the score's time grid:
 *   NoteSpan = {
 *     pitch: number,          // MIDI pitch (never null; rests are gaps before first note)
 *     startStep: number,      // 0-based onset on the score's grid
 *     durationSteps: number,  // length on the same grid
 *     tiedFromPrev?: boolean, // true if tied from previous NoteSpan (or merged into single long NoteSpan)
 *   }
 *
 * IMPORTANT CONVENTION:
 * A sustained or tied syncopation (e.g. Species 4 half note on beat 3-4 tied to beat 1-2 of next bar)
 * is stored BOTH as:
 *   - ONE continuous musical sound in `notes` (`startStep = 4m-2, durationSteps = 4`) OR two tied notation spans?
 *   Wait: Let's be 100% explicit and unambiguous!
 *   In counterpoint theory (Artinfuser §§31, 42-45, 61-65):
 *   A tied note across a barline is **ONE single note onset** (it does NOT re-articulate on beat 1; it is oblique motion on beat 1!).
 *   Storing each articulated note as ONE `NoteSpan` (`startStep`, `durationSteps`, `endStep = startStep + durationSteps`)
 *   means:
 *     - Species 1 whole note in bar m: `{ pitch, startStep: 4*m, durationSteps: 4 }`
 *     - Species 2 half notes in bar m: `{ pitch, startStep: 4*m, durationSteps: 2 }`, `{ pitch, startStep: 4*m+2, durationSteps: 2 }`
 *     - Species 3 quarter notes in bar m: 4 spans of `durationSteps: 1`
 *     - Species 4 syncopated note from bar m beat 3 into bar m+1 beat 1-2:
 *       ONE `NoteSpan` `{ pitch, startStep: 4*m + 2, durationSteps: 4, isSyncopation: true }`!
 *       When exporting to MusicXML, any `NoteSpan` that crosses a barline (`Math.floor(startStep/4) !== Math.floor((endStep-1)/4)`)
 *       is automatically split at the barline with `<tie type="start"/>` and `<tie type="stop"/>`!
 *   Think how clean that is:
 *     - `notes` is the exact sequence of articulated pitches in the voice (so melodic intervals, leap counts,
 *       stepwise counts, repeated-note checks §31, tritone-in-4-notes §28, oblique vs similar motion §38-39
 *       all work directly on `notes[k]` without ever confusing a tie with a repeated note!).
 *     - And at every quarter step `s`, `atStep[s]` tells you the sounding `NoteSpan`, whether `s === span.startStep`
 *       (an actual onset!), or `s > span.startStep` (sustained / tied!).
 */
const EMPTY_AT_STEP_CACHE = new Map();

function getEmptyAtStep(totalSteps) {
  let arr = EMPTY_AT_STEP_CACHE.get(totalSteps);
  if (!arr) {
    arr = Object.freeze(new Array(totalSteps).fill(null));
    EMPTY_AT_STEP_CACHE.set(totalSteps, arr);
  }
  return arr;
}

export function buildVoiceTrack(voiceId, role, rawNotes, totalMeasures, stepsPerQuarter = 1, meter = '4/4') {
  const barSteps = barStepsFor(meter, stepsPerQuarter);
  const totalSteps = totalMeasures * barSteps;
  const raw = rawNotes || [];
  if (raw.length === 0) {
    return {
      voiceId,
      role,
      ...(stepsPerQuarter !== 1 ? { stepsPerQuarter } : {}),
      notes: [],
      atStep: getEmptyAtStep(totalSteps),
      firstOnsetStep: null,
    };
  }

  let filtered = [];
  let inOrder = true;
  let prevStart = -Infinity;
  for (let i = 0; i < raw.length; i++) {
    const n = raw[i];
    if (!n || n.pitch == null || !(n.durationSteps > 0)) continue;
    if (n.startStep < prevStart) inOrder = false;
    prevStart = n.startStep;
    filtered.push(n);
  }
  if (!inOrder) filtered.sort((a, b) => a.startStep - b.startStep);

  const sorted = new Array(filtered.length);
  const atStep = new Array(totalSteps).fill(null);
  for (let idx = 0; idx < filtered.length; idx++) {
    const n = filtered[idx];
    const endStep = n.startStep + n.durationSteps;
    const span = {
      index: idx,
      voiceId,
      pitch: n.pitch,
      ...(n.spelling ? { spelling: n.spelling } : {}),
      startStep: n.startStep,
      durationSteps: n.durationSteps,
      endStep,
      crossesBarline: Math.floor(n.startStep / barSteps) !== Math.floor((endStep - 1) / barSteps),
      nctType: n.nctType || null,
    };
    sorted[idx] = span;
    const startBar = Math.floor(span.startStep / barSteps);
    const sStart = Math.max(0, span.startStep);
    const sEnd = Math.min(totalSteps, endStep);
    for (let s = sStart; s < sEnd; s++) {
      atStep[s] = {
        pitch: span.pitch,
        noteIndex: idx,
        span,
        isOnset: s === span.startStep,
        isSustained: s > span.startStep,
        isTiedAcrossBar: Math.floor(s / barSteps) > startBar,
      };
    }
  }

  return {
    voiceId,
    role,
    ...(stepsPerQuarter !== 1 ? { stepsPerQuarter } : {}),
    notes: sorted,
    atStep,
    firstOnsetStep: sorted.length > 0 ? sorted[0].startStep : null,
  };
}

/**
 * Rebuilds only a single voice track in an existing piece (100% lossless fast path for local search/polishing).
 */
export function replaceVoiceInPiece(piece, voiceId, rawNotes) {
  const track = piece.voices[voiceId];
  const nextTrack = buildVoiceTrack(voiceId, track.role, rawNotes, piece.measures, piece.stepsPerQuarter ?? 1, piece.meter || '4/4');
  return { ...piece, voices: { ...piece.voices, [voiceId]: nextTrack } };
}

/**
 * Rebuilds only the specified voice tracks (and optionally harmonies) in an existing piece.
 */
export function replaceVoicesInPiece(piece, updatedNotesByVoice, harmonies = null) {
  const quarter = piece.stepsPerQuarter ?? 1;
  const meterId = piece.meter || '4/4';
  const voices = { ...piece.voices };
  if (updatedNotesByVoice) {
    for (const idStr of Object.keys(updatedNotesByVoice)) {
      const id = Number(idStr);
      const track = piece.voices[id];
      voices[id] = buildVoiceTrack(id, track.role, updatedNotesByVoice[idStr], piece.measures, quarter, meterId);
    }
  }
  if (!harmonies) return { ...piece, voices };
  const totalSteps = piece.totalSteps;
  const harmonyAtStep = new Array(totalSteps).fill(null);
  const sortedHarmonies = [...harmonies];
  let inOrder = true;
  for (let i = 1; i < sortedHarmonies.length; i++) {
    if (sortedHarmonies[i].startStep < sortedHarmonies[i - 1].startStep) { inOrder = false; break; }
  }
  if (!inOrder) sortedHarmonies.sort((a, b) => a.startStep - b.startStep);
  for (let idx = 0; idx < sortedHarmonies.length; idx++) {
    const h = sortedHarmonies[idx];
    h.index = idx;
    const sStart = Math.max(0, h.startStep);
    const sEnd = Math.min(totalSteps, h.endStep);
    for (let s = sStart; s < sEnd; s++) harmonyAtStep[s] = h;
  }
  return { ...piece, voices, harmonies: sortedHarmonies, harmonyAtStep };
}

/**
 * Builds a complete CounterpointPiece ready for validation, scoring, playback, or MusicXML export.
 *
 * @param {object} params
 * @param {number} params.measures - Number of measures
 * @param {object} params.keyCtx - KeyContext from buildKeyContext / detectKey
 * @param {object} params.voices - Map or array of { voiceId, role, notes } for active voices
 * @param {Array}  params.harmonies - Array of HarmonySpan { startStep, endStep, chord } on the same grid as notes
 * @param {number} params.stepsPerQuarter - 1 for the quarter grid, 2 for the eighth grid
 */
export function buildPiece({ measures, pickupSteps, finalSteps, keyCtx, voices, harmonies = [], stepsPerQuarter = 1, harmonicRhythm, foundation = false, meter = '4/4', vocalRanges = null, plannedRest = null, plannedEntries = null }) {
  const meterId = resolveMeter(meter).id;
  const totalSteps = measures * quartersPerMeasure(meterId) * stepsPerQuarter;
  const voiceTracks = {};
  const activeVoiceIds = [];

  for (const v of VOICE_IDS) {
    const spec = voices[v];
    if (!spec || spec.role === 'off') {
      voiceTracks[v] = buildVoiceTrack(v, 'off', [], measures, stepsPerQuarter, meterId);
    } else {
      voiceTracks[v] = buildVoiceTrack(v, spec.role, spec.notes, measures, stepsPerQuarter, meterId);
      activeVoiceIds.push(v);
    }
  }

  // Step-indexed harmony lookup
  const harmonyAtStep = new Array(totalSteps).fill(null);
  const sortedHarmonies = [...harmonies].sort((a, b) => a.startStep - b.startStep);
  sortedHarmonies.forEach((h, idx) => {
    h.index = idx;
    for (let s = Math.max(0, h.startStep); s < Math.min(totalSteps, h.endStep); s++) {
      harmonyAtStep[s] = h;
    }
  });

  return {
    measures,
    totalSteps,
    ...(pickupSteps ? { pickupSteps } : {}),
    ...(finalSteps ? { finalSteps } : {}),
    ...(stepsPerQuarter !== 1 ? { stepsPerQuarter } : {}),
    ...(meterId !== '4/4' ? { meter: meterId } : {}),
    ...(harmonicRhythm ? { harmonicRhythm } : {}),
    // The groundwork of a florid setting (species 5) already keeps to the rules of the finished one.
    ...(foundation ? { foundation } : {}),
    // The one rest inside a voice that the user has allowed (rest.js), so that §18 can tell it from a gap.
    ...(plannedRest ? { plannedRest } : {}),
    // Where imitation was asked for: the passages { voice, startStep, endStep } that take up the given line (§58, soggetto.js).
    ...(plannedEntries?.length ? { plannedEntries } : {}),
    ...(vocalRanges && vocalRanges !== VOCAL_RANGES ? { vocalRanges } : {}),
    keyCtx,
    voices: voiceTracks,
    activeVoiceIds, // sorted top-to-bottom e.g. [0, 1, 2, 3] or [0, 2, 3]
    numVoices: activeVoiceIds.length,
    harmonies: sortedHarmonies,
    harmonyAtStep,
  };
}

/** What was planned about the entries of the voices (§18), with its steps counted anew by `move`. */
export function plannedAt({ plannedRest, plannedEntries }, move) {
  const moved = ({ voice, startStep, endStep }) => ({ voice, startStep: move(startStep), endStep: move(endStep) });
  return { plannedRest: plannedRest && moved(plannedRest), plannedEntries: plannedEntries?.map(moved) };
}

/**
 * Transposes a Cantus Firmus pitch array by octaves so it fits cleanly inside the target voice's range (§14).
 * If octave shift alone isn't enough (very wide CF), picks the octave shift minimizing out-of-range / extreme notes,
 * or optionally transposes diatonically when requested.
 */
export function fitCantusToVoiceRange(pitches, targetVoiceId, allowTranspose = true, voiceRoles = null, vocalRanges = VOCAL_RANGES) {
  return fitPitchesToVoiceRange(pitches, targetVoiceId, allowTranspose, voiceRoles, null, vocalRanges);
}

/** Checks a monophonic melody before constructing any step-indexed tracks. Rests are gaps. */
export function normalizeFixedMelody(melody, { minMeasures = 3, allowEmpty = false, preserveSpelling = false } = {}) {
  const { measures, stepsPerQuarter, notes } = melody ?? {};
  const meterId = resolveMeter(melody?.meter).id;
  const qPerBar = quartersPerMeasure(meterId);
  if (!Number.isSafeInteger(measures) || measures < minMeasures || ![1, 2].includes(stepsPerQuarter)) {
    throw new RangeError(`Die Vorgabemelodie benötigt mindestens ${minMeasures} ${minMeasures === 1 ? `${meterId}-Takt` : `${meterId}-Takte`} im Viertel- oder Achtelraster.`);
  }
  if (!Array.isArray(notes) || (!allowEmpty && !notes.length)) throw new RangeError('Die Vorgabemelodie enthält keine Noten.');
  const { start, end } = timeBounds(melody);
  const sorted = notes.map(note => {
    const { pitch, startStep, durationSteps } = note ?? {};
    if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || !Number.isSafeInteger(startStep) || startStep < start
      || !Number.isSafeInteger(durationSteps) || durationSteps < 1 || startStep + durationSteps > end) {
      throw new RangeError('Ein Ton der Vorgabemelodie liegt außerhalb des Tonhöhen- oder Zeitrasters.');
    }
    return preserveSpelling && note.spelling
      ? { pitch, startStep, durationSteps, spelling: note.spelling }
      : { pitch, startStep, durationSteps };
  }).sort((a, b) => a.startStep - b.startStep);
  if (sorted.some((note, i) => i > 0 && sorted[i - 1].startStep + sorted[i - 1].durationSteps > note.startStep)) {
    throw new RangeError('Die Töne der Vorgabemelodie dürfen sich nicht überlappen.');
  }
  return { measures, stepsPerQuarter, ...shortBars(melody), ...(meterId !== '4/4' ? { meter: meterId } : {}), notes: sorted };
}

export function fitMelodyToVoiceRange(notes, targetVoiceId, allowTranspose = true, voiceRoles = null, vocalRanges = VOCAL_RANGES) {
  const { shiftSemitones, fitsStrictly } = fitPitchesToVoiceRange(notes.map(note => note.pitch), targetVoiceId,
    allowTranspose, voiceRoles, notes.map(note => note.durationSteps), vocalRanges);
  return { notes: notes.map(note => ({ ...note, pitch: note.pitch + shiftSemitones })), shiftSemitones, fitsStrictly };
}

function fitPitchesToVoiceRange(pitches, targetVoiceId, allowTranspose, voiceRoles, durations = null, vocalRanges = VOCAL_RANGES) {
  const range = (vocalRanges || VOCAL_RANGES)[targetVoiceId];
  if (!range || !pitches || pitches.length === 0) {
    return { pitches: [...(pitches || [])], shiftSemitones: 0, fitsStrictly: false };
  }

  const minP = Math.min(...pitches);
  const maxP = Math.max(...pitches);
  // When voices exist below/above the CF voice, bias ideal CF center gently to leave polyphonic headroom
  // without pushing the CF into extreme range boundaries (which causes G11_EXTREME & G11_DISBAL cascades!)
  let targetCenter = (range.min + range.max) / 2;
  if (voiceRoles) {
    const active = VOICE_IDS.filter(v => voiceRoles[v] && voiceRoles[v] !== 'off');
    const voicesBelow = active.filter(v => isHigherVoice(targetVoiceId, v)).length;
    const voicesAbove = active.filter(v => isHigherVoice(v, targetVoiceId)).length;
    targetCenter += (voicesBelow - voicesAbove) * 0.9;
  }

  if (!allowTranspose) {
    return {
      pitches: [...pitches],
      shiftSemitones: 0,
      fitsStrictly: minP >= range.min && maxP <= range.max,
    };
  }

  // Try octave shifts first (-36 .. +36 in steps of 12) to preserve exact key!
  let bestShift = 0;
  let bestScore = Infinity;
  let bestFits = false;
  const totalDuration = durations ? durations.reduce((sum, duration) => sum + duration, 0) : pitches.length;

  for (const shift of [-36, -24, -12, 0, 12, 24, 36]) {
    const lo = minP + shift;
    const hi = maxP + shift;
    if (durations && (lo < 0 || hi > 127)) continue;
    const fits = lo >= range.min && hi <= range.max;
    const outPenalty = (lo < range.min ? (range.min - lo) * 100 : 0) + (hi > range.max ? (hi - range.max) * 100 : 0);
    // Avoid slamming CF onto the top/bottom 2 boundary semitones (§11 G11_EXTREME) or locking outer voices into
    // High/Low register extremes (which triggers §11 R11_DISBAL_RED / Y11_DISBAL against opposite outer voice!).
    let extremePen = (lo <= range.min + 1 ? 6 : 0) + (hi >= range.max - 1 ? 6 : 0);
    let highCount = 0;
    let lowCount = 0;
    for (const [i, pitch] of pitches.entries()) {
      const sp = pitch + shift;
      const duration = durations?.[i] ?? 1;
      if (sp > range.midMax) highCount += duration;
      else if (sp <= range.lowMax) lowCount += duration;
    }
    const highShare = highCount / totalDuration;
    const lowShare = lowCount / totalDuration;
    if (targetVoiceId === 0 && highShare > 0.4) extremePen += (highShare - 0.4) * 24;
    if (targetVoiceId === 3 && lowShare > 0.4) extremePen += (lowShare - 0.4) * 24;
    const centerDist = Math.abs((lo + hi) / 2 - targetCenter);
    const shiftCost = Math.abs(shift) * 0.08;
    const score = outPenalty + extremePen + centerDist + shiftCost;
    if (score < bestScore) {
      bestScore = score;
      bestShift = shift;
      bestFits = fits;
    }
  }

  if (bestFits) {
    return {
      pitches: pitches.map(p => p + bestShift),
      shiftSemitones: bestShift,
      fitsStrictly: true,
    };
  }

  // Fallback: allow clean fifth/fourth transposition if octave shift alone clips by 1-2 semitones (§14 allows CF transposition!)
  for (const shift of [-31, -29, -19, -17, -7, -5, 5, 7, 17, 19]) {
    const lo = minP + shift;
    const hi = maxP + shift;
    if (lo >= range.min && hi <= range.max) {
      const centerDist = Math.abs((lo + hi) / 2 - targetCenter);
      if (centerDist < bestScore) {
        bestScore = centerDist;
        bestShift = shift;
        bestFits = true;
      }
    }
  }

  return {
    pitches: pitches.map(p => p + bestShift),
    shiftSemitones: bestShift,
    fitsStrictly: bestFits,
  };
}
