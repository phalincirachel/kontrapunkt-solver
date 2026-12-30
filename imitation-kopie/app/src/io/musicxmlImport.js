/**
 * Flexible, Fault-Tolerant MusicXML 3.1 / Compressed .mxl Importer
 * Supports monophonic Cantus/fragments, multi-part chorales, 2-staff piano grand staves,
 * non-sequential MuseScore voice numbering, and polyphonic <chord/> de-interleaving.
 */
import { VOICE_IDS, VOICE_NAMES } from '../theory/constants.js';
import { barStepsFor, quartersPerMeasure, timeBounds } from '../theory/meter.js';
import { buildKeyContext, detectKeyFromMelody, mod12, spellPitch } from '../theory/key.js';
import { buildPiece } from '../theory/score.js';
import { checkedResult, inferHarmonies } from '../theory/checkedScore.js';
import { changeHarmony, XML_KINDS, makeChord } from '../theory/harmonyEdit.js';
import { notesHeldOverBars } from '../theory/phrase.js';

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
  // MIDI often packs sustained bass and later melodic entries into one channel.
  // Count simultaneously sounding notes, including earlier attacks still held.
  let ends = [], k = 0;
  for (const group of groups) {
    ends = ends.filter(t=>t > group.onsetQ + 1e-5);
    for (const note of group.notes) ends.push(note.onsetQ + note.durQ);
    k = Math.max(k,ends.length);
  }
  if (k === 1) return [groups.map(g => g.notes[0])];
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
    for (let t = 0; t < k; t++) if (!usedTrack[t] && tracks[t].lastEndQ <= group.onsetQ + 1e-5) availTracks.push(t);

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
            // A bass may have entered first. Track index alone is not voice order.
            const higher = tracks[cur[prev]].lastPitch;
            const lower = tracks[tIdx].lastPitch;
            if (higher != null && lower != null) {
              if (higher < lower) stepCost += 4;
            } else if (cur[prev] > tIdx) stepCost += 2;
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
      // Avoid factorial work before the track picker for dense chordal files.
      if (availTracks.length <= 5) search(0, 0);
      else bestAssign = availTracks.slice(0,unIdx.length);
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
    const adjOnsetQ = n.onsetQ + (n.onsetQ < barQuarters ? pickupOffsetQ : 0);
    let startStep = Math.round(adjOnsetQ * grid);
    let durSteps = Math.max(1, Math.round(n.durQ * grid));
    if (startStep >= maxStep) continue;
    if (startStep + durSteps > maxStep) durSteps = Math.max(1, maxStep - startStep);

    const canMerge = (held && (n.tieStop || held.tieStart) && held.pitch === n.pitch
      && held.startStep + held.durationSteps === startStep);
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
      if (held && held.startStep + held.durationSteps > span.startStep)
        throw new Error('Überlappende Noten in Takt ' + (1+Math.floor(startStep / (grid*barQuarters))) + '.');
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

export function inferPieceHarmonies(piece, candidateMeasures = null) {
  return inferHarmonies(piece,candidateMeasures);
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
export async function importMusicXML(xmlOrBytes, filename = '', options = {}) {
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
  const barLengths = [], notices = new Set(), chordEvents = [];
  const voiceHints = new Map();
  for (const field of findChildren(findDescendant(root,'miscellaneous'),'miscellaneous-field')) {
    const id = field.attrs.name?.match(/^counterpoint-voice-([1-5])$/)?.[1];
    if (id && /^(cantus|melody|sp[1-5])$/.test(field.text.trim())) voiceHints.set(Number(id),field.text.trim());
  }
  const times = parts.flatMap(part=>findChildren(part,'measure').flatMap((m,i)=>
    findChildren(m,'attributes').flatMap(a=>findChildren(a,'time').map(t=>({
      index:i, id:textOf(t,'beats')+'/'+textOf(t,'beat-type'),
    })))));
  meterId = times[0]?.id || '4/4';
  for (const t of times) {
    if (t.id !== meterId || !['4/4','3/4'].includes(t.id)) throw new Error('Takt ' + (t.index+1) + ' · ' + t.id + ' · Taktwechsel oder Taktart nicht unterstützt.');
  }
  let seqCounter = 0;

  for (const [partIdx, partNode] of parts.entries()) {
    const partId = partNode.attrs?.id || `P${partIdx + 1}`;
    const partName = partNames.get(partId) || partId;
    const measures = findChildren(partNode, 'measure');
    if (measures.length > maxBarCount) maxBarCount = measures.length;

    let divisions = 1;
    let barStartQ = 0;
    let transposeSemi = 0;
    let curBarQuarters = quartersPerMeasure(meterId);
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
        } else if (child.tag === 'harmony') {
          const r = findChild(child,'root');
          const rootStep = r && textOf(r,'root-step');
          const kind = textOf(child,'kind');
          const quality = Object.keys(XML_KINDS).find(key=>XML_KINDS[key]===kind);
          const rootPc = mod12(PC_MAP[rootStep] + Number(r && textOf(r,'root-alter') || 0));
          const inversion = Number(textOf(child,'inversion') || 0);
          const onsetQ = (tick+Number(textOf(child,'offset') || 0))/divisions;
          if (!quality || !Number.isInteger(rootPc) || !Number.isInteger(inversion) || inversion<0 ||
              inversion>(quality==='dom7'?3:2) || !Number.isInteger(onsetQ*2) || onsetQ<0 || onsetQ>=curBarQuarters ||
              findChild(child,'bass') || findChild(child,'degree')) {
            notices.add('Takt '+(mIdx+1)+' · Akkord '+kind+' nicht darstellbar, Harmonie geschätzt.');
          } else chordEvents.push({mIdx, onsetQ, rootPc, quality, inversion});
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

          if (isGrace || isCue || isUnpitched || (isHidden && !isRest)) notices.add(partName+' · Takt '+(mIdx+1)+' · Vorschlag, Stichnote oder unsichtbare Note ausgelassen.');
          if (isGrace) continue;
          const noteOnsetTick = isChord ? prevNoteOnsetTick : tick;
          if (!isChord) {
            prevNoteOnsetTick = tick;
            tick += dur;
            if (tick > maxTickInBar) maxTickInBar = tick;
          }
          maxTickInBar = Math.max(maxTickInBar, noteOnsetTick+dur);
          if (isCue || isUnpitched || isHidden || isRest || dur <= 0) continue;

          const pitchEl = findChild(child, 'pitch');
          if (!pitchEl) continue;
          const step = textOf(pitchEl, 'step').toUpperCase();
          const octave = parseInt(textOf(pitchEl, 'octave'), 10);
          const alter = parseFloat(textOf(pitchEl, 'alter') || '0');
          if (!PC_MAP.hasOwnProperty(step) || !Number.isFinite(octave)) continue;

          const soundingPitch = (octave + 1) * 12 + PC_MAP[step] + Math.round(alter) + transposeSemi;
          if (!Number.isInteger(alter) || soundingPitch < 0 || soundingPitch > 127) throw new Error(partName+' · Takt '+(mIdx+1)+' · Tonhöhe nicht darstellbar.');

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

      const actual = maxTickInBar / divisions;
      if (actual > curBarQuarters+1e-6) throw new Error(partName+' · Takt '+(mIdx+1)+' ist überfüllt.');
      if (barLengths[mIdx] && actual && Math.abs(barLengths[mIdx]-actual)>1e-6)
        notices.add('Takt '+(mIdx+1)+' · unterschiedliche Längen der Stimmen.');
      barLengths[mIdx] = Math.max(barLengths[mIdx] || 0,actual);
      barStartQ += curBarQuarters;
    }
  }

  return assembleImport({rawStreams, meterId, maxBarCount, barLengths, keyHint, chordEvents, notices, voiceHints},options);
}

// MusicXML, ABC and MIDI use the same stream separation, grid checks and role inference.
export function assembleImport({rawStreams, meterId, maxBarCount, barLengths, keyHint = {}, chordEvents = [],
  notices = new Set(), voiceHints = new Map()}, options = {}) {
  // Decompose chordal sub-voices inside each stream
  const tracksRaw = [];
  for (const stream of rawStreams.values()) {
    const subStreams = decomposeChordStream(stream.events);
    if (subStreams.length>1) notices.add(stream.partName+' · '+subStreams.length+' Stimmen aus einer Spur abgeleitet. Bitte Stimmverlauf prüfen.');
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
  const pickupQ = maxBarCount>1 && barLengths[0] < barQuarters && options.pickup !== false ? barLengths[0] : 0;
  const finalQ = maxBarCount>1 && barLengths.at(-1) < barQuarters ? barLengths.at(-1) : 0;
  const pickupOffsetQ = pickupQ ? barQuarters - pickupQ : 0;
  const lengths = grid => ({
    ...(pickupQ ? {pickupSteps:pickupQ*grid} : {}),
    ...(finalQ ? {finalSteps:finalQ*grid} : {}),
  });
  for (const [m,len] of barLengths.entries()) {
    if (m>0 && m<maxBarCount-1 && len < barQuarters) notices.add('Takt '+(m+1)+' · unvollständig, freie Zeit als Pause gelesen.');
  }
  if (![pickupQ, finalQ].every(q=>Number.isInteger(q*2))) throw new Error('Auftakt oder Schlusstakt kürzer als das Achtelraster.');
  const selectedTracks = options.tracks ? tracksRaw.filter((_,i)=>options.tracks.includes(i)) : tracksRaw;
  if (!selectedTracks.length || selectedTracks.length>5) {
    const err = new RangeError('File contains '+tracksRaw.length+' independent voices (maximum 5 supported).');
    err.tracks = tracksRaw.map(tr=>tr.partName+' · '+tr.staffNum+'/'+tr.voiceNum);
    throw err;
  }
  for (const tr of selectedTracks) for (const n of tr.notes) {
    if (![n.durQ,n.onsetQ].every(q=>Math.abs(q*2-Math.round(q*2))<1e-6)) {
      throw new RangeError(tr.partName+' · Takt '+(1+Math.floor(n.onsetQ/barQuarters))+' · Einsatz oder Dauer ('+n.durQ+' Viertel) außerhalb des Achtelrasters.');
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
      stepsPerQuarter: grid, ...lengths(grid),
      ...(meterId !== '4/4' ? { meter: meterId } : {}),
      notes: spelled,
    };
    void barSteps;
    return { kind: 'melody', notices:[...notices], draft, meter: meterId, keyHint, partName: tr.rawPartName };
  }

  // Case B: Polyphonic counterpoint (2..5 tracks)
  const needsEighthGrid = selectedTracks.some(tr =>
    tr.notes.some(n => {
      const qOn = Math.round((n.onsetQ + pickupOffsetQ) * 100) / 100;
      const qDur = Math.round(n.durQ * 100) / 100;
      return Math.abs(qOn - Math.round(qOn)) > 0.05 || Math.abs(qDur - Math.round(qDur)) > 0.05;
    })
  );
  const grid = needsEighthGrid || !Number.isInteger(finalQ) || !Number.isInteger(pickupQ) || chordEvents.some(c=>!Number.isInteger(c.onsetQ)) ? 2 : 1;
  const barSteps = barStepsFor(meterId, grid);

  // Sort tracks top-to-bottom by meanPitch (break ties by staff, voiceNum, partIdx)
  const ordered = [...selectedTracks].sort((a, b) =>
    (b.meanPitch - a.meanPitch) || (a.staffNum - b.staffNum) || (a.voiceNum - b.voiceNum) || (a.partIdx - b.partIdx)
  );
  const named = ordered.map(tr=>{
    if (voiceHints.has(tr.voiceNum)) return tr.voiceNum-1;
    const name = tr.rawPartName.toLowerCase();
    return VOICE_IDS.find(id=>name.startsWith(VOICE_NAMES[id].toLowerCase()) ||
      name.startsWith(['sopran','alt','tenor','bass','mezzosopran'][id]));
  });
  const slots = named.every(id=>id!=null) && new Set(named).size===named.length ? named : assignVoiceSlots(ordered);
  const quantizedBySlot = ordered.map((tr, i) => ({
    ...tr,
    voiceId: slots[i],
    qNotes: quantizeAndMergeNotes(tr.notes, grid, barQuarters, pickupOffsetQ, maxBarCount),
  }));

  // Detect roles
  const noteDensities = quantizedBySlot.map(tr => tr.qNotes.length / Math.max(1, maxBarCount));
  const anyMoving = noteDensities.some(d => d > 1.25);
  const explicitRoles = quantizedBySlot.map(tr=>{
    if (voiceHints.has(tr.voiceNum)) return voiceHints.get(tr.voiceNum);
    const name = tr.rawPartName;
    if (/\b(melodie|melody|solo)\b/i.test(name)) return 'melody';
    if (/\b(cantus|c\.?\s*f)\b/i.test(name)) return 'cantus';
    if (/\biso\b/i.test(name)) return 'iso';
    const sp = /\b(?:sp|species|spezies)\s*([1-5])\b/i.exec(name);
    return sp ? 'sp'+sp[1] : null;
  });
  const whole = tr => tr.qNotes.length===maxBarCount && tr.qNotes.every((n,i)=>n.startStep===i*barSteps && n.durationSteps===barSteps);
  const candidates = quantizedBySlot.map((tr,i)=>({i,role:explicitRoles[i],tr}));
  const namedCf = candidates.filter(c=>['melody','cantus'].includes(c.role));
  const possible = namedCf.length ? namedCf : candidates.filter(c=>!c.role && whole(c.tr));
  const cantusIdx = possible.length===1 ? possible[0].i : -1;
  const uncertain = selectedTracks.some(t=>t.subIdx>0) || explicitRoles.includes(null) || namedCf.length>1 || !keyHint.mode ||
    (cantusIdx>=0 && explicitRoles[cantusIdx]==='cantus' && !whole(quantizedBySlot[cantusIdx]));
  const allNotes = quantizedBySlot.flatMap(tr => tr.qNotes);
  const refTr = quantizedBySlot[cantusIdx] ?? quantizedBySlot[0];
  const bassTr = quantizedBySlot.find(tr=>tr.voiceId===VOICE_IDS.filter(id=>slots.includes(id)).at(-1));
  const keyCtx = resolveKeyFromHint(allNotes.length ? allNotes : refTr.qNotes, maxBarCount, grid, meterId, keyHint, bassTr?.qNotes);

  const voices = {};
  quantizedBySlot.forEach((tr, idx) => {
    const isCf = idx === cantusIdx;
    const role = isCf ? (explicitRoles[idx] || (whole(tr) ? 'cantus' : 'melody'))
      : /^(sp|iso)/.test(explicitRoles[idx] ?? '') ? explicitRoles[idx]
      : detectVoiceRole({ notes: tr.qNotes },barSteps,maxBarCount,false,anyMoving);
    voices[tr.voiceId] = { role, notes: tr.qNotes };
  });

  const initialPiece = buildPiece({measures:maxBarCount,keyCtx,voices,stepsPerQuarter:grid,meter:meterId,...lengths(grid)});
  const {start,end} = timeBounds(initialPiece);
  const byTime = new Map();
  for (const c of chordEvents) {
    const step = c.mIdx * barSteps + c.onsetQ * grid + (c.mIdx ? 0 : start);
    if (!Number.isInteger(step) || step<start || step>=end) {
      notices.add('Takt '+(c.mIdx+1)+' · Akkord außerhalb des Achtelrasters oder der Partitur ausgelassen.');
      continue;
    }
    const rootDeg = keyCtx.baseScalePcs.findIndex(pc=>pc===c.rootPc);
    const degree = rootDeg>=0 ? rootDeg : spellPitch(60+c.rootPc,keyCtx).letterIdx;
    const chord = makeChord(keyCtx,rootDeg>=0 ? degree : (degree-keyCtx.tonicLetterIdx+7)%7,c.quality,c.inversion,c.rootPc);
    if (step < end) byTime.set(step,chord);
  }
  // A chord that begins with a tied note of the song lies over the barline with it.
  const song = voices[refTr.voiceId].role === 'melody' ? refTr.qNotes : [];
  const held = notesHeldOverBars(song,maxBarCount,barSteps);
  const spans = [];
  for (let m=0;m<maxBarCount;m++) {
    const lo = Math.max(start,m*barSteps), hi = Math.min(end,(m+1)*barSteps);
    const times = [lo,...[...byTime.keys()].filter(s=>s>lo&&s<hi).sort((a,b)=>a-b)];
    for (const [i,t] of times.entries()) {
      const endStep = times[i+1]??hi;
      if (held[m] && t===lo && !byTime.has(t) && spans.at(-1)?.source==='file') spans.at(-1).endStep = endStep;
      else spans.push({startStep:t,endStep,source:byTime.has(t)?'file':'estimated',chord:byTime.get(t)});
    }
  }
  const halfBars = song.length && [...byTime.keys()].some(step=>step!==start && step%barSteps);
  const {piece,validation} = inferPieceHarmonies({...initialPiece,harmonies:spans,...(halfBars ? {harmonicRhythm:'half-bars'} : {})});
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
      stepsPerQuarter: 2, ...lengths(2),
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

  const data = checkedResult(piece,{imported:true, uncertain, notices:[...notices]},96,validation);
  return {
    kind: 'polyphony', notices:[...notices],
    data,
    cantusVoiceId: cantusIdx<0 ? null : refTr.voiceId,
    cantusDraft: toEditorDraft(refTr),
    importedTracks,
    meter: meterId,
  };
}
