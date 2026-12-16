import { bikes } from './bike-specs.js';
import * as T from 'three';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';

// Original commuter model in metres. Splendor+ dimensions (Hero, Sep 2023
// owner's manual p.9). Origin between axles, positive Z toward the headlight.
export function commuterBike(rider, id, far = false, kitOnly = false) {
  const root = new T.Group();
  root.name = 'veh_' + id;
  const fit = bikes[id],
    classic = id === 'Classic350',
    sport = id === 'Pulsar150';
  const axle = fit.base / 2,
    fork = axle - 0.233;
  const frontR = classic ? 0.331 : sport ? 0.297 : 0.301;
  const rearR = classic ? 0.325 : sport ? 0.312 : 0.301;
  const tailY = sport ? 0.807 : classic ? 0.688 : 0.655;
  const tailZ = classic ? -0.934 : -0.853;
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
    if (!m.map) g.deleteAttribute('uv');
    group.get(m).push(g.index ? g.toNonIndexed() : g);
  };
  const box = (x, y, z, w, h, l, m, angle = 0) =>
    add(new T.BoxGeometry(w, h, l).rotateX(angle).translate(x, y, z), m);
  const tube = (a, b, r, m, n = 10) => {
    const start = new T.Vector3(...a),
      dir = new T.Vector3(...b).sub(start);
    if (far && r < 0.007) return;
    const g = new T.CylinderGeometry(r, r, dir.length(), far ? 5 : n, 1, far);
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
    if (m.map) {
      const flat = g.toNonIndexed(),
        p = flat.attributes.position,
        uv = [];
      for (let i = 0; i < p.count; i += 3) {
        const left = p.getX(i) + p.getX(i + 1) + p.getX(i + 2) > 0;
        for (let j = i; j < i + 3; j++) {
          const u = (p.getZ(j) + 0.107) / (fork + 0.107);
          uv.push(left ? 1 - u : u, (p.getY(j) - 0.636) / (classic || sport ? 0.397 : 0.324));
        }
      }
      flat.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      add(flat, m);
    } else add(g, m);
  }
  const lacquer = finish(classic ? 0x633024 : sport ? 0x183b86 : 0x121720, 0.48, 0.2);
  const chrome = finish(0xe6e7ea, 0.88, 0.14);
  const pipe = (points, r, m, n = 12) =>
    add(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
        far ? 3 : n,
        r,
        far ? 4 : 6,
        false,
      ),
      m,
    );
  const oval = (x, y, z, w, h, d, m) =>
    add(new T.SphereGeometry(1, far ? 8 : 20, far ? 5 : 12).scale(w, h, d).translate(x, y, z), m);
  if (!kitOnly) {
    for (const z of [-axle, axle]) {
      const front = z > 0,
        radius = front ? frontR : rearR;
      const width = classic || sport ? (front ? 0.048 : 0.06) : 0.039;
      part = front ? 'wheel0' : 'wheel1';
      const ring = (r, w, m, x = 0, depth = w) =>
        add(
          new T.TorusGeometry(r, w, far ? 5 : 8, far ? 20 : 48)
            .scale(1, 1, depth / w)
            .rotateY(Math.PI / 2)
            .translate(x, radius, z),
          m,
        );
      ring(radius - width, width, tyre);
      if (!far) {
        // Fine diagonal grooves follow the tyre shoulder, spinning with the rubber.
        const tread = finish(0x0b0b0c, 0.04, 0.93);
        for (let k = 0; k < 42; k++)
          for (const sign of [-1, 1]) {
            const a = (k * Math.PI) / 21 + sign * 0.025;
            const point = (angle, side) => [
              sign * width * Math.sin(side),
              radius + (radius - width + width * Math.cos(side)) * Math.sin(angle),
              z + (radius - width + width * Math.cos(side)) * Math.cos(angle),
            ];
            tube(point(a, 0.12), point(a + 0.038, 0.52), 0.0017, tread, 4);
            tube(point(a + 0.038, 0.52), point(a + 0.068, 0.88), 0.0017, tread, 4);
          }
      }
      const rim = radius - width * 1.64;
      ring(rim, 0.011, classic ? chrome : black, 0, width * 0.94);
      for (const side of [-1, 1]) {
        if (far) continue;
        ring(rim + 0.006, 0.003, classic ? steel : sport ? lacquer : alloy, side * width * 0.87);
        ring(radius - width * 0.73, 0.002, tyre, side * width * 0.95);
      }
      tube([-0.058, radius, z], [0.058, radius, z], classic || sport ? 0.052 : 0.076, alloy, 24);
      const count = classic ? (far ? 12 : 36) : sport ? 6 : 5;
      for (let k = 0; k < count; k++) {
        const a = (k * 2 * Math.PI) / count,
          sign = k % 2 ? 1 : -1;
        const spoke = (off, r, ang) => [off, radius + r * Math.sin(ang), z + r * Math.cos(ang)];
        if (classic)
          tube(spoke(sign * 0.037, 0.044, a), spoke(0, rim, a + sign * 0.32), far ? 0.008 : 0.0023, chrome, 4);
        else
          for (const d of [-1, 1])
            tube(spoke(0, 0.04, a), spoke(0, rim, a + d * (sport ? 0.115 : 0.22)), sport ? 0.013 : 0.011, black, 6);
      }
      if (!far && (classic || sport)) {
        const r = front ? (sport ? 0.14 : 0.15) : 0.12;
        for (const side of front ? [-1] : [1]) {
          const x = side * 0.056;
          ring(r - 0.017, 0.017, steel, x, 0.004);
          for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            tube(
              [x, radius, z],
              [x, radius + (r - 0.02) * Math.sin(a), z + (r - 0.02) * Math.cos(a)],
              0.009,
              alloy,
              5,
            );
          }
          for (let i = 0; i < 24; i++) {
            const a = (i * Math.PI) / 12;
            tube(
              [x - 0.005, radius + (r - 0.016) * Math.sin(a), z + (r - 0.016) * Math.cos(a)],
              [x + 0.005, radius + (r - 0.016) * Math.sin(a), z + (r - 0.016) * Math.cos(a)],
              0.004,
              black,
              5,
            );
          }
        }
      }
      part = front ? 'bars' : 'body';
      const arch = new T.TorusGeometry(
        radius + 0.034,
        width + 0.019,
        far ? 4 : 8,
        far ? 12 : 32,
        classic ? 2.72 : sport ? 1.98 : 2.26,
      )
        .scale(1, 0.999, 1.1)
        .rotateZ(0.44)
        .rotateY(Math.PI / 2);
      // Flatten the mudguard radially while keeping its full width.
      const p = arch.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getY(i), p.getZ(i)),
          k = (radius + 0.034 + 0.19 * (r - radius - 0.034)) / r;
        p.setXYZ(i, p.getX(i), p.getY(i) * k, p.getZ(i) * k);
      }
      arch.computeVertexNormals();
      add(arch.translate(0, radius, z), classic || sport ? lacquer : black);
    }
    const lift = fit.hip - 0.872;
    if (classic) {
      oval(0, 0.75, -0.2, 0.173, 0.056, 0.225, seat);
      oval(0, 0.784, -0.54, 0.15, 0.065, 0.192, seat);
      for (const sign of [-1, 1])
        pipe(
          [
            [0.14 * sign, 0.709, -0.34],
            [0.153 * sign, 0.709, -0.67],
            [0.12 * sign, 0.863, -0.75],
            [0, 0.867, -0.763],
          ],
          0.012,
          chrome,
        );
    } else {
      shell(
        [
          [-0.865, sport ? 0.891 : 0.713, 0, 0],
          [-0.84, sport ? 0.893 : 0.731, 0.115, 0.048],
          [-0.73, sport ? 0.887 : 0.746, 0.153, 0.067],
          [-0.46, sport ? 0.81 : 0.735, 0.16, 0.067],
          [-0.22, 0.72 + lift, 0.148, 0.065],
          [-0.05, 0.733 + lift, 0.118, 0.061],
          [0.015, 0.77 + lift, 0, 0],
        ],
        seat,
      );
      for (const sign of [-1, 1])
        pipe(
          [
            [0.117 * sign, sport ? 0.89 : 0.737, -0.84],
            [0.154 * sign, sport ? 0.88 : 0.752, -0.73],
            [0.161 * sign, sport ? 0.807 : 0.74, -0.46],
            [0.147 * sign, 0.73 + lift, -0.22],
            [0.118 * sign, 0.744 + lift, -0.05],
          ],
          0.003,
          alloy,
        );
    }
  }
  part = 'tankKit';
  // Project the livery onto the curved tank, with upright lettering on both faces.
  const paint = document.createElement('canvas');
  paint.width = far ? 256 : 1024;
  paint.height = far ? 128 : 512;
  const c = paint.getContext('2d');
  if (far) c.scale(0.25, 0.25);
  c.fillStyle = classic ? '#752d21' : sport ? '#123687' : '#121520';
  c.fillRect(0, 0, 1024, 512);
  if (classic) {
    c.strokeStyle = '#e4bb70';
    for (const d of [0, 13]) {
      c.lineWidth = d ? 3 : 7;
      c.beginPath();
      c.ellipse(543, 262, 375 - d, 159 - d, -0.09, 0, Math.PI * 2);
      c.stroke();
    }
  } else {
    for (const [k, color] of [
      [0, '#f0eeee'],
      [21, sport ? '#44aaff' : '#c02834'],
      [55, '#adb3ba'],
    ]) {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, 400 + k);
      c.bezierCurveTo(440, 365 + k, 625, 164 + k, 1024, 325 + k);
      c.bezierCurveTo(650, 200 + k, 406, 418 + k, 0, 412 + k);
      c.fill();
    }
  }
  c.textAlign = 'center';
  c.fillStyle = classic ? '#ffdf9e' : '#f5f7fb';
  c.shadowBlur = 6;
  c.shadowColor = 'black';
  c.shadowOffsetY = 4;
  c.font = classic ? '900 65px Georgia' : 'italic 900 78px Arial';
  c.fillText(classic ? 'ROYAL ENFIELD' : sport ? 'Pulsar' : 'Hero', 565, classic ? 282 : 234);
  const tank = finish(0xffffff, 0.34, 0.21);
  tank.map = new T.CanvasTexture(paint);
  tank.map.colorSpace = T.SRGBColorSpace;
  tank.map.anisotropy = 4;
  const end = fork - 0.004;
  const sections = classic
    ? [
        [-0.106, 0.778, 0, 0],
        [-0.02, 0.796, 0.133, 0.095],
        [0.13, 0.827, 0.189, 0.135],
        [0.27, 0.837, 0.187, 0.148],
        [0.388, 0.835, 0.126, 0.11],
        [end, 0.83, 0, 0],
      ]
    : sport
      ? [
          [-0.115, 0.775, 0, 0],
          [-0.024, 0.791, 0.125, 0.076],
          [0.076, 0.819, 0.172, 0.129],
          [0.229, 0.859, 0.211, 0.143],
          [0.343, 0.84, 0.197, 0.128],
          [end, 0.835, 0, 0],
        ]
      : [
          [-0.19, 0.749, 0, 0],
          [-0.136, 0.75, 0.094, 0.054],
          [-0.035, 0.765, 0.122, 0.074],
          [0.085, 0.784, 0.161, 0.111],
          [0.21, 0.81, 0.173, 0.113],
          [0.322, 0.82, 0.135, 0.087],
          [end, 0.827, 0, 0],
        ];
  shell(sections, tank);
  const cap = classic ? 0.985 : sport ? 1.002 : 0.923;
  tube([0, cap - 0.009, 0.224], [0, cap + 0.008, 0.224], 0.043, chrome, 24);
  box(0, cap + 0.009, 0.224, 0.006, 0.002, 0.022, black);
  if (!kitOnly) {
    part = 'body';
    if (sport)
      for (const s of [-1, 1])
        pipe(
          [
            [s * 0.135, 0.702, 0.06],
            [s * 0.199, 0.786, 0.284],
            [s * 0.186, 0.803, 0.381],
          ],
          0.029,
          lacquer,
        );
    if (sport)
      shell(
        [
          [-0.896, 0.832, 0, 0],
          [-0.827, 0.826, 0.113, 0.057],
          [-0.65, 0.761, 0.15, 0.079],
          [-0.388, 0.662, 0.155, 0.095],
          [-0.112, 0.62, 0.121, 0.078],
          [-0.042, 0.635, 0, 0],
        ],
        black,
      );
    else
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

    for (const s of [-1, 1]) {
      const rod = (x, y, z, X, Y, Z, r, m) => tube([s * x, y, z], [s * X, Y, Z], r, m);
      part = 'bars';
      rod(0.077, frontR, axle, 0.077, 0.633, fork + 0.107, 0.032, alloy);
      rod(0.077, 0.63, fork + 0.107, 0.077, 0.918, fork + 0.005, 0.021, steel);
      part = 'body';
      rod(0.082, rearR, -axle, 0.082, 0.35, -0.04, 0.03, black);
      rod(0.11, 0.3, -0.583, 0.116, 0.663, -0.495, 0.025, steel);
      if (!far) {
        const coil = [];
        for (let i = 0; i <= 72; i++) {
          const t = i / 72,
            a = t * Math.PI * 16;
          coil.push([
            s * (0.114 + 0.029 * Math.cos(a)),
            0.383 + t * 0.213,
            -0.562 + t * 0.049 + 0.029 * Math.sin(a),
          ]);
        }
        pipe(coil, 0.0055, sport ? red : chrome, 80);
      }
      rod(0.114, 0.32, -0.583, 0.114, 0.407, -0.56, 0.033, alloy);
      rod(0.117, 0.59, -0.513, 0.117, 0.68, -0.493, 0.035, black);

      rod(0.085, 0.31, 0.03, 0.088, 0.75, 0.319, 0.023, black);
      if (!classic && !sport) {
        rod(0.12, 0.721, -0.55, 0.12, 0.804, -0.828, 0.014, steel);
        rod(0.12, 0.804, -0.828, 0.12, 0.804, -0.993, 0.014, steel);
        rod(0.12, 0.635, -0.74, 0.12, 0.8, -0.963, 0.011, steel);
      }
      rod(0.09, 0.33, 0.11, 0.21, 0.34, 0.34, 0.014, steel);
      rod(0.21, 0.34, 0.34, 0.208, 0.584, 0.265, 0.014, steel);
      rod(0.208, 0.584, 0.265, 0.095, 0.613, 0.265, 0.014, steel);
      if (sport) {
        pipe(
          [
            [s * 0.126, 0.631, -0.265],
            [s * 0.154, 0.742, -0.574],
            [s * 0.117, 0.846, -0.865],
          ],
          0.044,
          lacquer,
        );
        rod(0.12, 0.84, -0.674, 0.135, 0.925, -0.883, 0.016, alloy);
      } else if (classic) {
        oval(s * 0.133, 0.59, -0.302, 0.049, 0.118, 0.143, lacquer);
        rod(0.13, 0.55, -0.31, 0.118, 0.361, -axle, 0.011, chrome);
      } else {
        for (const [dy, m, r] of [
          [0, pearl, 0.008],
          [-0.021, red, 0.006],
        ]) {
          rod(0.133, 0.667 + dy, -0.752, 0.15, 0.636 + dy, -0.42, r, m);
          rod(0.15, 0.636 + dy, -0.42, 0.151, 0.568 + dy, -0.24, r, m);
        }
      }
      rod(0, tailY - 0.013, tailZ, 0.172, tailY - 0.013, tailZ, 0.012, tyre);
      oval(0.17 * s, tailY - 0.013, tailZ, 0.037, 0.029, 0.054, black);
      oval(0.17 * s, tailY - 0.013, tailZ - 0.031, 0.034, 0.025, 0.031, amber);
      if (classic) rod(0.09, 0.679, -0.717, 0.07, tailY, tailZ, 0.014, chrome);
      part = 'bars';
      rod(0.12, 0.879, fork + 0.09, 0.192, 0.879, fork + 0.09, 0.014, tyre);
      oval(s * 0.194, 0.879, fork + 0.094, 0.037, 0.028, 0.047, black);
      oval(s * 0.194, 0.879, fork + 0.121, 0.034, 0.025, 0.029, amber);
      part = 'body';
    }
    if (!classic && !sport)
      for (let i = 0; i < 4; i++)
        tube([-0.12, 0.804, -0.99 + i * 0.05], [0.12, 0.804, -0.99 + i * 0.05], 0.009, steel);
    tube([-0.127, 0.374, 0.058], [0.127, 0.374, 0.058], 0.127, alloy, 24);
    tube([-0.134, 0.374, 0.058], [0.134, 0.374, 0.058], 0.077, steel, 20);
    // Air box and side covers close the frame under the saddle.
    box(0, 0.511, -0.136, 0.225, 0.19, 0.201, black);
    oval(0, 0.556, -0.038, 0.105, 0.108, 0.108, tyre);
    for (const s of [-1, 1]) {
      pipe(
        [
          [s * 0.08, 0.304, -0.048],
          [s * 0.125, 0.529, -0.201],
          [s * 0.13, 0.669, -0.297],
        ],
        0.02,
        black,
      );
      pipe(
        [
          [s * 0.085, 0.42, 0.017],
          [s * 0.148, 0.412, -0.095],
          [s * 0.152, 0.328, -0.193],
        ],
        0.009,
        steel,
      );
      if (!classic)
        pipe(
          [
            [s * 0.105, 0.466, -0.077],
            [s * 0.129, 0.54, -0.148],
            [s * 0.142, 0.583, -0.305],
          ],
          0.039,
          sport ? lacquer : black,
        );
    }
    // Finned cylinder, cam cover, crankcase bolts and curved header.
    const engine = sport ? black : alloy;
    if (!far) {
      // Axle nuts, fork seals, brake hose, chain guard and a pillion footrest.
      for (const s of [-1, 1]) {
        tube([s * 0.079, frontR, axle], [s * 0.119, frontR, axle], 0.018, steel, 6);
        tube([s * 0.078, rearR, -axle], [s * 0.112, rearR, -axle], 0.018, steel, 6);
        pipe(
          [
            [s * 0.108, 0.61, -0.21],
            [s * 0.178, 0.339, -0.389],
            [s * 0.124, 0.591, -0.445],
          ],
          0.013,
          alloy,
        );
        tube([s * 0.163, 0.353, -0.381], [s * 0.254, 0.353, -0.381], 0.018, tyre);
      }
      box(0.089, 0.373, -0.354, 0.05, 0.069, 0.65, black, 0.062);
      part = 'bars';
      pipe(
        [
          [-0.077, 0.889, fork],
          [-0.122, 0.682, fork + 0.116],
          [-0.111, 0.463, axle - 0.105],
          [-0.077, frontR + 0.048, axle - 0.113],
        ],
        0.006,
        tyre,
      );
      if (sport || classic) oval(-0.074, frontR + 0.053, axle - 0.115, 0.024, 0.052, 0.041, black);
      part = 'body';
    }
    for (let i = 0; i < 11; i++) {
      const y = 0.443 + i * (classic ? 0.023 : 0.019),
        z = 0.118 + i * (classic ? 0.002 : 0.008);
      box(0, y, z, classic ? 0.236 : 0.191, 0.017, 0.141, engine, -0.21);
      box(0, y + 0.008, z, classic ? 0.256 : 0.208, 0.004, 0.163, classic ? steel : alloy, -0.21);
    }
    for (const s of [-1, 1]) {
      oval(s * 0.114, 0.378, 0.05, 0.041, 0.105, 0.122, engine);
      tube([s * 0.152, 0.378, 0.05], [s * 0.158, 0.378, 0.05], 0.065, classic ? chrome : engine, 24);
      if (!far)
        for (let i = 0; i < 7; i++) {
          const a = (i * 2 * Math.PI) / 7,
            y = 0.374 + Math.sin(a) * 0.085,
            z = 0.05 + Math.cos(a) * 0.094;
          tube([s * 0.122, y, z], [s * 0.148, y, z], 0.009, steel, 6);
        }
      pipe(
        [
          [s * 0.06, 0.619, 0.145],
          [s * 0.072, 0.666, 0.205],
          [s * 0.085, 0.75, 0.314],
        ],
        0.009,
        tyre,
      );
      rodFoot(s);
    }
    function rodFoot(s) {
      const [x, y, z] = fit.ankle;
      tube([s * 0.088, y - 0.087, z + 0.027], [s * (x + 0.048), y - 0.087, z + 0.027], 0.019, tyre);
    }
    pipe(
      [
        [-0.079, 0.54, 0.245],
        [-0.135, 0.435, 0.314],
        [-0.154, 0.237, 0.259],
        [-0.177, 0.228, -0.107],
        [-0.18, 0.252, -0.33],
      ],
      0.023,
      classic ? chrome : steel,
    );
    const tip = sport ? 0.492 : classic ? 0.311 : 0.284;
    tube([-0.18, 0.25, -0.28], [-0.18, tip, -0.89], sport ? 0.074 : 0.055, classic ? chrome : tyre, 24);
    tube([-0.18, tip, -0.89], [-0.18, tip + 0.004, -0.91], 0.05, steel, 20);
    tube([-0.18, tip + 0.004, -0.91], [-0.18, tip + 0.005, -0.913], 0.034, black, 20);
    pipe(
      [
        [-0.22, 0.26, -0.31],
        [-0.235, (tip + 0.25) / 2, -0.581],
        [-0.229, tip, -0.852],
      ],
      0.031,
      chrome,
    );
    box(0, tailY - 0.147, tailZ - 0.056, 0.141, 0.31, 0.036, tyre, 0.22);
    box(0, tailY - 0.097, tailZ - 0.079, 0.19, 0.102, 0.012, pearl, 0.22);
    oval(0, tailY, tailZ, classic ? 0.067 : 0.115, 0.054, 0.064, classic ? chrome : black);
    part = 'tail';
    if (sport) for (const side of [-1, 1]) oval(side * 0.051, tailY, tailZ - 0.044, 0.036, 0.038, 0.024, red);
    else oval(0, tailY, tailZ - 0.043, classic ? 0.049 : 0.099, 0.039, 0.034, red);
  }
  part = 'cowlKit';
  const lens = finish(0xffffff, 0.25, 0.19);
  if (!far) {
    // Fluted reflector, mirrored facets and bulb surround. UVs below are projected
    // from the front so the circular and rectangular housings share the optics.
    const glass = document.createElement('canvas');
    glass.width = 384;
    glass.height = 256;
    const ctx = glass.getContext('2d');
    const gradient = ctx.createRadialGradient(192, 128, 6, 192, 128, 179);
    for (const [at, color] of [
      [0, '#fff8de'],
      [0.12, '#fffcdd'],
      [0.16, '#60686c'],
      [0.33, '#f2eedb'],
      [0.52, '#a2afbb'],
      [0.74, '#ffffff'],
      [0.93, '#465363'],
      [1, '#abb8bf'],
    ])
      gradient.addColorStop(at, color);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 384, 256);
    for (let i = 0; i < 384; i += 11) {
      ctx.fillStyle = 'rgba(27,32,37,.35)';
      ctx.fillRect(i, 0, 3, 256);
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.fillRect(i + 4, 0, 2, 256);
    }
    lens.map = new T.CanvasTexture(glass);
    lens.map.colorSpace = T.SRGBColorSpace;
  }
  // The headlamp, shroud, instruments and brake lines travel with the fork.
  const [bx, by, bz] = fit.bar;
  if (classic) {
    tube([0, 0.959, fork - 0.053], [0, 0.959, fork + 0.118], 0.124, lacquer, 36);
    tube([0, 0.959, fork + 0.112], [0, 0.959, fork + 0.152], 0.121, chrome, 36);
    part = 'head';
    oval(0, 0.959, fork + 0.153, 0.105, 0.105, 0.023, lens);
  } else {
    shell(
      [
        [fork - 0.097, 0.95, 0, 0],
        [fork - 0.032, 0.942, 0.144, 0.124],
        [fork + 0.098, 0.953, 0.16, sport ? 0.158 : 0.132],
        [fork + 0.152, 0.927, 0.132, 0.103],
        [fork + 0.161, 0.925, 0, 0],
      ],
      sport ? lacquer : black,
    );
    if (sport) oval(0, 1.067, fork + 0.058, 0.137, 0.126, 0.059, black);
    if (sport) oval(0, 0.931, fork + 0.154, 0.124, 0.092, 0.027, chrome);
    else box(0, 0.926, fork + 0.156, 0.25, 0.155, 0.024, chrome, -0.17);
    part = 'head';
    if (sport) {
      oval(0, 0.931, fork + 0.168, 0.115, 0.083, 0.027, lens);
    } else box(0, 0.926, fork + 0.169, 0.232, 0.136, 0.023, lens, -0.17);
  }
  part = 'cowlKit';
  if (!far)
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.014,
        h = classic ? Math.sqrt(0.0107 - x * x) : 0.063;
      const z = fork + (classic ? 0.176 - 0.009 * (i / 6) ** 2 : 0.181);
      tube(
        [x, 0.95 - h, z + (classic ? 0 : 0.007)],
        [x, 0.95 + h - (classic ? 0 : 0.048), z - (classic ? 0 : 0.015)],
        0.0017,
        steel,
        4,
      );
    }
  box(0, 0.789, fork + 0.153, 0.224, 0.052, 0.017, pearl);
  part = 'bars';
  if (!kitOnly)
    for (const s of [-1, 1]) {
      pipe(
        [
          [0, by - 0.066, fork - 0.02],
          [s * 0.116, by - 0.053, fork - 0.047],
          [s * (bx - 0.097), by, bz],
          [s * bx, by, bz],
        ],
        0.014,
        chrome,
      );
      tube([s * (bx - 0.091), by, bz], [s * (bx + 0.055), by, bz], 0.019, tyre);
      tube([s * (bx - 0.114), by, bz], [s * (bx - 0.073), by, bz], 0.033, black);
      pipe(
        [
          [s * (bx - 0.094), by, bz + 0.012],
          [s * (bx - 0.075), by + 0.011, bz + 0.072],
          [s * (bx + 0.045), by, bz + 0.062],
        ],
        0.006,
        steel,
      );
      pipe(
        [
          [s * (bx - 0.096), by, bz],
          [s * 0.151, by - 0.105, fork + 0.028],
          [s * 0.07, 0.694, fork + 0.097],
        ],
        0.005,
        black,
      );
      tube(
        [s * (bx - 0.088), by, bz + 0.014],
        [s * (bx + 0.018), by + 0.176, bz + 0.079],
        0.008,
        classic ? chrome : black,
      );
      oval(s * (bx + 0.018), by + 0.18, bz + 0.08, 0.073, classic ? 0.072 : 0.047, 0.022, classic ? chrome : black);
      oval(s * (bx + 0.018), by + 0.18, bz + 0.068, 0.067, classic ? 0.066 : 0.042, 0.013, steel);
      tube([s * 0.061, by - 0.05, fork - 0.035], [s * 0.061, by + 0.014, fork - 0.069], 0.057, black, 20);
    }
  const pivot = new T.Group();
  pivot.name = 'commuter_fork';
  pivot.position.set(0, 0, fork);
  root.add(pivot);
  for (const [name, materials] of batches)
    for (const [m, gs] of materials) {
      const mesh = new T.Mesh(mergeGeometries(gs), m);
      if (name === 'head' && !far) {
        const { position, uv } = mesh.geometry.attributes;
        for (let i = 0; i < position.count; i++)
          uv.setXY(
            i,
            0.5 + position.getX(i) / 0.25,
            0.5 + (position.getY(i) - (classic ? 0.959 : 0.926)) / (classic ? 0.216 : 0.152),
          );
      }
      mesh.name = name;
      if (name === 'bars' || name === 'head' || name === 'cowlKit') {
        mesh.position.z = -fork;
        pivot.add(mesh);
      } else root.add(mesh);
    }
  if (!far && !kitOnly) addPlates(root, pivot, fit, tailY, tailZ);
  for (const { geo, mat } of rider) {
    const mesh = new T.Mesh(geo, mat);
    mesh.name = 'rider';
    mesh.position.set(0, fit.hip, -0.17);
    root.add(mesh);
  }
  return root;
}

export function addPlates(root, pivot, fit, tailY, tailZ) {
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
  ctx.fillText(fit.plate, 128, 116);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const plate = new T.Mesh(new T.PlaneGeometry(0.19, 0.1), new T.MeshStandardMaterial({ map, roughness: 0.44 }));
  plate.position.set(0, tailY - 0.097, tailZ - 0.087);
  plate.rotation.set(0.22, Math.PI, 0);
  plate.name = 'registrationBack';
  root.add(plate);
  const frontPlate = document.createElement('canvas');
  frontPlate.width = 512;
  frontPlate.height = 104;
  const font = frontPlate.getContext('2d');
  font.fillStyle = '#efefea';
  font.fillRect(0, 0, 512, 104);
  font.fillStyle = '#1c2027';
  font.font = 'bold 68px Arial';
  font.textAlign = 'center';
  font.fillText('BR 01 ' + fit.plate, 256, 77, 480);
  const print = new T.CanvasTexture(frontPlate);
  print.colorSpace = T.SRGBColorSpace;
  const registration = new T.Mesh(new T.PlaneGeometry(0.221, 0.05), new T.MeshStandardMaterial({ map: print }));
  registration.position.set(0, 0.789, 0.163);
  registration.name = 'registrationFront';
  pivot.add(registration);
}
