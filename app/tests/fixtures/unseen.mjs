/**
 * Melodies the program has never been tuned on. The example melodies of the interface show whether it works, these
 * show whether that carries over: cantus firmi in the manner of the classic textbooks, random ones that keep the
 * rules for a cantus, and well-known songs in the style of the examples. Do not tune anything to a single one of them.
 */

export const generator = seed => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const notes = text => text.split(' ').map(name => {
  const [, letter, sign, octave] = name.match(/^([A-G])([#b]?)(\d)$/);
  return 12 * (Number(octave) + 1) + LETTERS[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0);
});

export const TEXTBOOK_CANTUS = [
  { id: 'f_lydisch', mode: 'lydian', pitches: notes('F4 G4 A4 F4 D4 E4 F4 C5 A4 F4 G4 F4') },
  { id: 'g_mixolydisch', mode: 'mixolydian', pitches: notes('G4 C5 B4 G4 C5 E5 D5 G5 E5 C5 D5 B4 A4 G4') },
  { id: 'a_aeolisch', mode: 'aeolian', pitches: notes('A3 C4 B3 D4 C4 E4 F4 E4 D4 C4 B3 A3') },
  { id: 'a_moll', mode: 'melodic_minor', pitches: notes('A3 C4 B3 D4 C4 E4 F4 E4 D4 C4 B3 A3') },
  { id: 'c_ionisch', mode: 'major', pitches: notes('C4 E4 F4 G4 E4 A4 G4 E4 F4 E4 D4 C4') },
  { id: 'd_dorisch_kurz', mode: 'dorian', pitches: notes('D4 A4 G4 F4 E4 D4 F4 E4 D4') },
  { id: 'd_dorisch_unten', mode: 'dorian', pitches: notes('D4 F4 G4 A4 G4 D4 F4 E4 C4 D4') },
  { id: 'c_dur_tief', mode: 'major', pitches: notes('C4 D4 F4 E4 A4 G4 F4 E4 D4 C4') },
  { id: 'c_dur_hoch', mode: 'major', pitches: notes('C5 B4 C5 G4 A4 C5 B4 D5 E5 D5 C5') },
  { id: 'g_moll', mode: 'melodic_minor', pitches: notes('G4 Bb4 A4 G4 C5 Bb4 D5 C5 Bb4 A4 G4') },
  { id: 'e_phrygisch', mode: 'phrygian', pitches: notes('E4 F4 G4 C4 D4 E4 A4 G4 F4 E4') },
  { id: 'g_dur', mode: 'major', pitches: notes('G4 A4 B4 G4 E4 F#4 G4 D5 B4 A4 G4') },
  { id: 'e_moll', mode: 'melodic_minor', pitches: notes('E4 G4 F#4 B4 A4 G4 E4 A4 G4 F#4 E4') },
  { id: 'b_dur', mode: 'major', pitches: notes('Bb3 C4 D4 F4 Eb4 G4 F4 D4 Eb4 D4 C4 Bb3') },
];

/** Songs and chorales in the public domain. */
export const UNSEEN_SONGS = [
  { id: 'freude_schoener_goetterfunken', meter: '4/4', mode: 'major', tonic: 5,
    text: 'A4:Q A4:Q Bb4:Q C5:Q | C5:Q Bb4:Q A4:Q G4:Q | F4:Q F4:Q G4:Q A4:Q | A4:Q. G4:E G4:H | A4:Q A4:Q Bb4:Q C5:Q | C5:Q Bb4:Q A4:Q G4:Q | F4:Q F4:Q G4:Q A4:Q | G4:Q. F4:E F4:H' },
  { id: 'old_hundredth', meter: '4/4', mode: 'major', tonic: 7,
    text: 'G4:Q | G4:Q F#4:Q E4:Q D4:Q | G4:Q A4:Q B4:Q B4:Q | B4:Q B4:Q A4:Q G4:Q | C5:Q B4:Q A4:Q G4:Q | A4:Q B4:Q A4:Q G4:Q | E4:Q F#4:Q G4:Q D5:Q | B4:Q G4:Q A4:Q C5:Q | B4:Q A4:Q G4:H' },
  { id: 'o_haupt_voll_blut', meter: '4/4', mode: 'melodic_minor', tonic: 9,
    text: 'E4:Q | A4:Q G4:Q F4:Q E4:Q | D4:H E4:Q B4:Q | C5:Q C5:Q B4:Q B4:Q | A4:H. E4:Q | A4:Q G4:Q F4:Q E4:Q | D4:H E4:Q B4:Q | C5:Q C5:Q B4:Q B4:Q | A4:H. [end]' },
  { id: 'god_rest_ye_merry', meter: '4/4', mode: 'aeolian', tonic: 4,
    text: 'E4:Q | E4:Q B4:Q B4:Q A4:Q | G4:Q F#4:Q E4:Q D4:Q | E4:Q F#4:Q G4:Q A4:Q | B4:H. E4:Q | E4:Q B4:Q B4:Q A4:Q | G4:Q F#4:Q E4:Q D4:Q | E4:Q F#4:Q G4:Q A4:Q | B4:H. B4:Q | C5:Q A4:Q B4:Q C5:Q | D5:Q E5:Q B4:Q A4:Q | G4:Q E4:Q F#4:Q G4:Q | A4:H G4:Q A4:Q | B4:H C5:Q B4:Q | B4:Q A4:Q G4:Q F#4:Q | E4:H G4:E F#4:E E4:Q | A4:H G4:Q A4:Q | B4:Q C5:Q D5:Q E5:Q | B4:Q A4:Q G4:Q F#4:Q | E4:H. [end]' },
  { id: 'herbei_o_ihr_glaeubigen', meter: '4/4', mode: 'major', tonic: 7,
    text: 'G4:Q | G4:H D4:Q G4:Q | A4:H D4:H | B4:Q A4:Q B4:Q C5:Q | B4:H A4:Q G4:Q | G4:H F#4:Q E4:Q | F#4:Q G4:Q A4:Q B4:Q | F#4:H E4:Q. D4:E | D4:W | D5:H C5:Q B4:Q | C5:H B4:H | A4:Q B4:Q G4:Q A4:Q | F#4:Q. E4:E D4:Q G4:Q | G4:Q F#4:Q G4:Q A4:Q | G4:H D4:Q B4:Q | B4:Q A4:Q B4:Q C5:Q | B4:H A4:Q B4:Q | C5:Q B4:Q A4:Q G4:Q | F#4:H G4:Q C5:Q | B4:H A4:Q. G4:E | G4:H. [end]' },
  { id: 'joy_to_the_world', meter: '4/4', mode: 'major', tonic: 2,
    text: 'D5:H C#5:Q. B4:E | A4:H. G4:Q | F#4:H E4:H | D4:H. A4:Q | B4:H. B4:Q | C#5:H. C#5:Q | D5:H. D5:Q | D5:Q C#5:Q B4:Q A4:Q | A4:Q. G4:E F#4:Q D5:Q | D5:Q C#5:Q B4:Q A4:Q | A4:Q. G4:E F#4:Q F#4:Q | F#4:Q F#4:Q F#4:Q F#4:E G4:E | A4:H. G4:E F#4:E | E4:Q E4:Q E4:Q E4:E F#4:E | G4:H. F#4:E E4:E | D4:Q D5:H B4:Q | A4:Q. G4:E F#4:Q G4:Q | F#4:H E4:H | D4:W' },
  { id: 'the_first_noel', meter: '3/4', mode: 'major', tonic: 0,
    text: '3/4 | E4:E D4:E | C4:Q. D4:E E4:E F4:E | G4:H A4:E B4:E | C5:Q B4:Q A4:Q | G4:H A4:E B4:E | C5:Q B4:Q A4:Q | G4:Q A4:Q B4:Q | C5:Q G4:Q F4:Q | E4:H E4:E D4:E | C4:Q. D4:E E4:E F4:E | G4:H C5:E B4:E | A4:H A4:Q | G4:H. | C5:Q B4:Q A4:Q | G4:Q A4:Q B4:Q | C5:Q G4:Q F4:Q | E4:H. [end]' },
  { id: 'greensleeves', meter: '3/4', mode: 'melodic_minor', tonic: 9,
    text: '3/4 | A4:Q | C5:H D5:Q | E5:Q. F#5:E E5:Q | D5:H B4:Q | G4:Q. A4:E B4:Q | C5:H A4:Q | A4:Q. G#4:E A4:Q | B4:H G#4:Q | E4:H A4:Q | C5:H D5:Q | E5:Q. F#5:E E5:Q | D5:H B4:Q | G4:Q. A4:E B4:Q | C5:Q. B4:E A4:Q | G#4:Q. F#4:E G#4:Q | A4:H.' },
  { id: 'au_clair_de_la_lune', meter: '4/4', mode: 'major', tonic: 5,
    text: 'F4:Q F4:Q F4:Q G4:Q | A4:H G4:H | F4:Q A4:Q G4:Q G4:Q | F4:W | F4:Q F4:Q F4:Q G4:Q | A4:H G4:H | F4:Q A4:Q G4:Q G4:Q | F4:W | G4:Q G4:Q G4:Q G4:Q | D4:H D4:H | G4:Q F4:Q E4:Q D4:Q | C4:W | F4:Q F4:Q F4:Q G4:Q | A4:H G4:H | F4:Q A4:Q G4:Q G4:Q | F4:W' },
];

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], melodic_minor: [0, 2, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
};
const TONICS = { major: [0, 5, 7, 2, 10], melodic_minor: [2, 9, 7, 4], aeolian: [9, 2, 4], dorian: [2, 7, 9], phrygian: [4, 9, 11], lydian: [5, 0, 10], mixolydian: [7, 0, 2] };
// Steps are common, leaps the rarer the wider they are.
const INTERVALS = [[1, 10], [2, 4], [3, 2], [4, 1.2], [5, 0.3], [7, 0.3]];

/** A random cantus: mostly steps, few leaps that are turned back, a single highest note, the tonic reached by step. */
export function randomCantus(random) {
  const pick = list => list[Math.floor(random() * list.length)], degree = d => ((d % 7) + 7) % 7;
  for (let attempt = 0; attempt < 5000; attempt++) {
    const mode = pick(Object.keys(SCALES)), scale = SCALES[mode], tonic = pick(TONICS[mode]), length = 8 + Math.floor(random() * 7);
    const at = d => tonic + 60 - (tonic > 7 ? 12 : 0) + 12 * Math.floor(d / 7) + scale[degree(d)];
    const line = [0], beforeLast = random() < 0.85 ? 1 : -1;
    let leaps = 0;
    while (line.length < length - 2) {
      const here = line.at(-1), last = here - (line.at(-2) ?? here), options = [];
      for (const [size, weight] of INTERVALS) for (const direction of [1, -1]) {
        const next = here + direction * size, sameWay = Math.sign(last) === direction;
        if (size >= 5 && direction < 0 || next < -3 || next > 9) continue;
        if (size > 1 && (leaps >= 4 || Math.abs(last) > 1 && sameWay) || Math.abs(last) >= 3 && (sameWay || size > 2)) continue;
        if (Math.abs(at(next) - at(here)) !== 6) options.push([next, weight]);
      }
      if (!options.length) break;
      let rest = random() * options.reduce((sum, [, weight]) => sum + weight, 0);
      const [next] = options.find(([, weight]) => (rest -= weight) <= 0) ?? options[0];
      if (Math.abs(next - here) > 1) leaps++;
      line.push(next);
    }
    if (line.length < length - 2) continue;
    line.push(beforeLast, 0);
    const n = line.length, approach = line[n - 3];
    if (approach === beforeLast || Math.abs(approach - beforeLast) > 4 || (approach === 0 && beforeLast === 1 && line[n - 4] === 1)) continue;
    const pitches = line.map(at);
    if (mode === 'melodic_minor') {
      // §33: the sixth and seventh degree are raised on the way up to the tonic.
      for (let i = n - 2; i >= 0; i--) {
        if (degree(line[i]) === 6 && line[i + 1] === line[i] + 1) pitches[i]++;
        else if (degree(line[i]) === 5 && line[i + 1] === line[i] + 1 && pitches[i + 1] - pitches[i] === 3) pitches[i]++;
      }
    }
    if (isPlausibleCantus(line, pitches, mode, tonic)) return { mode, tonic: tonic % 12, pitches };
  }
  throw new Error('no random cantus found');
}

function isPlausibleCantus(line, pitches, mode, tonic) {
  const highest = Math.max(...pitches), compass = highest - Math.min(...pitches);
  if (new Set(pitches).size < 5 || compass < 7 || compass > 16 || pitches.filter(pitch => pitch === highest).length > 1) return false;
  return pitches.every((pitch, i) => {
    if (!i) return true;
    const size = Math.abs(pitch - pitches[i - 1]);
    if ([0, 6, 10, 11].includes(size) || size > 12) return false;
    if (Math.abs(line[i] - line[i - 1]) === 1 && size > 2) return false; // an augmented second
    if (i > 2 && line[i] === line[i - 2] && line[i - 1] === line[i - 3]) return false; // §32A: the same two notes at once again
    if (i > 4 && new Set(line.slice(i - 4, i + 1)).size < 3) return false;
    const raised6 = p => mode === 'melodic_minor' && (p - tonic - 9) % 12 === 0, natural7 = p => mode === 'melodic_minor' && (p - tonic - 10) % 12 === 0;
    return !(raised6(pitch) && natural7(pitches[i - 1])) && !(natural7(pitch) && raised6(pitches[i - 1]));
  });
}

/**
 * Two to five voices, written S M A T B: `c` the given line, 1–4 a species, `-` silent. The combinations are those the
 * textbooks know (§20): each of the quicker species once, or all voices in halves. `wild`: any species in any voice.
 */
export function randomEnsemble(random, { wild = false, voices = 0 } = {}) {
  const pick = list => list[Math.floor(random() * list.length)], count = voices || pick([2, 3, 3, 4, 4, 4, 5]);
  const kinds = { 2: ['1', '2', '3', '4'], 3: ['11', '12', '13', '14', '23', '24', '34', '22'], 4: ['111', '112', '113', '114', '123', '124', '134', '234', '222'],
    5: ['1112', '1113', '1114', '1123', '1124', '1134', '1234', '2222'] }[count];
  const layouts = { 2: ['01', '02', '04', '23', '24', '34', '03'], 3: ['024', '034', '023', '234'], 4: ['0234'], 5: ['01234'] }[count];
  const places = [...pick(layouts)].map(Number), given = pick(places), out = ['-', '-', '-', '-', '-'];
  const others = wild ? places.slice(1).map(() => pick(['1', '2', '3', '4', '5'])) : [...pick(kinds)];
  for (const place of places) out[place] = place === given ? 'c' : others.splice(Math.floor(random() * others.length), 1)[0];
  return out.join('');
}
