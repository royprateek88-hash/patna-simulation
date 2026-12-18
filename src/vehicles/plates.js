import * as THREE from 'three';

// Replace both printed regions including the old emblem and registration.
function scooterPlate() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');

  g.fillStyle = '#202024';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#f3f4ef';
  g.beginPath();
  g.roundRect(5, 5, 502, 71, 7);
  g.roundRect(14, 142, 484, 228, 12);
  g.fill();
  return c;
}
function busPlate() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#1e1000';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#eebb1b';
  g.beginPath();
  g.roundRect(3, 3, 250, 58, 6);
  g.fill();
  g.strokeStyle = '#111';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(8, 8, 240, 48, 5);
  g.stroke();
  return c;
}

// Only the substrate is shared. The renderer supplies the vehicle ID.
const swapped = new WeakSet();
export function repaintModelPlate(m) {
  if (swapped.has(m)) return;
  let canvas;
  if (m.name === 'number_plate' && m.map?.image) canvas = scooterPlate();
  else if (m.name === 'Number_Plate' && m.map) canvas = busPlate();
  else return;
  swapped.add(m);
  const t = new THREE.CanvasTexture(canvas),
    old = m.map;
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = old.flipY;
  t.anisotropy = old.anisotropy;
  t.wrapS = old.wrapS;
  t.wrapT = old.wrapT;
  t.repeat.copy(old.repeat);
  t.offset.copy(old.offset);
  m.userData.registration = true;
  m.map = t;
  m.needsUpdate = true;
  old.dispose();
}

// Reflective game plate with a raised border and stamped lettering.
const _plates = new Map();
// Both faces and every garage replacement use the same immutable 500 x 120 mm plane.
const plateGeometry = new THREE.PlaneGeometry(0.5, 0.12);
function plateTextures(commercial, detailed) {
  const style = commercial ? 'yellow' : detailed ? 'hero' : 'standard';
  if (_plates.has(style)) return _plates.get(style);
  const W = 1000,
    H = 240;
  const scale = detailed ? 1 : 0.4;
  const mk = () => {
    const c = document.createElement('canvas');
    c.width = W * scale;
    c.height = H * scale;
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    return [c, ctx];
  };
  const [c, g] = mk(),
    [cb, b] = mk();
  const rr = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  g.fillStyle = '#a9acae';
  g.fillRect(0, 0, W, H);
  g.fillStyle = commercial ? '#ffc531' : '#f3f4f0';
  rr(g, 5, 5, W - 10, H - 10, 16);
  g.fill();
  // faint retro-reflective "SIM" watermark at 45 degrees
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(-Math.PI / 4);
  g.font = '600 15px Helvetica, Arial, sans-serif';
  g.fillStyle = 'rgba(90,110,140,0.06)';
  for (let y = -620, k = 0; y < 620; y += 26, k++)
    for (let x = -620; x < 620; x += 74) g.fillText('SIM', x + (k % 2) * 37, y);
  g.restore();
  b.fillStyle = '#000';
  b.fillRect(0, 0, W, H);
  // embossed border
  for (const [ctx, col] of [
    [g, '#141516'],
    [b, '#fff'],
  ]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 7;
    rr(ctx, 16, 16, W - 32, H - 32, 14);
    ctx.stroke();
  }
  // Patna Simulation badge
  const bx = 24,
    bw = 92;
  g.fillStyle = '#123340';
  rr(g, bx, 24, bw, H - 48, 6);
  g.fill();
  g.fillStyle = '#68efcf';
  g.textAlign = 'center';
  g.font = 'bold 54px Helvetica, Arial, sans-serif';
  g.fillText('PS', bx + bw / 2, 117);
  g.fillStyle = '#ffffff';
  g.font = 'bold 32px Helvetica, Arial, sans-serif';
  g.fillText('SIM', bx + bw / 2, 162);
  // snap locks
  for (const x of [176, W - 176])
    for (const [ctx, col] of [
      [g, '#9a9ea0'],
      [b, '#bbb'],
    ]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x, 30, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  const [cs, s] = mk();
  s.filter = 'blur(1.6px)';
  s.drawImage(cb, 0, 0);
  const map = new THREE.CanvasTexture(c),
    bump = new THREE.CanvasTexture(cs);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, bump]) t.anisotropy = 8;
  const _plate = new THREE.MeshStandardMaterial({
    name: 'hsrp_plate',
    map,
    bumpMap: bump,
    bumpScale: 0.0012,
    roughness: 0.38,
    metalness: 0.15,
    envMapIntensity: 0.75,
  });
  _plate.userData.registration = true;
  _plates.set(style, _plate);
  return _plate;
}

// Bumper and tailgate mounts measured in the imported models' local metres.
// Each row holds front [height, depth], rear [height, depth], width and height.
// The wider faces cover the showroom labels baked into several body textures.
const mounts = {
  Fortuner: [
    [0.575, 2.406],
    [1.01, -2.295],
  ],
  Swift: [[0.44, 1.997], [0.855, -1.969], 0.51, 0.137],
  Creta: [[0.59, 2.17], [0.875, -2.113], 0.55, 0.14],
  Brezza: [
    [0.55, 2.001],
    [0.8, -1.984],
  ],
  Thar: [
    [0.62, 2],
    [0.585, -1.715],
  ],
  Roxx: [
    [0.62, 2],
    [0.585, -2.115],
  ],
  Scorpio: [
    [0.51, 2.341],
    [0.91, -2.232],
  ],
  ScorpioS11: [
    [0.675, 2.233],
    [0.991, -2.179],
  ],
  Baleno: [[0.49, 2], [0.6, -1.97], 0.58, 0.15],
  Bolero: [
    [0.57, 2.057],
    [0.5, -1.896],
  ],
  Innova: [
    [0.51, 2.378],
    [0.78, -2.36],
  ],
  Alto: [
    [0.46, 1.735],
    [0.51, -1.734],
  ],
  Ertiga: [
    [0.54, 2.207],
    [0.74, -2.196],
  ],
  Auto: [[0.575, 1.353], [0.415, -1.313, 0.205, 0.097, -0.25], 0.286, 0.071],
  Erick: [[0.5, 1.298], [0.48, -1.271], 0.275, 0.093],
  Truck: [[0.99, 4.262], [0.95, -4.245], 0.55, 0.15],
};

export function fitRegistrations(node, name) {
  if (!Object.hasOwn(mounts, name)) return;
  const [front, rear, width = 0.5, height = 0.12] = mounts[name];
  const commercial = ['Auto', 'Erick', 'Truck'].includes(name);
  const material = plateTextures(commercial, name === 'Fortuner' || name === 'ScorpioS11');
  for (const [y, z, w = width, h = height, pitch = 0] of [front, rear]) {
    const face = new THREE.Mesh(plateGeometry, material);
    face.name = z > 0 ? 'plate_front' : 'plate_rear';
    face.position.set(0, y, z);
    face.scale.set(w / 0.5, h / 0.12, 1);
    face.rotation.x = pitch;
    if (z < 0) face.rotation.y = Math.PI;
    node.add(face);
  }
}
