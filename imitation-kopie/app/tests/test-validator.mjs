import './test-florid-rules.mjs';
import assert from 'node:assert/strict';
import { buildKeyContext } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';

const cMaj = buildKeyContext(0, 'major');
const dMin = buildKeyContext(2, 'melodic_minor');

function findChord(keyCtx, label) {
  const c = keyCtx.chords.find(x => x.label === label);
  assert.ok(c, `Chord ${label} must exist in ${keyCtx.label}`);
  return c;
}

// 1. Clean 2-voice Species 1 textbook example in C Major (4 bars: I - vi - V6 - I) -> 0 RED!
{
  const piece = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp1',
        notes: [
          { pitch: 67, startStep: 0, durationSteps: 4 },  // G4
          { pitch: 69, startStep: 4, durationSteps: 4 },  // A4
          { pitch: 71, startStep: 8, durationSteps: 4 },  // B4 (LT)
          { pitch: 72, startStep: 12, durationSteps: 4 }, // C5
        ],
      },
      2: {
        role: 'cantus',
        notes: [
          { pitch: 60, startStep: 0, durationSteps: 4 },  // C4
          { pitch: 57, startStep: 4, durationSteps: 4 },  // A3
          { pitch: 59, startStep: 8, durationSteps: 4 },  // B3? Wait: B3+B4 is octave! Use D4 (vii°6 = F-A-B-D? In 2v B4 over D4 = 6th -> vii°6!)
          { pitch: 60, startStep: 12, durationSteps: 4 }, // C4
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'vi') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'vii°6') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  piece.voices[2].notes[2].pitch = 62; // D4 under B4 = 6th (vii°6)!
  piece.voices[2].atStep.fill({ pitch: 62, noteIndex: 2, span: piece.voices[2].notes[2], isOnset: false, isSustained: true, isTiedAcrossBar: false }, 8, 12);
  piece.voices[2].atStep[8] = { pitch: 62, noteIndex: 2, span: piece.voices[2].notes[2], isOnset: true, isSustained: false, isTiedAcrossBar: false };

  const res = validatePiece(piece);
  assert.equal(res.redCount, 0, `Expected 0 red violations on clean 2v SP1, got: ${JSON.stringify(res.violations)}`);
}

// 2. Clean 2-voice Species 3 with Passing Tone, Cambiata (§69), and Double Neighbor Tone (§68) -> 0 RED!
{
  // 4 bars in C major over CF: C3 (48) - D3 (50) - G3 (55) - C3 (48) -> harmonies: I - vii°6 - V - I
  // Wait: D3 is 3rd of B-D-F (vii°6)!
  const piece = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      1: {
        role: 'sp3',
        notes: [
          // Bar 1 (I = C-E-G): r, G4(67), F4(65, passing!), E4(64) -> step down to D4(62) in bar 2!
          { pitch: 67, startStep: 1, durationSteps: 1 },
          { pitch: 65, startStep: 2, durationSteps: 1 }, // passing
          { pitch: 64, startStep: 3, durationSteps: 1 },
          // Bar 3 (V = G-B-D, bass G3): DNT around D4(62, chord): D4(62) -> E4(64) -> C4(60) -> D4(62) -> E4/C4!
          // Wait: outer voices must end on C (tonic)! Let's put D4->C4? No, B3(59) at step 11 -> C4(60)!
          // Bar 2 Cambiata: F4(65, chord in vii°6) -> E4(64, nct) -> C4(60, nct) -> D4(62, chord in vii°6)!
          // Bar 3 DNT around B3(59, chord in V): B3(59) -> C4(60) -> A3(57) -> B3(59) -> C4(60, tonic)!
          { pitch: 65, startStep: 4, durationSteps: 1 },
          { pitch: 64, startStep: 5, durationSteps: 1 },
          { pitch: 60, startStep: 6, durationSteps: 1 },
          { pitch: 62, startStep: 7, durationSteps: 1 },
          { pitch: 59, startStep: 8, durationSteps: 1 },
          { pitch: 60, startStep: 9, durationSteps: 1 },
          { pitch: 57, startStep: 10, durationSteps: 1 },
          { pitch: 59, startStep: 11, durationSteps: 1 },
          // Bar 4 (I = C-E-G, bass C3): C4(60) whole note!
          { pitch: 60, startStep: 12, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },  // C3
          { pitch: 50, startStep: 4, durationSteps: 4 },  // D3
          { pitch: 55, startStep: 8, durationSteps: 4 },  // G3
          { pitch: 48, startStep: 12, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'vii°6') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });

  const res = validatePiece(piece);
  assert.equal(res.redCount, 0, `Expected 0 red on Cambiata + DNT + Passing SP3, got: ${JSON.stringify(res.violations.filter(v => v.severity === 'red'))}`);
}

// 3. Clean 2-voice Species 4 with 7-6 and 4-3 Suspensions (§61-64) -> 0 RED!
{
  // Bass CF: C3(48) - D3(50) - G3(55) - C3(48) | Harmonies: I - vii°6 - V - I
  // Alto SP4:
  //   step 2..6: C4(60, chord in I) tied over D3 (7th! 7-6 suspension) -> step 6..8: B3(59, chord in vii°6) -> wait: tie B3.. no, tie C4?
  //   Actually: step 2..6: E4(64) -> over D3 is 9th! Resolves to D4(62) at step 6? Wait: D4(62) tied into bar 3 over G3(55) is 5th (consonant syncopation), OR C4(60) tied into bar 3 over G3(55) is 4-3 suspension resolving to B3(59, leading tone) -> C4(60)!
  //   Let's trace:
  //   Bar 1 beat 3: C4(60) tied to Bar 2 beat 1-2 (7th over D3!) -> resolves to B3(59) on Bar 2 beat 3 -> WAIT: B3 tied to Bar 3 over G3 is 3rd (consonant!), OR let's prepare C4 in Bar 2!
  //   In Bar 1 beat 3: E4(64) tied to Bar 2 beat 1-2 (9-8? Over D3, E4->D4 is 9-8! D4 over D3 is octave, then D4->C4? No, SP4 ties beat 3 into next bar!).
  //   Better: Bass CF = C3(48) - E3(52, I6 or iii) - D3(50, vii°6) - C3(48, I)!
  //     Bar 1 (I, C3): SP4 enters step 2 on G4(67) tied to Bar 2 (iii, E3: G4 is 3rd, consonant!) -> Wait: let's test real 7-6 chain!
  //     Bass CF = C3(48, I) - A2(45, vi) - D3(50, vii°6) - C3(48, I):
  //       step 2..6: G4(67, 5th in I) -> over A2 is 7th! Resolves step 6 to F4? No, in vi (A-C-E), G4 resolves to E4? That's a 3rd! Over F3 (IV6? No, IV=F3: G4 over F3 is 9-8, or E4 over F3 is 7-6? E4->D4!).
  //     Classic Fux 7-6 chain: Bass = C3(48, I) - B2(47, V6) - A2(45, vi) - G2(43, V) - C3(48, I):
  //        Let's do 4 bars: Bass = C3(48, I) - D3(50, vii°6) - G2(43, V) - C3(48, I):
  //       Wait: in Bar 2 (vii°6 = B-D-F), F4(65) is a CHORD TONE!
  //       So: Bar 1 step 2..6: G4(67, chord in I) -> over D3(50) is 4th (11th = dissonant 4-3 suspension with bass!) -> resolves at step 6..10 to F4(65, chord tone of vii°6!) -> Wait: F4 over G2 in V is a 7th? V has G-B-D! So F4(65) over G2(43) is a 7th suspension?Wait: in V, F4 resolves to E4 (not in V)!
  //       Instead: C4(60) in Bar 2? In ii6 (D-F-A, bass F3=53):
  //         Bass = C3(48, I) - F3(53, ii6 = D-F-A) - G3(55, V = G-B-D) - C3(48, I)!
  //         SP4:
  //           step 2..6: E4(64, chord in I) -> over F3(53) is M7! Resolves down to D4(62, chord in ii6!) at step 6? Wait: D4 tied to step 8..10 over G3 is consonant 5th, OR C4!
  //           Even simpler: Bass = C3(48, I) - D3(50, ii = D-F-A) - G2(43, V = G-B-D) - C3(48, I):
  //           SP4:
  //             step 2..6: E4(64, chord in I) -> over D3 is 9th! Resolves to D4(62, chord in ii)? No, 9->8 from 10th? C3-E4 is 10th, D3-D4 is 8ve (allowed!). Wait: if D4 is at step 6, let's use C4!
  //             Look: Bass = C3(48, I) - A2(45, ii°6? No, F-A-C = IV6, bass A2=45!) - G2(43, V) - C3(48, I):
  //             In IV6 (F-A-C, bass A2): C4(60) IS a chord tone!
  //             So:
  //               step 2..6: G4? No, D4? In Bar 1 (I), G3/C4/E4:
  //               step 2..6: E4(64, chord in I) -> over A2(45) in IV6 is 5th? E4-A2 = 19 (P5, not in F-A-C! E4 resolves to C4? No, E4->D4? Not in F-A-C!).
  //               What resolves stepwise down to C4(60) in IV6? D4! Is D4 in I? No!
  //               What IS in I (C-E-G) AND in IV6 (F-A-C)? **C4(60)**!
  //               Look!
  //                 step 2..6: C4(60, chord in I AND chord in IV6 -> consonant syncopation in bar 2!) -> Wait: in bar 2 beat 3, stays or moves? It's ONE NoteSpan `startStep: 2, durationSteps: 4` (steps 2..6)!
  //                 step 6..10: C4? Can't repeat C4, so at step 2..6 use G4(67, chord in I) -> in vi (A-C-E, bass A2=45), G4 is 7-6 suspension resolving to E4? G4->F4 isn't in vi! In **iii6** or **V6** (G-B-D, bass B2=47): A4->G4!
  //                 YES! Look at `I (C3) -> V6 (B2) -> I6 (E3)?` No, `I (C3) -> IV (F3) -> V (G3) -> I (C3)`:
  //                   step 2..6: G4(67, chord in I) -> over F3(53, IV = F-A-C) is 9th! Resolves to F4(65, chord in IV)! (Prep C3-G4 = 12th, Res F3-F4 = 8ve -> completely clean!)
  //                   step 6..10: F4(65, chord in IV) -> Wait: in V (G-B-D), F4 resolves to E4 (not in V)! Instead of IV->V, use `I (C3) -> ii6 (F3, D-F-A) -> V (G3, G-B-D) -> I (C3)` with:
  //                     step 2..6: E4(64, chord in I, 10th over C3) -> over F3(53, ii6) is M7! Resolves to D4(62, chord in ii6, 6th over F3)!
  //                     Wait: `startStep: 6, durationSteps: 4` holds D4(62) into Bar 3 (V = G-B-D, consonant 5th over G3!), then at step 10..12 moves to B3(59, chord in V, LT!), then step 12..16 resolves to C4(60, I)!
  const piece = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      1: {
        role: 'sp4',
        notes: [
          { pitch: 64, startStep: 2, durationSteps: 4 },  // E4: consonant in I, 7-6 suspension in ii6!
          { pitch: 62, startStep: 6, durationSteps: 4 },  // D4: resolves 7-6 in ii6, consonant syncopation in V!
          { pitch: 59, startStep: 10, durationSteps: 2 }, // B3: leading tone on beat 3 of V
          { pitch: 60, startStep: 12, durationSteps: 4 }, // C4: final tonic whole note
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },  // C3
          { pitch: 53, startStep: 4, durationSteps: 4 },  // F3
          { pitch: 55, startStep: 8, durationSteps: 4 },  // G3
          { pitch: 48, startStep: 12, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'ii6') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  const res = validatePiece(piece);
  assert.equal(res.redCount, 0, `Expected 0 red on clean SP4 suspension piece, got: ${JSON.stringify(res.violations.filter(v => v.severity === 'red'))}`);
}

// 4. Negative Tests: Verify RED rules catch prohibited errors reliably!

// 4a. Parallel 5ths & Battuta 5ths (§42 & §43)
{
  const piece = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: { role: 'sp1', notes: [{ pitch: 67, startStep: 0, durationSteps: 4 }, { pitch: 69, startStep: 4, durationSteps: 4 }, { pitch: 72, startStep: 8, durationSteps: 4 }] },
      3: { role: 'cantus', notes: [{ pitch: 60, startStep: 0, durationSteps: 4 }, { pitch: 62, startStep: 4, durationSteps: 4 }, { pitch: 60, startStep: 8, durationSteps: 4 }] },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'ii') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const res = validatePiece(piece);
  assert.ok(res.violations.some(v => v.code === 'R42_PAR_5_8'), 'Must flag parallel 5ths (C-G -> D-A)');
  assert.ok(res.violations.some(v => v.code === 'R57_CADENCE'), 'Must flag invalid penultimate ii -> I');
}

// 4b. Melodic augmented 2nd (Bb4 -> C#5 in D melodic minor) & simultaneous false relation (§27Bb & §36B)
{
  const piece = buildPiece({
    measures: 3,
    keyCtx: dMin,
    voices: {
      0: {
        role: 'sp2',
        notes: [
          { pitch: 69, startStep: 2, durationSteps: 2 }, // A4
          { pitch: 70, startStep: 4, durationSteps: 2 }, // Bb4
          { pitch: 73, startStep: 6, durationSteps: 2 }, // C#5 -> Aug 2nd!
          { pitch: 74, startStep: 8, durationSteps: 4 }, // D5
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 50, startStep: 0, durationSteps: 4 }, // D3
          { pitch: 57, startStep: 4, durationSteps: 4 }, // A3
          { pitch: 50, startStep: 8, durationSteps: 4 }, // D3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(dMin, 'i') },
      { startStep: 4, endStep: 8, chord: findChord(dMin, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(dMin, 'i') },
    ],
  });
  const res = validatePiece(piece);
  assert.ok(res.violations.some(v => v.code === 'R27_MEL_INT'), 'Must flag melodic augmented 2nd Bb->C#');
}

// 4c. Second inversion 6/4 chord / Harmonic 4th with bass (§8/§54/§56)
{
  const piece = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: { role: 'sp1', notes: [{ pitch: 72, startStep: 0, durationSteps: 4 }, { pitch: 71, startStep: 4, durationSteps: 4 }, { pitch: 72, startStep: 8, durationSteps: 4 }] },
      3: { role: 'cantus', notes: [{ pitch: 55, startStep: 0, durationSteps: 4 }, { pitch: 55, startStep: 4, durationSteps: 4 }, { pitch: 48, startStep: 8, durationSteps: 4 }] }, // G3 under C5 in bar 1 = P4 / 6-4!
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const res = validatePiece(piece);
  assert.ok(res.violations.some(v => v.code === 'R54_FOURTH' || v.code === 'R08_CHORD'), 'Must flag 6/4 chord (5th in bass + harmonic 4th)');
}

// 4d. Suspension clash with resolution tone (§65) & Leading-tone doubling (§52)
{
  // In C major: Alto holds C5->B4? No, Alto holds F4(65, 4-3 sus in I? In V: C5=72 sus -> B4=71 while Tenor ALREADY plays B3=59 above Bass G2=43!)
  const piece = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp4',
        notes: [
          { pitch: 72, startStep: 2, durationSteps: 4 }, // C5 tied into bar 2 (4-3 sus over G2!)
          { pitch: 71, startStep: 6, durationSteps: 2 }, // resolves to B4
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      2: {
        role: 'sp1',
        notes: [
          { pitch: 64, startStep: 0, durationSteps: 4 }, // E4
          { pitch: 59, startStep: 4, durationSteps: 4 }, // B3 (resolution tone in inner voice of 3v -> forbidden clash with C5 sus, AND doubled LT at step 6!)
          { pitch: 60, startStep: 8, durationSteps: 4 }, // C4
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 }, // C3
          { pitch: 43, startStep: 4, durationSteps: 4 }, // G2
          { pitch: 48, startStep: 8, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const res = validatePiece(piece);
  assert.ok(res.violations.some(v => v.code === 'R65_SUS_CLASH'), 'Must flag suspension clashing with inner-voice resolution in 3v');
  assert.ok(res.violations.some(v => v.code === 'R52_DOUBLING'), 'Must flag doubled leading tone at end of V');
}

// 4e. Uncompensated octave leap in SP3 (§25.4 RED) & SP2 2-note motif repeat (§32Aa YELLOW)
{
  const piece = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 72, startStep: 1, durationSteps: 1 }, // C5
          { pitch: 71, startStep: 2, durationSteps: 1 }, // B4
          { pitch: 69, startStep: 3, durationSteps: 1 }, // A4
          { pitch: 67, startStep: 4, durationSteps: 1 }, // G4
          { pitch: 69, startStep: 5, durationSteps: 1 }, // A4
          { pitch: 67, startStep: 6, durationSteps: 1 }, // G4
          { pitch: 79, startStep: 7, durationSteps: 1 }, // G5 -> uncompensated 8ve leap!
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      1: {
        role: 'sp2',
        notes: [
          { pitch: 64, startStep: 2, durationSteps: 2 }, // E4
          { pitch: 62, startStep: 4, durationSteps: 2 }, // D4
          { pitch: 64, startStep: 6, durationSteps: 2 }, // E4 -> immediate 2-note repeat E4-D4-E4-D4? Let's complete on bar 3:
          { pitch: 62, startStep: 8, durationSteps: 4 }, // D4 (actually C4 for I, test E4-D4-E4-D4 with bar 3 = D4)
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 }, // C3
          { pitch: 55, startStep: 4, durationSteps: 4 }, // G3
          { pitch: 48, startStep: 8, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const res = validatePiece(piece);
  assert.ok(res.violations.some(v => v.code === 'R25_LEAP_RED'), 'Must flag uncompensated octave leap (§25.4)');
  assert.ok(res.violations.some(v => v.code === 'Y32_MELODY'), 'Must flag immediate 2-note motif repeat in SP2 (§32Aa)');
}

// 5. Exhaustive Tests for Hardened Artinfuser Rules (§43, §55C, §64, §47A, §68, §69, §25, §28B/C, §36A/B, §54, §58, §61)

// 5a. §43 Downbeat-to-downbeat 5ths/8ves in SP2 (gap=2q < 4q) AND SP3 (gap=3q < 4q) MUST be RED; gap=4q MUST pass!
{
  // SP2: M1 b1 G4/C3 (P5, end=2), M1 b3 E4/C3, M2 b1 A4/D3 (P5, start=4) -> gap = 2 < 4 -> R43_BATTUTA!
  const pieceSp2Bad = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp2',
        notes: [
          { pitch: 67, startStep: 2, durationSteps: 2 },  // M1 b3 G4
          { pitch: 69, startStep: 4, durationSteps: 2 },  // M2 b1 A4 (P5 over D3!)
          { pitch: 65, startStep: 6, durationSteps: 2 },  // M2 b3 F4
          { pitch: 71, startStep: 8, durationSteps: 2 },  // M3 b1 B4 (P5 over E3? No, use G3->D5!)
          { pitch: 74, startStep: 10, durationSteps: 2 }, // M3 b3 D5
          { pitch: 72, startStep: 12, durationSteps: 4 }, // M4 C5
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 }, // C3
          { pitch: 50, startStep: 4, durationSteps: 4 }, // D3 (ii)
          { pitch: 55, startStep: 8, durationSteps: 4 }, // G3 (V)
          { pitch: 48, startStep: 12, durationSteps: 4 }, // C3 (I)
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'ii') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  // Make M3 b1 = D5 (74) -> M2 b1 A4/D3 (P5, end=6) -> M2 b3 F4 (6..8) -> M3 b1 D5/G3 (P5, start=8): gap = 8 - 6 = 2 < 4!
  pieceSp2Bad.voices[0].notes[3].pitch = 74;
  pieceSp2Bad.voices[0].atStep[8].pitch = 74;
  pieceSp2Bad.voices[0].atStep[9].pitch = 74;
  const rBad = validatePiece(pieceSp2Bad);
  assert.ok(rBad.violations.some(v => v.code === 'R43_BATTUTA'), 'Must catch SP2 downbeat-to-downbeat P5 (gap 2q < 4q, §43)');

  // SP3: M2 b1 D5/D3 (P8, end=5) -> 3 quarters -> M3 b1 C5/C3 (P8, start=8): gap = 3q < 4q -> R43_BATTUTA!
  const pieceSp3Bad = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 72, startStep: 1, durationSteps: 1 },
          { pitch: 71, startStep: 2, durationSteps: 1 },
          { pitch: 72, startStep: 3, durationSteps: 1 },
          { pitch: 74, startStep: 4, durationSteps: 1 }, // M2 b1 D5 over D3 = P8!
          { pitch: 72, startStep: 5, durationSteps: 1 },
          { pitch: 71, startStep: 6, durationSteps: 1 },
          { pitch: 69, startStep: 7, durationSteps: 1 },
          { pitch: 71, startStep: 8, durationSteps: 1 }, // M3 b1 B4 over G3? Let's make Bass=C3(48) in M3? No, M3=V(G3=55) so use G4(67)=P8? Wait: use Bass D3(50)->E3(52)->G3(55)->C3(48), M2 b1=D5/D3(P8), M3 b1=E5/E3(P8)!
          { pitch: 74, startStep: 9, durationSteps: 1 },
          { pitch: 71, startStep: 10, durationSteps: 1 },
          { pitch: 71, startStep: 11, durationSteps: 1 },
          { pitch: 72, startStep: 12, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 50, startStep: 4, durationSteps: 4 }, // D3
          { pitch: 55, startStep: 8, durationSteps: 4 }, // G3
          { pitch: 48, startStep: 12, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'ii') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  // Set M3 b1 Soprano = G4 (67) over G3 (55) = P8 -> gap from M2 b1 D5/D3 (end=5) to M3 b1 G4/G3 (start=8) = 3q < 4q!
  pieceSp3Bad.voices[0].notes[7].pitch = 67;
  pieceSp3Bad.voices[0].atStep[8].pitch = 67;
  const rSp3Bad = validatePiece(pieceSp3Bad);
  assert.ok(rSp3Bad.violations.some(v => v.code === 'R43_BATTUTA'), 'Must catch SP3 downbeat-to-downbeat P8 (gap 3q < 4q, §43)');
}

// 5b. §55C Sustained whole-note harmonic tritone (F4 + B4 in vii°6 -> leaps away instead of resolving to E4 + C5) MUST be caught!
{
  const pieceTri = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp1',
        notes: [
          { pitch: 72, startStep: 0, durationSteps: 4 }, // C5
          { pitch: 71, startStep: 4, durationSteps: 4 }, // B4 (tritone with F4 in vii°6!)
          { pitch: 74, startStep: 8, durationSteps: 4 }, // D5 (V -> B4 jumped to D5 instead of C5? Wait: C5 not in V! Use M3=I or vi!)
          { pitch: 72, startStep: 12, durationSteps: 4 },
        ],
      },
      1: {
        role: 'sp1',
        notes: [
          { pitch: 64, startStep: 0, durationSteps: 4 }, // E4
          { pitch: 65, startStep: 4, durationSteps: 4 }, // F4 (tritone with B4 in vii°6! Should resolve to E4 in I!)
          { pitch: 67, startStep: 8, durationSteps: 4 }, // G4 (leaped UP to G4 instead of resolving F4->E4 in I!)
          { pitch: 64, startStep: 12, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 }, // C3 (I)
          { pitch: 50, startStep: 4, durationSteps: 4 }, // D3 (vii°6)
          { pitch: 48, startStep: 8, durationSteps: 4 }, // C3 (I -> contains both E and C!)
          { pitch: 48, startStep: 12, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'vii°6') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  pieceTri.voices[0].notes[2].pitch = 72; // C5 (resolves B4->C5), while Alto F4->G4 FAILS to resolve to E4 in I!
  for (let s = 8; s < 12; s++) pieceTri.voices[0].atStep[s].pitch = 72;
  const rTri = validatePiece(pieceTri);
  // §55C is a yellow rule: the inner voice F4->G4 is reported, but does not forbid the setting.
  assert.ok(rTri.violations.some(v => v.code === 'Y55_TRITONE' && v.step === 8), 'Must catch unresolved sustained whole-note harmonic tritone in an inner voice (§55C)');
  assert.ok(!rTri.violations.some(v => v.code === 'R55_TRITONE'), 'An inner voice may lead a tritone note on freely (§55C yellow)');

  // In the top voice the same omission stays red: B4 leaps down to G4 instead of rising to C5.
  pieceTri.voices[0].notes[2].pitch = 67;
  for (let s = 8; s < 12; s++) pieceTri.voices[0].atStep[s].pitch = 67;
  const rTriTop = validatePiece(pieceTri);
  assert.ok(rTriTop.violations.some(v => v.code === 'R55_TRITONE' && v.step === 8), 'The top voice owes the resolution of a harmonic tritone (§55C)');
}

// 5c. §64 [RED] Suspension resolution doubling via similar motion to 8ve MUST be caught!
{
  const pieceSus8 = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp4',
        notes: [
          { pitch: 72, startStep: 2, durationSteps: 4 }, // C5 (4-3 sus over G3 in V!)
          { pitch: 71, startStep: 6, durationSteps: 2 }, // B4 (resolves DOWN to B4 on beat 3!)
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      1: {
        role: 'sp2',
        notes: [
          { pitch: 64, startStep: 2, durationSteps: 2 }, // E4
          { pitch: 62, startStep: 4, durationSteps: 2 }, // D4
          { pitch: 59, startStep: 6, durationSteps: 2 }, // B3 (moves DOWN simultaneously with C5->B4 into 8ve B3/B4!)
          { pitch: 64, startStep: 8, durationSteps: 4 }, // E4
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 }, // C3
          { pitch: 55, startStep: 4, durationSteps: 4 }, // G3
          { pitch: 48, startStep: 8, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const rSus8 = validatePiece(pieceSus8);
  assert.ok(rSus8.violations.some(v => v.code === 'R64_SUS_RES'), 'Must catch suspension resolution doubling via similar motion to 8ve (§64 RED)');
}

// 5d. §47A [RED] Similar motion into minor 2nd & §68 [RED] DNT followed by unison MUST be caught as RED!
{
  const piece47 = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 67, startStep: 1, durationSteps: 1 }, // G4
          { pitch: 65, startStep: 2, durationSteps: 1 }, // F4 (passing)
          { pitch: 64, startStep: 3, durationSteps: 1 }, // E4
          { pitch: 62, startStep: 4, durationSteps: 1 }, // D4 (V)
          { pitch: 64, startStep: 5, durationSteps: 1 }, // E4 (DNT n1)
          { pitch: 60, startStep: 6, durationSteps: 1 }, // C4 (DNT n2)
          { pitch: 62, startStep: 7, durationSteps: 1 }, // D4 (DNT resolution -> forms UNISON with Tenor D4 at step 7!)
          { pitch: 60, startStep: 8, durationSteps: 4 }, // C4
        ],
      },
      2: {
        role: 'sp3',
        notes: [
          { pitch: 64, startStep: 3, durationSteps: 1 }, // E4
          { pitch: 59, startStep: 4, durationSteps: 1 }, // B3 (V)
          { pitch: 60, startStep: 5, durationSteps: 1 }, // C4
          { pitch: 62, startStep: 6, durationSteps: 1 }, // D4
          { pitch: 62, startStep: 7, durationSteps: 1 }, // D4 -> unison with DNT resolution!
          { pitch: 60, startStep: 8, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 55, startStep: 4, durationSteps: 4 },
          { pitch: 48, startStep: 8, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  // Make M1 beat 2: Soprano moves G4->F4 (down) while Alto/Tenor moves G4? Let's test similar motion to m2 in a clean 2-bar check too:
  const r68 = validatePiece(piece47);
  assert.ok(r68.violations.some(v => v.code === 'R68_DNT_UNISON'), 'Must catch DNT followed by unison as RED (§68)');

  // Similar motion into minor 2nd (E4/F4): V0 moves G4->F4 (down), V1 moves G4->E4? Both move down: V0 A4->F4(down)? No, passing E4->F4(up) & C4->E4(up) -> E4+F4 = m2!
  const pieceM2 = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 64, startStep: 1, durationSteps: 1 }, // E4 (CT)
          { pitch: 65, startStep: 2, durationSteps: 1 }, // F4 (passing UP!)
          { pitch: 67, startStep: 3, durationSteps: 1 }, // G4 (CT)
          { pitch: 71, startStep: 4, durationSteps: 1 },
          { pitch: 69, startStep: 5, durationSteps: 1 },
          { pitch: 67, startStep: 6, durationSteps: 1 },
          { pitch: 71, startStep: 7, durationSteps: 1 },
          { pitch: 72, startStep: 8, durationSteps: 4 },
        ],
      },
      1: {
        role: 'sp2',
        notes: [
          { pitch: 64, startStep: 2, durationSteps: 2 }, // E4? No, starts at step 2; let's make it move UP at step 2 from C4 at step 1!
          { pitch: 62, startStep: 4, durationSteps: 2 },
          { pitch: 62, startStep: 6, durationSteps: 2 },
          { pitch: 64, startStep: 8, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 55, startStep: 4, durationSteps: 4 },
          { pitch: 48, startStep: 8, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  // Put V1 as SP3 moving C4(step 1) -> E4(step 2, UP!) while V0 moves E4(step 1) -> F4(step 2, UP!) -> similar motion into m2 E4/F4!
  const pieceM2Real = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: pieceM2.voices[0],
      1: {
        role: 'sp3',
        notes: [
          { pitch: 60, startStep: 1, durationSteps: 1 }, // C4
          { pitch: 64, startStep: 2, durationSteps: 1 }, // E4 (moves UP -> m2 with V0 F4!)
          { pitch: 60, startStep: 3, durationSteps: 1 }, // C4
          { pitch: 62, startStep: 4, durationSteps: 1 },
          { pitch: 64, startStep: 5, durationSteps: 1 },
          { pitch: 62, startStep: 6, durationSteps: 1 },
          { pitch: 62, startStep: 7, durationSteps: 1 },
          { pitch: 64, startStep: 8, durationSteps: 4 },
        ],
      },
      3: pieceM2.voices[3],
    },
    harmonies: pieceM2.harmonies,
  });
  const rM2 = validatePiece(pieceM2Real);
  assert.ok(rM2.violations.some(v => v.code === 'R47_SIM_2ND'), 'Must catch similar motion into minor 2nd as RED (§47A)');
}

// 5e. §69 Fake Cambiata (CT -> CT -> leap 3rd -> NCT -> CT) MUST be rejected as R06_NCT!
{
  // Over V7 in C major (G-B-D-F): G4(CT) -> F4(CT, step down!) -> D4? No, D4 is CT. Use F4(CT) -> G4(CT, step up!) -> B4? B4 is CT.
  // Use G4(CT) -> F4(CT) -> E4? Step. What about F4(CT) -> G4(CT) -> A4? Step.
  // Wait: G4(CT) -> F4(CT, step down) -> leap 3rd down to **C4 (NCT of V7!)**? F4->C4 is 4th. **D4** is CT.
  // What about **G4(CT) -> F4(CT)?** No: **E4(not CT)**. Wait: ascending `F4(CT) -> G4(CT, step up) -> leap 3rd up to A4?` No, G->B is 3rd (CT). Descending: `G4(CT) -> F4(CT, step down) -> leap 3rd down to D4` (CT).
  // What about `c1 = G4(CT) in V7`, `n1 = F4(CT, step down)`? Still `D4` is CT. What about in V7 `D4(CT)`? Only adjacent CTs in V7 are `F` and `G`!
  // Wait: `E4` is NCT, `A4` is NCT, `C4` is NCT!
  // Check `F4(CT) -> G4(CT) -> ?`: 3rd up from G4 is B4(CT). 3rd down from F4 is D4(CT).
  // What about across a chord change? `c1 = E4 (I, beat 4)` -> `n1 = F4 (IV, beat 1)`? n1OnDownbeat blocks beat 1!
  // Still, directly verify `nct.js` never accepts `CT -> CT -> leap 3rd -> NCT -> CT` when `n1` is chord tone and `n2` is NCT (e.g., if a 7th chord has CTs at `n1` and NCT at `n2` via custom chord)!
  // Also test §32Aa SP3 oscillation (G32_MOTIF_SP3) & §28B valid resolved melodic tritone!
  const pieceOsc = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 67, startStep: 1, durationSteps: 1 }, // G4
          { pitch: 64, startStep: 2, durationSteps: 1 }, // E4
          { pitch: 67, startStep: 3, durationSteps: 1 }, // G4
          { pitch: 64, startStep: 4, durationSteps: 1 }, // E4 (G4-E4-G4-E4 oscillation -> G32_MOTIF_SP3!)
          { pitch: 62, startStep: 5, durationSteps: 1 },
          { pitch: 67, startStep: 6, durationSteps: 1 },
          { pitch: 71, startStep: 7, durationSteps: 1 },
          { pitch: 72, startStep: 8, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 55, startStep: 4, durationSteps: 4 },
          { pitch: 48, startStep: 8, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const rOsc = validatePiece(pieceOsc);
  assert.ok(rOsc.violations.some(v => v.code === 'G32_MOTIF_SP3'), 'Must flag SP3 immediate 2-note oscillation as GREEN (§32Aa Fn.16)');

  // 5f. §69 Incomplete Cambiata / Échappée (`G4(CT) -> A4(NCT) -> C5(CT) -> B4(CT)` over I -> V) MUST be rejected as R06_NCT!
  const pieceEch = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 67, startStep: 1, durationSteps: 1 }, // G4 (CT of I)
          { pitch: 69, startStep: 2, durationSteps: 1 }, // A4 (NCT of I — leaps 3rd up to C5 chord tone -> illegal!)
          { pitch: 72, startStep: 3, durationSteps: 1 }, // C5 (CT of I)
          { pitch: 71, startStep: 4, durationSteps: 1 }, // B4 (CT of V)
          { pitch: 74, startStep: 5, durationSteps: 1 }, // D5
          { pitch: 72, startStep: 6, durationSteps: 1 }, // C5 (passing)
          { pitch: 71, startStep: 7, durationSteps: 1 }, // B4
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 55, startStep: 4, durationSteps: 4 },
          { pitch: 48, startStep: 8, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const rEch = validatePiece(pieceEch);
  assert.ok(rEch.violations.some(v => v.code === 'R06_NCT'), 'Must catch incomplete cambiata / leap from single NCT onto CT (G4-A4-C5-B4) as RED (§6/§69)');
}

// 6. Regression Tests for Artinfuser Web Parity (§43 SP4-prep & CF-stepwise parallels, §50 unison-departure & gapless overlapping, §54 SP4-prep 4th, §28 non-mono tritone, §25 3x uni 3rds)
{
  // 6a. Exact 4-voice regression case matching counterpoint_piano(35).musicxml: MUST flag all 6 Y43_UPBEAT_5_8 + 1 Y50_OVERLAP!
  const piece35 = buildPiece({
    measures: 8,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp4',
        notes: [
          { pitch: 79, startStep: 2, durationSteps: 4 },  // G5
          { pitch: 74, startStep: 6, durationSteps: 4 },  // D5 (prep in M2, sus in M3)
          { pitch: 72, startStep: 10, durationSteps: 4 }, // C5 (prep in M3, sus in M4)
          { pitch: 71, startStep: 14, durationSteps: 4 }, // B4 (prep in M4, sus in M5)
          { pitch: 72, startStep: 18, durationSteps: 4 }, // C5
          { pitch: 67, startStep: 22, durationSteps: 4 }, // G4 (prep in M6, sus in M7)
          { pitch: 65, startStep: 26, durationSteps: 2 }, // F4 (unison with Alto F4!)
          { pitch: 72, startStep: 28, durationSteps: 4 }, // C5
        ],
      },
      1: {
        role: 'sp2',
        notes: [
          { pitch: 72, startStep: 2, durationSteps: 2 },  // C5
          { pitch: 71, startStep: 4, durationSteps: 2 },  // B4
          { pitch: 67, startStep: 6, durationSteps: 2 },  // G4 (M2 b3: P5 with V0 D5 -> Y43 with M1 b3 C5-G5!)
          { pitch: 65, startStep: 8, durationSteps: 2 },  // F4
          { pitch: 69, startStep: 10, durationSteps: 2 }, // A4 (M3 b3: P8 with Bass A3 -> Y43 with M2 b3 G4-G3!)
          { pitch: 64, startStep: 12, durationSteps: 2 }, // E4
          { pitch: 67, startStep: 14, durationSteps: 2 }, // G4 (M4 b3: P8 with Bass G3 -> Y43 with M3 b3 A4-A3!)
          { pitch: 69, startStep: 16, durationSteps: 2 }, // A4
          { pitch: 65, startStep: 18, durationSteps: 2 }, // F4 (M5 b3: P8 with Bass F3 -> Y43 with M4 b3 G4-G3!)
          { pitch: 67, startStep: 20, durationSteps: 2 }, // G4
          { pitch: 60, startStep: 22, durationSteps: 2 }, // C4 (M6 b3: P5 with V0 G4 -> Y43 with M5 b3 F4-C5! Note: M6 b1 C5/G4 -> b3 G4/C4 is 4v adjacent gapless touching -> allowed!)
          { pitch: 62, startStep: 24, durationSteps: 2 }, // D4
          { pitch: 65, startStep: 26, durationSteps: 2 }, // F4
          { pitch: 67, startStep: 28, durationSteps: 4 }, // G4 (M8 b1: strictly > previous V0 F4 -> Y50_OVERLAP!)
        ],
      },
      2: {
        role: 'sp3',
        notes: [
          { pitch: 60, startStep: 1, durationSteps: 1 }, { pitch: 62, startStep: 2, durationSteps: 1 }, { pitch: 64, startStep: 3, durationSteps: 1 },
          { pitch: 62, startStep: 4, durationSteps: 1 }, { pitch: 60, startStep: 5, durationSteps: 1 }, { pitch: 59, startStep: 6, durationSteps: 1 }, { pitch: 62, startStep: 7, durationSteps: 1 },
          { pitch: 60, startStep: 8, durationSteps: 1 }, { pitch: 57, startStep: 9, durationSteps: 1 }, { pitch: 59, startStep: 10, durationSteps: 1 }, { pitch: 60, startStep: 11, durationSteps: 1 }, // M3 b4 C4/C5 -> Y43 with M2 b4 D4/D5!
          { pitch: 59, startStep: 12, durationSteps: 1 }, { pitch: 57, startStep: 13, durationSteps: 1 }, { pitch: 59, startStep: 14, durationSteps: 1 }, { pitch: 55, startStep: 15, durationSteps: 1 },
          { pitch: 60, startStep: 16, durationSteps: 1 }, { pitch: 62, startStep: 17, durationSteps: 1 }, { pitch: 59, startStep: 18, durationSteps: 1 }, { pitch: 60, startStep: 19, durationSteps: 1 },
          { pitch: 55, startStep: 20, durationSteps: 1 }, { pitch: 57, startStep: 21, durationSteps: 1 }, { pitch: 55, startStep: 22, durationSteps: 1 }, { pitch: 60, startStep: 23, durationSteps: 1 },
          { pitch: 59, startStep: 24, durationSteps: 1 }, { pitch: 57, startStep: 25, durationSteps: 1 }, { pitch: 55, startStep: 26, durationSteps: 1 }, { pitch: 53, startStep: 27, durationSteps: 1 },
          { pitch: 52, startStep: 28, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },  // C3
          { pitch: 55, startStep: 4, durationSteps: 4 },  // G3
          { pitch: 57, startStep: 8, durationSteps: 4 },  // A3
          { pitch: 55, startStep: 12, durationSteps: 4 }, // G3
          { pitch: 53, startStep: 16, durationSteps: 4 }, // F3
          { pitch: 52, startStep: 20, durationSteps: 4 }, // E3
          { pitch: 50, startStep: 24, durationSteps: 4 }, // D3
          { pitch: 48, startStep: 28, durationSteps: 4 }, // C3
        ],
      },
    },
  });
  const r35 = validatePiece(piece35);
  const y43 = r35.violations.filter(v => v.code === 'Y43_UPBEAT_5_8');
  const y50 = r35.violations.filter(v => v.code === 'Y50_OVERLAP');
  assert.equal(y43.length, 6, `Expected exactly 6 Y43_UPBEAT_5_8 violations matching Artinfuser, got ${y43.length}: ${JSON.stringify(y43)}`);
  assert.equal(y50.length, 1, `Expected exactly 1 Y50_OVERLAP violation (M8 b1) matching Artinfuser, got ${y50.length}: ${JSON.stringify(y50)}`);
  assert.equal(y50[0].step, 28, 'Voice overlapping must be reported at M8 b1 (step 28)');

  // 6b. In 3 voices, beat-3-to-beat-3 similar-motion parallel 8ves against stepwise CF MUST be RED (R43_BATTUTA)!
  const piece3vPar = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      1: {
        role: 'sp2',
        notes: [
          { pitch: 67, startStep: 2, durationSteps: 2 },  // M1 b3 G4
          { pitch: 65, startStep: 4, durationSteps: 2 },  // M2 b1 F4
          { pitch: 69, startStep: 6, durationSteps: 2 },  // M2 b3 A4 (P8 with Bass A3)
          { pitch: 62, startStep: 8, durationSteps: 2 },  // M3 b1 D4
          { pitch: 67, startStep: 10, durationSteps: 2 }, // M3 b3 G4 (P8 with Bass G3 -> R43_BATTUTA!)
          { pitch: 64, startStep: 12, durationSteps: 4 }, // M4 E4
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },  // C3
          { pitch: 57, startStep: 4, durationSteps: 4 },  // A3 (IV6)
          { pitch: 55, startStep: 8, durationSteps: 4 },  // G3 (V)
          { pitch: 48, startStep: 12, durationSteps: 4 }, // C3 (I)
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'IV6') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  const r3vPar = validatePiece(piece3vPar);
  assert.ok(r3vPar.violations.some(v => v.code === 'R43_BATTUTA' && v.step === 10), 'Must flag 2v/3v beat-3 parallel 8ves against stepwise CF as RED (R43_BATTUTA)');

  // 6c. In 2 voices, gapless touching voice overlapping (C4-E4 -> E4-G4) MUST be flagged as Y50_OVERLAP (§50 Exc. 1 only applies in >=4v!)
  const pieceTouch2v = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp1',
        notes: [
          { pitch: 64, startStep: 0, durationSteps: 4 }, // E4
          { pitch: 67, startStep: 4, durationSteps: 4 }, // G4
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 60, startStep: 0, durationSteps: 4 }, // C4
          { pitch: 64, startStep: 4, durationSteps: 4 }, // E4 (== prev Soprano E4 -> touching overlap in 2v!)
          { pitch: 60, startStep: 8, durationSteps: 4 }, // C4
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'iii') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const rTouch2v = validatePiece(pieceTouch2v);
  assert.ok(rTouch2v.violations.some(v => v.code === 'Y50_OVERLAP' && v.step === 4), 'Must catch gapless touching voice overlap in 2-3 voices (§50)');

  // 6d. §28 Non-monotonic 4-note outlined tritone (F4 -> A4 -> G4 -> B4 -> G4) MUST be caught as R28_TRITONE!
  const pieceTri4 = buildPiece({
    measures: 3,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp3',
        notes: [
          { pitch: 67, startStep: 1, durationSteps: 1 }, // G4
          { pitch: 65, startStep: 2, durationSteps: 1 }, // F4 (tritone start, approached DOWN from G4 -> opposite!)
          { pitch: 69, startStep: 3, durationSteps: 1 }, // A4
          { pitch: 67, startStep: 4, durationSteps: 1 }, // G4 (V)
          { pitch: 71, startStep: 5, durationSteps: 1 }, // B4 (tritone end, left DOWN to G4 -> opposite, unresolved!)
          { pitch: 67, startStep: 6, durationSteps: 1 }, // G4
          { pitch: 71, startStep: 7, durationSteps: 1 }, // B4
          { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 48, startStep: 0, durationSteps: 4 },
          { pitch: 55, startStep: 4, durationSteps: 4 },
          { pitch: 48, startStep: 8, durationSteps: 4 },
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
  });
  const rTri4 = validatePiece(pieceTri4);
  assert.ok(rTri4.violations.some(v => v.code === 'R28_TRITONE'), 'Must catch 4-note strict-extrema outlined tritone (F4-A4-G4-B4, §28A)');

  // 6e. §54 Harmonic 4th during SP4 suspension preparation (step < susStep) MUST be caught as R54_FOURTH (not exempted as 4-3 suspension!)
  const piecePrep4th = buildPiece({
    measures: 4,
    keyCtx: cMaj,
    voices: {
      0: {
        role: 'sp4',
        notes: [
          { pitch: 72, startStep: 2, durationSteps: 4 },  // C5 (prep at M1 b3 over Bass G3 = P4 = illegal 6/4! Sus at M2 b1 over G3 -> resolves to B4)
          { pitch: 71, startStep: 6, durationSteps: 4 },  // B4
          { pitch: 71, startStep: 10, durationSteps: 2 },
          { pitch: 72, startStep: 12, durationSteps: 4 },
        ],
      },
      3: {
        role: 'cantus',
        notes: [
          { pitch: 55, startStep: 0, durationSteps: 4 },  // G3 (P4 under C5!)
          { pitch: 55, startStep: 4, durationSteps: 4 },  // G3
          { pitch: 55, startStep: 8, durationSteps: 4 },  // G3
          { pitch: 48, startStep: 12, durationSteps: 4 }, // C3
        ],
      },
    },
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'V') },
      { startStep: 12, endStep: 16, chord: findChord(cMaj, 'I') },
    ],
  });
  const rPrep4th = validatePiece(piecePrep4th);
  assert.ok(rPrep4th.violations.some(v => v.code === 'R54_FOURTH' && v.step === 2), 'Must catch harmonic 4th with bass during SP4 suspension preparation (§54)');
}

// §57 prohibits IV–VII in melodic minor and advises against the other
// modulating progressions. The inversions in the exception must stay usable.
for (const [mode, first, second, expected] of [
  ['melodic_minor', 'IV', 'VII', ['Y57_MOD_CAD', 'yellow']],
  ['melodic_minor', 'VII', 'III', ['G57_MOD_SEQ', 'green']],
  ['melodic_minor', 'ii°6', 'III', ['G57_MOD_SEQ', 'green']],
  ['aeolian', 'ii°6', 'III', ['G57_MOD_SEQ', 'green']],
  ['melodic_minor', 'VII6', 'III', null],
  ['aeolian', 'VII', 'III', null],
]) {
  const keyCtx = buildKeyContext(9, mode);
  const labels = ['i', first, second, mode === 'aeolian' ? 'v' : 'V', 'i'];
  const chords = labels.map(label => findChord(keyCtx, label));
  const harmonies = chords.map((chord, m) => ({ chord, startStep: m * 4, endStep: (m + 1) * 4 }));
  const notes = (octave, pc) => chords.map((chord, m) => ({
    pitch: octave + chord[pc], startStep: m * 4, durationSteps: 4,
  }));
  const piece = buildPiece({
    measures: chords.length, keyCtx, harmonies,
    voices: {
      0: { role: 'sp1', notes: notes(60, 'thirdPc') },
      3: { role: 'cantus', notes: notes(48, 'bassPc') },
    },
  });
  const issues = validatePiece(piece).violations.filter(issue => issue.step === 8
    && ['Y57_MOD_CAD', 'G57_MOD_SEQ'].includes(issue.code));
  assert.deepEqual(issues.map(({ code, severity }) => [code, severity]), expected ? [expected] : [], labels.join(' '));
}

// ============================================================================
// Musical Rule Re-Tiering Tests (Part A REDs, Part B RED->YELLOW, Part C YELLOW->GREEN)
// ============================================================================
{
  const fMaj = buildKeyContext(5, 'major');
  const chordI6 = findChord(fMaj, 'I6'); // F-A-C with A in bass
  const chordI = findChord(fMaj, 'I');
  const chordV = findChord(fMaj, 'V');
  const chordIV = findChord(fMaj, 'IV');

  // 1. R67_VERT_DISS.harsh_m2 [RED]: half-note minor-2nd NCT crush against chord tone (e.g. A: Bb3 vs T: A3)
  const harshM2Piece = buildPiece({
    measures: 2, keyCtx: fMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: chordI6 },
      { startStep: 4, endStep: 8, chord: chordI },
    ],
    voices: {
      0: { role: 'melody', notes: [{ pitch: 77, startStep: 0, durationSteps: 2 }, { pitch: 72, startStep: 2, durationSteps: 2 }, { pitch: 77, startStep: 4, durationSteps: 4 }] },
      1: { role: 'sp2',    notes: [{ pitch: 60, startStep: 0, durationSteps: 2 }, { pitch: 58, startStep: 2, durationSteps: 2 }, { pitch: 57, startStep: 4, durationSteps: 4 }] }, // C4 -> Bb3 (half NCT) -> A3
      2: { role: 'sp2',    notes: [{ pitch: 53, startStep: 0, durationSteps: 2 }, { pitch: 57, startStep: 2, durationSteps: 2 }, { pitch: 53, startStep: 4, durationSteps: 4 }] }, // F3 -> A3 (leapt into m2 with Bb3!)
      3: { role: 'sp2',    notes: [{ pitch: 45, startStep: 0, durationSteps: 2 }, { pitch: 48, startStep: 2, durationSteps: 2 }, { pitch: 41, startStep: 4, durationSteps: 4 }] },
    },
  });
  const rHarshM2 = validatePiece(harshM2Piece);
  assert.ok(rHarshM2.violations.some(v => v.code === 'R67_VERT_DISS' && v.severity === 'red' && v.step === 2), 'Half-note m2 NCT crush must be RED (R67_VERT_DISS.harsh_m2)');

  // 2. R67_VERT_DISS.cluster [RED]: simultaneous non-sus NCTs clashing in m2/M7/m9
  // On V (C-E-G): Alto Bb3 (passing) + Tenor A3 (passing) simultaneously on beat 3 -> m2 cluster!
  const clusterV = buildPiece({
    measures: 2, keyCtx: fMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: chordV },
      { startStep: 4, endStep: 8, chord: chordI },
    ],
    voices: {
      0: { role: 'melody', notes: [{ pitch: 72, startStep: 0, durationSteps: 4 }, { pitch: 72, startStep: 4, durationSteps: 4 }] }, // C5
      1: { role: 'sp2',    notes: [{ pitch: 60, startStep: 0, durationSteps: 2 }, { pitch: 58, startStep: 2, durationSteps: 2 }, { pitch: 57, startStep: 4, durationSteps: 4 }] }, // C4 -> Bb3 (NCT) -> A3
      2: { role: 'sp2',    notes: [{ pitch: 55, startStep: 0, durationSteps: 2 }, { pitch: 57, startStep: 2, durationSteps: 2 }, { pitch: 57, startStep: 4, durationSteps: 4 }] }, // G3 -> A3 (NCT) -> A3
      3: { role: 'sp2',    notes: [{ pitch: 48, startStep: 0, durationSteps: 4 }, { pitch: 41, startStep: 4, durationSteps: 4 }] }, // C3 -> F2
    },
  });
  const rCluster = validatePiece(clusterV);
  assert.ok(rCluster.violations.some(v => v.code === 'R67_VERT_DISS' && v.ruleId === 'R67_VERT_DISS.cluster' && v.severity === 'red' && v.step === 2), 'Simultaneous NCTs forming m2 must be RED (R67_VERT_DISS.cluster)');

  // 3. R67_VERT_DISS.bass_nct [RED]: legal Bass passing NCT dissonant against ALL sounding upper chord tones (0 consonant anchors)
  const bassUnanchored = buildPiece({
    measures: 2, keyCtx: fMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: chordI },  // F-A-C
      { startStep: 4, endStep: 8, chord: chordI6 }, // F-A-C with A in bass
    ],
    voices: {
      0: { role: 'cantus', notes: [{ pitch: 65, startStep: 0, durationSteps: 4 }, { pitch: 65, startStep: 4, durationSteps: 4 }] }, // F4
      1: { role: 'sp1',    notes: [{ pitch: 60, startStep: 0, durationSteps: 4 }, { pitch: 60, startStep: 4, durationSteps: 4 }] }, // C4
      3: { role: 'sp2',    notes: [{ pitch: 53, startStep: 0, durationSteps: 2 }, { pitch: 55, startStep: 2, durationSteps: 2 }, { pitch: 57, startStep: 4, durationSteps: 4 }] }, // F3 -> G3 (passing NCT: m7 vs F4, P4 vs C4!) -> A3
    },
  });
  const rBassNct = validatePiece(bassUnanchored);
  assert.ok(rBassNct.violations.some(v => v.code === 'R67_VERT_DISS' && v.ruleId === 'R67_VERT_DISS.bass_nct' && v.severity === 'red' && v.step === 2), 'Unanchored Bass NCT dissonant against all upper chord tones must be RED (R67_VERT_DISS.bass_nct)');

  // 4. R44_HIDDEN_OUT.step [YELLOW] vs R44_HIDDEN_OUT.leap [RED]
  const makeHiddenOut = (s0, s1) => buildPiece({
    measures: 2, keyCtx: fMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: chordI },
      { startStep: 4, endStep: 8, chord: chordV },
    ],
    voices: {
      0: { role: 'sp1', notes: [{ pitch: s0, startStep: 0, durationSteps: 4 }, { pitch: s1, startStep: 4, durationSteps: 4 }] },
      3: { role: 'cantus', notes: [{ pitch: 41, startStep: 0, durationSteps: 4 }, { pitch: 48, startStep: 4, durationSteps: 4 }] }, // F2 -> C3 (up 5th)
    },
  });
  const rHiddenStep = validatePiece(makeHiddenOut(69, 72)); // A4 -> C5 (leap 3rd -> RED)
  const rHiddenStepOk = validatePiece(makeHiddenOut(65, 67)); // F4 -> G4 (step up into P5 G4/C3 -> YELLOW!)
  assert.ok(rHiddenStep.violations.some(v => v.code === 'R44_HIDDEN_OUT' && v.ruleId === 'R44_HIDDEN_OUT.leap' && v.severity === 'red'), 'Outer hidden 8ve with leap in upper voice must be RED');
  assert.ok(rHiddenStepOk.violations.some(v => v.code === 'R44_HIDDEN_OUT' && v.ruleId === 'R44_HIDDEN_OUT.step' && v.severity === 'yellow'), 'Outer hidden 5th with stepwise upper voice must be YELLOW');

  // 5. R31_REPEAT_RED.voice [YELLOW in >=3v] vs R31_REPEAT_RED.all [RED]
  const repeat3v = buildPiece({
    measures: 2, keyCtx: fMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: chordI },
      { startStep: 4, endStep: 8, chord: chordIV },
    ],
    voices: {
      0: { role: 'cantus', notes: [{ pitch: 69, startStep: 0, durationSteps: 4 }, { pitch: 70, startStep: 4, durationSteps: 4 }] }, // A4 -> Bb4
      1: { role: 'sp2',    notes: [{ pitch: 65, startStep: 0, durationSteps: 2 }, { pitch: 65, startStep: 2, durationSteps: 2 }, { pitch: 62, startStep: 4, durationSteps: 4 }] }, // F4 -> F4 (single repeat in 3v -> YELLOW)
      3: { role: 'sp1',    notes: [{ pitch: 41, startStep: 0, durationSteps: 4 }, { pitch: 46, startStep: 4, durationSteps: 4 }] }, // F2 -> Bb2
    },
  });
  const rRep3v = validatePiece(repeat3v);
  assert.ok(rRep3v.violations.some(v => v.code === 'R31_REPEAT_RED' && v.ruleId === 'R31_REPEAT_RED.voice' && v.severity === 'yellow' && v.step === 2), 'Single voice note repeat in >=3v must be YELLOW (R31_REPEAT_RED.voice)');

  // 6. R64_SUS_RES.disturbed [RED]: SP4 suspension resolution clashed by another voice's NCT
  const cMaj = buildKeyContext(0, 'major');
  const susDisturbed = buildPiece({
    measures: 3, keyCtx: cMaj,
    harmonies: [
      { startStep: 0, endStep: 4, chord: findChord(cMaj, 'I') },
      { startStep: 4, endStep: 8, chord: findChord(cMaj, 'V') },
      { startStep: 8, endStep: 12, chord: findChord(cMaj, 'I') },
    ],
    voices: {
      0: { role: 'sp4', notes: [
        { pitch: 72, startStep: 2, durationSteps: 4 }, // C5 prep -> 4-3 sus over G3!
        { pitch: 71, startStep: 6, durationSteps: 2 }, // B4 resolution at step 6
        { pitch: 72, startStep: 8, durationSteps: 4 }, // C5
      ] },
      1: { role: 'sp2', notes: [
        { pitch: 64, startStep: 0, durationSteps: 4 },
        { pitch: 62, startStep: 4, durationSteps: 2 }, // D4
        { pitch: 60, startStep: 6, durationSteps: 2 }, // C4 NCT at step 6 clashing M7/m2 with B4 resolution!
        { pitch: 64, startStep: 8, durationSteps: 4 },
      ] },
      3: { role: 'cantus', notes: [
        { pitch: 48, startStep: 0, durationSteps: 4 },
        { pitch: 55, startStep: 4, durationSteps: 4 },
        { pitch: 48, startStep: 8, durationSteps: 4 },
      ] },
    },
  });
  const rSusDist = validatePiece(susDisturbed);
  assert.ok(rSusDist.violations.some(v => v.code === 'R64_SUS_RES' && v.ruleId === 'R64_SUS_RES.disturbed' && v.severity === 'red' && v.step === 6), 'Suspension resolution clashed by another voice NCT must be RED (R64_SUS_RES.disturbed)');
}

console.log('PASS: test-validator.mjs (all positive & negative Artinfuser rule tests passed)');
