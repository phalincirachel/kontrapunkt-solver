import { parseTextMelody, parseMusicXMLMelody } from '../io/parsers.js';
import { defaultKeySigAlter, sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { STEPS_PER_MEASURE, FLORID_STEPS_PER_QUARTER, VOCAL_RANGES, VOICE_NAMES, buildVocalRange, shiftVocalRanges } from '../theory/constants.js';
import { timeBounds, barStepsFor, resolveMeter } from '../theory/meter.js';
import { spellPitch } from '../theory/key.js';
import { buildVoiceTrack, normalizeFixedMelody } from '../theory/score.js';

export const EDITOR_QUARTER = FLORID_STEPS_PER_QUARTER;
export const EDITOR_BAR = STEPS_PER_MEASURE * EDITOR_QUARTER;
export const EDITOR_DURATIONS = { whole: 8, half: 4, quarter: 2, eighth: 1 };

export function draftBarSteps(draft) {
  return barStepsFor(draft?.meter, EDITOR_QUARTER);
}

export function melodyPlaybackPiece(draft, voiceId) {
  const score = detectAutoPickup(draft);
  return {
    ...score, totalSteps: timeBounds(score).end, activeVoiceIds: [voiceId],
    voices: { [voiceId]: { role: 'melody', notes: score.notes } },
  };
}

/**
 * The vocal ranges for a given line that does not fit its voice: all of them move along with it. `custom`: ranges set by hand;
 * `octaves`: the line may move by an octave instead. null when the ordinary ranges will do.
 */
export function adaptedVocalRanges(notes, cantusId, custom = {}, octaves = true) {
  const plain = Object.keys(custom).length > 0 ? { ...VOCAL_RANGES, ...custom } : null;
  if (!notes?.length) return plain;
  const base = (plain ?? VOCAL_RANGES)[cantusId], pitches = notes.map(note => note.pitch), low = Math.min(...pitches), high = Math.max(...pitches);
  if ((octaves ? [-12, 0, 12] : [0]).some(octave => low + octave >= base.min && high + octave <= base.max)) return plain;

  let shift = 0;
  if (high > base.max && low >= base.min) shift = Math.min(7, high - base.max);
  else if (low < base.min && high <= base.max) shift = -Math.min(7, base.min - low);
  else shift = Math.max(-7, Math.min(7, Math.round(((low + high) - (base.min + base.max)) / 2)));

  const adapted = { ...shiftVocalRanges(VOCAL_RANGES, shift), ...custom };
  if (!custom[cantusId] && (low < adapted[cantusId].min || high > adapted[cantusId].max)) {
    adapted[cantusId] = buildVocalRange(Math.min(adapted[cantusId].min, low), Math.max(adapted[cantusId].max, high), VOICE_NAMES[cantusId]);
  }
  return adapted;
}

const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const TEXT_DURATIONS = { whole: 'W', half: 'H', quarter: 'Q', eighth: 'E' };

export function staffPosition(spelling) {
  return spelling.octave * 7 + spelling.letterIdx;
}

export function noteAtPosition(position, alter) {
  const octave = Math.floor(position / 7);
  const letterIdx = position - octave * 7;
  const spelling = { step: LETTERS[letterIdx], octave, letterIdx, alter };
  return { pitch: (octave + 1) * 12 + NATURAL[letterIdx] + alter, spelling };
}

export function writtenPitch(note, keyCtx = null) {
  return note.spelling ?? spellPitch(note.pitch, keyCtx);
}

export function noteLabel(note) {
  const { step, alter, octave } = writtenPitch(note);
  return `${step}${alter < 0 ? 'b'.repeat(-alter) : '#'.repeat(alter)}${octave}`;
}

export function draftFromPitches(pitches, meter = '4/4') {
  const meterId = resolveMeter(meter).id;
  const bar = barStepsFor(meterId, EDITOR_QUARTER);
  return {
    measures: pitches.length,
    stepsPerQuarter: EDITOR_QUARTER,
    ...(meterId !== '4/4' ? { meter: meterId } : {}),
    notes: pitches.map((pitch, index) => ({ pitch, startStep: index * bar, durationSteps: bar })),
  };
}

export function isWholeNoteCantus(draft) {
  const { measures, notes } = draft;
  const bar = draftBarSteps(draft);
  return notes.length > 0 && notes.length === measures && notes.every(({ startStep, durationSteps }, index) =>
    startStep === index * bar && durationSteps === bar);
}

export function formatPickupLength(steps) {
  if (!steps) return '';
  if (steps % 4 === 0) return `${steps / 4}/2`;
  if (steps % 2 === 0) return `${steps / 2}/4`;
  return `${steps}/8`;
}

/**
 * Automatically detects whether a melody draft is anacrustic (auftaktig) across all entry styles:
 *  - Explicit pickup (`pickupSteps > 0`): preserved (with complementary final bar check).
 *  - Leading rest(s) in Bar 0 leading directly into a fresh Bar 1 Beat 1 onset (e.g. `R:H C4:Q | F4:E ...`).
 *  - Short pickup note(s) at the start of Bar 0 with trailing silence followed by a full Bar 1
 *    (e.g. user places `C4:Q` at Bar 0 Beat 1 and continues in Bar 1) -> right-aligned into a true pickup bar.
 * Guards against tied barline syncopations (`R:H C5:H~ | C5:Q`), single-bar drafts, interior rests, and sparse patterns.
 */
export function detectAutoPickup(draft) {
  if (!draft || !draft.notes?.length || draft.measures < 2) return draft;
  const bar = draftBarSteps(draft);
  const notes = draft.notes;
  const bar0 = notes.filter(n => n.startStep < bar);
  if (!bar0.length) return draft;

  const lastBarStart = (draft.measures - 1) * bar;
  const lastBarNotes = notes.filter(n => n.startStep >= lastBarStart);
  const lastBarEnd = lastBarNotes.length ? endStep(lastBarNotes.at(-1)) : lastBarStart;
  const lastUsed = lastBarEnd > lastBarStart && lastBarEnd < draft.measures * bar
    ? lastBarEnd - lastBarStart : 0;

  if (draft.pickupSteps > 0) {
    if (!draft.finalSteps && lastUsed > 0 && lastUsed <= bar - draft.pickupSteps) {
      return { ...draft, finalSteps: lastUsed };
    }
    return draft;
  }

  // Require a fresh note onset on Bar 1 Beat 1 (excludes tied barline syncopations like `R:H C5:H~ | C5:Q`).
  const bar1Notes = notes.filter(n => n.startStep >= bar && n.startStep < 2 * bar);
  if (!bar1Notes.length || bar1Notes[0].startStep !== bar) return draft;
  if (!bar1Notes.every((n, i) => i === 0 || endStep(bar1Notes[i - 1]) === n.startStep)) return draft;
  const bar1Full = endStep(bar1Notes.at(-1)) >= 2 * bar;

  const first = bar0[0];
  const bar0LastEnd = endStep(bar0.at(-1));
  if (!bar0.every((n, i) => i === 0 || endStep(bar0[i - 1]) === n.startStep)) return draft;

  // Style 1: Leading rest in Bar 0 leading seamlessly into Bar 1 Beat 1.
  if (first.startStep > 0 && first.startStep < bar && bar0LastEnd === bar) {
    const pickupSteps = bar - first.startStep;
    const complementaryFinal = lastUsed > 0 && lastUsed <= bar - pickupSteps;
    if (pickupSteps <= bar / 2 || complementaryFinal || (bar === 6 && pickupSteps === 4)) {
      return {
        ...draft,
        pickupSteps,
        ...(complementaryFinal ? { finalSteps: lastUsed } : {}),
      };
    }
    return draft;
  }

  // Style 2: Short note(s) written at start of Bar 0 with trailing silence, followed by a full Bar 1.
  if (first.startStep === 0 && bar0LastEnd > 0 && bar0LastEnd < bar && bar1Full) {
    const pickupSteps = bar0LastEnd;
    const complementaryFinal = lastUsed > 0 && lastUsed <= bar - pickupSteps;
    const bar2Notes = draft.measures >= 3 ? notes.filter(n => n.startStep >= 2 * bar && n.startStep < 3 * bar) : [];
    const bar2MatchesShortRest = bar2Notes.length > 0 && endStep(bar2Notes.at(-1)) <= 2 * bar + pickupSteps;
    if ((pickupSteps <= bar / 2 || complementaryFinal) && !bar2MatchesShortRest) {
      const shift = bar - pickupSteps;
      const shiftedNotes = notes.map(n => n.startStep < bar ? { ...n, startStep: n.startStep + shift } : n);
      return {
        ...draft,
        notes: shiftedNotes,
        pickupSteps,
        ...(complementaryFinal ? { finalSteps: lastUsed } : {}),
      };
    }
  }

  return draft;
}

export function makeMelodyInput(draft, halfBars) {
  const melody = normalizeFixedMelody(detectAutoPickup(draft));
  return isWholeNoteCantus(melody)
    ? { cantusPitches: melody.notes.map(note => note.pitch), ...(melody.meter && melody.meter !== '4/4' ? { meter: melody.meter } : {}) }
    : { fixedMelody: melody, harmonicRhythm: halfBars ? 'half-bars' : 'strict', ...(melody.meter && melody.meter !== '4/4' ? { meter: melody.meter } : {}) };
}

export function parseMelodyDraft(text) {
  const input = text.trim();
  if (!input) return draftFromPitches([]);
  if (input.startsWith('<')) return parseMusicXMLMelody(input, { draft: true });
  if (input.includes(':')) return parseTextMelody(input, { draft: true });

  const tokens = input.split(/[\s,;|]+/).filter(Boolean);
  const germanB = tokens.some(token => /^h/i.test(token));
  let reference = 62;
  const notes = tokens.map((token, bar) => {
    const match = /^([A-H])(##|bb|#|b|is|es|s)?(-?\d+)?$/i.exec(token);
    if (!match) throw new Error(`„${token}“ ist kein Notenname.`);
    const letter = match[1].toUpperCase();
    const letterIdx = LETTERS.indexOf(letter === 'H' ? 'B' : letter);
    const accidental = match[2]?.toLowerCase();
    const alter = { '##': 2, bb: -2, '#': 1, b: -1, is: 1, es: -1, s: -1 }[accidental]
      ?? (germanB && letter === 'B' ? -1 : 0);
    const octave = match[3] == null ? Math.round((reference - NATURAL[letterIdx] - alter) / 12) - 1 : Number(match[3]);
    const note = noteAtPosition(octave * 7 + letterIdx, alter);
    if (note.pitch < 0 || note.pitch > 127) throw new RangeError(`„${token}“ liegt außerhalb des MIDI-Tonumfangs.`);
    reference = note.pitch;
    return { ...note, startStep: bar * EDITOR_BAR, durationSteps: EDITOR_BAR };
  });
  return { measures: notes.length, stepsPerQuarter: EDITOR_QUARTER, notes };
}

export function formatMelodyDraft(draft) {
  if (!draft.meter && isWholeNoteCantus(draft)) return draft.notes.map(noteLabel).join(' ');
  const meterId = resolveMeter(draft?.meter).id;
  const track = buildVoiceTrack(0, 'melody', draft.notes, draft.measures, EDITOR_QUARTER, meterId);
  const body = sliceVoiceIntoMeasures(track, draft.measures, EDITOR_QUARTER, meterId, draft).map(events => events.map(event => {
    const pitch = event.isRest ? 'R' : noteLabel(draft.notes[event.noteIndex]);
    return `${pitch}:${TEXT_DURATIONS[event.type]}${event.dot ? '.' : ''}${event.tieStart ? '~' : ''}`;
  }).join(' ')).join(' | ');
  return (meterId !== '4/4' ? `${meterId} | ${body}` : body) + (draft.finalSteps ? ' [end]' : '');
}

export function noteAtStep(notes, step) {
  return notes.find(note => note.startStep <= step && endStep(note) > step);
}

export function endStep(note) {
  return note.startStep + note.durationSteps;
}

/** Timed edits replace the selected event and keep the following onsets in place. */
export function writeDraftEvent(draft, startStep, durationSteps, note) {
  const bar = draftBarSteps(draft);
  const end = startStep + durationSteps;
  if (startStep < timeBounds(draft).start || (draft.finalSteps && end > timeBounds(draft).end)) {
    throw new RangeError('Die Note liegt außerhalb des spielbaren Takts.');
  }
  const retained = draft.notes.filter(span => span.startStep !== startStep);
  if (retained.some(span => span.startStep < end && endStep(span) > startStep)) {
    throw new Error('Dort liegt bereits eine Note. Wähle einen kürzeren Notenwert oder lösche sie zuerst.');
  }
  if (note && (note.pitch < 0 || note.pitch > 127)) throw new RangeError('Diese Tonhöhe liegt außerhalb des MIDI-Tonumfangs.');
  if (note) retained.push({ ...note, startStep, durationSteps });
  retained.sort((a, b) => a.startStep - b.startStep);
  return { ...draft, notes: retained, measures: Math.max(draft.measures, Math.ceil(end / bar)) };
}

// The interactive editor overwrites time, while import and tie validation
// still use writeDraftEvent's strict overlap checks.
export function overwriteEvent(draft, start, length, note, resize = false) {
  const previous = resize && noteAtStep(draft.notes, start);
  const end = Math.max(start + length, previous ? endStep(previous) : start);
  return writeDraftEvent(clearDraftRange(draft, start, end), start, length, note);
}

export function editPickedEvents(draft, items, action, amount, keyCtx) {
  let next = draft;
  const ordered = [...items].sort((a,b) => a.start-b.start);
  for (const [i, item] of ordered.entries()) {
    const {start,end,rest} = item;
    if (action === 'delete') next = clearDraftRange(next, start, end);
    else if (action === 'duration') {
      // Preserve separately selected onsets in a monophonic voice.
      const length = Math.min(amount, (ordered[i+1]?.start ?? Infinity)-start);
      const note = rest ? null : noteAtStep(draft.notes,start);
      next = overwriteEvent(next,start,length,note,!rest);
    } else if (!rest) {
      if (action === 'accidental') {
        const pos = staffPosition(writtenPitch(noteAtStep(draft.notes,start),keyCtx));
        next = overwriteEvent(next,start,end-start,noteAtPosition(pos,amount));
      } else {
        const move = action === 'diatonic' ? shiftDraftRangeDiatonic : transposeDraftRange;
        next = move(next,start,end,amount,keyCtx);
      }
    }
  }
  return next;
}

export function pickedClip(draft, items) {
  const start = Math.min(...items.map(item => item.start));
  const end = Math.max(...items.map(item => item.end));
  const notes = draft.notes.filter(n => items.some(item => !item.rest && item.start === n.startStep));
  return {range:[start,end],clip:extractDraftRange({...draft,notes},start,end)};
}

export function tieBoundary(note, step = note.startStep, meter = '4/4') {
  const bar = barStepsFor(meter, EDITOR_QUARTER);
  const firstBarline = (Math.floor(note.startStep / bar) + 1) * bar;
  const boundary = Math.max(firstBarline, Math.floor(step / bar) * bar);
  return boundary < endStep(note) ? boundary : null;
}

export function editTie(draft, step, length) {
  const note = noteAtStep(draft.notes, step);
  const end = endStep(note);
  const boundary = tieBoundary(note, step, draft.meter);
  if (boundary != null) {
    const first = writeDraftEvent(draft, note.startStep, boundary - note.startStep, note);
    return writeDraftEvent(first, boundary, end - boundary, note);
  }
  const next = draft.notes.find(span => span.startStep === end);
  if (next && next.pitch !== note.pitch) throw new Error('Ein Haltebogen verbindet zwei Töne gleicher Höhe.');
  const score = next ? { ...draft, notes: draft.notes.filter(span => span !== next) } : draft;
  return writeDraftEvent(score, note.startStep, note.durationSteps + (next?.durationSteps ?? length), note);
}

export function insertDraftBar(draft, measure, count = 1) {
  if (draft.pickupSteps && !measure) measure = 1;
  if (draft.finalSteps && measure >= draft.measures) measure = draft.measures - 1;
  const bar = draftBarSteps(draft);
  const start = measure * bar;
  const shift = count * bar;
  const notes = draft.notes.flatMap(note => {
    if (note.startStep >= start) return { ...note, startStep: note.startStep + shift };
    if (endStep(note) <= start) return note;
    return [{ ...note, durationSteps: start - note.startStep },
      { ...note, startStep: start + shift, durationSteps: endStep(note) - start }];
  });
  return { ...draft, notes, measures: draft.measures + count };
}

export function removeDraftBar(draft, measure) {
  const bar = draftBarSteps(draft);
  const start = measure * bar;
  const end = start + bar;
  const notes = draft.notes.flatMap(note => {
    if (endStep(note) <= start) return note;
    if (note.startStep >= end) return { ...note, startStep: note.startStep - bar };
    const durationSteps = Math.max(0, start - note.startStep) + Math.max(0, endStep(note) - end);
    return durationSteps > 0 ? { ...note, startStep: Math.min(start, note.startStep), durationSteps } : [];
  });
  const next = { ...draft, notes, measures: draft.measures - 1 };
  if (!measure) delete next.pickupSteps;
  if (measure === draft.measures - 1) delete next.finalSteps;
  return next;
}

export function changeDraftMeter(draft, nextMeter) {
  const targetMeter = resolveMeter(nextMeter).id;
  const curMeter = resolveMeter(draft?.meter).id;
  if (targetMeter === curMeter) return draft;
  const oldBar = barStepsFor(curMeter, EDITOR_QUARTER);
  const newBar = barStepsFor(targetMeter, EDITOR_QUARTER);
  const meterField = targetMeter !== '4/4' ? { meter: targetMeter } : {};
  const { meter: _dropped, ...rest } = draft;
  if (draft.pickupSteps >= newBar || draft.finalSteps >= newBar) throw new RangeError('Kurztakt ist für die Taktart zu lang.');
  if (isWholeNoteCantus(draft)) {
    return {
      ...rest,
      ...meterField,
      notes: draft.notes.map((note, idx) => ({ ...note, startStep: idx * newBar, durationSteps: newBar })),
    };
  }
  const remapped = [];
  for (const note of draft.notes) {
    const barIdx = Math.floor(note.startStep / oldBar);
    const offset = note.startStep - barIdx * oldBar + (!barIdx && draft.pickupSteps ? newBar - oldBar : 0);
    if (offset >= newBar) continue;
    const isWholeOld = offset === 0 && note.durationSteps === oldBar;
    const dur = !barIdx && draft.pickupSteps ? note.durationSteps : isWholeOld ? newBar : Math.min(note.durationSteps, newBar - offset);
    if (dur > 0) remapped.push({ ...note, startStep: barIdx * newBar + offset, durationSteps: dur });
  }
  return { ...rest, ...meterField, notes: remapped };
}

export function transposeDraft(draft, semitones, targetKeyCtx = null) {
  const notes = draft.notes.map(note => {
    const nextPitch = note.pitch + semitones;
    if (nextPitch < 24 || nextPitch > 108) {
      throw new RangeError('Transposition überschreitet den zulässigen Tonbereich.');
    }
    let spelling;
    if (!targetKeyCtx && note.spelling && semitones % 12 === 0) {
      spelling = { ...note.spelling, octave: note.spelling.octave + semitones / 12 };
    } else {
      spelling = spellPitch(nextPitch, targetKeyCtx);
    }
    return { ...note, pitch: nextPitch, spelling };
  });
  return { ...draft, notes };
}

/** Extracts notes overlapping `[startStep, endStep)`, clipped and shifted to start at 0. */
export function extractDraftRange(draft, startStep, endStep) {
  const start = Math.max(0, startStep);
  const end = Math.max(start, endStep);
  const notes = [];
  for (const note of draft.notes) {
    const noteEnd = endStepOf(note);
    if (noteEnd <= start || note.startStep >= end) continue;
    const clippedStart = Math.max(note.startStep, start);
    const clippedEnd = Math.min(noteEnd, end);
    notes.push({
      ...note,
      startStep: clippedStart - start,
      durationSteps: clippedEnd - clippedStart,
    });
  }
  return { lengthSteps: end - start, barSteps: draftBarSteps(draft), notes };
}

// Keep short pickup and final bars aligned on the full measure grid.
export function extractDraftBars(draft, from, to) {
  const bar = draftBarSteps(draft);
  const first = Math.floor(from / bar);
  const end = Math.ceil(to / bar);
  return { ...extractDraftRange(draft, first * bar, end * bar), barCount: end - first };
}

export function planBarPaste(drafts, step, clip, duplicate = false) {
  const [draft] = drafts;
  const bar = draftBarSteps(draft);
  const at = Math.max(draft.pickupSteps ? 1 : 0, Math.min(Math.floor(step / bar),
    draft.measures - (draft.finalSteps ? 1 : 0)));
  const count = Math.ceil(clip.lengthSteps / bar);
  // Reuse consecutive empty bars, including the one added by clicking "+".
  let free = duplicate ? 0 : Math.min(count, draft.measures - at - (draft.finalSteps ? 1 : 0));
  for (const voice of drafts) {
    if (free <= 0) break;
    for (const note of voice.notes) {
      if (endStep(note) <= at * bar) continue;
      free = Math.min(free, Math.max(0, Math.floor(note.startStep / bar) - at));
    }
  }
  return { at, target: at * bar, end: (at + count) * bar, insert: count - Math.max(0, free) };
}

function endStepOf(note) {
  return note.startStep + note.durationSteps;
}

/** Converts `[startStep, endStep)` to rests while preserving surrounding notes and measure count. */
export function clearDraftRange(draft, startStep, endStep) {
  const start = Math.max(0, startStep);
  const end = Math.max(start, endStep);
  if (end <= start) return draft;
  const notes = [];
  for (const note of draft.notes) {
    const noteEnd = endStepOf(note);
    if (noteEnd <= start || note.startStep >= end) {
      notes.push(note);
      continue;
    }
    if (note.startStep < start) {
      notes.push({ ...note, durationSteps: start - note.startStep });
    }
    if (noteEnd > end) {
      notes.push({ ...note, startStep: end, durationSteps: noteEnd - end });
    }
  }
  notes.sort((a, b) => a.startStep - b.startStep);
  return { ...draft, notes };
}

/** Pastes a previously extracted clip at `insertStep`, expanding `measures` if needed. */
export function pasteDraftRange(draft, insertStep, clip) {
  if (!clip || !clip.lengthSteps || clip.lengthSteps <= 0) return draft;
  const bounds = timeBounds(draft);
  const at = Math.max(bounds.start, insertStep);
  const bar = draftBarSteps(draft);
  const targetEnd = at + clip.lengthSteps;
  if (draft.finalSteps && targetEnd > bounds.end) throw new RangeError('Der Ausschnitt reicht über den Schlusstakt hinaus.');
  const cleared = clearDraftRange(draft, at, targetEnd);
  const pasted = clip.notes.map(note => ({
    ...note,
    startStep: note.startStep + at,
  }));
  const notes = [...cleared.notes, ...pasted].sort((a, b) => a.startStep - b.startStep);
  return {
    ...draft,
    notes,
    measures: Math.max(draft.measures, Math.ceil(targetEnd / bar)),
  };
}

/** Removes all measures in `[startMeasure, endMeasure]` inclusive and shifts subsequent notes left. */
export function removeDraftBars(draft, startMeasure, endMeasure = startMeasure) {
  if (draft.measures <= 0) return draft;
  const lo = Math.max(0, Math.min(draft.measures - 1, Math.min(startMeasure, endMeasure)));
  const hi = Math.max(0, Math.min(draft.measures - 1, Math.max(startMeasure, endMeasure)));
  const count = hi - lo + 1;
  const bar = draftBarSteps(draft);
  const cutStart = lo * bar;
  const cutEnd = (hi + 1) * bar;
  const cutLen = cutEnd - cutStart;
  const notes = [];
  for (const note of draft.notes) {
    const noteEnd = endStepOf(note);
    if (noteEnd <= cutStart) {
      notes.push(note);
    } else if (note.startStep >= cutEnd) {
      notes.push({ ...note, startStep: note.startStep - cutLen });
    } else {
      const before = Math.max(0, cutStart - note.startStep);
      const after = Math.max(0, noteEnd - cutEnd);
      const total = before + after;
      if (total > 0) {
        notes.push({ ...note, startStep: Math.min(cutStart, note.startStep), durationSteps: total });
      }
    }
  }
  const next = { ...draft, notes, measures: draft.measures - count };
  if (!lo) delete next.pickupSteps;
  if (hi === draft.measures - 1) delete next.finalSteps;
  return next;
}

/** Transposes notes whose start falls in `[startStep, endStep)` by `semitones`. */
export function transposeDraftRange(draft, startStep, endStep, semitones, targetKeyCtx = null) {
  if (!semitones) return draft;
  const notes = draft.notes.map(note => {
    if (note.startStep < startStep || note.startStep >= endStep) return note;
    const nextPitch = note.pitch + semitones;
    if (nextPitch < 24 || nextPitch > 108) {
      throw new RangeError('Transposition exceeds the valid pitch range.');
    }
    let spelling;
    if (!targetKeyCtx && note.spelling && semitones % 12 === 0) {
      spelling = { ...note.spelling, octave: note.spelling.octave + semitones / 12 };
    } else {
      spelling = spellPitch(nextPitch, targetKeyCtx);
    }
    return { ...note, pitch: nextPitch, spelling };
  });
  return { ...draft, notes };
}

/** Shifts notes starting in `[startStep, endStep)` diatonically by staff steps (e.g. +1/-1). */
export function shiftDraftRangeDiatonic(draft, startStep, endStep, diatonicSteps, keyCtx = null) {
  if (!diatonicSteps) return draft;
  const fifths = keyCtx?.fifths ?? 0;
  const notes = draft.notes.map(note => {
    if (note.startStep < startStep || note.startStep >= endStep) return note;
    const cur = writtenPitch(note);
    const nextPos = staffPosition(cur) + diatonicSteps;
    const letterIdx = ((nextPos % 7) + 7) % 7;
    const alter = defaultKeySigAlter(letterIdx, fifths);
    const nextNote = noteAtPosition(nextPos, alter);
    if (nextNote.pitch < 24 || nextNote.pitch > 108) {
      throw new RangeError('Transposition exceeds the valid pitch range.');
    }
    return { ...note, ...nextNote };
  });
  return { ...draft, notes };
}

export function changePickup(draft, length) {
  const bar = draftBarSteps(draft);
  if (!Number.isInteger(length) || length < 0 || length >= bar) throw new RangeError('Ungültiger Auftakt.');
  if (length === (draft.pickupSteps || 0)) return draft;
  if (!draft.pickupSteps) {
    const bar0Notes = draft.notes.filter(n => n.startStep < bar);
    if (bar0Notes.length > 0 && bar0Notes[0].startStep >= bar - length) {
      return { ...draft, pickupSteps: length };
    }
    return { ...insertDraftBar(draft, 0), pickupSteps: length };
  }
  if (!length) {
    // Removing a populated pickup converts it to a full measure, retaining the notes.
    if (!draft.notes.some(n=>n.startStep < bar)) return removeDraftBar(draft,0);
    const {pickupSteps, ...full} = draft;
    return full;
  }
  if (draft.notes.some(n=>n.startStep < bar-length)) throw new RangeError('Der kürzere Auftakt würde Noten abschneiden.');
  return {...draft, pickupSteps:length};
}
