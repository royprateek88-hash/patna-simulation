import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// Emblems often share one primitive with the chrome grille or painted hatch.
// Only drop complete islands inside a measured box. Cutting by triangle
// centre would also punch holes through the surrounding sheet metal.
// [height, signed depth, half width, half height, depth tolerance, optional lateral centre]
const slots = {
  Fortuner: [
    [0.96, 2.3, 0.112, 0.09, 0.052],
    [1.275, -2.307, 0.084, 0.062, 0.045],
  ],
  ScorpioS11: [
    [0.98, 2.173, 0.09, 0.066, 0.026],
    [1.157, -2.2, 0.073, 0.05, 0.023],
  ],
  Scorpio: [
    [0.978, 2.265, 0.071, 0.054, 0.025],
    [1.07, -2.262, 0.061, 0.048, 0.021],
  ],
  Bolero: [[0.88, 1.95, 0.08, 0.055, 0.14]],
  Swift: [
    [0.59, 1.99, 0.069, 0.055, 0.026],
    [1.05, -1.98, 0.052, 0.044, 0.02],
  ],
  Baleno: [
    [0.69, 1.98, 0.087, 0.072, 0.03],
    [0.95, -1.973, 0.05, 0.044, 0.02],
  ],
  Alto: [
    [0.7, 1.675, 0.063, 0.05, 0.038],
    [0.88, -1.706, 0.044, 0.042, 0.021],
  ],
  Brezza: [
    [0.88, 1.972, 0.082, 0.068, 0.025],
    [1.16, -1.95, 0.055, 0.05, 0.055],
  ],
  Ertiga: [
    [0.75, 2.185, 0.073, 0.062, 0.033],
    [1.09, -2.176, 0.053, 0.047, 0.021],
  ],
  Creta: [
    [0.84, 2.131, 0.111, 0.064, 0.035],
    [1.07, -2.129, 0.069, 0.05, 0.03],
  ],
  Innova: [
    [0.89, 2.36, 0.084, 0.061, 0.024],
    [1.07, -2.36, 0.075, 0.057, 0.025],
  ],
};

// Horn-pad centre, face slope and radius in the imported cabin, separate
// from the rolling wheel hubs. Some reduced meshes omit the steering wheel.
const horns = {
  Alto: [-0.288, 0.885, 0.256, 0.5, 0.041],
  Baleno: [-0.33, 0.977, 0.314, 0.63, 0.046],
  Brezza: [-0.34, 1.063, 0.294, 0.6, 0.045],
  Creta: [-0.36, 1.074, 0.376, 0.57, 0.046],
  Ertiga: [-0.33, 0.981, 0.58, 0.58, 0.046],
  Innova: [-0.344, 1.12, 0.492, 0.55, 0.048],
  Scorpio: [-0.38, 1.205, 0.383, 0.52, 0.047],
  Swift: [-0.33, 0.953, 0.319, 0.53, 0.044],
};
const caps = new Set(['Alto', 'Baleno', 'Swift', 'Ertiga', 'Creta', 'Brezza', 'Scorpio', 'Fortuner', 'Innova']);
const hubFinish = new THREE.MeshStandardMaterial({ color: 0x363739, metalness: 0.55, roughness: 0.38 });
const hornFinish = new THREE.MeshStandardMaterial({ color: 0x242427, roughness: 0.84 });
const capProfile = new THREE.LatheGeometry(
  [
    [0, 0.003],
    [0.72, 0.002],
    [0.93, 0.001],
    [1, -0.002],
    [1, -0.02],
    [0, -0.02],
  ]
    .reverse()
    .map(([x, y]) => new THREE.Vector2(x, y)),
  32
).rotateZ(-Math.PI / 2);

// The component around a badge can be a single textured triangle. Cap the
// centre at its actual outboard surface, retaining the lug nuts and rim.
function fitHubs(root, groups) {
  const pt = new THREE.Vector3();
  for (const [name, parts] of groups) {
    const box = new THREE.Box3();
    for (const { bounds } of parts) box.union(bounds);
    const hub = box.getCenter(new THREE.Vector3());
    const side = Math.sign(hub.x);
    const radius = Math.min(0.039, (box.max.y - box.min.y) * 0.059);
    let face = -Infinity;
    for (const { mesh, transform } of parts) {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pt.fromBufferAttribute(pos, i).applyMatrix4(transform);
        const y = pt.y - hub.y,
          z = pt.z - hub.z;
        if (y * y + z * z < radius * radius) face = Math.max(face, side * pt.x);
      }
    }
    if (!Number.isFinite(face)) continue;
    const cap = new THREE.Mesh(capProfile, hubFinish);
    cap.name = name + '_plain_cap';
    cap.position.copy(hub);
    cap.position.x = side * (face + 0.002);
    cap.scale.set(1, radius, radius);
    if (side < 0) cap.rotation.y = Math.PI;
    root.add(cap);
  }
}

// Debossed hatch and trim lettering separate from the central badge.
const lettering = {
  Fortuner: [[1.02, -2.27, 0.134, 0.042, 0.128, 0.525]],
  Scorpio: [
    [1.11, -2.21, 0.173, 0.068, 0.139, 0.475],
    [1.11, -2.21, 0.151, 0.068, 0.139, -0.47],
    [0.748, -2.2, 0.144, 0.049, 0.14, 0.48],
  ],
  Swift: [[1.03, -1.93, 0.105, 0.038, 0.09, 0.475]],
  Baleno: [[0.966, -1.918, 0.12, 0.042, 0.112, 0.393], [1.085, -1.83, 0.073, 0.023, 0.08, -0.515]],
  Alto: [[0.89, -1.655, 0.103, 0.044, 0.102, 0.387]],
  Brezza: [[1.076, -1.99, 0.316, 0.04, 0.075]],
  Creta: [
    [0.98, -2.15, 0.333, 0.035, 0.073],
    [0.828, -2.064, 0.089, 0.036, 0.115, -0.578],
  ],
  Ertiga: [
    [0.87, -2.17, 0.143, 0.048, 0.12, 0.5],
    [0.87, -2.17, 0.143, 0.048, 0.12, -0.5],
  ],
  Innova: [
    [0.813, -2.3, 0.117, 0.046, 0.146, -0.565],
    [0.85, -2.3, 0.135, 0.046, 0.146, 0.545],
  ],
};
// Some logos are embossed directly into the grille. A flush unbranded
// insert covers the relief on both levels of detail without cutting the body.
const inserts = {
  Fortuner: [[1.27, -2.326, 0.19, 0.121, 0.34]],
  ScorpioS11: [
    [1.045, 2.225, 0.203, 0.14, 0],
    [1.153, -2.216, 0.16, 0.09, 0.12],
  ],
  Scorpio: [
    [0.977, 2.282, 0.16, 0.115, -0.23],
    [1.07, -2.274, 0.145, 0.102, 0.1],
  ],
  Swift: [
    [0.594, 2.002, 0.148, 0.112, -0.09],
    [1.05, -1.989, 0.125, 0.095, 0],
  ],
  Baleno: [[0.692, 1.996, 0.18, 0.141, -0.08]],
  Alto: [
    [0.705, 1.697, 0.15, 0.102, -0.51],
    [0.566, 1.734, 0.46, 0.116, -0.09],
    [0.427, -1.744, 0.49, 0.092, 0],
  ],
  Brezza: [
    [0.88, 1.991, 0.185, 0.146, -0.18],
    [1.16, -1.976, 0.145, 0.095, 0.77],
  ],
  Ertiga: [
    [0.75, 2.203, 0.164, 0.139, -0.13],
    [1.09, -2.191, 0.12, 0.096, 0],
  ],
  Creta: [[1.07, -2.147, 0.16, 0.091, 0.34]],
  Innova: [
    [0.89, 2.381, 0.182, 0.131, -0.12],
    [1.07, -2.38, 0.153, 0.106, 0.13],
  ],
};
const trim = new THREE.MeshStandardMaterial({ color: 0x0c1015, roughness: 0.67, metalness: 0.18 });
function fitInsert(root, [y, z, w, h, slope]) {
  const shape = new THREE.Shape(),
    r = 0.023;
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.046,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 3,
  });
  geo.translate(0, 0, z > 0 ? -0.046 : 0);
  // Continue the horizontal grille ribs across the insert. Rear trim
  // has a narrow raised lip above the plate recess.
  const parts = [geo];
  const rows = z > 0 ? Math.max(3, Math.floor(h / 0.022)) : 1;
  for (let i = 0; i < rows; i++) {
    const dy = z > 0 ? h * ((i + 0.5) / rows - 0.5) : h * 0.28;
    parts.push(
      new THREE.BoxGeometry(w - 0.026, 0.008, 0.009).toNonIndexed().translate(0, dy, Math.sign(z) * 0.006)
    );
  }
  const panel = mergeGeometries(parts);
  panel.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, slope, 0, 0));
  const insert = new THREE.Mesh(panel, trim);
  insert.name = 'body_garnish';
  insert.position.set(0, y, z);
  root.add(insert);
}
// The glass decal and stamped tailgate outlines share supporting faces.
// Follow the panel curvature with a thin unbranded finish over those faces.
function rearStrip(root, width, height, x, y, z, curvature, slope) {
  const geo = new THREE.BoxGeometry(width, height, .012, 32);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, p.getZ(i) + curvature * (x + p.getX(i)) ** 2 + slope * p.getY(i));
  }
  geo.computeVertexNormals();
  const strip = new THREE.Mesh(geo, trim);
  strip.name = 'tailgate_trim';
  strip.position.set(x, y, z);
  root.add(strip);
}
export function debadge(root, id, high = false) {
  if (!Object.hasOwn(slots, id)) return;
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const remove = [];
  const groups = new Map();
  const regions = [...slots[id], ...(lettering[id] ?? [])];
  const horn = horns[id];
  if (horn) {
    const [x, y, z, , r] = horn;
    regions.push([y, z, r, 0.043, 0.047, x]);
  }
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (/(?:^|_)(logo|emblem|badge)(?:\d|\.|_|$)/i.test(mesh.name + '_' + mesh.material.name)) {
      remove.push(mesh);
      return;
    }
    const geo = mesh.geometry;
    const transform = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    geo.boundingBox || geo.computeBoundingBox();
    const bounds = geo.boundingBox.clone().applyMatrix4(transform);
    if (caps.has(id)) {
      for (let obj = mesh; obj !== root; obj = obj.parent) {
        const name = obj.name.match(/^wheel\d+/)?.[0];
        if (!name) continue;
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push({ mesh, bounds, transform });
        return;
      }
    }
    const boxes = regions.filter(
      ([y, z, w, h, d, x = 0]) =>
        bounds.max.x >= x - w &&
        bounds.min.x <= x + w &&
        bounds.min.y <= y + h &&
        bounds.max.y >= y - h &&
        bounds.min.z <= z + d &&
        bounds.max.z >= z - d
    );
    if (!boxes.length || !geo.index) return;
    const pos = geo.attributes.position;
    const inside = new Uint8Array(pos.count);
    let count = 0;
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(transform);
      for (const [y, z, w, h, d, x = 0] of boxes) {
        if (Math.abs(point.x - x) <= w && Math.abs(point.y - y) <= h && Math.abs(point.z - z) <= d) {
          inside[i] = 1;
          count++;
          break;
        }
      }
    }
    if (!count) return;
    const idx = geo.index.array,
      n = idx.length;
    const nearby = [];
    for (let i = 0; i < n; i += 3) {
      const a = idx[i],
        b = idx[i + 1],
        c = idx[i + 2];
      if (inside[a] || inside[b] || inside[c]) nearby.push(a, b, c);
    }
    // Flood from the boundary, retaining every connected supporting face.
    let changed;
    do {
      changed = false;
      for (let i = 0; i < nearby.length; i += 3) {
        const a = nearby[i],
          b = nearby[i + 1],
          c = nearby[i + 2];
        const sum = inside[a] + inside[b] + inside[c];
        if (sum > 0 && sum < 3) {
          inside[a] = inside[b] = inside[c] = 0;
          changed = true;
        }
      }
    } while (changed);
    if (!inside.includes(1)) return;
    const kept = [];
    for (let i = 0; i < n; i++) {
      const v = idx[i];
      if (!inside[v]) kept.push(v);
    }
    if (!kept.length) remove.push(mesh);
    else {
      const copy = new THREE.BufferGeometry();
      for (const [key, attr] of Object.entries(geo.attributes)) copy.setAttribute(key, attr);
      copy.setIndex(kept);
      mesh.geometry = copy;
    }
  });
  for (const mesh of remove) mesh.removeFromParent();
  fitHubs(root, groups);
  if (horn && (high || ['Baleno', 'Brezza', 'Innova', 'Swift'].includes(id))) {
    const [x, y, z, slope, r] = horn;
    const pad = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14), hornFinish);
    pad.name = 'int_horn_pad';
    pad.scale.set(r, r, 0.014);
    pad.rotation.x = Math.atan(slope);
    pad.position.set(x, y, z - 0.004);
    root.add(pad);
  }
  if (id === 'Baleno') rearStrip(root, .145, .033, -.515, 1.085, -1.887, .21, 1.13);
  if (id === 'Scorpio') rearStrip(root, 1.29, .067, 0, 1.135, -2.266, .22, .16);
  for (const dimensions of inserts[id] ?? []) fitInsert(root, dimensions);
}
