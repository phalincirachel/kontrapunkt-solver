/**
 * An independent referee for points of imitation. It knows nothing of the program and reads nothing but the notes
 * { pitch, startStep, durationSteps } of every voice, from the highest to the lowest. What it asks for is what the sources
 * show: in 148 imitative openings by Josquin the voices take up the subject note for note in its own values, at the unison,
 * octave, fifth or fourth, on the same beat of the bar, and enter in consonance with everything that sounds.
 */
const LETTER = { major: [0, 2, 4, 5, 7, 9, 11] };
/** The place of a tone on the staff, for a scale given by its seven pitch classes from C upwards; raised tones belong to the tone below. */
function placeOf(pitch, scale) {
  for (let down = 0; down < 3; down++) { const i = scale.indexOf((pitch - down) % 12); if (i >= 0) return 7 * Math.floor((pitch - down) / 12) + i; }
  return NaN;
}
const endOf = note => note.startStep + note.durationSteps;

/**
 * Everything that is wrong, in words; an empty list when it is a real imitation throughout. `quarter`, `bar`: steps.
 * `scale`: the seven pitch classes of the key, ascending from C. `along`: the places of voices that sing along in a species of
 * their own; they need not imitate, and their dissonances are judged elsewhere, but one of them may be the bass.
 */
export function faultsOf({ voices, subject, scale = LETTER.major, quarter = 2, bar = 8, along = [] }) {
  const wrong = [], half = 2 * quarter, tell = (t, text) => wrong.push(`Takt ${Math.floor(t / bar) + 1}, Schlag ${1 + (t % bar) / quarter}: ${text}`);
  const names = voices.map((_, i) => `Stimme ${i + 1}`), at = (v, t) => voices[v].find(note => note.startStep <= t && endOf(note) > t);
  const begins = voices.map((notes, v) => along.includes(v) ? Infinity : notes[0].startStep), lead = begins.indexOf(Math.min(...begins)), home = subject.map(({ pitch }) => placeOf(pitch, scale));

  // Every voice sings the subject from its first note on, each interval and each value as it stands; only its last note may be held on.
  voices.forEach((notes, v) => {
    if (along.includes(v)) return;
    const first = placeOf(notes[0].pitch, scale), degree = (((first - home[0]) % 7) + 7) % 7;
    subject.forEach((note, i) => {
      const mine = notes[i], isLast = i === subject.length - 1;
      if (!mine) return tell(begins[v], `${names[v]} singt nur ${notes.length} Töne`);
      if (placeOf(mine.pitch, scale) - first !== home[i] - home[0]) tell(mine.startStep, `${names[v]}: Ton ${i + 1} des Soggettos stimmt nicht`);
      if (mine.startStep - begins[v] !== note.startStep - subject[0].startStep || (isLast ? mine.durationSteps < note.durationSteps : mine.durationSteps !== note.durationSteps)) tell(mine.startStep, `${names[v]}: Notenwert ${i + 1} des Soggettos stimmt nicht`);
    });
    if (![0, 3, 4].includes(degree)) tell(begins[v], `${names[v]} setzt weder auf Einklang, Oktave, Quinte noch Quarte ein`);
    if ((begins[v] - begins[lead]) % bar) tell(begins[v], `${names[v]} setzt auf einer anderen Zählzeit ein`);
    notes.forEach((note, i) => { if (i && endOf(notes[i - 1]) !== note.startStep) tell(note.startStep, `${names[v]}: Lücke`); });
  });
  const own = begins.filter(t => t < Infinity);
  if (new Set(own).size < own.length) wrong.push('Zwei Stimmen setzen zugleich ein');

  // What sounds together: above the lowest voice the fourth and the tritone are dissonances too.
  const end = Math.max(...voices.map(notes => endOf(notes.at(-1))));
  for (let t = 0; t < end; t++) {
    const sounding = voices.map((_, v) => v).filter(v => at(v, t)), low = Math.min(...sounding.map(v => at(v, t).pitch));
    // Where two voices share the lowest tone, the one that holds it is the bass and the other one only doubles it.
    const bass = sounding.filter(v => at(v, t).pitch === low).sort((a, b) => at(a, t).startStep - at(b, t).startStep)[0];
    for (const u of sounding) for (const l of sounding) {
      if (l <= u || along.includes(u) || along.includes(l)) continue;
      const a = at(u, t), b = at(l, t), newA = a.startStep === t, newB = b.startStep === t;
      if (!newA && !newB) continue;
      const semi = Math.abs(a.pitch - b.pitch) % 12, onBass = u === bass || l === bass, clashes = [1, 2, 10, 11].includes(semi) || (onBass && (semi === 5 || semi === 6)), pair = `${names[u]} gegen ${names[l]}`;
      if (clashes) {
        if (begins[u] === t || begins[l] === t) tell(t, `${pair}: Einsatz auf einer Dissonanz`);
        else if (newA && newB) tell(t, `${pair}: Dissonanz zugleich angeschlagen`);
        else {
          const [v, moving, held, w] = newA ? [u, a, b, l] : [l, b, a, u], line = voices[v], i = line.indexOf(moving), isStep = (x, y) => x && y && x.pitch !== y.pitch && Math.abs(x.pitch - y.pitch) <= 2;
          const passes = t % half !== 0 && moving.durationSteps <= quarter && isStep(line[i - 1], moving) && isStep(moving, line[i + 1]);
          const next = voices[w][voices[w].indexOf(held) + 1], resolves = t % half === 0 && endOf(held) - t <= half && t - held.startStep >= endOf(held) - t && next && next.pitch < held.pitch && isStep(held, next);
          if (!passes && !resolves) tell(t, `${pair}: Dissonanz ohne Durchgang und ohne Vorhalt`);
          // Nobody but the bass already sings the tone into which it resolves, and the leading tone not even the bass.
          else if (!passes) for (const x of sounding) if (x !== w && at(x, t).pitch % 12 === next.pitch % 12 && (x !== bass || held.pitch - next.pitch === 1)) tell(t, `${names[x]} singt schon den Auflösungston von ${names[w]}`);
        }
      }
      // Parallel fifths and octaves from one moment to the next
      const before = t && [at(u, t - 1), at(l, t - 1)];
      if (before && before[0] && before[1] && newA && newB && before[0].pitch !== a.pitch && before[1].pitch !== b.pitch && (semi === 0 || semi === 7) && Math.abs(before[0].pitch - before[1].pitch) % 12 === semi && (before[0].pitch > a.pitch) === (before[1].pitch > b.pitch)) tell(t, `${pair}: ${semi ? 'Quinten' : 'Oktaven'}parallele`);
    }
  }
  return wrong;
}
