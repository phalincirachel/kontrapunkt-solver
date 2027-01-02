import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { exportMidiBytes, exportMusicXML } from '../src/io/musicxml.js';
import { importMusicXML } from '../src/io/musicxmlImport.js';
import { PRESET_CANTUS_FIRMI, PRESET_MELODIES, parseTextMelody } from '../src/io/parsers.js';
import { solveCounterpoint } from '../src/solver/solver.js';
import { buildVocalRange, VOCAL_RANGES, VOICE_IDS } from '../src/theory/constants.js';
import { buildKeyContext, spellPitch } from '../src/theory/key.js';
import { buildPiece } from '../src/theory/score.js';
import { validatePiece } from '../src/validator/validator.js';
import { CounterpointAudioPlayer } from '../src/ui/audioPlayer.js';
import { melodyPlaybackPiece, parseMelodyDraft } from '../src/ui/melodyDraft.js';
import { ENSEMBLE_PRESET_LABELS, PRESET_LABELS, voiceName } from '../src/ui/i18n.js';
import { applyVoiceNotesToPiece, reconcileEditedHarmonies } from '../src/ui/resultEditor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');

// Helper: construct a minimal valid ZIP buffer for .mxl tests
function makeMxlBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content, deflate = false } of entries) {
    const raw = Buffer.from(content, 'utf8');
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflate ? zlib.deflateRawSync(raw) : raw;
    const method = deflate ? 8 : 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, comp);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + comp.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

// 1. Static HTML / CSS audits (Toolbar nowrap, Task 9, 10, 11, 12, 13)
{
  assert.match(html, /\.editor-toolbar\s*\{[^}]*flex-wrap:\s*nowrap/, 'Toolbar must stay single-row (flex-wrap: nowrap)');
  assert.match(html, /<option value="deep" selected>Thorough\+<\/option>/, 'Task 9: deep must be default selected');
  assert.ok(!/<option value="standard" selected>/.test(html), 'Task 9: standard must not be selected by default');
  assert.match(html, /id="pauseAudioBtn"/, 'Task 11: #pauseAudioBtn must exist in result toolbar');
  const melodyActionsSection = html.slice(html.indexOf('class="editor-actions"'), html.indexOf('id="melodyTextPanel"'));
  assert.ok(!melodyActionsSection.includes('pause'), 'Task 11: Cantus player must NOT have a pause button');
  assert.match(html, /\.score-editor-drawer\s*\{[^}]*grid-template-rows:\s*0fr[^}]*transition:\s*grid-template-rows \d+ms/);
  assert.match(html, /\.score-editor-drawer\.open\s*\{[^}]*grid-template-rows:\s*1fr/);
  assert.match(html, /id="scoreEditorDrawer"[^>]*inert/, 'Closed tools must stay out of tab order');
  assert.match(html, /accept="[^"]*\.mxl/, 'Task 12: file input must accept .mxl');
  assert.match(html, /\.voice-row\[data-off="true"\]/, 'Task 13: calm dashed inactive voice-row style must exist');
  assert.match(html, /\.range-badge-btn/, 'Task 10: clickable range badge CSS must exist');
}

// 2. Christmas carols: zero internal/trailing rests & Bb spelling in F major
{
  const fKey = buildKeyContext(5, 'major');
  const xmas = PRESET_MELODIES.filter(p => p.id.startsWith('xmas_'));
  assert.equal(xmas.length, 7);
  for (const preset of xmas) {
    const parsed = parseTextMelody(preset.text);
    const bar = parsed.meter === '3/4' ? 6 : 8;
    const total = parsed.finalSteps ? parsed.measures * bar - bar + parsed.finalSteps : parsed.measures * bar;
    let cursor = 0;
    for (const n of parsed.notes) {
      if (n.startStep > cursor) {
        assert.equal(cursor, 0, `${preset.id}: rests are only allowed as an opening anacrusis, found gap at ${cursor}`);
      }
      if (preset.suggestedTonic === 5 && (n.pitch % 12) === 10) {
        const sp = spellPitch(n.pitch, fKey);
        assert.equal(sp.step, 'B');
        assert.equal(sp.alter, -1);
      }
      cursor = n.startStep + n.durationSteps;
    }
    assert.equal(cursor, total, `${preset.id}: must end flush at end of final bar without trailing rest`);
  }
}

// 3. Complete i18n coverage (all presets & 5th voice)
{
  for (const p of [...PRESET_MELODIES, ...PRESET_CANTUS_FIRMI]) {
    assert.ok(PRESET_LABELS[p.id]?.en && PRESET_LABELS[p.id]?.de, `Missing EN/DE label for preset ${p.id}`);
  }
  assert.equal(voiceName(4, 'en'), 'Mezzo-Soprano');
  assert.equal(voiceName(4, 'de'), 'Mezzosopran');
  assert.ok(ENSEMBLE_PRESET_LABELS['5v_grand_melange']?.en && ENSEMBLE_PRESET_LABELS['5v_florid']?.de);
}

// 4. Task 10: Custom vocal ranges + buildVocalRange thirds & >= 12 semitone enforcement
{
  const custom = buildVocalRange(58, 70, 'Custom'); // 12 semitones min
  assert.equal(custom.min, 58);
  assert.equal(custom.max, 70);
  assert.ok(custom.lowMax >= custom.min && custom.midMax >= custom.lowMax && custom.max >= custom.midMax);

  const clampedTooNarrow = buildVocalRange(60, 64, 'Narrow');
  assert.equal(clampedTooNarrow.max - clampedTooNarrow.min, 12);

  const customRanges = { ...VOCAL_RANGES, 1: buildVocalRange(55, 76, 'Alto') };
  const res = await solveCounterpoint({
    cantusPitches: [62, 65, 64, 62, 67, 65, 64, 62],
    voiceRoles: { 0: 'cantus', 1: 'sp2', 3: 'sp1' },
    vocalRanges: customRanges,
    mode: 'dorian',
    effort: 'fast',
  });
  assert.equal(res.validation.redCount, 0);
  assert.deepEqual(res.piece.vocalRanges[1], customRanges[1]);
}

// 5. Task 11: Result live editing + harmony reconciliation + audio player pause/resume/seek
{
  const res = await solveCounterpoint({
    cantusPitches: [60, 62, 64, 65, 64, 62, 60],
    voiceRoles: { 0: 'cantus', 1: 'sp2', 2: 'sp3', 3: 'sp1' },
    mode: 'major',
    tonic: 0,
    effort: 'fast',
  });
  assert.equal(res.validation.redCount, 0);

  // Deliberately inject a parallel octave/illegal edit in bar 2 of voice 1 and verify validator updates live
  const v1Notes = res.piece.voices[1].notes.map(n => ({ ...n }));
  const bar1Start = 4 * (res.piece.stepsPerQuarter ?? 1);
  const targetIdx = v1Notes.findIndex(n => n.startStep === bar1Start);
  assert.ok(targetIdx >= 0);
  v1Notes[targetIdx].pitch = res.piece.voices[3].atStep[bar1Start].pitch; // force Beat-1 unison / range conflict
  const edited = applyVoiceNotesToPiece(res.piece, 1, v1Notes, [1], 96);
  assert.ok(edited.validation.redCount > 0, 'Live edit introducing beat-1 unison/crossing must trigger live RED detection');
  assert.ok(edited.xmlSatb.includes('<score-partwise') && edited.midiBytes.length > 20);

  // Reconcile harmony helper check
  const recon = reconcileEditedHarmonies(res.piece, [1]);
  assert.ok(recon.piece && recon.validation);

  // Mock AudioContext for CounterpointAudioPlayer Pause / Resume / Seek
  const origWin = globalThis.window;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  let fakeNow = 0;
  let startedOscs = 0;
  let stoppedOscs = 0;
  const endTimes = [];
  globalThis.window = {
    AudioContext: class {
      constructor() { this.state = 'running'; }
      get currentTime() { return fakeNow; }
      resume() {}
      createGain() { return { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() { return this; }, disconnect() {} }; }
      createPeriodicWave() { return {}; }
      createStereoPanner() { return { pan: { value: 0 }, connect() { return this; }, disconnect() {} }; }
      createOscillator() {
        return {
          frequency: { value: 0, setValueAtTime() {} },
          detune: {},
          setPeriodicWave() {},
          connect() { return this; },
          start() { startedOscs++; },
          stop(time) { if (Number.isFinite(time)) endTimes.push(time); stoppedOscs++; },
          disconnect() {},
        };
      }
    },
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const steps = [];
    const player = new CounterpointAudioPlayer();
    player.play(res.piece, 120, { startStep: 0, onStepChange: s => steps.push(s) });
    assert.equal(player.isPlaying, true);
    fakeNow = 1.6; // 1.6s at 120 BPM (0.5s/quarter) = step 3
    player.pause();
    assert.equal(player.isPlaying, false);
    assert.equal(player.isPaused, true);
    assert.ok(player.pausedStep >= 2, `Expected pausedStep >= 2, got ${player.pausedStep}`);
    assert.ok(steps.at(-1) >= 2, 'Pause must keep cursor visible instead of sending -1');

    const prevStarted = startedOscs;
    player.resume();
    assert.equal(player.isPlaying, true);
    assert.equal(player.isPaused, false);
    assert.ok(startedOscs > prevStarted, 'Resume must schedule oscillators from pausedStep');

    player.seek(8);
    assert.equal(player.pausedStep, 8);
    player.stop();
    assert.equal(player.isPlaying, false);
    assert.equal(player.isPaused, false);
    assert.equal(steps.at(-1), -1);
    assert.ok(stoppedOscs > 0);
    endTimes.length=0;
    player.play(res.piece,120,{rangeStart:2,endStep:6});
    assert.equal(player.startStep,2);
    assert.ok(endTimes.length && endTimes.every(t=>t<=player.startAudioTime+4*player.secondsPerStep+1e-8));
    player.seek(10);
    assert.equal(player.startStep,5);
    player.pause();
    player.seek(0);
    player.resume();
    assert.equal(player.startStep,2);
    assert.equal(player.totalSteps,6);
    player.stop();
    assert.throws(()=>player.play(res.piece,120,{rangeStart:6,endStep:6}),RangeError);
    const melody = melodyPlaybackPiece(parseMelodyDraft(PRESET_MELODIES[0].text), 2);
    const before = startedOscs;
    player.play(melody, 96);
    assert.deepEqual(melody.activeVoiceIds, [2]);
    assert.ok(startedOscs > before, 'Play melody should schedule the initial preset');
    player.stop();
    const pickup = melodyPlaybackPiece({ meter: '3/4', stepsPerQuarter: 2, measures: 2,
      pickupSteps: 2, finalSteps: 4, notes: [{pitch: 60, startStep: 4, durationSteps: 2},
        {pitch: 62, startStep: 6, durationSteps: 4}] }, 0);
    player.play(pickup, 96);
    assert.deepEqual([player.startStep, player.totalSteps], [4, 10]);
    player.stop();

    // Live tempo change during playback, range playback, and paused state
    fakeNow = 10;
    steps.length = 0;
    let endedCount = 0;
    let liveGain = 0.55;
    endTimes.length = 0;
    player.play(res.piece, 120, {
      startStep: 0,
      onStepChange: s => steps.push(s),
      onEnded: () => endedCount++,
      getVoiceGain: () => liveGain,
    });
    assert.equal(player.secondsPerStep, 0.5);
    // Advance to fractional step 1.5 (0.06s lookahead + 0.75s at 0.5s/step = 10.81s)
    fakeNow = 10.81;
    endTimes.length = 0;
    player.setTempo(60); // 1.0s/step
    assert.equal(player.isPlaying, true);
    assert.equal(player.lastBpm, 60);
    assert.equal(player.secondsPerStep, 1.0);
    assert.ok(Math.abs(player.startPosition - 1.5) < 1e-6, `Expected fractional startPosition ~1.5, got ${player.startPosition}`);
    assert.equal(steps.includes(-1), false, 'Live tempo change must not emit -1 stop cursor');
    assert.equal(endedCount, 0, 'Live tempo change must not trigger onEnded');
    assert.ok(player.retiringGroups.size === 1, 'Previous audio graph should retire smoothly via crossfade');
    assert.ok([...player.voiceGains.values()].every(g => Math.abs(g.gain.value - liveGain) < 1e-6),
      'Live voice mixer gain must be preserved across tempo changes');

    // Back-to-back tempo change before the 5ms lookahead elapses must preserve fractional position and not stack unstarted graphs
    fakeNow = 10.812;
    player.setTempo(150); // 0.4s/step
    assert.equal(player.lastBpm, 150);
    assert.equal(player.secondsPerStep, 0.4);
    assert.ok(Math.abs(player.startPosition - 1.5) < 1e-6);
    assert.equal(player.retiringGroups.size, 1, 'Unstarted intermediate graph should be disposed instead of retired');

    // Advance 0.6s at 0.4s/step = +1.5 steps -> fractional pos 3.0 -> pause lands on step 3
    fakeNow = player.startAudioTime + 0.6;
    player.pause();
    assert.equal(player.isPaused, true);
    assert.equal(player.pausedStep, 3);
    assert.equal(player.retiringGroups.size, 0, 'Pause must clean up any retiring crossfade groups');

    // Tempo change while paused updates tempo without auto-playing, and resume uses the new tempo
    player.setTempo(80);
    assert.equal(player.isPlaying, false);
    assert.equal(player.isPaused, true);
    assert.equal(player.lastBpm, 80);
    player.resume();
    assert.equal(player.isPlaying, true);
    assert.equal(player.lastBpm, 80);
    assert.equal(player.secondsPerStep, 0.75);
    assert.equal(player.startStep, 3);
    player.stop();
    assert.equal(player.retiringGroups.size, 0);

    // Bounded range playback respects endStep after live tempo speedup
    fakeNow = 20;
    player.play(res.piece, 60, { rangeStart: 2, endStep: 6 });
    fakeNow = player.startAudioTime + 1.5; // pos = 3.5 (2.5 steps left until 6)
    endTimes.length = 0;
    player.setTempo(120); // 0.5s/step -> 2.5 steps left = 1.25s remaining
    assert.ok(endTimes.length > 0 && endTimes.every(t => t <= player.startAudioTime + 2.5 * 0.5 + 1e-6),
      'Rescheduled notes after tempo change must stay within bounded endStep');
    player.stop();
  } finally {
    globalThis.window = origWin;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;
  }
}

// 6. Task 12: MusicXML & MXL import pipeline
{
  // A. A real piano export
  const pianoXml = fs.readFileSync(path.join(appRoot, 'tests/fixtures/piano-38.musicxml'), 'utf8');
  const impPiano = await importMusicXML(pianoXml, 'counterpoint_piano(38).musicxml');
  assert.equal(impPiano.kind, 'polyphony');
  assert.equal(impPiano.data.piece.activeVoiceIds.length, 4);
  assert.equal(impPiano.data.piece.measures, 8);

  // B. MuseScore 2-staff piano with non-sequential voices (1,2 & 5,6) and <chord/> stack + <tie>
  const chordalXml = `<?xml version="1.0" encoding="UTF-8"?>
  <score-partwise version="3.1">
    <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
    <part id="P1">
      <measure number="1">
        <attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves></attributes>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><tie type="start"/><voice>5</voice><type>whole</type><staff>2</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>6</voice><type>whole</type><staff>2</staff></note>
      </measure>
      <measure number="2">
        <note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><tie type="stop"/><voice>5</voice><type>whole</type><staff>2</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>F</step><octave>3</octave></pitch><duration>4</duration><voice>6</voice><type>whole</type><staff>2</staff></note>
      </measure>
      <measure number="3">
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><staff>1</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
        <backup><duration>4</duration></backup>
        <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>6</voice><type>whole</type><staff>2</staff></note>
      </measure>
    </part>
  </score-partwise>`;
  const impChordal = await importMusicXML(chordalXml, 'musescore_chordal.musicxml');
  assert.equal(impChordal.kind, 'polyphony');
  assert.equal(impChordal.data.piece.activeVoiceIds.length, 4, 'Chord + multi-staff voices must decompose cleanly into 4 voices');

  // C. Compressed .mxl archive (deflate-raw) + monophonic 3/4 pickup + Bb flat spelling
  const mono34Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <score-partwise version="3.1">
    <part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
    <part id="P1">
      <measure number="1">
        <attributes><divisions>2</divisions><key><fifths>-1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
        <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>quarter</type></note>
      </measure>
      <measure number="2">
        <note><pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch><duration>4</duration><type>half</type></note>
        <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><type>quarter</type></note>
      </measure>
      <measure number="3">
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>6</duration><type>half</type><dot/></note>
      </measure>
    </part>
  </score-partwise>`;
  const mxlBuf = makeMxlBuffer([
    {
      name: 'META-INF/container.xml',
      content: '<?xml version="1.0"?><container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>',
      deflate: false,
    },
    { name: 'score.musicxml', content: mono34Xml, deflate: true },
  ]);
  const impMxl = await importMusicXML(mxlBuf, 'melody.mxl');
  assert.equal(impMxl.kind, 'melody');
  assert.equal(impMxl.meter, '3/4');
  assert.equal(impMxl.draft.notes[0].startStep, 4, 'Quarter pickup in 3/4 eighth grid starts at step 4');
  assert.equal(impMxl.draft.notes[1].spelling.step, 'B');
  assert.equal(impMxl.draft.notes[1].spelling.alter, -1);

  // D. >5 unmarked orchestral voices -> reject cleanly without false merge
  const orchParts = Array.from({ length: 6 }, (_, i) => `<score-part id="P${i + 1}"><part-name>Violin ${i + 1}</part-name></score-part>`).join('');
  const orchBody = Array.from({ length: 6 }, (_, i) => `<part id="P${i + 1}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part>`).join('');
  const orchXml = `<score-partwise version="3.1"><part-list>${orchParts}</part-list>${orchBody}</score-partwise>`;
  await assert.rejects(() => importMusicXML(orchXml, 'orch.musicxml'), /maximum 5 supported/i);
}

// 7. Task 13: 5-voice counterpoint (Soprano, Mezzo-Soprano, Alto, Tenor, Bass)
{
  const res5 = await solveCounterpoint({
    cantusPitches: [62, 65, 64, 62, 67, 65, 69, 67, 65, 64, 62],
    voiceRoles: { 0: 'cantus', 4: 'sp2', 1: 'sp1', 2: 'sp3', 3: 'sp1' },
    mode: 'dorian',
    effort: 'standard',
  });
  assert.deepEqual(res5.piece.activeVoiceIds, VOICE_IDS, '5-voice piece must follow [0, 4, 1, 2, 3] top-to-bottom order');
  assert.equal(res5.validation.redCount, 0, `5-voice counterpoint expected 0 RED, got ${res5.validation.redCount}`);
  const satb5 = exportMusicXML(res5.piece, 'satb');
  const piano5 = exportMusicXML(res5.piece, 'piano');
  assert.match(satb5, /Mezzo-Soprano/, 'SATB XML must export Mezzo-Soprano part');
  assert.match(piano5, /<voice>5<\/voice>/, 'Piano XML must include voice 5 on staff 1');
  assert.equal(new TextDecoder().decode(exportMidiBytes(res5.piece).slice(0, 4)), 'MThd');
}

console.log('PASS: test-tasks-9-13.mjs (Tasks 9-13 + carol fixes + i18n + MXL/chord MusicXML + 5-voice solver)');
