/**
 * Input Parsers (Text, ABC, MusicXML, Standard MIDI File) & Built-in Classic Cantus Firmi
 * Zero external runtime dependencies — works identically in Browser, Web Worker, and Node.js.
 */
import { normalizeFixedMelody } from '../theory/score.js';
import { barStepsFor, resolveMeter } from '../theory/meter.js';

export const PRESET_CANTUS_FIRMI = Object.freeze([
  {
    id: 'fux_d_dorian',
    name: 'Fux – D (Dorisch / Moll)',
    pitches: [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62], // D4 F4 E4 D4 G4 F4 A4 G4 F4 E4 D4
    suggestedMode: 'dorian',
  },
  {
    id: 'fux_d_minor',
    name: 'Fux – D Melodisch Moll',
    pitches: [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62],
    suggestedMode: 'melodic_minor',
  },
  {
    id: 'c_major_classic',
    name: 'Klassisch – C-Dur (11 Takte)',
    pitches: [60, 62, 64, 65, 67, 64, 69, 67, 65, 62, 60],
    suggestedMode: 'major',
  },
  {
    id: 'g_major_arch',
    name: 'Bogenform – G-Dur (9 Takte)',
    pitches: [67, 69, 71, 67, 72, 71, 69, 66, 67], // G4 A4 B4 G4 C5 B4 A4 F#4 G4
    suggestedMode: 'major',
  },
  {
    id: 'a_melodic_minor',
    name: 'Klassisch – A Melodisch Moll (10 Takte)',
    pitches: [57, 60, 59, 60, 62, 64, 60, 62, 59, 57], // A3 C4 B3 C4 D4 E4 C4 D4 B3 A3
    suggestedMode: 'melodic_minor',
  },
  {
    id: 'f_major_fux',
    name: 'Schenker/Fux – F-Dur (11 Takte)',
    pitches: [65, 67, 69, 65, 62, 64, 65, 72, 69, 67, 65], // F4 G4 A4 F4 D4 E4 F4 C5 A4 G4 F4
    suggestedMode: 'major',
  },
  {
    id: 'e_phrygian_fux',
    name: 'Fux – E Phrygisch (10 Takte)',
    pitches: [64, 60, 62, 60, 57, 69, 67, 64, 65, 64], // E4 C4 D4 C4 A3 A4 G4 E4 F4 E4
    suggestedMode: 'phrygian',
  },
  {
    id: 'g_mixolydian_fux',
    name: 'Fux – G Mixolydisch (12 Takte)',
    pitches: [55, 60, 59, 55, 60, 64, 62, 67, 64, 60, 57, 55],
    suggestedMode: 'mixolydian',
  },
]);

/**
 * Subjects as Josquin wrote them, short enough for an imitation in all voices: the beginnings of his motet Ave Maria …
 * virgo serena and of the first Kyrie and the Christe of his Missa Pange lingua. Their closes are added, since every given
 * line has to end with a cadence, and their rhythm is a little plainer than his. What is promised for
 * a cantus holds for them too, with imitation and without.
 */
export const PRESET_SOGGETTI = Object.freeze([
  {
    id: 'soggetto_ave_maria',
    name: 'Nach Josquin – Ave Maria … virgo serena (C-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 0,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'G4:W | C5:H C5:H | D5:H E5:H | C5:W | F5:W | E5:W | D5:W | C5:W',
  },
  {
    id: 'soggetto_pange_lingua',
    name: 'Nach Josquin – Missa Pange lingua, Kyrie (E-Phrygisch)',
    meter: '4/4',
    suggestedMode: 'phrygian',
    suggestedTonic: 4,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'E4:H E4:H | F4:H E4:H~ | E4:H D4:H | G4:W | A4:W | G4:W | F4:W | E4:W',
  },
  {
    id: 'soggetto_christe',
    name: 'Nach Josquin – Missa Pange lingua, Christe (C-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 0,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'C5:W | D5:H F5:H~ | F5:H E5:Q D5:Q | E5:W | D5:W | C5:W',
  },
]);

// `disabled` melodies are not offered for selection. The tests still use them.
export const PRESET_MELODIES = Object.freeze([
  {
    id: 'florid_study',
    name: 'Floride Studie in C',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 0,
    suggestedHarmonicRhythm: 'strict',
    text: 'C5:Q. D5:E E5:H~ | E5:Q D5:H. | F5:H A5:H | D5:W | C5:W',
  },
  {
    id: 'innsbruck_ich_muss_dich_lassen',
    disabled: true,
    name: 'Heinrich Isaac – Innsbruck, ich muss dich lassen (F-Dur, 3/4)',
    meter: '3/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: '3/4 | F4:H | F4:Q G4:Q A4:Q~ | A4:Q C5:H | Bb4:H A4:Q~ | A4:Q R:Q A4:Q | C5:Q. Bb4:E G4:Q~ | G4:Q A4:H | F4:H E4:Q~ | E4:Q R:Q F4:Q | G4:Q F4:Q E4:Q | F4:Q G4:H~ | G4:Q R:Q G4:Q | F4:Q G4:Q A4:Q~ | A4:Q C5:H | Bb4:H A4:Q~ | A4:Q R:Q A4:Q | C5:Q. Bb4:E G4:Q~ | G4:Q A4:H | F4:H E4:Q~ | E4:H R:Q | E4:Q F4:Q G4:Q | A4:H Bb4:Q~ | Bb4:E A4:E G4:E F4:E G4:Q~ | G4:E F4:E F4:Q E4:Q | F4:H R:Q | E4:Q F4:Q G4:Q | A4:H Bb4:Q~ | Bb4:E A4:E G4:E F4:E G4:Q~ | G4:E F4:E F4:Q E4:Q | F4:H.',
  },
  {
    id: 'l_homme_arme',
    disabled: true,
    name: "L'homme armé (D-Dorisch, 3/4)",
    meter: '3/4',
    suggestedMode: 'dorian',
    suggestedTonic: 2,
    suggestedHarmonicRhythm: 'half-bars',
    text: '3/4 | D4:H D4:Q | G4:H G4:Q | F4:Q E4:Q D4:Q | A4:H A4:Q | D4:H. | A4:H A4:Q | G4:Q F4:Q E4:Q | D4:H. | D5:Q D5:Q C5:Q | D5:H A4:Q | D5:Q D5:Q C5:Q | D5:H A4:Q | D5:Q C5:Q B4:Q | A4:H. | D4:H D4:Q | G4:H G4:Q | F4:Q E4:Q D4:Q | A4:H A4:Q | G4:Q F4:Q E4:Q | D4:H.',
  },
  {
    id: 'xmas_o_du_froehliche',
    name: 'Weihnachten – O du fröhliche (F-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'C5:H D5:H | C5:Q. Bb4:E A4:H | C5:H D5:H | C5:Q. Bb4:E A4:H | C5:H C5:H | D5:H E5:Q F5:Q | E5:H D5:H | C5:W | G4:Q. A4:E G4:Q A4:Q | Bb4:W | A4:Q. Bb4:E A4:Q Bb4:Q | C5:W | F5:Q E5:Q D5:Q C5:Q | F5:Q D5:Q C5:Q Bb4:Q | A4:H G4:H | F4:W',
  },
  {
    id: 'xmas_es_ist_ein_ros',
    name: 'Weihnachten – Es ist ein Ros entsprungen (F-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'C5:H C5:Q C5:Q | D5:H C5:H | C5:H A4:H | Bb4:H A4:Q G4:Q | F4:H E4:H | F4:W | C5:H C5:Q C5:Q | D5:H C5:H | C5:H A4:H | Bb4:H A4:Q G4:Q | F4:H E4:H | F4:H. A4:Q | G4:Q E4:Q F4:Q D4:Q | C4:W | C5:H C5:Q C5:Q | D5:H C5:H | C5:H A4:H | Bb4:H A4:Q G4:Q | F4:H E4:H | F4:W',
  },
  {
    id: 'xmas_ihr_kinderlein',
    name: 'Weihnachten – Ihr Kinderlein, kommet (F-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'C5:Q | C5:H A4:Q C5:Q | C5:H A4:Q C5:Q | Bb4:H G4:Q Bb4:Q | A4:H. C5:Q | C5:H A4:Q C5:Q | C5:H A4:Q C5:Q | Bb4:H G4:Q Bb4:Q | A4:H. A4:Q | G4:H G4:Q G4:Q | G4:H Bb4:Q Bb4:Q | A4:H A4:Q A4:Q | D5:H. D5:Q | C5:H A4:Q C5:Q | C5:H A4:Q C5:Q | Bb4:H G4:Q E4:Q | F4:H. [end]',
  },
  {
    id: 'xmas_morgen_weihnachtsmann',
    name: 'Weihnachten – Morgen kommt der Weihnachtsmann (F-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'F4:Q F4:Q C5:Q C5:Q | D5:Q D5:Q C5:H | Bb4:Q Bb4:Q A4:Q A4:Q | G4:Q G4:Q F4:H | C5:Q C5:Q Bb4:Q Bb4:Q | A4:Q A4:Q G4:H | C5:Q C5:Q Bb4:Q Bb4:Q | A4:Q A4:Q G4:H | F4:Q F4:Q C5:Q C5:Q | D5:Q D5:Q C5:H | Bb4:Q Bb4:Q A4:Q A4:Q | G4:Q G4:Q F4:H',
  },
  {
    id: 'xmas_o_tannenbaum',
    name: 'Weihnachten – O Tannenbaum (F-Dur, 3/4)',
    meter: '3/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: '3/4 | C4:Q | F4:E F4:E F4:Q G4:Q | A4:E A4:E A4:Q. A4:E | G4:E A4:E Bb4:Q E4:Q | G4:Q F4:Q. C5:E | C5:E A4:E D5:Q. C5:E | C5:E Bb4:E Bb4:Q. Bb4:E | Bb4:E G4:E C5:Q. Bb4:E | Bb4:E A4:E A4:Q C4:Q | F4:E F4:E F4:Q G4:Q | A4:E A4:E A4:Q. A4:E | G4:E A4:E Bb4:Q E4:Q | G4:Q F4:Q [end]',
  },
  {
    id: 'xmas_vom_himmel_hoch',
    name: 'Weihnachten – Vom Himmel hoch (F-Dur)',
    meter: '4/4',
    suggestedMode: 'major',
    suggestedTonic: 5,
    suggestedHarmonicRhythm: 'half-bars',
    text: 'F5:H | E5:H D5:H | E5:H C5:H | D5:H E5:H | F5:H F5:H | F5:H C5:H | C5:H A4:H | C5:H Bb4:H | A4:H A4:H | D5:H D5:H | C5:H E5:H | F5:H D5:H | C5:H F5:H | E5:H D5:H | C5:H D5:H | Bb4:Q A4:Q G4:H | F4:H [end]',
  },
  {
    id: 'xmas_stille_nacht',
    name: 'Weihnachten – Stille Nacht (C-Dur, 3/4)',
    meter: '3/4',
    suggestedMode: 'major',
    suggestedTonic: 0,
    suggestedHarmonicRhythm: 'half-bars',
    text: '3/4 | G4:Q. A4:E G4:Q | E4:H. | G4:Q. A4:E G4:Q | E4:H. | D5:H D5:Q | B4:H. | C5:H C5:Q | G4:H. | A4:H A4:Q | C5:Q. B4:E A4:Q | G4:Q. A4:E G4:Q | E4:H. | A4:H A4:Q | C5:Q. B4:E A4:Q | G4:Q. A4:E G4:Q | E4:H. | D5:H D5:Q | F5:Q. D5:E B4:Q | C5:H. | E5:H. | C5:Q G4:Q E4:Q | G4:Q. F4:E D4:Q | C4:H.',
  },
]);

// Fix g_mixolydian_fux cleanly: G3 C4 B3 G3 C4 E4 D4 G4 E4 F4? Wait: in G mixolydian penult A3 -> G3!
export const BENCHMARK_CANTUS_FIRMI = Object.freeze([
  { id: 'c_maj_1', name: 'C Major Classic', mode: 'major', root: 0, pitches: [60, 64, 65, 67, 64, 69, 67, 64, 65, 62, 60] },
  { id: 'c_maj_2', name: 'C Major Descending', mode: 'major', root: 0, pitches: [60, 67, 65, 64, 69, 67, 65, 64, 62, 59, 60] },
  { id: 'g_maj_1', name: 'G Major Arch', mode: 'major', root: 7, pitches: [67, 69, 71, 67, 72, 71, 69, 67, 66, 67] },
  { id: 'f_maj_1', name: 'F Major Fux', mode: 'major', root: 5, pitches: [65, 67, 69, 65, 62, 64, 65, 72, 69, 67, 65] },
  { id: 'bb_maj_1', name: 'Bb Major', mode: 'major', root: 10, pitches: [58, 62, 60, 63, 65, 67, 63, 62, 60, 58] },
  { id: 'd_min_fux', name: 'D Melodic Minor (Fux CF)', mode: 'melodic_minor', root: 2, pitches: [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62] },
  { id: 'a_min_1', name: 'A Melodic Minor', mode: 'melodic_minor', root: 9, pitches: [57, 60, 59, 60, 62, 64, 60, 62, 59, 57] },
  { id: 'e_min_1', name: 'E Melodic Minor', mode: 'melodic_minor', root: 4, pitches: [64, 67, 66, 64, 71, 69, 67, 66, 63, 64] },
  { id: 'g_min_1', name: 'G Melodic Minor', mode: 'melodic_minor', root: 7, pitches: [67, 70, 69, 67, 74, 72, 70, 69, 67] },
  { id: 'c_min_1', name: 'C Melodic Minor', mode: 'melodic_minor', root: 0, pitches: [60, 63, 62, 60, 67, 65, 63, 62, 60] },
  { id: 'd_dor_fux', name: 'D Dorian (Fux)', mode: 'dorian', root: 2, pitches: [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62] },
  { id: 'e_phr_fux', name: 'E Phrygian (Fux)', mode: 'phrygian', root: 4, pitches: [64, 60, 62, 60, 57, 69, 67, 64, 65, 64] },
  { id: 'f_lyd_1', name: 'F Lydian', mode: 'lydian', root: 5, pitches: [65, 67, 69, 67, 72, 69, 67, 64, 65] },
  { id: 'g_mix_fux', name: 'G Mixolydian (Fux)', mode: 'mixolydian', root: 7, pitches: [55, 60, 59, 55, 60, 64, 62, 67, 64, 60, 57, 55] },
  { id: 'a_aeo_fux', name: 'A Aeolian (Fux)', mode: 'aeolian', root: 9, pitches: [57, 60, 59, 62, 60, 64, 65, 64, 62, 60, 59, 57] },
]);

export function parseMusicXMLCantus(xmlString) {
  const cleaned = (xmlString || '').replace(/<!--[\s\S]*?-->/g, '');
  // Extract only the FIRST <part> so multi-part XML files take the top/first part cleanly
  const partMatch = cleaned.match(/<part\b[^>]*>([\s\S]*?)<\/part>/);
  const targetXml = partMatch ? partMatch[1] : cleaned;

  const pitches = [];
  const measureRegex = /<measure\b[^>]*>([\s\S]*?)<\/measure>/g;
  let mMatch;
  const pcMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  while ((mMatch = measureRegex.exec(targetXml)) !== null) {
    const mContent = mMatch[1];
    const noteRegex = /<note\b[^>]*>([\s\S]*?)<\/note>/g;
    let nMatch;
    while ((nMatch = noteRegex.exec(mContent)) !== null) {
      const nContent = nMatch[1];
      if (nContent.includes('<chord') || nContent.includes('<rest')) continue;
      if (/<tie\b[^>]*type=["']stop["']/.test(nContent) && !/<tie\b[^>]*type=["']start["']/.test(nContent)) continue;
      const stepMatch = nContent.match(/<step>([A-G])<\/step>/);
      const octMatch = nContent.match(/<octave>(\d+)<\/octave>/);
      const alterMatch = nContent.match(/<alter>([-+]?\d+)<\/alter>/);
      if (stepMatch && octMatch) {
        const step = pcMap[stepMatch[1]];
        const oct = parseInt(octMatch[1], 10);
        const alter = alterMatch ? parseInt(alterMatch[1], 10) : 0;
        pitches.push((oct + 1) * 12 + step + alter);
        break; // 1 CF note per measure
      }
    }
  }

  if (pitches.length < 3) {
    throw new Error('Zu wenige Noten in MusicXML gefunden (mindestens 3 Takte für Cantus Firmus erforderlich).');
  }
  return pitches;
}

const MELODY_DURATIONS = { W: 8, 'H.': 6, H: 4, 'Q.': 3, Q: 2, E: 1 };
const MELODY_PITCH_CLASSES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

/** Reads 4/4 or 3/4 bars of pitch:duration tokens. R is a rest, ~ ties to the next token. */
export function parseTextMelody(rawText, { draft = false, meter = '4/4' } = {}) {
  const rawBars = (rawText ?? '').trim().replace(/^\||\|$/g, '').split('|');
  let effectiveMeter = resolveMeter(meter).id;
  if (rawBars.length > 0 && /^(?:M:)?(4\/4|3\/4)$/i.test(rawBars[0].trim())) {
    effectiveMeter = rawBars.shift().trim().replace(/^M:/i, '');
  }
  const barEighths = barStepsFor(effectiveMeter, 2);
  const bars = rawBars;
  let pickupSteps = 0;
  const shortEnd = /\s*\[end\]\s*$/i.test(bars.at(-1));
  if (shortEnd) bars[bars.length - 1] = bars.at(-1).replace(/\s*\[end\]\s*$/i,'');
  let finalSteps = 0;
  const spans = [];
  for (const [measure, bar] of bars.entries()) {
    let offset = 0;
    const tokens = bar.trim().split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const match = /^(R|([A-H])(##|bb|#|b)?(-?\d+)):(W|H\.|H|Q\.|Q|E)(~)?$/i.exec(token);
      if (!match) throw new Error(`Takt ${measure + 1}: „${token}“ ist ungültig. Beispiel: C4:Q. D4:E E4:H.`);
      const [, name, letter, accidental = '', octave, rhythm, tieStart] = match;
      const durationSteps = MELODY_DURATIONS[rhythm.toUpperCase()];
      const startStep = measure * barEighths + offset;
      offset += durationSteps;
      if (name.toUpperCase() === 'R') {
        if (tieStart) throw new Error('Eine Pause kann nicht übergebunden werden.');
        continue;
      }
      const alter = accidental.startsWith('#') ? accidental.length : -accidental.length;
      const pitch = (Number(octave) + 1) * 12 + MELODY_PITCH_CLASSES[letter.toUpperCase()] + alter;
      spans.push({ pitch, startStep, durationSteps, tieStart: Boolean(tieStart) });
    }
    if (!measure && bars.length > 1 && offset && offset < barEighths) {
      pickupSteps = offset;
      for (const span of spans) span.startStep += barEighths - offset;
    } else if (shortEnd && measure === bars.length - 1 && offset && offset < barEighths) {
      finalSteps = offset;
    } else if (offset > barEighths || (!draft && offset !== barEighths)) {
      const barDesc = effectiveMeter === '3/4' ? 'drei Viertel' : 'vier Viertel';
      throw new Error(`Takt ${measure + 1}: Noten und Pausen müssen zusammen ${barDesc} füllen.`);
    }
  }
  return normalizeFixedMelody({ measures: bars.length, stepsPerQuarter: 2, meter: effectiveMeter, pickupSteps, finalSteps, notes: mergeMelodyTies(spans, true) },
    draft ? { minMeasures: 1, allowEmpty: true } : undefined);
}

/** Imports the first monophonic part of a 4/4 or 3/4 MusicXML score at its original rhythm. */
export function parseMusicXMLMelody(xmlString, { draft = false } = {}) {
  const clean = (xmlString ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const part = clean.match(/<part(?:\s[^>]*)?>([\s\S]*?)<\/part>/)?.[1];
  if (!part) throw new Error('Kein MusicXML-Part für die Vorgabemelodie gefunden.');
  const bars = [...part.matchAll(/<measure\b[^>]*>([\s\S]*?)<\/measure>/g)];
  const spans = [];
  let divisions = 1;
  let meterId = '4/4';
  let barEighths = barStepsFor(meterId, 2);
  let pickupSteps = 0, finalSteps = 0;
  for (const [measure, [, bar]] of bars.entries()) {
    const time = bar.match(/<time\b[^>]*>([\s\S]*?)<\/time>/)?.[1];
    if (time) {
      const beats = Number(time.match(/<beats>\s*(\d+)\s*<\/beats>/)?.[1]);
      const beatType = Number(time.match(/<beat-type>\s*(\d+)\s*<\/beat-type>/)?.[1]);
      const candidate = `${beats}/${beatType}`;
      if (candidate !== '4/4' && candidate !== '3/4') {
        throw new Error('Die Vorgabemelodie muss im 4/4- oder 3/4-Takt stehen.');
      }
      meterId = candidate;
      barEighths = barStepsFor(meterId, 2);
    }
    if (/<(?:backup|chord|grace)\b/.test(bar)) {
      throw new Error('Der erste MusicXML-Part muss einstimmig sein und darf keine Vorschlagsnoten enthalten.');
    }
    let offset = 0;
    const inBar = [];
    for (const [, kind, contents] of bar.matchAll(/<(divisions|note|forward)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) {
      if (kind === 'divisions') {
        divisions = Number(contents);
        if (!Number.isSafeInteger(divisions) || divisions < 1) throw new Error('Ungültige MusicXML-Auflösung.');
        continue;
      }
      const durationSteps = 2 * Number(contents.match(/<duration>\s*(\d+)\s*<\/duration>/)?.[1]) / divisions;
      if (!Number.isInteger(durationSteps) || durationSteps < 1 || offset + durationSteps > barEighths) {
        throw new Error(`Takt ${measure + 1}: Das Zeitraster der Vorgabemelodie reicht bis zu Achteln im ${meterId}-Takt.`);
      }
      if (kind === 'note' && !/<rest\b/.test(contents)) {
        const letter = contents.match(/<step>\s*([A-G])\s*<\/step>/)?.[1];
        const octave = Number(contents.match(/<octave>\s*(-?\d+)\s*<\/octave>/)?.[1]);
        const alter = Number(contents.match(/<alter>\s*([^<]+)\s*<\/alter>/)?.[1] ?? 0);
        const pitch = (octave + 1) * 12 + MELODY_PITCH_CLASSES[letter] + alter;
        inBar.push({ pitch, startStep: offset, durationSteps,
          tieStart: /<(?:tie|tied)\b[^>]*\btype=["']start["']/.test(contents),
          tieStop: /<(?:tie|tied)\b[^>]*\btype=["']stop["']/.test(contents) });
      }
      offset += durationSteps;
    }
    const pickup = measure === 0 && offset > 0 ? barEighths - offset : 0;
    if (pickup) pickupSteps = offset;
    if (measure && measure === bars.length - 1 && offset < barEighths) finalSteps = offset;
    for (const span of inBar) spans.push({ ...span, startStep: span.startStep + measure * barEighths + pickup });
  }
  return normalizeFixedMelody({ measures: bars.length, stepsPerQuarter: 2, meter: meterId, pickupSteps, finalSteps, notes: mergeMelodyTies(spans) },
    draft ? { minMeasures: 1, allowEmpty: true } : undefined);
}

function mergeMelodyTies(spans, inferStops = false) {
  const notes = [];
  let held = false;
  for (const { pitch, startStep, durationSteps, tieStart, tieStop } of spans) {
    if (held || tieStop) {
      const prior = notes.at(-1);
      if (!held || (!inferStops && !tieStop) || prior.pitch !== pitch || prior.startStep + prior.durationSteps !== startStep) {
        throw new Error('Eine Überbindung benötigt direkt anschließende Töne gleicher Höhe.');
      }
      prior.durationSteps += durationSteps;
    } else {
      notes.push({ pitch, startStep, durationSteps });
    }
    held = tieStart;
  }
  if (held) throw new Error('Am Ende der Vorgabemelodie ist eine Überbindung offen.');
  return notes;
}

export function parseTextCantus(rawText, { minNotes = 3 } = {}) {
  const text = (rawText || '').trim();
  if (!text) throw new Error('Eingabetext ist leer.');
  if (text.includes('<score-partwise') || text.includes('<measure')) {
    return parseMusicXMLCantus(text);
  }

  // Support German H/B notation ONLY if H is present; otherwise standard international A-G (#/b)
  const hasGermanH = /\b[Hh]\b/.test(text);
  const tokenRegex = hasGermanH
    ? /\b([A-Ha-h])(is|es|s|##|bb|[#b])?(-?\d+)?\b/g
    : /([A-Ga-g])(##|bb|[#b])?(-?\d+)?/g;

  const pcMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
  const pitches = [];
  let prevPitch = null;
  let m;

  while ((m = tokenRegex.exec(text)) !== null) {
    const rawLetter = m[1].toUpperCase();
    const acc = (m[2] || '').toLowerCase();
    const octStr = m[3];

    let pc = pcMap[rawLetter];
    if (hasGermanH && rawLetter === 'B' && acc === '') {
      pc = 10; // German 'B' = Bb
    } else if (acc === '#' || acc === 'is') {
      pc += 1;
    } else if (acc === 'b' || acc === 'es' || acc === 's') {
      pc -= 1;
    } else if (acc === '##' || acc === 'bb') {
      pc += acc === '##' ? 2 : -2;
    }

    let midi;
    if (octStr != null) {
      midi = (parseInt(octStr, 10) + 1) * 12 + pc;
    } else {
      const candidates = [];
      for (let oct = 2; oct <= 6; oct++) {
        candidates.push((oct + 1) * 12 + pc);
      }
      const ref = prevPitch ?? 62;
      candidates.sort((a, b) => Math.abs(a - ref) - Math.abs(b - ref));
      midi = candidates[0];
    }
    if (!Number.isInteger(midi) || midi < 0 || midi > 127) {
      throw new Error('Die Tonhöhen müssen im MIDI-Bereich liegen.');
    }
    pitches.push(midi);
    prevPitch = midi;
  }

  if (pitches.length < minNotes) {
    throw new Error('Konnte keinen gültigen Cantus Firmus lesen (Beispiel: D4 F4 E4 D4 G4 F4 A4 G4 F4 E4 D4).');
  }
  return pitches;
}

export function parseABCCantus(abcString) {
  const lines = (abcString || '').split('\n');
  let body = '';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^[A-Za-z]:/.test(trimmed) || trimmed.startsWith('%')) continue;
    body += line.split('%')[0] + ' ';
  }

  const baseMap = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const pitches = [];
  const regex = /([\^_=]*)([A-Ga-g])([,']*)/g;
  let m;
  while ((m = regex.exec(body)) !== null) {
    const acc = m[1] || '';
    const letter = m[2];
    const octMod = m[3] || '';
    let midi = 60 + baseMap[letter.toLowerCase()];
    if (letter === letter.toLowerCase()) midi += 12;
    for (const ch of octMod) {
      if (ch === ',') midi -= 12;
      if (ch === "'") midi += 12;
    }
    for (const ch of acc) {
      if (ch === '^') midi += 1;
      if (ch === '_') midi -= 1;
    }
    pitches.push(midi);
  }
  if (pitches.length < 3) {
    throw new Error('Zu wenige Noten im ABC-Format gefunden.');
  }
  return pitches;
}

/**
 * Pure-JS Standard MIDI File (.mid) parser — no CDN dependency needed!
 */
export function parseMidiBufferCantus(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let pos = 0;

  const readStr = (len) => {
    let s = '';
    for (let i = 0; i < len && pos < bytes.length; i++) s += String.fromCharCode(bytes[pos++]);
    return s;
  };
  const readU32 = () => ((bytes[pos++] << 24) | (bytes[pos++] << 16) | (bytes[pos++] << 8) | bytes[pos++]) >>> 0;
  const readU16 = () => (bytes[pos++] << 8) | bytes[pos++];
  const readVarLen = () => {
    let val = 0;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      val = (val << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return val;
  };

  if (readStr(4) !== 'MThd') throw new Error('Ungültige MIDI-Datei (MThd fehlt).');
  const hdrLen = readU32();
  const format = readU16();
  const nTracks = readU16();
  const division = readU16();
  pos = 8 + hdrLen;
  void format;
  void division;

  for (let t = 0; t < nTracks && pos < bytes.length; t++) {
    const chunkId = readStr(4);
    const chunkLen = readU32();
    const trackEnd = pos + chunkLen;
    if (chunkId !== 'MTrk') {
      pos = trackEnd;
      continue;
    }

    const noteOns = [];
    let tick = 0;
    let runningStatus = 0;

    while (pos < trackEnd) {
      tick += readVarLen();
      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) runningStatus = status;
      }

      const type = status & 0xf0;
      if (type === 0x90) {
        const pitch = bytes[pos++];
        const vel = bytes[pos++];
        if (vel > 0) noteOns.push({ tick, pitch });
      } else if (type === 0x80 || type === 0xa0 || type === 0xb0 || type === 0xe0) {
        pos += 2;
      } else if (type === 0xc0 || type === 0xd0) {
        pos += 1;
      } else if (status === 0xff) {
        pos++; // meta type
        const len = readVarLen();
        pos += len;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen();
        pos += len;
      } else {
        break;
      }
    }

    pos = trackEnd;
    if (noteOns.length >= 3) {
      noteOns.sort((a, b) => a.tick - b.tick);
      return noteOns.map(n => n.pitch);
    }
  }

  throw new Error('Keine gültige Melodiespur in der MIDI-Datei gefunden.');
}
