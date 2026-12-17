import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// Emblems often share one primitive with the chrome grille or painted hatch.
// Only drop complete islands inside a measured box. Cutting by triangle
// centre would also punch holes through the surrounding sheet metal.
// [height, signed depth, half width, half height, depth tolerance]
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
export function debadge(root, id) {
  if (!Object.hasOwn(slots, id)) return;
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const remove = [];
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (/(?:^|_)(logo|emblem|badge)(?:\.|_|$)/i.test(mesh.name + '_' + mesh.material.name)) {
      remove.push(mesh);
      return;
    }
    const geo = mesh.geometry;
    const transform = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    geo.boundingBox || geo.computeBoundingBox();
    const bounds = geo.boundingBox.clone().applyMatrix4(transform);
    const boxes = slots[id].filter(
      ([y, z, w, h, d]) =>
        bounds.max.x >= -w &&
        bounds.min.x <= w &&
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
      for (const [y, z, w, h, d] of boxes) {
        if (Math.abs(point.x) <= w && Math.abs(point.y - y) <= h && Math.abs(point.z - z) <= d) {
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
  for (const dimensions of inserts[id] ?? []) fitInsert(root, dimensions);
}
