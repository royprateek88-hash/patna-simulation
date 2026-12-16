// Plastic body damage. Impacts are stored in the vehicle's own frame at the
// moment of contact, so a tumbling car or a pooled traffic model can replay
// them. Vehicle meshes share cached geometry. Copy only the panels an impact
// reaches and return those copies to a pool on reset.
import { Vector3, Matrix4, Quaternion, BufferAttribute, BufferGeometry, Box3, Group, Mesh, PlaneGeometry, Scene, Camera, MeshBasicMaterial, WebGLRenderTarget } from 'three';
import { buildIndex, readyIndex, rowsIn } from './dent-index.js';
const p = new Vector3(),
  q = new Vector3(),
  n = new Vector3(),
  d = new Vector3(),
  toCar = new Matrix4(),
  toMesh = new Matrix4(),
  inverse = new Matrix4(),
  turn = new Quaternion(),
  vertical = new Vector3(0, 1, 0);
const LIMIT = 0.56,
  MAX_HITS = 24;
// A pole cuts in, a car or wall flattens the face, the ground presses a roof down.
const SHAPE = {
  blunt: { flat: 0.62, fade: 0.62, gain: 0.0215, max: 0.5 },
  pole: { flat: 0.15, fade: 0.48, gain: 0.044, max: 0.54 },
  ground: { flat: 0.3, fade: 0.62, gain: 0.03, max: 0.24 },
};
const FIXED = /^(int_|rider)|lining|_seat|door_card|inner_pull|shadow/;

export const crushDepth = (strength, kind = 'blunt') =>
  strength < 3.5 ? 0 : Math.min(SHAPE[kind].max, 0.018 + (strength - 3.5) * SHAPE[kind].gain);

// Records one impact: a world point, the direction the panel is pushed and
// the closing speed. Returns how far the struck face moved in, in metres.
export function queueDent(c, point, normal, strength, sign = 1, kind = 'blunt') {
  const depth = crushDepth(strength, kind);
  if (!depth || c.type === 'bike') return 0;
  const hits = (c.panelHits ||= []);
  if (hits.length >= MAX_HITS) return 0;
  const body = c.rigid,
    h = body?.h || 0;
  turn.copy(body ? body.q : turn.setFromAxisAngle(vertical, c.yaw)).invert();
  p.set(point.x - c.x, point.y - c.y - h, point.z - c.z).applyQuaternion(turn);
  n.set(normal.x, normal.y || 0, normal.z).multiplyScalar(sign).applyQuaternion(turn).normalize();
  const hit = { x: p.x, y: p.y + h, z: p.z, nx: n.x, ny: n.y, nz: n.z, depth, kind, seed: hash(p.x + hits.length, p.z + strength) * 50 };
  hits.push(hit);
  // Physical driver controllers own mech. The standalone controller reads wear.
  if (c.dims && !c.mech) {
    const wear=c.wear ||= {power:1,steer:1,brake:1};
    const front=hit.z>0 && Math.abs(hit.nz)>.5;
    if(front) wear.power=Math.max(.35,wear.power-.85*depth);
    if(Math.abs(hit.x)>c.dims.W*.27 && Math.abs(hit.z)>c.dims.L*.18) {
      wear.steer=Math.max(.55,wear.steer-.5*depth);
      wear.brake=Math.max(.65,wear.brake-.35*depth);
    }
  }

  // The collision shell follows the crushed ends and sides. Otherwise two
  // wrecks stand apart with a gap the size of both dents.
  if (kind === 'blunt') {
    const crush = (c.crush ||= { front: 0, rear: 0, left: 0, right: 0 });
    const side =
      Math.abs(n.z) > 0.72 ? (n.z < 0 ? 'front' : 'rear') : Math.abs(n.x) > 0.72 ? (n.x < 0 ? 'left' : 'right') : null;
    if (side) {
      const before = crush[side];
      crush[side] = Math.min(side === 'front' || side === 'rear' ? LIMIT : 0.3, before + depth * 0.82);
      return crush[side] - before;
    }
  }
  return 0;
}

// A dent is worked out over several frames within a fixed budget and shown
// whole once every panel it reaches is ready. Collisions do not wait for it:
// queueDent has already returned the crush they need.
const BUDGET = 1.5; // ms per frame for dent work and its uploads
const active = new Set(),
  waiting = [],
  prepared = new WeakSet(),
  queued = new WeakSet();

export function syncDents(c, source = c) {
  const hits = source.panelHits;
  if (c.appliedHits && c.appliedHits !== hits) restore(c);
  if (c.model && c.type !== 'bike' && !prepared.has(c)) prepare(c);
  if (!hits || (c.hitCount || 0) === hits.length) return;
  c.appliedHits = hits;
  active.add(c);
}
export const dentsPending = (c) => active.has(c);

// The first dent of a session would otherwise pay for compiling this code.
// A small panel off the scene is dented once, within the budget, while the
// first car's grids are built.
const rehearsal = { model: true, type: 'car', x: 0, y: 0, z: 0, yaw: 0, group: new Group(), chassis: new Group(), body: new Group() };
function rehearse() {
  prepared.add(rehearsal);
  const { group, chassis, body } = rehearsal;
  body.add(new Mesh(new PlaneGeometry(2, 1.2, 48, 30).translate(0, 0.6, 1), { name: 'rehearsal' }));
  group.add(chassis.add(body));
  queueDent(rehearsal, { x: 0, y: 0.6, z: 1 }, { x: 0, y: 0, z: -1 }, 15);
  syncDents(rehearsal);
}

// The last flush, for tools/dent-cost-test.mjs: milliseconds spent, and
// whether work remains.
export const dentClock = { ms: 0, busy: false };

// For a car made under the loading screen: builds its grids and dents every
// side of it out of sight, then repairs it and sends the pristine copies to
// the GPU. A crash in the first frames of play then pays neither for
// compiling the dent code nor for a whole panel's upload.
export function readyDents(c, renderer) {
  if (c.type === 'bike') return;
  const { L, W } = c.dims,
    s = Math.sin(c.yaw),
    k = Math.cos(c.yaw);
  const finish = () => {
    do flushDents(null, Infinity);
    while (dentClock.busy);
  };
  syncDents(c);
  finish();
  for (let round = 0; round < 2; round++) {
    for (const [x, z] of [[0, L / 2], [0, -L / 2], [W / 2, 0], [-W / 2, 0]]) {
      const dx = x * k + z * s,
        dz = z * k - x * s,
        far = Math.hypot(dx, dz);
      queueDent(c, { x: c.x + dx, y: c.y + 0.6, z: c.z + dz }, { x: -dx / far, y: 0, z: -dz / far }, 15);
    }
    syncDents(c);
    finish();
    repair(c);
  }
  const scene = new Scene(),
    material = new MeshBasicMaterial(),
    target = new WebGLRenderTarget(1, 1),
    before = renderer.getRenderTarget();
  c.body.traverse((mesh) => {
    const copy = mesh.isMesh && pools.get(mesh.geometry)?.at(-1);
    if (!copy || !owners.get(copy).fresh) return;
    reset(copy);
    const shown = new Mesh(copy, material);
    shown.frustumCulled = false;
    scene.add(shown);
  });
  renderer.setRenderTarget(target);
  renderer.render(scene, new Camera());
  renderer.setRenderTarget(before);
  material.dispose();
  target.dispose();
}
// Uploads count against the same budget, at about 0.3 ms per MB of vertex
// data (glBufferSubData time measured in headless Chrome on Metal).
const UPLOAD = 0.3e-6, // ms per byte
  VERTEX = 28; // position, normal and crush
let deadline = 0,
  started = 0;
// True when `bytes` of upload still fit this frame. The first step of a frame
// always runs, so a big panel cannot wait forever.
function afford(bytes) {
  const now = performance.now();
  if (now - started > 0.1 && now + bytes * UPLOAD > deadline) return false;
  deadline -= bytes * UPLOAD;
  return true;
}
let flushes = 0;
// Spends up to `budget` ms: dents on the nearest shown cars first, then
// indexes for cars that have not crashed yet.
export function flushDents(eye, budget = BUDGET) {
  flushes++;
  const begun = (started = performance.now());
  deadline = begun + budget;
  if (active.size) {
    const cars = [...active];
    if (cars.length > 1) cars.sort((a, b) => rank(a, eye) - rank(b, eye));
    for (const c of cars) if (performance.now() < deadline) work(c);
  }
  while (waiting.length && performance.now() < deadline) {
    const geometry = waiting[0];
    if (buildIndex(geometry, plain(geometry.attributes.position), deadline)) waiting.shift();
  }
  dentClock.ms = performance.now() - begun;
  dentClock.busy = active.size > 0 || waiting.length > 0;
}
function rank(c, eye) {
  const e = c.group.matrixWorld.elements,
    shown = (c.dentJob?.ready || c.dentJob?.heavy ? 0 : 2e9) + (c.group.visible && c.group.parent ? 0 : 1e9);
  return shown + (eye ? (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2 : 0);
}

const dentable = (mesh) =>
  mesh.isMesh && !mesh.isSkinnedMesh && mesh.geometry.attributes.position?.count > 0 && !FIXED.test(mesh.name) &&
  mesh.material?.name !== 'Crowd atlas';
const PLATE = /^plate_(front|rear)$/;
function prepare(c) {
  prepared.add(c);
  if (!prepared.has(rehearsal)) rehearse();
  c.body.traverse((mesh) => {
    if (!dentable(mesh) || PLATE.test(mesh.name)) return;
    const source = c.damage?.get(mesh) || mesh.geometry;
    if (readyIndex(source) || queued.has(source)) return;
    queued.add(source);
    waiting.push(source);
  });
}

// Folded steel is not smooth. Irregular noise breaks the crushed face into
// creases about a hand wide. The seed comes from the impact, so a replay gives
// the same dent and two different crashes never fold alike.
const hash = (x, y) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
// A dent asks for the same few hundred lattice points at every vertex. Keep
// the values: four sines per sample were most of the cost of a dent.
const SLOTS = 4096,
  cellX = new Float64Array(SLOTS).fill(NaN),
  cellY = new Float64Array(SLOTS),
  cellV = new Float64Array(SLOTS);
function lattice(x, y) {
  const slot = (x * 67 + y) & (SLOTS - 1);
  if (cellX[slot] === x && cellY[slot] === y) return cellV[slot];
  cellX[slot] = x;
  cellY[slot] = y;
  return (cellV[slot] = hash(x, y));
}
function noise(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y);
  let u = x - i,
    v = y - j;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const top = lattice(i, j) * (1 - u) + lattice(i + 1, j) * u,
    low = lattice(i, j + 1) * (1 - u) + lattice(i + 1, j + 1) * u;
  return top * (1 - v) + low * v;
}
// Ridged, so the creases are sharp and the panels between them stay broad.
const fold = (x, y, seed) => {
  const ridge = 1 - Math.abs(noise(x * 3.6 + y * 1.3 + seed, y * 4.1 - x * 0.9) * 2 - 1);
  return ridge * ridge * 0.72 + noise(x * 8.7 + seed, y * 7.9 + seed) * 0.28;
};

// Displacement of a vehicle-frame point. Material between the struck face
// and the end of the crush zone is compressed, and the bonnet buckles up.
function crumple(point, hit, out) {
  const shape = SHAPE[hit.kind],
    zone = 0.34 + hit.depth * 2.5;
  const rx = point.x - hit.x,
    ry = point.y - hit.y,
    rz = point.z - hit.z;
  const along = rx * hit.nx + ry * hit.ny + rz * hit.nz;
  if (along > zone || along < -0.55) return 0;
  const level = Math.abs(hit.ny) < 0.5;
  // A pole reaches the full height of the panel. Other contacts fade upward.
  const tall = hit.kind === 'pole' && level ? 0.3 : 0.86;
  const side = Math.hypot(rx - along * hit.nx, (ry - along * hit.ny) * (level ? tall : 1), rz - along * hit.nz);
  if (side > shape.flat + shape.fade) return 0;
  let w = side > shape.flat ? 1 - (side - shape.flat) / shape.fade : 1;
  w *= w * (3 - 2 * w);
  const u = level ? (Math.abs(hit.nz) > 0.7 ? point.x : point.z) : point.x;
  const v = level ? point.y : point.z;
  const crease = fold(u, v, hit.seed ?? 0);
  const t = Math.max(0, along) / zone;
  const push = hit.depth * w * (1 - t) * (0.62 + 0.66 * crease);
  out.set(hit.nx, hit.ny, hit.nz).multiplyScalar(push);
  if (level) {
    // The panel above bumper height folds up in the middle of the zone.
    const top = Math.min(1, Math.max(0, (point.y - 0.68) / 0.22));
    out.y += hit.depth * w * top * Math.sin(Math.PI * Math.min(1, t * 1.25)) * (0.12 + 0.52 * crease);
  }
  return push;
}

const floats = (attribute) => {
  const array = new Float32Array(attribute.count * 3);
  for (let i = 0; i < attribute.count; i++) {
    array[i * 3] = attribute.getX(i);
    array[i * 3 + 1] = attribute.getY(i);
    array[i * 3 + 2] = attribute.getZ(i);
  }
  return new BufferAttribute(array, 3);
};

// Car models hold up to 350,000 vertices and most are nowhere near an impact.
// Read them as plain floats once, then test each with bare arithmetic.
const plainArrays = new WeakMap();
function plain(attribute) {
  if (attribute.array instanceof Float32Array && !attribute.isInterleavedBufferAttribute) return attribute.array;
  let array = plainArrays.get(attribute);
  if (!array) plainArrays.set(attribute, (array = floats(attribute).array));
  return array;
}
function outOfReach(mesh, hit, reach, tall) {
  const source = mesh.geometry;
  if (!source.boundingSphere) source.computeBoundingSphere();
  p.copy(source.boundingSphere.center).applyMatrix4(toCar);
  const radius = source.boundingSphere.radius * toCar.getMaxScaleOnAxis();
  return Math.hypot(p.x - hit.x, p.z - hit.z) > reach + radius || Math.abs(p.y - hit.y) > tall + radius;
}

// One hit at a time per car, mesh by mesh, resumable at any vertex.
const newJob = () => ({
  car: null, hit: null, ready: false, heavy: false, pole: false, first: 0.7, meshes: [], mats: new Float64Array(0), m: 0, open: false, staged: [], later: [], held: -1, swapped: false, second: false,
  index: null, rows: new Uint32Array(64), rowN: 0, r: 0, k: 0, limit: 0, from: 0, to: 0,
  P: null, base: null, geometry: null, info: null, moved: new Uint32Array(4096), n: 0, lo: 0, hi: 0, lit: 0,
});

function work(c) {
  const hits = c.appliedHits,
    job = (c.dentJob ||= newJob());
  if (job.ready) {
    if (!afford(job.staged.reduce((t, s) => t + s.ranges.reduce((u, v, i) => u + (i & 1 ? v : 0), 0), 0) * VERTEX)) return;
    publish(c, job);
    if (c.hitCount >= hits.length) active.delete(c);
    if (c === rehearsal) {
      const panel = c.body.children[0];
      repair(c);
      panel.geometry.dispose();
    }
    return;
  }
  if (!job.hit) {
    if (!c.model) c.hitCount = hits.length;
    if ((c.hitCount || 0) >= hits.length) return void active.delete(c);
    begin(c, job, hits[c.hitCount || 0]);
  }
  while (!job.second && job.m < job.meshes.length) {
    if (!(job.pole ? poleMesh(c, job) : dentMesh(c, job))) return;
    job.m++;
    job.open = false;
    if (job.pole && job.m === job.meshes.length) {
      // The collision box is square at the corners and the bodywork is not.
      // Start a pole's cut on the panel it actually meets.
      const { hit, first } = job;
      if (first < 0.7) {
        hit.x += hit.nx * first;
        hit.y += hit.ny * first;
        hit.z += hit.nz * first;
      }
      job.pole = false;
      job.m = 0;
    }
  }
  // Panels that got their copy in this pass are dented once it is drawn.
  job.second = true;
  while (job.later.length) {
    if (job.held === flushes) return;
    job.m = job.later[0];
    if (!dentMesh(c, job)) return;
    job.later.shift();
    job.open = false;
  }
  // Shown at the start of the next flush, in a frame of its own.
  job.ready = true;
}

function begin(c, job, stored) {
  job.hit = { ...stored, y: stored.y - (c.lift || 0) };
  job.car = c;
  c.damage ||= new Map();
  job.pole = stored.kind === 'pole';
  job.first = 0.7;
  job.m = 0;
  job.open = job.second = false;
  job.staged.length = job.meshes.length = job.later.length = 0;
  c.group.updateWorldMatrix(true, true);
  inverse.copy(c.chassis.matrixWorld).invert();
  c.body.traverse((mesh) => dentable(mesh) && job.meshes.push(mesh));
  if (job.mats.length < job.meshes.length * 16) job.mats = new Float64Array(job.meshes.length * 16);
  job.meshes.forEach((mesh, k) => toCar.multiplyMatrices(inverse, mesh.matrixWorld).toArray(job.mats, k * 16));
}
// Other cars use the shared matrices between slices.
function load(job) {
  toCar.fromArray(job.mats, job.m * 16);
  toMesh.copy(toCar).invert();
}

function poleMesh(c, job) {
  load(job);
  if (!job.open) {
    if (!indexed(c, job)) return false;
    if (outOfReach(job.meshes[job.m], job.hit, 1, 1)) return true;
    open(c, job, 0.3, -0.2, 0.7);
  }
  return scan(job, poleVisit);
}
function poleVisit(job, i, along, y, side) {
  if (along < job.first && y * y + side < 0.09) job.first = along;
}

function dentMesh(c, job) {
  const mesh = job.meshes[job.m],
    { hit } = job;
  load(job);
  if (!job.open) {
    if (PLATE.test(mesh.name)) return true;
    if (!indexed(c, job)) return false;
    const { flat, fade } = SHAPE[hit.kind],
      reach = flat + fade + 0.34 + hit.depth * 2.5;
    if (outOfReach(mesh, hit, reach, hit.kind === 'pole' ? reach * 2 : reach)) return true;
    open(c, job, flat + fade, -0.55, 0.34 + hit.depth * 2.5);
    job.base = plain((c.damage?.get(mesh) || mesh.geometry).attributes.position);
    if (job.geometry) job.info = owners.get(job.geometry);
  }
  if (!scan(job, dentVisit)) {
    if (!job.swapped) return false;
    // A copy went on this panel. The panel is scanned again once the copy
    // is on the GPU, and the panels after it go on in the meantime.
    job.swapped = false;
    job.later.push(job.m);
    job.held = flushes;
    return true;
  }
  if (!job.n) return true;
  if (job.geometry.attributes.normal && !relight(job)) return false;
  // Sorting the moved vertices into ranges runs in one go, at about 5 ns per
  // vertex of the span. Start it only if it fits.
  if (performance.now() - started > 0.1 && performance.now() + (job.hi - job.lo) * 5e-6 > deadline) return false;
  finish(job, mesh);
  return true;
}
function dentVisit(job, i, along, y, side, rx, ry, rz) {
  const { hit } = job;
  p.set(rx + hit.x, ry + hit.y, rz + hit.z);
  if (!crumple(p, hit, d)) return false;
  // The vertex is seen again in the next frame. After a swap the panel waits
  // too: its copy goes to the GPU when this frame is drawn and must still be
  // pristine then, or part of the dent shows early with stale normals.
  if (!job.geometry) {
    if (!swap(job)) return (job.heavy = true);
    if (!job.info.sent) return (job.swapped = true);
  }
  const { attributes } = job.geometry,
    B = job.base,
    C = attributes.crush.array,
    W = attributes.position.array;
  p.add(d);
  const from = q.set(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]).applyMatrix4(toCar);
  const travel = p.distanceTo(from);
  if (travel > LIMIT) p.sub(from).multiplyScalar(LIMIT / travel).add(from);
  C[i] = Math.min(1, Math.max(C[i], travel / 0.2));
  p.applyMatrix4(toMesh);
  W[i * 3] = p.x;
  W[i * 3 + 1] = p.y;
  W[i * 3 + 2] = p.z;
  if (job.n === job.moved.length) {
    const grown = new Uint32Array(job.n * 2);
    grown.set(job.moved);
    job.moved = grown;
  }
  job.moved[job.n++] = i;
  if (i < job.lo) job.lo = i;
  if (i >= job.hi) job.hi = i + 1;
  const { info } = job;
  if (i < info.lo) info.lo = i;
  if (i >= info.hi) info.hi = i + 1;
  return false;
}

// Puts a pristine copy on the panel before any vertex moves. It looks the
// same, so its upload, whole or the span reset from an earlier dent, gets a
// frame to itself and the dent later sends only the vertices it moves.
function swap(job) {
  const mesh = job.meshes[job.m],
    source = mesh.geometry,
    spare = owners.get(pools.get(source)?.at(-1)),
    span = spare ? Math.max(spare.hi, spare.resetHi) - Math.min(spare.lo, spare.resetLo) : 0;
  // A copy the GPU has not seen is sent whole, others only where an earlier
  // dent was.
  if (!afford((spare && !spare.fresh ? Math.max(0, span) : source.attributes.position.count) * VERTEX)) return false;
  const copy = take(source),
    info = owners.get(copy);
  // No vertex travels further than LIMIT, so grow the pristine bounds once.
  if (!copy.boundingSphere) {
    const margin = LIMIT * toMesh.getMaxScaleOnAxis();
    if (!source.boundingBox) source.computeBoundingBox();
    copy.boundingSphere = source.boundingSphere.clone();
    copy.boundingSphere.radius += margin;
    copy.boundingBox = source.boundingBox.clone().expandByScalar(margin);
  }
  job.car.damage.set(mesh, source);
  mesh.geometry = copy;
  // Already on the GPU and pristine there: the panel can be dented at once.
  info.sent = !info.fresh && info.resetHi <= info.resetLo;
  if (!info.fresh && info.resetHi > info.resetLo)
    for (const name of OWN) {
      const attribute = copy.attributes[name];
      if (!attribute) continue;
      attribute.addUpdateRange(info.resetLo * attribute.itemSize, (info.resetHi - info.resetLo) * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  job.geometry = copy;
  job.info = info;
  job.heavy = false;
  return true;
}

// The grid also gives the pristine bounds, so no mesh is measured in one go.
// Waits for it when the car crashed before it was built.
function indexed(c, job) {
  const mesh = job.meshes[job.m],
    source = c.damage?.get(mesh) || mesh.geometry;
  return (job.index = buildIndex(source, plain(source.attributes.position), deadline));
}

// Reads the grid rows that can hold a vertex inside the cylinder along the
// impact direction. A vertex counts if `from <= along <= to` and it lies
// within `radius` sideways, measured in the horizontal plane.
const box = new Box3(),
  reachBox = new Box3();
function open(c, job, radius, from, to) {
  const mesh = job.meshes[job.m],
    original = c.damage?.get(mesh),
    source = original || mesh.geometry,
    { index, hit } = job,
    { nx, ny, nz } = hit;
  // Crushed vertices are at most LIMIT from where the grid has them.
  const margin = (original ? LIMIT : 0) + 1e-4;
  box.copy(source.boundingBox).applyMatrix4(toCar).expandByScalar(margin);
  // The sideways offset s is square to the impact direction, so across a
  // level impact it spans the radius and along it only what the mesh's
  // height allows: |s.u| <= |sy ny| / |h|, with u the level direction.
  const level = Math.hypot(nx, nz),
    ux = Math.abs(nx / level),
    uz = Math.abs(nz / level);
  const sy = Math.max(Math.abs(box.min.y - hit.y), Math.abs(box.max.y - hit.y)) + Math.max(-from, to) * Math.abs(ny);
  const along = Math.min(radius, (sy * Math.abs(ny)) / level);
  const sx = level > 1e-6 ? Math.min(radius, radius * uz + along * ux) : radius,
    sz = level > 1e-6 ? Math.min(radius, radius * ux + along * uz) : radius;
  const x0 = Math.min(from * nx, to * nx) - sx,
    x1 = Math.max(from * nx, to * nx) + sx;
  const z0 = Math.min(from * nz, to * nz) - sz,
    z1 = Math.max(from * nz, to * nz) + sz;
  let y0 = -Infinity,
    y1 = Infinity;
  if (Math.abs(ny) > 1e-6) {
    // along = x nx + y ny + z nz gives the height from the other two.
    const low = (from - Math.max(x0 * nx, x1 * nx) - Math.max(z0 * nz, z1 * nz)) / ny,
      high = (to - Math.min(x0 * nx, x1 * nx) - Math.min(z0 * nz, z1 * nz)) / ny;
    y0 = Math.min(low, high);
    y1 = Math.max(low, high);
  }
  reachBox.min.set(hit.x + x0, hit.y + y0, hit.z + z0).subScalar(margin);
  reachBox.max.set(hit.x + x1, hit.y + y1, hit.z + z1).addScalar(margin);
  box.intersect(reachBox);
  job.rowN = 0;
  if (!box.isEmpty()) {
    box.applyMatrix4(toMesh).expandByScalar(1e-5);
    if (job.rows.length < index.ny * index.nz * 2) job.rows = new Uint32Array(index.ny * index.nz * 2);
    job.rowN = rowsIn(index, box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z, job.rows);
  }
  Object.assign(job, { index, from, to, limit: radius * radius, r: 0, k: job.rows[0], n: 0, lit: 0, lo: Infinity, hi: 0 });
  job.P = plain(mesh.geometry.attributes.position);
  job.geometry = original ? mesh.geometry : null;
  job.open = true;
  return true;
}

// Visits candidates of the open mesh inside the cylinder until all are seen
// or the clock passes `end`.
function scan(job, visit) {
  const { hit, rows, P, from, to, limit } = job,
    order = job.index.order,
    m = toCar.elements,
    { nx, ny, nz } = hit;
  const ox = m[12] - hit.x,
    oy = m[13] - hit.y,
    oz = m[14] - hit.z;
  for (; job.r < job.rowN; job.r += 2, job.k = rows[job.r]) {
    for (let k = job.k, last = rows[job.r + 1]; k < last; k++) {
      if ((k & 255) === 0 && performance.now() > deadline) {
        job.k = k;
        return false;
      }
      const i = order[k],
        a = P[i * 3],
        b = P[i * 3 + 1],
        c = P[i * 3 + 2];
      const x = m[0] * a + m[4] * b + m[8] * c + ox,
        y = m[1] * a + m[5] * b + m[9] * c + oy,
        z = m[2] * a + m[6] * b + m[10] * c + oz;
      const along = x * nx + y * ny + z * nz;
      if (along < from || along > to) continue;
      const sx = x - along * nx,
        sz = z - along * nz;
      if (sx * sx + sz * sz <= limit && visit(job, i, along, y - along * ny, sx * sx + sz * sz, x, y, z)) {
        job.k = k;
        return false;
      }
    }
  }
  return true;
}

// Crushed vertices need new lighting normals. Sum the triangles around each
// one and leave the authored shading elsewhere.
function relight(job) {
  const { attributes } = job.geometry,
    P = attributes.position.array,
    N = attributes.normal.array,
    { index: I, triStart, tris } = job.index;
  for (let k = job.lit; k < job.n; k++) {
    if ((k & 255) === 0 && k > job.lit && performance.now() > deadline) {
      job.lit = k;
      return false;
    }
    const i = job.moved[k];
    let x = 0,
      y = 0,
      z = 0;
    for (let t = triStart[i]; t < triStart[i + 1]; t++) {
      const f = tris[t],
        a = (I ? I[f] : f) * 3,
        b = (I ? I[f + 1] : f + 1) * 3,
        c = (I ? I[f + 2] : f + 2) * 3;
      const ux = P[b] - P[a],
        uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a],
        vy = P[c + 1] - P[a + 1],
        vz = P[c + 2] - P[a + 2];
      // Summed in single precision like the whole-mesh pass this replaced:
      // where two-sided panels cancel, the leftover decides the direction.
      x = Math.fround(x + (uy * vz - uz * vy));
      y = Math.fround(y + (uz * vx - ux * vz));
      z = Math.fround(z + (ux * vy - uy * vx));
    }
    const length = Math.hypot(x, y, z);
    if (length < 1e-14) continue;
    // Keep the authored facing for panels modelled with reversed winding.
    const facing = x * N[i * 3] + y * N[i * 3 + 1] + z * N[i * 3 + 2] < -0.25 * length ? -1 : 1;
    N[i * 3] = (facing * x) / length;
    N[i * 3 + 1] = (facing * y) / length;
    N[i * 3 + 2] = (facing * z) / length;
  }
  job.lit = job.n;
  return true;
}

// The vertex ranges to upload: runs of moved vertices with short gaps closed,
// so a dent costs a few calls and a few kilobytes more than it moved.
let marks = new Uint8Array(0);
function finish(job, mesh) {
  const { moved, n, lo, hi } = job,
    ranges = [];
  if (marks.length < hi) marks = new Uint8Array(Math.ceil(hi * 1.5));
  for (let k = 0; k < n; k++) marks[moved[k]] = 1;
  let first = lo,
    last = lo;
  for (let i = lo + 1; i < hi; i++) {
    if (!marks[i]) continue;
    if (i - last > 48) {
      ranges.push(first, last + 1 - first);
      first = i;
    }
    last = i;
  }
  ranges.push(first, last + 1 - first);
  marks.fill(0, lo, hi);
  for (let gap = 192; ranges.length > 64; gap *= 4) {
    let w = 0;
    for (let r = 2; r < ranges.length; r += 2) {
      if (ranges[r] - ranges[w] - ranges[w + 1] <= gap) ranges[w + 1] = ranges[r] + ranges[r + 1] - ranges[w];
      else {
        w += 2;
        ranges[w] = ranges[r];
        ranges[w + 1] = ranges[r + 1];
      }
    }
    ranges.length = w + 2;
  }
  job.staged.push({ mesh, geometry: job.geometry, ranges });
  job.geometry = job.info = null;
}

// Every panel of the hit appears in the same frame.
function publish(c, job) {
  const { hit } = job;
  for (const { geometry, ranges } of job.staged)
    for (const name of OWN) {
      const attribute = geometry.attributes[name];
      if (!attribute) continue;
      for (let r = 0; r < ranges.length; r += 2)
        attribute.addUpdateRange(ranges[r] * attribute.itemSize, ranges[r + 1] * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  job.meshes.forEach((mesh, k) => {
    if (!PLATE.test(mesh.name)) return;
    job.m = k;
    load(job);
    // The plate moves with its mount. Its lettering stays flat.
    // Follow the least crushed part behind it, so no fold comes through.
    let shift = Infinity;
    for (const [x, y] of [[0, 0], [-0.24, -0.05], [0.24, -0.05], [-0.24, 0.05], [0.24, 0.05], [-0.12, 0], [0.12, 0]]) {
      p.set(0, 0, 0).applyMatrix4(toCar);
      p.x += x;
      p.y += y;
      shift = Math.min(shift, crumple(p, hit, q));
    }
    if (!(shift > 0.004)) return;
    d.set(hit.nx, 0, hit.nz).multiplyScalar(shift);
    const mounts = (c.damagedMounts ||= new Map());
    if (!mounts.has(mesh)) mounts.set(mesh, { position: mesh.position.clone(), rotation: mesh.rotation.clone() });
    const start = mounts.get(mesh).position;
    q.copy(mesh.position).add(d);
    if (q.distanceTo(start) <= LIMIT) mesh.position.copy(q);
    mesh.rotation.z += (hit.x > 0 ? -1 : 1) * Math.min(0.1, hit.depth * 0.2);
    mesh.updateWorldMatrix(false, false);
  });
  // Lamps stop working once their housing is pushed back.
  if (Math.abs(hit.nz) > 0.6 && hit.depth > 0.17) {
    if (hit.nz < 0) c.headBroken = true;
    else c.tailBroken = true;
  }
  c.hitCount = (c.hitCount || 0) + 1;
  job.hit = null;
  job.ready = false;
  job.staged.length = 0;
}

// A crushed copy owns its positions, normals and crush and shares every other
// attribute with the cached geometry. Released copies wait in a pool and get
// their touched span back from the pristine shape when used again.
const OWN = ['position', 'normal', 'crush'],
  KEEP = 2,
  pools = new WeakMap(),
  owners = new WeakMap();
function reset(copy) {
  const info = owners.get(copy),
    { source, lo, hi } = info;
  // A first upload sends everything but leaves old ranges to be sent again.
  if (info.fresh) for (const name of OWN) copy.attributes[name]?.clearUpdateRanges();
  if (hi > lo) {
    const { position, normal, crush } = copy.attributes;
    position.array.set(plain(source.attributes.position).subarray(lo * 3, hi * 3), lo * 3);
    normal?.array.set(plain(source.attributes.normal).subarray(lo * 3, hi * 3), lo * 3);
    crush.array.fill(0, lo, hi);
    // The GPU still shows the old dent there, unless it never saw the copy.
    if (!info.fresh) {
      info.resetLo = Math.min(info.resetLo, lo);
      info.resetHi = Math.max(info.resetHi, hi);
    }
  }
  info.lo = Infinity;
  info.hi = 0;
  return copy;
}
function take(source) {
  const copy = pools.get(source)?.pop();
  if (copy) return reset(copy);
  const geometry = new BufferGeometry();
  geometry.name = source.name;
  for (const [name, attribute] of Object.entries(source.attributes))
    // Compressed GLBs store short integers that cannot hold the new shape.
    geometry.setAttribute(name, OWN.includes(name) ? new BufferAttribute(plain(attribute).slice(), 3) : attribute);
  geometry.setIndex(source.index);
  for (const group of source.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
  geometry.userData = source.userData;
  geometry.setAttribute('crush', new BufferAttribute(new Float32Array(source.attributes.position.count), 1));
  const info = { source, lo: Infinity, hi: 0, resetLo: Infinity, resetHi: 0, fresh: true };
  owners.set(geometry, info);
  geometry.attributes.position.onUpload(() => Object.assign(info, { fresh: false, resetLo: Infinity, resetHi: 0 }));
  if (!pools.has(source)) {
    pools.set(source, []);
    source.addEventListener('dispose', forget);
  }
  return geometry;
}
function release(copy) {
  const { source } = owners.get(copy),
    free = pools.get(source);
  if (!free) copy.dispose();
  else if (free.length < KEEP) free.push(copy);
  else discard(copy);
}
// Disposing a geometry frees every buffer it names, so drop the shared ones first.
function discard(copy) {
  for (const name of Object.keys(copy.attributes)) if (!OWN.includes(name)) copy.deleteAttribute(name);
  copy.setIndex(null);
  copy.dispose();
}
// The shared buffers go with their model. If only copies of it were ever drawn,
// three.js does not know the model itself, so the copies free them.
function forget({ target }) {
  target.removeEventListener('dispose', forget);
  for (const copy of pools.get(target) || []) copy.dispose();
  pools.delete(target);
}

function restore(c) {
  active.delete(c);
  const job = c.dentJob;
  if (job?.hit) {
    job.hit = job.geometry = job.info = null;
    job.ready = job.heavy = false;
    job.staged.length = job.meshes.length = job.later.length = 0;
    job.open = job.second = false;
  }
  c.appliedHits = null;
  c.hitCount = 0;
  c.headBroken = c.tailBroken = false;
  if (c.damagedMounts) {
    for (const [mesh, start] of c.damagedMounts) {
      mesh.position.copy(start.position);
      mesh.rotation.copy(start.rotation);
    }
    c.damagedMounts.clear();
  }
  if (!c.damage) return;
  for (const [mesh, original] of c.damage) {
    release(mesh.geometry);
    mesh.geometry = original;
  }
  c.damage.clear();
}

// A struck traffic car becomes a driveable one when its driver gets out. Both
// models show the same cached panels, so the copies move across and the wreck
// stays a wreck. If they do not match, or a dent is half made, the new model
// works the hits out again.
export function handDents(from, to) {
  const hits = from.appliedHits;
  if (!hits || to.panelHits !== hits || from.dentJob?.hit || to.damage?.size || !from.hitCount || !from.damage) return false;
  const free = [],
    pairs = [];
  to.body.traverse((mesh) => dentable(mesh) && free.push(mesh));
  let whole = true;
  from.body.traverse((mesh) => {
    if (!dentable(mesh)) return;
    const original = from.damage.get(mesh),
      geometry = original || mesh.geometry;
    // Lamp lenses are cut for each car, alike but not shared.
    let k = free.findIndex((m) => (PLATE.test(mesh.name) ? m.name === mesh.name : m.geometry === geometry));
    if (k < 0) k = free.findIndex((m) => m.name === mesh.name && m.geometry.attributes.position.count === geometry.attributes.position.count);
    const [twin] = k < 0 ? [] : free.splice(k, 1);
    if (!original && !from.damagedMounts?.has(mesh)) return;
    if (twin) pairs.push([mesh, twin, original]);
    else whole = false;
  });
  if (!whole) return false;
  to.damage ||= new Map();
  for (const [mesh, twin, original] of pairs) {
    const copy = mesh.geometry;
    if (original && twin.geometry === original) {
      to.damage.set(twin, original);
      twin.geometry = copy;
      mesh.geometry = original;
      from.damage.delete(mesh);
    } else if (original) {
      const own = take(twin.geometry),
        info = owners.get(own),
        { lo, hi } = owners.get(copy);
      for (const name of OWN) {
        own.attributes[name]?.array.set(copy.attributes[name].array);
        own.attributes[name]?.clearUpdateRanges();
        if (own.attributes[name]) own.attributes[name].needsUpdate = true;
      }
      Object.assign(info, { lo, hi });
      own.boundingSphere = copy.boundingSphere.clone();
      own.boundingBox = copy.boundingBox.clone();
      to.damage.set(twin, twin.geometry);
      twin.geometry = own;
    }
    if (!from.damagedMounts?.has(mesh)) continue;
    (to.damagedMounts ||= new Map()).set(twin, { position: twin.position.clone(), rotation: twin.rotation.clone() });
    twin.position.copy(mesh.position);
    twin.rotation.copy(mesh.rotation);
  }
  to.appliedHits = hits;
  to.hitCount = from.hitCount;
  to.headBroken = from.headBroken;
  to.tailBroken = from.tailBroken;
  restore(from);
  return true;
}

export function repair(c) {
  c.panelHits = c.crush = c.wear = null;
  restore(c);
}
