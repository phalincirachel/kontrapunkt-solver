/**
 * Zero-dependency Multi-Core Web Worker Pool over MessageChannel ports.
 * Works identically in ES-module dev mode AND standalone.html over file://
 * (no SharedArrayBuffer or COOP/COEP headers required).
 */

export class WorkerPool {
  constructor(ports = []) {
    this.ports = ports;
    this.size = ports.length;
    this.nextJobId = 1;
    this.pending = new Map();
    this.errands = new Map(); // helpers on an errand of their own, see run()
    for (const port of ports) {
      port.onmessage = (event) => this._onMessage(event.data);
      if (typeof port.start === 'function') port.start();
    }
  }

  _onMessage(msg) {
    if (!msg || msg.jobId == null) return;
    const entry = this.pending.get(msg.jobId);
    if (!entry) return;
    this.pending.delete(msg.jobId);
    if (msg.error) entry.reject(new Error(msg.error));
    else entry.resolve(msg.result);
  }

  _dispatch(port, type, payload) {
    const jobId = this.nextJobId++;
    return new Promise((resolve, reject) => {
      this.pending.set(jobId, { resolve, reject });
      port.postMessage({ jobId, type, payload });
    });
  }

  /** Sends an initialization/cleanup message to every helper worker in parallel. */
  async broadcast(type, payload) {
    if (this.size === 0) return [];
    return Promise.all(this.ports.map(port => this._dispatch(port, type, payload)));
  }

  /**
   * Sends one helper on an errand while everything else goes on: map() leaves this helper alone
   * until it is back. Returns null when no helper is idle. `recall()` on the returned promise tells
   * the helper that the result is no longer wanted.
   */
  run(type, payload) {
    const port = this.ports.findLast(p => !this.errands.has(p));
    if (!port) return null;
    const jobId = this.nextJobId;
    const job = this._dispatch(port, type, payload);
    const back = () => this.errands.delete(port);
    this.errands.set(port, { jobId, back: job.then(back, back) });
    job.recall = () => port.postMessage({ recall: jobId });
    return job;
  }

  /**
   * Maps `items` across helper workers with dynamic work-stealing,
   * preserving exact deterministic input order in the returned array.
   */
  async map(items, type, buildPayload, { shouldCancel = null, onItemDone = null } = {}) {
    const total = items.length;
    if (total === 0) return [];
    const results = new Array(total);
    let nextIndex = 0;
    let doneCount = 0;
    let aborted = false;
    let allDone;
    const finished = new Promise(resolve => { allDone = resolve; });

    const runWorker = async (port) => {
      await this.errands.get(port)?.back;
      while (!aborted) {
        if (shouldCancel?.()) {
          aborted = true;
          throw new Error('Abgebrochen.');
        }
        const idx = nextIndex++;
        if (idx >= total) return;
        const payload = buildPayload(items[idx], idx);
        const res = await this._dispatch(port, type, payload);
        if (aborted || shouldCancel?.()) {
          aborted = true;
          throw new Error('Abgebrochen.');
        }
        results[idx] = res;
        doneCount++;
        onItemDone?.(res, idx, doneCount, total);
        if (doneCount === total) allDone();
      }
    };

    const concurrency = Math.min(this.size, total);
    const ports = [...this.ports].sort((a, b) => this.errands.has(a) - this.errands.has(b));
    await Promise.race([finished, Promise.all(ports.slice(0, concurrency).map(runWorker))]);
    return results;
  }

  clearPending() {
    for (const [port, { jobId }] of this.errands) port.postMessage({ recall: jobId });
    for (const { reject } of this.pending.values()) {
      reject(new Error('Abgebrochen.'));
    }
    this.pending.clear();
  }
}

/**
 * Attaches a helper worker to a MessagePort, routing incoming jobs to `handlers`.
 */
export function attachHelperPort(port, handlers) {
  const running = new Map(); // jobId -> whether it has been recalled
  port.onmessage = async (event) => {
    const msg = event.data || {};
    if (msg.recall) {
      if (running.has(msg.recall)) running.set(msg.recall, true);
      return;
    }
    const { jobId, type, payload } = msg;
    const handler = handlers[type];
    if (!handler) {
      port.postMessage({ jobId, error: `Unknown helper task: ${type}` });
      return;
    }
    running.set(jobId, false);
    try {
      const result = await handler(payload, () => running.get(jobId));
      port.postMessage({ jobId, result });
    } catch (err) {
      port.postMessage({ jobId, error: err?.message || String(err) });
    } finally {
      running.delete(jobId);
    }
  };
  if (typeof port.start === 'function') port.start();
}
