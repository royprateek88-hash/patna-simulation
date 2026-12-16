import { sweepFraction } from './sweep.js';
import { ObstacleGrid } from '../core/obstacle-grid.js';
import {advanceRigid,releaseCrash} from './rigid-body.js';
import { repair, syncDents } from './damage.js';
import {limitAcceleration,suspension} from '../sim/handling.js';
import {lanePortals} from '../sim/portals.js';
import { resolveVehicles, resolveStatic, loose } from './vehicle-contact.js';
import { MAX_FARES } from '../sim/fares.js';
import { copyFinish } from '../vehicles/finish.js';
import * as THREE from 'three';
import { WET } from '../env/wet.js';
import { turn } from '../core/interp.js';
import * as C from '../core/config.js';
import { TYPES } from './vehicles.js';
import { rng } from '../core/geo.js';
import { A, variantFor, lampGlowMat, occupants, bikeRider, seatedPerson, loadHi, hasHighModel, solidPatch, tyrePatch } from '../core/assets.js';
import { PlayerVehicle } from '../gameplay/player.js';
import { boxesOverlap, circleOBB, sameLevel, vehicleBox } from '../core/collision.js';
import { contactMaterial, vehicleCaster } from './vehicle-shadows.js';
import { streakTexture } from '../core/tex.js';
import { auxLampMat, lampLensMat, beamMaterial, beamGeometry } from './vehicle-lamps.js';

const STEP = 0.5;
const R = rng(77 ^ (Number(new URLSearchParams(globalThis.location?.search).get('simSeed')) >>> 0));
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const CELL = 24;
const CELL_STRIDE = 4096;
const DISTANT = {
  hatch: 'Hatchback_01', sedan: 'Hatchback_03', suv: 'SUV_02',
  auto: 'Rickshaw_01', bus: 'Bus_01', truck: 'Truck_01',
};
// ---- traffic behaviour tuning ----
const SIM_MID = 120, SIM_FAR = 300;   // sim14: m from the player past which out-of-view cars run every 2nd / 4th frame
const LOOK = 45;            // how far ahead (m) a driver watches junction conflicts
const ZONE_D = 2.8;         // two lane paths closer than this share a merge / crossing zone
const ENTRY_YIELD = 8;      // entering the chowk: give way unless this far (m) ahead of ring traffic
const STUCK_RESPAWN = 12;   // s stopped without reason, out of view -> quietly respawn elsewhere
const STUCK_GHOST = 9;      // s stopped behind a junction conflict (not a lane queue) in view -> nudge through
const BLINK_HZ = 1.5;
const keyAt = (x, z) => Math.floor(x / CELL) * CELL_STRIDE + Math.floor(z / CELL);

// A closed loop per lane: +Z straight on the river side, around the far roundabout,
// -Z straight on the city side, around the near roundabout. Smoothed and resampled.
class LanePath {
  constructor(lx, rr) {
    const h = Math.sqrt(rr * rr - lx * lx), Za = C.ZEND - h, al = Math.atan2(h, lx);
    const raw = [];
    for (let z = -Za; z < Za; z += 1) raw.push([lx, z]);
    for (let a = -al; a < Math.PI + al; a += 1 / rr) raw.push([rr * Math.cos(a), C.ZEND + rr * Math.sin(a)]);
    for (let z = Za; z > -Za; z -= 1) raw.push([-lx, z]);
    for (let a = Math.PI - al; a < 2 * Math.PI + al; a += 1 / rr) raw.push([rr * Math.cos(a), -C.ZEND + rr * Math.sin(a)]);
    // smooth (closed moving average) to round off the roundabout entries
    let pts = raw;
    for (let pass = 0; pass < 4; pass++) {
      const n = pts.length, out = new Array(n), K = 6;
      for (let i = 0; i < n; i++) {
        let sx = 0, sz = 0;
        for (let k = -K; k <= K; k++) { const p = pts[(i + k + n) % n]; sx += p[0]; sz += p[1]; }
        out[i] = [sx / (2 * K + 1), sz / (2 * K + 1)];
      }
      pts = out;
    }
    // resample at uniform STEP
    const cum = [0];
    for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    this.len = cum[cum.length - 1];
    const n = Math.floor(this.len / STEP);
    this.spacing = this.len / n;
    this.n = n; this.x = new Float32Array(n); this.z = new Float32Array(n); this.yaw = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.spacing;
      while (cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = pts[j], b = pts[(j + 1) % pts.length];
      this.x[i] = a[0] + (b[0] - a[0]) * t; this.z[i] = a[1] + (b[1] - a[1]) * t;
    }
    for (let i = 0; i < n; i++) {
      const a = (i - 2 + n) % n, b = (i + 2) % n;
      this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
    }
  }
  wrap(s) { return ((s % this.len) + this.len) % this.len; }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / this.spacing, i = Math.floor(f) % this.n, k = (i + 1) % this.n, t = f - Math.floor(f);
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t; out.y = 0; out.pitch = 0;
    let dy = this.yaw[k] - this.yaw[i]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  // nearest s to (x,z) searching around a guess
  nearest(x, z, guess, win = 60) {
    let best = guess, bd = 1e9; const g = Math.round(this.wrap(guess) / this.spacing);
    for (let k = -win; k <= win; k++) {
      const i = (g + k + this.n) % this.n, d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i * this.spacing; }
    }
    return best;
  }
  straight(s, margin = 80) { // true when on a straight (lane changes allowed)
    const i = Math.floor(this.wrap(s) / this.spacing);
    return Math.abs(this.z[i]) < C.ZEND - margin;
  }
}

// An open route (bridges): smoothed polyline with a height profile. Cars leaving the far end respawn out of view.
class OpenPath {
  constructor(raw, yFn, rz) {
    let pts = raw;
    for (let pass = 0; pass < 4; pass++) {
      const n = pts.length, out = new Array(n), K = 6;
      for (let i = 0; i < n; i++) {
        let sx = 0, sz = 0, c = 0;
        for (let k = -K; k <= K; k++) { const j = i + k; if (j < 0 || j >= n) continue; sx += pts[j][0]; sz += pts[j][1]; c++; }
        out[i] = [sx / c, sz / c];
      }
      pts = out;
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const n = Math.floor(cum[cum.length - 1] / STEP);
    this.n = n; this.len = (n - 1) * STEP; this.open = true; this.rz = rz; this.spacing = STEP;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.yaw = new Float32Array(n); this.y = new Float32Array(n); this.pitch = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = i * STEP;
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = Math.min(1, (s - cum[j]) / (cum[j + 1] - cum[j] || 1)), a = pts[j], b = pts[j + 1];
      this.x[i] = a[0] + (b[0] - a[0]) * t; this.z[i] = a[1] + (b[1] - a[1]) * t; this.y[i] = yFn(this.x[i], this.z[i]);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      this.yaw[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
      this.pitch[i] = -Math.atan2(this.y[b] - this.y[a], (b - a) * STEP);
    }
  }
  wrap(s) { return Math.max(0, Math.min(this.len, s)); }
  sample(s, out) {
    s = this.wrap(s);
    const f = s / STEP, i = Math.min(this.n - 2, Math.floor(f)), k = i + 1, t = f - i;
    out.x = this.x[i] + (this.x[k] - this.x[i]) * t;
    out.z = this.z[i] + (this.z[k] - this.z[i]) * t;
    out.y = this.y[i] + (this.y[k] - this.y[i]) * t;
    out.pitch = this.pitch[i];
    let dy = this.yaw[k] - this.yaw[i]; if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    out.yaw = this.yaw[i] + dy * t;
    return out;
  }
  nearest(x, z, guess, win = 60) {
    let best = guess, bd = 1e9; const g = Math.round(this.wrap(guess) / STEP);
    for (let k = -win; k <= win; k++) {
      const i = g + k; if (i < 0 || i >= this.n) continue;
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i * STEP; }
    }
    return best;
  }
  straight(s) { const i = Math.floor(this.wrap(s) / STEP); return Math.hypot(this.x[i], this.z[i] - this.rz) > 60; }
}

// The real through-routes: Atal Path -> Digha roundabout (clockwise, India drives left) -> JP Setu, and back;
// plus both carriageways of the Mahatma Gandhi Setu at Gai Ghat.
function bridgeRoutes() {
  // Ride the ring on the outer lane's radius so bridge traffic shares a real lane with ring traffic
  // (r = 27 sat between both ring lanes, 2 m from each, and side-swiped them into gridlock).
  const cz = -C.ZEND, rr = C.RING_R[C.RING_R.length - 1], out = [];
  const jpYz = (x, z) => (x > 0 ? C.jpY(x) : 0);
  { // eastbound: Atal Path (z = cz - ATAL_LANE, heading +x) -> ring via the Digha road side -> JP Setu (z = cz - JP_LANE)
    const raw = [], a0 = Math.PI + Math.asin(C.ATAL_LANE / rr), a1 = 2 * Math.PI - Math.asin(C.JP_LANE / rr);
    for (let x = C.ATAL_END - 60; x < rr * Math.cos(a0); x += 1) raw.push([x, cz - C.ATAL_LANE]);
    for (let a = a0; a < a1; a += 1 / rr) raw.push([rr * Math.cos(a), cz + rr * Math.sin(a)]);
    for (let x = rr * Math.cos(a1); x < C.JP_END + 500; x += 1) raw.push([x, cz - C.JP_LANE]);
    out.push(new OpenPath(raw, jpYz, cz));
  }
  { // westbound: JP Setu -> ring via the Ganga Path side -> Atal Path
    const raw = [], a0 = Math.asin(C.JP_LANE / rr), a1 = Math.PI - Math.asin(C.ATAL_LANE / rr);
    for (let x = C.JP_END + 500; x > rr * Math.cos(a0); x -= 1) raw.push([x, cz + C.JP_LANE]);
    for (let a = a0; a < a1; a += 1 / rr) raw.push([rr * Math.cos(a), cz + rr * Math.sin(a)]);
    for (let x = rr * Math.cos(a1); x > C.ATAL_END - 60; x -= 1) raw.push([x, cz + C.ATAL_LANE]);
    out.push(new OpenPath(raw, jpYz, cz));
  }
  for (const dir of [1, -1]) { // Gandhi Setu: toward Hajipur on the upstream deck, back on the other
    const raw = [], z = C.SETU_Z - dir * C.SETU_LANE, x0 = C.SETU_FOOT - 420, x1 = 2400;
    if (dir > 0) for (let x = x0; x < x1; x += 1) raw.push([x, z]); else for (let x = x1; x > x0; x -= 1) raw.push([x, z]);
    out.push(new OpenPath(raw, (x) => C.setuY(x), 1e5));
  }
  return out;
}

const MIX = [ // weights per lane (0 = fast lane); buses and trucks are left out of the traffic
  { hatch: 4, sedan: 3.5, suv: 3, bike: 2.5, auto: 0.3, bus: 0, truck: 0 },
  { hatch: 3, sedan: 1.5, suv: 1.5, bike: 4.5, auto: 3.5, bus: 0, truck: 0 },
  { hatch: 2.5, sedan: 2, suv: 2.5, bike: 2.5, auto: 0.4, bus: 0, truck: 0 },   // no buses or trucks (user's call)
];
function pickType(lane) {
  const m = MIX[lane]; let tot = 0; for (const k in m) tot += m[k];
  let r = R() * tot; for (const k in m) { r -= m[k]; if (r <= 0) return k; } return 'hatch';
}
const DES = { hatch: [13, 18], sedan: [14, 19], suv: [14, 19], bike: [12, 17], auto: [8, 10.5], bus: [10, 12.5], truck: [9, 12] };

// Indian road colour mix: mostly white and silver, then grey, black, red, blue, brown
const PAINTS = [[0xf4f4f2, 34], [0xe9e7e0, 8], [0xb9bcbf, 16], [0x7b7f84, 10], [0x15161a, 9], [0x9e1414, 8], [0x1c3f8a, 6], [0x5a4535, 4], [0x8a7a5e, 3], [0x2f4a3a, 2]];
const PAINT_SUM = PAINTS.reduce((a, p) => a + p[1], 0);
function paintColor(list = PAINTS, sum = PAINT_SUM) { let r = R() * sum; for (const [c, w] of list) { if ((r -= w) <= 0) return new THREE.Color(c); } return new THREE.Color(0xffffff); }
// Scooter colours seen in Patna traffic: pearl white, matte grey, black, red, blue, then wine red and silver
const SCOOTER_PAINTS = [[0xe9e8e3, 22], [0x5d6064, 18], [0x121315, 16], [0xb3121a, 14], [0x1d3f8f, 12], [0x5e1220, 8], [0xa7abaf, 10]];
const SCOOTER_SUM = SCOOTER_PAINTS.reduce((a, p) => a + p[1], 0);

// Wheel material for instanced traffic: each vertex knows its hub (wc.xyz, wc.w = front flag, -1 = static);
// per instance wspin = (roll angle, steer angle). Rolls about the axle, then front wheels steer about Y.
const _wheelMats = new Map();
function wheelMat(src) {
  if (_wheelMats.has(src)) return _wheelMats.get(src);
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    if (src.userData.solid) solidPatch(sh);
    tyrePatch(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 wspin;
mat3 wrX(float a){ float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 wrY(float a){ float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
mat3 wR = mat3(1.); if (wc.w >= 0.) wR = (wc.w > .5 ? wrY(wspin.y) : mat3(1.)) * wrX(wspin.x);
objectNormal = wR * objectNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (wc.w >= 0.) transformed = wR * (transformed - wc.xyz) + wc.xyz;`);
  };
  m.customProgramCacheKey = () => 'wheel-' + (src.customProgramCacheKey?.() || '');
  _wheelMats.set(src, m); return m;
}

export class Traffic {
  constructor(scene, perLane = 34, quality = {}, parking = [], mapped = false) {
    this.quality = quality;
    this.scene = scene;
    this.parking = parking.filter((v) => v.variant);
    this.details = new Map();
    this.detailPool = new Map();
    this.detailLoads = new Set();
    this.nextDetailScan = 0; this.age = 0;

    this.cells = new Map();
    this.paths = C.LANE_X.map((lx, i) => new LanePath(lx, C.RING_R[i]));
    const nRing = this.paths.length;
    this.paths.push(...bridgeRoutes());
    this.vehicles = [];
    const byVar = {};
    for (let lane = 0; lane < this.paths.length; lane++) {
      const p = this.paths[lane], br = lane >= nRing, n = br ? Math.round(p.len / 105 * Math.min(1, perLane / 48)) : perLane + (perLane ? lane * 8 : 0);
      // Real traffic comes in bunches behind slow vehicles and signals with empty road between:
      // most cars join a random platoon, the rest are spread out.
      const platoons = Array.from({ length: Math.max(1, Math.round(n / 7)) }, () => [R() * p.len, 18 + R() * 70]);
      const spawnS = () => {
        if (R() < 0.3) return R() * p.len;
        const [c, w] = platoons[(R() * platoons.length) | 0];
        return p.wrap(c + (R() + R() + R() - 1.5) * w);
      };
      for (let i = 0; i < n; i++) {
        const type = pickType(br ? 2 : lane), d = DES[type], variant = variantFor(type, R()), vd = A.veh[variant];
        const v = {
          type, variant, lane, s: spawnS(), speed: 0, des: d[0] + R() * (d[1] - d[0]),
          x: 0, z: 0, y: 0, pitch: 0, yaw: 0, lat: 0, latOff: br ? (type === 'bike' || type === 'auto' ? 0.6 + R() * 0.8 : (R() - 0.5) * 0.4) : lane === 1 && (type === 'auto' || type === 'bike') ? 0.4 + R() * 1.6 : (type === 'bike' ? (R() - 0.5) * 1.6 : (R() - 0.5) * 0.3),
          braking: false, active: true, cool: R() * 5, gap: 99, dims: { L: vd.L, W: vd.W, H: vd.H }, respawn: 0,
          id: this.vehicles.length, rank: R(), wait: 0, indic: R() < 0.62, sig: 0, stuck: 0, ghost: 0, filt: 0, filtT: 0,
        };
        v.speed = v.des * 0.8;
        v.seats = occupants(variant, type, vd, this.vehicles.length);
        // the bike's rider (drawn as part of the bike model): the same person in every view and when they get off
        if (type === 'bike') v.rider = bikeRider(variant);
        v.lift = vd.lift;
        (byVar[variant] ||= []).push(v);
        this.vehicles.push(v);
      }
    }
    // Platoons can drop two vehicles on the same spot: push each one back to a real following gap.
    for (let lane = 0; lane < this.paths.length; lane++) {
      const p = this.paths[lane], list = this.vehicles.filter((v) => v.lane === lane).sort((a, b) => a.s - b.s);
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i], gap = (a.dims.L + b.dims.L) / 2 + 2.5 + R() * 6;
        if (b.s - a.s < gap) b.s = a.s + gap;
      }
      for (const v of list) v.s = v.s > p.len && p.wrap(p.len + 1) === p.len ? R() * p.len : p.wrap(v.s);   // open bridge routes clamp: don't stack cars at the end
    }
    for (const v of this.parking) {
      if (v.obb) v.obb.parkedCar = true;
      v.seats = []; v.active = true; v.lift = A.veh[v.variant].lift;
      (byVar[v.variant] ||= []).push(v);
    }
    this.groups = [];
    // lights4: lamp lenses look like lenses by day and glow from their own surface (per-instance emissive)
    this.headMat = lampLensMat(false, true);
    this.tailMat = lampLensMat(true, true);
    this.auxMat = auxLampMat(true);
    this.glow = lampGlowMat();
    const farGroups = new Map();
    for (const [variant, list] of Object.entries(byVar)) {
      const vd = A.veh[variant];
      const near = this.batch(scene, vd, list.length, true);
      list.forEach((v) => {
        v.renderNear = near;
        v.pcol = vd.paint ? vd.paint.clone() : v.type === 'bike' ? paintColor(SCOOTER_PAINTS, SCOOTER_SUM) : paintColor();
        v.wr = vd.parts.find((q) => q.r)?.r || 0.32;
        v.wrot = 0;
        const distant = !v.parked && A.veh[DISTANT[v.type]];
        if (!distant) return;
        if (!farGroups.has(distant)) farGroups.set(distant, []);
        farGroups.get(distant).push(v);
        v.farScale = [v.dims.W / distant.W, v.dims.H / distant.H, v.dims.L / distant.L];
        v.farLift = distant.lift * v.farScale[1];
      });
    }
    for (const [vd, list] of farGroups) {
      const far = this.batch(scene, vd, list.length, false);
      for (const v of list) v.renderFar = far;
    }
    const seatCounts = A.people.flatMap(() => [MAX_FARES, 0]);
    for (const v of this.vehicles) for (const seat of v.seats) {
      seat.batch = seat.who * 2 + Number(seat.driver);
      seatCounts[seat.batch]++;
    }
    this.occupantGroups = seatCounts.map((n, id) => n ? {
      n: 0,
      meshes: seatedPerson(Math.floor(id / 2), id % 2 ? 'drive' : 'sitC').map((person) => {
        const mesh = new THREE.InstancedMesh(person.geometry, person.material, n);
        mesh.frustumCulled = false; mesh.count = 0; mesh.matrixAutoUpdate = false;
        mesh.userData.noReflect = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(mesh);
        return mesh;
      }),
    } : null);
    for (const group of this.occupantGroups) if (group) {
      for (const part of group.meshes) part.instanceMatrix = group.meshes[0].instanceMatrix;
    }
    // headlight beams on the road
    // lights4: low-beam pools that brighten the road under them (multiply), faded per car with distance
    this.beamMat = beamMaterial();
    this.beams = new THREE.InstancedMesh(beamGeometry(), this.beamMat, this.vehicles.length);
    this.beams.setColorAt(0, new THREE.Color(0));
    const contactGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const contactMat = contactMaterial();
    this.contacts = new THREE.InstancedMesh(contactGeo, contactMat, this.vehicles.length + this.parking.length);
    const trailGeo = new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2).translate(0,0,-.5);
    // The bright end of the streak belongs at the bumper (local z = 0).
    const uv = trailGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const trailMat = new THREE.MeshBasicMaterial({ map:streakTexture(),color:0xf73722,
      blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:1 });
    this.trails = new THREE.InstancedMesh(trailGeo,trailMat,this.vehicles.length);
    this.trails.setColorAt(0, new THREE.Color());
    this.trails.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.trails.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trails.frustumCulled = false; this.trails.renderOrder = 4; this.trails.userData.noReflect = true; scene.add(this.trails);
    this.contacts.frustumCulled = false; this.contacts.count = 0; this.contacts.userData.noReflect = true;
    this.contacts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.contacts);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false; this.beams.renderOrder = 4; this.beams.userData.noReflect = true;
    scene.add(this.beams);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this._o = {};
    this._carTransform = new THREE.Matrix4();
    this._occupantTransform = new THREE.Matrix4();
    this._color = new THREE.Color();
    this.night = 1;
    this.dens = 1;
    this.stats = { watchdog: 0, ghost: 0, dormant: 0, zones: 0 };
    this.byLane = this.paths.map(() => []);
    if (!mapped) this.buildZones();
    // indicators, fog and reverse lamps are lenses on each model (group.aux, src/vehicles/vehicle-lamps.js)
    for (const v of this.vehicles) {
      v.active = false;
      if (!mapped) this.tryRespawn(v, null, []);
    }
  }

  batch(scene, vd, capacity, detailed) {
    const parts = [], paint = [], wheels = [];
    const add = (geo, mat) => {
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.frustumCulled = false; mesh.count = 0; mesh.matrixAutoUpdate = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      // Every part uses the same vehicle slot. Upload its transform once,
      // keeping wheel spin, paint and light colours in separate attributes.
      // Casters have a different slot order and retain a private buffer.
      if (parts.length) mesh.instanceMatrix = parts[0].instanceMatrix;
      parts.push(mesh);
      return mesh;
    };
    for (const part of vd.parts) {
      let geo = part.geo, mat = part.mat;
      const tint = mat.userData.paint && !mat.map;
      if (tint) { mat = copyFinish(mat); mat.color.set(0xffffff); }
      if (part.wheel && geo.attributes.wc) {
        geo = geo.clone();
        geo.setAttribute('wspin', wheels[0]?.geometry.attributes.wspin ?? new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage));
        mat = wheelMat(mat);
      }
      const mesh = add(geo, mat);
      // Shadows from the main opaque shell are enough. Window, decal and
      // animated wheel meshes must never write an unanimated shadow.
      mesh.userData.shadowAllowed = detailed && !part.wheel && !mat.transparent;
      mesh.receiveShadow = detailed && !mat.transparent && !part.wheel;
      if (tint) {
        // All painted panels use the same vehicle slots. Allocate before
        // prewarm so a new model won't trigger a colour shader mid-drive.
        if (!paint.length) {
          mesh.setColorAt(0, mat.color);
          mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        } else mesh.instanceColor = paint[0].instanceColor;
        paint.push(mesh);
      }
      if (geo.attributes.wspin) wheels.push(mesh);
    }
    const black = new THREE.Color(0);
    const head = vd.head && add(vd.head, vd.synthLamp ? this.glow : this.headMat);
    const tail = vd.tail && add(vd.tail, vd.synthLamp ? this.glow : this.tailMat);
    for (const lamp of [head, tail]) lamp?.setColorAt(0, black);   // lamp shaders read per-instance colour from the start
    const geometry = detailed && A.shadows.get(vd.node.name.replace(/^veh_/, ''));
    const caster = geometry ? vehicleCaster(geometry, capacity) : null;
    if (caster) scene.add(caster);
    const aux = detailed && vd.aux?.attributes.position.count ? add(vd.aux, this.auxMat) : null;
    aux?.setColorAt(0, black);
    const group = { n: 0, parts, paint, wheels, head, tail, aux, synth: vd.synthLamp, caster };
    this.groups.push(group);
    return group;
  }

  near(x, z, radius, found = []) {
    found.length = 0;
    const x0 = Math.floor((x - radius) / CELL), x1 = Math.floor((x + radius) / CELL);
    const z0 = Math.floor((z - radius) / CELL), z1 = Math.floor((z + radius) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const cell = this.cells.get(i * CELL_STRIDE + j);
      if (cell) for (let k=0;k<cell.length;k++) found.push(cell[k]);
    }
    return found;
  }

  reindex(v) {
    const key = keyAt(v.x, v.z);
    if (key === v.cell) return;
    this.unindex(v);
    // Small, ordered buckets avoid a Set iterator for each visited cell.
    let bucket=this.cells.get(key);
    if (!bucket) this.cells.set(key,bucket=this.spareCells?.pop() || []);
    bucket.push(v);
    v.cell = key;
  }

  unindex(v) {
    const cell = this.cells.get(v.cell);
    if (cell) {
      const index=cell.indexOf(v);
      if(index>=0) {
        for(let i=index+1;i<cell.length;i++) cell[i-1]=cell[i];
        cell.pop();
      }
      if (!cell.length) {
        this.cells.delete(v.cell);
        if ((this.spareCells ||= []).length<128) this.spareCells.push(cell);
      }
    }
    v.cell = undefined;
  }

  // A siren should not stop traffic on parallel streets or keep a queue
  // frozen at the lights. Only yield to a moving vehicle in this corridor.
  shouldYield(v, urgent) {
    if (urgent.speed < .5 || Math.abs(v.y - urgent.y) >= 2 || Math.cos(v.yaw - urgent.yaw) <= .6) return false;
    const dx = v.x - urgent.x, dz = v.z - urgent.z;
    const fx = Math.sin(urgent.yaw), fz = Math.cos(urgent.yaw);
    const ahead = dx * fx + dz * fz;
    return ahead > 0 && ahead < 45 && Math.abs(dx * fz - dz * fx) < (v.dims.W + urgent.dims.W) / 2 + .6;
  }

  // moving = a live driving step: only what is ahead can stop you (the car behind / beside is
  // the other driver's problem), and oncoming traffic on its own carriageway never blocks.
  roomAt(v, obstacles, margin = 0, moving = false, previous = null) {
    const a = vehicleBox(v, this._a ||= {}), b = this._b ||= {};
    a.hw += margin * 0.25; a.hl += margin;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const reach = a.hl + a.hw;
    for (const other of this.near(v.x, v.z, 18, this._roomNearby ||= [])) {
      if (other === v || !sameLevel(v.y, v.dims.H, other)) continue;
      const dx = other.x - v.x, dz = other.z - v.z, radius = reach + (other.dims.W + other.dims.L) * 0.5;
      if (Math.abs(dx) >= radius || Math.abs(dz) >= radius) continue;
      const push = this._roomPush ||= {};
      if (boxesOverlap(a, vehicleBox(other, b), push)) {
        if (previous) {
          const depth = Math.hypot(push.x, push.z);
          const old = this._roomOld ||= {};
          if (boxesOverlap(previous, b, old) && Math.hypot(old.x, old.z) > depth + .0001) continue;
        }
        if (!moving || push.x * fx + push.z * fz <= .08) {
          if (previous && this.living) {
            // The protective skin can reject motion without touching either body.
            // Reject a purely padded overlap before running the shared 3D
            // contact solver. Its upright lane bodies fit inside this OBB.
            a.hw=v.dims.W*.5; a.hl=v.dims.L*.5;
            if (!boxesOverlap(a,b)) { this.living.nearMiss(v,other); return false; }
            const start=performance.now();
            if (resolveVehicles(v,other,this.physics ?? this.living)) {
              this.reindex(other);
              this.reindex(v);
              this.contactStep=true;
            } else this.living.nearMiss(v,other);
            this.living.collisionMs+=performance.now()-start;
          }
          return false;
        }
      }
    }
    for (const other of this.obstacleGrid?.query(obstacles,v.x,v.z,reach) ?? obstacles) {
      const radius = reach + (other.convoy ? 1.33 : 0) + (other.dims ? (other.dims.L + other.dims.W) * 0.5 : other.r + 0.18);
      if (Math.abs(v.x - other.x) >= radius || Math.abs(v.z - other.z) >= radius) continue;
      if (other.dims) {
        if (!sameLevel(v.y, v.dims.H, other)) continue;
        vehicleBox(other, b);
        // Leave space for the rear corner of the escort SUV to swing out at turns.
        if (other.convoy) { b.hw += .48; b.hl += .85; }
        if (boxesOverlap(a, b)) return false;
      } else if (Math.abs(other.y - v.y) < 1.9 && circleOBB(other.x, other.z, other.r + 0.18, a, b)) return false;
    }
    return true;
  }

  // Knocked off its line: the car skids and spins to rest on its tyres (it no longer follows the lane), the
  // driver puts the hazards on and waits; once out of sight it is towed away (respawned elsewhere). A parked car
  // knocked loose slides the same way, then simply stays where it stopped.
  wreckStep(v, dt, focus, obstacles) {
    const w = v.wreck, parked = v.parked;
    // Taken by the player (main.js adoptParked) while still sliding: a PlayerVehicle
    // carries on from here. Drawing this record again would show its hidden row slot.
    if (parked && v.gone) { v.wreck = null; loose.delete(v); return; }
    w.t += dt;
    if (!parked) { v.speed = 0; v.accel = 0; v.braking = true; v.hazard = true; v.sig = 0; v.plan = null; }
    const sp = Math.hypot(w.vx, w.vz), decel = 7.5 * (1-.27*(this.living?.env.wetness || 0))*dt;
    if(v.rigid && w.controls) {
      w.controls.grip=1-.23*(this.living.env.wetness || 0);
      if(sp>.01 || w.t<3 || v.rigid.omega.lengthSq()>.0004 || Math.abs(v.rigid.vy)>.02) {
        advanceRigid(v,this.living.dispatch.police.world,dt,w.controls);
        v.pitch+=v.slope;
      }
      w.vx=v.vx; w.vz=v.vz; w.w=v.rigid.omega.y;
    } else {
      if (sp > decel) { w.vx -= w.vx / sp * decel; w.vz -= w.vz / sp * decel; } else w.vx = w.vz = 0;
      w.w *= Math.exp(-dt * 2.4);
      if (Math.abs(w.w) < 0.02) w.w = 0;
    }
    // Sleeping wrecks stay indexed for other bodies. A fresh impulse resets
    // the contact timer and velocities. Keep recovery and retirement live.
    if (sp || w.vx || w.vz || w.w || w.t<3 || Math.abs(v.roll || 0)>1e-6 && !v.rigid) {
      if (!v.rigid) v.yaw+=w.w*dt;
      let remaining=dt;
      // Bound impact iterations. The ordinary endpoint solver below stays
      // active even when this body has exhausted its sweep budget.
      for(let pass=0;pass<3 && remaining>0;pass++) {
        const dx=w.vx*remaining,dz=w.vz*remaining,travel=Math.hypot(dx,dz);
        let fraction=1,target=null;
        if (!parked && this.living && travel>.32) {
          for(const other of this.near(v.x,v.z,18+travel,this._sweep ||= [])) {
            if(other===v || !other.dims) continue;
            const at=sweepFraction(v,other,dx,dz);
            if(at<fraction) {fraction=at;target=other;}
          }
        }
        const nx=v.x+dx*fraction,nz=v.z+dz*fraction;
        const wall = this.wreckHits?.(nx, nz, v);
        if (!wall) { v.x = nx; v.z = nz; }
        else if (wall.x !== undefined) {
          // A kerb, parapet or building: the same contact solver as the player's car.
          v.x = nx + wall.x; v.z = nz + wall.z;
          const d = Math.hypot(wall.x, wall.z) || 1, n = this._wallN ||= { x: 0, y: 0, z: 0 }, at = this._wallAt ||= {};
          n.x = wall.x / d; n.z = wall.z / d;
          at.x = v.x - n.x * v.dims.W / 2; at.y = v.y + .5; at.z = v.z - n.z * v.dims.W / 2;
          resolveStatic(v, at, n, this.physics);
        }
        if (wall) {
          if (v.rigid) { w.vx=v.vx; w.vz=v.vz; w.w=v.rigid.omega.y; }
          break;
        }
        if(!target) break;
        resolveVehicles(v,target,this.physics ?? this.living);
        this.reindex(target);
        remaining*=1-fraction;
      }
      if(v.rigid) {v.vx=w.vx;v.vz=w.vz;}
      const path=this.paths[v.lane];
      if(sp>0 && path?.nearest) {
        const s=path.nearest(v.x,v.z,v.s,24);
        const at=path.sample(s,this._wreckPose ||= {});
        if(Math.abs(at.y-v.y)<1.2) { v.s=s;
          v.lat=(v.x-at.x)*Math.cos(at.yaw)-(v.z-at.z)*Math.sin(at.yaw)-v.latOff;
          if(!v.rigid) v.y=at.y; }
      }
      if(!v.rigid) v.roll = THREE.MathUtils.lerp(v.roll || 0, -w.w * Math.min(sp, 8) * 0.012, 1 - Math.exp(-dt * 8));
      v.distance = (v.distance || 0) + sp * dt; v.wrot = ((v.wrot || 0) + sp * dt / v.wr) % (Math.PI * 2);
      if (!parked) this.reindex(v);
      if (sp>0) {
        for (const b of this.near(v.x,v.z,18,this._debris ||= [])) {
          if (b!==v && resolveVehicles(v,b,this.physics ?? this.living)) { this.reindex(b); if (!parked) this.reindex(v); }
        }
      }
    }
    if (sp>0 && obstacles) for (const b of obstacles) if (b !== v && b.dims) resolveVehicles(v,b,this.physics);
    if (parked) {
      if (v.obb) { v.obb.x = v.x; v.obb.z = v.z; v.obb.c = Math.cos(v.yaw); v.obb.s = Math.sin(v.yaw); }
      v.row?.draw();
      if (!sp && !w.w) { v.wreck = null; loose.delete(v); }
      return;
    }
    const o = w.o ||= { kind: 'wreck', hw: v.dims.W / 2, hl: v.dims.L / 2 };
    o.x = v.x; o.y = v.y; o.z = v.z; o.yaw = v.yaw;
    this.physics?.block(v, o);
    if (this.living && !sp && w.t>10 && this.living.recover(v,focus)) {
      this.physics?.unblock(v); releaseCrash(v); return;
    }
    const away = !focus || Math.hypot(v.x - focus.x, v.z - focus.z) > 45;
    if (!this.living && w.t > 12 && sp === 0 && away && !this.inView(v)) { v.wreck = null; v.hazard = false; this.hide(v); v.respawn = 2 + R() * 3; }
  }

  place(v) {
    const p = this.paths[v.lane].sample(v.s, this._o);
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), off = v.lat + v.latOff;
    // right vector of heading (sin,cos) is (cos,-sin) -> offset to the right
    v.x = p.x + c * off; v.z = p.z - s * off; v.pyaw = p.yaw; v.y = p.y || 0; v.pitch = p.pitch || 0;
  }

  hide(v) {
    this.physics?.unblock(v);
    this.living?.retire(v);
    releaseCrash(v);
    if(v.routeLane!=null) {v.lane=v.routeLane;v.routeLane=null;}
    v.turnProgress=0;
    this.living?.fares.release(v);
    v.damageLevel=0;
    v.panelHits=v.crush=v.wear=null;
    v.lateralG=v.rollRate=v.dive=0;
    if (v.mind) { v.mind=null; v.trip=(v.trip || 0)+1; }
    v.active = false; v.respawn = 6; this.unindex(v);
    v.plan = null; v.sig = 0; v.stuck = 0; v.ghost = 0; v.wait = 0;
    const detail = this.details.get(v);
    if (detail) detail.group.visible = false;
  }

  // signed along-path distance (loops wrap to the short way round)
  rel(path, d) {
    if (path.open) return d;
    d = ((d % path.len) + path.len) % path.len;
    return d > path.len / 2 ? d - path.len : d;
  }

  // Precompute where lane paths meet (ring merges, diverges and crossings at the Digha chowk).
  // One zone object per unordered pair of paths, shared by both sides so both drivers agree on who goes first.
  buildZones() {
    const P = this.paths, CS = 4, H = (x, z) => Math.floor(x / CS) * 100003 + Math.floor(z / CS);
    const yAt = (p, i) => (p.y ? p.y[i] : 0);
    const idx = (p, k) => (p.open ? Math.max(0, Math.min(p.n - 1, k)) : ((k % p.n) + p.n) % p.n);
    const ringTan = (p, k) => {
      k = idx(p, k);
      for (const cz of [-C.ZEND, C.ZEND]) {
        const rx = p.x[k], rz = p.z[k] - cz, r = Math.hypot(rx, rz);
        if (r > 18 && r < 38 && Math.abs((rx * Math.sin(p.yaw[k]) + rz * Math.cos(p.yaw[k])) / r) < 0.45) return true;
      }
      return false;
    };
    const hashes = P.map((p) => {
      const m = new Map();
      for (let i = 0; i < p.n; i++) { const k = H(p.x[i], p.z[i]); let a = m.get(k); if (!a) m.set(k, a = []); a.push(i); }
      return m;
    });
    // Index occupied 4 m cells once. A path pair can only meet if two
    // samples share a cell or neighbouring cells (ZONE_D < CS). Preserve
    // path order so tied yield decisions are identical to the pair sweep.
    const owners = new Map();
    for (let i = 0; i < P.length; i++) {
      for (const key of hashes[i].keys()) {
        let list = owners.get(key);
        if (!list) owners.set(key, list = []);
        list.push(i);
      }
    }
    const neighbours = (i) => {
      const ids = new Set();
      for (const key of hashes[i].keys()) {
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const list = owners.get(key + dx * 100003 + dz);
          if (list) for (const j of list) if (j > i) ids.add(j);
        }
      }
      return [...ids].sort((a,b) => a-b);
    };
    this.portals = P[0]?.mainline ? lanePortals(P,hashes,owners,H) : null;
    this.zones = P.map(() => []);
    for (let i = 0; i < P.length; i++) for (const j of neighbours(i)) {
      const pi = P[i], pj = P[j];
      // Parallel marked lanes already use normal following and geometry checks.
      if ((pi.mainline && pj.mainline) || (pi.parallel && pi.parallel === pj.parallel)) continue;
      const hi = hashes[i], hj = hashes[j];
      // Only samples of i with a sample of j in a neighbouring cell can be near it. Walk whichever path covers
      // fewer cells to find them (the 20 km river lanes against a 100 m street would otherwise cost every sample).
      let candidates = null;
      if (hj.size < hi.size) {
        const found = [];
        for (const key of hj.keys()) {
          const cx = Math.floor(key / 100003 + .5), cz = key - cx * 100003;
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const arr = hi.get((cx + dx) * 100003 + cz + dz); if (arr) for (const k of arr) found.push(k);
          }
        }
        if (!found.length) continue;
        candidates = found;
      }
      const near = new Int32Array(pi.n).fill(-1);
      let any = false;
      for (let c = 0, count = candidates ? candidates.length : pi.n; c < count; c++) {
        const k = candidates ? candidates[c] : c;
        const x = pi.x[k], z = pi.z[k], y = yAt(pi, k), cx = Math.floor(x / CS), cz = Math.floor(z / CS);
        let best = -1, bd = ZONE_D * ZONE_D;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const arr = hj.get((cx + dx) * 100003 + cz + dz); if (!arr) continue;
          for (const q of arr) {
            const d2 = (pj.x[q] - x) ** 2 + (pj.z[q] - z) ** 2;
            if (d2 < bd && Math.abs(yAt(pj, q) - y) < 2) { bd = d2; best = q; }
          }
        }
        near[k] = best; if (best >= 0) any = true;
      }
      if (!any) continue;
      // group marked samples into runs (loops may wrap through index 0)
      let start = 0;
      if (!pi.open) { start = near.findIndex((q) => q < 0); if (start < 0) continue; }
      const runs = []; let run = null, hole = 0;
      for (let c = 0; c < pi.n; c++) {
        const k = (start + c) % pi.n;
        if (near[k] >= 0) { if (!run) run = { a: k, b: k, c0: c, c1: c }; run.b = k; run.c1 = c; hole = 0; }
        else if (run && ++hole > 3) { runs.push(run); run = null; }
      }
      if (run) runs.push(run);
      for (const r of runs) {
        const qa = near[r.a], qb = near[r.b];
        const dyaw = angleDelta(pi.yaw[r.a], pj.yaw[qa]);
        if (Math.abs(dyaw) > 2.65 && (r.c1 - r.c0) > 5) continue;   // opposite parallel carriageways: keep short crossing conflicts
        let lenJ = (qb - qa) * pj.spacing; if (!pj.open && lenJ < 0) lenJ += pj.len;
        const ringI = ringTan(pi, r.a - 16), ringJ = ringTan(pj, qa - 16);
        const z = {
          i, j, merge: Math.abs(dyaw) < 0.7,
          sI: r.a * pi.spacing, lenI: (r.c1 - r.c0 + 1) * pi.spacing,
          sJ: qa * pj.spacing, lenJ: Math.max(1, lenJ),
          penI: !ringI && ringJ ? ENTRY_YIELD : 0, penJ: !ringJ && ringI ? ENTRY_YIELD : 0,
          x: pi.x[r.a], z: pi.z[r.a],
        };
        this.zones[i].push(z); this.zones[j].push(z);
        this.stats.zones++;
      }
    }
  }

  inView(v) {
    const cam = this.cam, f = this._frustum;
    if (!cam || !f) return false;
    const dx = v.x - cam.position.x, dz = v.z - cam.position.z, d2 = dx * dx + dz * dz;
    if (d2 < 900) return true;
    if (d2 > 640000) return false;
    const sp = this._vs ||= new THREE.Sphere();
    sp.center.set(v.x, v.y + 1, v.z); sp.radius = v.dims.L + 4;
    return f.intersectsSphere(sp);
  }

  // Who am I following? Same lane by path order, neighbours on straights by geometry, junction
  // conflicts by projecting the other driver onto my path, plus pedestrians / player / parked cars.
  findLead(a, obstacles) {
    const path = this.paths[a.lane], list = this.byLane[a.lane];
    const hw = a.dims.W / 2, offA = a.lat + a.latOff;
    let gap = 60, lead = null, leadV = 0, kind = null;
    for (let k = 1; k < list.length; k++) {
      let j = a.idx + k;
      if (j >= list.length) { if (path.open) break; j -= list.length; }
      const b = list[j]; if (b === a) break;
      let ds = b.s - a.s; if (ds < 0) ds += path.len;
      if (ds - 12 > gap) break;
      if (Math.abs(offA - b.lat - b.latOff) >= hw + b.dims.W / 2 + 0.3) continue;   // a bike filtering past
      gap = ds - (a.dims.L + b.dims.L) / 2; lead = b; leadV = b.speed; kind = 'lane';
      break;
    }
    a.laneLead = lead; a.laneGap = gap;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    if (path.straight(a.s)) for (const b of this.near(a.x, a.z, 40, this._leadNearby ||= [])) {
      if (b === a || b.lane === a.lane || !sameLevel(a.y, a.dims.H, b)) continue;
      const hd = Math.cos(b.yaw - a.yaw);
      const dx = b.x - a.x, dz = b.z - a.z; if (dx * dx + dz * dz > 1600) continue;
      const d = dx * fx + dz * fz; if (d <= 0) continue;
      const dy = b.yaw - a.yaw;
      const bProjW = hd >= 0.5 ? b.dims.W / 2 : (Math.abs(b.dims.L * Math.sin(dy)) + Math.abs(b.dims.W * Math.cos(dy))) * 0.5;
      const bProjL = hd >= 0.5 ? b.dims.L / 2 : (Math.abs(b.dims.L * Math.cos(dy)) + Math.abs(b.dims.W * Math.sin(dy))) * 0.5;
      if (hd < 0.5 && d > Math.max(9, a.speed * 1.4 + 3)) continue;
      if (Math.abs(dx * fz - dz * fx) < hw + bProjW + (hd >= .94 ? .08 : .24)) {
        const g = d - a.dims.L / 2 - bProjL;
        if (g < gap) { gap = g; lead = b; leadV = hd > 0.25 ? b.speed * hd : 0; kind = 'side'; }
      }
    }
    for (const o of this.obstacleGrid?.query(obstacles,a.x,a.z,60) ?? obstacles) {
      if (o.dims ? !sameLevel(a.y, a.dims.H, o) : Math.abs(o.y - a.y) > 1.9) continue;
      const dx = o.x - a.x, dz = o.z - a.z; if (dx * dx + dz * dz > 3600) continue;
      const d = dx * fx + dz * fz; if (d <= 0) continue;
      const l = dx * fz - dz * fx;
      const ow = o.dims ? o.dims.W / 2 : o.r, ol = o.dims ? o.dims.L / 2 : o.r;
      if (Math.abs(l) < hw + ow + 0.4) {
        let g = d - a.dims.L / 2 - ol;
        // On a bend the straight-ahead test sweeps across the kerb and the median, so a car parked
        // beside the road would hold up the lane forever. Measure along and across the lane instead.
        if (!path.straight(a.s)) {
          const so = path.nearest(o.x, o.z, a.s, 30), q = path.sample(so, this._obsAt ||= {});
          const ox = o.x - q.x, oz = o.z - q.z, across = ox * Math.cos(q.yaw) - oz * Math.sin(q.yaw);
          const ahead = this.rel(path, so - a.s);
          if (ahead <= 0 || Math.abs(across - offA) >= hw + ow + 0.4) continue;
          g = ahead - a.dims.L / 2 - ol;
        }
        if (g < gap) { gap = g; lead = o; leadV = o.dims && o.yaw !== undefined ? Math.max(0, (o.speed || 0) * Math.cos(o.yaw - a.yaw)) : 0; kind = 'obs'; }
      }
    }
    if (!(a.ghost > 0)) for (const z of this.zones[a.lane]) {
      const me = z.i === a.lane;
      const ea = this.rel(path, (me ? z.sI : z.sJ) - a.s), lenA = me ? z.lenI : z.lenJ;
      if (ea > LOOK || ea < -lenA - a.dims.L / 2) continue;
      const oj = me ? z.j : z.i, pj = this.paths[oj], sB = me ? z.sJ : z.sI, lenB = me ? z.lenJ : z.lenI;
      // priority key: distance to the zone, + a give-way penalty when entering the ring,
      // - assertiveness that builds while waiting (Indian-style nosing in, so an entry never starves)
      const keyA = ea + (ea > 0 ? (me ? z.penI : z.penJ) : 0) - Math.min(12, a.wait * 2.5), penB = me ? z.penJ : z.penI;
      for (const b of this.byLane[oj]) {
        const eb = this.rel(pj, sB - b.s);
        if (eb > LOOK || eb < -lenB - b.dims.L / 2) continue;
        if (!sameLevel(a.y, a.dims.H, b)) continue;
        if (ea < 0 && eb > 0) continue;   // I'm already in the zone: never back off for someone outside it
        const keyB = eb + (eb > 0 ? penB : 0) - Math.min(12, b.wait * 2.5);
        if (!(eb < 0 && ea > 0) && (keyB > keyA || (keyB === keyA && b.id > a.id))) continue;   // I go first
        let g, lv;
        if (z.merge && eb <= ea) { g = ea - eb - (a.dims.L + b.dims.L) / 2; lv = b.speed; }   // zip in behind
        else if (z.merge) { g = ea - a.dims.L / 2 - 1; lv = 0; }                               // give way at the entry
        else { if (ea < 0) continue; g = ea - a.dims.L / 2 - b.dims.W / 2 - 0.8; lv = 0; }     // wait for the crossing to clear
        if (g < gap) { gap = g; lead = b; leadV = lv; kind = 'zone'; }
      }
      // don't block the box: wait before a crossing until there is room on the far side of it
      const ll = a.laneLead;
      if (!z.merge && ea > 0 && ea < 25 && ll && ll.speed < 1.5) {
        let ds = ll.s - a.s; if (!path.open && ds < 0) ds += path.len;
        if (ds - ll.dims.L / 2 < ea + lenA + a.dims.L + 1) {
          const g = ea - a.dims.L / 2 - 1;
          if (g < gap) { gap = g; lead = ll; leadV = 0; kind = 'lane'; }
        }
      }
    }
    a.gap = gap; a.lead = lead; a.leadV = leadV; a.leadKind = kind;
  }

  // Kinematic bicycle on the lane: e = offset right of the lane line, heading = yaw. The car steers (pure
  // pursuit) toward a point Ld ahead at its wanted offset (v.latOff); the front wheel angle is limited by lock,
  // by lateral grip at speed and by how fast a driver winds the wheel. Offset and heading change only with the
  // distance rolled (ds), so a stopped car cannot slide sideways and a lane change is an S-shaped arc.
  steerAlongPath(v, dt, ds, prevOff, prevYaw, prevPathYaw) {
    const wb = Math.max(1.1, v.dims.L * 0.6), sp = Math.max(0.5, v.speed);
    // path curvature feed-forward (smoothed: polyline vertices make the raw value spiky)
    if (ds > 1e-4) v.kp = THREE.MathUtils.lerp(v.kp || 0, THREE.MathUtils.clamp(angleDelta(v.pyaw, prevPathYaw) / ds, -0.25, 0.25), 1 - Math.exp(-dt * 6));
    let yaw = prevYaw, e = prevOff;
    const want = v.latOff, psi = angleDelta(yaw, v.pyaw);
    const Ld = THREE.MathUtils.clamp(3.2 + v.speed * 1.15, 4.5, 30);
    // angle to the aim point, relative to the car's heading (offset to the right = positive heading error)
    // (the heading term is weighted a little over 1 so the car settles onto the new line without weaving past it)
    const alpha = Math.atan2(want - e, Ld) - 1.3 * psi;
    const kappa = (v.kp || 0) + 2 * Math.sin(alpha) / Ld;
    const lock = v.type === 'bike' ? 0.7 : v.type === 'bus' || v.type === 'truck' ? 0.6 : 0.62;
    const grip = Math.atan(wb * 4.2 / (sp * sp));   // ~0.43 g lateral at most
    const dMax = Math.min(lock, grip);
    const want_d = THREE.MathUtils.clamp(Math.atan(kappa * wb), -dMax, dMax);
    const rate = 1.6 * dt;   // rad/s at the road wheels: a calm wind of the steering wheel
    const d = THREE.MathUtils.clamp((v.steer || 0) + THREE.MathUtils.clamp(want_d - (v.steer || 0), -rate, rate), -dMax, dMax);
    v.steer = d;
    if (ds > 0) {
      const k = Math.tan(d) / wb, mid = yaw + k * ds * 0.5;
      yaw += k * ds;
      e += Math.sin(angleDelta(mid, v.pyaw)) * ds;
    }
    // never wander more than a lane off its line, never point across the road
    e = THREE.MathUtils.clamp(e, want - 4.5, want + 4.5);
    const rel = THREE.MathUtils.clamp(angleDelta(yaw, v.pyaw), -0.75, 0.75);
    v.yaw = v.pyaw + rel;
    v.lat = e - v.latOff;
    const yawNow = v.yaw;
    this.place(v);   // the lane line plus the integrated offset
    v.yaw = yawNow;
  }

  changeLane(v, nl, ds) {
    const path = this.paths[v.lane], np = this.paths[nl];
    const aheadX = v.x + Math.sin(v.pyaw) * ds, aheadZ = v.z + Math.cos(v.pyaw) * ds;
    const anchor = np.nearest(aheadX, aheadZ, v.s * np.len / path.len);
    const at = np.sample(anchor, this._laneSample ||= {});
    const remainder = (aheadX - at.x) * Math.sin(at.yaw) + (aheadZ - at.z) * Math.cos(at.yaw);
    const ns = np.wrap(anchor + remainder);
    const q = np.sample(ns, {});
    // keep visual continuity: start offset where we are, ease to 0
    const c = Math.cos(q.yaw), s = Math.sin(q.yaw);
    v.lat = (aheadX - q.x) * c - (aheadZ - q.z) * s - v.latOff;
    v.change = 0;
    v.lane = nl; v.s = ns;
  }

  // env-life: the share of each kind that is out at this hour: late at night mostly bikes and the trucks let in
  // after 22:00, few cars and hardly any buses or autos
  densFor(v) {
    const m = this.env?.nightMix || 0; if (!m) return this.dens;
    const k = v.type === 'bike' ? 1 + 1.4 * m : v.type === 'truck' ? 1 + 1.2 * m : v.type === 'bus' || v.type === 'auto' ? 1 - 0.75 * m : 1 - 0.35 * m;
    return this.dens * k;
  }
  // Obstacles expose vehicle dimensions or a pedestrian collision radius.
  update(dt, obstacles, focus) {
    const grid=this.obstacleGrid ||= new ObstacleGrid();
    grid.begin(obstacles);
    try { this.moveTraffic(dt,obstacles,focus); }
    finally { grid.end(); }
  }

  moveTraffic(dt,obstacles,focus) {
    this.age += dt;
    const V = this.vehicles, n = V.length;
    const bubble = focus && this.bubble;
    if (bubble) this.followBubble(bubble, focus, obstacles);
    if (focus) this.local?.update(focus, obstacles);
    if (focus) this.signals?.update(this.age, focus);
    for (const v of loose) this.wreckStep(v, dt, focus, obstacles);
    // Time of day: sunset is rush hour on Marine Drive, afternoons are steady, late night thins right out.
    // env-life: when the living city drives traffic (this.env), density follows ENV.trafficLevel (rush hours x weather)
    const E = this.env, nt = this.night;
    const dens = E ? E.dens : nt <= 0.24 ? 0.84 + 0.16 * nt / 0.24 : 1 - 0.55 * Math.min(1, (nt - 0.24) / 0.7);
    const eSpeed = E ? E.speed : 1, eHead = E ? E.head : 1, eDecel = E ? E.decel : 3.75;
    // rush-hour platoons: respawns come in pulses per lane, so cars travel in bunches with gaps between
    const pulse = E && E.platoon > 0.05 ? E.platoon : 0;
    this.dens += (dens - this.dens) * Math.min(1, dt * 0.4);
    // The unified map has many more street segments than active vehicles.
    const occupied = this._occupied ||= [];
    for (const lane of occupied) lane.length = 0;
    occupied.length = 0;
    for (const v of V) if (v.active) {
      const lane = this.byLane[v.lane];
      if (!lane.length) occupied.push(lane);
      lane.push(v);
    }
    for (const lane of occupied) {
      if (lane.length > 1) lane.sort((a, b) => a.s - b.s);
      for (let i = 0; i < lane.length; i++) lane[i].idx = i;
    }
    // sim14: distance-tiered simulation. A car out of view and past SIM_MID m from the player is driven every
    // 2nd frame, past SIM_FAR m every 4th, with the time it skipped; nothing it does there can be seen, and it
    // is back on every frame as soon as it is in view or close (so in-view motion stays exactly as smooth).
    const load = this.quality.high ? 0 : this.quality.budget || 0;
    const midRange = SIM_MID - load * 22, farRange = SIM_FAR - load * 45;
    const frameDt = dt, tick = this.simTick = (this.simTick || 0) + 1;
    for (let i = 0; i < n; i++) {
      const v = V[i];
      if (!v.active) { v.wasSet = false; continue; }
      v.simDt = frameDt;
      if (focus && !v.jacked) {
        const dx = v.x - focus.x, dz = v.z - focus.z, d2 = dx * dx + dz * dz;
        const every = d2 < midRange * midRange ? 1 : d2 < farRange * farRange && !(this.chunks?.lodAt(v.x, v.z) > 1) ? 2 : 4;   // chunks: world.chunks (streaming LOD tiers)
        if (every > 1 && !this.inView(v)) {
          v.simLag = (v.simLag || 0) + frameDt;
          if ((tick + i) % every !== 0 && v.simLag < every / 60 + 0.05) {
            v.simDt = 0; this.stats.simSkipped = (this.stats.simSkipped || 0) + 1;
            v.wasX = v.x; v.wasY = v.y; v.wasZ = v.z; v.wasYaw = v.yaw; v.wasPitch = v.pitch || 0; v.wasRoll = v.roll || 0; v.wasRot = v.wrot || 0; v.wasSet = true;
            continue;
          }
          v.simDt = Math.min(v.simLag, 0.1);
        }
        v.simLag = 0;
      }
      this.stats.simRun = (this.stats.simRun || 0) + 1;
      this.findLead(v, obstacles);
      v.wasX = v.x; v.wasY = v.y; v.wasZ = v.z; v.wasYaw = v.yaw; v.wasPitch = v.pitch || 0; v.wasRoll = v.roll || 0; v.wasRot = v.wrot || 0; v.wasSet = true;
    }
    for (let i = 0; i < n; i++) {
      const v = V[i];
      if (v.active && v.simDt === 0) continue;   // sim14: skipped this frame (see above)
      const dt = v.active && v.simDt ? v.simDt : frameDt;
      if (!v.active) {
        if (v.rank > this.densFor(v)) continue;   // parked for the night
        if (pulse && Math.sin(this.age * 0.16 + v.lane * 2.1) < -0.25 * pulse) continue;   // between platoons
        v.respawn -= dt;
        if (v.respawn <= 0) this.tryRespawn(v, focus, obstacles);
        continue;
      }
      if (v.wreck) { this.wreckStep(v, dt, focus, obstacles); continue; }
      const fromFocus = focus ? Math.hypot(v.x - focus.x, v.z - focus.z) : 1e9, far = fromFocus > 60;
      // left the busy stretch around the player: come back in at its other end
      if (bubble && v.lane < bubble.lanes && fromFocus > bubble.reach && !this.inView(v)) { this.hide(v); v.respawn = R() * .5; continue; }
      if (!v.mind?.pursuit && v.rank > this.densFor(v) + 0.02 && R() < dt && far && !this.inView(v)) { this.hide(v); this.stats.dormant++; continue; }
      const oldS = v.s, oldLane = v.lane, oldLat = v.lat, oldOff = v.latOff;
      const oldX = v.x, oldZ = v.z, oldYaw = v.yaw, oldPitch = v.pitch, oldSpeed = v.speed, oldSteer = v.steer || 0;
      const path = this.paths[v.lane];
      const onRing = !path.straight(v.s);
      v.ghost = Math.max(0, v.ghost - dt);
      // every driver is different: personality, surging speed, drifting inside the lane
      if (v.pers === undefined) { v.pers = v.type === 'bus' || v.type === 'truck' ? 0.7 + R() * 0.3 : 0.82 + R() * 0.32; v.ph = R() * 50; v.latBase = v.latOff; v.wAmp = v.type === 'bike' ? 0.20 + R() * 0.26 : v.type === 'auto' ? 0.12 + R() * 0.17 : 0.025 + R() * 0.075; }
      v.ph += dt * Math.min(1, v.speed / 2.8);
      // bikes slip between / beside slow cars instead of queueing behind them
      if (v.type === 'bike' && !onRing && v.lead && (v.leadKind === 'lane' || (v.leadKind === 'obs' && v.lead.dims)) && v.lead.type !== 'bike' && v.gap < 9 && v.leadV < 5 && !(v.stopT > 0)) {
        if (!(v.filtT > 0)) v.filtSide = path.localSpeed ? .95 : path.open ? 1.6 : v.lane === 0 ? 1.8 : (R() < 0.6 ? 2.4 : -1.8);
        v.filtT = 3;
      }
      v.filtT -= onRing ? dt * 4 : dt;
      const ft = path.borrow && v.mind?.dodge>this.living?.t ? -path.borrow*1.55 : v.filtT > 0 ? v.filtSide - v.latBase : 0;
      v.filt += THREE.MathUtils.clamp(ft - v.filt, -dt * 1.1, dt * 1.1);
      v.latOff = v.latBase + Math.sin(v.ph * (0.13 + v.pers * 0.1)) * v.wAmp + Math.sin(v.ph * 0.031) * v.wAmp * 0.28 + (v.pull || 0) + v.filt;
      let target = v.des * v.pers * (1 + 0.037 * Math.sin(v.ph * 0.21)) * (onRing ? 0.49 : 1) * eSpeed;
      if (path.localSpeed) target = Math.min(target, path.localSpeed * (0.72 + v.rank * .36) * eSpeed);
      // late at night a few bikes tear down the empty drive
      if (E && E.nightBikes > 0.05 && v.type === 'bike' && v.rank < 0.35) target *= 1 + 0.5 * E.nightBikes;
      // Preview the bend at 5 Hz. Limit lateral acceleration before entering it,
      // leaving the existing jerk and queue controller in charge of braking.
      if (v.bendLane !== v.lane || (v.bendTimer -= dt) <= 0) {
        v.bendLane = v.lane;
        v.bendTimer = .16 + .08 * v.rank;
        const ahead = Math.max(8, v.speed * 1.8);
        // Check each half independently. An S-bend can have the same
        // heading at both ends even when the first corner is tight.
        const sample = this._bendSample ||= {};
        const middle = path.sample(path.wrap(v.s + ahead * .5), sample).yaw;
        const heading = path.sample(path.wrap(v.s + ahead), sample).yaw;
        const entry = Math.abs(angleDelta(middle, v.pyaw));
        const exit = Math.abs(angleDelta(heading, middle));
        const grip = v.type === 'bus' || v.type === 'truck' ? 1.65 : v.type === 'bike' ? 2.8 : 2.25;
        const limit2 = angle => angle < .035 ? Infinity : grip * ahead * .5 / angle;
        // Keep two m/s² of comfortable braking distance for the second half.
        v.bendLimit = Math.max(3, Math.sqrt(Math.min(limit2(entry), limit2(exit) + 2 * ahead)));
      }
      if (v.mind) target *= v.mind.pace*(1-.55*(v.damageLevel || 0));
      target = Math.min(target, v.bendLimit * (1 - .19 * WET.wet));
      let signalGap = Infinity, ignoredRed = Infinity;
      if (path.signals) for (const stop of path.signals) {
        const d = stop.s - v.s - v.dims.L / 2;
        if (stop.phase === 2 || d < -.3 || d > 55) continue;
        if (stop.phase === 1 && d < v.speed * .65 + v.speed ** 2 / 7) continue;
        if (v.mind?.runRed && stop.phase===0 && d>=0 && d<9) { ignoredRed=Math.min(d,ignoredRed); continue; }
        signalGap = Math.min(signalGap, Math.max(0, d - .8));
        // Reserve reaction distance while acceleration ramps down.
        const room = Math.max(0, signalGap - .65 * v.speed);
        target = Math.min(target, Math.sqrt(4 * room), room * 1.35);
      }
      if (path.checks) for (const s of path.checks) {
        const ahead = s - v.s;
        if (ahead < -10 || ahead > 145) continue;
        // Ease down before the cones, with room for buses to brake in rain.
        const distance = Math.max(0, ahead - 24);
        const a=v.mind?.traits;
        const excess=a && v.mind.ticket<=this.living.t && v.mind.hold<=this.living.t ?
          Math.max(0,a.urgency*.35+a.aggression*.35-a.compliance*.6-.29):0;
        target = Math.min(target, Math.sqrt((path.checkSpeed*(1+excess)) ** 2 + 4.2 * eSpeed * distance));
      }
      // Only a patrol approaching from behind on this carriageway gets priority.
      let yieldLane = v.mind?.state==='yield' && path.mainline && path.adjacent>=0;
      if (path.mainline && path.adjacent >= 0 && this.patrols?.length) {
        for (const unit of this.patrols) {
          if (unit.path !== path || unit.s >= v.s || v.s - unit.s > 52 || Math.abs(unit.y - v.y) > 2.5) continue;
          yieldLane = true;
          break;
        }
      }
      // dense fog: some drivers crawl with their hazards on
      v.hazard = !!E && E.hazard > 0.05 && v.rank < 0.15 * E.hazard && !v.parked;
      // autos stop at the roadside for passengers
      if (v.type === 'auto' && !onRing && v.lane === 1 && !path.open && !(v.stopT > 0) && !v.plan && R() < dt * 0.012) { v.stopT = 6 + R() * 10; v.sig = 1; }
      // monsoon: some bikers pull over under a flyover / bridge deck and wait for the rain to ease
      if (E && v.type === 'bike' && !onRing && v.lane % 2 === 1 && (path.mainline || !path.open) && !v.plan) {
        if (E.rainPark > 0.05 && !(v.stopT > 0) && v.rank < 0.45 * E.rainPark && R() < dt * 1.5 && E.overhead?.(v.x, v.z, v.y)) {
          const q = path.sample(path.wrap(v.s + Math.max(5, v.speed * 1.4)), this._layBy ||= {});
          const offset = v.latBase + 2.1;
          const x = q.x + Math.cos(q.yaw) * offset, z = q.z - Math.sin(q.yaw) * offset;
          if (!E.canShelter || E.canShelter(x, z, q.y, v.dims.W * .6)) {
            v.stopT = 40 + R() * 90; v.sig = 1; v.rainStop = true; v.shelterApproach = 6;
          }
        } else if (v.rainStop && E.rainPark < 0.05) { v.rainStop = false; v.stopT = Math.min(v.stopT || 0, 1 + R() * 6); }
      }
      // A nearby emergency vehicle approaching from behind gets priority.
      const urgent = this.priorityVehicle;
      if (urgent && !v.jacked && !onRing && !v.plan && this.shouldYield(v, urgent)) {
        // The lateral pull needs forward movement. Let a stopped driver
        // start rolling again instead of renewing a stop in the travel lane.
        if (v.speed > .5 || v.pull > 2) v.stopT = Math.max(v.stopT || 0, 1.4);
      }
      if (v.stopT > 0) {
        v.pull = Math.min(2.1, (v.pull || 0) + dt * Math.min(1, v.speed * 0.22));
        const pulledOver = v.lat + v.latOff >= v.latBase + 1.72 &&
          (!v.rainStop || !E?.canShelter || E.canShelter(v.x, v.z, v.y, v.dims.W * .6));
        if (v.rainStop && !pulledOver && (v.shelterApproach -= dt) <= 0) {
          // A queue or barrier can prevent the pull-out. Join the lane again.
          v.rainStop = false; v.stopT = 0; v.sig = 0;
        } else {
          target = (v.rainStop ? pulledOver : v.pull > 2 || v.speed < .14) ? 0 : Math.min(target, 4.2);
          if (target === 0 && (!v.rainStop || pulledOver)) {
            v.stopT -= dt;
            if (v.stopT <= 0) { v.rainStop = false; v.sig = v.indic ? -1 : 0; }
          }
        }
      } else if (v.pull) { v.pull = Math.max(0, v.pull - dt * Math.min(0.76, v.speed * 0.14)); if (v.pull < 0.1 && v.sig === -1 && !v.plan) v.sig = 0; }
      const leadV = v.leadV || 0;
      // behind something standing still that is not part of the queue (a parked or stopped car) a driver leaves
      // room to steer out round it
      const room = v.leadKind === 'obs' && leadV < 0.5 && v.lead?.dims ? 3 : 0;
      const cushion = 2.6 + room + Math.max(0, v.speed - leadV) * 0.58 + v.speed * 0.42 * eHead * (v.mind?.spacing ?? 1);
      let safe = Math.sqrt(Math.max(0, leadV * leadV + 2 * eDecel * (v.gap - cushion)));
      // Ease forward at walking pace when a parallel lane change leaves both
      // cars alongside each other. The footprint check still guards each step.
      if (v.leadKind === 'side' && leadV < .3 && v.speed < 1 && v.lead &&
          Math.cos(v.yaw - v.lead.yaw) > .91 && v.gap > -.12) safe = Math.max(safe, .72);
      // pulling out round the stopped car it was stuck behind: creep on while the nose swings clear of it
      // (the footprint check below still stops it short of touching), instead of waiting for it to move
      const round = v.pullOut && v.lead && v.lead === v.pullFrom;
      target = Math.min(target, round ? (v.gap > 0.9 ? 2.4 : 0) : safe);
      // still well off the new lane's line (pulling out round something): roll out slowly, the wheel on lock
      if (v.pullOut && Math.abs(v.lat) < 0.6) v.pullOut = false;
      if (v.pullOut) target = Math.min(target, 2.4 + 5 * (1 - Math.min(1, Math.abs(v.lat) / 3)));
      if (v.mind) {
        target=Math.min(target,v.mind.cap);
        if (v.mind.state==='accident') v.hazard=true;
      }
      let edge=v.mind?.route?.turns[0];
      if(edge && (edge.path!==path || v.s>edge.from+.01)) {
        v.mind.route=null;edge=null;v.turnProgress=0;
      }
      if(edge && edge.from-v.s<24) target=Math.min(target,4);
      if (v.jacked) target = 0;   // being dragged out of it
      let wantedAccel = THREE.MathUtils.clamp((target - v.speed) * 1.25, -6.3, TYPES[v.type].accel * 0.52);
      if(this.living && !v.mech) wantedAccel=limitAcceleration(v,wantedAccel,this.living.env.wetness || 0);
      const jerk = v.gap < Math.max(5, v.speed * 0.49) ? 20 : 5.5;
      const a0 = v.accel || 0;
      v.accel = a0 + THREE.MathUtils.clamp(wantedAccel - a0, -jerk * dt, jerk * dt);
      const waitingForGreen = signalGap < Infinity;
      const nextSpeed = Math.min(Math.sqrt(9 * signalGap), Math.max(0, v.speed + v.accel * dt));
      const ds = Math.min(signalGap, (v.speed + nextSpeed) * dt * 0.5);
      v.speed = nextSpeed;
      v.braking = v.accel < -0.72 || v.gap < 4.6 || (waitingForGreen && v.speed < 1);
      if (path.open && v.s + ds >= path.len - 1) { this.hide(v); continue; }
      v.s = path.wrap(v.s + ds);
      // lane changes on straights: overtaking, getting round something stopped, drifting back left
      const indicating=!!v.sig;
      v.cool -= dt;
      if (edge) {
        v.plan=null;
        if(edge.from-oldS<20) v.sig=Math.sign(Math.sin(edge.end.yaw-edge.start.yaw));
      } else if (v.plan) {   // indicate first, then go when the gap is there
        v.plan.t -= dt;
        if (v.plan.t <= 0) {
          if (Math.abs(v.lat) < 0.5 && (!onRing || v.plan.sq) && this.laneClear(v, v.plan.nl, obstacles, v.plan.sq)) { this.changeLane(v, v.plan.nl, ds); v.pullOut = v.plan.sq; v.pullFrom = v.plan.sq ? v.lead : null; v.plan = null; }
          else if (v.plan.t < -2.5) { v.plan = null; v.sig = 0; }
        }
      } else if (v.mind?.squeeze && !onRing && path.mainline && path.adjacent>=0 && !v.stopT && !v.pull &&
                 v.change>=1 && Math.abs(v.lat)<.3 && this.laneClear(v,path.adjacent,obstacles,true)) {
        v.plan={nl:path.adjacent,t:.22,sq:true,risky:true}; v.cool=6;
      } else if (yieldLane && !onRing && !v.stopT && !v.pull && v.change >= 1 &&
                 Math.abs(v.lat) < .3 && this.laneClear(v, path.adjacent, obstacles)) {
        v.plan = { nl: path.adjacent, t: .55, sq: false };
        v.sig = Math.sign(path.adjacent - v.lane);
        v.cool = 5;
      } else if (v.cool < 0 && Math.abs(v.lat) < 0.32 && (!path.open || path.mainline) && !(v.stopT > 0)) {
        // Stuck behind something that isn't moving (a parked car, an auto loading up, the player's car): edge out,
        // even on the chowk approach as long as the road is still straight there.
        const blocked = v.lead && v.leadKind !== 'zone' && leadV < 0.5 && v.gap < 14 && v.speed < 3 && path.straight(v.s, 40);
        const impulse = !onRing && v.pers > 1.07 && R() < dt * 0.026;   // aggressive drivers switch lanes just because
        const slowLead = !onRing && v.gap < 25 && v.lead && leadV < v.des * v.pers - 2;
        const keepLeft = !onRing && (path.mainline ? v.lane % 2 === 0 : v.lane === 0) && v.gap > 35 && R() < dt * (v.type === 'truck' || v.type === 'bus' ? 0.3 : 0.02);
        if ((v.speed > 3 || blocked) && (impulse || blocked || slowLead || keepLeft)) {
          v.cool = 3 + R() * 3;
          const dirs = keepLeft && !blocked && !slowLead ? [1] : R() < 0.5 ? [-1, 1] : [1, -1];
          for (const d of dirs) {
            const nl = v.lane + d;
            if (path.mainline ? nl !== path.adjacent : nl < 0 || nl >= C.LANE_X.length) continue;
            if (v.type === 'auto' && (path.mainline ? nl % 2 === 0 : nl === 0) && !blocked) continue;   // autos keep left unless something blocks them
            if (this.laneClear(v, nl, obstacles, blocked)) {
              v.plan = { nl, t: blocked ? 1.1 + R() * 0.9 : 0.45 + R() * 0.9, sq: blocked };   // a blocked driver indicates, looks, then goes
              v.sig = v.indic || blocked ? d : 0;
              break;
            }
          }
        }
      }
      v.change = Math.min(1, (v.change ?? 1) + dt * 1.3);
      // the indicator goes off once the car is settled in its new lane (wheel straight), as a stalk self-cancels
      if (!v.plan && v.change > 0.9 && Math.abs(v.lat) < 0.35 && Math.abs(v.steer || 0) < 0.05 && Math.abs(v.sig) === 1 && !(v.stopT > 0) && !(v.pull > 0.1)) v.sig = 0;
      // Lateral motion is driven, not slid: the offset from the lane line only changes as the car rolls forward
      // along its heading, and the heading only turns as fast as the front wheels allow (kinematic bicycle).
      const prevOff = v.lane !== oldLane ? v.lat + v.latOff : oldLat + oldOff;
      const prevPathYaw = v.pyaw;
      const turning=edge && (v.turnProgress || v.s>=edge.from);
      let f;
      if(turning) {
        const len=Math.hypot(edge.end.x-edge.start.x,edge.end.z-edge.start.z);
        f=Math.min(1,(v.turnProgress || 0)+(v.turnProgress?ds:v.s-edge.from)/len);
        this.living.dispatch.nav.turn(edge,f,v);
        const offset=(oldLat+oldOff)*(1-f);
        v.x+=Math.cos(v.yaw)*offset;v.z-=Math.sin(v.yaw)*offset;
        v.pyaw=v.yaw; v.s=edge.from;
        v.steer=THREE.MathUtils.clamp(Math.atan2(angleDelta(v.yaw,oldYaw)*v.dims.L*.6,Math.max(.01,ds)),-.6,.6);
      } else {
        this.place(v);
        this.steerAlongPath(v, dt, ds, prevOff, oldYaw, prevPathYaw);
      }
      // A lane change and a junction share the same footprint check.
      const previous = this._previousRoom ||= {};
      previous.x=oldX; previous.z=oldZ; previous.c=Math.cos(oldYaw); previous.s=Math.sin(oldYaw);
      previous.hw=v.dims.W/2+.03; previous.hl=v.dims.L/2+.12;
      this.contactStep=false;
      if ((turning && this.local && !this.local.clearAt(v)) || !this.roomAt(v, obstacles, .12, true, previous)) {
        if (this.contactStep) { v.braking=true; continue; }
        v.s = oldS; v.lane = oldLane; v.lat = oldLat; v.latOff = oldOff;
        this.place(v);
        v.x = oldX; v.z = oldZ; v.pitch = oldPitch; v.yaw = oldYaw; v.steer = oldSteer;
        v.speed = 0; v.accel = -Math.min(5.5, oldSpeed / dt); v.braking = true;
        v.leadKind ||= 'room';
      } else {
        if(turning) {
          v.turnProgress=f;
          if(f>=1) {
            v.routeLane ??= oldLane;
            v.lane=this.living.dispatch.nav.index.get(edge.dest);v.s=edge.to;
            v.turnProgress=0;v.lat=-v.latOff;v.sig=0;
            v.mind.route.turns.shift();this.living.journeys.stats.transfers++;
          }
        }
        this.reindex(v);
        if (path.checks && v.mind && v.speed>path.checkSpeed*1.1 &&
            path.checks.some(s=>oldS<s && v.s>=s)) this.living.violation(v,'checkpoint speeding');
        if (ds>ignoredRed) this.living?.violation(v,'red light');
        if (!turning && v.mind && v.lane!==oldLane) {
          v.mind.merge={lane:v.lane,indicating,until:this.age+6};
        }
        const merge=v.mind?.merge;
        if (merge && (Math.abs(v.lat+v.latOff)<1.4 || this.age>merge.until)) {
          if (v.lane===merge.lane && this.age<=merge.until) this.living.merge(v,merge.indicating);
          v.mind.merge=null;
        }
      }
      // Preserve queues during a red phase. For other prolonged stops,
      // out of sight it quietly respawns, in sight a junction standoff gets nudged through.
      if (!waitingForGreen && v.speed < 0.4 && !(v.stopT > 0)) v.stuck += dt; else v.stuck = 0;
      if (v.stuck > 6 && !v.mind?.pursuit && !(v.mind?.hold>this.living?.t) && !this.inView(v)) { this.hide(v); v.respawn = 0.5 + R(); this.stats.watchdog++; continue; }
      if (v.leadKind === 'zone' && v.speed < 1.5) v.wait += dt; else if (v.speed > 3) v.wait = 0;
      if (v.stuck > STUCK_GHOST && v.leadKind === 'zone') { v.wait += 4; v.stuck = STUCK_GHOST - 3; }
      const travelled = Math.hypot(v.x - oldX, v.z - oldZ);
      const turnRate = angleDelta(v.yaw, oldYaw) / Math.max(dt, 0.001);
      const bank = v.type === 'bike' ? THREE.MathUtils.clamp(-Math.atan(turnRate*v.speed/9.81), -.49, .49) : -turnRate*v.speed*.0034;
      if(this.living && v.type!=='bike') suspension(v,turnRate,dt);
      else v.roll = THREE.MathUtils.damp(v.roll || 0, bank, 7, dt);
      v.distance = (v.distance || 0) + travelled;
      v.wrot = (v.wrot + travelled / v.wr) % (Math.PI * 2);
    }
  }

  laneClear(v, nl, obstacles, squeeze = false) {
    const path = this.paths[v.lane], receiving = this.paths[nl];
    let x = C.LANE_X[nl] * Math.sign(v.x || 1), z = v.z, yaw = v.yaw, y = v.y;
    if (path.mainline) {
      const near = receiving.nearest(v.x, v.z, v.s * receiving.len / path.len, 72);
      ({ x, z, yaw, y } = receiving.sample(near, this._receivingLane ||= {}));
    }
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const check = b => {
      if (b === v || Math.abs(b.y - y) > 2.5) return false;
      const dx = b.x - x, dz = b.z - z;
      const lateral = path.mainline ? Math.abs(dx * fz - dz * fx) : Math.abs(dx);
      const width = path.mainline ? v.dims.W / 2 + (b.dims ? b.dims.W / 2 : b.r ?? .5) + .38 : 2.2;
      if (lateral > width) return false;
      const d = dx * fx + dz * fz;
      return squeeze ? d > -5 - (b.speed || 0) * .8 && d < 9 : d > -14 && d < 22;
    };
    const near = this.near(x, z, 28, this._lcNear ||= []);
    for (let i = 0; i < near.length; i++) if (check(near[i])) return false;
    for (let i = 0; i < obstacles.length; i++) if (check(obstacles[i])) return false;
    return true;
  }

  // Respawn out of sight. Most join the tail of an existing bunch so the road keeps busy and empty stretches.
  tryRespawn(v, focus, obstacles) {
    const path = this.paths[v.lane], list = this.byLane?.[v.lane] || [];
    const bubble = focus && this.bubble && v.lane < this.bubble.lanes ? this.bubble : null;
    const local = path.localSpeed && this.local?.windows.get(v.lane);
    if (path.localSpeed && !local) return;
    const feedFrom = local && (local.filling ? local.lo : Math.max(local.lo, local.s - 123));
    const feedTo = local && (local.filling ? local.hi : Math.min(local.hi, local.s - 55));
    const near = local ? (local.filling ? 18 : 55) : bubble?.near ?? 320;
    const saved=this.living?.journeys.candidate(v,local);
    for (let tries = 0; tries < 32; tries++) {
      // A journey gets first refusal at its predicted position. It still
      // has to pass visibility, height, occupancy and streaming guards.
      if (!tries && saved) v.s=saved.s;
      else if (local) {
        if (feedTo <= feedFrom) break;
        // Seed busy streets close to the focus first. Fall back to the whole
        // window if these slots are blocked, retaining all clearance checks.
        if (local.filling && local.busy && tries < 6) {
          const lo = Math.max(feedFrom, local.s - 108), hi = Math.min(feedTo, local.s + 85);
          v.s = lo + R() * (hi - lo);
        } else v.s = feedFrom + R() * (feedTo - feedFrom);
      } else if (tries === 0 && !focus) { /* keep the constructor's platoon spot */ }
      else if (list.length && R() < 0.65 && !bubble?.dress) {
        const b = list[(R() * list.length) | 0];
        v.s = path.wrap(b.s - (b.dims.L + v.dims.L) / 2 - 3 - R() * 9);
      } else if (bubble) {
        // upstream more often than not, so most new arrivals are heading for the player
        const d = bubble.near + R() * (bubble.reach - bubble.near - 60);
        v.s = path.wrap(bubble.s[v.lane] + (R() < 0.64 ? -d : d));
      } else v.s = path.open && R() < 0.5 ? R() * Math.min(path.len, 300) : R() * path.len;
      v.lat = 0; v.filt = 0; v.filtT = 0; v.pull = 0; v.stopT = 0;
      this.place(v);
      const away = focus ? Math.hypot(v.x - focus.x, v.z - focus.z) : 0;
      if (focus && away < near) continue;
      if (bubble && away > bubble.reach - 40) continue;
      v.yaw = v.pyaw;
      // never where it can be seen arriving, unless the whole stretch is being dressed at once
      if (focus && !local?.filling && !bubble?.dress && (local || bubble || tries < 28) && this.inView(v)) continue;
      if (!this.roomAt(v, obstacles, 2.5) || (local && !this.local.clearAt(v))) continue;
      v.speed = local ? Math.min(v.des, path.localSpeed) * .55 : v.des * .7; v.active = true; v.stuck = 0; v.ghost = 0; v.plan = null; v.sig = 0; v.steer = 0; v.kp = 0; v.bendTimer = 0; v.pullOut = false;
      if(!tries && saved) this.living.journeys.resume(v);
      this.reindex(v);
      return;
    }
    v.respawn = 2;
  }

  // The mapped road is far longer than anyone can see, so its traffic keeps to a stretch around the
  // player (this.bubble = { lanes, reach, near, s: [] }). When the player arrives somewhere new (the
  // start, a respawn, fast travel) the stretch is dressed in one go; after that vehicles only ever
  // join out of sight.
  followBubble(bubble, focus, obstacles) {
    const jumped = !bubble.at || Math.hypot(focus.x - bubble.at.x, focus.z - bubble.at.z) > 250;
    (bubble.at ||= { x: 0, z: 0 }).x = focus.x; bubble.at.z = focus.z;
    // Lane anchors are used only at respawn, never for steering.
    if (!jumped && (focus.x - bubble.anchorX) ** 2 + (focus.z - bubble.anchorZ) ** 2 < 9) return;
    bubble.anchorX = focus.x; bubble.anchorZ = focus.z;
    for (let lane = 0; lane < bubble.lanes; lane++) {
      const path = this.paths[lane];
      bubble.s[lane] = path.nearest(focus.x, focus.z, jumped ? path.len / 2 : bubble.s[lane], jumped ? path.n : 40);
    }
    if (!jumped) return;
    bubble.dress = true; bubble.near = 45;
    for (const v of this.vehicles) {
      if (v.parked || v.lane >= bubble.lanes || v.rank > this.dens) continue;
      if (v.active) this.hide(v);
      this.tryRespawn(v, focus, obstacles);
    }
    bubble.dress = false; bubble.near = bubble.away;
  }

  selectDetails(candidates) {
    if (this.age < this.nextDetailScan) return;
    this.nextDetailScan = this.age + 0.17;
    const focalPixels = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov * .5)));
    const minPx = this.quality.ultra ? 64 : 104;
    const maxN = this.quality.ultra ? 8 : Math.max(1, 5 - (this.quality.budget || 0));
    const scored = (this._detailScored ||= []);
    scored.length = 0;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i], v = c.v;
      if (v.panelHits && c.d < 55) { scored.push({v,pixels:10000-c.d}); continue; }
      if (!this.quality.high || v.rigid) continue;
      const span = Math.max(v.dims.H, .73 * v.dims.L);
      const radius = this.details.has(v) ? 1.22 : 1;
      const pixels = focalPixels * span * radius / Math.max(1, c.d);
      if (pixels > minPx) scored.push({ v, pixels });
    }
    if (scored.length > 1) scored.sort((a, b) => b.pixels - a.pixels);
    const selected = (this._detailSelected ||= new Set());
    selected.clear();
    for (let i = 0; i < scored.length && i < maxN; i++) selected.add(scored[i].v);
    for (const [v, model] of this.details) {
      if (selected.has(v)) continue;
      model.group.visible = false;
      repair(model);
      model.group.removeFromParent();
      let list = this.detailPool.get(v.variant);
      if (!list) this.detailPool.set(v.variant, list = []);
      if (list.length < 2) list.push(model); else model.dispose();
      this.details.delete(v);
    }
    for (const v of selected) {
      if (this.details.has(v)) continue;
      const vd = A.veh[v.variant];
      if (this.quality.high && hasHighModel(v.variant) && (!vd.hi || !vd.hiReady)) {
        if (this.detailLoads.size < 1 && !this.detailLoads.has(v.variant)) {
          this.detailLoads.add(v.variant);
          loadHi(v.variant).then(async () => {
            if (vd.hi && this.warmModel) await this.warmModel(vd.hi);
            if (vd.hi) vd.hiReady = true;
          }).catch(error => console.warn('Vehicle warm-up', error))
            .finally(() => { this.detailLoads.delete(v.variant); });
        }
        continue;
      }
      if (this.detailLoads.has(v.variant)) continue;
      let model = this.detailPool.get(v.variant)?.pop();
      if (!model) {
        model = new PlayerVehicle(this.scene, v.type, v.variant, { traffic: true });
        if (this.warmModel) {
          model.group.visible = false;
          this.warmModel(model.group).then(() => { model._warmed = true; }).catch(() => { model._warmed = true; });
        } else model._warmed = true;
      } else model._warmed = true;
      if (!model.group.parent) this.scene.add(model.group);
      model.group.visible = !!model._warmed;
      this.details.set(v, model);
    }
  }

  // alpha blends each moving vehicle between its last two ticks (see src/core/interp.js)
  writeMatrices(alpha = 1) {
    const m = this._m, q = this._q, e = this._e, p = this._p, sc = this._s;
    const col = this._color, carTransform = this._carTransform, seatTransform = this._occupantTransform;
    const night = this.lights ?? this.night, cam = this.cam, fogLamp = this.env?.fogLamp || 0;   // env-life: headlights on at dusk, in rain and fog
    const cx = cam.position.x, cz = cam.position.z;
    cam.updateMatrixWorld();
    const view = this._frustum ||= new THREE.Frustum();
    const bounds = this._visibilitySphere ||= new THREE.Sphere();
    view.setFromProjectionMatrix((this._viewMatrix ||= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse));
    let bi = 0, contacts = 0, tails = 0;
    const blinkPhase = this.age * BLINK_HZ;
    for (const g of this.groups) { g.n = 0; g.nearShadow = false; if (g.caster) g.caster.count = 0; }
    for (const g of this.occupantGroups) if (g) g.n = 0;
    const candidates = this._candidates ||= [];
    const candPool = this._candPool ||= [];
    candidates.length = 0;
    let poolIdx = 0;
    const consider = (v) => {
      const dx = v.x - cx, dz = v.z - cz, d2 = dx * dx + dz * dz;
      if (d2 > 160000) return;
      const d = Math.sqrt(d2);
      bounds.center.set(v.x, v.y + v.dims.H * .5, v.z);
      bounds.radius = Math.max(v.dims.L * .63, v.dims.H * .82) + .45;
      if (d <= 23 || view.intersectsSphere(bounds)) {
        let entry = candPool[poolIdx];
        if (!entry) entry = candPool[poolIdx] = { v: null, d: 0 };
        entry.v = v; entry.d = d;
        // A car behind the player can still cast a shadow onto the street.
        // Keep its caster, but skip body and seat batches well outside the
        // view. Keep full batches at dusk and on wet roads for light spill.
        entry.shadowOnly = false;
        if ((this.quality.limited || this.quality.balanced) && d > 6 && d <= 23 && v.renderNear.caster && night <= .03 && WET.wet <= .1) {
          // Include the contact quad and interpolation displacement. Keep
          // any uncertain instance and its occupants in the colour pass.
          bounds.radius += 2;
          if (!this.quality.limited) {
            const drift=v.wasSet?Math.hypot(v.x-v.wasX,v.y-v.wasY,v.z-v.wasZ):0;
            bounds.radius=Math.max(bounds.radius,Math.hypot(.85*v.dims.W,.6*v.dims.L,v.dims.H)+1)+drift;
          }
          entry.shadowOnly = !view.intersectsSphere(bounds);
        }
        candidates.push(entry);
        poolIdx++;
      }
    };
    const nearList = this.near(cx, cz, 405, this._nearBuf ||= []);
    for (let i = 0; i < nearList.length; i++) consider(nearList[i]);
    for (let i = 0; i < this.parking.length; i++) consider(this.parking[i]);
    this.selectDetails(candidates);
    for (const detail of this.details.values()) detail.group.visible = false;
    const load = this.quality.budget || 0;
    for (let ci = 0; ci < candidates.length; ci++) {
      const { v, d } = candidates[ci];
      const simX = v.x, simY = v.y, simZ = v.z, simYaw = v.yaw, simPitch = v.pitch, simRoll = v.roll, simRot = v.wrot;
      const blend = alpha < 1 && v.wasSet && v.active && (simX - v.wasX) ** 2 + (simZ - v.wasZ) ** 2 < 25;
      if (blend) {
        v.x = v.wasX + (simX - v.wasX) * alpha; v.y = v.wasY + (simY - v.wasY) * alpha; v.z = v.wasZ + (simZ - v.wasZ) * alpha;
        v.yaw = turn(v.wasYaw, simYaw, alpha); v.pitch = v.wasPitch + ((simPitch || 0) - v.wasPitch) * alpha;
        v.roll = v.wasRoll + ((simRoll || 0) - v.wasRoll) * alpha; v.wrot = turn(v.wasRot, simRot || 0, alpha);
      }
      const detail = this.details.get(v);
      const useDetail = detail && detail._warmed;
      const cutoff = this.paths[v.lane]?.localSpeed ? (this.quality.low ? 38 : 57)
        : this.quality.ultra ? 205 : this.quality.high ? 145 : this.quality.low ? 58 : this.quality.limited ? 78 : 118;
      // Keep simulation density unchanged under load. Switch distant cars
      // to their lightweight mesh earlier, with hysteresis at the boundary.
      const lodRange = this.quality.high ? cutoff : cutoff * (1 - .125 * load);
      const far = !useDetail && v.renderFar && d > lodRange + (v.wasFar ? -12 : 12);
      v.wasFar = Boolean(far);
      const group = far ? v.renderFar : v.renderNear;
      e.set((v.pitch || 0) - (v.accel || 0) * 0.0024, v.yaw,
        v.type === 'bike' && v.parked ? .14 : (v.roll || 0), 'YXZ');
      q.setFromEuler(e);
      p.set(v.x, v.y + (far ? v.farLift : v.lift), v.z);
      if (v.rigid && v.wreck) {
        q.slerpQuaternions(v.rigid.previous,v.rigid.q,alpha);
        p.set(0,(far?v.farLift:v.lift)-v.rigid.h,0).applyQuaternion(q);
        p.x+=v.x;p.y+=v.y+v.rigid.h;p.z+=v.z;
      }
      if (far) sc.fromArray(v.farScale); else sc.set(1, 1, 1);
      carTransform.compose(p, q, sc);
      // signal lamps: indicators blink on the signalling side (both for hazards), fog lamps in dense fog
      const sig = v.hazard ? 2 : v.sig, blinkOn = sig && !v.parked && (blinkPhase + (v.hazard ? 0 : v.id * 0.37)) % 1 < 0.5;
      const ind = blinkOn ? 4 + night : 0, fogOn = fogLamp > 0.05 && !v.parked && v.type !== 'bike' ? 0.6 + 1.6 * fogLamp : 0;
      const sigL = blinkOn && (sig === 2 || sig > 0) ? ind : 0, sigR = blinkOn && (sig === 2 || sig < 0) ? ind : 0;
      const shadowOnly = candidates[ci].shadowOnly && group.caster && !useDetail;
      if (shadowOnly) {
        group.caster.setMatrixAt(group.caster.count++, carTransform);
      } else if (useDetail) { detail.group.visible = true; (v.lampSig ||= [0, 0, 0]).splice(0, 3, sigL, sigR, fogOn); detail.showTraffic(v, night, this.age,alpha); syncDents(detail,v); }
      else {
        const slot = group.n++;
        group.nearShadow ||= d < 52;
        if (group.caster && d < 70) group.caster.setMatrixAt(group.caster.count++, carTransform);
        group.parts[0].setMatrixAt(slot, carTransform);
        group.paint[0]?.setColorAt(slot, v.pcol);
        group.wheels[0]?.geometry.attributes.wspin.setXY(slot, v.wrot || 0, v.steer || 0);
        // lamps glow from the lens surface: unlit by day, low beam + tail at dusk / night / rain / fog,
        // brake lamps over the tail lamps (lens colour comes from the emissive: head warm white, tail red)
        const tail = (group.synth ? night * 3 : night * 2.6) + (v.braking ? (group.synth ? 1.2 : 1.65) + night * 3.5 : 0);
        const head = night * 9;
        const h = v.parked ? 0 : head, t = v.parked ? 0 : tail;
        if (group.synth) {
          group.head?.setColorAt(slot, col.setRGB(h, h * 0.95, h * 0.86));
          group.tail?.setColorAt(slot, col.setRGB(t, t * 0.07, t * 0.035));
        } else {
          group.head?.setColorAt(slot, col.setScalar(h));
          group.tail?.setColorAt(slot, col.setScalar(t));
        }
        group.aux?.setColorAt(slot, col.setRGB(sigL, sigR, fogOn));
      }
      if (!shadowOnly && d < 155) {
        p.set(v.x, v.y + 0.043, v.z);
        e.set(v.pitch || 0, v.yaw, 0, 'YXZ');
        sc.set(v.dims.W * 1.7, 1, v.dims.L * 1.2);
        (this._contactQ ||= new THREE.Quaternion()).setFromEuler(e);
        this.contacts.setMatrixAt(contacts++, m.compose(p, this._contactQ, sc));
      }
      if (!shadowOnly && !far && d < (this.quality.high ? 81 : this.quality.low || this.quality.limited ? 25 : 58)) for (const seat of v.seats) {
        const people = this.occupantGroups[seat.batch], i = people.n++;
        seatTransform.makeScale(seat.scale, seat.scale, seat.scale);
        seatTransform.setPosition(seat.x, seat.y, seat.z);
        m.multiplyMatrices(carTransform, seatTransform);
        people.meshes[0]?.setMatrixAt(i, m);
      }
      // Use the road pitch from the contact patch, excluding body roll and dive.
      if (!v.parked && d < 145 && (night > .03 || (v.braking && WET.wet > .1))) {
        const half = v.dims.L * .5, dy = Math.sin(v.pitch || 0) * half;
        const dx = Math.sin(v.yaw) * half, dz = Math.cos(v.yaw) * half;
        const brake = v.braking ? 1 : 0;
        const spill = night * (.09 + .24 * WET.wet) + brake * (.14 * night + .45 * WET.wet);
        if (spill > .015) {
          p.set(v.x - dx, v.y + .052 + dy, v.z - dz);
          sc.set(v.dims.W * .98, 1, .85 + WET.wet * (1.6 + brake + Math.min(1.8, v.speed * .1)));
          this.trails.setMatrixAt(tails, m.compose(p, this._contactQ, sc));
          this.trails.setColorAt(tails++, col.setScalar(spill * Math.min(1, (145 - d) / 55)));
        }
        if (night > .03 && d < 130) {
          p.set(v.x + dx, v.y + .065 - dy, v.z + dz);
          const big = v.type === 'bus' || v.type === 'truck';
          sc.set(v.type === 'bike' ? 4.2 : big ? 8 : 7, 1, v.type === 'bike' ? 13 : big ? 24 : 21);
          this.beams.setMatrixAt(bi, m.compose(p, this._contactQ, sc));
          this.beams.setColorAt(bi++, col.setScalar(Math.min(1, (130 - d) / 40)));
        }
      }
      if (blend) { v.x = simX; v.y = simY; v.z = simZ; v.yaw = simYaw; v.pitch = simPitch; v.roll = simRoll; v.wrot = simRot; }
    }
    const upload = (attr, count) => {
      if (!attr || !count) return;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * attr.itemSize);
      attr.needsUpdate = true;
    };
    for (const group of this.groups) if (group.caster) {
      group.caster.visible = group.caster.count > 0;
      upload(group.caster.instanceMatrix, group.caster.count);
    }
    for (const { parts, n, nearShadow, caster, paint, wheels, head, tail, aux } of this.groups) {
      for (const mesh of parts) {
        mesh.count = n;
        mesh.visible = n > 0;
        mesh.castShadow = !caster && !!mesh.userData.shadowAllowed && nearShadow;
      }
      if (!n) continue;
      upload(parts[0].instanceMatrix, n);
      upload(wheels[0]?.geometry.attributes.wspin, n);
      upload(paint[0]?.instanceColor, n);
      upload(head?.instanceColor, n);
      upload(tail?.instanceColor, n);
      upload(aux?.instanceColor, n);
    }
    for (const g of this.occupantGroups) if (g) for (const mesh of g.meshes) {
      mesh.count = g.n; mesh.visible = g.n > 0;
      if (mesh === g.meshes[0]) upload(mesh.instanceMatrix, g.n);
    }
    this.trails.count = tails; this.trails.visible = tails > 0; upload(this.trails.instanceMatrix, tails);
    if (tails) upload(this.trails.instanceColor, tails);
    this.contacts.count = contacts; this.contacts.visible = contacts > 0;
    upload(this.contacts.instanceMatrix, contacts);
    this.beams.count = bi;
    if (bi) { upload(this.beams.instanceMatrix, bi); upload(this.beams.instanceColor, bi); }
    this.beamMat.opacity = Math.min(1, night * 1.2);
    this.beams.visible = bi > 0;
  }
}
