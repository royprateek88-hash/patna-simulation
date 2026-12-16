// Persistent entity state across chunk unload / reload (contract: src/stream/api.js StateStoreAPI).
import { chunkOf, chunkKey } from './api.js';

export class StateStore {
  constructor() { this.values = new Map(); this.where = new Map(); this.byChunk = new Map(); }
  unindex(chunk, key) {
    const keys = this.byChunk.get(chunk);
    if (keys?.delete(key) && !keys.size) this.byChunk.delete(chunk);
  }
  get(key) { return this.values.get(key); }
  has(key) { return this.values.has(key); }
  set(key, value, at) {
    this.values.set(key, value);
    if (at) {
      const k = chunkKey(chunkOf(at.x), chunkOf(at.z)), old = this.where.get(key);
      if (old !== k) {
        if (old) this.unindex(old, key);
        let s = this.byChunk.get(k); if (!s) this.byChunk.set(k, s = new Set());
        s.add(key); this.where.set(key, k);
      }
    }
  }
  delete(key) {
    const old = this.where.get(key);
    if (old) this.unindex(old, key);
    this.where.delete(key); this.values.delete(key);
  }
  inChunk(cx, cz, prefix = '') {
    const out = [], s = this.byChunk.get(chunkKey(cx, cz));
    if (s) for (const key of s) if (key.startsWith(prefix)) out.push([key, this.values.get(key)]);
    return out;
  }
  save() { return JSON.stringify({ v: [...this.values], w: [...this.where] }); }
  load(json) {
    const { v = [], w = [] } = JSON.parse(json);
    this.values = new Map(v); this.where = new Map(); this.byChunk = new Map();
    for (const [key, k] of w) { this.where.set(key, k); let s = this.byChunk.get(k); if (!s) this.byChunk.set(k, s = new Set()); s.add(key); }
  }
}
