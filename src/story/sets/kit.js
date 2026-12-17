// Shared kit for the story sets (SETS role): resource ownership, merged-geometry batches, metre-scale UVs,
// canvas textures, terrain sampling and anchor maths. Every set builds into one Owned so dispose() frees
// exactly what the set created and releases (never disposes) the shared Poly Haven textures it borrowed.
import * as THREE from 'three';
import { mergeGeometries } from '../../../lib/addons/BufferGeometryUtils.js';
import { texture as sharedTexture, assetCache, gltfLoader } from '../../core/asset-cache.js';

export const ROOT = new URL('../../../', import.meta.url).href;
export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- ownership
export class Owned {
  constructor() { this.geos = new Set(); this.mats = new Set(); this.texs = new Set(); this.urls = []; this.obbs = []; this.world = null; }
  geo(g) { this.geos.add(g); return g; }
  mat(m) { this.mats.add(m); return m; }
  tex(t) { this.texs.add(t); return t; }
  std(o) { return this.mat(new THREE.MeshStandardMaterial({ envMapIntensity: 0.5, ...o })); }
  basic(o) { return this.mat(new THREE.MeshBasicMaterial(o)); }
  // shared, reference-counted texture from assets/ (KTX2 twin when the pipeline kept one)
  shared(path, { srgb = true } = {}) {
    const url = ROOT + path;
    const t = sharedTexture(url, { srgb, repeat: true, anisotropy: 4 });
    this.urls.push(url);
    return t;
  }
  // a collider on the world grid (walker / vehicles); removed again on dispose
  obb(world, x, z, hw, hl, yaw, base, height) {
    if (!world?.addOBB) return null;
    const o = world.addOBB(x, z, hw, hl, yaw, base, height);
    if (o) { this.obbs.push(o); this.world = world; }
    return o;
  }
  // meshes added later (instancing etc.): pick up their geometry / materials too
  track(root) {
    root.traverse((o) => {
      if (o.geometry && !o.userData.sharedGeo) this.geos.add(o.geometry);
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      if (!o.userData.sharedMat) for (const m of ms) this.mats.add(m);
    });
  }
  dispose() {
    for (const m of this.mats) for (const k of ['map', 'normalMap', 'emissiveMap', 'alphaMap', 'roughnessMap']) {
      const t = m[k]; if (t && !this.urlTex(t)) this.texs.add(t);
    }
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    for (const u of this.urls) assetCache.release(u);
    const W = this.world;
    if (W) for (const o of this.obbs) {
      const i = W.obbs?.indexOf(o); if (i >= 0) W.obbs.splice(i, 1);
      if (W.grid) for (const list of W.grid.values()) { const j = list.indexOf(o); if (j >= 0) list.splice(j, 1); }
    }
    this.geos.clear(); this.mats.clear(); this.texs.clear(); this.urls.length = 0; this.obbs.length = 0;
  }
  urlTex(t) { return !!t.userData?.ready; }   // asset-cache handles carry userData.ready; the cache owns them
}

// ---------------------------------------------------------------- geometry
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
export function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, order = 'YXZ') {
  _e.set(rx, ry, rz, order); _q.setFromEuler(_e);
  return g.applyMatrix4(_m.compose(_v.set(x, y, z), _q, _s));
}
export const box = (w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) => place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
export const cyl = (rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0, open = false) => place(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), x, y, z, rx, ry, rz);
// a tube between two points (rods, bars, frame members)
export function rod(a, b, r, seg = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
// box with rounded edges (bags, cushions, tanks): a rounded rectangle extruded with a bevel
export function rbox(w, h, d, r = 0.02, seg = 3) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const s = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r, W = w - 2 * r, H = h - 2 * r;
  s.moveTo(x, y); s.lineTo(x + W, y); s.lineTo(x + W, y + H); s.lineTo(x, y + H); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: seg, curveSegments: 2 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}
// planar UVs in metres from the face normal, so one texture scale reads right on every wall
export function metreUV(g, sx = 1, sy = sx, ox = 0, oy = 0) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else if (ax >= az) { u = p.getZ(i) * Math.sign(n.getX(i) || 1); v = p.getY(i); }
    else { u = -p.getX(i) * Math.sign(n.getZ(i) || 1); v = p.getY(i); }
    uv[i * 2] = u * sx + ox; uv[i * 2 + 1] = v * sy + oy;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function clean(g) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
// one merged mesh per material: a whole set costs a draw call per surface type
export class Batch {
  constructor() { this.parts = new Map(); }
  add(mat, ...gs) { let l = this.parts.get(mat); if (!l) this.parts.set(mat, l = []); for (const g of gs) l.push(clean(g)); return this; }
  build(parent, own, { name = 'set', shadow = true, receive = true } = {}) {
    const out = [];
    for (const [mat, gs] of this.parts) {
      const hasColor = gs.some((g) => g.attributes.color);
      if (hasColor) for (const g of gs) if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
      const geo = mergeGeometries(gs, false); if (!geo) continue;
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(own.geo(geo), mat);
      m.name = name; m.castShadow = shadow && !mat.transparent; m.receiveShadow = receive;
      parent.add(m); out.push(m);
      for (const g of gs) g.dispose();
    }
    this.parts.clear();
    return out;
  }
}
// per-vertex colour (lets one material carry several tones, e.g. crop clumps or painted trim)
export function tint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// ---------------------------------------------------------------- canvas textures
export function canvasTex(w, h, draw, { repeat = false, srgb = true, aniso = 4 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}
export function speckle(g, w, h, n, amt, size = 2, r = Math.random) {
  for (let i = 0; i < n; i++) {
    const v = (r() - 0.5) * amt;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    const s = 0.6 + r() * size; g.fillRect(r() * w, r() * h, s, s);
  }
}
export function glowTex() {
  return canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }, { srgb: false });
}
export const DEVA = '"RXDeva", "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif';
export const LATIN = '"Helvetica Neue", Arial, sans-serif';

// ---------------------------------------------------------------- world placement
// ground height at (x, z): the world's walkable height (decks included), falling back to the terrain
export function groundFn(world) {
  return (x, z, y) => {
    const h = world?.heightAt?.(x, z, y) ?? world?.groundAt?.(x, z);
    return Number.isFinite(h) ? h : 0;
  };
}
// a set's frame: origin (x, z) + yaw, local <-> world. Local +z is the set's "front".
export class Frame {
  constructor(x, y, z, yaw) { this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.c = Math.cos(yaw); this.s = Math.sin(yaw); }
  // three.js rotation.y: local (lx, lz) -> world
  wx(lx, lz) { return this.x + lx * this.c + lz * this.s; }
  wz(lx, lz) { return this.z - lx * this.s + lz * this.c; }
  toLocal(x, z) { const dx = x - this.x, dz = z - this.z; return [dx * this.c - dz * this.s, dx * this.s + dz * this.c]; }
  apply(group) { group.position.set(this.x, this.y, this.z); group.rotation.set(0, this.yaw, 0); group.updateMatrixWorld(true); }
  anchor(lx, ly, lz, lyaw = 0, extra = {}) { return { x: this.wx(lx, lz), y: this.y + ly, z: this.wz(lx, lz), yaw: this.yaw + lyaw, ...extra }; }
}
// the highest ground under a footprint (a building sits on its highest corner; its plinth runs down to the rest)
export function footprintHeight(ground, frame, x0, z0, x1, z1, step = 2) {
  let hi = -Infinity, lo = Infinity;
  for (let x = x0; x <= x1 + 1e-6; x += Math.max(0.5, Math.min(step, x1 - x0))) for (let z = z0; z <= z1 + 1e-6; z += Math.max(0.5, Math.min(step, z1 - z0))) {
    const h = ground(frame.wx(x, z), frame.wz(x, z)); hi = Math.max(hi, h); lo = Math.min(lo, h);
  }
  return { hi, lo };
}
// a plane grid in local space draped onto the terrain (fields, paths, yards)
export function drape(g, frame, ground, lift = 0.03) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i), lz = p.getZ(i);
    p.setY(i, p.getY(i) + ground(frame.wx(lx, lz), frame.wz(lx, lz)) - frame.y + lift);
  }
  p.needsUpdate = true; g.computeVertexNormals();
  return g;
}
export function gridPlane(w, d, sw, sd) { return new THREE.PlaneGeometry(w, d, sw, sd).rotateX(-Math.PI / 2); }

// glTF through the shared cache (released with the set)
export async function loadGLTF(own, path) {
  const url = ROOT + path;
  try { const g = await assetCache.acquire(url, { kind: 'gltf' }); own.urls.push(url); return g; } catch (e) { console.warn('[story sets]', path, e); return null; }
}
export { gltfLoader };

// small seeded random
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export const smooth = (t) => t * t * (3 - 2 * t);
