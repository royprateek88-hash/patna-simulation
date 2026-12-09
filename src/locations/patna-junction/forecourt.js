// Patna Junction forecourt: the paved circulating area in front of the main building, the prepaid auto and
// taxi stands with their painted bays, bollards and railings, high-mast lights, and hoardings on Station Road.
import * as THREE from 'three';
import { A, pbrTop } from '../../assets.js';
import { WET_MASK } from '../../screen-effects.js';
import * as TX from '../../tex.js';
import { waveMaterial } from '../../env/city-life.js';

// The station frontage runs along AXIS; FRONT points out to the forecourt (see index.js PLACES).
// frame on the main block's mapped front edge, (12, -48) -> (72, 103): s along it from its middle, u out
const C0 = [42, 27.5];
const AX = (() => { const dx = 60, dz = 151, L = Math.hypot(dx, dz); return [dx / L, dz / L]; })();
const FR = [AX[1], -AX[0]];
const FRONT_EDGE = 1.5;
const at = (s, u) => [C0[0] + AX[0] * s + FR[0] * u, C0[1] + AX[1] * s + FR[1] * u];
// paved area: the length of the frontage, out to Station Road
// the mapped parking inside the drop-off loop and the taxi parking east of it (OSM amenity=parking)
export const S0 = -79, S1 = 79, U0 = FRONT_EDGE, U1 = 62;
export const FC_AXIS = AX, FC_FRONT = FR;
export function forecourtPoly() { return [at(S0, U0), at(S1, U0), at(S1, U1), at(S0, U1)]; }
export const forecourtAt = at;

// The private-car bay sits beyond the taxi row, clear of the drop-off and the pedestrian entrance.
const PRIVATE_BAY = { s: 64, u: 35, width: 3.2, length: 6.2 };
const [parkX, parkZ] = at(PRIVATE_BAY.s, PRIVATE_BAY.u);
export const stationParkingPose = { x: parkX, z: parkZ, y: 0.03, yaw: Math.atan2(FR[0], FR[1]) };

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Hoardings in the Station Road style: bold Hindi + English on bright grounds. Invented local businesses.
const ADS = [
  ['#c8102e', '#ffffff', 'होटल सम्राट इंटरनेशनल', 'HOTEL SAMRAT INTERNATIONAL · AC ROOMS · 50 m'],
  ['#ffd400', '#1a1a1a', 'माँ तारा स्वीट्स', 'PURE GHEE SWEETS · LITTI CHOKHA'],
  ['#0b4f9c', '#ffffff', 'बिहार कोचिंग सेंटर', 'RAILWAY · SSC · BANK · NEW BATCH'],
  ['#0f7b3f', '#ffffff', 'श्री गणेश लॉज', 'BUDGET ROOMS NEAR STATION'],
  ['#f26a1b', '#ffffff', 'पाटलिपुत्र ट्रैवल्स', 'TAXI · BUS · TOUR PACKAGES'],
  ['#5a1d7a', '#ffe680', 'राजधानी वस्त्रालय', 'SAREE · LEHENGA · SUITS'],
];

export function buildForecourt(scene, { W, quality = {}, onNight, R }) {
  const group = new THREE.Group(); group.name = 'pj forecourt'; scene.add(group);
  const colliders = [], lampPos = [], stalls = [];
  // ---------- paving ----------
  {
    const pts = forecourtPoly(), g = new THREE.BufferGeometry();
    const pos = [], uv = [];
    for (const [x, z] of [pts[0], pts[1], pts[2], pts[0], pts[2], pts[3]]) { pos.push(x, 0.03, z); uv.push(z / 4, x / 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) { g.index = null; const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } g.computeVertexNormals(); }
    const m = pbrTop(new THREE.MeshStandardMaterial({ color: 0xc9bfae, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), A.tex.pavers || A.tex.concrete, 3, { k: 0.6, nor: 0.6, last: WET_MASK });
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; group.add(mesh);
  }
  // ---------- painted bays: prepaid auto stand (west half), taxi stand (east half) ----------
  {
    const lines = [], add = (a, b, w = 0.12) => lines.push([a, b, w]);
    for (let s = -62; s <= -10; s += 2.4) add(at(s, 30), at(s, 35.5));             // prepaid auto stand
    add(at(-62, 35.5), at(-10, 35.5));
    for (let s = 20; s <= 74; s += 3.0) add(at(s, 19), at(s, 25));                  // taxi rank
    add(at(20, 25), at(74, 25));
    const { s, u, width, length } = PRIVATE_BAY;
    const left = s - width / 2, right = s + width / 2, back = u - length / 2, front = u + length / 2;
    add(at(left, back), at(left, front));
    add(at(right, back), at(right, front));
    add(at(left, back), at(right, back));
    add(at(S0 + 4, 9), at(S1 - 4, 9), 0.15);                                        // drop-off lane edge
    const pos = [];
    for (const [[ax, az], [bx, bz], w] of lines) {
      const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L * w / 2, nz = (bx - ax) / L * w / 2;
      pos.push(ax + nx, 0.045, az + nz, bx + nx, 0.045, bz + nz, bx - nx, 0.045, bz - nz, ax + nx, 0.045, az + nz, bx - nx, 0.045, bz - nz, ax - nx, 0.045, az - nz);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0xe8e2c8, roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    group.add(new THREE.Mesh(g, m));
  }
  // ---------- bollards and the railing along the drop-off kerb ----------
  {
    const geo = new THREE.CylinderGeometry(0.09, 0.11, 0.85, 8); geo.translate(0, 0.42, 0);
    const spots = [];
    for (let s = S0 + 6; s < S1 - 6; s += 2.2) if (Math.abs(s - 20) > 6 && Math.abs(s + 30) > 6) spots.push(at(s, 3.6));
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.6, metalness: 0.4 }), spots.length);
    const o = new THREE.Object3D();
    spots.forEach(([x, z], i) => { o.position.set(x, 0, z); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = true; group.add(im);
  }
  // ---------- high-mast lights ----------
  {
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: 0.5, metalness: 0.6 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xfff0dc, emissiveIntensity: 0 });
    onNight((n) => { headMat.emissiveIntensity = 0.2 + n * 14; }); waveMaterial(headMat);
    for (const s of [-50, 8, 62]) {
      const [x, z] = at(s, 42);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.38, 20, 10), mastMat); pole.position.set(x, 10, z); pole.castShadow = true; group.add(pole);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.12, 6, 18), mastMat); ring.rotation.x = Math.PI / 2; ring.position.set(x, 20, z); group.add(ring);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; const h = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.25, 0.4), headMat); h.position.set(x + Math.cos(a) * 1.3, 19.8, z + Math.sin(a) * 1.3); h.rotation.y = -a; group.add(h); }
      lampPos.push([x, 19.5, z, 1.6]);
      colliders.push({ x, z, r: 0.45 });
    }
  }
  // ---------- hoardings on frames along Station Road (facing the forecourt and the road) ----------
  {
    const frame = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.6, metalness: 0.5 });
    const list = [[-62, 65], [-22, 65], [34, 65], [72, 65]];
    list.forEach(([s, u], k) => {
      const ad = ADS[k % ADS.length];
      const tex = canvasTex(1024, 384, (g, w, h) => {
        g.fillStyle = ad[0]; g.fillRect(0, 0, w, h);
        g.fillStyle = ad[1]; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = 'bold 120px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif'; g.fillText(ad[2], w / 2, h * 0.38);
        g.font = 'bold 50px "Helvetica Neue", Arial, sans-serif'; g.fillText(ad[3], w / 2, h * 0.8);
        g.strokeStyle = ad[1]; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
      });
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0 });
      onNight((n) => { mat.emissiveIntensity = n * 0.6; });
      const [x, z] = at(s, u), yaw = Math.atan2(-FR[0], -FR[1]);
      const board = new THREE.Mesh(new THREE.BoxGeometry(9, 3.4, 0.25), [frame, frame, frame, frame, mat, mat]);
      board.position.set(x, 6.2, z); board.rotation.y = yaw; board.castShadow = true; group.add(board);
      for (const o of [-3, 3]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 4.6, 8), frame);
        leg.position.set(x + Math.cos(yaw) * o, 2.3, z - Math.sin(yaw) * o); group.add(leg);
        colliders.push({ x: leg.position.x, z: leg.position.z, r: 0.25 });
      }
    });
  }
  // chai / snack stalls at the forecourt edge (life.js puts the vendors on them)
  for (const [s, u] of [[-70, 57], [-30, 57], [-5, 57], [35, 57], [70, 57]]) {
    const [x, z] = at(s, u);
    stalls.push({ x, z, y: 0, th: Math.atan2(FR[0], FR[1]), face: Math.atan2(-FR[0], -FR[1]), kind: 'forecourt' });
  }
  void quality; void R; void W; void TX;
  return { colliders, lampPos, stalls, group };
}
