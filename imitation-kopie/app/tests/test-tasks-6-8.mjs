import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARTINFUSER_RULES } from '../src/validator/validator.js';
import { buildKeyContext } from '../src/theory/key.js';
import {
  ARTINFUSER_RULES_EN,
  formatSpelling,
  getLang,
  nctLabel,
  setLang,
  translateDiagnosticDetail,
  translateLocation,
  voiceName,
} from '../src/ui/i18n.js';
import {
  clearDraftRange,
  draftFromPitches,
  EDITOR_BAR,
  extractDraftBars,
  insertDraftBar,
  planBarPaste,
  extractDraftRange,
  pasteDraftRange,
  removeDraftBars,
  shiftDraftRangeDiatonic,
  transposeDraftRange,
} from '../src/ui/melodyDraft.js';
import { extendByBeat, keyboardBarRange, selectsWholeBars, selectStepRangeFromMarquee } from '../src/ui/staffInteraction.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

// 1. i18n default EN, toggle to DE, and nomenclature
assert.equal(getLang(), 'en', 'Default language must be English');
assert.equal(voiceName(0, 'en'), 'Soprano');
assert.equal(voiceName(1, 'en'), 'Alto');
assert.equal(voiceName(4, 'en'), 'Mezzo-Soprano');
assert.equal(voiceName(0, 'de'), 'Sopran');
assert.equal(voiceName(1, 'de'), 'Alt');
assert.equal(voiceName(4, 'de'), 'Mezzosopran');

assert.equal(formatSpelling({ step: 'C', alter: 1, octave: 4 }, 'en'), 'C#4');
assert.equal(formatSpelling({ step: 'C', alter: 1, octave: 4 }, 'de'), 'Cis4');
assert.equal(formatSpelling({ step: 'B', alter: -1, octave: 4 }, 'en'), 'Bb4');
assert.equal(formatSpelling({ step: 'B', alter: -1, octave: 4 }, 'de'), 'B4');
assert.equal(formatSpelling({ step: 'B', alter: 0, octave: 4 }, 'en'), 'B4');
assert.equal(formatSpelling({ step: 'B', alter: 0, octave: 4 }, 'de'), 'H4');
assert.equal(formatSpelling({ step: 'E', alter: -1, octave: 4 }, 'de'), 'Es4');
assert.equal(formatSpelling({ step: 'A', alter: -1, octave: 4 }, 'de'), 'As4');

assert.equal(nctLabel('passing', 'en'), 'P');
assert.equal(nctLabel('neighbor', 'en'), 'N');
assert.equal(nctLabel('dnt', 'en'), 'DN');
assert.equal(nctLabel('suspension', 'en'), 'Sus.');
assert.equal(nctLabel('suspension-ornament', 'en'), 'Orn.');
assert.equal(nctLabel('passing', 'de'), 'D');
assert.equal(nctLabel('neighbor', 'de'), 'W');
assert.equal(nctLabel('dnt', 'de'), 'DNT');
assert.equal(nctLabel('suspension', 'de'), 'Vorh.');
assert.equal(nctLabel('suspension-ornament', 'de'), 'Verz.');

setLang('de');
assert.equal(getLang(), 'de');
setLang('en');
assert.equal(getLang(), 'en');

// Every validator rule code must have an English translation
for (const code of Object.keys(ARTINFUSER_RULES)) {
  assert.ok(
    typeof ARTINFUSER_RULES_EN[code] === 'string' && ARTINFUSER_RULES_EN[code].trim().length > 0,
    `Missing English rule translation for ${code}`,
  );
}

// Location & diagnostic detail translations
assert.equal(translateLocation({ measure: 3, beat: 2, step: 17 }, 'en'), 'Bar 3, Beat 2');
assert.equal(translateLocation({ measure: 3, beat: 2.5, step: 17 }, 'en'), 'Bar 3, Beat 2 &');
assert.equal(translateLocation({ step: null }, 'en'), 'Global');
assert.match(
  translateDiagnosticDetail('Verbotene Parallele zwischen Sopran und Alt (§42).', 'en'),
  /Prohibited.*Soprano.*Alto/,
);

for (const [detail, expected] of [
  ['Alt: Pause innerhalb der Stimme ist verboten (§18).', /Rest inside voice is prohibited/],
  ['Alt (SP4): muss nach halber Pause auf Schlag 3 einsetzen (§17/§18).', /Beat 3 after a half rest/],
  ['Alt (SP4): muss in 3/4 mit Pause auf Schlag 2 oder 3 einsetzen (§17/§18).', /after a rest on beat 2 or 3/],
  ['Unvollständiger Akkord IV (Terz + Grundton/Quinte erforderlich ab 3 Stimmen, §58).', /Incomplete chord IV .*root or the fifth/],
  ['Akkord V im vorletzten Takt sollte ab 3 Stimmen alle 3 Akkordtöne enthalten (§58).', /chord V .*all three chord tones/],
  ['Nachschlagende Quinten auf gleicher Zählzeit (Abstand 2 Viertel < 1 Takt, Sopran/Alt, §43).', /fifths on the same beat .*2 quarters/],
]) {
  assert.match(translateDiagnosticDetail(detail, 'en'), expected);
  assert.equal(translateDiagnosticDetail(detail, 'de'), detail);
}

// 2. melodyDraft range copy/paste/clear/delete/transpose/diatonic shift
const d = draftFromPitches([60, 62, 64, 65]); // C4, D4, E4, F4 (4 bars of 8 steps each)
const clip = extractDraftRange(d, EDITOR_BAR, 2 * EDITOR_BAR); // bar 2 (D4)
assert.equal(clip.lengthSteps, EDITOR_BAR);
assert.equal(clip.notes.length, 1);
assert.equal(clip.notes[0].pitch, 62);
assert.equal(clip.notes[0].startStep, 0);

const pasted = pasteDraftRange(d, 4 * EDITOR_BAR, clip); // paste into bar 5 -> auto-expand
assert.equal(pasted.measures, 5);
assert.equal(pasted.notes.length, 5);
assert.equal(pasted.notes[4].pitch, 62);
assert.equal(pasted.notes[4].startStep, 4 * EDITOR_BAR);

const cleared = clearDraftRange(d, EDITOR_BAR, 3 * EDITOR_BAR); // bars 2 & 3 -> rests
const twoBars = extractDraftBars(d, EDITOR_BAR, 3 * EDITOR_BAR);
assert.equal(twoBars.barCount, 2);
const plan = planBarPaste([d], EDITOR_BAR + 1, twoBars);
const inserted = pasteDraftRange(insertDraftBar(d, plan.at, plan.insert), plan.target, twoBars);
assert.equal(inserted.measures, 6);
assert.deepEqual(inserted.notes.map(n => n.pitch), [60, 62, 64, 62, 64, 65]);
assert.equal(planBarPaste([cleared], EDITOR_BAR, twoBars).insert, 0);
assert.equal(planBarPaste([cleared], EDITOR_BAR, twoBars, true).insert, 2);
assert.equal(planBarPaste([cleared, d], EDITOR_BAR, twoBars).insert, 2);
assert.equal(planBarPaste([cleared], 2 * EDITOR_BAR, twoBars).insert, 1);
assert.equal(planBarPaste([d], 4 * EDITOR_BAR, twoBars).insert, 2);
assert.equal(cleared.measures, 4);
assert.deepEqual(cleared.notes.map(n => n.pitch), [60, 65]);

const removed = removeDraftBars(d, 1, 2); // delete bars 2..3
assert.equal(removed.measures, 2);
assert.deepEqual(removed.notes.map(n => [n.pitch, n.startStep]), [[60, 0], [65, EDITOR_BAR]]);

const octShifted = transposeDraftRange(d, EDITOR_BAR, 2 * EDITOR_BAR, 12);
assert.deepEqual(octShifted.notes.map(n => n.pitch), [60, 74, 64, 65]);

const fMajor = buildKeyContext(5, 'major');
const fDraft = draftFromPitches([65, 67, 69, 70]); // F4, G4, A4, Bb4
const diatonicUp = shiftDraftRangeDiatonic(fDraft, 2 * EDITOR_BAR, 3 * EDITOR_BAR, 1, fMajor); // A4 -> Bb4 (70)
assert.equal(diatonicUp.notes[2].pitch, 70);
assert.equal(diatonicUp.notes[2].spelling.step, 'B');
assert.equal(diatonicUp.notes[2].spelling.alter, -1);

// 3. staffInteraction marquee geometry
assert.equal(selectsWholeBars(d, null, null, []), false);
assert.equal(selectsWholeBars(d, 0, EDITOR_BAR, []), true);
assert.equal(selectsWholeBars(d, EDITOR_BAR, 3 * EDITOR_BAR, []), true);
assert.equal(selectsWholeBars(d, 0, EDITOR_BAR, [d.notes[0]]), false);
assert.equal(selectsWholeBars(d, 1, EDITOR_BAR, []), false);
assert.equal(selectsWholeBars(d, 0, EDITOR_BAR - 1, []), false);
const shortened = { ...d, pickupSteps: 2, finalSteps: 3 };
assert.equal(selectsWholeBars(shortened, EDITOR_BAR - 2, EDITOR_BAR, []), true);
assert.equal(selectsWholeBars(shortened, 3 * EDITOR_BAR, 3 * EDITOR_BAR + 3, []), true);
const mockCells = [
  {
    measure: 0, left: 60, right: 180, rowTop: 0, rowHeight: 110,
    stepX: [70, 82, 94, 106, 118, 130, 142, 154],
    anchors: [{ step: 0, x: 75, event: { dur: 4 } }, { step: 4, x: 120, event: { dur: 4 } }],
  },
  {
    measure: 1, left: 180, right: 300, rowTop: 0, rowHeight: 110,
    stepX: [190, 202, 214, 226, 238, 250, 262, 274],
    anchors: [{ step: 0, x: 195, event: { dur: 8 } }],
  },
];
const multiBar = selectStepRangeFromMarquee(mockCells, { x1: 70, y1: 10, x2: 260, y2: 80 }, 8, 2);
assert.deepEqual(multiBar, { startStep: 0, endStep: 16, isWholeBars: true });
const singleNoteMarquee = selectStepRangeFromMarquee(mockCells, { x1: 72, y1: 10, x2: 85, y2: 80 }, 8, 2);
assert.deepEqual(singleNoteMarquee, { startStep: 0, endStep: 4, isWholeBars: false });

const wrapped = [0,1,2].flatMap(row => mockCells.map(cell => ({
  ...cell, measure: row * 2 + cell.measure, rowTop: row * 110,
})));
assert.deepEqual(selectStepRangeFromMarquee(wrapped, {x1:260,y1:40,x2:80,y2:250}, 8, 4),
  {startStep:8, endStep:32, isWholeBars:true});
for (const rect of [
  { x1: 260, y1: 40, x2: 80, y2: 250 },
  { x1: 80, y1: 250, x2: 260, y2: 40 },
]) {
  assert.deepEqual(selectStepRangeFromMarquee(wrapped, rect, 8, 6),
    {startStep:8, endStep:40, isWholeBars:true});
}
const extend = (key, from, to) => keyboardBarRange({ctrlKey:true,shiftKey:true,key}, d, 8, 8, from, to);
assert.deepEqual(extend('ArrowRight',8,16), {from:8,to:24,anchor:8,step:16});
assert.deepEqual(extend('ArrowLeft',8,24), {from:8,to:16,anchor:8,step:8});
assert.deepEqual(extend('ArrowLeft',8,16), {from:0,to:16,anchor:8,step:0});
assert.deepEqual(extend('End',0,16), {from:8,to:32,anchor:8,step:24});
assert.deepEqual(extend('Home',8,32), {from:0,to:16,anchor:8,step:0});
assert.equal(keyboardBarRange({key:'ArrowRight',shiftKey:true},d,0,null,null,null), null);
assert.equal(extendByBeat(d,8,8,14,-1),12);
assert.equal(extendByBeat(d,8,2,8,1),4);

// 4. HTML & editor static checklist audit (Tasks 6, 7, 8)
const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
assert.match(html, /<html lang="en">/);
assert.match(html, /id="langToggleBtn"/);
assert.match(html, /id="melodyModeToggle"/);
assert.match(html, /class="editor-tool" id="melodyRemoveBar"/);
assert.match(html, /<textarea[^>]+id="melodyTextInput"/);
for (const file of ['main.js','melodyEditor.js','resultEditor.js']) {
  const source = fs.readFileSync(path.join(appRoot,'src/ui',file),'utf8');
  for (const [,id] of source.matchAll(/getElementById\(['"]([\w-]+)['"]\)/g)) {
    assert.ok(html.includes('id="' + id + '"'), file + ' references missing element ' + id);
  }
}
assert.match(html, /id="melodyTitle">Cantus</);
assert.match(html, /class="export-icon"/);

for (const forbidden of [
  'Spezies 1–5',
  'id="melodySummary"',
  'id="melodyHelp"',
  'keyboard-help',
  'id="melodyInsertBar"',
  'for="ensemblePresetSelect"',
  'id="resultJump"',
]) {
  assert.ok(!html.includes(forbidden), `Forbidden clutter remains in index.html: ${forbidden}`);
}

const editorSrc = fs.readFileSync(path.join(appRoot, 'src/ui/melodyEditor.js'), 'utf8');
assert.ok(!editorSrc.includes('Einfügemarke'), 'Word "Einfügemarke" must not remain in melodyEditor.js');

console.log('PASS: test-tasks-6-8.mjs (i18n EN/DE, MuseScore range ops & marquee, UI label cleanup)');
