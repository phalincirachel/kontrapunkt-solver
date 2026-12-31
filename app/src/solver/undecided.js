/**
 * Which findings on an unfinished score can still be healed by the notes to come?
 *
 * The search hears a score from its beginning up to a certain moment. A leap that is not balanced yet, a
 * foreign note whose way on is still open or a suspension without its resolution are no faults at that time.
 */
const NEXT_NOTE = new Set(['R25_LEAP_RED.resolution', 'R28_TRITONE', 'Y28_TRITONE_LEN', 'Y66_HALF_NEIGHBOR', 'Y06_LT_RES', 'Y35_MEL_MINOR']);
const SETTLED = /^(R31_|R4[01245]_|Y4[045]_|Y3[1-29]|Y50|R50|R51|Y53|R53|Y26|R26|R11|Y11|Y59|R59|Y57|R57|R25_LEAP_RED\.span|Y25_LEAPS\.(density|large|sixths)|R17|Y17|R36|R32|G)/;
const settled = new Map();

/** §25: whether the leap landing at `step` can still be balanced: not once the line has gone beyond it, nor after 10 (14) notes. */
function mayBalance(track, step, count, quarter) {
  const { notes } = track, land = notes.findIndex(n => n.startStep === step);
  if (land < 1) return true;
  if (land - 1 >= count - 9) return true; // near the end other rules apply
  const top = notes[land].pitch, size = top - notes[land - 1].pitch, dir = Math.sign(size);
  for (let k = land + 1; k < notes.length; k++) {
    if (k - land >= (Math.abs(size) <= 9 ? 10 : 14)) return false;
    const neighbour = k === land + 1 && notes[k].durationSteps === quarter && (!notes[k + 1] || notes[k + 1].pitch === top);
    if (!neighbour && (notes[k].pitch - top) * dir > 0) return false;
  }
  return true;
}

/**
 * For validatePiece: true for a finding that later notes may still heal, when the score is written up to the notes
 * that begin at `now`. `counts` tells how many notes every voice will have in the end.
 */
export function undecidedAt(piece, now, counts) {
  const quarter = piece.stepsPerQuarter ?? 1, { voices, activeVoiceIds, keyCtx } = piece;
  let quick = false, tied = false;
  for (const id of activeVoiceIds) {
    const { role, notes } = voices[id];
    if (role === 'sp3' || role === 'sp5' || role === 'iso' || role === 'melody') quick = true;
    // Species 2 too may hold a suspension before the cadence (§17).
    if (role === 'sp4' || role === 'sp5' || (role === 'sp2' && notes.slice(-2).some(n => n.durationSteps > 2 * quarter))) tied = true;
  }
  const lag = (quick ? 4 : 2) * quarter;
  const isNewest = (id, step) => voices[id].notes.at(-1)?.startStep === step;
  return (code, sub, step, ids) => {
    if (step == null) return false;
    const rule = sub ? code + '.' + sub : code;
    if (rule === 'R57_CADENCE.penult') return true; // the leading tone may still come; the last bar decides
    if (rule === 'R25_LEAP_RED.compensation') return ids.some(id => mayBalance(voices[id], step, counts[id], quarter));
    // The first leap of a line needs no preparation, only the last one does; a tied foreign note may still resolve.
    if (rule === 'R25_LEAP_RED.preparation') return ids.some(id => voices[id].notes.length === 2 && counts[id] > 2);
    if ((rule === 'R06_NCT.unresolved' || rule === 'R48_START_NOTE') && ids.some(id => isNewest(id, step))) return true;
    if (rule === 'Y25_LEAPS.series') return ids.some(id => ['sp1', 'sp4', 'sp5'].includes(voices[id].role));
    if (code === 'R27_MEL_INT') return keyCtx.isMinor && ids.some(id => { // third to raised leading tone, if the tonic follows
      const [a, b] = voices[id].notes.slice(-2);
      return b?.startStep === step && counts[id] > voices[id].notes.length && a.pitch - b.pitch === 4 && b.pitch % 12 === keyCtx.raised7Pc;
    });
    if (NEXT_NOTE.has(code) || NEXT_NOTE.has(rule)) {
      return ids.some(id => {
        const { role, notes } = voices[id];
        let after = 0;
        for (let i = notes.length - 1; i >= 0 && notes[i].startStep > step; i--) after++;
        return after < (rule === 'R25_LEAP_RED.resolution' && (role === 'sp3' || role === 'sp5') ? 3 : 1);
      });
    }
    let done = settled.get(rule);
    if (done === undefined) settled.set(rule, done = SETTLED.test(rule));
    return !done && now - step < (code === 'Y58_INCOMPLETE' && !tied ? quarter : lag);
  };
}
