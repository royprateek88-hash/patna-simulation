import * as T from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// Original commuter model in metres. Splendor+ dimensions (Hero, Sep 2023
// owner's manual p.9). Origin between axles, positive Z toward the headlight.
export function commuterBike(rider) {
  const root = new T.Group();
  root.name = 'veh_SplendorPlus';
  const batches = new Map();
  const finish = (color, metalness, roughness) => {
    const m = new T.MeshStandardMaterial({ color, metalness, roughness });
    m.userData.real = true;
    return m;
  };
  const black = finish(0x151823, 0.42, 0.24),
    tyre = finish(0x181719, 0, 0.82);
  const seat = finish(0x272326, 0, 0.7),
    steel = finish(0xb0b1ae, 0.78, 0.24);
  const alloy = finish(0x737578, 0.57, 0.38),
    red = finish(0xcd2338, 0.25, 0.3);
  const pearl = finish(0xe6ded3, 0.3, 0.23),
    amber = finish(0xff8b1e, 0.1, 0.26);
  let part = 'body';
  const add = (g, m) => {
    if (!batches.has(part)) batches.set(part, new Map());
    const group = batches.get(part);
    if (!group.has(m)) group.set(m, []);
    g.deleteAttribute('uv');
    group.get(m).push(g.index ? g.toNonIndexed() : g);
  };
  const box = (x, y, z, w, h, l, m, angle = 0) =>
    add(new T.BoxGeometry(w, h, l).rotateX(angle).translate(x, y, z), m);
  const tube = (a, b, r, m, n = 10) => {
    const start = new T.Vector3(...a),
      dir = new T.Vector3(...b).sub(start);
    const g = new T.CylinderGeometry(r, r, dir.length(), n);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()));
    add(g.translate(...start.lerp(new T.Vector3(...b), 0.5).toArray()), m);
  };
  // Rounded rectangular sections along the spine, including the tank's knee recess.
  function shell(sections, m) {
    const pos = [],
      idx = [];
    const curve = (x) => Math.sign(x) * Math.pow(Math.abs(x), 0.56);
    sections.forEach(([z, y, w, h], j) => {
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10;
        pos.push(w * curve(Math.cos(a)), y + h * curve(Math.sin(a)), z);
        const k = j * 20 + i,
          b = j * 20 + ((i + 1) % 20);
        if (j) idx.push(k - 20, b - 20, k, k, b - 20, b);
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, m);
  }
  for (const z of [-0.618, 0.618]) {
    part = z > 0 ? 'wheel0' : 'wheel1';
    const ring = (r, w, m) => add(new T.TorusGeometry(r, w, 8, 36).rotateY(Math.PI / 2).translate(0, 0.301, z), m);
    ring(0.261, 0.04, tyre);
    ring(0.224, 0.017, black);
    ring(0.206, 0.006, steel);
    tube([-0.054, 0.301, z], [0.054, 0.301, z], 0.075, alloy, 20);
    for (let k = 0; k < 5; k++) {
      const a = (k * 2 * Math.PI) / 5;
      for (const d of [-1, 1])
        tube(
          [0, 0.301 + 0.06 * Math.sin(a), z + 0.06 * Math.cos(a)],
          [0, 0.301 + 0.222 * Math.sin(a + d * 0.22), z + 0.222 * Math.cos(a + d * 0.22)],
          0.011,
          black,
          6,
        );
    }
    part = z > 0 ? 'bars' : 'body';
    const arch = new T.TorusGeometry(0.335, 0.061, 8, 30, 2.26)
      .scale(1, 0.999, 1.1)
      .rotateZ(0.44)
      .rotateY(Math.PI / 2);
    // Flatten the mudguard radially while keeping its full width.
    const p = arch.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getY(i), p.getZ(i)),
        k = (0.335 + 0.19 * (r - 0.335)) / r;
      p.setXYZ(i, p.getX(i), p.getY(i) * k, p.getZ(i) * k);
    }
    arch.computeVertexNormals();
    add(arch.translate(0, 0.301, z), black);
  }
  shell(
    [
      [-0.865, 0.713, 0, 0],
      [-0.84, 0.731, 0.115, 0.048],
      [-0.73, 0.746, 0.153, 0.067],
      [-0.46, 0.735, 0.16, 0.067],
      [-0.22, 0.72, 0.148, 0.065],
      [-0.05, 0.733, 0.118, 0.061],
      [0.015, 0.77, 0, 0],
    ],
    seat,
  );
  shell(
    [
      [-0.095, 0.754, 0, 0],
      [-0.035, 0.765, 0.122, 0.074],
      [0.085, 0.784, 0.161, 0.111],
      [0.21, 0.81, 0.173, 0.113],
      [0.322, 0.82, 0.135, 0.087],
      [0.376, 0.827, 0, 0],
    ],
    black,
  );
  shell(
    [
      [-0.83, 0.645, 0, 0],
      [-0.75, 0.66, 0.128, 0.052],
      [-0.42, 0.626, 0.149, 0.063],
      [-0.28, 0.581, 0.148, 0.115],
      [-0.089, 0.603, 0.116, 0.096],
      [-0.04, 0.65, 0, 0],
    ],
    black,
  );
  tube([0, 0.916, 0.187], [0, 0.929, 0.187], 0.042, steel, 18);
  for (const s of [-1, 1]) {
    const rod = (x, y, z, X, Y, Z, r, m) => tube([s * x, y, z], [s * X, Y, Z], r, m);
    part = 'bars';
    rod(0.077, 0.301, 0.618, 0.077, 0.633, 0.492, 0.032, alloy);
    rod(0.077, 0.63, 0.492, 0.077, 0.918, 0.39, 0.021, steel);
    part = 'body';
    rod(0.082, 0.3, -0.618, 0.082, 0.35, -0.04, 0.03, black);
    rod(0.11, 0.3, -0.583, 0.116, 0.663, -0.495, 0.025, steel);
    for (let i = 0; i < 10; i++)
      rod(0.114, 0.38 + i * 0.021, -0.564 + i * 0.005, 0.114, 0.39 + i * 0.021, -0.562 + i * 0.005, 0.037, alloy);
    rod(0.09, 0.304, -0.03, 0.25, 0.304, -0.03, 0.022, tyre);
    rod(0.085, 0.31, 0.03, 0.088, 0.75, 0.319, 0.023, black);
    rod(0.12, 0.721, -0.55, 0.12, 0.804, -0.828, 0.014, steel);
    rod(0.12, 0.804, -0.828, 0.12, 0.804, -0.993, 0.014, steel);
    rod(0.12, 0.635, -0.74, 0.12, 0.8, -0.963, 0.011, steel);
    rod(0.09, 0.33, 0.11, 0.21, 0.34, 0.34, 0.014, steel);
    rod(0.21, 0.34, 0.34, 0.208, 0.584, 0.265, 0.014, steel);
    rod(0.208, 0.584, 0.265, 0.095, 0.613, 0.265, 0.014, steel);
    // Painted silver and red sweeps follow the changing width of the tank.
    for (const [dy, m, r] of [
      [0, pearl, 0.012],
      [-0.025, red, 0.008],
    ]) {
      rod(0.125, 0.777 + dy, -0.03, 0.165, 0.81 + dy, 0.085, r, m);
      rod(0.165, 0.81 + dy, 0.085, 0.176, 0.844 + dy, 0.21, r, m);
      rod(0.176, 0.844 + dy, 0.21, 0.144, 0.836 + dy, 0.31, r, m);
      rod(0.133, 0.667 + dy, -0.752, 0.15, 0.636 + dy, -0.42, r, m);
      rod(0.15, 0.636 + dy, -0.42, 0.151, 0.568 + dy, -0.24, r, m);
    }
    box(s * 0.158, 0.68, -0.817, 0.057, 0.052, 0.075, amber);
    part = 'bars';
    box(s * 0.17, 0.879, 0.52, 0.058, 0.054, 0.076, amber);
    part = 'body';
  }
  for (let i = 0; i < 4; i++)
    tube([-0.12, 0.804, -0.99 + i * 0.05], [0.12, 0.804, -0.99 + i * 0.05], 0.009, steel);
  tube([-0.127, 0.374, 0.058], [0.127, 0.374, 0.058], 0.127, alloy, 24);
  tube([-0.134, 0.374, 0.058], [0.134, 0.374, 0.058], 0.077, steel, 20);
  for (let i = 0; i < 9; i++) box(0, 0.448 + i * 0.021, 0.149 + i * 0.007, 0.212, 0.014, 0.16, alloy, -0.25);
  tube([-0.105, 0.486, 0.2], [-0.152, 0.234, 0.198], 0.022, steel);
  tube([-0.152, 0.234, 0.198], [-0.177, 0.246, -0.27], 0.025, steel);
  tube([-0.177, 0.246, -0.27], [-0.18, 0.283, -0.846], 0.06, steel, 16);
  tube([-0.18, 0.283, -0.84], [-0.18, 0.283, -0.861], 0.036, tyre);
  box(0, 0.655, -0.836, 0.212, 0.08, 0.074, red);
  box(0, 0.514, -0.899, 0.141, 0.31, 0.036, tyre, 0.22);
  box(0, 0.559, -0.922, 0.19, 0.102, 0.012, pearl, 0.22);
  part = 'tail';
  box(0, 0.656, -0.88, 0.18, 0.065, 0.022, red);
  part = 'bars';
  box(0, 0.925, 0.441, 0.288, 0.215, 0.184, black, -0.17);
  box(0, 0.934, 0.539, 0.241, 0.157, 0.026, steel, -0.17);
  box(0, 0.801, 0.532, 0.224, 0.052, 0.017, pearl);
  for (const s of [-1, 1]) {
    tube([0, 0.947, 0.36], [s * 0.22, 1.04, 0.232], 0.014, steel);
    tube([s * 0.216, 1.04, 0.232], [s * 0.36, 1.04, 0.232], 0.019, tyre);
    tube([s * 0.19, 1.04, 0.257], [s * 0.337, 1.046, 0.305], 0.006, steel);
    tube([s * 0.209, 1.04, 0.263], [s * 0.302, 1.211, 0.309], 0.007, steel);
    for (const [z, m] of [
      [0.31, black],
      [0.294, steel],
    ])
      add(new T.SphereGeometry(1, 12, 8).scale(0.076, 0.051, 0.017).translate(s * 0.303, 1.22, z), m);
    tube([s * 0.061, 1, 0.346], [s * 0.061, 1.054, 0.317], 0.057, black, 16);
  }
  part = 'head';
  box(0, 0.934, 0.555, 0.215, 0.129, 0.017, pearl, -0.17);
  const pivot = new T.Group();
  pivot.name = 'commuter_fork';
  pivot.position.set(0, 0, 0.385);
  root.add(pivot);
  for (const [name, materials] of batches)
    for (const [m, gs] of materials) {
      const mesh = new T.Mesh(mergeGeometries(gs), m);
      mesh.name = name;
      if (name === 'bars' || name === 'head') {
        mesh.position.z = -0.385;
        pivot.add(mesh);
      } else root.add(mesh);
    }
  // A small, two-line Bihar registration on the rear mudguard.
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#efece1';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#191a20';
  ctx.textAlign = 'center';
  ctx.font = 'bold 58px Arial';
  ctx.fillText('BR 01', 128, 58);
  ctx.fillText('PX 4726', 128, 116);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const plate = new T.Mesh(new T.PlaneGeometry(0.19, 0.1), new T.MeshStandardMaterial({ map, roughness: 0.44 }));
  plate.position.set(0, 0.561, -0.93);
  plate.rotation.set(0.22, Math.PI, 0);
  root.add(plate);
  for (const { geo, mat } of rider) {
    const mesh = new T.Mesh(geo, mat);
    mesh.name = 'rider';
    mesh.position.set(0, 0.872, -0.17);
    root.add(mesh);
  }
  return root;
}
