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

    const runWorker = async (port) => {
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
      }
    };

    const concurrency = Math.min(this.size, total);
    await Promise.all(this.ports.slice(0, concurrency).map(runWorker));
    return results;
  }

  clearPending() {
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
  port.onmessage = async (event) => {
    const msg = event.data || {};
    const { jobId, type, payload } = msg;
    const handler = handlers[type];
    if (!handler) {
      port.postMessage({ jobId, error: `Unknown helper task: ${type}` });
      return;
    }
    try {
      const result = await handler(payload);
      port.postMessage({ jobId, result });
    } catch (err) {
      port.postMessage({ jobId, error: err?.message || String(err) });
    }
  };
  if (typeof port.start === 'function') port.start();
}
