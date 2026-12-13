/**
 * Web Worker for Non-Blocking Counterpoint Generation in the Browser
 */
import { solveCounterpoint } from '../solver/solver.js';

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

      // Map and Set are supported by the structured clone algorithm.
      // Keep spelling, actual chord objects and time bounds for subsequent edits.
      self.postMessage({ type:'result', runId, data:result });
    } catch (err) {
      self.postMessage({
        type: 'error',
        runId,
        error: err?.message || String(err),
      });
    }
  }
};
