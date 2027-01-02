/**
 * The promise of the program: every example melody comes out in every ensemble without a red or yellow finding and in
 * the note values that were chosen. Judged like the interface does it.
 *
 * node tests/clean-matrix.mjs [group=cantus] [effort=standard] [jobs=6] [filter] [out.jsonl]
 *   cantus, songs         the example melodies in all ensembles of the interface
 *   imitation             like cantus, with the option "Imitation": as clean as without it, and the melody is taken up. What
 *                         the report claims must be there in the notes. All voices shall do so; how often is counted
 *   soggetti              the example subjects in all ensembles of the interface and with florid voices, each with and
 *                         without imitation (the filter "+" or "ohne" picks one of both)
 *   imitation-songs       the same with the example melodies in mixed values, also with several florid voices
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
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES, PRESET_SOGGETTI } from '../src/io/parsers.js';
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
const FLORID = ['c-555', '5-55c', '5-c55', 'c---5', 'c-5-5'];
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
  if (group === 'soggetti') return PRESET_SOGGETTI.map(example).flatMap(melody => [...ENSEMBLE_PRESETS.map(({ roles }) => shortName(roles)), ...FLORID]
    .flatMap(ensemble => [{ ...melody, ensemble, note: '+' }, { ...melody, ensemble, note: 'ohne' }].map(task => ({ ...task, imitation: task.note === '+' }))));
  if (group === 'imitation-songs') return PRESET_MELODIES.filter(preset => !preset.disabled).map(example)
    .flatMap(melody => [...ENSEMBLE_PRESETS.map(({ roles }) => shortName(roles)), ...FLORID].map(ensemble => ({ ...melody, ensemble, imitation: true })));
  if (group === 'variety') return PRESET_CANTUS_FIRMI.flatMap((preset, i) => VARIETY.map((ensemble, k) => ({ ...example(preset), ensemble: turned(ensemble, i + k) })));
  if (group === 'songs') return everywhere(PRESET_MELODIES.filter(preset => !preset.disabled).map(example));
  if (group === 'unseen-songs') return everywhere([...UNSEEN_SONGS.map(song => ({ ...song, halfBars: true })), ...PRESET_MELODIES.filter(preset => preset.disabled).map(example)]);
  const random = generator(group === 'wild' ? 2027 : 1725), wild = group === 'wild';
  const own = Array.from({ length: wild ? 40 : 26 }, (_, i) => ({ id: `zufall_${i + 1}`, ...randomCantus(random) }));
  const some = [...(wild ? [] : TEXTBOOK_CANTUS), ...own].map(cantus => ({ ...cantus, meter: '4/4', tonic: cantus.tonic ?? 'auto' }));
  return some.flatMap(cantus => Array.from({ length: wild ? 1 : 3 }, () => ({ ...cantus, ensemble: randomEnsemble(random, { wild }) })));
}

/**
 * Whether the reported imitations can be heard: the steps of the given line, later and in another voice, as they stand, in
 * contrary motion, or with a fifth and a fourth exchanged near the beginning. The line itself must still be the one that
 * was asked for; where it sings on, it does so in whole bars.
 */
function falseEntries(piece, { entries, added = 0 }, pitches, melody) {
  const wrong = [], line = piece.activeVoiceIds.map(id => piece.voices[id]).find(({ role }) => role === 'cantus' || role === 'melody').notes, bar = piece.totalSteps / piece.measures;
  const tones = (notes, step, count) => { // repeated tones count once
    const out = [];
    for (const note of notes.filter(({ startStep }) => startStep >= step)) if (out.at(-1)?.pitch !== note.pitch) out.push(note);
    return out.length >= count && out[0].startStep === step ? out.slice(0, count).map(({ pitch }) => diatonicPos(pitch, piece.keyCtx)) : null;
  };
  for (const { voice, startStep, sourceStep, sourceVoice, count, inverted, tonal } of entries) {
    const answer = tones(piece.voices[voice].notes, startStep, count), source = tones(line, sourceStep, count);
    const moves = list => list.slice(1).map((place, i) => place - list[i]), sign = inverted ? -1 : 1, name = `Stimme ${voice} Schritt ${startStep}`;
    if (!answer || !source || voice === sourceVoice || startStep <= sourceStep || count < 4) { wrong.push(`${name}: gemeldete Imitation ist keine`); continue; }
    const theirs = moves(source), others = moves(answer).flatMap((move, i) => move === sign * theirs[i] ? [] : [i]);
    const isTonal = others.length === 1 && others[0] < 2 && moves(answer)[others[0]] * theirs[others[0]] === 12;
    if (others.length && !(tonal && isTonal)) wrong.push(`${name}: gemeldete Imitation folgt der Melodie nicht`);
  }
  if (pitches) {
    const by = line[0].pitch - pitches[0], same = pitches.every((pitch, i) => line[i]?.pitch === pitch + by);
    if (!same || line.length !== pitches.length + added || piece.measures !== line.length || line.some((note, i) => note.startStep !== i * bar || note.durationSteps !== bar)) wrong.push('Die Melodie ist nicht mehr die vorgegebene');
  }
  if (melody) { // in mixed values it keeps every note and every length, and goes on after its last one
    const by = line[0].pitch - melody.notes[0].pitch, scale = (piece.stepsPerQuarter ?? 1) / melody.stepsPerQuarter;
    const same = melody.notes.every(({ pitch, startStep, durationSteps }, i) => line[i]?.pitch === pitch + by && line[i].startStep === startStep * scale && line[i].durationSteps === durationSteps * scale);
    if (!same || by % 12 || piece.measures !== melody.measures + added || (line.length > melody.notes.length) !== (added > 0)) wrong.push('Die Melodie ist nicht mehr die vorgegebene');
  }
  return wrong;
}

async function judge({ id, text, pitches, meter, mode, tonic, halfBars = false, ensemble, imitation, note }, effort) {
  const voiceRoles = rolesOf(ensemble), given = Number(Object.keys(voiceRoles).find(voice => voiceRoles[voice] === 'cantus')), started = performance.now();
  const draft = detectAutoPickup(text ? parseMelodyDraft(text) : draftFromPitches(pitches, meter)), vocalRanges = adaptedVocalRanges(draft.notes, given);
  const input = makeMelodyInput(draft, halfBars), { piece, entryReport } = await solveCounterpoint({ ...input, voiceRoles, ...(vocalRanges ? { vocalRanges } : {}), mode, tonic, effort, ...(imitation ? { imitation } : {}) });
  const { redCount: red, yellowCount: yellow, greenCount: green, violations } = validatePiece(piece, { dissonance: true }), { wrong, divided } = noteValues(piece), entries = entryReport?.entries ?? [];
  if (imitation) wrong.push(...falseEntries(piece, entryReport, pitches, input.fixedMelody), ...(entries.length ? [] : ['keine Imitation']));
  return { id, ensemble, ...(note ? { note } : {}), red, yellow, green, divided, wrong, ...(imitation ? { entries: entries.map(({ count }) => count), others: piece.activeVoiceIds.length - 1, added: entryReport.added } : {}), seconds: Math.round((performance.now() - started) / 100) / 10,
    findings: violations.filter(({ severity }) => severity !== 'green').map(({ code, location }) => `${code} (${location})`) };
}

if (!isMainThread) {
  console.error = (...message) => { throw new Error(message.map(part => part?.stack ?? part).join(' ')); }; // no failure goes unnoticed
  parentPort.on('message', async task => parentPort.postMessage(await judge(task, workerData.effort).catch(error => ({ ...task, error: String(error.stack ?? error) }))));
} else {
  const [group = 'cantus', effort = 'standard', jobs = '6', filter = '', out] = process.argv.slice(2);
  const open = JSON.parse(readFileSync(new URL('./fixtures/open-cases.json', import.meta.url), 'utf8'))[group.replace('imitation-', '')] ?? {};
  const allowed = known => typeof known === 'number' ? [0, known] : known.match(/\d+/g).map(Number);
  const todo = casesOf(group).filter(({ id, ensemble, note = '' }) => filter.split(',').every(part => `${id} ${ensemble} ${note}`.includes(part))), total = todo.length, rows = [], bad = [], better = [];
  await Promise.all(Array.from({ length: Math.min(total, Number(jobs)) }, () => new Promise((done, fail) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { effort } });
    const next = () => { const task = todo.shift(); if (task) worker.postMessage(task); else { worker.terminate(); done(); } };
    worker.on('error', fail);
    worker.on('message', row => {
      const name = `${row.id} ${row.ensemble}${row.note ? ' ' + row.note : ''}`, [red, yellow] = allowed(open[name] ?? 0);
      rows.push(row);
      if (row.error || row.red > red || row.wrong.length || row.yellow > yellow) bad.push(name);
      else if (row.red < red || row.yellow < yellow) better.push(name);
      console.log(`${String(rows.length).padStart(3)}/${total} ${name.padEnd(42)}`, row.error ?? `rot ${row.red} gelb ${row.yellow} grün ${row.green} geteilt ${row.divided}${row.entries ? ` imitiert ${row.entries.join('+') || 0}${row.entries.length < row.others ? ` (${row.entries.length} von ${row.others} Stimmen)` : ''}${row.added ? ` in ${row.added} Zusatztakten` : ''}` : ''} ${row.seconds}s ${[...row.wrong, ...row.findings].join(' | ')}`);
      next();
    });
    next();
  })));
  if (out) writeFileSync(out, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  console.log(`${group}: ${rows.filter(row => !row.error && !row.red && !row.yellow && !row.wrong.length).length}/${total} ohne Rot und Gelb in den gewählten Notenwerten`);
  if (rows.some(row => row.entries)) console.log(`Imitation in ${rows.filter(row => row.entries?.length).length}/${rows.filter(row => row.entries).length}, davon in allen Stimmen ${rows.filter(row => row.entries && row.entries.length === row.others).length}`);
  if (better.length) console.log('Besser als in open-cases.json vermerkt (bitte dort eintragen):', better.join(', '));
  if (bad.length) { console.error('FEHLER:', bad.join(', ')); process.exit(1); }
}
