/**
 * Web Worker for Non-Blocking Counterpoint Generation in the Browser
 */
import { solveCounterpoint } from '../solver/solver.js';
import { exportMusicXML, exportMidiBytes } from '../io/musicxml.js';

let cancelCurrent = false;

self.onmessage = async (event) => {
  const msg = event.data || {};

  if (msg.type === 'cancel') {
    cancelCurrent = true;
    return;
  }

  if (msg.type === 'solve') {
    cancelCurrent = false;
    const { runId, payload } = msg;

    try {
      const result = await solveCounterpoint({
        ...payload,
        shouldCancel: () => cancelCurrent,
        onProgress: (info) => {
          self.postMessage({ type: 'progress', runId, info });
        },
        onPreview: payload.livePreview ? (frame) => {
          self.postMessage({ type: 'preview', runId, frame });
        } : null,
      });

      const xmlSatb = exportMusicXML(result.piece, 'satb');
      const xmlPiano = exportMusicXML(result.piece, 'piano');
      const midiBytes = exportMidiBytes(result.piece, payload.bpm || 96);

      // Serialize Map `nctMap` to plain object for structured clone compatibility across all browsers
      const nctByVoice = {};
      for (const [vId, arr] of result.validation.nctMap.entries()) {
        nctByVoice[vId] = arr;
      }

      self.postMessage({
        type: 'result',
        runId,
        data: {
          piece: {
            measures: result.piece.measures,
            totalSteps: result.piece.totalSteps,
            stepsPerQuarter: result.piece.stepsPerQuarter,
            ...(result.piece.meter ? { meter: result.piece.meter } : {}),
            ...(result.piece.vocalRanges ? { vocalRanges: result.piece.vocalRanges } : {}),
            harmonicRhythm: result.piece.harmonicRhythm,
            activeVoiceIds: result.piece.activeVoiceIds,
            voices: result.piece.voices,
            harmonies: result.piece.harmonies.map(h => ({
              index: h.index,
              startStep: h.startStep,
              endStep: h.endStep,
              label: h.chord.label,
              rootDeg: h.chord.rootDeg,
              quality: h.chord.quality,
              inversion: h.chord.inversion,
            })),
            keyCtx: {
              root: result.keyCtx.root,
              mode: result.keyCtx.mode,
              fifths: result.keyCtx.fifths,
              tonicLetterIdx: result.keyCtx.tonicLetterIdx,
              label: result.keyCtx.label,
              labelDe: result.keyCtx.labelDe,
              pcToDegreeInfo: Array.from(result.keyCtx.pcToDegreeInfo.entries()),
            },
          },
          validation: {
            validStrict: result.validation.validStrict,
            redCount: result.validation.redCount,
            yellowCount: result.validation.yellowCount,
            greenCount: result.validation.greenCount,
            redCost: result.validation.redCost,
            yellowCost: result.validation.yellowCost,
            greenCost: result.validation.greenCost,
            totalCost: result.validation.totalCost,
            violations: result.validation.violations,
            inputWarnings: result.validation.inputWarnings,
            styleExceptions: result.validation.styleExceptions,
            solverRedCount: result.validation.solverRedCount,
            solverYellowCost: result.validation.solverYellowCost,
            nctByVoice,
          },
          cantusTranspositionSemitones: result.cantusTranspositionSemitones,
          fallbackTier: result.fallbackTier || 'strict',
          musicalityPenalty: result.musicalityPenalty ?? 0,
          elapsedMs: result.elapsedMs,
          xmlSatb,
          xmlPiano,
          midiBytes,
        },
      });
    } catch (err) {
      self.postMessage({
        type: 'error',
        runId,
        error: err?.message || String(err),
      });
    }
  }
};
