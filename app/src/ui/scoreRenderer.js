import { STEPS_PER_MEASURE, VOICE_NAMES_DE } from '../theory/constants.js';
import { spellPitch } from '../theory/key.js';
import { defaultKeySigAlter, sliceVoiceIntoMeasures } from '../io/musicxml.js';
import { CLEFS, createStave, createStaveNote, createNotationSurface, formatVoices, svgElement } from './notation.js';

const STAFF_GAP = 116;
const SIGNATURES = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#'];
const NCT_LABELS = { passing: 'D', neighbor: 'W', cambiata: 'Camb', dnt: 'DNT', suspension: 'Vorh.', 'suspension-ornament': 'Verz.', pdd: 'PDD', anticipation: 'Ant.', invalid_nct: '!' };
export const SEVERITIES = {
  red: { label: 'Verboten', order: 0 },
  yellow: { label: 'Ausnahmefall', order: 1 },
  green: { label: 'Stilhinweis', order: 2 },
};

function shortRuleSec(sec = '') {
  const parts = sec.match(/§\d+[A-Za-z]?/g);
  return parts ? parts[parts.length - 1] : sec.slice(0, 5);
}

function prepareMeasures(piece, key, nctByVoice) {
  const tracks = piece.activeVoiceIds.map(id => {
    const voice = piece.voices[id];
    return sliceVoiceIntoMeasures(voice, voice.availableMeasures ?? piece.measures, piece.stepsPerQuarter ?? 1);
  });
  return Array.from({ length: piece.measures }, (_, index) => {
    const accidentalBeats = new Set();
    const beats = new Set();
    const voices = tracks.map((track, voiceIndex) => {
      let beat = 0;
      const accidentals = new Map();
      return (track[index] ?? []).map(event => {
        const start = beat;
        beats.add(start);
        beat += event.dur;
        if (event.isRest) return { event, start };
        const pitch = spellPitch(event.pitch, key);
        const letter = `${pitch.step}${pitch.octave}`;
        const previous = accidentals.get(letter) ?? defaultKeySigAlter(pitch.letterIdx, key.fifths);
        const accidental = !event.tieStop && pitch.alter !== previous ? pitch.alter : null;
        if (!event.tieStop) accidentals.set(letter, pitch.alter);
        if (accidental != null) accidentalBeats.add(start);
        const nct = nctByVoice[piece.activeVoiceIds[voiceIndex]]?.[event.noteIndex];
        return { event, start, pitch, accidental, label: !event.tieStop && NCT_LABELS[nct?.type] };
      });
    });
    return { index, voices, width: 52 + beats.size * 21 + accidentalBeats.size * 12 };
  });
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

export function renderScore(container, piece, validation, onSelectIssue = null, preview = null) {
  const { StaveTie, StaveConnector, Barline, Voice } = globalThis.Vex.Flow;
  const quarter = piece.stepsPerQuarter ?? 1;
  const barSteps = STEPS_PER_MEASURE * quarter;
  const key = { ...piece.keyCtx, pcToDegreeInfo: new Map(piece.keyCtx.pcToDegreeInfo) };
  const measures = prepareMeasures(piece, key, validation?.nctByVoice || {});
  const issuesAtStep = new Map();
  for (const issue of validation?.violations ?? []) {
    if (issue.step == null) continue;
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
  const harmonies = new Map((piece.harmonies || []).map(harmony => [harmony.startStep, harmony.label]));
  const innerWidth = Math.max(275, container.clientWidth - 2);
  const labelWidth = 72;
  const headerWidth = 63 + (preview ? 6 : Math.abs(key.fifths)) * 11;
  const rightMargin = 15;
  const previewMeasureWidth = 184;
  if (preview) measures.forEach(measure => {
    measure.width = quarter === 1 ? previewMeasureWidth : Math.max(previewMeasureWidth, measure.width);
  });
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
      staffWidth, key.fifths, piece.measures,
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
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${preview ? 'Suchvorschau' : 'Partitur'}, Takt ${first + 1} bis ${last + 1}`);
    const overlayHeight = baseBottomY - 29;
    const focus = svgElement('rect', { y: 20, width: 23, height: overlayHeight, rx: 4, class: 'score-focus', visibility: 'hidden' });
    const playback = svgElement('rect', { y: 20, width: 23, height: overlayHeight, rx: 4, class: 'score-playback', visibility: 'hidden' });
    if (!preview) svg.prepend(focus, playback);

    let x = labelWidth;
    const extraWidth = Math.max(0, Math.min(24, (staffWidth - used) / line.length));
    const previousNotes = new Map();
    for (const measure of line) {
      const firstInSystem = measure.index === first;
      const width = measure.width + extraWidth + (firstInSystem ? headerWidth : 0);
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
          firstInSystem ? SIGNATURES[key.fifths + 6] : null, measure.index === 0);
        if (measure.index === piece.measures - 1) stave.setEndBarType(Barline.type.END);
        if (firstInSystem) {
          const isCantus = piece.voices[id].role === 'cantus';
          const fixedLabel = isCantus ? 'Cantus' : piece.voices[id].role === 'melody' ? 'Vorgabe' : '';
          addText(svg, 13, stave.getYForLine(2) - (fixedLabel ? 3 : 0), VOICE_NAMES_DE[id], 'score-voice');
          if (fixedLabel) addText(svg, 13, stave.getYForLine(2) + 12, fixedLabel, 'score-cantus');
        }
        return stave.setContext(context).draw();
      });
      if (firstInSystem && staves.length > 1) {
        new StaveConnector(staves[0], staves.at(-1)).setType(StaveConnector.type.SINGLE_LEFT).setContext(context).draw();
      }
      const notes = measure.voices.map((events, i) => events.map(({ event, pitch, accidental }) => createStaveNote(CLEFS[voiceIds[i]], event, pitch, accidental)));
      const voices = [];
      const stavesWithNotes = [];
      notes.forEach((tickables, i) => {
        if (!tickables.length) return;
        voices.push(new Voice('4/4').addTickables(tickables));
        stavesWithNotes.push(staves[i]);
      });
      formatVoices(voices, stavesWithNotes, context);

      const beatPositions = new Map();
      measure.voices.forEach((events, voiceIndex) => {
        events.forEach(({ event, start, label }, eventIndex) => {
          const note = notes[voiceIndex][eventIndex];
          const noteX = note.getAbsoluteX();
          beatPositions.set(start, noteX);
          if (event.isRest) return;
          const id = voiceIds[voiceIndex];
          if (event.tieStop) {
            new StaveTie({ first_note: previousNotes.get(id), last_note: note }).setContext(context).draw();
          }
          if (event.tieStart && measure.index === last) {
            new StaveTie({ first_note: note }).setContext(context).draw();
          }
          previousNotes.set(id, note);
          if (label) {
            const stemBottom = note.hasStem() ? Math.max(...Object.values(note.getStemExtents())) : note.getYs()[0];
            const labelY = Math.max(staves[voiceIndex].getYForLine(4) + 22, stemBottom + 12, note.getYs()[0] + 14);
            addText(svg, noteX + 6, labelY, label, 'score-nct');
          }
        });
      });
      const firstNote = beatPositions.get(0);
      addText(svg, firstNote + 6, 14, measure.index + 1, 'score-measure');
      // A sustained texture may have no glyph at a beat. Interpolate between engraved onsets for the cursor.
      beatPositions.set(barSteps, x + width - 8);
      let previousBeat = 0;
      for (let beat = 0; beat < barSteps; beat++) {
        if (beatPositions.has(beat)) previousBeat = beat;
        let nextBeat = beat + 1;
        while (!beatPositions.has(nextBeat)) nextBeat++;
        const fraction = (beat - previousBeat) / (nextBeat - previousBeat);
        const beatX = beatPositions.get(previousBeat) + fraction * (beatPositions.get(nextBeat) - beatPositions.get(previousBeat));
        const step = measure.index * barSteps + beat;
        locations[step] = { x: beatX, system, focus, playback };
        const harmony = harmonies.get(step);
        if (harmony) addText(svg, beatX + 6, baseBottomY - 4, harmony, 'score-harmony');
        const stepIssues = issuesAtStep.get(step);
        if (stepIssues && stepIssues.length > 0) {
          const topSeverity = stepIssues[0].severity;
          const dot = svgElement('circle', { cx: beatX + 6, cy: 25, r: 3.2, class: `score-issue severity-${topSeverity}` });
          const fullTip = stepIssues.map(is => `${SEVERITIES[is.severity].label} (${is.sec}${is.title ? ` · ${is.title}` : ''}): ${is.detail}`).join('\n');
          dot.append(svgElement('title', {}, fullTip));
          if (onSelectIssue) dot.addEventListener('click', () => onSelectIssue(stepIssues[0]));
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
            const vDot = svgElement('circle', {
              cx: beatX + 14,
              cy: staves[vIdx].getYForLine(4) + 12,
              r: 2.6,
              class: `score-issue severity-${vIssue.severity}`,
            });
            vDot.append(svgElement('title', {}, `${SEVERITIES[vIssue.severity].label} (${vIssue.sec}${vIssue.title ? ` · ${vIssue.title}` : ''}) · ${vIssue.detail}`));
            if (onSelectIssue) vDot.addEventListener('click', () => onSelectIssue(vIssue));
            svg.append(vDot);
          }

          // Render ALL violations at this beat directly below the notes/harmony row (never overwriting!)
          stepIssues.forEach((issue, rowIdx) => {
            const chipY = baseBottomY + 4 + rowIdx * 16;
            const labelTxt = shortRuleSec(issue.sec);
            const chipW = Math.max(20, labelTxt.length * 5.6 + 6);
            const g = svgElement('g', { class: `score-issue-chip severity-${issue.severity}` });
            g.append(
              svgElement('rect', { x: beatX + 6 - chipW / 2, y: chipY, width: chipW, height: 13, rx: 3 }),
              svgElement('text', { x: beatX + 6, y: chipY + 9.5 }, labelTxt),
              svgElement('title', {}, `${SEVERITIES[issue.severity].label} (${issue.sec}${issue.title ? ` · ${issue.title}` : ''}) · ${issue.location}\n${issue.detail}`),
            );
            if (onSelectIssue) g.addEventListener('click', () => onSelectIssue(issue));
            svg.append(g);
          });
        }
      }
      x += width;
    }
    if (preview) previewSystems.push({ signature, system, searchMarkers });
    else fragment.append(system);
  }

  if (preview) {
    const [first, last] = preview.focus;
    previewSystems.forEach(({ system, searchMarkers }, i) => {
      const current = container.children[i];
      if (!current) container.append(system);
      else if (current !== system) current.replaceWith(system);
      for (const { index, marker } of searchMarkers) {
        if (index >= first && index <= last) {
          marker.setAttribute('class', `score-search-focus ${preview.outcome}`);
          marker.removeAttribute('visibility');
        } else {
          marker.setAttribute('visibility', 'hidden');
        }
      }
    });
    while (container.children.length > previewSystems.length) container.lastElementChild.remove();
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

  let playbackLocation;
  let focusLocation;
  return {
    setPlayback(step, follow = false) {
      playbackLocation = updateCursor('playback', playbackLocation, step, false);
      if (follow) playbackLocation?.playback.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    showIssue(issue, follow = true) { focusLocation = updateCursor('focus', focusLocation, issue?.step, follow, issue?.severity); },
  };
}
