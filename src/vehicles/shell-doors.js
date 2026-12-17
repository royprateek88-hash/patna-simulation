import * as THREE from 'three';

// Front apertures measured in the game's body frame (metres). The short
// traffic models bake the windows into the paint atlas. Cut both together.
// half-width at hinge, latch Z, hinge Z, sill, belt, roof, A-pillar top Z.
const profiles = {
  Hatchback_01: [0.704, -0.14, 0.69, 0.37, 0.99, 1.49, 0.12],
  Hatchback_02: [0.765, -0.29, 0.84, 0.36, 1.08, 1.59, 0.38],
  EV_01: [0.736, -0.61, 0.64, 0.3, 1.05, 1.65, 0.14],
  EV_02: [0.89, -0.32, 0.84, 0.38, 1.12, 1.67, 0.33],
  SUV_04: [0.88, -0.29, 0.78, 0.36, 1.1, 1.51, 0.24],
  Luxury_01: [0.862, -0.25, 0.74, 0.24, 0.91, 1.32, 0.26],
  Luxury_02: [0.854, -0.1, 0.93, 0.26, 0.96, 1.33, 0.36],
  Bus: [1.46, 4.1, 5.05, 1.24, 2.28, 3.29, 4.93],
  Truck: [1.16, 2.67, 3.76, 1.29, 2.15, 3.02, 3.62],
};
export function shellDoorProfile(id) {
  const p = profiles[id];
  if (!p) return null;
  const [body, rear, front, sill, belt, roof, top] = p;
  return { body, rear, front, sill, belt, roof, top };
}

const cuts = new WeakMap();
const point = new THREE.Vector3();
const unit = new THREE.BoxGeometry();
const trim = new THREE.MeshStandardMaterial({ color: 0x26272a, roughness: 0.84 });
const chrome = new THREE.MeshStandardMaterial({ color: 0x969997, roughness: 0.32, metalness: 0.7 });
const wheel = new THREE.TorusGeometry(0.155, 0.017, 8, 32);
const upholstery = new THREE.MeshStandardMaterial({ color: 0x414145, roughness: 0.96 });
const inside = new THREE.MeshStandardMaterial({ color: 0x222326, side: THREE.BackSide, roughness: 0.8 });

// Clip only triangles intersecting the outline. Outside fragments stay on
// the shell. The two halves share identical cut positions, UVs and normals.
function partition(mesh, d) {
  const source = mesh.geometry;
  const cached = cuts.get(source);
  if (cached) return cached;
  const pos = source.attributes.position;
  const matrix = mesh.matrixWorld;
  const xyz = new Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++)
    point
      .fromBufferAttribute(pos, i)
      .applyMatrix4(matrix)
      .toArray(xyz, 3 * i);
  const original = [],
    left = [],
    right = [],
    extra = [];
  const slope = (d.front - d.top) / (d.roof - d.belt);
  const depth = d.body - (d.body > 1 ? 0.17 : 0.23);
  function clip(a, b, c, side) {
    const leaf = side < 0 ? left : right;
    let polygon = [a, b, c];
    for (let plane = 0; plane < 6; plane++) {
      const distance = (idx) => {
        const k = idx * 3,
          y = xyz[k + 1],
          z = xyz[k + 2];
        switch (plane) {
          case 0:
            return side * xyz[k] - depth;
          case 1:
            return y - d.sill;
          case 2:
            return d.roof - y;
          case 3:
            return z - d.rear;
          case 4:
            return d.front - z;
          default:
            return d.front - z - (y - d.belt) * slope;
        }
      };
      const keep = [],
        out = [];
      let last = polygon.at(-1),
        prev = distance(last);
      for (const idx of polygon) {
        const v = distance(idx);
        if (prev < 0 !== v < 0) {
          const f = prev / (prev - v),
            next = pos.count + extra.length;
          extra.push([last, idx, f]);
          for (let k = 0; k < 3; k++) xyz[next * 3 + k] = xyz[last * 3 + k] * (1 - f) + xyz[idx * 3 + k] * f;
          keep.push(next);
          out.push(next);
        }
        (v >= 0 ? keep : out).push(idx);
        last = idx;
        prev = v;
      }
      fan(out, original);
      polygon = keep;
      if (!polygon.length) return;
    }
    fan(polygon, leaf);
  }
  function fan(poly, indices) {
    for (let i = 2; i < poly.length; i++) indices.push(poly[0], poly[i - 1], poly[i]);
  }
  const index = source.index?.array;
  const n = index?.length ?? pos.count;
  for (let i = 0; i < n; i += 3) {
    const a = index ? index[i] : i,
      b = index ? index[i + 1] : i + 1,
      c = index ? index[i + 2] : i + 2;
    const x = 3 * a,
      y = 3 * b,
      z = 3 * c;
    const lo = Math.min(xyz[x], xyz[y], xyz[z]),
      hi = Math.max(xyz[x], xyz[y], xyz[z]);
    if (
      (lo > -depth && hi < depth) ||
      Math.max(xyz[x + 2], xyz[y + 2], xyz[z + 2]) < d.rear ||
      Math.min(xyz[x + 2], xyz[y + 2], xyz[z + 2]) > d.front ||
      Math.max(xyz[x + 1], xyz[y + 1], xyz[z + 1]) < d.sill ||
      Math.min(xyz[x + 1], xyz[y + 1], xyz[z + 1]) > d.roof
    ) {
      original.push(a, b, c);
      continue;
    }
    if (lo <= -depth && hi >= depth) {
      // A wide roof or floor polygon can span both sides.
      const at = original.length;
      clip(a, b, c, -1);
      const rest = original.splice(at);
      for (let j = 0; j < rest.length; j += 3) clip(rest[j], rest[j + 1], rest[j + 2], 1);
    } else clip(a, b, c, hi >= depth ? 1 : -1);
  }
  if (!left.length && !right.length) {
    cuts.set(source, {});
    return {};
  }
  const attributes = {};
  for (const [key, attr] of Object.entries(source.attributes)) {
    const k = attr.itemSize;
    const data = new Float32Array((pos.count + extra.length) * k);
    for (let i = 0; i < pos.count; i++) for (let j = 0; j < k; j++) data[i * k + j] = attr.getComponent(i, j);
    extra.forEach(([a, b, t], i) => {
      for (let j = 0; j < k; j++) data[(pos.count + i) * k + j] = data[a * k + j] * (1 - t) + data[b * k + j] * t;
    });
    attributes[key] = new THREE.BufferAttribute(data, k);
  }
  function geometry(indices) {
    if (!indices.length) return null;
    const geo = new THREE.BufferGeometry();
    const remap = new Map();
    for (let i = 0; i < indices.length; i++) {
      const original = indices[i];
      if (!remap.has(original)) remap.set(original, remap.size);
      indices[i] = remap.get(original);
    }
    for (const [key, attr] of Object.entries(attributes)) {
      const k = attr.itemSize,
        data = new Float32Array(remap.size * k);
      for (const [old, next] of remap) for (let j = 0; j < k; j++) data[next * k + j] = attr.array[old * k + j];
      geo.setAttribute(key, new THREE.BufferAttribute(data, k));
    }
    geo.setIndex(indices);
    return geo;
  }
  const result = { fixed: geometry(original), [-1]: geometry(left), 1: geometry(right) };
  cuts.set(source, result);
  return result;
}

function box(parent, name, x, y, z, w, h, l, material = trim) {
  const m = new THREE.Mesh(unit, material);
  m.name = 'int_' + name;
  m.position.set(x, y, z);
  m.scale.set(w, h, l);
  parent.add(m);
  return m;
}

export function rigShellDoors(root, id) {
  const d = shellDoorProfile(id);
  if (!d) return;
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => {
    if (
      !o.isMesh ||
      /^(wheel|head|tail)/i.test(o.name) ||
      /Seat|Wiper|Number_Plate|Windshield|Ceiling|Floor|Dash_|Mirror_Glass/i.test(o.material.name)
    )
      return;
    const split = partition(o, d);
    if (split[-1] || split[1]) parts.push({ mesh: o, split });
  });
  const { body, rear, front, sill, belt } = d;
  const length = front - rear;
  for (const [side, name] of [
    [-1, 'driver'],
    [1, 'passenger'],
  ]) {
    const pivot = new THREE.Group();
    pivot.name = 'front_door_' + name;
    pivot.position.set(side * body, 0, front);
    root.add(pivot);
    for (const { mesh, split } of parts) {
      if (!split[side]) continue;
      const panel = new THREE.Mesh(split[side], mesh.material);
      panel.name = 'door_' + name + '_' + mesh.name;
      panel.applyMatrix4(mesh.matrixWorld);
      panel.position.sub(pivot.position);
      panel.castShadow = !mesh.material.transparent;
      panel.receiveShadow = true;
      pivot.add(panel);
      if (body < 1) {
        const lining = panel.clone();
        lining.material = inside;
        lining.castShadow = false;
        pivot.add(lining);
      }
    }
    const marker = (label, x, y, z) => {
      const node = new THREE.Object3D();
      node.name = 'front_' + label + '_' + name;
      node.position.set(x, y, z);
      pivot.add(node);
    };
    const handle = Math.min(1.42, Math.max(0.88, belt - 0.115));
    const extension = id === 'Bus' ? 0.16 : 0.026;
    const inner = body > 1 ? belt - 0.04 : handle - 0.06;
    marker('door_back', 0, handle, -length);
    marker('grip_outer', side * (extension + 0.014), handle, 0.16 - length);
    marker('grip_inner', -side * 0.155, inner, 0.22 - length);
    box(pivot, 'handle', side * extension, handle, 0.16 - length, 0.048, 0.038, 0.155, chrome);
    if (id === 'Bus')
      for (const dz of [-0.07, 0.07])
        box(pivot, 'rail', side * extension * 0.5, handle, 0.16 - length + dz, extension, 0.035, 0.028, chrome);
    box(pivot, 'release', -side * 0.15, inner, 0.22 - length, 0.055, 0.032, 0.13, chrome);
    box(pivot, 'card', -side * 0.096, (sill + belt) / 2, -length / 2, 0.065, belt - sill - 0.055, length - 0.08);
    box(pivot, 'armrest', -side * 0.139, handle - 0.09, -length * 0.53, 0.064, 0.055, length * 0.52);
    if (body < 1) {
      const x = side * body * 0.49;
      box(root, 'seat', x, sill + 0.092, rear + 0.09, 0.42, 0.145, 0.41, upholstery);
      box(root, 'backrest', x, sill + 0.34, rear - 0.14, 0.426, 0.5, 0.109, upholstery).rotation.x = -0.13;
      box(root, 'headrest', x, sill + 0.654, rear - 0.18, 0.24, 0.159, 0.11, upholstery);
    }
  }
  if (body < 1) {
    box(root, 'floor', 0, sill - 0.015, 0, body * 1.65, 0.045, 1.25);
    box(root, 'dash', 0, belt - 0.16, front - 0.18, body * 1.76, 0.18, 0.26);
    box(root, 'console', 0, sill + 0.11, rear + 0.24, 0.17, 0.23, 0.68);
    const rim = new THREE.Mesh(wheel, trim);
    rim.name = 'int_wheel_rim';
    rim.position.set(-body * 0.49, belt - 0.095, front - 0.415);
    rim.rotation.x = -0.43;
    root.add(rim);
    box(root, 'wheel_hub', rim.position.x, rim.position.y, rim.position.z, 0.29, 0.038, 0.04);
  }
  for (const { mesh, split } of parts) {
    if (split.fixed) mesh.geometry = split.fixed;
    else mesh.visible = false;
  }
  return true;
}
