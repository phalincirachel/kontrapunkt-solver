import assert from 'node:assert/strict';
import { recompose, openBars, lockedPreview } from '../src/solver/recompose.js';
import { sketchScore, spliceBars, reviseScore } from '../src/theory/checkedScore.js';
import { assertLocks, lockWindow, spliceSpan } from '../src/theory/locks.js';
import { buildKeyContext } from '../src/theory/key.js';
import { applyEditorDrafts } from '../src/ui/resultEditor.js';

const keyCtx = buildKeyContext(0, 'major', { musicaFicta: true });
const BAR = 8; // eighth grid, 4/4
const whole = (pitches, from = 0) => pitches.map((pitch, i) => ({ pitch, startStep: (from + i) * BAR, durationSteps: BAR }));
const cantus = [72, 74, 76, 77, 76, 74, 72];
const sketch = (notes = {}, extra = {}) => sketchScore({
  measures: cantus.length, stepsPerQuarter: 2, keyCtx,
  voices: {
    0: { role: 'cantus', notes: whole(cantus) },
    1: { role: 'sp2', notes: notes[1] ?? [] },
    2: { role: 'sp2', notes: notes[2] ?? [] },
    3: { role: 'sp1', notes: notes[3] ?? [] },
  },
  ...extra,
});
const notesOf = (piece, id) => piece.voices[id].notes.map(n => [n.pitch, n.startStep, n.durationSteps]);
const chords = piece => piece.harmonies.map(h => h.chord.label);

// The sketch holds the cantus, empty parts and one open chord per bar.
{
  const blank = sketch();
  assert.equal(blank.sketch, true);
  assert.equal(blank.revision, 0);
  assert.equal(blank.piece.harmonies.length, cantus.length);
  assert.ok(blank.piece.harmonies.every(h => h.source === 'sketch'));
  assert.equal(openBars(blank.piece), 3 * cantus.length, 'every composed bar is still to be written');
  // Chords of hand-written bars follow the notes that are written.
  const bass = whole([48, 55, 48, 53, 48, 55, 48]);
  const written = applyEditorDrafts(blank, new Map([[3, {
    measures: cantus.length, stepsPerQuarter: 2, notes: bass,
  }]]), 96);
  assert.ok(!written.sketch, 'an edited sketch no longer mirrors the input');
  assert.equal(written.piece.harmonies[1].chord.bassPc, 7);
  assert.notEqual(chords(written.piece)[1], chords(blank.piece)[1]);
}

// Bars are added and removed in every voice; locks and chords move along.
{
  assert.deepEqual(spliceSpan(0, 16, 8, 0, 8), [[0, 8], [16, 24]]);
  assert.deepEqual(spliceSpan(0, 24, 8, 8, 0), [[0, 16]]);
  assert.deepEqual(spliceSpan(8, 16, 8, 8, 0), []);

  const base = reviseScore(sketch({ 3: whole([48, 47, 48]) }), {});
  base.locks = [lockWindow(base.piece, 3, 8, 16), lockWindow(base.piece, 3, 16, 24)];
  const appended = spliceBars(base, base.piece.measures, 0, 1);
  assert.equal(appended.piece.measures, cantus.length + 1);
  assert.equal(appended.piece.harmonies.at(-1).endStep, (cantus.length + 1) * BAR);
  assertLocks(base.piece, appended.piece, base.locks);
  assert.deepEqual(appended.locks, base.locks);

  const inserted = spliceBars(base, 1, 0, 1);
  assert.deepEqual(notesOf(inserted.piece, 3), [[48, 0, 8], [47, 16, 8], [48, 24, 8]]);
  assert.deepEqual(inserted.locks, [{ voice: 3, start: 16, end: 24 }, { voice: 3, start: 24, end: 32 }]);
  assert.equal(inserted.piece.harmonies.length, cantus.length + 1);

  const removed = spliceBars(base, 1, 1, 0);
  assert.equal(removed.piece.measures, cantus.length - 1);
  assert.deepEqual(notesOf(removed.piece, 3), [[48, 0, 8], [48, 8, 8]]);
  assert.deepEqual(removed.locks, [{ voice: 3, start: 8, end: 16 }]);
  assert.throws(() => spliceBars(base, 0, cantus.length, 0));

  // A bar appended behind a short final bar completes it without leaving a gap.
  const short = sketchScore({
    measures: 3, stepsPerQuarter: 2, finalSteps: 4, keyCtx,
    voices: { 0: { role: 'melody', notes: [...whole([72, 74]), { pitch: 72, startStep: 16, durationSteps: 4 }] },
      3: { role: 'sp1', notes: [] } },
  });
  const longer = spliceBars(short, 3, 0, 1);
  assert.equal(longer.piece.finalSteps, undefined);
  assert.equal(longer.piece.harmonies[2].endStep, 24);
}

// Entry rests are deliberate, so are locked rests; other silent bars are open.
{
  const late = [{ pitch: 60, startStep: BAR + 4, durationSteps: 6 * BAR - 4 }];
  const full = sketch({ 1: whole(cantus.map(p => p - 5)), 2: late, 3: whole(cantus.map(p => p - 24)) });
  assert.equal(openBars(full.piece), 0);
  const holed = sketch({ 1: whole([67, 67]), 2: late, 3: whole(cantus.map(p => p - 24)) });
  assert.equal(openBars(holed.piece), 5);
  const held = [{ voice: 1, start: 2 * BAR, end: 7 * BAR }];
  assert.equal(openBars(holed.piece, held), 0);
}

// A half-written score is composed around the locked notes, watchably.
{
  const base = reviseScore(sketch({ 3: whole([48, 47]) }), {});
  const locks = [lockWindow(base.piece, 3, 0, 2 * BAR)];
  const frames = [];
  const result = await recompose({ piece: base.piece, locks, effort: 'fast', onPreview: f => frames.push(f) });
  assert.ok(result, 'the empty bars must be composed');
  assertLocks(base.piece, result.piece, locks);
  assert.equal(openBars(result.piece, locks), 0);
  assert.ok(frames.length > 0, 'the search must be visible');
  for (const { piece } of frames) {
    const bass = piece.voices[3].notes.filter(n => n.startStep < 2 * piece.stepsPerQuarter * 4);
    assert.deepEqual(bass.map(n => n.pitch), [48, 47], 'locked notes stay in every intermediate state');
  }

  // Extending a finished score: the new cantus bars are accompanied as well.
  const extended = spliceBars(reviseScore({ ...result, locks }, {}), result.piece.measures, 0, 2);
  const scale = (extended.piece.stepsPerQuarter ?? 1) * 4;
  const cantusTrack = extended.piece.voices[0].notes.map(n => ({ ...n }));
  for (const [i, pitch] of [74, 72].entries()) {
    cantusTrack.push({ pitch, startStep: (cantus.length + i) * scale, durationSteps: scale });
  }
  const voices = { ...extended.piece.voices, 0: { role: 'cantus', notes: cantusTrack } };
  const written = reviseScore(extended, { voices });
  const again = await recompose({ piece: written.piece, locks, effort: 'fast' });
  assert.ok(again, 'the appended bars must be composed');
  assertLocks(written.piece, again.piece, locks);
  assert.equal(openBars(again.piece, locks), 0);
}

// A preview frame on the coarse grid is shown on the grid of the locked score.
{
  const base = sketch({ 3: [{ pitch: 48, startStep: 0, durationSteps: 3 }] });
  const frame = { phase: 'skeleton', outcome: 'searching', focus: [0, 0], piece: {
    measures: cantus.length, activeVoiceIds: [0, 1, 2, 3],
    voices: Object.fromEntries([0, 1, 2, 3].map(id => [id, { role: 'sp1', availableMeasures: 1,
      notes: [{ pitch: 50, startStep: 0, endStep: 4 }] }])),
    harmonies: [{ startStep: 0, label: 'ii' }], keyCtx,
  } };
  const shown = lockedPreview(frame, base.piece, [lockWindow(base.piece, 3, 0, 3)]).piece;
  assert.equal(shown.stepsPerQuarter, 2);
  assert.deepEqual(shown.voices[3].notes.map(n => [n.pitch, n.startStep, n.endStep]), [[48, 0, 3], [50, 3, 8]]);
  assert.deepEqual(shown.voices[1].notes.map(n => [n.pitch, n.startStep, n.endStep]), [[50, 0, 8]]);
}

console.log('PASS: test-compose-below.mjs (sketch score, bar edits, open bars, recompose and locked preview)');
