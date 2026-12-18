import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';
import * as THREE from 'three';

// One atlas for both traffic LODs. The rear spare covers the centre of the apron.
export function patnaAuto(root) {
  if (!root.getObjectByName('rearbody') || !root.getObjectByName('rearcanvas')) return;
  const original = new Set(root.children);
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  function line(row, text, bg, ink, size) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, row * 128, 1024, 128);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.strokeRect(9, row * 128 + 8, 1006, 112);
    ctx.font = 'bold ' + size + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.fillText(text, 512, row * 128 + 70, 966);
  }
  line(0, 'पटना जंक्शन  •  कंकड़बाग', '#123f32', '#ffe59b', 88);
  line(2, 'CNG   ◆   पटना नगर', '#f8df9d', '#075537', 87);
  line(3, 'शुभ यात्रा', '#8e251c', '#fff1bd', 92);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const paint = new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
  function sign(row, x, y, z, w, h, yaw = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, (3 - row + uv.getY(i)) / 4);
    const m = new THREE.Mesh(g, paint);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    root.add(m);
  }
  sign(0, 0, 1.53, 1.112, 0.865, 0.139);
  sign(3, 0, 1.535, -1.298, 0.68, 0.093, Math.PI);
  const panel = root.getObjectByName('rearbody');
  if (!panel) return;
  const green = panel.material;
  panel.removeFromParent();
  function box(x, y, z, w, h, d, mat) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  }
  // Hollow rear tub, with room for the bench, legs and the entrance step.
  box(0, 0.46, -0.73, 1.26, 0.34, 1.12, green);
  box(0, 0.76, -1.27, 1.3, 0.3, 0.05, green);
  const trim = new THREE.MeshStandardMaterial({ color: 0xffc736, roughness: 0.45 });
  const black = root.getObjectByName('column').material;
  box(0, 0.49, 0.43, 0.24, 0.26, 0.23, black);
  box(0, 0.645, -0.43, 1.04, 0.04, 0.41, black);
  // Curved sheet metal joins the windscreen, indicators and single headlamp.
  const rings = [
    [0.3, 0.35, 0.96, 1.22],
    [0.55, 0.42, 0.93, 1.31],
    [0.85, 0.45, 0.92, 1.34],
    [1.08, 0.45, 0.98, 1.3],
    [1.14, 0.39, 1, 1.125],
  ];
  function apron(rows, mat) {
    const vertices = [],
      indices = [];
    rows.forEach(([y, w, edge, nose], j) => {
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24 - 0.5) * Math.PI;
        vertices.push(w * Math.sin(a), y, edge + (nose - edge) * Math.cos(a));
        const k = j * 25 + i;
        if (i && j) indices.push(k - 26, k - 25, k, k - 26, k, k - 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    root.add(new THREE.Mesh(g, mat));
  }
  apron(rings, green);
  apron(
    [
      [0.984, 0.455, 0.92, 1.324],
      [1.008, 0.455, 0.92, 1.32],
    ],
    trim
  );
  box(0, 0.48, 1.265, 0.31, 0.102, 0.088, black);
  box(0, 1.125, 1.089, 0.74, 0.045, 0.085, black);
  // Cut the vinyl around the quarter lights and rear window.
  const vinyl = root.getObjectByName('rearcanvas').material;
  const windows = [];
  root.traverse((o) => {
    if (/^(rearcanvas|qcanvas)/.test(o.name)) windows.push(o);
  });
  for (const part of windows) part.removeFromParent();
  box(0, 1.095, -1.27, 1.3, 0.37, 0.04, vinyl);
  box(0, 1.55, -1.27, 1.3, 0.14, 0.04, vinyl);
  for (const side of [-1, 1]) {
    box(side * 0.45, 1.38, -1.27, 0.4, 0.2, 0.04, vinyl);
    box(side * 0.65, 1.09, -0.71, 0.05, 0.36, 1.12, vinyl);
    box(side * 0.65, 1.56, -0.71, 0.05, 0.14, 1.12, vinyl);
    box(side * 0.65, 1.38, -1.21, 0.05, 0.22, 0.12, vinyl);
    box(side * 0.65, 1.38, -0.45, 0.05, 0.22, 0.6, vinyl);
    box(side * 0.65, 1.26, -0.95, 0.056, 0.017, 0.42, black);
    box(side * 0.65, 1.5, -0.95, 0.056, 0.017, 0.42, black);
    box(side * 0.27, 1.07, 1.2, 0.066, 0.072, 0.126, black);
    box(side * 0.32, 1.36, 1.07, 0.028, 0.51, 0.034, black).rotation.x = -0.22;
    box(side * 0.63, 0.77, 0.931, 0.035, 0.54, 0.04, black);
    box(side * 0.63, 1.32, 0.931, 0.036, 0.56, 0.036, black);
    box(side * 0.63, 1.575, 0.44, 0.035, 0.036, 1.01, black);
    box(side * 0.54, 0.45, 0.92, 0.16, 0.15, 0.16, green);
    box(side * 0.625, 0.6, -0.72, 0.05, 0.62, 1.15, green);
    box(side * 0.652, 0.84, -0.72, 0.006, 0.024, 1.12, trim);
    sign(2, side * 0.678, 1.08, -0.72, 0.76, 0.115, (side * Math.PI) / 2);
  }
  // Batch the rigid additions by finish, keeping the moving controls separate.
  const batches = new Map();
  for (const m of [...root.children]) {
    if (original.has(m)) continue;
    m.updateMatrix();
    const g = m.geometry.applyMatrix4(m.matrix);
    if (!g.attributes.uv)
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!batches.has(m.material)) batches.set(m.material, []);
    batches.get(m.material).push(g);
    m.removeFromParent();
  }
  for (const [material, parts] of batches) root.add(new THREE.Mesh(mergeGeometries(parts), material));
}
