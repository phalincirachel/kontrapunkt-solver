/**
 * All song presets, harmonised the way the user interface does it, judged by song-metrics.mjs.
 * node tests/song-matrix.mjs [ensembles=chorale,iso] [effort=fast] [jobs=4] [out.jsonl]
 * With an output file the rows can be kept and compared between two versions of the program.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PRESET_MELODIES } from '../src/io/parsers.js';
import { parseMelodyDraft, detectAutoPickup } from '../src/ui/melodyDraft.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { songMetrics } from './song-metrics.mjs';

const ENSEMBLES = {
  chorale: { 0: 'melody', 1: 'sp2', 2: 'sp2', 3: 'sp2' },
  iso: { 0: 'melody', 1: 'iso', 2: 'iso', 3: 'iso' },
  tenor: { 0: 'sp2', 1: 'sp2', 2: 'melody', 3: 'sp2' },
  bass: { 0: 'sp3', 1: 'sp4', 2: 'sp2', 3: 'melody' },
  mixed: { 0: 'melody', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
  florid: { 0: 'melody', 1: 'sp5', 2: 'sp2', 3: 'sp2' },
  trio: { 0: 'melody', 1: 'sp2', 3: 'sp2' },
  duo: { 0: 'melody', 3: 'sp2' },
  quintet: { 0: 'melody', 4: 'sp2', 1: 'sp2', 2: 'sp2', 3: 'sp2' },
};

async function measure(id, ensemble, effort) {
  const preset = PRESET_MELODIES.find(entry => entry.id === id);
  const started = Date.now();
  const { piece, validation } = await solveCounterpoint({
    fixedMelody: detectAutoPickup(parseMelodyDraft(preset.text)), voiceRoles: ENSEMBLES[ensemble], meter: preset.meter,
    mode: preset.suggestedMode, tonic: preset.suggestedTonic, harmonicRhythm: preset.suggestedHarmonicRhythm, effort,
  });
  return { song: id, ensemble, red: validation.redCount, yellow: validation.yellowCount, green: validation.greenCost,
    seconds: Math.round((Date.now() - started) / 1000), ...songMetrics(piece, validation) };
}

const [names = 'chorale,iso', effort = 'fast', jobs = '4', out, song] = process.argv.slice(2);
if (song) {
  process.stdout.write(JSON.stringify(await measure(song, names, effort)));
} else {
  const todo = names.split(',').flatMap(ensemble => {
    if (!ENSEMBLES[ensemble]) throw new Error(`Unbekannte Besetzung ${ensemble}. Möglich: ${Object.keys(ENSEMBLES).join(', ')}`);
    return PRESET_MELODIES.map(preset => [preset.id, ensemble]);
  });
  const rows = [], failed = [];
  const run = (id, ensemble) => new Promise(done => {
    let text = '';
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ensemble, effort, '1', '', id], { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout.on('data', chunk => { text += chunk; });
    child.on('close', code => { if (code) failed.push(`${id} ${ensemble}`); else rows.push(JSON.parse(text)); done(); });
  });
  await Promise.all(Array.from({ length: Number(jobs) }, async () => { while (todo.length) await run(...todo.shift()); }));

  const columns = ['red', 'yellow', 'green', 'seconds', 'pillars', 'weak', 'inverted', 'retro', 'cadence', 'ties', 'tieRestruck', 'stressed', 'sixFour'];
  const line = (label, cells) => console.log(label.padEnd(42), ...cells.map(cell => String(cell).padStart(11)));
  const shown = value => Number.isInteger(value) ? value : value.toFixed(2);
  for (const ensemble of names.split(',')) {
    const group = rows.filter(row => row.ensemble === ensemble).sort((a, b) => a.song.localeCompare(b.song));
    if (!group.length) continue;
    line(ensemble, columns);
    for (const row of group) line(row.song, columns.map(column => shown(row[column])));
    line('Mittel', columns.map(column => shown(group.reduce((sum, row) => sum + row[column], 0) / group.length)));
  }
  if (out) writeFileSync(out, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const red = rows.filter(row => row.red && ['chorale', 'iso'].includes(row.ensemble));
  if (failed.length || red.length) {
    console.error('FEHLER:', [...failed, ...red.map(row => `${row.song} ${row.ensemble} rot`)].join(', '));
    process.exit(1);
  }
}
