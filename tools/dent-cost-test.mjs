// Cost and shape of a dent. The budgeted dent in src/vehicles/damage.js must
// give the same panels as the one-frame implementation it replaced, kept below
// as `reference`. Then it measures the frame cost of a first (cold) and a later
// (warm) dent on every player car, before and after, and repeats 100 crash and
// repair cycles to look for leaks.
//   node tools/dent-cost-test.mjs [Swift,Fortuner] [--runs=3]
// Times are main-thread milliseconds: dent work plus the GL calls that upload
// the dented buffers. Each value is the median of the runs.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';

const args = process.argv.slice(2),
  runs = +(args.find((a) => a.startsWith('--runs='))?.slice(7) ?? 3);
const CARS = args.find((a) => !a.startsWith('--'))?.split(',') ?? [
  'Fortuner', 'ScorpioS11', 'Scorpio', 'Thar', 'Roxx', 'Bolero', 'Swift', 'Baleno', 'Alto', 'Brezza', 'Ertiga',
  'Creta', 'Innova', 'Hatchback_01', 'Hatchback_02', 'EV_01', 'EV_02', 'SUV_04', 'Luxury_02', 'Luxury_01',
];
// Same shape: 0.1 mm of position and 1 degree of normal, as the task set them.
const POSITION = 1e-4,
  NORMAL = 1,
  // A frame at 60 Hz has 16.7 ms. Dents may take 2 of them.
  FRAME = 2;

// The implementation before budgeted dents (commit c9f7f19), unchanged apart
// from taking THREE as an argument. queueDent is not needed: both sides
// replay the same stored hits.
function reference(THREE) {
  // Plastic body damage. Impacts are stored in the vehicle's own frame at the
  // moment of contact, so a tumbling car or a pooled traffic model can replay
  // them. Vehicle meshes share cached geometry. Copy only the panels an impact
  // reaches and release those copies on reset.
  const { Vector3, Matrix4, Quaternion, BufferAttribute, BufferGeometry } = THREE;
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

  function syncDents(c, source = c) {
    const hits = source.panelHits;
    if (c.appliedHits && c.appliedHits !== hits) restore(c);
    if (!hits || c.hitCount === hits.length) return;
    c.appliedHits = hits;
    const first = c.hitCount || 0;
    c.hitCount = hits.length;
    c.group.updateWorldMatrix(true, true);
    for (let i = first; i < hits.length; i++) dent(c, hits[i]);
  }

  // Folded steel is not smooth. Irregular noise breaks the crushed face into
  // creases about a hand wide. The seed comes from the impact, so a replay gives
  // the same dent and two different crashes never fold alike.
  const hash = (x, y) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  function noise(x, y) {
    const i = Math.floor(x),
      j = Math.floor(y);
    let u = x - i,
      v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    const top = hash(i, j) * (1 - u) + hash(i + 1, j) * u,
      low = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u;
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
  // Calls visit(i) for vertices inside a cylinder along the impact direction.
  function within(P, m, hit, radius, from, to, visit) {
    const limit = radius * radius,
      { nx, ny, nz } = hit;
    const ox = m[12] - hit.x,
      oy = m[13] - hit.y,
      oz = m[14] - hit.z;
    for (let i = 0, k = 0; k < P.length; i++, k += 3) {
      const a = P[k],
        b = P[k + 1],
        c = P[k + 2];
      const x = m[0] * a + m[4] * b + m[8] * c + ox,
        y = m[1] * a + m[5] * b + m[9] * c + oy,
        z = m[2] * a + m[6] * b + m[10] * c + oz;
      const along = x * nx + y * ny + z * nz;
      if (along < from || along > to) continue;
      const sx = x - along * nx,
        sz = z - along * nz;
      if (sx * sx + sz * sz <= limit) visit(i, along, y - along * ny, sx * sx + sz * sz);
    }
  }
  function outOfReach(mesh, hit, reach, tall) {
    const source = mesh.geometry;
    if (!source.boundingSphere) source.computeBoundingSphere();
    p.copy(source.boundingSphere.center).applyMatrix4(toCar);
    const radius = source.boundingSphere.radius * toCar.getMaxScaleOnAxis();
    return Math.hypot(p.x - hit.x, p.z - hit.z) > reach + radius || Math.abs(p.y - hit.y) > tall + radius;
  }
  function copyGeometry(source) {
    const geometry = new BufferGeometry();
    geometry.name = source.name;
    for (const [name, attribute] of Object.entries(source.attributes)) {
      // Compressed GLBs store short integers that cannot hold the new shape.
      if (name === 'position') geometry.setAttribute(name, new BufferAttribute(plain(attribute).slice(), 3));
      else geometry.setAttribute(name, name === 'normal' ? floats(attribute) : attribute.clone());
    }
    if (source.index) geometry.setIndex(source.index.clone());
    for (const group of source.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
    geometry.setDrawRange(source.drawRange.start, source.drawRange.count);
    geometry.userData = source.userData;
    geometry.setAttribute('crush', new BufferAttribute(new Float32Array(source.attributes.position.count), 1));
    return geometry;
  }

  // Crushed vertices need new lighting normals. Accumulate only the triangles
  // that touch them and leave the authored shading elsewhere.
  function relight(geometry, moved) {
    const { position, normal } = geometry.attributes,
      P = position.array,
      N = normal.array,
      index = geometry.index?.array;
    const sum = new Float32Array(P.length),
      count = index ? index.length : position.count;
    for (let i = 0; i < count; i += 3) {
      const a = index ? index[i] : i,
        b = index ? index[i + 1] : i + 1,
        c = index ? index[i + 2] : i + 2;
      if (!moved[a] && !moved[b] && !moved[c]) continue;
      const ux = P[b * 3] - P[a * 3],
        uy = P[b * 3 + 1] - P[a * 3 + 1],
        uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3],
        vy = P[c * 3 + 1] - P[a * 3 + 1],
        vz = P[c * 3 + 2] - P[a * 3 + 2];
      const x = uy * vz - uz * vy,
        y = uz * vx - ux * vz,
        z = ux * vy - uy * vx;
      for (let j = 0; j < 3; j++) {
        const k = (j === 0 ? a : j === 1 ? b : c) * 3;
        sum[k] += x;
        sum[k + 1] += y;
        sum[k + 2] += z;
      }
    }
    for (let i = 0; i < position.count; i++) {
      if (!moved[i]) continue;
      const x = sum[i * 3],
        y = sum[i * 3 + 1],
        z = sum[i * 3 + 2],
        length = Math.hypot(x, y, z);
      if (length < 1e-14) continue;
      // Keep the authored facing for panels modelled with reversed winding.
      const facing = x * N[i * 3] + y * N[i * 3 + 1] + z * N[i * 3 + 2] < -0.25 * length ? -1 : 1;
      N[i * 3] = (facing * x) / length;
      N[i * 3 + 1] = (facing * y) / length;
      N[i * 3 + 2] = (facing * z) / length;
    }
    normal.needsUpdate = true;
  }

  function dent(c, stored) {
    if (!c.model) return;
    const hit = { ...stored, y: stored.y - (c.lift || 0) };
    const damage = (c.damage ||= new Map());
    const reach = SHAPE[hit.kind].flat + SHAPE[hit.kind].fade + 0.34 + hit.depth * 2.5;
    const tall = hit.kind === 'pole' ? reach * 2 : reach;
    inverse.copy(c.chassis.matrixWorld).invert();
    // The collision box is square at the corners and the bodywork is not.
    // Start a pole's cut on the panel it actually meets.
    if (hit.kind === 'pole') {
      let first = 0.7;
      c.body.traverse((mesh) => {
        if (!mesh.isMesh || mesh.isSkinnedMesh || FIXED.test(mesh.name) || mesh.material?.name === 'Crowd atlas') return;
        toCar.multiplyMatrices(inverse, mesh.matrixWorld);
        if (outOfReach(mesh, hit, 1, 1)) return;
        within(plain(mesh.geometry.attributes.position), toCar.elements, hit, 0.3, -0.2, 0.7, (i, along, y, side) => {
          if (along < first && y * y + side < 0.09) first = along;
        });
      });
      if (first < 0.7) {
        hit.x += hit.nx * first;
        hit.y += hit.ny * first;
        hit.z += hit.nz * first;
      }
    }
    const deform = (mesh) => {
      const source = mesh.geometry;
      if (!mesh.isMesh || mesh.isSkinnedMesh || !source.attributes.position || FIXED.test(mesh.name)) return;
      if (mesh.material?.name === 'Crowd atlas') return;
      toCar.multiplyMatrices(inverse, mesh.matrixWorld);
      toMesh.copy(toCar).invert();
      if (/^plate_(front|rear)$/.test(mesh.name)) {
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
        return;
      }
      if (outOfReach(mesh, hit, reach, tall)) return;
      const original = damage.get(mesh) || source,
        base = original.attributes.position;
      let geometry = damage.has(mesh) ? source : null,
        position = source.attributes.position,
        moved = null;
      const { flat, fade } = SHAPE[hit.kind];
      within(plain(position), toCar.elements, hit, flat + fade, -0.55, 0.34 + hit.depth * 2.5, (i) => {
        p.fromBufferAttribute(position, i).applyMatrix4(toCar);
        if (!crumple(p, hit, d)) return;
        if (!geometry) {
          damage.set(mesh, source);
          geometry = mesh.geometry = copyGeometry(source);
          position = geometry.attributes.position;
        }
        p.add(d);
        const from = q.fromBufferAttribute(base, i).applyMatrix4(toCar);
        const travel = p.distanceTo(from);
        if (travel > LIMIT) p.sub(from).multiplyScalar(LIMIT / travel).add(from);
        const crush = geometry.attributes.crush;
        crush.setX(i, Math.min(1, Math.max(crush.getX(i), travel / 0.2)));
        p.applyMatrix4(toMesh);
        position.setXYZ(i, p.x, p.y, p.z);
        (moved ||= new Uint8Array(position.count))[i] = 1;
      });
      if (!moved) return;
      position.needsUpdate = geometry.attributes.crush.needsUpdate = true;
      if (geometry.attributes.normal) relight(geometry, moved);
      // No vertex travels further than LIMIT, so grow the pristine bounds once.
      if (!geometry.boundingSphere) {
        const margin = LIMIT * toMesh.getMaxScaleOnAxis();
        if (!original.boundingBox) original.computeBoundingBox();
        geometry.boundingSphere = original.boundingSphere.clone();
        geometry.boundingSphere.radius += margin;
        geometry.boundingBox = original.boundingBox.clone().expandByScalar(margin);
      }
    };
    c.body.traverse(deform);
    // Lamps stop working once their housing is pushed back.
    if (Math.abs(hit.nz) > 0.6 && hit.depth > 0.17) {
      if (hit.nz < 0) c.headBroken = true;
      else c.tailBroken = true;
    }
  }

  function restore(c) {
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
      mesh.geometry.dispose();
      mesh.geometry = original;
    }
    c.damage.clear();
  }

  function repair(c) {
    c.panelHits = c.crush = null;
    restore(c);
  }
  return { syncDents, repair };
}

// Runs in the page. `which` is 'old' for the reference or 'new' for the game's damage.js.
async function inPage({ which, ref, shape, cold }) {
  const g = __game,
    c = g.car,
    THREE = await import('three'),
    D = await import('./src/vehicles/damage.js'),
    R = new Function('THREE', `return (${ref})(THREE)`)(THREE);
  // The simulation is never stepped, so only this code touches the car's dents.
  g.draw();
  g.draw();
  // GL time and bytes spent on buffers that belong to a dented copy.
  const gl = g.renderer.getContext(),
    up = (window.dentUpload = { ms: 0, bytes: 0, live: 0, early: 0 });
  const own = (array) => {
    for (const [mesh, original] of c.damage || []) {
      const mine = [...Object.values(mesh.geometry.attributes), mesh.geometry.index],
        theirs = [...Object.values(original.attributes), original.index];
      if (mine.some((a) => a?.array === array) && !theirs.some((a) => a?.array === array)) return true;
    }
    return false;
  };
  for (const name of ['bufferData', 'bufferSubData']) {
    const call = gl[name].bind(gl);
    gl[name] = (...a) => {
      const t = performance.now();
      call(...a);
      const ms = performance.now() - t,
        array = name === 'bufferData' ? a[1] : a[2];
      if (!ArrayBuffer.isView(array) || !own(array)) return;
      // A dent shows whole or not at all: nothing moved may reach the GPU
      // before it is published.
      if (D.dentsPending(c))
        for (const [mesh, original] of c.damage)
          if (mesh.geometry.attributes.position.array === array) {
            const O = original.attributes.position.array,
              from = name === 'bufferData' ? 0 : a[3] || 0,
              to = name === 'bufferData' || !a[4] ? array.length : from + a[4];
            for (let i = from; i < to; i++) if (Math.abs(array[i] - O[i]) > 1e-6) up.early++;
          }
      up.ms += ms;
      up.bytes += name === 'bufferSubData' && a[4] ? a[4] * array.BYTES_PER_ELEMENT : array.byteLength;
    };
  }
  const create = gl.createBuffer.bind(gl),
    remove = gl.deleteBuffer.bind(gl);
  gl.createBuffer = () => (up.live++, create());
  gl.deleteBuffer = (b) => (up.live--, remove(b));

  const f = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) },
    L = c.dims.L / 2,
    W = c.dims.W / 2;
  const at = (a, b, y) => ({ x: c.x + f.x * a + f.z * b, y: c.y + y, z: c.z + f.z * a - f.x * b });
  const back = { x: -f.x, y: 0, z: -f.z },
    ahead = { x: f.x, y: 0, z: f.z },
    inward = { x: -f.z, y: 0, z: f.x };
  const hits = (list) => {
    c.panelHits = c.crush = null;
    for (const [point, normal, strength, kind] of list) D.queueDent(c, point, normal, strength, 1, kind);
    const stored = c.panelHits;
    c.panelHits = c.crush = null;
    return stored;
  };
  window.dentHits = hits;
  window.dentAt = { at, back, ahead, inward, L, W };
  const front = hits([[at(L, 0, 0.6), back, 15, 'blunt']]),
    side = hits([[at(0, W, 0.6), inward, 12, 'blunt']]);
  let verts = 0;
  c.body.traverse((m) => m.isMesh && (verts += m.geometry.attributes.position.count));

  if (which === 'old') {
    const frame = (panelHits) => {
      up.ms = up.bytes = 0;
      const t = performance.now();
      R.syncDents(c, { panelHits });
      const work = performance.now() - t;
      g.draw();
      const out = { frames: 1, worst: work + up.ms, work, upload: up.ms, mb: up.bytes / 1e6 };
      R.repair(c);
      g.draw();
      return out;
    };
    return { verts, cold: frame(front), warm: frame(front.slice()), fresh: frame(side) };
  }

  // Frames until the dent shows, each with the default budget.
  const frames = (panelHits) => {
    D.syncDents(c, { panelHits });
    const out = { frames: 0, worst: 0, work: 0, upload: 0, mb: 0, early: 0 };
    up.early = 0;
    do {
      up.ms = up.bytes = 0;
      D.flushDents(g.camera.position);
      g.draw();
      out.frames++;
      out.worst = Math.max(out.worst, D.dentClock.ms + up.ms);
      out.work += D.dentClock.ms;
      out.upload += up.ms;
      out.mb += up.bytes / 1e6;
    } while ((panelHits ? D.dentsPending(c) : D.dentClock.busy) && out.frames < 2000);
    out.early = up.early;
    return out;
  };
  // A crash in the first frame of play. The starting car's grids and the
  // rehearsal dent are made under the loading screen (readyDents in main.js).
  if (cold) return { verts, cold: frames(front) };
  // The grids and the rehearsal dent, as they run from spawn before any crash.
  const index = frames(null);
  // The first real dent: grids ready, no copies in the pool yet.
  const first = frames(front);
  D.repair(c);
  g.draw();
  const warm = frames(front.slice());
  D.repair(c);
  g.draw();
  const fresh = frames(side);
  D.repair(c);
  g.draw();
  if (!shape) return { verts, index, first, warm, fresh };

  // Shape against the reference, for the same stored hits.
  const meshes = [];
  c.body.traverse((m) => m.isMesh && meshes.push(m));
  const pristine = meshes.map((m) => m.geometry);
  const snap = () => ({
    damaged: meshes.map((m) => {
      if (!c.damage?.has(m)) return null;
      const a = m.geometry.attributes;
      return { P: a.position.array.slice(), N: a.normal?.array.slice(), C: a.crush.array.slice(), s: m.matrixWorld.getMaxScaleOnAxis() };
    }),
    plates: meshes.filter((m) => /^plate_/.test(m.name)).map((m) => [m.position.x, m.position.y, m.position.z, m.rotation.z]),
    lamps: [!!c.headBroken, !!c.tailBroken],
  });
  const compare = (a, b) => {
    const out = { panels: 0, sameSet: true, position: 0, normal: 0, crush: 0, plates: 0, lamps: a.lamps.join() === b.lamps.join() };
    a.damaged.forEach((x, k) => {
      const y = b.damaged[k];
      if (!x !== !y) out.sameSet = false;
      if (!x || !y) return;
      out.panels++;
      for (let i = 0; i < x.P.length; i += 3) {
        out.position = Math.max(out.position, Math.hypot(x.P[i] - y.P[i], x.P[i + 1] - y.P[i + 1], x.P[i + 2] - y.P[i + 2]) * x.s);
        if (x.N) {
          const dot = x.N[i] * y.N[i] + x.N[i + 1] * y.N[i + 1] + x.N[i + 2] * y.N[i + 2],
            size = Math.hypot(x.N[i], x.N[i + 1], x.N[i + 2]) * Math.hypot(y.N[i], y.N[i + 1], y.N[i + 2]);
          if (size > 0) out.normal = Math.max(out.normal, (Math.acos(Math.min(1, dot / size)) * 180) / Math.PI);
        }
        out.crush = Math.max(out.crush, Math.abs(x.C[i / 3] - y.C[i / 3]));
      }
    });
    a.plates.forEach((x, k) => x.forEach((v, j) => (out.plates = Math.max(out.plates, Math.abs(v - b.plates[k][j])))));
    return out;
  };
  const restored = () => meshes.every((m, k) => m.geometry === pristine[k]) && !c.headBroken && !c.tailBroken;
  const finish = () => {
    while (D.dentsPending(c)) D.flushDents(null, Infinity);
  };
  const all = hits([
    [at(L, 0, 0.6), back, 15, 'blunt'],
    [at(L, 0.3, 0.6), back, 12, 'blunt'],
    [at(0, W, 0.6), inward, 12, 'blunt'],
    [at(L, -0.4, 0.6), back, 12, 'pole'],
    [at(0, 0.5, c.dims.H), { x: 0, y: -1, z: 0 }, 7, 'ground'],
    [at(-L, 0, 0.6), ahead, 14, 'blunt'],
    [at(L, 0.1, 0.55), back, 10, 'blunt'],
  ]);
  R.syncDents(c, { panelHits: all });
  const want = snap();
  R.repair(c);
  const result = { referenceRestored: restored() };
  // All hits in one go, with no budget.
  D.syncDents(c, { panelHits: all });
  finish();
  result.batch = compare(want, snap());
  D.repair(c);
  result.batchRestored = restored();
  // One hit per frame within the frame budget, reusing pooled copies.
  const grow = { panelHits: [] };
  for (const hit of all) {
    grow.panelHits.push(hit);
    D.syncDents(c, grow);
    D.flushDents(null);
  }
  for (let i = 0; i < 2000 && D.dentsPending(c); i++) D.flushDents(null);
  result.budgeted = compare(want, snap());
  D.repair(c);
  // A pooled traffic model handed to another vehicle half way through a dent.
  D.syncDents(c, { panelHits: hits([[at(0, -W, 0.6), { x: f.z, y: 0, z: -f.x }, 14, 'blunt'], [at(-L, 0.2, 0.6), ahead, 13, 'pole']]) });
  D.flushDents(null, 0.4);
  D.flushDents(null, 0.4);
  result.switchedEarly = D.dentsPending(c);
  D.syncDents(c, { panelHits: all });
  finish();
  result.switched = compare(want, snap());
  D.repair(c);
  result.switchRestored = restored();
  g.draw();
  return { verts, index, first, warm, fresh, shape: result };
}

// One crash and repair: three hits that move around the car from cycle to cycle.
async function cycles(count) {
  const g = __game,
    c = g.car,
    D = await import('./src/vehicles/damage.js'),
    { at, back, ahead, inward, L, W } = window.dentAt;
  for (let i = 0; i < count; i++) {
    const r = (i % 5) * 0.1;
    D.syncDents(c, {
      panelHits: window.dentHits([
        [at(L, r - 0.2, 0.6), back, 13, 'blunt'],
        [at(0, W, 0.5 + r), inward, 11, 'blunt'],
        [at(-L, r, 0.6), ahead, 12, 'pole'],
      ]),
    });
    while (D.dentsPending(c)) D.flushDents(null, Infinity);
    g.draw();
    D.repair(c);
    g.draw();
  }
  return { geometries: g.renderer.info.memory.geometries, buffers: window.dentUpload.live };
}

const url = (car) =>
  `index.html?capture&start=drive&map=compact&car=${car}&q=high&live=0&mode=custom&time=day&traffic=0&z=-850`;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const pick = (samples, key) => {
  const out = {};
  for (const field of ['frames', 'worst', 'work', 'upload', 'mb']) out[field] = median(samples.map((s) => s[key][field]));
  out.early = Math.max(...samples.map((s) => s[key].early));
  return out;
};
const ms = (x) => x.toFixed(2).padStart(6);
const { browser, context } = await launch({ width: 640, height: 360 });
let failed = 0;
const check = (ok, message) => {
  if (!ok) {
    failed++;
    console.log('FAIL ' + message);
  }
};
console.log('Worst frame in ms (dent work + its GL uploads) and frames until the dent shows, median of runs.');
console.log('cold: crash in the first frame of play. index: grids and rehearsal before any crash. first: first dent');
console.log('after them. warm: the same dent again. fresh: a dent on other panels. MB: uploaded by the first front dent.');
console.log(
  'car            verts | before: cold   warm  fresh | after: cold   fr  index  fr  first  fr   warm  fr  fresh  fr |   MB b/a | mm     deg  | geometries buffers heapMB',
);
try {
  for (const car of CARS) {
    const samples = { old: [], new: [], cold: [] };
    let shape, leak;
    for (let run = 0; run < runs; run++)
      for (const which of ['old', 'new', 'cold']) {
        const { page, errors } = await openPage(context, url(car));
        await page.waitForFunction('window.__step', null, { timeout: 120000 });
        const first = which === 'new' && run === 0;
        const result = await page.evaluate(inPage, { which: which === 'cold' ? 'new' : which, ref: reference.toString(), shape: first, cold: which === 'cold' });
        if (first) {
          shape = result.shape;
          // Heap after a forced collection, after 50 and after 100 cycles. A
          // leak grows with every cycle; a one-time allocation in the page does not.
          const cdp = await context.newCDPSession(page),
            heap = async () => (await cdp.send('HeapProfiler.collectGarbage'), (await cdp.send('Runtime.getHeapUsage')).usedSize);
          const early = await page.evaluate(cycles, 50),
            before = await heap(),
            late = await page.evaluate(cycles, 50),
            after = await heap();
          leak = { early, late, heap: (after - before) / 1e6 };
        }
        check(errors.length === 0, car + ' page errors ' + errors.join(' | '));
        samples[which].push(result);
        await page.close();
      }
    const before = Object.fromEntries(['cold', 'warm', 'fresh'].map((k) => [k, pick(samples.old, k)]));
    const after = Object.fromEntries(['index', 'first', 'warm', 'fresh'].map((k) => [k, pick(samples.new, k)]));
    after.cold = pick(samples.cold, 'cold');
    const all = [shape.batch, shape.budgeted, shape.switched],
      cell = (x) => `${ms(x.worst)} ${String(x.frames).padStart(3)}`;
    console.log(
      `${car.padEnd(13)} ${String(samples.new[0].verts).padStart(6)} |` +
        ` ${ms(before.cold.worst)} ${ms(before.warm.worst)} ${ms(before.fresh.worst)} |` +
        ` ${cell(after.cold)} ${cell(after.index)} ${cell(after.first)} ${cell(after.warm)} ${cell(after.fresh)} |` +
        ` ${before.cold.mb.toFixed(1).padStart(4)} ${after.first.mb.toFixed(1).padStart(4)} |` +
        ` ${(Math.max(...all.map((s) => s.position)) * 1000).toFixed(4)} ${Math.max(...all.map((s) => s.normal)).toFixed(3)} |` +
        ` ${leak.early.geometries}->${leak.late.geometries} ${leak.early.buffers}->${leak.late.buffers} ${leak.heap.toFixed(2)}`,
    );
    for (const [name, s] of Object.entries({ batch: shape.batch, budgeted: shape.budgeted, switched: shape.switched })) {
      check(s.sameSet && s.panels > 0, `${car} ${name}: dented panels differ from the reference`);
      check(s.position <= POSITION, `${car} ${name}: position off by ${(s.position * 1000).toFixed(3)} mm`);
      check(s.normal <= NORMAL, `${car} ${name}: normal off by ${s.normal.toFixed(2)} deg`);
      check(s.crush <= 1e-3 && s.plates <= POSITION && s.lamps, `${car} ${name}: crush, plates or lamps differ`);
    }
    check(shape.referenceRestored && shape.batchRestored && shape.switchRestored, car + ' repair left a copy on a panel');
    // The pool keeps at most two copies per panel, so after the first cycles nothing more is held.
    // 1 MB over 50 cycles would be 20 kB per crash; the copies alone are hundreds of kB.
    check(
      leak.late.geometries === leak.early.geometries && leak.late.buffers === leak.early.buffers && leak.heap < 1,
      car + ' leak between 50 and 100 crash and repair cycles',
    );
    for (const key of ['cold', 'first', 'warm', 'fresh'])
      check(after[key].early === 0, `${car} ${key}: ${after[key].early} moved floats uploaded before the dent was published`);
    for (const key of ['cold', 'index', 'first', 'warm', 'fresh'])
      check(after[key].worst <= FRAME, `${car} ${key}: worst frame ${after[key].worst.toFixed(2)} ms`);
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
