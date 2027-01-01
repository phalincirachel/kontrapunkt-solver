/**
 * The promise of the program: every example melody comes out in every ensemble without a red or yellow finding and in
 * the note values that were chosen. Judged like the interface does it.
 *
 * node tests/clean-matrix.mjs [group=cantus] [effort=standard] [jobs=6] [filter] [out.jsonl]
 *   cantus, songs         the example melodies in all ensembles of the interface
 *   imitation             like cantus, with the option "Imitation": as clean as without it. That a voice takes up the
 *                         melody is wanted but not promised; what the report claims must be there in the notes
 *   variety               the example cantus firmi in many other ensembles: two to five voices, the cantus in any of them,
 *                         one species or several
 *   unseen, unseen-songs  melodies the program was never tuned on (tests/fixtures/unseen.mjs), in ensembles of all kinds
 *   wild                  random cantus firmi, any species in any voice, species 5 included
 *
 * tests/fixtures/open-cases.json lists what is still open, with the number of warnings ("1 red, 2 yellow" for a song that
 * breaks a rule by itself, whatever is sung with it). That list may only get shorter: a case that is not on it, or has
 * more findings than stated there, fails. No cantus of the interface may ever be on it. Do not add a case to make a
 * change pass.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { diatonicPos } from '../src/theory/key.js';
import { ENSEMBLE_PRESETS } from '../src/ui/main.js';
import { adaptedVocalRanges, detectAutoPickup, draftFromPitches, makeMelodyInput, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { validatePiece } from '../src/validator/validator.js';
import { TEXTBOOK_CANTUS, UNSEEN_SONGS, generator, randomCantus, randomEnsemble } from './fixtures/unseen.mjs';
import { noteValues } from './note-values.mjs';

const ORDER = [0, 4, 1, 2, 3], LETTERS = { c: 'cantus', i: 'iso', '-': 'off' };
const rolesOf = text => Object.fromEntries([...text].map((letter, i) => [ORDER[i], LETTERS[letter] ?? 'sp' + letter]));
const shortName = roles => ORDER.map(id => ({ cantus: 'c', iso: 'i', off: '-' })[roles[id] ?? 'off'] ?? roles[id].slice(2)).join('');

/** Ensembles beyond those of the interface; `turned` puts the cantus into another of the voices that sing. */
const VARIETY = ['1---c', 'c---2', '3---c', 'c-4--', '--5-c', 'c-1-1', '2-1-c', 'c-2-2', '3-1-c', '4-1-c', 'c-3-2', '4-c-2', '5-1-c',
  'c-111', 'c-112', 'c-311', 'c-411', 'c-222', 'c-321', '4-2c1', 'c-341', 'c-115', 'c1111', 'c1211', 'c1131', 'c4111', 'c2222'];
function turned(ensemble, by) {
  const places = [...ensemble].flatMap((letter, i) => letter === '-' ? [] : [i]), letters = places.map(i => ensemble[i]), out = [...ensemble];
  places.forEach((place, i) => { out[place] = letters[(i + by) % letters.length]; });
  return out.join('');
}

function casesOf(group) {
  const everywhere = melodies => melodies.flatMap(melody => ENSEMBLE_PRESETS.map(({ roles }) => ({ ...melody, ensemble: shortName(roles) })));
  const example = preset => ({ id: preset.id, text: preset.text, pitches: preset.pitches, meter: preset.meter ?? '4/4', mode: preset.suggestedMode ?? 'auto',
    tonic: preset.suggestedTonic ?? 'auto', halfBars: preset.suggestedHarmonicRhythm === 'half-bars' });
  if (group === 'cantus') return everywhere(PRESET_CANTUS_FIRMI.map(example));
  if (group === 'imitation') return everywhere(PRESET_CANTUS_FIRMI.map(example)).map(task => ({ ...task, imitation: true }));
  if (group === 'variety') return PRESET_CANTUS_FIRMI.flatMap((preset, i) => VARIETY.map((ensemble, k) => ({ ...example(preset), ensemble: turned(ensemble, i + k) })));
  if (group === 'songs') return everywhere(PRESET_MELODIES.filter(preset => !preset.disabled).map(example));
  if (group === 'unseen-songs') return everywhere([...UNSEEN_SONGS.map(song => ({ ...song, halfBars: true })), ...PRESET_MELODIES.filter(preset => preset.disabled).map(example)]);
  const random = generator(group === 'wild' ? 2027 : 1725), wild = group === 'wild';
  const own = Array.from({ length: wild ? 40 : 26 }, (_, i) => ({ id: `zufall_${i + 1}`, ...randomCantus(random) }));
  const some = [...(wild ? [] : TEXTBOOK_CANTUS), ...own].map(cantus => ({ ...cantus, meter: '4/4', tonic: cantus.tonic ?? 'auto' }));
  return some.flatMap(cantus => Array.from({ length: wild ? 1 : 3 }, () => ({ ...cantus, ensemble: randomEnsemble(random, { wild }) })));
}

/** Whether the reported imitations can be heard: the same steps in the same proportions, later and in another voice. */
function falseEntries(piece, entries) {
  const phrase = (voice, step, count) => {
    const { notes } = piece.voices[voice], first = notes.findIndex(({ startStep }) => startStep === step), group = notes.slice(first, first + count);
    if (first < 0 || group.length < count) return null;
    return group.map((note, i) => [diatonicPos(note.pitch, piece.keyCtx) - diatonicPos(group[0].pitch, piece.keyCtx), (note.startStep - step) / group[0].durationSteps,
      note.durationSteps / group[0].durationSteps, i > 0 && group[i - 1].endStep !== note.startStep]).join(';');
  };
  return entries.filter(({ sourceVoice, sourceStep, voice, startStep, count }) => voice === sourceVoice || startStep <= sourceStep || count < 3
    || !phrase(voice, startStep, count) || phrase(voice, startStep, count) !== phrase(sourceVoice, sourceStep, count))
    .map(({ voice, startStep }) => `Stimme ${voice} Schritt ${startStep}: gemeldete Imitation ist keine`);
}

async function judge({ id, text, pitches, meter, mode, tonic, halfBars = false, ensemble, imitation }, effort) {
  const voiceRoles = rolesOf(ensemble), given = Number(Object.keys(voiceRoles).find(voice => voiceRoles[voice] === 'cantus')), started = performance.now();
  const draft = detectAutoPickup(text ? parseMelodyDraft(text) : draftFromPitches(pitches, meter)), vocalRanges = adaptedVocalRanges(draft.notes, given);
  const { piece, entryReport } = await solveCounterpoint({ ...makeMelodyInput(draft, halfBars), voiceRoles, ...(vocalRanges ? { vocalRanges } : {}), mode, tonic, effort, ...(imitation ? { imitation } : {}) });
  const { redCount: red, yellowCount: yellow, greenCount: green, violations } = validatePiece(piece, { dissonance: true }), { wrong, divided } = noteValues(piece), entries = entryReport?.entries ?? [];
  wrong.push(...falseEntries(piece, entries));
  return { id, ensemble, red, yellow, green, divided, wrong, ...(imitation ? { entries: entries.map(({ count }) => count) } : {}), seconds: Math.round((performance.now() - started) / 100) / 10,
    findings: violations.filter(({ severity }) => severity !== 'green').map(({ code, location }) => `${code} (${location})`) };
}

if (!isMainThread) {
  console.error = (...message) => { throw new Error(message.map(part => part?.stack ?? part).join(' ')); }; // no failure goes unnoticed
  parentPort.on('message', async task => parentPort.postMessage(await judge(task, workerData.effort).catch(error => ({ ...task, error: String(error.stack ?? error) }))));
} else {
  const [group = 'cantus', effort = 'standard', jobs = '6', filter = '', out] = process.argv.slice(2);
  const open = JSON.parse(readFileSync(new URL('./fixtures/open-cases.json', import.meta.url), 'utf8'))[group] ?? {};
  const allowed = known => typeof known === 'number' ? [0, known] : known.match(/\d+/g).map(Number);
  const todo = casesOf(group).filter(({ id, ensemble }) => `${id} ${ensemble}`.includes(filter)), total = todo.length, rows = [], bad = [], better = [];
  await Promise.all(Array.from({ length: Math.min(total, Number(jobs)) }, () => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { effort } });
    const next = () => { const task = todo.shift(); if (task) worker.postMessage(task); else { worker.terminate(); done(); } };
    worker.on('error', fail);
    worker.on('message', row => {
      const name = `${row.id} ${row.ensemble}`, [red, yellow] = allowed(open[name] ?? 0);
      rows.push(row);
      if (row.error || row.red > red || row.wrong.length || row.yellow > yellow) bad.push(name);
      else if (row.red < red || row.yellow < yellow) better.push(name);
      console.log(`${String(rows.length).padStart(3)}/${total} ${name.padEnd(42)}`, row.error ?? `rot ${row.red} gelb ${row.yellow} grün ${row.green} geteilt ${row.divided}${row.entries ? ` imitiert ${row.entries.join('+') || 0}` : ''} ${row.seconds}s ${[...row.wrong, ...row.findings].join(' | ')}`);
      next();
    });
    next();
  })));
  if (out) writeFileSync(out, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  console.log(`${group}: ${rows.filter(row => !row.error && !row.red && !row.yellow && !row.wrong.length).length}/${total} ohne Rot und Gelb in den gewählten Notenwerten`);
  if (group === 'imitation') console.log(`Imitation in ${rows.filter(row => row.entries?.length).length}/${total}, davon mit mindestens vier Tönen ${rows.filter(row => row.entries?.some(count => count > 3)).length}`);
  if (better.length) console.log('Besser als in open-cases.json vermerkt (bitte dort eintragen):', better.join(', '));
  if (bad.length) { console.error('FEHLER:', bad.join(', ')); process.exit(1); }
}
