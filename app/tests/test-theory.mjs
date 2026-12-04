import assert from 'node:assert/strict';
import { buildKeyContext, detectKey, spellPitch, analyzeInterval } from '../src/theory/key.js';
import { buildPiece, fitCantusToVoiceRange } from '../src/theory/score.js';
import { parseTextCantus, parseABCCantus, parseMusicXMLCantus, parseMidiBufferCantus } from '../src/io/parsers.js';
import { exportMusicXML, exportMidiBytes } from '../src/io/musicxml.js';

// 1. KeyContext & Spelling in D Melodic Minor
const dMin = buildKeyContext(2, 'melodic_minor');
assert.equal(dMin.fifths, -1);
assert.deepEqual(spellPitch(61, dMin), { step: 'C', letterIdx: 0, alter: 1, octave: 4, degree: 6, raised: true }); // C#4!
assert.deepEqual(spellPitch(60, dMin), { step: 'C', letterIdx: 0, alter: 0, octave: 4, degree: 6, raised: false }); // C4
assert.deepEqual(spellPitch(70, dMin), { step: 'B', letterIdx: 6, alter: -1, octave: 4, degree: 5, raised: false }); // Bb4
assert.deepEqual(spellPitch(71, dMin), { step: 'B', letterIdx: 6, alter: 0, octave: 4, degree: 5, raised: true });  // B4

// 2. Diatonic Interval Distinctions (§27 & §42)
const aug2 = analyzeInterval(58, 61, dMin); // Bb3 -> C#4 = Augmented 2nd!
assert.equal(aug2.genericInterval, 2);
assert.equal(aug2.isAugOrDim, true);

const min3 = analyzeInterval(62, 65, dMin); // D4 -> F4 = Minor 3rd
assert.equal(min3.genericInterval, 3);
assert.equal(min3.quality, 'minor');
assert.equal(min3.isAugOrDim, false);

const aug4 = analyzeInterval(65, 71, dMin); // F4 -> B4 = Augmented 4th
assert.equal(aug4.genericInterval, 4);
assert.equal(aug4.quality, 'augmented');
assert.equal(aug4.isAugOrDim, true);

const dim5 = analyzeInterval(71, 77, dMin); // B4 -> F5 = Diminished 5th
assert.equal(dim5.genericInterval, 5);
assert.equal(dim5.quality, 'diminished');
assert.equal(dim5.isAugOrDim, true);

const dim4 = analyzeInterval(61, 65, dMin); // C#4 -> F4 = Diminished 4th (VII# -> III)
assert.equal(dim4.genericInterval, 4);
assert.equal(dim4.quality, 'diminished');
assert.equal(dim4.isAugOrDim, true);

// 3. Allowed chords in D Melodic Minor: no Augmented III# (F-A-C#)!
const chordLabels = dMin.chords.map(c => c.label);
assert.ok(chordLabels.includes('i'));
assert.ok(chordLabels.includes('V'));
assert.ok(chordLabels.includes('#vii°6'));
assert.ok(!dMin.chords.some(c => c.quality === 'aug'), 'Augmented III# must be excluded');

// 4. Key detection
const detectedC = detectKey([60, 62, 64, 65, 67, 65, 64, 62, 60]);
assert.equal(detectedC.root, 0);
assert.equal(detectedC.mode, 'major');

const detectedPhr = detectKey([64, 60, 62, 60, 57, 69, 67, 64, 65, 64]);
assert.equal(detectedPhr.root, 4);
assert.equal(detectedPhr.mode, 'phrygian');

// 5. CF range transposition for Bass/Tenor/Alto/Soprano
const cf = [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62];
const bassFit = fitCantusToVoiceRange(cf, 3, true);
assert.equal(bassFit.fitsStrictly, true);
assert.equal(bassFit.shiftSemitones, -12); // D3..A3 inside Bass F2..D4!

// 6. Piece + MusicXML (with Species 4 ties) + MIDI roundtrip
const piece = buildPiece({
  measures: 3,
  keyCtx: dMin,
  voices: {
    0: { role: 'cantus', notes: [{ pitch: 62, startStep: 0, durationSteps: 4 }, { pitch: 64, startStep: 4, durationSteps: 4 }, { pitch: 62, startStep: 8, durationSteps: 4 }] },
    1: { role: 'sp4', notes: [{ pitch: 69, startStep: 2, durationSteps: 4 }, { pitch: 67, startStep: 6, durationSteps: 2 }, { pitch: 65, startStep: 8, durationSteps: 4 }] },
  },
  harmonies: [],
});

const xmlSatb = exportMusicXML(piece, 'satb');
const xmlPiano = exportMusicXML(piece, 'piano');
assert.ok(xmlSatb.includes('<tie type="start"/>') && xmlSatb.includes('<tie type="stop"/>'));
assert.ok(xmlPiano.includes('<backup><duration>4</duration></backup>'));
assert.deepEqual(parseMusicXMLCantus(xmlSatb), [62, 64, 62]);

const midiBytes = exportMidiBytes(piece);
assert.deepEqual(parseMidiBufferCantus(midiBytes.buffer), [62, 64, 62]);
assert.deepEqual(parseTextCantus('D4 F4 E4 D4'), [62, 65, 64, 62]);
assert.deepEqual(parseTextCantus('Ab4', { minNotes: 1 }), [68]);
assert.deepEqual(parseTextCantus('C##4 Bbb4 C-1'), [62, 69, 0]);
assert.throws(() => parseTextCantus('Ab4'), /keinen gültigen Cantus Firmus/);
assert.throws(() => parseTextCantus('C12', { minNotes: 1 }), /MIDI-Bereich/);
assert.deepEqual(parseABCCantus('D F E D'), [62, 65, 64, 62]);

console.log('PASS: test-theory.mjs (all theory, spelling, chord, XML & MIDI roundtrip assertions passed)');
