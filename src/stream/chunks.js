import { frameBudget, Job } from '../core/frame-budget.js';
// Chunk manager: GPU residency, predictive preloading and chunk events for the streamed world
// (contract: src/stream/api.js ChunkManagerAPI).
//
// The scenery is still laid out by the location builders (realmap/*), which hand their streamed tiles to a
// realmap Streamer. The Streamer decides what is *drawn* (distance + three.js frustum culling); this manager
// decides what is *resident*: a tile's GPU buffers are uploaded a few seconds before the camera can reach it,
// along the predicted path (camera velocity look-ahead, wider at speed and from the drone, all at once
// after a teleport), within a per-frame byte budget. Tiles are released only when the resident total passes
// the memory budget: farthest first, past a hysteresis band and a minimum residency time, so driving back and
// forth does not thrash. The uploads go through
// a draw of only those buffers into a 1x1 target with a no-colour override material, so no program is built
// and nothing shows; three.js's own on-draw upload stays as the safety net (counted as `late`).
// Released tiles can additionally hand their CPU arrays to a worker for compaction (see ./cold.js), so a tile
// far behind costs neither GPU nor full heap memory.
import * as THREE from 'three';
import { CHUNK_SIZE, chunkKey, chunkBounds, LOD_TIERS } from './api.js';

const UPLOAD_LAYER = 30;
const LOOKAHEAD_S = 4;        // seconds of travel preloaded ahead of the camera
const BASE_MARGIN = 160;      // metres preloaded past a tile's draw range, standing still
const HYSTERESIS = 450;       // metres past the preload range before a tile is released
const MIN_RESIDENT_S = 6;     // a tile stays uploaded at least this long after it was last needed
const CHUNK_RADIUS = 700;     // chunk events: chunks within this of the predicted path are loaded
const TELEPORT_M = 300;       // a camera jump larger than this in one update is a teleport

const geoBytes = (g) => {
  let b = g.index ? g.index.array.byteLength : 0;
  for (const a of Object.values(g.attributes)) b += a.array.byteLength;
  return b;
};

export class ChunkManager {
  constructor({ renderer, scene, target = () => null, budgetMB = 900, uploadMB = 12, cold = null } = {}) {
    this.renderer = renderer; this.scene = scene; this.target = target; this.cold = cold;
    this.budget = budgetMB * 1e6; this.uploadBytes = uploadMB * 1e6;
    this.geos = new Map();   // geometry -> record
    this.items = [];         // { mesh, range, c, r, rec }
    this.loaded = new Set(); this.loadFns = new Set(); this.unloadFns = new Set();
    this.focus = { x: 0, z: 0, vx: 0, vz: 0, height: 0, speed: 0, teleported: false, px: 0, pz: 0 };
    this.last = null; this.clock = 0; this.tick = 0;
    this.counters = { uploads: 0, uploadedMB: 0, late: 0, lateMB: 0, evictions: 0, evictedMB: 0, teleports: 0, passMsMax: 0 };
    this.resident = 0; this.total = 0; this.streamers = []; this.urgent = 0; this.held = 0;
    this.uploadCam = new THREE.PerspectiveCamera(); this.uploadCam.layers.set(UPLOAD_LAYER);
    this.uploadMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
    this.uploadScene = new THREE.Scene();
    this.uploadScene.matrixWorldAutoUpdate = false;
    this.uploadScene.overrideMaterial = this.uploadMat;
    this.uploadMat.name = 'stream upload';
    this.tiny = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  }

  // ---------------------------------------------------------------- registration
  // Adopt every item of the given streamers (realmap/batch.js Streamer). Geometries also drawn by
  // something the manager does not know about are kept resident (never released).
  adopt(streamers) {
    for (const s of streamers) for (const it of s.items) this._addItem(it);
    const users = new Map();
    this.scene.traverse((o) => { if (o.geometry && this.geos.has(o.geometry)) users.set(o.geometry, (users.get(o.geometry) || 0) + 1); });
    for (const [g, rec] of this.geos) if ((users.get(g) || 0) > rec.items.length) rec.keep = true;
    for (const s of streamers) { s.manager = this; if (!this.streamers.includes(s)) this.streamers.push(s); }
    return this;
  }
  _addItem(it) {
    if (it.rec) return;
    const g = it.mesh.geometry;
    if (!g?.attributes?.position) return;
    let rec = this.geos.get(g);
    if (!rec) {
      rec = { g, bytes: geoBytes(g), items: [], resident: false, needed: false, lastNeeded: -1e9, d: 1e9, keep: false, cold: false, upload: null };
      // three.js calls onUploadCallback when it creates the GPU buffer: the reliable residency signal,
      // also for uploads the draw does itself because nothing preloaded the tile in time
      const pos = g.attributes.position, mgr = this;
      pos.onUploadCallback = function () {
        if (rec.resident) return;
        rec.resident = true; mgr.resident += rec.bytes;
        if (!mgr._uploading) { mgr.counters.late++; mgr.counters.lateMB += rec.bytes / 1e6; }
      };
      g.addEventListener('dispose', () => { if (rec.resident) { rec.resident = false; this.resident -= rec.bytes; } });
      this.geos.set(g, rec); this.total += rec.bytes;
    }
    it.rec = rec; rec.items.push(it); this.items.push(it);
  }
  // ChunkManagerAPI.add: a static object straight into the manager (and drawn by its range)
  add(object, { range = 1500, keep = false } = {}) {
    const g = object.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = object.isInstancedMesh ? (object.computeBoundingSphere(), object.boundingSphere) : g.boundingSphere;
    const it = { mesh: object, range, c: s.center, r: s.radius, own: true };
    this._addItem(it);
    if (keep && it.rec) it.rec.keep = true;
    return it;
  }

  // ---------------------------------------------------------------- events + queries
  onChunkLoad(fn) { this.loadFns.add(fn); for (const k of this.loaded) { const [cx, cz] = k.split(':').map(Number); fn(cx, cz, chunkBounds(cx, cz)); } return () => this.loadFns.delete(fn); }
  onChunkUnload(fn) { this.unloadFns.add(fn); return () => this.unloadFns.delete(fn); }
  isLoaded(cx, cz) { return this.loaded.has(chunkKey(cx, cz)); }
  isLoadedAt(x, z) { return this.isLoaded(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)); }
  lodAt(x, z) {
    const d = Math.hypot(x - this.focus.x, z - this.focus.z);
    return d < LOD_TIERS[0] ? 0 : d < LOD_TIERS[1] ? 1 : d < LOD_TIERS[2] ? 2 : 3;
  }

  // distance in the ground plane from (x, z) to the focus segment (camera -> predicted position)
  _segDist(x, z) {
    const f = this.focus, dx = f.px - f.x, dz = f.pz - f.z, L2 = dx * dx + dz * dz;
    const t = L2 > 1 ? Math.max(0, Math.min(1, ((x - f.x) * dx + (z - f.z) * dz) / L2)) : 0;
    return Math.hypot(x - f.x - dx * t, z - f.z - dz * t);
  }

  // ---------------------------------------------------------------- per frame
  update(camera, dt = 1 / 60) {
    const p = camera.position, f = this.focus;
    this.clock += dt;
    f.teleported = false;
    if (this.last) {
      const jx = p.x - this.last.x, jz = p.z - this.last.z, jump = Math.hypot(jx, jz);
      if (jump > TELEPORT_M) { f.teleported = true; f.vx = f.vz = 0; this.counters.teleports++; }
      else if (dt > 0) {
        const k = Math.min(1, dt * 2);   // ~0.5 s smoothing: rapid steering does not swing the look-ahead
        f.vx += (jx / dt - f.vx) * k; f.vz += (jz / dt - f.vz) * k;
      }
    } else this.last = new THREE.Vector3();
    this.last.copy(p);
    f.x = p.x; f.z = p.z; f.height = p.y; f.speed = Math.hypot(f.vx, f.vz);
    f.px = p.x + f.vx * LOOKAHEAD_S; f.pz = p.z + f.vz * LOOKAHEAD_S;
    // the residency pass is cheap but not free: every few frames, or at once after a jump
    if (f.teleported || this.dirty || this.tick++ % 4 === 0) this.planPending=true;
    if (this.planPending && frameBudget.take(Job.plan, f.teleported || this.dirty || !!this.urgent)) {
      this._plan();
      this.planPending=false;
    }
    if (this.dirty) { this.dirty = false; for (const s of this.streamers) s.update(p, true); }
    if (this.queue?.length && frameBudget.take(Job.upload, f.teleported || this.queue[0].d<=0))
      this._upload(this.uploadBytes / (1 + (this.framePressure || 0)));
  }

  _plan() {
    const f = this.focus, margin = BASE_MARGIN + Math.min(600, f.speed * 1.5) + Math.min(400, Math.max(0, f.height - 40) * 0.5);
    for (const rec of this.geos.values()) { rec.needed = false; rec.d = 1e9; }
    let urgent = 0;
    for (const it of this.items) {
      const rec = it.rec, d = this._segDist(it.c.x, it.c.z) - it.r;
      const reach = it.range + margin;
      if (d < reach) rec.needed = true;
      // cold and inside its draw range right now (only after a teleport or a stall): the frame waits for it
      if (rec.cold && Math.hypot(it.c.x - f.x, it.c.z - f.z) - it.r < it.range) urgent++;
      let slack = d - reach;
      const cut = this.cinematicNext;
      if (cut) {
        const distance = Math.hypot(it.c.x - cut.x, it.c.z - cut.z) - it.r;
        if (distance < Math.min(it.range, 680)) {
          rec.needed = true;
          slack = Math.min(slack, distance + 320);
        }
      }
      if (slack < rec.d) rec.d = slack;
    }
    const queue = this.queue ||= [];
    queue.length=0;
    for (const rec of this.geos.values()) {
      if (rec.needed) {
        rec.lastNeeded = this.clock;
        if (rec.cold) { if (!rec.restoring) this.cold.restore(rec)?.then(() => { this.dirty = true; }); }
        else if (!rec.resident) queue.push(rec);
        continue;
      }
    }
    // Release only under pressure: while the world fits the budget a tile, once uploaded, stays (re-uploading
    // what was just left behind costs more frame time than the memory is worth). Over budget, the farthest
    // not-needed tiles go first: outside the hysteresis band and the minimum residency time, then any.
    if (this.resident > this.budget) {
      const spare = [...this.geos.values()].filter((r) => r.resident && !r.needed && !r.keep).sort((a, b) => b.d - a.d);
      const settled = (r) => r.d >= HYSTERESIS && this.clock - r.lastNeeded >= MIN_RESIDENT_S;
      for (const rec of [...spare.filter(settled), ...spare.filter((r) => !settled(r))]) { if (this.resident <= this.budget) break; this._evict(rec); }
    }
    queue.sort((a, b) => a.d - b.d);
    this.urgent = urgent;
    this._chunks(margin);
  }

  _evict(rec) {
    rec.g.dispose();   // frees the GL buffers; the CPU arrays stay so the tile can come back
    this.counters.evictions++; this.counters.evictedMB += rec.bytes / 1e6;
    this.cold?.park(rec);
  }

  _upload(bytes) {
    const queue = this.queue;
    if (!queue?.length) return;
    const batch = this.batch ||= [];
    batch.length=0;
    let sum = 0;
    while (queue.length && (sum < bytes || !batch.length)) {
      const rec = queue.shift();
      if (rec.resident || !rec.needed) continue;
      if (rec.cold) continue;   // restoring; comes back to the queue once its arrays are back
      batch.push(rec); sum += rec.bytes;
    }
    if (!batch.length) return;
    const t0 = performance.now();
    this._pass(batch);
    batch.length=0;
    const ms = performance.now() - t0;
    this.counters.passMsMax = Math.max(this.counters.passMsMax, ms);
    // adapt: aim for ~2.5 ms of upload work per frame
    if (bytes !== Infinity && sum > 1e6) this.uploadBytes = Math.max(256e3, Math.min(8e6, this.uploadBytes * Math.max(0.5, Math.min(1.5, 2.5 / Math.max(0.2, ms)))));
  }

  prewarmMesh(mesh) {
    this._pass([{ items: [{ mesh }], bytes: geoBytes(mesh.geometry) }]);
  }

  // one draw of just these meshes into a 1x1 target, colour and depth off: three.js creates their buffers
  _pass(recs) {
    const r = this.renderer, touched = [], scene = this.uploadScene;
    // Submit only the selected drawables. Their world-scene parent and instance
    // attributes stay intact, so Three uploads into the real object's buffers.
    for (const rec of recs) {
      const m = rec.items[0].mesh;
      touched.push([m, m.visible, m.frustumCulled, m.layers.mask]);
      m.visible = true; m.frustumCulled = false; m.layers.enable(UPLOAD_LAYER);
      scene.children.push(m);
    }
    const previous = r.getRenderTarget(), shadow = r.shadowMap.needsUpdate, autoClear = r.autoClear;
    this._uploading = true;
    try {
      r.shadowMap.needsUpdate = false;
      r.setRenderTarget(this.tiny); r.autoClear = false;
      r.render(scene, this.uploadCam);
    } finally {
      this._uploading = false;
      scene.children.length = 0;
      r.setRenderTarget(previous); r.shadowMap.needsUpdate = shadow; r.autoClear = autoClear;
      for (const [m, visible, culled, mask] of touched) {
        m.visible = visible; m.frustumCulled = culled; m.layers.mask = mask;
      }
    }
    this.counters.uploads += recs.length; this.counters.uploadedMB += recs.reduce((s, rec) => s + rec.bytes, 0) / 1e6;
  }

  _chunks(margin) {
    const f = this.focus, R = CHUNK_RADIUS + Math.min(600, f.speed * 2);
    const x0 = Math.floor((Math.min(f.x, f.px) - R) / CHUNK_SIZE), x1 = Math.floor((Math.max(f.x, f.px) + R) / CHUNK_SIZE);
    const z0 = Math.floor((Math.min(f.z, f.pz) - R) / CHUNK_SIZE), z1 = Math.floor((Math.max(f.z, f.pz) + R) / CHUNK_SIZE);
    const want = new Set();
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      // distance from the segment to the chunk rectangle, approximated by its centre minus half the diagonal
      const d = this._segDist((cx + 0.5) * CHUNK_SIZE, (cz + 0.5) * CHUNK_SIZE) - CHUNK_SIZE * 0.7071;
      const k = chunkKey(cx, cz);
      // loaded chunks stay until they are a hysteresis band further out
      if (d < R || (this.loaded.has(k) && d < R + HYSTERESIS)) want.add(k);
    }
    for (const k of this.loaded) if (!want.has(k)) {
      this.loaded.delete(k);
      const [cx, cz] = k.split(':').map(Number), b = chunkBounds(cx, cz);
      for (const fn of this.unloadFns) fn(cx, cz, b);
    }
    for (const k of want) if (!this.loaded.has(k)) {
      this.loaded.add(k);
      const [cx, cz] = k.split(':').map(Number), b = chunkBounds(cx, cz);
      for (const fn of this.loadFns) fn(cx, cz, b);
    }
  }

  // Prewarm help: of every material (and instancing kind) the streamed tiles use, the nearest tile, so one
  // draw builds all their programs (colour and shadow) without uploading the whole world.
  representatives(at) {
    const best = new Map();
    for (const it of this.items) {
      const m = it.mesh, mats = Array.isArray(m.material) ? m.material : [m.material];
      const key = mats.map((x) => x.uuid).join(',') + (m.isInstancedMesh ? ':i' : '') + (m.geometry.attributes.tangent ? ':t' : '');
      const d = Math.hypot(it.c.x - at.x, it.c.z - at.z);
      const b = best.get(key);
      if (!b || d < b.d) best.set(key, { it, d });
    }
    return new Set([...best.values()].map((b) => b.it.mesh));
  }
  // true while a tile that should be on screen is still coming back from cold storage (after a teleport):
  // the caller keeps the last frame for a few frames instead of drawing a hole
  hold() {
    if (this.urgent > 0 && this.held < 45) { this.held++; this.counters.heldFrames = (this.counters.heldFrames || 0) + 1; return true; }
    if (!this.urgent) this.held = 0;
    return false;
  }
  // run fn with uploads counted as planned (loading-screen passes), not as late
  async quietly(fn) { this._uploading = true; try { return await fn(); } finally { this._uploading = false; } }
  managed(mesh) { return !!mesh.geometry && this.geos.has(mesh.geometry); }

  stats() {
    let needed = 0, resident = 0, cold = 0, coldMB = 0;
    for (const rec of this.geos.values()) { if (rec.needed) needed++; if (rec.resident) resident++; if (rec.cold) { cold++; coldMB += rec.coldBytes || 0; } }
    return { tiles: this.geos.size, needed, resident, residentMB: +(this.resident / 1e6).toFixed(1), totalMB: +(this.total / 1e6).toFixed(1),
      cold, coldMB: +(coldMB / 1e6).toFixed(1), chunks: this.loaded.size, uploadMBPerFrame: +(this.uploadBytes / 1e6).toFixed(1), queue: this.queue?.length || 0,
      ...Object.fromEntries(Object.entries(this.counters).map(([k, v]) => [k, +v.toFixed?.(1) || v])), focus: { speed: +this.focus.speed.toFixed(1) } };
  }
}
