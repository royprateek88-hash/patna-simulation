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
// The west parking aisle follows u=33..35. Keep the entire nose-in bay
// between that aisle and the inner drop-off lane at u=18..21.
export const AUTO_BAY_U = 26;
export const FC_AXIS = AX, FC_FRONT = FR;
export function forecourtPoly() { return [at(S0, U0), at(S1, U0), at(S1, U1), at(S0, U1)]; }
export const forecourtAt = at;
export function forecourtContains(x, z, margin = 0) {
  const dx = x - C0[0], dz = z - C0[1];
  const s = dx * AX[0] + dz * AX[1], u = dx * FR[0] + dz * FR[1];
  return s >= S0 - margin && s <= S1 + margin && u >= U0 - margin && u <= U1 + margin;
}

// The private-car bay sits beyond the taxi row, clear of the drop-off and the pedestrian entrance.
const PRIVATE_BAY = { s: 64, u: 35, width: 3.2, length: 6.2 };
const [parkX, parkZ] = at(PRIVATE_BAY.s, PRIVATE_BAY.u);
export const stationParkingPose = { x: parkX, z: parkZ, y: 0.03, yaw: Math.atan2(-FR[0], -FR[1]) };

export function buildForecourt(scene, { W, quality = {}, onNight, R }) {
  const group = new THREE.Group(); group.name = 'pj forecourt'; scene.add(group);
  const colliders = [], lampPos = [], stalls = [];
  // ---------- paving ----------
  {
    const pts = forecourtPoly(), g = new THREE.BufferGeometry();
    const pos = [], uv = [];
    for (const [x, z] of [pts[0], pts[2], pts[1], pts[0], pts[3], pts[2]]) { pos.push(x, 0.03, z); uv.push(z / 4, x / 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    if (g.attributes.normal.getY(0) < 0) {
      g.setIndex([0,2,1,3,5,4]);
      g.computeVertexNormals();
    }
    const m = pbrTop(new THREE.MeshStandardMaterial({ color: 0xc9bfae, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), A.tex.pavers || A.tex.concrete, 3, { k: 0.6, nor: 0.6, last: WET_MASK });
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; group.add(mesh);
  }
  // ---------- painted bays: prepaid auto stand (west half), taxi stand (east half) ----------
  {
    const lines = [], add = (a, b, w = 0.12) => lines.push([a, b, w]);
    for (let s = -62; s <= -10; s += 2.4) add(at(s, AUTO_BAY_U - 2.75), at(s, AUTO_BAY_U + 2.75));             // prepaid auto stand
    add(at(-62, AUTO_BAY_U + 2.75), at(-10, AUTO_BAY_U + 2.75));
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
  // chai / snack stalls at the forecourt edge (life.js puts the vendors on them)
  for (const [s, u] of [[-70, 57], [-30, 57], [-5, 57], [35, 57], [70, 57]]) {
    const [x, z] = at(s, u);
    stalls.push({ x, z, y: 0, th: Math.atan2(FR[0], FR[1]), face: Math.atan2(-FR[0], -FR[1]), kind: 'forecourt' });
  }
  void quality; void R; void W; void TX;
  return { colliders, lampPos, stalls, group };
}
