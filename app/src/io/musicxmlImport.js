/**
 * Flexible, Fault-Tolerant MusicXML 3.1 / Compressed .mxl Importer
 * Supports monophonic Cantus/fragments, multi-part chorales, 2-staff piano grand staves,
 * non-sequential MuseScore voice numbering, and polyphonic <chord/> de-interleaving.
 */
import { VOICE_NAMES } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure, resolveMeter } from '../theory/meter.js';
import { buildKeyContext, detectKeyFromMelody, mod12, spellPitch } from '../theory/key.js';
import { buildPiece } from '../theory/score.js';
import { validatePiece } from '../validator/validator.js';
import { exportMidiBytes, exportMusicXML } from './musicxml.js';

const PC_MAP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = 'CDEFGAB';

function decodeXmlEntities(str) {
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function parseAttrs(attrStr) {
  const attrs = {};
  if (!attrStr) return attrs;
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** Lightweight, zero-dependency XML tree parser safe across Browser, Web Worker, and Node.js. */
export function parseXmlTree(xmlString) {
  const cleaned = String(xmlString || '')
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?(?:\[[\s\S]*?\]\s*)?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  let match;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match[1] !== undefined) {
      stack[stack.length - 1].text += match[1];
    } else if (match[6] !== undefined) {
      const txt = decodeXmlEntities(match[6]);
      if (txt.trim()) stack[stack.length - 1].text += txt;
    } else {
      const isClose = match[2] === '/';
      const tag = match[3];
      const selfClose = match[5] === '/';
      if (isClose) {
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tag === tag) {
            stack.length = i;
            break;
          }
        }
      } else {
        const node = { tag, attrs: parseAttrs(match[4]), children: [], text: '' };
        stack[stack.length - 1].children.push(node);
        if (!selfClose) stack.push(node);
      }
    }
  }
  return root.children.find(c => !c.tag.startsWith('#')) || root;
}

function findChild(node, tag) {
  return node?.children?.find(c => c.tag === tag) || null;
}

function findChildren(node, tag) {
  return (node?.children || []).filter(c => c.tag === tag);
}

function findDescendant(node, tag) {
  if (!node?.children) return null;
  for (const child of node.children) {
    if (child.tag === tag) return child;
    const nested = findDescendant(child, tag);
    if (nested) return nested;
  }
  return null;
}

function textOf(node, tag) {
  const child = tag ? findChild(node, tag) : node;
  if (!child) return '';
  if (child.text.trim()) return child.text.trim();
  return child.children.map(c => textOf(c, null)).join('').trim();
}

function readU16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32LE(bytes, offset) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    await writer.write(compressed);
    await writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }
  const zlib = await import('node:zlib');
  return new Uint8Array(zlib.inflateRawSync(compressed));
}

/** Extracts the MusicXML string from a compressed .mxl (ZIP) archive. */
export async function extractMusicXMLFromMxl(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('Invalid compressed MusicXML (.mxl) archive.');
  }

  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid compressed MusicXML (.mxl) directory.');

  const totalEntries = readU16LE(bytes, eocdOffset + 10);
  const cdOffset = readU32LE(bytes, eocdOffset + 16);
  const entries = new Map();
  let ptr = cdOffset;
  const decoder = new TextDecoder('utf-8');

  for (let e = 0; e < totalEntries && ptr + 46 <= bytes.length; e++) {
    if (readU32LE(bytes, ptr) !== 0x02014b50) break;
    const method = readU16LE(bytes, ptr + 10);
    const compSize = readU32LE(bytes, ptr + 20);
    const nameLen = readU16LE(bytes, ptr + 28);
    const extraLen = readU16LE(bytes, ptr + 30);
    const commentLen = readU16LE(bytes, ptr + 32);
    const localHeaderOffset = readU32LE(bytes, ptr + 42);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (readU32LE(bytes, localHeaderOffset) !== 0x04034b50) continue;
    const lhNameLen = readU16LE(bytes, localHeaderOffset + 26);
    const lhExtraLen = readU16LE(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);
    entries.set(name, { method, compSlice });
  }

  const readEntryText = async (entryName) => {
    const entry = entries.get(entryName);
    if (!entry) return null;
    if (entry.method === 0) return decoder.decode(entry.compSlice);
    if (entry.method === 8) return decoder.decode(await inflateRawBytes(entry.compSlice));
    throw new Error(`Unsupported .mxl compression method (${entry.method}).`);
  };

  let rootPath = null;
  const containerXml = await readEntryText('META-INF/container.xml');
  if (containerXml) {
    const containerTree = parseXmlTree(containerXml);
    const rootfile = findDescendant(containerTree, 'rootfile');
    if (rootfile?.attrs?.['full-path']) rootPath = rootfile.attrs['full-path'];
  }
  if (!rootPath || !entries.has(rootPath)) {
    rootPath = [...entries.keys()].find(name => !name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(name));
  }
  if (!rootPath) throw new Error('No MusicXML score found inside .mxl archive.');
  return await readEntryText(rootPath);
}

/** Decomposes <chord/> stacks inside one (part, staff, voice) stream into polyphonic sub-tracks. */
function decomposeChordStream(events) {
  if (!events.length) return [];
  const groups = [];
  const sorted = [...events].sort((a, b) => a.onsetQ - b.onsetQ || a.seq - b.seq);
  for (const ev of sorted) {
    const lastGroup = groups.at(-1);
    if (lastGroup && Math.abs(lastGroup.onsetQ - ev.onsetQ) < 1e-5) {
      lastGroup.notes.push(ev);
    } else {
      groups.push({ onsetQ: ev.onsetQ, notes: [ev] });
    }
  }
  const maxPoly = Math.max(...groups.map(g => g.notes.length));
  if (maxPoly === 1) return [groups.map(g => g.notes[0])];

  const k = Math.min(5, maxPoly);
  const tracks = Array.from({ length: k }, () => ({ lastEndQ: -1, lastPitch: null, notes: [] }));

  for (const group of groups) {
    // Highest pitch first so slot 0 naturally tracks soprano/upper voice
    const rem = [...group.notes].sort((a, b) => b.pitch - a.pitch).slice(0, k);
    const usedTrack = new Array(k).fill(false);
    const matched = new Array(rem.length).fill(-1);

    // 1. Bind tied continuations to their source sub-voice
    for (let i = 0; i < rem.length; i++) {
      if (!rem[i].tieStop) continue;
      let bestIdx = -1;
      for (let t = 0; t < k; t++) {
        if (usedTrack[t]) continue;
        if (tracks[t].lastPitch === rem[i].pitch && Math.abs(tracks[t].lastEndQ - group.onsetQ) < 0.05) {
          bestIdx = t;
          break;
        }
      }
      if (bestIdx >= 0) {
        usedTrack[bestIdx] = true;
        matched[i] = bestIdx;
      }
    }

    // 2. Assign remaining chord pitches top-to-bottom minimizing voice crossing & melodic leaps
    const unIdx = [];
    for (let i = 0; i < rem.length; i++) if (matched[i] < 0) unIdx.push(i);
    const availTracks = [];
    for (let t = 0; t < k; t++) if (!usedTrack[t]) availTracks.push(t);

    if (unIdx.length > 0) {
      let bestAssign = null;
      let bestCost = Infinity;
      const cur = new Array(unIdx.length);
      const taken = new Array(availTracks.length).fill(false);

      const search = (pos, acc) => {
        if (acc >= bestCost) return;
        if (pos === unIdx.length) {
          bestCost = acc;
          bestAssign = [...cur];
          return;
        }
        const note = rem[unIdx[pos]];
        for (let j = 0; j < availTracks.length; j++) {
          if (taken[j]) continue;
          const tIdx = availTracks[j];
          // Prefer top-to-bottom slot ordering (no artificial voice swap)
          let stepCost = tIdx * 0.01;
          for (let prev = 0; prev < pos; prev++) {
            if (cur[prev] > tIdx) stepCost += 40; // crossing penalty against upper note in same chord
          }
          if (tracks[tIdx].lastPitch != null) {
            stepCost += Math.abs(note.pitch - tracks[tIdx].lastPitch);
          } else {
            stepCost += Math.abs(pos - j) * 2;
          }
          taken[j] = true;
          cur[pos] = tIdx;
          search(pos + 1, acc + stepCost);
          taken[j] = false;
        }
      };
      search(0, 0);
      if (bestAssign) {
        bestAssign.forEach((tIdx, pos) => { matched[unIdx[pos]] = tIdx; });
      }
    }

    for (let i = 0; i < rem.length; i++) {
      const tIdx = matched[i];
      if (tIdx < 0) continue;
      const note = rem[i];
      tracks[tIdx].notes.push(note);
      tracks[tIdx].lastEndQ = note.onsetQ + note.durQ;
      tracks[tIdx].lastPitch = note.pitch;
    }
  }

  return tracks.map(t => t.notes).filter(list => list.length > 0);
}

function quantizeAndMergeNotes(rawNotes, grid, barQuarters, pickupOffsetQ, totalBars) {
  const maxStep = totalBars * barQuarters * grid;
  const quantized = [];
  let held = null;

  for (const n of rawNotes) {
    const adjOnsetQ = n.onsetQ + pickupOffsetQ;
    let startStep = Math.round(adjOnsetQ * grid);
    let durSteps = Math.max(1, Math.round(n.durQ * grid));
    if (startStep >= maxStep) continue;
    if (startStep + durSteps > maxStep) durSteps = Math.max(1, maxStep - startStep);

    const canMerge = (held && (n.tieStop || held.tieStart) && held.pitch === n.pitch
      && Math.abs((held.startStep + held.durationSteps) - startStep) <= 1);
    if (canMerge) {
      held.durationSteps = Math.max(held.durationSteps, (startStep + durSteps) - held.startStep);
      held.tieStart = n.tieStart;
    } else {
      const span = {
        pitch: n.pitch,
        startStep,
        durationSteps: durSteps,
        spelling: n.spelling,
        tieStart: n.tieStart,
      };
      // Prevent overlap with previous quantized onset
      if (held && held.startStep + held.durationSteps > span.startStep) {
        held.durationSteps = Math.max(1, span.startStep - held.startStep);
        if (held.startStep >= span.startStep) continue;
      }
      quantized.push(span);
      held = span;
    }
  }

  return quantized.map(({ pitch, startStep, durationSteps, spelling }) => ({
    pitch, startStep, durationSteps, ...(spelling ? { spelling } : {}),
  }));
}

function resolveKeyFromHint(notes, measures, quarter, meterId, keyHint, bassNotes = null) {
  const fifths = keyHint?.fifths;
  const xmlMode = (keyHint?.mode || '').toLowerCase();
  let mode = 'auto';
  if (xmlMode === 'major') mode = 'major';
  else if (xmlMode === 'minor') mode = 'melodic_minor';
  else if (['dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian'].includes(xmlMode)) mode = xmlMode;

  let tonic = 'auto';
  const majorRoots = { '-7': 11, '-6': 6, '-5': 1, '-4': 8, '-3': 3, '-2': 10, '-1': 5, 0: 0, 1: 7, 2: 2, 3: 9, 4: 4, 5: 11, 6: 6, 7: 1 };
  const majRoot = Number.isInteger(fifths) ? majorRoots[String(fifths)] : null;
  if (majRoot != null) {
    if (mode === 'minor' || mode === 'melodic_minor' || mode === 'aeolian') {
      tonic = mod12(majRoot + 9);
    } else if (mode === 'dorian') tonic = mod12(majRoot + 2);
    else if (mode === 'phrygian') tonic = mod12(majRoot + 4);
    else if (mode === 'lydian') tonic = mod12(majRoot + 5);
    else if (mode === 'mixolydian') tonic = mod12(majRoot + 7);
    else if (mode === 'major') tonic = majRoot;
  }

  // In polyphonic imports, the lowest voice carries the cadential root (§57), whereas an upper Cantus
  // (e.g. a chorale melody) may close on the 3rd or 5th. Use the bass ending + key signature to disambiguate.
  if (bassNotes?.length && (tonic === 'auto' || mode === 'auto')) {
    const bassEndPc = mod12(bassNotes.at(-1).pitch);
    if (majRoot != null && mode === 'auto') {
      const offset = mod12(bassEndPc - majRoot);
      const offsetModes = { 0: 'major', 2: 'dorian', 4: 'phrygian', 5: 'lydian', 7: 'mixolydian', 9: 'aeolian' };
      if (offset === 9) {
        const hasLeading = notes.some(n => mod12(n.pitch) === mod12(bassEndPc + 11));
        mode = hasLeading ? 'melodic_minor' : 'aeolian';
        tonic = bassEndPc;
      } else if (offsetModes[offset]) {
        mode = offsetModes[offset];
        tonic = bassEndPc;
      }
    } else if (tonic === 'auto') {
      tonic = bassEndPc;
    }
  }

  return detectKeyFromMelody(notes, measures, quarter, mode, tonic, meterId);
}

/** Picks legal diatonic chords for candidate measures (or all measures) minimizing validation issues. */
export function inferPieceHarmonies(piece, candidateMeasures = null) {
  const keyCtx = buildKeyContext(piece.keyCtx.root, piece.keyCtx.mode);
  const meterId = piece.meter || '4/4';
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(meterId, quarter);
  const baseHarmonies = (piece.harmonies && piece.harmonies.length)
    ? piece.harmonies.map(h => ({ ...h, chord: keyCtx.chords.find(c => c.label === h.label || c.id === h.chord?.id) || h.chord || keyCtx.chords[0] }))
    : Array.from({ length: piece.measures }, (_, m) => ({
      index: m,
      startStep: m * barSteps,
      endStep: (m + 1) * barSteps,
      chord: keyCtx.chords[0],
    }));

  const legalChords = keyCtx.chords.filter(c => c.quality !== 'aug' && (c.quality !== 'dim' || c.inversion === 1) && c.inversion < 2);
  const targetMeasures = candidateMeasures || Array.from({ length: piece.measures }, (_, m) => m);
  let bestPiece = buildPiece({
    measures: piece.measures,
    keyCtx,
    voices: piece.voices,
    harmonies: baseHarmonies,
    stepsPerQuarter: quarter,
    harmonicRhythm: piece.harmonicRhythm,
    meter: meterId,
    vocalRanges: piece.vocalRanges || null,
  });
  let bestVal = validatePiece(bestPiece);

  for (const m of targetMeasures) {
    const mHarmonies = bestPiece.harmonies.filter(h => h.startStep >= m * barSteps && h.startStep < (m + 1) * barSteps);
    if (mHarmonies.length !== 1) continue;
    const hIdx = bestPiece.harmonies.indexOf(mHarmonies[0]);
    const isLast = m === piece.measures - 1;
    const isPenult = m === piece.measures - 2;

    const pool = legalChords.filter(c => {
      if (isLast) return c.rootDeg === 0 && c.inversion === 0 && !c.isSeventh;
      if (!isPenult && c.isSeventh) return false;
      if (c.isSeventh && piece.numVoices < 4) return false;
      return true;
    });

    // Rank pool by how many beat-1 / measure notes belong to chord pcsSet
    const scoredPool = pool.map(c => {
      let overlap = 0;
      for (const vId of piece.activeVoiceIds) {
        const st = bestPiece.voices[vId].atStep[m * barSteps];
        if (st && c.pcsSet.has(mod12(st.pitch))) overlap += (vId === piece.activeVoiceIds.at(-1) && mod12(st.pitch) === c.bassPc ? 3 : 1);
      }
      return { c, overlap };
    }).sort((a, b) => b.overlap - a.overlap).slice(0, 8);

    for (const { c } of scoredPool) {
      if (bestPiece.harmonies[hIdx]?.chord?.id === c.id) continue;
      const nextHarmonies = bestPiece.harmonies.map((h, i) => (i === hIdx ? { ...h, chord: c } : h));
      const candPiece = buildPiece({
        measures: piece.measures,
        keyCtx,
        voices: piece.voices,
        harmonies: nextHarmonies,
        stepsPerQuarter: quarter,
        harmonicRhythm: piece.harmonicRhythm,
        meter: meterId,
        vocalRanges: piece.vocalRanges || null,
      });
      const candVal = validatePiece(candPiece);
      const better = candVal.redCount < bestVal.redCount
        || (candVal.redCount === bestVal.redCount && candVal.yellowCount < bestVal.yellowCount)
        || (candVal.redCount === bestVal.redCount && candVal.yellowCount === bestVal.yellowCount && candVal.totalCost < bestVal.totalCost);
      if (better) {
        bestPiece = candPiece;
        bestVal = candVal;
      }
    }
  }
  return { piece: bestPiece, validation: bestVal };
}

function assignVoiceSlots(tracks) {
  const count = tracks.length;
  if (count === 2) return [0, 3];
  if (count === 3) return tracks[1].meanPitch >= 60 ? [0, 1, 3] : [0, 2, 3];
  if (count === 4) return [0, 1, 2, 3];
  return [0, 4, 1, 2, 3];
}

function detectVoiceRole(track, barSteps, totalMeasures, isCantusCandidate, anyOtherMoving) {
  if (isCantusCandidate) return 'cantus';
  const notes = track.notes;
  if (!notes.length) return 'sp1';
  const hasBarCrossTie = notes.some(n => {
    const m1 = Math.floor(n.startStep / barSteps);
    const m2 = Math.floor((n.startStep + n.durationSteps - 1) / barSteps);
    return m2 > m1;
  });
  const avgPerBar = notes.length / Math.max(1, totalMeasures);
  const durs = new Set(notes.map(n => n.durationSteps));
  const minDur = Math.min(...durs);
  if (avgPerBar <= 1.05 && !hasBarCrossTie && minDur >= barSteps * 0.9) return anyOtherMoving ? 'sp1' : 'sp1';
  if (hasBarCrossTie && notes.every(n => n.durationSteps >= barSteps / 2 || n.startStep >= (totalMeasures - 1) * barSteps)) {
    return 'sp4';
  }
  const quarterStep = barSteps / quartersPerMeasure('4/4'); // rough
  void quarterStep;
  if (durs.size <= 2 && avgPerBar <= 2.2 && !hasBarCrossTie) return 'sp2';
  if (durs.size <= 2 && avgPerBar >= 2.5 && minDur >= 1) {
    // Check if strictly quarter notes vs mixed eighth/dotted
    const isEvenGrid = notes.every(n => n.durationSteps === notes[0].durationSteps || n.startStep >= (totalMeasures - 1) * barSteps);
    if (isEvenGrid && avgPerBar >= 2.5) return 'sp3';
  }
  return 'sp5';
}

/** Imports XML string or ArrayBuffer/Uint8Array (supporting .mxl) into Cantus draft or full counterpoint piece. */
export async function importMusicXML(xmlOrBytes, filename = '') {
  let xmlString;
  if (typeof xmlOrBytes === 'string') {
    xmlString = xmlOrBytes;
  } else {
    const bytes = xmlOrBytes instanceof Uint8Array ? xmlOrBytes : new Uint8Array(xmlOrBytes);
    const isZip = /\.mxl$/i.test(filename) || (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b);
    xmlString = isZip ? await extractMusicXMLFromMxl(bytes) : new TextDecoder('utf-8').decode(bytes);
  }

  const root = parseXmlTree(xmlString);
  if (!root || (root.tag !== 'score-partwise' && !findChild(root, 'part'))) {
    throw new Error('Invalid MusicXML document: missing <score-partwise>.');
  }

  const partNames = new Map();
  const partList = findChild(root, 'part-list');
  for (const sp of findChildren(partList, 'score-part')) {
    const id = sp.attrs?.id;
    if (id) partNames.set(id, textOf(sp, 'part-name') || id);
  }

  const parts = findChildren(root, 'part');
  if (!parts.length) throw new Error('No <part> elements found in MusicXML.');

  const rawStreams = new Map();
  let meterId = '4/4';
  let keyHint = { fifths: null, mode: null };
  let maxBarCount = 0;
  let bar0ElapsedQ = null;
  let seqCounter = 0;

  for (const [partIdx, partNode] of parts.entries()) {
    const partId = partNode.attrs?.id || `P${partIdx + 1}`;
    const partName = partNames.get(partId) || partId;
    const measures = findChildren(partNode, 'measure');
    if (measures.length > maxBarCount) maxBarCount = measures.length;

    let divisions = 1;
    let barStartQ = 0;
    let transposeSemi = 0;
    let curBarQuarters = 4;
    const clefs = new Map();

    for (const [mIdx, mNode] of measures.entries()) {
      let tick = 0;
      let maxTickInBar = 0;
      let prevNoteOnsetTick = 0;

      for (const child of mNode.children) {
        if (child.tag === 'attributes') {
          const divTxt = textOf(child, 'divisions');
          if (divTxt) {
            const d = Number(divTxt);
            if (Number.isFinite(d) && d > 0) divisions = d;
          }
          const keyEl = findChild(child, 'key');
          if (keyEl && keyHint.fifths == null) {
            const fifthsTxt = textOf(keyEl, 'fifths');
            if (fifthsTxt !== '') keyHint.fifths = parseInt(fifthsTxt, 10);
            const modeTxt = textOf(keyEl, 'mode');
            if (modeTxt) keyHint.mode = modeTxt;
          }
          const timeEl = findChild(child, 'time');
          if (timeEl) {
            const b = parseInt(textOf(timeEl, 'beats'), 10);
            const bt = parseInt(textOf(timeEl, 'beat-type'), 10);
            const cand = `${b}/${bt}`;
            if (cand === '3/4' || cand === '4/4') {
              meterId = cand;
              curBarQuarters = quartersPerMeasure(meterId);
            }
          }
          const transEl = findChild(child, 'transpose');
          if (transEl) {
            const chr = parseInt(textOf(transEl, 'chromatic') || '0', 10);
            const octC = parseInt(textOf(transEl, 'octave-change') || '0', 10);
            transposeSemi = chr + octC * 12;
          }
          for (const clefEl of findChildren(child, 'clef')) {
            const sNum = clefEl.attrs?.number || '1';
            clefs.set(sNum, textOf(clefEl, 'sign') || 'G');
          }
        } else if (child.tag === 'backup') {
          const dur = Number(textOf(child, 'duration') || 0);
          tick = Math.max(0, tick - dur);
        } else if (child.tag === 'forward') {
          const dur = Number(textOf(child, 'duration') || 0);
          tick += dur;
          if (tick > maxTickInBar) maxTickInBar = tick;
        } else if (child.tag === 'note') {
          const isChord = Boolean(findChild(child, 'chord'));
          const isGrace = Boolean(findChild(child, 'grace'));
          const isCue = Boolean(findChild(child, 'cue'));
          const isUnpitched = Boolean(findChild(child, 'unpitched'));
          const isHidden = child.attrs?.['print-object'] === 'no';
          const isRest = Boolean(findChild(child, 'rest'));
          const dur = Number(textOf(child, 'duration') || 0);

          if (isGrace) continue;
          const noteOnsetTick = isChord ? prevNoteOnsetTick : tick;
          if (!isChord) {
            prevNoteOnsetTick = tick;
            tick += dur;
            if (tick > maxTickInBar) maxTickInBar = tick;
          }
          if (isCue || isUnpitched || isHidden || isRest || dur <= 0) continue;

          const pitchEl = findChild(child, 'pitch');
          if (!pitchEl) continue;
          const step = textOf(pitchEl, 'step').toUpperCase();
          const octave = parseInt(textOf(pitchEl, 'octave'), 10);
          const alter = parseFloat(textOf(pitchEl, 'alter') || '0');
          if (!PC_MAP.hasOwnProperty(step) || !Number.isFinite(octave)) continue;

          const soundingPitch = (octave + 1) * 12 + PC_MAP[step] + Math.round(alter) + transposeSemi;
          if (soundingPitch < 12 || soundingPitch > 120) continue;

          const staffNum = textOf(child, 'staff') || '1';
          const voiceNum = textOf(child, 'voice') || '1';
          const streamKey = `${partIdx}:${partId}:S${staffNum}:V${voiceNum}`;

          const ties = findChildren(child, 'tie').map(t => t.attrs?.type);
          const notations = findChild(child, 'notations');
          const tieds = notations ? findChildren(notations, 'tied').map(t => t.attrs?.type) : [];
          const tieStart = ties.includes('start') || tieds.includes('start');
          const tieStop = ties.includes('stop') || tieds.includes('stop');

          const spelling = transposeSemi === 0
            ? { step, octave, letterIdx: LETTERS.indexOf(step), alter: Math.round(alter) }
            : null;

          if (!rawStreams.has(streamKey)) {
            rawStreams.set(streamKey, {
              streamKey, partIdx, partId, partName, staffNum: Number(staffNum), voiceNum: Number(voiceNum),
              clefSign: clefs.get(staffNum) || 'G', events: [],
            });
          }
          rawStreams.get(streamKey).events.push({
            onsetQ: barStartQ + noteOnsetTick / divisions,
            durQ: dur / divisions,
            pitch: soundingPitch,
            spelling,
            tieStart,
            tieStop,
            seq: seqCounter++,
          });
        }
      }

      const barActualQ = mIdx === 0 && maxTickInBar > 0 && maxTickInBar / divisions < curBarQuarters - 0.1
        ? maxTickInBar / divisions
        : curBarQuarters;
      if (mIdx === 0 && barActualQ < curBarQuarters - 0.1) bar0ElapsedQ = barActualQ;
      barStartQ += curBarQuarters;
    }
  }

  // Decompose chordal sub-voices inside each stream
  const tracksRaw = [];
  for (const stream of rawStreams.values()) {
    const subStreams = decomposeChordStream(stream.events);
    subStreams.forEach((notes, subIdx) => {
      if (!notes.length) return;
      const meanPitch = notes.reduce((s, n) => s + n.pitch, 0) / notes.length;
      tracksRaw.push({
        partIdx: stream.partIdx,
        partName: subStreams.length > 1 ? `${stream.partName} (${subIdx + 1})` : stream.partName,
        rawPartName: stream.partName,
        staffNum: stream.staffNum,
        voiceNum: stream.voiceNum,
        subIdx,
        clefSign: stream.clefSign,
        meanPitch,
        notes,
      });
    });
  }

  if (!tracksRaw.length) {
    throw new Error('No pitched notes found in MusicXML.');
  }

  const barQuarters = quartersPerMeasure(meterId);
  const pickupOffsetQ = bar0ElapsedQ != null ? barQuarters - bar0ElapsedQ : 0;

  // Guard against multi-voice orchestral scores (> 5 tracks): only pick explicitly named solo/cantus or reject
  let selectedTracks = tracksRaw;
  if (tracksRaw.length > 5) {
    const soloMatches = tracksRaw.filter(tr => /\b(cantus|c\.?\s*f\.?|melod|solo)\b/i.test(tr.rawPartName));
    if (soloMatches.length === 1) {
      selectedTracks = soloMatches;
    } else {
      throw new Error(`File contains ${tracksRaw.length} independent voices (maximum 5 supported unless a single Solo/Cantus track is marked).`);
    }
  }

  if (selectedTracks.length === 1) {
    const tr = selectedTracks[0];
    const grid = 2; // eighth-grid editor draft
    const notes = quantizeAndMergeNotes(tr.notes, grid, barQuarters, pickupOffsetQ, maxBarCount);
    const barSteps = barStepsFor(meterId, grid);
    const keyCtx = resolveKeyFromHint(notes, maxBarCount, grid, meterId, keyHint);
    const spelled = notes.map(n => ({ ...n, spelling: n.spelling || spellPitch(n.pitch, keyCtx) }));
    const draft = {
      measures: Math.max(1, maxBarCount),
      stepsPerQuarter: grid,
      ...(meterId !== '4/4' ? { meter: meterId } : {}),
      notes: spelled,
    };
    void barSteps;
    return { kind: 'melody', draft, meter: meterId, keyHint, partName: tr.rawPartName };
  }

  // Case B: Polyphonic counterpoint (2..5 tracks)
  const needsEighthGrid = selectedTracks.some(tr =>
    tr.notes.some(n => {
      const qOn = Math.round((n.onsetQ + pickupOffsetQ) * 100) / 100;
      const qDur = Math.round(n.durQ * 100) / 100;
      return Math.abs(qOn - Math.round(qOn)) > 0.05 || Math.abs(qDur - Math.round(qDur)) > 0.05;
    })
  );
  const grid = needsEighthGrid ? 2 : 1;
  const barSteps = barStepsFor(meterId, grid);

  // Sort tracks top-to-bottom by meanPitch (break ties by staff, voiceNum, partIdx)
  const ordered = [...selectedTracks].sort((a, b) =>
    (b.meanPitch - a.meanPitch) || (a.staffNum - b.staffNum) || (a.voiceNum - b.voiceNum) || (a.partIdx - b.partIdx)
  );
  const slots = assignVoiceSlots(ordered);
  const quantizedBySlot = ordered.map((tr, i) => ({
    ...tr,
    voiceId: slots[i],
    qNotes: quantizeAndMergeNotes(tr.notes, grid, barQuarters, pickupOffsetQ, maxBarCount),
  }));

  // Detect roles
  const noteDensities = quantizedBySlot.map(tr => tr.qNotes.length / Math.max(1, maxBarCount));
  const anyMoving = noteDensities.some(d => d > 1.25);
  let cantusIdx = quantizedBySlot.findIndex(tr => /\b(cantus|c\.?\s*f\.?)\b/i.test(tr.rawPartName));
  if (cantusIdx < 0) {
    cantusIdx = quantizedBySlot.findIndex(tr =>
      tr.qNotes.length === maxBarCount && tr.qNotes.every((n, idx) => n.startStep === idx * barSteps && n.durationSteps === barSteps)
    );
  }
  if (cantusIdx < 0) {
    // Fallback to soprano (index 0) as reference melody/cantus
    cantusIdx = 0;
  }

  const allNotes = quantizedBySlot.flatMap(tr => tr.qNotes);
  const refTr = quantizedBySlot[cantusIdx];
  const bassTr = quantizedBySlot.at(-1);
  const keyCtx = resolveKeyFromHint(allNotes.length ? allNotes : refTr.qNotes, maxBarCount, grid, meterId, keyHint, bassTr?.qNotes);

  const voices = {};
  quantizedBySlot.forEach((tr, idx) => {
    const isCf = idx === cantusIdx;
    const isWholeOnly = tr.qNotes.length === maxBarCount && tr.qNotes.every((n, i) => n.startStep === i * barSteps && n.durationSteps === barSteps);
    const role = isCf ? (isWholeOnly ? 'cantus' : 'melody') : detectVoiceRole({ notes: tr.qNotes }, barSteps, maxBarCount, false, anyMoving);
    voices[tr.voiceId] = { role, notes: tr.qNotes };
  });

  const initialPiece = buildPiece({
    measures: maxBarCount,
    keyCtx,
    voices,
    harmonies: [],
    stepsPerQuarter: grid,
    meter: meterId,
  });
  const { piece, validation } = inferPieceHarmonies(initialPiece);
  const nctByVoice = {};
  for (const [vId, arr] of validation.nctMap.entries()) nctByVoice[vId] = arr;

  const toEditorDraft = (tr) => {
    const scale = 2 / grid;
    const notes = tr.qNotes.map(n => ({
      pitch: n.pitch,
      startStep: n.startStep * scale,
      durationSteps: n.durationSteps * scale,
      ...(n.spelling ? { spelling: n.spelling } : {}),
    }));
    return {
      measures: maxBarCount,
      stepsPerQuarter: 2,
      ...(meterId !== '4/4' ? { meter: meterId } : {}),
      notes,
    };
  };

  const importedTracks = quantizedBySlot.map(tr => ({
    voiceId: tr.voiceId,
    role: voices[tr.voiceId].role,
    name: `${VOICE_NAMES[tr.voiceId]}${tr.rawPartName ? ` · ${tr.rawPartName}` : ''}`,
    draft: toEditorDraft(tr),
  }));

  const data = {
    piece: {
      ...piece,
      harmonies: piece.harmonies.map(h => ({
        index: h.index,
        startStep: h.startStep,
        endStep: h.endStep,
        label: h.chord.label,
        rootDeg: h.chord.rootDeg,
        quality: h.chord.quality,
        inversion: h.chord.inversion,
      })),
      keyCtx: {
        root: keyCtx.root,
        mode: keyCtx.mode,
        fifths: keyCtx.fifths,
        tonicLetterIdx: keyCtx.tonicLetterIdx,
        label: keyCtx.label,
        labelDe: keyCtx.labelDe,
        pcToDegreeInfo: Array.from(keyCtx.pcToDegreeInfo.entries()),
      },
    },
    validation: {
      ...validation,
      nctByVoice,
    },
    cantusTranspositionSemitones: 0,
    fallbackTier: validation.redCount > 0 ? 'best_effort' : (validation.yellowCount > 0 ? 'expanded' : 'strict'),
    musicalityPenalty: 0,
    elapsedMs: 0,
    xmlSatb: exportMusicXML(piece, 'satb'),
    xmlPiano: exportMusicXML(piece, 'piano'),
    midiBytes: exportMidiBytes(piece, 96),
  };

  return {
    kind: 'polyphony',
    data,
    cantusVoiceId: refTr.voiceId,
    cantusDraft: toEditorDraft(refTr),
    importedTracks,
    meter: meterId,
  };
}
