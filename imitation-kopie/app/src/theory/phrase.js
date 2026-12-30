/**
 * Harmonic habits of song settings (a supplied melody that is not a whole-note cantus firmus):
 * where the line comes to rest, and which chords sound natural there and elsewhere.
 */

/** A line of whole notes only is a cantus firmus exercise; everything else is treated as a song. */
export function isSongLine(notes, barSteps) {
  return notes.some(note => note.durationSteps !== barSteps);
}

/** All companions go along with the song, as chord parts in species 2 or in its own rhythm. */
export function isPlainSong(songLine, companionRoles) {
  return songLine && companionRoles.every(role => role === 'sp2' || role === 'iso');
}

/**
 * Homophonic song setting: a plain song with at least two companions. Such chord parts keep common
 * tones and the bass moves from root to root, as Renaissance homophony does.
 */
export function isChoraleSong(songLine, companionRoles) {
  return isPlainSong(songLine, companionRoles) && companionRoles.length >= 2;
}

/**
 * A song written with ties over the barline (Isaac's "Innsbruck" in 3/4) moves against its bars:
 * the harmony belongs to the tone, not to the barline. Lists for every bar the melody note that
 * sounds on into it, or null. Notes longer than a bar are pedal tones and follow the bars; the
 * last bar belongs to the final chord.
 */
export function notesHeldOverBars(notes, measures, barSteps) {
  const held = Array(measures).fill(null);
  for (const note of notes) {
    const next = Math.floor(note.startStep / barSteps) + 1;
    const barline = next * barSteps;
    if (next < measures - 1 && note.startStep + note.durationSteps > barline && note.durationSteps <= barSteps) held[next] = note;
  }
  return held;
}

/** Companions that go along with such ties. Species 1, 4 and 5 have a rhythm of their own against the bar. */
export function followsHeldNotes(songLine, companionRoles) {
  return songLine && companionRoles.every(role => role === 'sp2' || role === 'sp3' || role === 'iso');
}

/** Whether `pitch` following `notes[0..index]` would hold one tone for longer than a bar. */
export function heldPastBar(notes, index, pitch, endStep, barSteps) {
  let start = endStep;
  for (let i = index; i >= 0 && notes[i].pitch === pitch; i--) start = notes[i].startStep;
  return endStep - start > barSteps;
}

/**
 * Notes on which a phrase of the song ends: followed by a rest, at least a dotted half,
 * or held longer than the note before and closing a bar. The final note has its own cadence rule.
 */
export function phraseEndNotes(notes, barSteps, quarter) {
  const ends = [];
  if (!isSongLine(notes, barSteps)) return ends;
  for (let i = 0; i < notes.length - 1; i++) {
    const note = notes[i];
    if (note.durationSteps < 2 * quarter) continue;
    const end = note.startStep + note.durationSteps;
    const breathes = notes[i + 1].startStep > end;
    const long = note.durationSteps >= 3 * quarter;
    const agogic = end % barSteps === 0 && i > 0 && note.durationSteps > notes[i - 1].durationSteps;
    if (breathes || long || agogic) ends.push(note);
  }
  return ends;
}

/** Cost of resting a phrase on this chord: full and half cadences want I or V in root position. */
export function phraseCadenceCost(chord, keyCtx) {
  if (chord.inversion !== 0) return 90;
  if (chord.rootDeg === 0 || chord.rootDeg === 4) return -40;
  if (chord.rootDeg === 3 || chord.rootDeg === 5) return 0;
  // III and VII are ordinary cadence degrees in minor and the church modes.
  if ((keyCtx.isMinor || keyCtx.isAncient) && (chord.rootDeg === 2 || chord.rootDeg === 6)) return 0;
  return 80;
}

/**
 * Extra cost of chord colours that sound foreign in a plain song setting. A sixth chord on vi
 * reads as a tonic with an added sixth, and a sixth-chord dominant gives a weak close.
 */
export function songChordColorCost(chord, isPenult, numVoices, plainSetting) {
  if (isPenult) {
    if (numVoices < 3) return 0;
    if (chord.rootDeg === 4 && chord.inversion === 0) return -30;
    return plainSetting && (chord.inversion !== 0 || chord.quality === 'dim') ? 50 : 0;
  }
  // Diminished triads and the minor mediant are the least settled chords of a plain song. Florid
  // settings need them more often to prepare and resolve dissonances.
  if (plainSetting && chord.quality === 'dim') return 100;
  if (plainSetting && chord.rootDeg === 2 && chord.quality === 'minor') return 150;
  if (chord.inversion !== 1) return 0;
  if (chord.rootDeg === 5) return 60;
  // Sixth chords serve the bass line; they should not replace the plain triad by default.
  return chord.rootDeg === 0 || chord.rootDeg === 3 || chord.rootDeg === 4 ? 26 : 0;
}

/**
 * In a plain setting the tones of the song that are struck on a strong beat, or together with a new
 * chord, belong to that chord. Suspensions are tied over and therefore never struck there.
 */
export function stressedToneCost({ chord, startStep, endStep }, melodyAtStep, barSteps, quarter) {
  const strong = barSteps === 4 * quarter ? 2 * quarter : barSteps;
  let cost = 0;
  for (let step = startStep; step < endStep; step++) {
    const tone = melodyAtStep[step];
    if (tone?.isOnset && (step === startStep || step % strong === 0) && !chord.pcsSet.has(tone.pitch % 12)) cost += 110;
  }
  return cost;
}

/** An upbeat belongs to the tonic; the root-position dominant is the other usual choice. */
export function upbeatChordCost(chord) {
  const degreeCost = chord.rootDeg === 0 ? 0 : chord.rootDeg === 4 ? 60 : 300;
  return degreeCost + (chord.inversion === 0 ? 0 : 150);
}
