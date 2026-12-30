/**
 * MusicXML 3.1 & Standard MIDI File (.mid) Exporters
 * Supports SATB (4 separate staves) & Piano Grand Staff, accurate key/scale spelling,
 * explicit accidentals in melodic minor, and proper <tie> / <tied> tags for Species 4 syncopations.
 */
import { VOICE_NAMES } from '../theory/constants.js';
import { XML_KINDS } from '../theory/harmonyEdit.js';
import { barStepsFor, timeBounds, resolveMeter } from '../theory/meter.js';
import { spellPitch } from '../theory/key.js';

/**
 * Splits a voice's NoteSpans at barline boundaries so each measure has valid MusicXML durations & tie flags.
 */
export function sliceVoiceIntoMeasures(voiceTrack, totalMeasures, quarter = voiceTrack.stepsPerQuarter ?? 1, meter = '4/4', score = {}) {
  const barSteps = barStepsFor(meter, quarter);
  const perMeasure = Array.from({ length: totalMeasures }, () => []);

  for (let m = 0; m < totalMeasures; m++) {
    const mStart = m * barSteps;
    const mEnd = mStart + ((m === score.measures - 1 && score.finalSteps) || barSteps);
    let cursor = !m && score.pickupSteps ? barSteps - score.pickupSteps : mStart;

    for (const span of voiceTrack.notes) {
      if (span.endStep <= mStart || span.startStep >= mEnd) continue;
      const segStart = Math.max(mStart, span.startStep, cursor);
      const segEnd = Math.min(mEnd, span.endStep);
      if (segEnd <= segStart) continue;

      if (segStart > cursor) {
        emitRestSegments(perMeasure[m], cursor - mStart, segStart - cursor, quarter, barSteps, meter);
      }

      const dur = segEnd - segStart;
      const tieStop = span.startStep < mStart;
      const tieStart = span.endStep > mEnd;
      emitNoteSegments(perMeasure[m], span, segStart - mStart, dur, tieStop, tieStart, quarter, meter);
      cursor = segEnd;
    }

    if (cursor < mEnd) {
      emitRestSegments(perMeasure[m], cursor - mStart, mEnd - cursor, quarter, barSteps, meter);
    }
  }

  return perMeasure;
}

// Decompose durations (like 3 quarters) into clean MusicXML note values (dotted half, half, quarter)
function decomposeDuration(durSteps, quarter, startStepInMeasure = null, meter = '4/4') {
  const meterObj = resolveMeter(meter);
  const values = [
    { dur: 4 * quarter, type: 'whole', dot: false },
    { dur: 3 * quarter, type: 'half', dot: true },
    { dur: 2 * quarter, type: 'half', dot: false },
    ...(startStepInMeasure != null && Number.isInteger(1.5 * quarter)
      ? [{ dur: 1.5 * quarter, type: 'quarter', dot: true }] : []),
    { dur: quarter, type: 'quarter', dot: false },
    { dur: quarter / 2, type: 'eighth', dot: false },
  ];
  const out = [];
  let rem = durSteps;
  while (rem > 0) {
    const position = startStepInMeasure + durSteps - rem;
    // Keep the 4/4 midpoint visible when a dotted quarter crosses it.
    const midpoint = 2 * quarter;
    const crossesMidpoint = meterObj.hasMidpoint && rem === 1.5 * quarter && position < midpoint && position + rem > midpoint;
    const maxLength = startStepInMeasure != null && crossesMidpoint ? midpoint - position : rem;
    const value = values.find(candidate => candidate.dur <= maxLength);
    if (!value) throw new RangeError(`Notendauer ${durSteps} liegt außerhalb des Zeitrasters.`);
    out.push(value);
    rem -= value.dur;
  }
  return out;
}

function emitRestSegments(target, startStepInMeasure, durSteps, quarter, barSteps, meter = '4/4') {
  const meterObj = resolveMeter(meter);
  if (meterObj.id === '3/4' && durSteps === 3 * quarter && startStepInMeasure === 0) {
    target.push({ isRest: true, dur: 2 * quarter, type: 'half', dot: false });
    target.push({ isRest: true, dur: quarter, type: 'quarter', dot: false });
    return;
  }
  // Prefer quarter + half rests aligned to beats when starting with 3-quarter rest in 4/4 (§18: h rest + q rest)
  if (meterObj.hasMidpoint && durSteps === 3 * quarter && (startStepInMeasure % barSteps) === 0) {
    target.push({ isRest: true, dur: 2 * quarter, type: 'half', dot: false });
    target.push({ isRest: true, dur: quarter, type: 'quarter', dot: false });
    return;
  }
  if (meterObj.hasMidpoint && durSteps === 3 * quarter && (startStepInMeasure % barSteps) === quarter) {
    target.push({ isRest: true, dur: quarter, type: 'quarter', dot: false });
    target.push({ isRest: true, dur: 2 * quarter, type: 'half', dot: false });
    return;
  }
  for (const seg of decomposeDuration(durSteps, quarter, null, meter)) {
    target.push({ isRest: true, ...seg });
  }
}

function emitNoteSegments(target, span, startStepInMeasure, durSteps, tieStop, tieStart, quarter, meter = '4/4') {
  const parts = decomposeDuration(durSteps, quarter, startStepInMeasure, meter);
  parts.forEach((seg, i) => {
    const stopHere = (i === 0 && tieStop) || i > 0;
    const startHere = (i === parts.length - 1 && tieStart) || i < parts.length - 1;
    target.push({
      isRest: false,
      pitch: span.pitch,
      ...(span.spelling ? { spelling: span.spelling } : {}),
      noteIndex: span.index,
      dur: seg.dur,
      type: seg.type,
      dot: seg.dot,
      tieStop: stopHere,
      tieStart: startHere,
    });
  });
}

export function defaultKeySigAlter(letterIdx, fifths) {
  // Sharp order: F(3), C(0), G(4), D(1), A(5), E(2), B(6)
  const sharpOrder = [3, 0, 4, 1, 5, 2, 6];
  // Flat order: B(6), E(2), A(5), D(1), G(4), C(0), F(3)
  const flatOrder = [6, 2, 5, 1, 4, 0, 3];
  if (fifths > 0) {
    return sharpOrder.slice(0, fifths).includes(letterIdx) ? 1 : 0;
  }
  if (fifths < 0) {
    return flatOrder.slice(0, -fifths).includes(letterIdx) ? -1 : 0;
  }
  return 0;
}

function accidentalName(alter) {
  if (alter === 2) return 'double-sharp';
  if (alter === 1) return 'sharp';
  if (alter === 0) return 'natural';
  if (alter === -1) return 'flat';
  if (alter === -2) return 'flat-flat';
  return null;
}

function renderMeasureEventsXml(events, keyCtx, voiceNum = null, staffNum = null) {
  const fifths = keyCtx?.fifths ?? 0;
  // Track current accidental state per (step, octave) inside this measure
  const measureState = new Map();
  let xml = '';

  for (const evt of events) {
    const voiceTag = voiceNum != null ? `<voice>${voiceNum}</voice>` : '';
    const staffTag = staffNum != null ? `<staff>${staffNum}</staff>` : '';
    const dotTag = evt.dot ? '<dot/>' : '';

    if (evt.isRest) {
      xml += `<note><rest/><duration>${evt.dur}</duration>${voiceTag}<type>${evt.type}</type>${dotTag}${staffTag}</note>`;
      continue;
    }

    const sp = evt.spelling ?? spellPitch(evt.pitch, keyCtx);
    const stateKey = `${sp.step}${sp.octave}`;
    const prevAlter = measureState.has(stateKey)
      ? measureState.get(stateKey)
      : defaultKeySigAlter(sp.letterIdx, fifths);

    let accTag = '';
    if (!evt.tieStop && sp.alter !== prevAlter) {
      const accName = accidentalName(sp.alter);
      if (accName) accTag = `<accidental>${accName}</accidental>`;
    }
    measureState.set(stateKey, sp.alter);

    const alterTag = sp.alter !== 0 ? `<alter>${sp.alter}</alter>` : '';
    let tieTags = '';
    let tiedTags = '';
    if (evt.tieStop) {
      tieTags += '<tie type="stop"/>';
      tiedTags += '<tied type="stop"/>';
    }
    if (evt.tieStart) {
      tieTags += '<tie type="start"/>';
      tiedTags += '<tied type="start"/>';
    }
    const notationsTag = tiedTags ? `<notations>${tiedTags}</notations>` : '';

    xml += `<note><pitch><step>${sp.step}</step>${alterTag}<octave>${sp.octave}</octave></pitch><duration>${evt.dur}</duration>${tieTags}${voiceTag}<type>${evt.type}</type>${dotTag}${accTag}${staffTag}${notationsTag}</note>`;
  }

  return xml;
}

export function exportMusicXML(piece, format = 'satb', tenorClef = 'treble') {
  return format === 'piano' ? exportPianoXML(piece) : exportSATBXML(piece, tenorClef);
}

function measureTag(piece,m) {
  const num = m + (piece.pickupSteps ? 0 : 1);
  const implicit = !num || (piece.finalSteps && m === piece.measures-1);
  return '    <measure number="' + num + '"' + (implicit ? ' implicit="yes"' : '') + '>';
}

function harmonyXml(piece,m) {
  const {start,bar} = timeBounds(piece);
  let xml = '';
  for (const h of piece.harmonies || []) {
    if (Math.floor(h.startStep/bar) !== m || !h.chord) continue;
    const c = h.chord;
    const sp = spellPitch(60+c.rootPc,piece.keyCtx);
    const alter = sp.alter ? '<root-alter>'+sp.alter+'</root-alter>' : '';
    const offset = Math.max(0,h.startStep - Math.max(start,m*bar));
    xml += '<harmony><root><root-step>'+sp.step+'</root-step>'+alter+'</root><kind>'+XML_KINDS[c.quality]+
      '</kind><inversion>'+c.inversion+'</inversion><offset>'+offset+'</offset></harmony>';
  }
  return xml;
}

function exportSATBXML(piece, tenorClef) {
  const { measures, keyCtx, activeVoiceIds, voices } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const meterObj = resolveMeter(piece.meter);
  const fifths = keyCtx?.fifths ?? 0;

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n';
  xml += '<score-partwise version="3.1">\n  <part-list>\n';

  for (const vId of activeVoiceIds) {
    const pId = `P${vId + 1}`;
    const role = voices[vId].role;
    const roleSuffix = role === 'cantus' ? ' (C.F.)' : role === 'melody' ? ' (Melodie)' : ` (${role.toUpperCase()})`;
    xml += `    <score-part id="${pId}"><part-name>${VOICE_NAMES[vId]}${roleSuffix}</part-name></score-part>\n`;
  }
  xml += '  </part-list>\n';

  for (const vId of activeVoiceIds) {
    const pId = `P${vId + 1}`;
    const sliced = sliceVoiceIntoMeasures(voices[vId], measures, quarter, meterObj.id, piece);
    xml += `  <part id="${pId}">\n`;

    for (let m = 0; m < measures; m++) {
      xml += measureTag(piece,m);
      if (m === 0) {
        let clefXml = '<clef><sign>G</sign><line>2</line></clef>';
        if (vId === 2) clefXml = '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>';
        if ((vId === 2 && tenorClef === 'bass') || vId === 3) clefXml = '<clef><sign>F</sign><line>4</line></clef>';
        xml += `<attributes><divisions>${quarter}</divisions><key><fifths>${fifths}</fifths><mode>${keyCtx.mode === 'melodic_minor' ? 'minor' : keyCtx.mode}</mode></key><time><beats>${meterObj.beats}</beats><beat-type>${meterObj.beatType}</beat-type></time>${clefXml}</attributes>`;
      }
      if (vId === activeVoiceIds[0]) xml += harmonyXml(piece,m);
      xml += renderMeasureEventsXml(sliced[m], keyCtx);
      if (m === measures - 1) {
        xml += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
      }
      xml += '</measure>\n';
    }
    xml += '  </part>\n';
  }

  xml += '</score-partwise>\n';
  return xml;
}

function exportPianoXML(piece) {
  const { measures, keyCtx, activeVoiceIds, voices } = piece;
  const quarter = piece.stepsPerQuarter ?? 1;
  const meterObj = resolveMeter(piece.meter);
  const fifths = keyCtx?.fifths ?? 0;
  const slicedByVoice = {};
  for (const vId of activeVoiceIds) {
    slicedByVoice[vId] = sliceVoiceIntoMeasures(voices[vId], measures, quarter, meterObj.id, piece);
  }

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n';
  xml += '<score-partwise version="3.1">\n';
  xml += '<identification><miscellaneous>' + activeVoiceIds.map(id =>
    '<miscellaneous-field name="counterpoint-voice-' + (id+1) + '">' + voices[id].role + '</miscellaneous-field>'
  ).join('') + '</miscellaneous></identification>';
  xml += '  <part-list><score-part id="P1"><part-name>Counterpoint (Grand Staff)</part-name></score-part></part-list>\n';
  xml += '  <part id="P1">\n';

  for (let m = 0; m < measures; m++) {
    xml += measureTag(piece,m);
    if (m === 0) {
      xml += `<attributes><divisions>${quarter}</divisions><key><fifths>${fifths}</fifths><mode>${keyCtx.mode === 'melodic_minor' ? 'minor' : keyCtx.mode}</mode></key><time><beats>${meterObj.beats}</beats><beat-type>${meterObj.beatType}</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`;
    }
    xml += harmonyXml(piece,m);
    activeVoiceIds.forEach((vId, idx) => {
      const staffNum = (vId === 0 || vId === 1 || vId === 4) ? 1 : 2;
      const voiceNum = vId + 1;
      xml += renderMeasureEventsXml(slicedByVoice[vId][m], keyCtx, voiceNum, staffNum);
      if (idx < activeVoiceIds.length - 1) {
        xml += `<backup><duration>${slicedByVoice[vId][m].reduce((sum, evt)=>sum+evt.dur,0)}</duration></backup>`;
      }
    });
    if (m === measures - 1) {
      xml += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    }
    xml += '</measure>\n';
  }

  xml += '  </part>\n</score-partwise>\n';
  return xml;
}

/**
 * Pure-JS Standard MIDI File (.mid) Exporter (Format 1, 1 track per active voice).
 */
export function exportMidiBytes(piece, bpm = 96) {
  const {start} = timeBounds(piece);
  const ticksPerQuarter = 480;
  const ticksPerStep = ticksPerQuarter / (piece.stepsPerQuarter ?? 1);
  const usPerQuarter = Math.round(60_000_000 / bpm);

  const encodeVarLen = (val) => {
    const buf = [val & 0x7f];
    let v = val >>> 7;
    while (v > 0) {
      buf.unshift((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    return buf;
  };

  const makeChunk = (id, data) => {
    const len = data.length;
    return [
      id.charCodeAt(0), id.charCodeAt(1), id.charCodeAt(2), id.charCodeAt(3),
      (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
      ...data,
    ];
  };

  // Track 0: Tempo + Time Signature
  const meterObj = resolveMeter(piece.meter);
  const metaText = (type,text) => {
    const bytes = new TextEncoder().encode(text);
    return [0,255,type,...encodeVarLen(bytes.length),...bytes];
  };
  const tempoTrack = [
    ...(piece.pickupSteps ? metaText(1,'pickup-eighths='+piece.pickupSteps*2/(piece.stepsPerQuarter||1)) : []),
    0x00, 0xff, 0x58, 0x04, meterObj.beats, Math.round(Math.log2(meterObj.beatType)), 0x18, 0x08,
    0x00, 0xff, 0x51, 0x03,
    (usPerQuarter >>> 16) & 0xff, (usPerQuarter >>> 8) & 0xff, usPerQuarter & 0xff,
    0x00, 0xff, 0x2f, 0x00,
  ];

  const tracks = [makeChunk('MTrk', tempoTrack)];

  piece.activeVoiceIds.forEach((vId, idx) => {
    const channel = idx & 0x0f;
    const events = [];
    // Choir/organ gentle timbre: 52 = Choir Aahs (or 19 = Church Organ / 0 = Acoustic Grand)
    for (const span of piece.voices[vId].notes) {
      const startTick = (span.startStep-start) * ticksPerStep;
      const endTick = (span.endStep-start) * ticksPerStep - 12; // tiny articulation gap
      events.push({ tick: startTick, bytes: [0x90 | channel, span.pitch & 0x7f, span.role === 'cantus' ? 88 : 78] });
      events.push({ tick: Math.max(startTick + 20, endTick), bytes: [0x80 | channel, span.pitch & 0x7f, 0x00] });
    }
    events.sort((a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0));

    const role = piece.voices[vId].role;
    const trackData = [...metaText(3,VOICE_NAMES[vId]+' ('+(role==='cantus'?'C.F.':role)+')'), 0x00, 0xc0 | channel, 0x00]; // Acoustic Grand Piano for crisp contrapuntal clarity
    let lastTick = 0;
    for (const e of events) {
      const delta = Math.max(0, e.tick - lastTick);
      trackData.push(...encodeVarLen(delta), ...e.bytes);
      lastTick = e.tick;
    }
    trackData.push(0x00, 0xff, 0x2f, 0x00);
    tracks.push(makeChunk('MTrk', trackData));
  });

  const nTracks = tracks.length;
  const header = makeChunk('MThd', [
    0x00, 0x01, // Format 1
    (nTracks >>> 8) & 0xff, nTracks & 0xff,
    (ticksPerQuarter >>> 8) & 0xff, ticksPerQuarter & 0xff,
  ]);

  const totalLen = header.length + tracks.reduce((s, t) => s + t.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  out.set(header, offset);
  offset += header.length;
  for (const t of tracks) {
    out.set(t, offset);
    offset += t.length;
  }
  return out;
}
