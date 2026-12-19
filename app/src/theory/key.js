/**
 * Key Detection, Scale Degrees, Diatonic Spelling & Allowed Chords (§4, §6, §8, §27, §33-36)
 */
import { MODES } from './constants.js';
import { barStepsFor } from './meter.js';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_PCS = [0, 2, 4, 5, 7, 9, 11];

// Canonical tonic letter & fifths for each pitch class in major
const TONIC_SPELLING_MAJOR = {
  0: { letterIdx: 0, fifths: 0 },   // C
  1: { letterIdx: 1, fifths: -5 },  // Db
  2: { letterIdx: 1, fifths: 2 },   // D
  3: { letterIdx: 2, fifths: -3 },  // Eb
  4: { letterIdx: 2, fifths: 4 },   // E
  5: { letterIdx: 3, fifths: -1 },  // F
  6: { letterIdx: 3, fifths: 6 },   // F#
  7: { letterIdx: 4, fifths: 1 },   // G
  8: { letterIdx: 5, fifths: -4 },  // Ab
  9: { letterIdx: 5, fifths: 3 },   // A
  10: { letterIdx: 6, fifths: -2 }, // Bb
  11: { letterIdx: 6, fifths: 5 },  // B
};

// Canonical tonic letter for minor/modal keys so e.g. G# vs Ab or D# vs Eb stays readable
const TONIC_SPELLING_MINOR = {
  0: { letterIdx: 0, majorFifths: 0 },   // C minor (-3)
  1: { letterIdx: 0, majorFifths: 7 },   // C# minor (+4)
  2: { letterIdx: 1, majorFifths: 2 },   // D minor (-1)
  3: { letterIdx: 2, majorFifths: -3 },  // Eb minor (-6)
  4: { letterIdx: 2, majorFifths: 4 },   // E minor (+1)
  5: { letterIdx: 3, majorFifths: -1 },  // F minor (-4)
  6: { letterIdx: 3, majorFifths: 6 },   // F# minor (+3)
  7: { letterIdx: 4, majorFifths: 1 },   // G minor (-2)
  8: { letterIdx: 4, majorFifths: 8 },   // G# minor (+5)
  9: { letterIdx: 5, majorFifths: 3 },   // A minor (0)
  10: { letterIdx: 6, majorFifths: -2 }, // Bb minor (-5)
  11: { letterIdx: 6, majorFifths: 5 },  // B minor (+2)
};

export function mod12(n) {
  return ((n % 12) + 12) % 12;
}

/**
 * Builds a complete KeyContext for a (tonicPc, modeName) pair.
 * Provides exact pitch-to-scale-degree mapping, diatonic spelling, and legal Artinfuser chords (§8).
 */
export function buildKeyContext(tonicPc, modeName = 'major', options = {}) {
  const mode = MODES[modeName] || MODES.major;
  const musicaFicta = Boolean(options?.musicaFicta && mode.isAncient);
  const root = mod12(tonicPc);
  const baseInfo = mode.type === 'minor'
    ? TONIC_SPELLING_MINOR[root]
    : { letterIdx: TONIC_SPELLING_MAJOR[root].letterIdx, majorFifths: TONIC_SPELLING_MAJOR[root].fifths };

  const tonicLetterIdx = baseInfo.letterIdx;
  let fifths = baseInfo.majorFifths + mode.fifthsOffset;
  if (fifths > 6) fifths -= 12;
  if (fifths < -6) fifths += 12;

  // Map each scale degree 0..6 (I..VII) to its letter index and pitch class(es)
  const degreeLetters = [];
  const baseScalePcs = [];
  const pcToDegreeInfo = new Map(); // pc -> { degree: 0..6, raised: boolean, letterIdx, alter }

  for (let deg = 0; deg < 7; deg++) {
    const letterIdx = (tonicLetterIdx + deg) % 7;
    degreeLetters.push(letterIdx);
    const pc = mod12(root + mode.intervals[deg]);
    baseScalePcs.push(pc);
    const alter = computeAlter(letterIdx, pc);
    pcToDegreeInfo.set(pc, { degree: deg, raised: false, letterIdx, alter });
  }

  // In melodic minor, degrees VI (deg=5) and VII (deg=6) also have raised forms (§33)
  let natural6Pc = baseScalePcs[5];
  let raised6Pc = null;
  let natural7Pc = baseScalePcs[6];
  let raised7Pc = null;
  let leadingTonePc = mode.hasLeadingTone ? baseScalePcs[6] : null;

  if (modeName === 'melodic_minor') {
    raised6Pc = mod12(root + 9);
    raised7Pc = mod12(root + 11);
    leadingTonePc = raised7Pc;
    pcToDegreeInfo.set(raised6Pc, {
      degree: 5,
      raised: true,
      letterIdx: degreeLetters[5],
      alter: computeAlter(degreeLetters[5], raised6Pc),
    });
    pcToDegreeInfo.set(raised7Pc, {
      degree: 6,
      raised: true,
      letterIdx: degreeLetters[6],
      alter: computeAlter(degreeLetters[6], raised7Pc),
    });
  }

  const allowedPcs = new Set(pcToDegreeInfo.keys());

  // Optional Renaissance Musica Ficta in ancient church modes (cadential subsemitonium & final Picardy 3rd).
  // Registered in `pcToDegreeInfo` for exact spelling/interval analysis, kept OUT of `allowedPcs`
  // so interior measures remain strictly diatonic and authentically modal.
  let fictaRaised7Pc = null;
  let fictaPicardyPc = null;
  let fictaLeadingTonePc = null;
  if (musicaFicta) {
    if (modeName === 'dorian' || modeName === 'mixolydian' || modeName === 'aeolian') {
      fictaRaised7Pc = mod12(root + 11);
      fictaLeadingTonePc = fictaRaised7Pc;
      pcToDegreeInfo.set(fictaRaised7Pc, {
        degree: 6,
        raised: true,
        ficta: true,
        letterIdx: degreeLetters[6],
        alter: computeAlter(degreeLetters[6], fictaRaised7Pc),
      });
    } else if (modeName === 'lydian') {
      fictaLeadingTonePc = baseScalePcs[6];
    }
    if (modeName === 'dorian' || modeName === 'phrygian' || modeName === 'aeolian') {
      fictaPicardyPc = mod12(root + 4);
      pcToDegreeInfo.set(fictaPicardyPc, {
        degree: 2,
        raised: true,
        ficta: true,
        picardy: true,
        letterIdx: degreeLetters[2],
        alter: computeAlter(degreeLetters[2], fictaPicardyPc),
      });
    }
  }
  const fictaPcs = new Set([fictaRaised7Pc, fictaPicardyPc].filter(x => x != null));

  const tonicSpell = spellMidiInKey(60 + root, pcToDegreeInfo, fifths);
  const tonicName = tonicSpell.step + (tonicSpell.alter === 1 ? '#' : tonicSpell.alter === -1 ? 'b' : '');

  const keyCtx = {
    root,
    mode: modeName,
    modeDef: mode,
    type: mode.type,
    isMinor: modeName === 'melodic_minor',
    isAncient: mode.isAncient,
    musicaFicta,
    hasLeadingTone: mode.hasLeadingTone,
    leadingTonePc,
    fictaRaised7Pc,
    fictaPicardyPc,
    fictaLeadingTonePc,
    fictaPcs,
    natural6Pc,
    raised6Pc,
    natural7Pc,
    raised7Pc,
    fifths,
    tonicLetterIdx,
    tonicName,
    label: `${tonicName} ${mode.name}`,
    labelDe: `${tonicName} ${mode.nameDe}`,
    baseScalePcs,
    allowedPcs,
    pcToDegreeInfo,
    chords: [],
  };

  keyCtx.chords = buildAllowedChords(keyCtx);
  return keyCtx;
}

/**
 * Checks whether pitch class `pc` is permitted under `chord` (diatonic scale OR active Musica Ficta chord).
 */
export function isPitchAllowedForChord(pc, keyCtx, chord = null, isFinalBar = false) {
  if (!keyCtx) return true;
  if (keyCtx.allowedPcs.has(pc)) return true;
  if (!keyCtx.musicaFicta) return false;
  if (keyCtx.fictaRaised7Pc != null && pc === keyCtx.fictaRaised7Pc && chord?.usesFictaLeadingTone) return true;
  if (keyCtx.fictaPicardyPc != null && pc === keyCtx.fictaPicardyPc && chord?.isPicardy && isFinalBar) return true;
  return false;
}

function computeAlter(letterIdx, targetPc) {
  const nat = NATURAL_PCS[letterIdx];
  let diff = targetPc - nat;
  if (diff > 6) diff -= 12;
  if (diff < -6) diff += 12;
  return diff; // -2..+2
}

const SHARP_MAP = [
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0],
  [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0],
];
const FLAT_MAP = [
  [0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0],
  [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0],
];

const KEY_CACHE_MAP = new WeakMap();
const DEFAULT_KEY_CACHE = createKeyCache();
let lastKeyCtx = null;
let lastKeyCache = null;

function createKeyCache() {
  const diatonicPos = new Int16Array(128);
  diatonicPos.fill(-32768);
  return {
    spells: new Array(128),
    names: new Array(128),
    diatonicPos,
    intervals: new Array(128 * 128),
    intervalLookup: null,
  };
}

function getKeyCache(keyCtx) {
  if (!keyCtx) return DEFAULT_KEY_CACHE;
  if (keyCtx === lastKeyCtx) return lastKeyCache;
  let cache = KEY_CACHE_MAP.get(keyCtx);
  if (!cache) {
    cache = createKeyCache();
    KEY_CACHE_MAP.set(keyCtx, cache);
  }
  lastKeyCtx = keyCtx;
  lastKeyCache = cache;
  return cache;
}

/**
 * Spells a MIDI pitch accurately in the given KeyContext (or fallback fifths).
 */
export function spellPitch(midiPitch, keyCtx) {
  if (midiPitch >= 0 && midiPitch < 128 && (midiPitch | 0) === midiPitch) {
    const cache = getKeyCache(keyCtx);
    let sp = cache.spells[midiPitch];
    if (sp === undefined) {
      sp = spellMidiInKey(midiPitch, keyCtx?.pcToDegreeInfo, keyCtx?.fifths ?? 0);
      cache.spells[midiPitch] = sp;
      cache.diatonicPos[midiPitch] = sp.octave * 7 + sp.letterIdx;
    }
    return sp;
  }
  return spellMidiInKey(midiPitch, keyCtx?.pcToDegreeInfo, keyCtx?.fifths ?? 0);
}

/**
 * Fast cached diatonic staff position (`octave * 7 + letterIdx`) for a MIDI pitch in `keyCtx`.
 */
export function diatonicPos(midiPitch, keyCtx) {
  if (midiPitch >= 0 && midiPitch < 128 && (midiPitch | 0) === midiPitch) {
    const cache = getKeyCache(keyCtx);
    let pos = cache.diatonicPos[midiPitch];
    if (pos === -32768) {
      const sp = spellMidiInKey(midiPitch, keyCtx?.pcToDegreeInfo, keyCtx?.fifths ?? 0);
      cache.spells[midiPitch] = sp;
      pos = sp.octave * 7 + sp.letterIdx;
      cache.diatonicPos[midiPitch] = pos;
    }
    return pos;
  }
  const sp = spellMidiInKey(midiPitch, keyCtx?.pcToDegreeInfo, keyCtx?.fifths ?? 0);
  return sp.octave * 7 + sp.letterIdx;
}

function spellMidiInKey(midiPitch, pcToDegreeInfo, fifths = 0) {
  const pc = mod12(midiPitch);
  const baseOct = Math.floor(midiPitch / 12) - 1;

  if (pcToDegreeInfo && pcToDegreeInfo.has(pc)) {
    const info = pcToDegreeInfo.get(pc);
    const step = LETTERS[info.letterIdx];
    const natPc = NATURAL_PCS[info.letterIdx];
    // Adjust octave across B#/Cb boundary
    let octave = baseOct;
    if (natPc === 11 && info.alter > 0 && pc < 6) octave -= 1; // B#
    if (natPc === 0 && info.alter < 0 && pc > 6) octave += 1;  // Cb
    return {
      step,
      letterIdx: info.letterIdx,
      alter: info.alter,
      octave,
      degree: info.degree,
      raised: info.raised,
    };
  }

  // Chromatic fallback based on key signature
  const [letterIdx, alter] = (fifths >= 0 ? SHARP_MAP : FLAT_MAP)[pc];
  return {
    step: LETTERS[letterIdx],
    letterIdx,
    alter,
    octave: baseOct,
    degree: null,
    raised: false,
  };
}

export function pitchName(midiPitch, keyCtx = null) {
  if (midiPitch == null) return 'rest';
  if (midiPitch >= 0 && midiPitch < 128 && (midiPitch | 0) === midiPitch) {
    const cache = getKeyCache(keyCtx);
    let name = cache.names[midiPitch];
    if (name === undefined) {
      const s = spellPitch(midiPitch, keyCtx);
      const acc = s.alter === 2 ? '##' : s.alter === 1 ? '#' : s.alter === -1 ? 'b' : s.alter === -2 ? 'bb' : '';
      name = `${s.step}${acc}${s.octave}`;
      cache.names[midiPitch] = name;
    }
    return name;
  }
  const s = spellPitch(midiPitch, keyCtx);
  const acc = s.alter === 2 ? '##' : s.alter === 1 ? '#' : s.alter === -1 ? 'b' : s.alter === -2 ? 'bb' : '';
  return `${s.step}${acc}${s.octave}`;
}

/**
 * Computes exact diatonic + semitone interval between two MIDI pitches in a KeyContext.
 * Crucial for Artinfuser §27 (melodic augmented 2nd, diminished 4th, chromatic semitone) and §42 (d5 vs A4).
 */
export function analyzeInterval(pitchA, pitchB, keyCtx) {
  if (pitchA >= 0 && pitchA < 128 && pitchB >= 0 && pitchB < 128 && (pitchA | 0) === pitchA && (pitchB | 0) === pitchB) {
    const cache = getKeyCache(keyCtx);
    const idx = (pitchA << 7) | pitchB;
    let iv = cache.intervals[idx];
    if (iv === undefined) {
      iv = computeInterval(pitchA, pitchB, keyCtx);
      cache.intervals[idx] = iv;
    }
    return iv;
  }
  return computeInterval(pitchA, pitchB, keyCtx);
}

/**
 * Returns a key-bound fast interval lookup function (hoists cache lookup outside tight loops).
 */
export function getIntervalLookup(keyCtx) {
  const cache = getKeyCache(keyCtx);
  if (!cache.intervalLookup) {
    const intervals = cache.intervals;
    cache.intervalLookup = (a, b) => {
      if (a >= 0 && a < 128 && b >= 0 && b < 128 && (a | 0) === a && (b | 0) === b) {
        const idx = (a << 7) | b;
        let iv = intervals[idx];
        if (iv === undefined) {
          iv = computeInterval(a, b, keyCtx);
          intervals[idx] = iv;
        }
        return iv;
      }
      return computeInterval(a, b, keyCtx);
    };
  }
  return cache.intervalLookup;
}

function computeInterval(pitchA, pitchB, keyCtx) {
  const semiSigned = pitchB - pitchA;
  const semiAbs = Math.abs(semiSigned);
  const diatonicPosA = diatonicPos(pitchA, keyCtx);
  const diatonicPosB = diatonicPos(pitchB, keyCtx);
  const diatonicSigned = diatonicPosB - diatonicPosA;
  const diatonicSteps = Math.abs(diatonicSigned); // 0 = unison/aug1, 1 = 2nd, 2 = 3rd, 3 = 4th, 4 = 5th, 5 = 6th, 6 = 7th, 7 = 8ve
  const simpleDiatonic = diatonicSteps % 7;
  const simpleSemi = semiAbs % 12;

  const isChromaticSameDegree = diatonicSteps === 0 && semiAbs > 0;
  let isAugOrDim = false;
  let quality = 'other';

  if (isChromaticSameDegree) {
    isAugOrDim = true;
    quality = 'augmented_unison';
  } else {
    // Expected major/perfect semitones for simple diatonic steps 0..6: [0, 2, 4, 5, 7, 9, 11]
    switch (simpleDiatonic) {
      case 0: // Unison / Octave
        quality = simpleSemi === 0 ? 'perfect' : 'aug_dim';
        isAugOrDim = simpleSemi !== 0;
        break;
      case 1: // 2nd / 9th
        if (simpleSemi === 1) quality = 'minor';
        else if (simpleSemi === 2) quality = 'major';
        else { quality = 'aug_dim'; isAugOrDim = true; } // e.g. Aug 2nd (3 semitones: VI - VII#)
        break;
      case 2: // 3rd / 10th
        if (simpleSemi === 3) quality = 'minor';
        else if (simpleSemi === 4) quality = 'major';
        else { quality = 'aug_dim'; isAugOrDim = true; } // e.g. Dim 3rd (2 semitones)
        break;
      case 3: // 4th / 11th
        if (simpleSemi === 5) quality = 'perfect';
        else if (simpleSemi === 6) { quality = 'augmented'; isAugOrDim = true; }
        else { quality = 'diminished'; isAugOrDim = true; } // e.g. Dim 4th (4 semitones: VII# - III)
        break;
      case 4: // 5th / 12th
        if (simpleSemi === 7) quality = 'perfect';
        else if (simpleSemi === 6) { quality = 'diminished'; isAugOrDim = true; }
        else { quality = 'augmented'; isAugOrDim = true; }
        break;
      case 5: // 6th / 13th
        if (simpleSemi === 8) quality = 'minor';
        else if (simpleSemi === 9) quality = 'major';
        else { quality = 'aug_dim'; isAugOrDim = true; }
        break;
      case 6: // 7th
        if (simpleSemi === 10) quality = 'minor';
        else if (simpleSemi === 11) quality = 'major';
        else { quality = 'aug_dim'; isAugOrDim = true; } // e.g. Dim 7th (9 semitones)
        break;
    }
  }

  return {
    semiSigned,
    semiAbs,
    simpleSemi,
    diatonicSigned,
    diatonicSteps,     // 0=1st, 1=2nd, 2=3rd, 3=4th, 4=5th, 5=6th, 6=7th, 7=8ve
    genericInterval: diatonicSteps + 1, // 1=unison, 2=2nd, ..., 8=octave
    simpleGeneric: simpleDiatonic + 1,  // 1..7
    quality,
    isAugOrDim,
    isChromaticSameDegree,
  };
}

/**
 * Builds all allowed Artinfuser triads (§8) for a KeyContext:
 * - Major triads: root position (inv=0) & 1st inversion (inv=1)
 * - Minor triads: root position (inv=0) & 1st inversion (inv=1)
 * - Diminished triads: 1st inversion (inv=1) ONLY in standard palette
 *   (Note: §8 prohibits augmented III# in melodic minor completely!)
 * - Also marks cadential V7 option for 4-voice penultimate measure (§8 fn 6).
 */
function buildAllowedChords(keyCtx) {
  const chords = [];
  const { baseScalePcs, mode, raised6Pc, raised7Pc } = keyCtx;

  // Candidate scale variants per degree 0..6
  const degreeVariants = baseScalePcs.map((pc, deg) => {
    if (mode === 'melodic_minor' && deg === 5) return [pc, raised6Pc];
    if (mode === 'melodic_minor' && deg === 6) return [pc, raised7Pc];
    return [pc];
  });

  let idCounter = 0;
  for (let rootDeg = 0; rootDeg < 7; rootDeg++) {
    const thirdDeg = (rootDeg + 2) % 7;
    const fifthDeg = (rootDeg + 4) % 7;

    for (const rPc of degreeVariants[rootDeg]) {
      for (const tPc of degreeVariants[thirdDeg]) {
        for (const fPc of degreeVariants[fifthDeg]) {
          const thirdSemi = mod12(tPc - rPc);
          const fifthSemi = mod12(fPc - rPc);

          let quality = null;
          if (thirdSemi === 4 && fifthSemi === 7) quality = 'major';
          else if (thirdSemi === 3 && fifthSemi === 7) quality = 'minor';
          else if (thirdSemi === 3 && fifthSemi === 6) quality = 'dim';
          else if (thirdSemi === 4 && fifthSemi === 8) quality = 'aug'; // §8: Augmented III# strictly prohibited!
          else continue;

          if (quality === 'aug') continue;

          // In melodic minor, avoid unnatural hybrid triads (like combining b6 and #7 in one triad = aug anyway, or #6 with b7 = G-B-D? Wait: G-B-D has b7=G,t=B(#6),5=D -> major bVII! Artinfuser §57 mentions bVII major GBD in Am!)
          // Notice how naturally degreeVariants discovers IV major (D-F#-A), ii minor (B-D-F#), vi°6 (F#-A-C), V major (E-G#-B), v minor (E-G-B), bVII major (G-B-D), vii°6 (G#-B-D)!
          // Wait: in A minor, G-B-D uses G (natural7), B (deg 1), D (deg 3) — doesn't even touch deg 5!
          // What about B-D-F (ii°6) vs B-D-F# (ii)? Both valid!

          const pcs = [rPc, tPc, fPc];
          const pcsSet = new Set(pcs);
          const allowedInversions = quality === 'dim' ? [1] : [0, 1];

          for (const inv of allowedInversions) {
            const bassPc = inv === 0 ? rPc : tPc;
            const label = formatChordRoman(rootDeg, quality, inv, rPc, keyCtx);
            chords.push({
              id: idCounter++,
              rootDeg,        // 0..6 (I..VII)
              rootPc: rPc,
              thirdPc: tPc,
              fifthPc: fPc,
              seventhPc: null,
              pcs,
              pcsSet,
              quality,        // 'major' | 'minor' | 'dim'
              inversion: inv, // 0 = root (5/3), 1 = first inversion (6/3)
              bassPc,
              isSeventh: false,
              usesRaised6: mode === 'melodic_minor' && pcsSet.has(raised6Pc),
              usesNatural6: mode === 'melodic_minor' && pcsSet.has(keyCtx.natural6Pc),
              usesRaised7: mode === 'melodic_minor' && pcsSet.has(raised7Pc),
              usesNatural7: mode === 'melodic_minor' && pcsSet.has(keyCtx.natural7Pc),
              label,
            });
          }
        }
      }
    }
  }

  // §8 Fn. 6: Add Dominant 7th chord (V7, root position) for 4-voice penultimate cadence in Major & Melodic Minor!
  if (keyCtx.hasLeadingTone) {
    const domRootPc = baseScalePcs[4];
    const domThirdPc = keyCtx.leadingTonePc; // Major 3rd above V
    const domFifthPc = baseScalePcs[1];
    const domSeventhPc = baseScalePcs[3];    // Minor 7th above V (scale degree IV)
    const v7Pcs = [domRootPc, domThirdPc, domFifthPc, domSeventhPc];
    const v7Set = new Set(v7Pcs);
    chords.push({
      id: idCounter++,
      rootDeg: 4,
      rootPc: domRootPc,
      thirdPc: domThirdPc,
      fifthPc: domFifthPc,
      seventhPc: domSeventhPc,
      pcs: v7Pcs,
      pcsSet: v7Set,
      quality: 'dom7',
      inversion: 0,
      bassPc: domRootPc,
      isSeventh: true,
      usesRaised6: false,
      usesNatural6: false,
      usesRaised7: mode === 'melodic_minor',
      usesNatural7: false,
      label: 'V7',
    });
  }

  // Musica Ficta cadential subsemitonium (V, V6, #vii°6) and final Picardy third (I) in ancient church modes
  if (keyCtx.musicaFicta && keyCtx.fictaRaised7Pc != null) {
    const rV = baseScalePcs[4];
    const tV = keyCtx.fictaRaised7Pc;
    const fV = baseScalePcs[1];
    for (const inv of [0, 1]) {
      const pcs = [rV, tV, fV];
      chords.push({
        id: idCounter++,
        rootDeg: 4,
        rootPc: rV,
        thirdPc: tV,
        fifthPc: fV,
        seventhPc: null,
        pcs,
        pcsSet: new Set(pcs),
        quality: 'major',
        inversion: inv,
        bassPc: inv === 0 ? rV : tV,
        isSeventh: false,
        usesRaised6: false,
        usesNatural6: false,
        usesRaised7: false,
        usesNatural7: false,
        isMusicaFicta: true,
        fictaRole: 'cadence',
        usesFictaLeadingTone: true,
        label: inv === 0 ? 'V' : 'V6',
      });
    }
    const rVII = keyCtx.fictaRaised7Pc;
    const tVII = baseScalePcs[1];
    const fVII = baseScalePcs[3];
    const pcsVII = [rVII, tVII, fVII];
    chords.push({
      id: idCounter++,
      rootDeg: 6,
      rootPc: rVII,
      thirdPc: tVII,
      fifthPc: fVII,
      seventhPc: null,
      pcs: pcsVII,
      pcsSet: new Set(pcsVII),
      quality: 'dim',
      inversion: 1,
      bassPc: tVII,
      isSeventh: false,
      usesRaised6: false,
      usesNatural6: false,
      usesRaised7: false,
      usesNatural7: false,
      isMusicaFicta: true,
      fictaRole: 'cadence',
      usesFictaLeadingTone: true,
      label: '#vii°6',
    });
  }
  if (keyCtx.musicaFicta && keyCtx.fictaPicardyPc != null) {
    const rI = baseScalePcs[0];
    const tI = keyCtx.fictaPicardyPc;
    const fI = baseScalePcs[4];
    const pcsI = [rI, tI, fI];
    chords.push({
      id: idCounter++,
      rootDeg: 0,
      rootPc: rI,
      thirdPc: tI,
      fifthPc: fI,
      seventhPc: null,
      pcs: pcsI,
      pcsSet: new Set(pcsI),
      quality: 'major',
      inversion: 0,
      bassPc: rI,
      isSeventh: false,
      usesRaised6: false,
      usesNatural6: false,
      usesRaised7: false,
      usesNatural7: false,
      isMusicaFicta: true,
      fictaRole: 'final',
      isPicardy: true,
      label: 'I',
    });
  }

  return chords;
}

function formatChordRoman(deg, quality, inv, rootPc, keyCtx) {
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  let r = romans[deg];
  if (quality === 'minor') r = r.toLowerCase();
  if (quality === 'dim') r = r.toLowerCase() + '°';
  if (keyCtx.mode === 'melodic_minor' && deg === 5 && rootPc === keyCtx.raised6Pc) r = '#' + r;
  if (keyCtx.mode === 'melodic_minor' && deg === 6 && rootPc === keyCtx.raised7Pc) r = '#' + r;
  if (inv === 1) r += '6';
  return r;
}

/**
 * Detects the most plausible Artinfuser KeyContext from Cantus Firmus MIDI pitches.
 * Supports optional forced mode or forced tonic+mode from UI.
 */
export function detectKey(pitches, forcedMode = 'auto', forcedRoot = null, options = {}) {
  if (!pitches || pitches.length === 0) {
    return buildKeyContext(0, 'major', options);
  }

  const startPc = mod12(pitches[0]);
  const endPc = mod12(pitches[pitches.length - 1]);
  const penultPc = pitches.length >= 2 ? mod12(pitches[pitches.length - 2]) : endPc;
  return chooseKey(pitches.map(pitch => mod12(pitch)), null, startPc, penultPc, endPc, forcedMode, forcedRoot, options);
}

/** Sounding duration and metric position determine the evidence for a key. */
export function detectKeyFromMelody(notes, measures, stepsPerQuarter, forcedMode = 'auto', forcedRoot = null, meter = '4/4', options = {}) {
  if (!notes.length) return detectKey([], forcedMode, forcedRoot, options);
  const barSteps = barStepsFor(meter, stepsPerQuarter);
  const pitchClasses = notes.map(note => mod12(note.pitch));
  const weights = notes.map(note => note.durationSteps / stepsPerQuarter * (note.startStep % barSteps === 0 ? 1.5 : 1));
  const endOf = note => note.startStep + note.durationSteps;
  const structuralNote = (measure, preferBeatOne = false) => {
    const start = measure * barSteps;
    const end = start + barSteps;
    let best;
    let weight = 0;
    for (const note of notes) {
      const overlap = Math.min(end, endOf(note)) - Math.max(start, note.startStep);
      if (overlap <= 0) continue;
      const salience = overlap * (preferBeatOne && note.startStep <= start ? 1.5 : 1);
      if (salience >= weight) { best = note; weight = salience; }
    }
    return best;
  };
  // An entry in the second half of bar one is treated as a pickup when bar two sounds.
  const initialBar = notes[0].startStep >= barSteps / 2 && notes[0].startStep < barSteps ? 1 : 0;
  const opening = structuralNote(initialBar, true) ?? notes[0];
  const ending = structuralNote(measures - 1) ?? notes.at(-1);
  const penultimate = structuralNote(measures - 2, true) ?? ending;
  return chooseKey(pitchClasses, weights, mod12(opening.pitch), mod12(penultimate.pitch), mod12(ending.pitch), forcedMode, forcedRoot, options);
}

function chooseKey(pitchClasses, weights, startPc, penultPc, endPc, forcedMode, forcedRoot, options = {}) {
  if (forcedMode !== 'auto' && forcedRoot !== null && forcedRoot !== 'auto') {
    return buildKeyContext(Number(forcedRoot), forcedMode, options);
  }
  const pcs = [...new Set(pitchClasses)];

  const candidateModes = forcedMode !== 'auto'
    ? [forcedMode]
    : ['major', 'melodic_minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian'];

  const candidateRoots = (forcedRoot !== null && forcedRoot !== 'auto')
    ? [mod12(Number(forcedRoot))]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

  let best = null;
  let bestScore = -Infinity;

  for (const root of candidateRoots) {
    for (const modeName of candidateModes) {
      const ctx = buildKeyContext(root, modeName, options);
      let score = 0;

      for (const [i, pc] of pitchClasses.entries()) {
        const weight = weights?.[i] ?? 1;
        if (ctx.baseScalePcs.includes(pc)) {
          score += 10 * weight;
        } else if (modeName === 'melodic_minor' && (pc === ctx.raised6Pc || pc === ctx.raised7Pc)) {
          score += 8 * weight;
        } else {
          score -= 40 * weight;
        }
      }

      // Strong Artinfuser §57 prior: Cantus Firmus begins and ends on degree I (or starts on V)
      if (endPc === root) score += 60;
      if (startPc === root) score += 35;
      else if (startPc === mod12(root + 7)) score += 12;

      // Cadential penultimate clue (II->I or VII->I)
      if (endPc === root) {
        if (penultPc === ctx.baseScalePcs[1]) score += 15; // II -> I
        if (ctx.leadingTonePc !== null && penultPc === ctx.leadingTonePc) score += 20; // #VII -> I
        if (modeName === 'phrygian' && penultPc === mod12(root + 1)) score += 22; // bII -> I Phrygian clausula
      }

      // Disambiguate Major/Melodic Minor vs Church Modes:
      // In classical counterpoint, a minor-3rd CF without explicit modal signature (like b2 in Phrygian)
      // is most gracefully harmonized in melodic_minor (which provides V / vii°6 cadential leading tone!)
      // UNLESS the CF explicitly uses b7 in the penultimate or characteristic modal degrees without accidentals.
      if (modeName === 'major') score += 8;
      if (modeName === 'melodic_minor') {
        score += 10;
        if (pcs.includes(ctx.raised7Pc)) score += 25;
        if (pcs.includes(ctx.raised6Pc) && pcs.includes(ctx.natural6Pc)) score += 25;
        // If penultimate CF note is natural 7th (e.g. C4 -> D4 in D dorian!), melodic_minor cannot use b7 in penultimate V/vii°6 (§60)!
        if (endPc === root && penultPc === ctx.natural7Pc) score -= 35;
      }
      if (modeName === 'dorian' && pcs.includes(mod12(root + 9)) && !pcs.includes(mod12(root + 11))) {
        score += 14;
      }

      if (score > bestScore) {
        bestScore = score;
        best = ctx;
      }
    }
  }

  return best || buildKeyContext(endPc, 'major', options);
}

/** Modulating sequences A–C listed under §57. */
export function modulatingProgression(previous, next, keyCtx) {
  if (next.quality !== 'major' || next.inversion !== 0) return null;
  const rootPositionMajor = previous.quality === 'major' && previous.inversion === 0;
  if (keyCtx.isMinor && rootPositionMajor && previous.rootDeg === 3 && next.rootDeg === 6) return 'A';
  if (keyCtx.isMinor && rootPositionMajor && previous.rootDeg === 6 && next.rootDeg === 2) return 'B';
  if ((keyCtx.isMinor || keyCtx.mode === 'aeolian') && previous.rootDeg === 1 && previous.quality === 'dim' && next.rootDeg === 2) return 'C';
  return null;
}

/**
 * Artinfuser §28B & §55C table: Expected resolution pitch class(es) for a tritone note in Major / Melodic Minor.
 */
export function expectedTritoneResolutionPcs(pc, keyCtx) {
  if (!keyCtx) return [];
  if (keyCtx.isAncient) {
    if (keyCtx.musicaFicta && keyCtx.fictaRaised7Pc != null) {
      if (pc === keyCtx.fictaRaised7Pc) return [keyCtx.root];
      if (pc === keyCtx.baseScalePcs[3]) {
        return keyCtx.fictaPicardyPc != null
          ? [keyCtx.baseScalePcs[2], keyCtx.fictaPicardyPc]
          : [keyCtx.baseScalePcs[2]];
      }
    }
    return [];
  }
  if (keyCtx.mode === 'major') {
    if (pc === keyCtx.baseScalePcs[3]) return [keyCtx.baseScalePcs[2]]; // IV -> III
    if (pc === keyCtx.leadingTonePc) return [keyCtx.root];              // VII -> I
    return [];
  }
  if (keyCtx.isMinor) {
    if (pc === keyCtx.baseScalePcs[1]) return [keyCtx.baseScalePcs[2]]; // II -> III
    if (pc === keyCtx.baseScalePcs[2]) return [keyCtx.baseScalePcs[1]]; // III -> II
    if (pc === keyCtx.baseScalePcs[3]) return [keyCtx.baseScalePcs[2]]; // IV -> III
    if (pc === keyCtx.natural6Pc) return [keyCtx.baseScalePcs[4]];      // VI -> V
    if (pc === keyCtx.raised6Pc) return [keyCtx.raised7Pc, keyCtx.natural7Pc]; // VI# -> VII# or VII
    if (pc === keyCtx.raised7Pc) return [keyCtx.root];                  // VII# -> I
  }
  return [];
}
