// Plastic body damage. Impacts are stored in the vehicle's own frame at the
// moment of contact, so a tumbling car or a pooled traffic model can replay
// them. Vehicle meshes share cached geometry. Copy only the panels an impact
// reaches and release those copies on reset.
import { Vector3, Matrix4, Quaternion, BufferAttribute, BufferGeometry } from 'three';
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
  if (!c.mech) {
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

export function syncDents(c, source = c) {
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

export function repair(c) {
  c.panelHits = c.crush = c.wear = null;
  restore(c);
}

// The wall solver may provide a planar contact only.
export function applyImpactDent(c) {
  if(!c.rigid || !c.impactContact || !c.impactN) return;
  if(!c.impactVehicle) queueDent(c,{y:c.y+.55,...c.impactContact},c.impactN,c.impact);
  syncDents(c);
}
