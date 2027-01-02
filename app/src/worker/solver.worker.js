/**
 * Web Worker for Non-Blocking Counterpoint Generation in the Browser
 * Supports both coordinator mode (with optional MessageChannel WorkerPool)
 * and helper-worker mode for parallel Stage 2 / Fixed-Melody group evaluation.
 */
import { recompose } from '../solver/recompose.js';
import { solveCounterpoint, runElaborateSkeletonTask, runFloridTask, runPolishTask, runSkeletonTask } from '../solver/solver.js';
import { createFixedMeasureWorkerContext, runFixedMeasureGroupTask } from '../solver/fixedMelody.js';
import { runRefineTask } from '../solver/refine.js';
import { runImitationTask } from '../solver/imitation.js';
import { runRestTask } from '../solver/rest.js';
import { runWriteTask } from '../solver/rewrite.js';
import { WorkerPool, attachHelperPort } from './solverPool.js';

let cancelCurrent = false;
let workerPool = null;
const fixedWorkerContexts = new Map();

const HELPER_HANDLERS = {
  searchSkeletons: (task) => runSkeletonTask(task),
  elaborateSkeleton: (task) => runElaborateSkeletonTask(task),
  polishScore: (task) => runPolishTask(task),
  refineScore: (task) => runRefineTask(task),
  writeScore: (task, shouldCancel) => runWriteTask(task, shouldCancel),
  writeImitation: (task, shouldCancel) => runImitationTask(task, shouldCancel),
  writeRest: (task, shouldCancel) => runRestTask(task, shouldCancel),
  searchFlorid: (task, shouldCancel) => runFloridTask(task, shouldCancel),
  initFixedContext: (init) => {
    fixedWorkerContexts.set(init.ctxId, createFixedMeasureWorkerContext(init));
    return true;
  },
  evalFixedGroup: (task) => {
    const ctx = fixedWorkerContexts.get(task.ctxId);
    if (!ctx) throw new Error(`Missing fixed worker context ${task.ctxId}`);
    return runFixedMeasureGroupTask(ctx, task);
  },
  clearFixedContext: ({ ctxId }) => {
    fixedWorkerContexts.delete(ctxId);
    return true;
  },
};

self.onmessage = async (event) => {
  const msg = event.data || {};

  if (msg.type === 'attachHelper' && msg.port) {
    attachHelperPort(msg.port, HELPER_HANDLERS);
    return;
  }

  if (msg.type === 'attachPool' && Array.isArray(msg.ports)) {
    workerPool = msg.ports.length >= 2 ? new WorkerPool(msg.ports) : null;
    return;
  }

  if (msg.type === 'cancel') {
    cancelCurrent = true;
    workerPool?.clearPending();
    return;
  }

  if (msg.type === 'recompose') {
    try {
      const data=await recompose({...msg.payload,
        onProgress:percent=>self.postMessage({type:'progress',percent}),
        onPreview:msg.payload.livePreview ? frame=>self.postMessage({type:'preview',frame}) : null});
      self.postMessage({type:'result',data});
    } catch (err) {
      self.postMessage({type:'error',error:err.message});
    }
    return;
  }

  if (msg.type === 'solve') {
    cancelCurrent = false;
    const { runId, payload } = msg;

    try {
      const result = await solveCounterpoint({
        ...payload,
        workerPool,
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
