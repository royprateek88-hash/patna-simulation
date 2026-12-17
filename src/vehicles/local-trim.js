import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// One atlas and one merged trim mesh per body, shared by the traffic batch,
// the close-up vehicle and the drivable version. Coordinates are in metres.
const kits = new Map();
let finish;
function material() {
  if (finish) return finish;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ['#14181b', '#a4a9a7', '#f5b821', '#126338', '#bb2824', '#1b4868', '#e6e7df', '#7d4a2f'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(i * 128, 0, 128, 128);
  });
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [i, line] of ['पटना जंक्शन • कुर्जी मोड़', 'गांधी मैदान • दानापुर', 'CNG     •     पटना'].entries()) {
    const y = 128 + i * 128;
    ctx.fillStyle = i === 2 ? '#075938' : '#11272e';
    ctx.fillRect(0, y, 1024, 128);
    ctx.strokeStyle = i === 2 ? 'white' : '#ffcb38';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, y + 6, 1012, 116);
    ctx.fillStyle = '#fff6ce';
    ctx.font = 'bold 86px "Kohinoor Devanagari","Noto Sans Devanagari",sans-serif';
    ctx.fillText(line, 512, y + 72, 960);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return (finish = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.47,
    metalness: 0.18,
    side: THREE.DoubleSide,
  }));
}
export function localTrim(id) {
  if (kits.has(id)) return kits.get(id).clone();
  const parts = [];
  function add(g, color, x, y, z, rx = 0, ry = 0, rz = 0) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      if (color < 8) uv.setXY(i, (color + 0.5) / 8, 0.875);
      else uv.setXY(i, 0.003 + 0.994 * uv.getX(i), 0.25 * (10 - color) + 0.003 + 0.244 * uv.getY(i));
    }
    g.rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z);
    parts.push(g.index ? g.toNonIndexed() : g);
  }
  const box = (w, h, l, ...args) => add(new THREE.BoxGeometry(w, h, l), ...args);
  const board = (w, h, ...args) => add(new THREE.PlaneGeometry(w, h), ...args);
  function rod(a, b, r, c) {
    const p = new THREE.Vector3(...a),
      q = new THREE.Vector3(...b),
      d = q.clone().sub(p),
      center = p.lerp(q, 0.5);
    const tube = new THREE.CylinderGeometry(r, r, d.length(), 8);
    tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    add(tube, c, center.x, center.y, center.z);
  }
  if (id === 'Bolero') {
    // Roof rails, rain channels, twin wipers and treaded running boards.
    for (const side of [-1, 1]) {
      const x = side * 0.585;
      for (const z of [-1.37, -0.52, 0.27]) box(0.066, 0.109, 0.114, 0, x, 1.71, z);
      rod([x, 1.757, -1.4], [x, 1.757, 0.3], 0.023, 1);
      box(0.03, 0.021, 1.96, 0, side * 0.712, 1.605, -0.57);
      box(0.15, 0.044, 1.6, 0, side * 0.848, 0.333, -0.045);
      for (let n = -1; n <= 1; n++) box(0.013, 0.006, 1.55, 1, side * (0.852 + n * 0.037), 0.358, -0.045);
      for (const z of [-0.56, 0.56]) box(0.18, 0.04, 0.071, 0, side * 0.786, 0.298, z);
      const pivot = side * 0.34;
      rod([pivot, 1.149, 0.896], [pivot - 0.126, 1.205, 0.846], 0.009, 0);
      rod([pivot - 0.315, 1.193, 0.857], [pivot + 0.134, 1.22, 0.843], 0.011, 0);
    }
  } else {
    const ev = id === 'Erick',
      w = ev ? 0.516 : 0.635,
      top = ev ? 1.758 : 1.587;
    const lampY = ev ? 1 : 0.86;
    const lampZ = ev ? 1.3 : 1.37;
    const radius = ev ? 0.069 : 0.08;
    // Recessed headlamp pod and supports for the stock indicator lenses.
    add(
      new THREE.CylinderGeometry(radius + 0.012, radius + 0.048, 0.272, 24),
      0,
      0,
      lampY,
      lampZ - 0.15,
      Math.PI / 2
    );
    add(new THREE.TorusGeometry(radius, 0.009, 6, 32), 1, 0, lampY, lampZ + 0.007);
    for (const s of [-1, 1]) {
      const ix = s * (ev ? 0.2 : 0.27),
        iy = ev ? 0.88 : 1.1,
        iz = ev ? 1.24 : 1.27;
      rod([ix, iy, iz - 0.225], [ix, iy, iz - 0.013], 0.033, 0);
      add(new THREE.TorusGeometry(0.032, 0.005, 5, 16), 1, ix, iy, iz);
      rod([s * 0.295, 0.47, 1.018], [s * 0.295, 0.47, 1.32], 0.018, 0);
      rod([s * 0.295, 0.39, 1.32], [s * 0.295, 0.61, 1.32], 0.017, 1);
      rod([s * 0.295, 0.61, 1.32], [s * 0.295, 0.61, 1.017], 0.017, 1);
      rod([s * 0.29, 0.61, 1.32], [s * 0.19, 0.61, 1.32], 0.017, 1);
      for (let n = 0; n < 4; n++) box(0.079, 0.013, 0.105, 0, s * 0.19, 0.716 + n * 0.042, ev ? 1.17 : 1.19);
    }
    rod([-0.295, 0.414, 1.32], [0.295, 0.414, 1.32], 0.019, 1);
    rod([-0.295, 0.39, 1.32], [0.295, 0.39, 1.32], 0.014, 0);
    const nose = ev ? 1.096 : 1.087;
    box(0.88, 0.159, 0.047, 0, 0, top - 0.04, nose);
    board(0.865, 0.139, ev ? 9 : 8, 0, top - 0.04, nose + 0.025);
    box(0.64, 0.024, 0.033, 0, 0, 1.126, 1.122);
    rod([-0.23, 1.14, 1.134], [0.074, 1.273, 1.105], 0.008, 0);
    rod([-0.117, 1.26, 1.11], [0.245, 1.285, 1.105], 0.01, 0);
    for (const s of [-1, 1]) {
      const x = s * w;
      rod([s * 0.315, 1.12, 1.121], [s * 0.315, top, 1.018], 0.017, 0);
      rod([s * 0.33, 1.12, 1.115], [x, top, 1.01], 0.016, 1);
      rod([x, top - 0.04, -1.13], [x, top - 0.04, 1.035], 0.019, 0);
      if (!ev) rod([x, 0.42, 0.945], [x, top - 0.04, 0.945], 0.016, 0);
      rod([x, 0.41, -0.146], [x, top, -0.146], 0.019, 1);
      rod([x, 1.015, -0.146], [x, top - 0.08, -0.146], 0.023, 0);
      rod([x, top, -0.34], [x, top - 0.18, -0.146], 0.014, 1);
      rod([x * 0.83, top - 0.027, -0.6], [x * 0.83, top - 0.027, 0.68], 0.017, 1);
      for (const z of [-0.56, 0.64]) rod([x, top - 0.04, z], [x * 0.83, top - 0.027, z], 0.014, 1);
      for (const z of [-0.36, 0.27]) {
        rod([x * 0.83, top - 0.027, z], [x * 0.83, top - 0.115, z], 0.009, 0);
        add(new THREE.TorusGeometry(0.048, 0.009, 5, 14), 2, x * 0.83, top - 0.154, z, 0, Math.PI / 2);
      }
      for (const z of [-0.44, 0.31]) box(0.19, 0.028, 0.042, 0, s * (w - 0.045), 0.31, z);
      box(0.118, 0.042, 0.84, 0, s * w, 0.333, -0.004);
      for (let i = -4; i <= 4; i++) box(0.107, 0.006, 0.011, 1, s * w, 0.357, i * 0.083);
      if (ev) {
        rod([s * 0.41, 0.73, -0.47], [s * 0.41, 1.155, -0.47], 0.019, 0);
        rod([s * 0.41, 0.73, -0.72], [s * 0.41, 1.155, -0.72], 0.019, 0);
        box(0.035, 0.053, 0.36, 0, s * 0.41, 0.82, -0.575);
        const rear = -1.13;
        rod([x, 0.48, rear], [x, top, rear], 0.023, 1);
        rod([x, 0.78, rear], [x, 0.78, -0.146], 0.019, 1);
        rod([x, 0.88, rear], [x, 0.88, -0.146], 0.011, 1);
        rod([x, 1.05, -0.8], [x, 1.05, -0.12], 0.018, 0);
        rod([x, 1.05, -0.795], [x, 0.75, -0.795], 0.018, 1);
        rod([s * 0.415, 0.42, -0.3], [s * 0.415, 1.09, -0.3], 0.019, 0);
        rod([s * 0.19, 0.39, 0.41], [s * 0.17, 0.707, 0.41], 0.022, 0);
        box(0.119, 0.21, 0.043, 0, s * 0.39, 0.608, -1.257);
        box(0.095, 0.108, 0.019, 4, s * 0.39, 0.579, -1.285);
        box(0.095, 0.041, 0.019, 2, s * 0.39, 0.665, -1.285);
        box(0.03, 0.054, 2.22, 5, s * 0.535, 1.799, -0.045);
        box(0.03, 0.029, 1.041, 2, s * 0.521, 0.558, -0.66);
      } else {
        box(0.031, 0.026, 1.115, 0, s * 0.674, 0.942, -0.712);
        box(0.026, 0.017, 1.02, 2, s * 0.676, 0.879, -0.72);
        box(0.022, 0.017, 1.02, 6, s * 0.678, 0.844, -0.72);
        box(0.037, 0.62, 0.038, 0, s * 0.661, 1.258, -0.17);
        box(0.073, 0.033, 1.16, 0, s * 0.63, 0.99, 0.423);
        box(0.035, 0.16, 0.35, 3, s * 0.674, 1.157, -0.65);
        board(0.353, 0.146, 10, s * 0.693, 1.157, -0.65, 0, (s * Math.PI) / 2);
        box(0.067, 0.242, 0.052, 0, s * 0.538, 0.666, -1.301);
        box(0.059, 0.145, 0.02, 4, s * 0.538, 0.631, -1.335);
        box(0.059, 0.048, 0.02, 2, s * 0.538, 0.743, -1.335);
        rod([s * 0.17, 0.4, 0.405], [s * 0.17, 0.635, 0.405], 0.026, 0);
      }
    }
    if (ev) {
      for (const y of [1.175, 1.31, 1.445, 1.58]) rod([-0.51, y, -1.131], [0.51, y, -1.131], 0.011, 1);
      box(0.92, 0.291, 0.077, 0, 0, 1.009, -1.143);
      box(0.92, 0.136, 0.065, 5, 0, 1.657, -1.139);
      board(0.899, 0.125, 9, 0, 1.657, -1.174, 0, Math.PI);
      box(0.39, 0.078, 0.11, 0, 0, 0.681, 0.41);
    } else {
      box(1.28, 0.04, 0.034, 0, 0, 0.936, -1.294);
      box(1.21, 0.022, 0.025, 2, 0, 0.834, -1.31);
      board(0.848, 0.121, 8, 0, 1.512, -1.299, 0, Math.PI);
      box(0.41, 0.105, 0.15, 0, 0, 0.593, 0.408);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), material());
  mesh.name = 'local_trim';
  kits.set(id, mesh);
  return mesh.clone();
}

// Close-up wheels rotate about local X. Both faces are exposed on the
// single front fork, so keep the two pressed rims on a shared spin pivot.
const wheelKits = new Map();
export function rickshawRim(id) {
  if (wheelKits.has(id)) return wheelKits.get(id).clone();
  const radius = id === 'Auto' ? 0.13 : 0.16;
  const depth = id === 'Auto' ? 0.044 : 0.04;
  const parts = [];
  function surface(g, x, y, z, color) {
    g.rotateY(Math.PI / 2).translate(x, y, z);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (color + 0.5) / 8, 0.875);
    parts.push(g);
  }
  for (const side of [-1, 1]) {
    const x = side * (depth + 0.002);
    surface(new THREE.TorusGeometry(radius * 0.92, 0.006, 5, 24), x, 0, 0, 1);
    surface(new THREE.TorusGeometry(radius * 0.53, 0.003, 4, 24), x, 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4,
        y = Math.sin(angle),
        z = Math.cos(angle);
      surface(new THREE.CircleGeometry(radius * 0.098, 10), x, radius * 0.73 * y, radius * 0.73 * z, 0);
      if (i % 2 === 0)
        surface(
          new THREE.CylinderGeometry(0.009, 0.009, 0.014, 6).rotateX(Math.PI / 2),
          x,
          radius * 0.43 * y,
          radius * 0.43 * z,
          1
        );
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), material());
  mesh.name = 'pressed_steel_rim';
  wheelKits.set(id, mesh);
  return mesh.clone();
}
