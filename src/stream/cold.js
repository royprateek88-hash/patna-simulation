// Cold storage for released tiles: their CPU arrays go to a worker pool (./cold-worker.js) to be compacted
// (quantised normals / colours + deflate) and come back expanded when the camera heads their way again.
// While a tile is cold its attribute arrays are empty (the buffers were transferred), so it must not be
// drawn: the Streamer keeps cold tiles hidden and the ChunkManager restores them ahead of need.
const MIN_BYTES = 128 * 1024;   // smaller tiles are not worth the round trip

export class WorkerPool {
  constructor(url, size = Math.max(1, Math.min(3, ((navigator.hardwareConcurrency || 4) >> 2)))) {
    this.workers = Array.from({ length: size }, () => new Worker(url, { type: 'module' }));
    this.jobs = new Map(); this.id = 0; this.next = 0; this.busy = 0;
    for (const w of this.workers) w.onmessage = ({ data }) => {
      const job = this.jobs.get(data.id); this.jobs.delete(data.id); this.busy--;
      if (data.error) job.reject(Object.assign(new Error(data.error), { arrays: data.arrays })); else job.resolve(data);
    };
  }
  run(message, transfer = []) {
    const id = ++this.id, w = this.workers[this.next++ % this.workers.length];
    this.busy++;
    return new Promise((resolve, reject) => { this.jobs.set(id, { resolve, reject }); w.postMessage({ ...message, id }, transfer); });
  }
}

export class ColdStore {
  constructor() {
    this.pool = new WorkerPool(new URL('./cold-worker.js', import.meta.url));
    this.stats = { packed: 0, restored: 0, packMs: 0, unpackMs: 0, failed: 0 };
  }
  _attrs(g) {
    const list = Object.entries(g.attributes).map(([name, a]) => ({ name, a }));
    if (g.index) list.push({ name: '#index', a: g.index });
    return list;
  }
  park(rec) {
    if (rec.cold || rec.keep || rec.bytes < MIN_BYTES || rec.g.attributes.position.isInterleavedBufferAttribute) return;
    const list = this._attrs(rec.g);
    if (list.some(({ a }) => a.isInterleavedBufferAttribute || a.array.byteOffset !== 0 || a.array.byteLength !== a.array.buffer.byteLength)) return;
    const attrs = list.map(({ name, a }) => ({ name, array: a.array, itemSize: a.itemSize }));
    rec.cold = true; rec.coldList = list;
    const t0 = performance.now();
    rec.packing = this.pool.run({ op: 'pack', attrs }, attrs.map((x) => x.array.buffer)).then((r) => {
      rec.packed = r; rec.coldBytes = r.blob.byteLength; this.stats.packed++; this.stats.packMs += performance.now() - t0;
    }, (error) => {
      this.stats.failed++; console.warn('[stream] pack failed', error);
      if (error.arrays?.length === list.length) list.forEach(({ a }, i) => { a.array = error.arrays[i]; a.version++; });
      rec.cold = false; rec.packed = rec.packing = rec.coldList = null;
    });
  }
  // async; resolves when the arrays are back. The ChunkManager queues the upload on its next plan.
  restore(rec) {
    if (!rec.cold || rec.restoring) return rec.restoring;
    const t0 = performance.now();
    rec.restoring = rec.packing.then(() => {
      if (!rec.cold) return null;   // the pack failed and gave the arrays back
      const { blob, meta } = rec.packed;
      return this.pool.run({ op: 'unpack', blob, meta }, [blob]);
    }).then((r) => {
      if (!r) return;
      const { arrays } = r;
      rec.coldList.forEach(({ a }, i) => { a.array = arrays[i]; a.version++; });
      rec.cold = false; rec.packed = rec.packing = rec.restoring = rec.coldList = null; rec.coldBytes = 0;
      this.stats.restored++; this.stats.unpackMs += performance.now() - t0;
    }).catch((error) => { this.stats.failed++; rec.restoring = null; console.error('[stream] restore failed', error); });
    return rec.restoring;
  }
}
