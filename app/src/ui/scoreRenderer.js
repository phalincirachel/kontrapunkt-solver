import { eighthGrid, hitAnchor, nearestGrid, paintPicks } from './staffInteraction.js';
import { lockSteps } from '../theory/locks.js';
import { quotedPassages } from '../theory/soggetto.js';
import { barStepsFor, timeBounds, barLabel } from '../theory/meter.js';
import { diatonicPos, spellPitch } from '../theory/key.js';
import { defaultKeySigAlter, sliceVoiceIntoMeasures } from '../io/musicxml.js';
import {
  getLang, nctLabel, t, voiceName,
} from './i18n.js';
import { CLEFS, bindTenorClef, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';

const STAFF_GAP = 116;
const SIGNATURES = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#'];
export const SEVERITIES = {
  red: { label: 'Verboten', order: 0 },
  yellow: { label: 'Ausnahmefall', order: 1 },
  green: { label: 'Stilhinweis', order: 2 },
  strict: { label: 'Strenger Satz', order: 3 },
};

import { bindIssueMarker, closeIssuePopup, issueAbbr, issueNoteKeys, issueOrigin } from './diagnostics.js';

function prepareMeasures(piece, key, nctByVoice, lang) {
  const tracks = piece.activeVoiceIds.map(id => {
    const voice = piece.voices[id];
    return sliceVoiceIntoMeasures(voice, voice.availableMeasures ?? piece.measures, piece.stepsPerQuarter ?? 1, piece.meter || '4/4', piece);
  });
  return Array.from({ length: piece.measures }, (_, index) => {
    const accidentalBeats = new Set();
    const wideLabelBeats = new Set();
    const beats = new Set();
    const voices = tracks.map((track, voiceIndex) => {
      let beat = index ? 0 : timeBounds(piece).start;
      const accidentals = new Map();
      return (track[index] ?? []).map(event => {
        const start = beat;
        beats.add(start);
        beat += event.dur;
        if (event.isRest) return { event, start };
        const pitch = event.spelling ?? spellPitch(event.pitch, key);
        const letter = `${pitch.step}${pitch.octave}`;
        const previous = accidentals.get(letter) ?? defaultKeySigAlter(pitch.letterIdx, key.fifths);
        const accidental = !event.tieStop && pitch.alter !== previous ? pitch.alter : null;
        if (!event.tieStop) accidentals.set(letter, pitch.alter);
        if (accidental != null) accidentalBeats.add(start);
        const nct = nctByVoice[piece.activeVoiceIds[voiceIndex]]?.[event.noteIndex];
        const label = !event.tieStop && nctLabel(nct?.type, lang);
        if (label && label.length > 2) wideLabelBeats.add(start);
        return { event, start, pitch, accidental, label };
      });
    });
    const isPickup = index === 0 && Boolean(piece.pickupSteps);
    const contentWidth = Math.max(24, beats.size * 20 + accidentalBeats.size * 12);
    const width = isPickup
      ? Math.max(46, 22 + contentWidth + wideLabelBeats.size * 10)
      : Math.max(82, 52 + beats.size * 21 + accidentalBeats.size * 12 + wideLabelBeats.size * 10);
    return { index, voices, width, contentWidth };
  });
}

// The empty "+" bar behind the score: writing into it appends a bar.
function placeholderMeasure(piece) {
  const [events] = sliceVoiceIntoMeasures({ notes: [] }, 1, piece.stepsPerQuarter ?? 1, piece.meter || '4/4');
  let beat = 0;
  const rests = events.map(event => {
    const start = beat;
    beat += event.dur;
    return { event, start };
  });
  return {
    index: piece.measures, placeholder: true, voices: piece.activeVoiceIds.map(() => rests),
    width: 52 + rests.length * 21, contentWidth: rests.length * 20,
  };
}

function wrapMeasures(measures, width, headerWidth) {
  const systems = [];
  let line = [];
  let used = headerWidth;
  for (const measure of measures) {
    if (line.length && used + measure.width > width) {
      systems.push({ line, used });
      line = [];
      used = headerWidth;
    }
    line.push(measure);
    used += measure.width;
  }
  systems.push({ line, used });
  return systems;
}

function addText(svg, x, y, value, className) {
  svg.append(svgElement('text', { x, y, class: className }, value));
}

function moveCursor(cursor, x) {
  cursor.setAttribute('x', x - 5);
  cursor.removeAttribute('visibility');
}

export function renderScore(container, piece, validation, onSelectIssue = null, preview = null, openRule = null, editChord = null, locks = [], addBar = null) {
  if (!preview) closeIssuePopup();
  let selectedIssue;
  const marker = (node, list) => bindIssueMarker(node, piece, list, onSelectIssue, openRule,
    issue => paintNotes(issue ?? selectedIssue));
  const { StaveTie, StaveConnector, Barline, Voice } = globalThis.Vex.Flow;
  const lang = getLang();
  const meterId = piece.meter || '4/4';
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = barStepsFor(meterId, quarter);
  const key = { ...piece.keyCtx, pcToDegreeInfo: new Map(piece.keyCtx.pcToDegreeInfo) };
  const measures = prepareMeasures(piece, key, validation?.nctByVoice || {}, lang);
  if (!preview && addBar) measures.push(placeholderMeasure(piece));
  const issuesAtStep = new Map();
  const noteColors = new Map();
  const noteGroups = [];
  const allScoreIssues = [...(validation?.violations ?? []), ...(validation?.strictNotes ?? [])];
  for (const issue of allScoreIssues) {
    if (issue.step == null) continue;
    for (const key of issueNoteKeys(piece, issue, validation)) {
      const current = noteColors.get(key);
      if (!current || SEVERITIES[issue.severity].order < SEVERITIES[current].order) {
        noteColors.set(key, issue.severity);
      }
    }
    let list = issuesAtStep.get(issue.step);
    if (!list) {
      list = [];
      issuesAtStep.set(issue.step, list);
    }
    list.push(issue);
  }
  for (const list of issuesAtStep.values()) {
    list.sort((a, b) => SEVERITIES[a.severity].order - SEVERITIES[b.severity].order);
  }
  const bounds = timeBounds(piece);
  const harmonies = new Map((piece.harmonies || []).map(h=>[Math.max(bounds.start,h.startStep),h.chord?.label ?? h.label]));
  const innerWidth = Math.max(275, container.clientWidth - 2);
  const labelWidth = 72;
  const headerWidth = 63 + (preview ? 6 : Math.abs(key.fifths)) * 11;
  const rightMargin = 15;
  const previewMeasureWidth = 184;
  if (preview) measures.forEach(measure => {
    measure.width = quarter === 1 ? previewMeasureWidth : Math.max(previewMeasureWidth, measure.width);
  });
  if (measures[0]) measures[0].width += piece.pickupSteps ? 22 : 24;
  const staffWidth = innerWidth - labelWidth - rightMargin;
  const systems = wrapMeasures(measures, staffWidth, headerWidth);
  const locations = [];
  const fragment = document.createDocumentFragment();
  const previewSystems = [];

  for (const { line, used } of systems) {
    const first = line[0].index;
    const last = line.at(-1).index;
    const voiceIds = piece.activeVoiceIds;
    // Keep systems in place and only re-engrave those whose music or layout changed.
    const signature = preview && JSON.stringify([
      staffWidth, meterId, key.fifths, piece.measures,
      voiceIds.map(id => [id, piece.voices[id].role]),
      line, line.map(measure => Array.from({ length: barSteps }, (_, step) => harmonies.get(measure.index * barSteps + step))),
    ]);
    const previous = preview?.systems[previewSystems.length];
    if (previous?.signature === signature) {
      previewSystems.push(previous);
      continue;
    }

    const system = document.createElement('div');
    system.className = 'score-system';
    const searchMarkers = [];
    let maxIssueStack = 0;
    for (let s = first * barSteps; s < (last + 1) * barSteps; s++) {
      const len = issuesAtStep.get(s)?.length || 0;
      if (len > maxIssueStack) maxIssueStack = len;
    }
    const baseBottomY = 114 + (voiceIds.length - 1) * STAFF_GAP;
    const height = baseBottomY + 8 + (maxIssueStack > 0 ? 6 + maxIssueStack * 16 : 0);
    const { context, svg } = createNotationSurface(system, Math.max(staffWidth, used) + labelWidth + rightMargin, height);
    svg.setAttribute('role', preview ? 'img' : 'group');
    svg.setAttribute('aria-label', t(preview ? 'scoreAriaPreview' : 'scoreAriaSingle', { first: first + 1, last: last + 1 }, lang));
    const overlayHeight = baseBottomY - 29;
    const focus = svgElement('rect', { y: 20, width: 23, height: overlayHeight, rx: 4, class: 'score-focus', visibility: 'hidden' });
    const origin = focus.cloneNode(false);
    const playback = svgElement('rect', { y: 31, width: 23, height: baseBottomY - 40, rx: 4, class: 'score-playback', visibility: 'hidden' });
    const editRangeLayer = !preview ? svgElement('g', { class: 'editor-range-layer' }) : null;
    const editSelection = !preview ? svgElement('rect', { rx: 4, class: 'editor-selection', visibility: 'hidden' }) : null;
    const editCaret = !preview ? svgElement('line', { class: 'editor-caret', visibility: 'hidden' }) : null;
    const editGhost = !preview ? svgElement('ellipse', { rx: 6, ry: 4.2, class: 'editor-ghost', visibility: 'hidden' }) : null;
    if (!preview) {
      svg.prepend(editRangeLayer, editSelection, focus, origin, playback);
      svg.append(editCaret, editGhost);
    }

    let x = labelWidth;
    const isPickupLine = first === 0 && Boolean(piece.pickupSteps);
    const stretchCount = isPickupLine && line.length > 1 ? line.length - 1 : line.length;
    const extraWidth = Math.max(0, Math.min(24, (staffWidth - used) / stretchCount));
    const previousNotes = new Map();
    const systemMeasures = [];
    let systemVoiceRows = null;
    for (const measure of line) {
      const firstInSystem = measure.index === first;
      const isPickupBar = measure.index === 0 && Boolean(piece.pickupSteps);
      const barExtra = isPickupBar && line.length > 1 ? 0 : extraWidth;
      const width = measure.width + barExtra + (firstInSystem ? headerWidth : 0);
      if (preview) {
        const marker = svgElement('rect', {
          x, y: 19, width, height: baseBottomY - 38,
          class: 'score-search-focus', visibility: 'hidden',
        });
        svg.prepend(marker);
        searchMarkers.push({ index: measure.index, marker });
      }
      const staves = voiceIds.map((id, i) => {
        const stave = createStave(x, STAFF_GAP * i, width, firstInSystem ? CLEFS[id] : null,
          firstInSystem ? SIGNATURES[key.fifths + 6] : null, measure.index === 0 ? meterId : null);
        if (measure.index === piece.measures - 1) stave.setEndBarType(Barline.type.END);
        if (firstInSystem) {
          const isCantus = piece.voices[id].role === 'cantus';
          const fixedLabel = isCantus ? 'Cantus' : piece.voices[id].role === 'melody' ? t('scoreFixedLabel', {}, lang) : '';
          addText(svg, 13, stave.getYForLine(2) - (fixedLabel ? 3 : 0), voiceName(id, lang), 'score-voice');
          if (fixedLabel) addText(svg, 13, stave.getYForLine(2) + 12, fixedLabel, 'score-cantus');
        }
        stave.setContext(context).draw();
        if (firstInSystem && id === 2 && !preview) bindTenorClef(svg,stave,lang);
        return stave;
      });
      if (!preview && !systemVoiceRows) {
        systemVoiceRows = voiceIds.map((id, i) => {
          const st = staves[i];
          const clef = CLEFS[id];
          const baseline = st.getYForLine(4);
          const stepHeight = st.getSpacingBetweenLines() / 2;
          const rowTop = i === 0 ? 18 : (staves[i - 1].getYForLine(4) + st.getYForLine(0)) / 2;
          const rowBottom = i === voiceIds.length - 1 ? baseBottomY : (baseline + staves[i + 1].getYForLine(0)) / 2;
          return {
            voiceId: id,
            clef,
            baseline,
            stepHeight,
            rowTop,
            rowBottom,
            pitchY: pos => baseline - (pos - clef.bottom) * stepHeight,
          };
        });
      }
      if (firstInSystem && staves.length > 1) {
        new StaveConnector(staves[0], staves.at(-1)).setType(StaveConnector.type.SINGLE_LEFT).setContext(context).draw();
      }
      const notes = measure.voices.map((events, i) => events.map(({ event, pitch, accidental }) => createStaveNote(CLEFS[voiceIds[i]], event, pitch, accidental)));
      if (measure.placeholder) {
        for (const note of notes.flat()) note.setStyle({ fillStyle: '#9aa59f', strokeStyle: '#9aa59f' });
      }
      const voices = [];
      const stavesWithNotes = [];
      notes.forEach((tickables, i) => {
        if (!tickables.length) return;
        voices.push(new Voice(meterId).setStrict(false).addTickables(tickables));
        stavesWithNotes.push(staves[i]);
      });
      formatVoices(voices, stavesWithNotes, context, isPickupBar ? { alignRightWidth: measure.contentWidth } : undefined);

      const beatPositions = new Map();
      const anchorsByVoice = {};
      const voiceFootprints = voiceIds.map(() => new Map());
      voiceIds.forEach(id => { anchorsByVoice[id] = []; });
      measure.voices.forEach((events, voiceIndex) => {
        const id = voiceIds[voiceIndex];
        let prevLabel = null;
        events.forEach(({ event, start, accidental, label }, eventIndex) => {
          const note = notes[voiceIndex][eventIndex];
          const noteX = note.getAbsoluteX();
          const noteCenter = noteX + note.getGlyphWidth() / 2;
          const noteY = note.getYs?.()?.[0] ?? staves[voiceIndex].getYForLine(2);
          beatPositions.set(start, noteX);
          anchorsByVoice[id].push({
            step: start,
            x: noteCenter,
            y: noteY,
            hasAccidental: accidental != null,
            event,
          });
          if (event.isRest) return;
          if (validation) {
            const group = svg.getElementById('vf-' + note.getAttribute('id'));
            if (group) noteGroups.push({group, key: id + ':' + event.noteIndex});
          }
          if (event.tieStop) {
            new StaveTie({ first_note: previousNotes.get(id), last_note: note }).setContext(context).draw();
          }
          if (event.tieStart && measure.index === last) {
            new StaveTie({ first_note: note }).setContext(context).draw();
          }
          previousNotes.set(id, note);
          const stemExtents = note.hasStem() ? Object.values(note.getStemExtents()) : [noteY];
          const stemBottom = Math.max(...stemExtents);
          const stemTop = Math.min(...stemExtents);
          let labelY = null;
          if (label) {
            labelY = Math.max(staves[voiceIndex].getYForLine(4) + 22, stemBottom + 12, noteY + 14);
            const halfW = label.length * 3.1;
            if (prevLabel && (noteX + 6 - halfW) < prevLabel.rightX + 2 && Math.abs(labelY - prevLabel.y) < 11) {
              labelY = Math.max(labelY, prevLabel.y + 11);
            }
            addText(svg, noteX + 6, labelY, label, 'score-nct');
            prevLabel = { rightX: noteX + 6 + halfW, y: labelY };
          }
          const fp = {
            bottomY: Math.max(stemBottom, noteY + 6, labelY ? labelY + 2 : 0),
            topY: Math.min(stemTop, noteY - 6),
          };
          for (let b = start; b < start + event.dur; b++) {
            voiceFootprints[voiceIndex].set(b, fp);
          }
        });
      });
      const firstBeat = measure.index ? 0 : bounds.start;
      const firstNote = beatPositions.get(firstBeat);
      if (measure.placeholder) {
        const add = svgElement('text', { x: firstNote + 6, y: 16, class: 'score-measure score-add-bar',
          role: 'button', tabindex: '0', 'aria-label': t('addBar', {}, lang) }, '+');
        add.onpointerdown = e => e.stopPropagation();
        add.onclick = e => { e.stopPropagation(); addBar(); };
        add.onkeydown = e => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addBar(); }
        };
        svg.append(add);
        for (const stave of staves) {
          const left = stave.getNoteStartX() - 3;
          svg.append(svgElement('rect', { x: left, y: stave.getYForLine(0) - 7, width: x + width - left - 4,
            height: 54, rx: 5, class: 'editor-empty' }));
        }
      } else if (!(piece.pickupSteps && measure.index === 0)) {
        addText(svg, firstNote + 6, 14, barLabel(piece, measure.index, lang), 'score-measure');
      }
      // A sustained texture may have no glyph at a beat. Interpolate between engraved onsets for the cursor.
      beatPositions.set(barSteps, x + width - 8);
      if (piece.finalSteps && measure.index === piece.measures-1) beatPositions.set(piece.finalSteps,x+width-8);
      let previousBeat = firstBeat;
      const stepX = Array(firstBeat).fill(firstNote);
      for (let beat = firstBeat; beat < barSteps; beat++) {
        if (beatPositions.has(beat)) previousBeat = beat;
        let nextBeat = beat + 1;
        while (!beatPositions.has(nextBeat)) nextBeat++;
        const fraction = (beat - previousBeat) / (nextBeat - previousBeat);
        const beatX = beatPositions.get(previousBeat) + fraction * (beatPositions.get(nextBeat) - beatPositions.get(previousBeat));
        stepX.push(beatX);
        const step = measure.index * barSteps + beat;
        if (step >= bounds.end) continue;
        locations[step] = { x: beatX, system, focus, origin, playback };
        const harmony = harmonies.get(step);
        if (harmony) {
          const locked=locks.some(l=>{
            if (l.voice!=='chord') return false;
            const [a,b]=lockSteps(piece,l);
            return step>=a && step<b;
          });
          const label = svgElement('text',{x:beatX+6,y:baseBottomY-4,class:'score-harmony'},harmony);
          if (editChord) {
            label.setAttribute('role','button');
            label.setAttribute('tabindex','0');
            label.setAttribute('aria-label',(lang==='de'?'Akkord bearbeiten · ':'Edit chord · ')+harmony+(locked?(lang==='de'?' (fixiert)':' (locked)'):''));
            label.onpointerdown = e=>e.stopPropagation();
            label.onclick = e=>{ e.stopPropagation(); editChord(step); };
            label.onkeydown = e=>{
              e.stopPropagation();
              if (e.key==='Enter'||e.key===' ') { e.preventDefault(); editChord(step); }
            };
          }
          svg.append(label);
          if (locked) {
            const lockW = Math.max(14, harmony.length * 7.5 + 4);
            svg.append(svgElement('rect',{x:beatX+6-lockW/2,y:baseBottomY-1,width:lockW,height:3,rx:1.5,class:'score-lock'}));
          }
        }
        const stepIssues = issuesAtStep.get(step);
        if (stepIssues && stepIssues.length > 0) {
          const topSeverity = stepIssues[0].severity;
          const dot = svgElement('circle', { cx: beatX + 6, cy: 25, r: 3.2, class: `score-issue severity-${topSeverity}` });
          marker(dot, stepIssues);
          svg.append(dot);

          // Mark affected voices directly under their staff line
          const voiceSev = new Map();
          for (const is of stepIssues) {
            for (const vId of (is.voices || [])) {
              const prev = voiceSev.get(vId);
              if (!prev || SEVERITIES[is.severity].order < SEVERITIES[prev.severity].order) {
                voiceSev.set(vId, is);
              }
            }
          }
          for (const [vId, vIssue] of voiceSev.entries()) {
            const vIdx = voiceIds.indexOf(vId);
            if (vIdx < 0) continue;
            const fp = voiceFootprints[vIdx].get(beat);
            const staffBot = staves[vIdx].getYForLine(4);
            const staffTop = staves[vIdx].getYForLine(0);
            let vDotY = Math.max(staffBot + 12, fp ? fp.bottomY + 8 : 0);
            if (vIdx === voiceIds.length - 1) {
              if (harmony && vDotY > baseBottomY - 19) {
                vDotY = Math.min(staffTop - 8, fp ? fp.topY - 8 : staffTop - 8);
              }
            } else {
              vDotY = Math.min(vDotY, staffBot + 46);
            }
            const vDot = svgElement('circle', {
              cx: beatX + 6,
              cy: vDotY,
              r: 2.6,
              class: `score-issue severity-${vIssue.severity}`,
            });
            marker(vDot, stepIssues.filter(issue => issue.voices.includes(vId)));
            svg.append(vDot);
          }

          // Render ALL violations at this beat directly below the notes/harmony row (never overwriting!)
          stepIssues.forEach((issue, rowIdx) => {
            const chipY = baseBottomY + 4 + rowIdx * 16;
            const labelTxt = issueAbbr(issue,lang);
            const chipW = Math.max(20, labelTxt.length * 5.6 + 6);
            const g = svgElement('g', { class: `score-issue-chip severity-${issue.severity}` });
            g.append(
              svgElement('rect', { x: beatX + 6 - chipW / 2, y: chipY, width: chipW, height: 13, rx: 3 }),
              svgElement('text', { x: beatX + 6, y: chipY + 9.5 }, labelTxt),
            );
            marker(g, [issue]);
            svg.append(g);
          });
        }
      }
      if (!preview) {
        systemMeasures.push({
          measure: measure.index,
          left: x,
          right: x + width,
          stepX,
          anchorsByVoice,
          editorX:eighthGrid({stepX:stepX.map(px=>px+6),right:x+width},quarter),
        });
      }
      x += width;
    }
    if (preview) previewSystems.push({ signature, system, searchMarkers });
    else {
      fragment.append(system);
      previewSystems.push({
        svg,
        systemEl: system,
        firstMeasure: first,
        lastMeasure: last,
        voiceRows: systemVoiceRows,
        measures: systemMeasures,
        editRangeLayer,
        editSelection,
        editCaret,
        editGhost,
      });
    }
  }

  if (preview) {
    const [first, last] = preview.focus;
    let activeMarker;
    previewSystems.forEach(({ system, searchMarkers }, i) => {
      const current = container.children[i];
      if (!current) container.append(system);
      else if (current !== system) current.replaceWith(system);
      for (const { index, marker } of searchMarkers) {
        if (index >= first && index <= last) {
          marker.setAttribute('class', `score-search-focus ${preview.outcome}`);
          marker.removeAttribute('visibility');
          if (index === first) activeMarker = marker;
        } else {
          marker.setAttribute('visibility', 'hidden');
        }
      }
    });
    while (container.children.length > previewSystems.length) container.lastElementChild.remove();
    // Follow the active bar inside the preview without moving the page,
    // unless the viewer has released the camera.
    if (activeMarker && preview.follow !== false) {
      const area = container.getBoundingClientRect();
      const bar = activeMarker.getBoundingClientRect();
      const height = container.clientHeight;
      if (bar.top < area.top || bar.bottom > area.top + height) {
        container.scrollTop += bar.top - area.top - Math.max(0, (height - bar.height) / 2);
      }
      if (bar.left < area.left || bar.right > area.left + container.clientWidth) {
        container.scrollLeft += bar.left - area.left - Math.max(0, (container.clientWidth - bar.width) / 2);
      }
    }
    return previewSystems;
  }
  container.replaceChildren(fragment);

  function updateCursor(kind, previous, step, follow, severity) {
    const next = locations[step];
    if (previous && previous[kind] !== next?.[kind]) previous[kind].setAttribute('visibility', 'hidden');
    if (next) {
      if (severity) next[kind].setAttribute('class', `score-focus severity-${severity}`);
      moveCursor(next[kind], next.x);
      if (follow) {
        next.system.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    return next;
  }

  const systemGeomList = preview ? [] : previewSystems;
  const passages = preview ? [] : quotedPassages(piece);
  if (passages.length) {
    const leadPassage = passages.find(p => piece.voices[p.voice]?.role === 'melody') ?? passages[0];
    const leadFirst = (piece.voices[leadPassage.voice]?.notes ?? []).find(n => n.startStep >= leadPassage.startStep);
    const ivNames = { 0: ['Oktave', 'octave'], 3: ['Quarte', 'fourth'], 4: ['Quinte', 'fifth'] };
    const entryTooltip = (passage) => {
      const isLead = passage === leadPassage;
      const barNum = barLabel(piece, Math.floor(passage.startStep / barSteps), lang);
      const who = `${voiceName(passage.voice, lang)} · ${t('barWord', {}, lang)} ${barNum}`;
      if (isLead) return (lang === 'de' ? 'Thema · ' : 'Subject · ') + who;
      const first = (piece.voices[passage.voice]?.notes ?? []).find(n => n.startStep >= passage.startStep);
      const diff = leadFirst && first ? diatonicPos(first.pitch, key) - diatonicPos(leadFirst.pitch, key) : 0;
      const dir = diff > 0 ? (lang === 'de' ? 'höher' : 'higher') : (lang === 'de' ? 'tiefer' : 'lower');
      const mod = Math.abs(diff) % 7;
      const iv = diff === 0
        ? (lang === 'de' ? 'Einklang' : 'unison')
        : ivNames[mod]
          ? `${ivNames[mod][lang === 'de' ? 0 : 1]} ${dir}`
          : '';
      return `Imitation · ${who}${iv ? ` (${iv})` : ''}`;
    };

    for (const passage of passages) {
      const { voice, startStep, endStep } = passage;
      const matchingCells = getCellsForVoice(voice).filter(cell => {
        const first = cell.measure * barSteps;
        return first < endStep && first + barSteps > startStep;
      });
      const bySystem = new Map();
      for (const cell of matchingCells) {
        let list = bySystem.get(cell.svg);
        if (!list) { list = []; bySystem.set(cell.svg, list); }
        list.push(cell);
      }
      const isLead = passage === leadPassage;
      for (const [svg, cells] of bySystem.entries()) {
        const firstCell = cells[0];
        const lastCell = cells.at(-1);
        const firstBarStart = firstCell.measure * barSteps;
        const lastBarStart = lastCell.measure * barSteps;
        const isEntryStart = startStep >= firstBarStart && startStep < firstBarStart + barSteps;
        const startOff = Math.max(0, Math.floor(startStep - firstBarStart));
        const endOff = Math.ceil(endStep - lastBarStart);
        const startAnchor = isEntryStart ? firstCell.anchors.find(a => a.step === startOff && !a.event?.isRest) : null;
        const x1 = (firstCell.stepX[startOff] ?? firstCell.left) - (startAnchor?.hasAccidental ? 14 : 6);
        const x2 = endStep >= lastBarStart + barSteps
          ? lastCell.right - 3
          : (lastCell.stepX[endOff] ?? lastCell.right) - 7;
        const staffTop = firstCell.baseline - 8 * firstCell.stepHeight;
        const staffH = 8 * firstCell.stepHeight;
        const bandY = staffTop - 5;
        const bandH = staffH + 10;
        const bandW = Math.max(16, x2 - x1);

        svg.prepend(svgElement('rect', {
          x: x1, y: bandY, width: bandW, height: bandH, rx: 4,
          class: isLead ? 'score-imitation-band score-imitation-lead' : 'score-imitation-band',
        }));

        if (isEntryStart) {
          const mark = svgElement('g', {
            class: isLead ? 'score-imitation-entry score-imitation-lead' : 'score-imitation-entry',
          });
          mark.append(
            svgElement('title', {}, entryTooltip(passage)),
            svgElement('rect', { x: x1, y: bandY, width: 2.6, height: bandH, rx: 1.3, class: 'score-imitation-bar' }),
            svgElement('path', {
              d: `M${x1} ${bandY - 6.5}L${x1 + 7} ${bandY - 3}L${x1} ${bandY + 0.5}Z`,
              class: 'score-imitation-flag',
            }),
          );
          svg.append(mark);
        }
      }
    }
  }

  for (const lock of locks) {
    if (lock.voice==='chord') continue;
    const [a,b]=lockSteps(piece,lock);
    for (const cell of getCellsForVoice(lock.voice)) {
      const first=cell.measure*barSteps;
      if (first>=b || first+barSteps<=a) continue;
      const left=cell.stepX[Math.max(0,Math.floor(a-first))] ?? cell.left;
      const right=cell.stepX[Math.ceil(b-first)] ?? cell.right;
      cell.svg.append(svgElement('rect',{x:left,y:cell.baseline+9,width:Math.max(8,right-left-3),height:4,rx:2,class:'score-lock'}));
    }
  }

  function hitTest(svg, pt) {
    const sys = systemGeomList.find(s => s.svg === svg);
    if (!sys || !pt) return null;
    const cell = sys.measures.find(m => pt.x >= m.left && pt.x <= m.right)
      || (pt.x < sys.measures[0].left ? sys.measures[0] : sys.measures.at(-1));
    if (!cell) return null;
    const voiceRow = sys.voiceRows.find(vr => pt.y >= vr.rowTop && pt.y <= vr.rowBottom)
      || sys.voiceRows.reduce((best, vr) => (
        Math.abs((vr.rowTop + vr.rowBottom) / 2 - pt.y) < Math.abs((best.rowTop + best.rowBottom) / 2 - pt.y) ? vr : best
      ));
    if (!voiceRow) return null;
    const position = voiceRow.clef.bottom + Math.round((voiceRow.baseline - pt.y) / voiceRow.stepHeight);
    const anchors = cell.anchorsByVoice[voiceRow.voiceId] || [];
    if (pt.x < cell.left || pt.x > cell.right || pt.y < voiceRow.rowTop || pt.y > voiceRow.rowBottom) return null;
    const hitNote = hitAnchor(anchors,pt.x,pt.y);
    const scale = 2/quarter;
    const base = cell.measure*barSteps;
    const lo = Math.max(0,bounds.start-base)*scale;
    const hi = Math.min(barSteps,(cell.measure>=piece.measures ? base+barSteps : bounds.end)-base)*scale;
    const editorOffset = nearestGrid(cell.editorX,pt.x,lo,hi);
    const offset = hitNote?.step ?? Math.floor(editorOffset/scale);
    return {systemGeom:sys,cell,voiceRow,voiceId:voiceRow.voiceId,measure:cell.measure,offset,
      step:base+offset,position,hitNote,editorOffset,lo,hi};
  }

  function getCellsForVoice(voiceId, targetSvg = null) {
    const out = [];
    for (const sys of systemGeomList) {
      if (targetSvg && sys.svg !== targetSvg) continue;
      const vr = sys.voiceRows.find(r => r.voiceId === voiceId);
      if (!vr) continue;
      for (const m of sys.measures) {
        out.push({
          measure: m.measure,
          left: m.left,
          right: m.right,
          rowTop: vr.rowTop,
          rowHeight: vr.rowBottom - vr.rowTop,
          stepX: m.stepX,
          editorX:m.editorX,
          anchors: m.anchorsByVoice[voiceId] || [],
          baseline: vr.baseline,
          stepHeight: vr.stepHeight,
          pitchY: vr.pitchY,
          svg: sys.svg,
        });
      }
    }
    return out;
  }

  function setEditSelection(sel) {
    for (const sys of systemGeomList) {
      sys.editRangeLayer?.replaceChildren();
      sys.editSelection?.setAttribute('visibility', 'hidden');
      sys.editCaret?.setAttribute('visibility', 'hidden');
      sys.editGhost?.setAttribute('visibility', 'hidden');
    }
    if (!sel || sel.voiceId == null) return;
    if (sel.picks?.length) {
      for (const sys of systemGeomList) {
        for (const cell of sys.measures) {
          for (const id of piece.activeVoiceIds) {
            paintPicks(sys.editRangeLayer,cell.anchorsByVoice[id],sel.picks,id,cell.measure*barSteps*2/quarter,2/quarter);
          }
        }
      }
      return;
    }
    const { voiceId, step, selStart, selEnd, mode, ghostStep, ghostPosition } = sel;
    const hasRange = selStart != null && selEnd != null && selEnd > selStart;

    for (const sys of systemGeomList) {
      const vr = sys.voiceRows.find(r => r.voiceId === voiceId);
      if (!vr) continue;
      if (hasRange) {
        for (const cell of sys.measures) {
          const barStart = cell.measure * barSteps;
          const barEnd = barStart + barSteps;
          if (selEnd <= barStart || selStart >= barEnd) continue;
          const s = Math.max(selStart, barStart) - barStart;
          const e = Math.min(selEnd, barEnd) - barStart;
          const x1 = s === 0 ? cell.left + 2 : cell.stepX[s] - 7;
          const x2 = e === barSteps ? cell.right - 2 : cell.stepX[e] - 7;
          // Whole-bar clipboard and deletion commands include every voice.
          for (const row of sel.wholeBars ? sys.voiceRows : [vr]) {
            sys.editRangeLayer.append(svgElement('rect', {
              x: x1, y: row.baseline - 46, width: Math.max(14, x2 - x1), height: 52,
              rx: 4, class: 'editor-range-selection', opacity: row === vr ? 1 : 0.45,
              'data-secondary': String(row !== vr),
            }));
          }
        }
      } else if (mode === 'write' && step != null && step >= 0) {
        const mIdx = Math.floor(step / barSteps);
        const cell = sys.measures.find(m => m.measure === mIdx);
        if (cell) {
          const bx = cell.editorX[sel.editorStep % cell.editorX.length];
          sys.editSelection.setAttribute('x', bx - 8);
          sys.editSelection.setAttribute('y', vr.baseline - 46);
          sys.editSelection.setAttribute('width', 21);
          sys.editSelection.setAttribute('height', 52);
          sys.editSelection.removeAttribute('visibility');
          if (mode === 'write') {
            sys.editCaret.setAttribute('x1', bx - 7);
            sys.editCaret.setAttribute('x2', bx - 7);
            sys.editCaret.setAttribute('y1', vr.baseline - 42);
            sys.editCaret.setAttribute('y2', vr.baseline + 4);
            sys.editCaret.removeAttribute('visibility');
          }
        }
      }
      if (mode === 'write' && ghostStep != null && ghostPosition != null) {
        const gm = Math.floor(ghostStep / barSteps);
        const cell = sys.measures.find(m => m.measure === gm);
        if (cell) {
          sys.editGhost.setAttribute('cx', cell.editorX[sel.editorStep % cell.editorX.length]);
          sys.editGhost.setAttribute('cy', vr.pitchY(ghostPosition));
          sys.editGhost.removeAttribute('visibility');
        }
      }
    }
  }

  function paintNotes(issue) {
    const selected = issue?.severity && issueNoteKeys(piece, issue, validation);
    for (const {group, key} of noteGroups) {
      const color = selected?.size ? (selected.has(key) ? issue.severity : null) : noteColors.get(key);
      if (color) group.setAttribute('data-rule-color', color);
      else group.removeAttribute('data-rule-color');
    }
  }
  paintNotes();
  let playbackLocation;
  let focusLocation, originLocation;
  return {
    setPlayback(step, follow = false) {
      playbackLocation = updateCursor('playback', playbackLocation, step, false);
      if (follow) playbackLocation?.playback.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    showIssue(issue, follow = true) {
      selectedIssue = issue;
      paintNotes(issue);
      focusLocation = updateCursor('focus', focusLocation, issue?.step, follow, issue?.severity);
      originLocation = updateCursor('origin', originLocation, issueOrigin(piece, issue), false, issue?.severity);
    },
    getSystems() { return systemGeomList; },
    getBarSteps() { return barSteps; },
    hitTest,
    getCellsForVoice,
    setEditSelection,
  };
}
