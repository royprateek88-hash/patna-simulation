// Story set: Mama ji's two-storey Patna house in Digha (SETS role) for Act 1 Prologue & Epilogue.
// Plaster + exposed-brick facade, compound wall with an open iron gate, paver courtyard, flat roof
// with parapet & water tank, and an outside staircase climbing to the first-floor balcony/door.
// Exposes heightAt(x, z, y) so actors climb the outside steps cleanly, plus all contract anchors.
import * as THREE from 'three';
import {
  Owned, Batch, box, cyl, rod, metreUV, canvasTex, groundFn, Frame, footprintHeight, LATIN, DEVA,
} from './kit.js';

const PI = Math.PI;
const STEPS = 16;
const STAIR_X0 = 4.65, STAIR_X1 = 5.95, STAIR_Z0 = 5.2, STAIR_Z1 = 1.2, STAIR_Y0 = 0.06, STAIR_Y1 = 3.36;

export async function buildMamaHouse(game, place = {}) {
  const own = new Owned();
  const world = game?.world;
  const ground = groundFn(world);
  const cx = place.x ?? 0, cz = place.z ?? 0, yaw = place.yaw ?? 0;
  const f0 = new Frame(cx, 0, cz, yaw);
  const foot = footprintHeight(ground, f0, -7.5, -7.0, 7.5, 8.5, 2.5);
  const cy = Number.isFinite(place.y) ? place.y : foot.hi;
  const f = new Frame(cx, cy, cz, yaw);

  const group = new THREE.Group();
  group.name = 'story:mama-house';
  f.apply(group);

  const B = new Batch();
  const plasterTex = own.shared('assets/tex/beige_wall_001_diff.jpg');
  const brickTex = own.shared('assets/tex/brick_pavement_02_diff.jpg');
  const paverTex = own.shared('assets/tex/concrete_pavers_02_diff.jpg');
  const concTex = own.shared('assets/tex/brushed_concrete_diff.jpg');

  const plaster = own.std({ map: plasterTex, color: 0xe6d6bc, roughness: 0.88 });
  const accentWall = own.std({ map: plasterTex, color: 0xd5b08a, roughness: 0.86 });
  const brick = own.std({ map: brickTex, color: 0x9f543b, roughness: 0.92 });
  const pavers = own.std({ map: paverTex, color: 0xbcb6aa, roughness: 0.9 });
  const conc = own.std({ map: concTex, color: 0x9e9a92, roughness: 0.9 });
  const wood = own.std({ color: 0x56361e, roughness: 0.78 });
  const iron = own.std({ color: 0x22262b, metalness: 0.68, roughness: 0.42 });
  const glass = own.std({ color: 0x2c4252, metalness: 0.3, roughness: 0.15, envMapIntensity: 1.2 });
  const tankMat = own.std({ color: 0x1a1c20, roughness: 0.45 });
  const potMat = own.std({ color: 0xa65836, roughness: 0.86 });
  const leafMat = own.std({ color: 0x3b6e28, roughness: 0.85 });

  // ---- plinth & courtyard pavers (skirt extends below lowest corner so nothing floats) ----
  const skirt = Math.max(0.4, cy - foot.lo + 0.35);
  B.add(conc, metreUV(box(14.8, skirt, 14.8, 0, -skirt / 2 + 0.05, 0.5), 0.5));
  B.add(pavers, metreUV(box(14.4, 0.06, 6.4, 0, 0.05, 4.6), 0.6));     // yard
  B.add(pavers, metreUV(box(3.4, 0.06, 3.0, 0, 0.03, 9.0), 0.6));      // driveway apron to lane
  B.add(conc, metreUV(box(9.8, 0.18, 8.2, -0.5, 0.08, -2.5), 0.5));    // house plinth
  B.add(conc, metreUV(box(6.0, 0.16, 1.5, -0.5, 0.08, 2.2), 0.5));     // front veranda

  // ---- ground floor (y = 0.16 .. 3.36) ----
  B.add(plaster, metreUV(box(9.2, 3.2, 7.6, -0.5, 1.76, -2.5), 0.35));
  B.add(brick, metreUV(box(9.28, 0.85, 7.68, -0.5, 0.58, -2.5), 0.7)); // brick dado
  // corner pilasters
  for (const sx of [-5.08, 4.08]) for (const sz of [-6.28, 1.28]) {
    B.add(brick, metreUV(box(0.32, 3.2, 0.32, sx, 1.76, sz), 0.8));
  }
  // ground floor front door & veranda windows
  B.add(wood, box(1.15, 2.15, 0.12, -1.0, 1.24, 1.32));
  B.add(iron, box(1.3, 2.22, 0.06, -1.0, 1.27, 1.3));
  for (const wx of [-3.3, 1.9]) {
    B.add(wood, box(1.35, 1.15, 0.12, wx, 1.65, 1.32));
    B.add(glass, box(1.15, 0.95, 0.14, wx, 1.65, 1.33));
    for (let k = -2; k <= 2; k++) B.add(iron, cyl(0.01, 0.01, 1.1, 6, wx + k * 0.24, 1.65, 1.39));
    B.add(conc, box(1.6, 0.1, 0.48, wx, 2.32, 1.52)); // chajja sunshade
  }
  // veranda pillars
  for (const vx of [-3.3, 0.3, 2.3]) B.add(plaster, metreUV(box(0.26, 3.18, 0.26, vx, 1.75, 2.7), 0.6));

  // ---- first floor slab, balcony & upper storey (y = 3.36 .. 6.56) ----
  B.add(conc, metreUV(box(11.6, 0.26, 9.6, 0.3, 3.28, -1.9), 0.45));   // floor slab + balcony + stair landing
  B.add(accentWall, metreUV(box(8.8, 3.1, 7.2, -0.5, 4.91, -2.5), 0.35));
  B.add(wood, box(1.12, 2.1, 0.12, 1.6, 4.46, 1.12));                   // first-floor door
  for (const wx of [-3.1, -0.6]) {
    B.add(wood, box(1.3, 1.15, 0.12, wx, 4.92, 1.12));
    B.add(glass, box(1.1, 0.95, 0.14, wx, 4.92, 1.13));
    B.add(conc, box(1.55, 0.1, 0.48, wx, 5.58, 1.32));
  }
  // balcony iron railing along front & east landing
  B.add(iron, box(11.2, 0.05, 0.05, 0.3, 4.28, 2.84));
  B.add(iron, box(0.05, 0.05, 2.4, -5.25, 4.28, 1.65));
  B.add(iron, box(0.05, 0.05, 2.4, 5.88, 4.28, 1.65));
  for (let bx = -5.2; bx <= 5.8; bx += 0.36) B.add(iron, box(0.025, 0.9, 0.025, bx, 3.82, 2.84));

  // ---- flat roof, parapet & water tank ----
  B.add(conc, metreUV(box(9.4, 0.24, 7.8, -0.5, 6.56, -2.5), 0.45));
  B.add(brick,
    metreUV(box(9.4, 0.86, 0.22, -0.5, 7.1, 1.29), 0.7),
    metreUV(box(9.4, 0.86, 0.22, -0.5, 7.1, -6.29), 0.7),
    metreUV(box(0.22, 0.86, 7.8, -5.09, 7.1, -2.5), 0.7),
    metreUV(box(0.22, 0.86, 7.8, 4.09, 7.1, -2.5), 0.7),
  );
  // black water tank on brick stand
  B.add(brick, box(1.3, 0.45, 1.3, -2.6, 6.88, -3.8));
  B.add(tankMat, cyl(0.58, 0.58, 1.25, 16, -2.6, 7.72, -3.8));
  B.add(tankMat, cyl(0.22, 0.22, 0.14, 12, -2.6, 8.38, -3.8));

  // ---- outside staircase (east side, climbing from yard z=5.2 up to landing z=1.2) ----
  const sxMid = (STAIR_X0 + STAIR_X1) / 2, sxW = STAIR_X1 - STAIR_X0;
  for (let i = 0; i < STEPS; i++) {
    const t0 = i / STEPS, t1 = (i + 1) / STEPS;
    const z = STAIR_Z0 + (STAIR_Z1 - STAIR_Z0) * (t0 + t1) / 2;
    const h = STAIR_Y0 + (STAIR_Y1 - STAIR_Y0) * t1;
    const dz = Math.abs(STAIR_Z1 - STAIR_Z0) / STEPS + 0.02;
    B.add(conc, metreUV(box(sxW, h, dz, sxMid, h / 2, z), 0.8));
  }
  // landing bridge from top step to balcony + handrail
  B.add(conc, metreUV(box(sxW, 0.24, 1.4, sxMid, 3.24, 0.55), 0.7));
  B.add(iron, rod([STAIR_X1 - 0.05, STAIR_Y0 + 0.92, STAIR_Z0], [STAIR_X1 - 0.05, STAIR_Y1 + 0.92, STAIR_Z1], 0.022));
  for (let i = 0; i <= 4; i++) {
    const k = i / 4;
    const pz = STAIR_Z0 + (STAIR_Z1 - STAIR_Z0) * k, py = STAIR_Y0 + (STAIR_Y1 - STAIR_Y0) * k;
    B.add(iron, cyl(0.02, 0.02, 0.95, 6, STAIR_X1 - 0.05, py + 0.47, pz));
  }

  // ---- compound wall & open double iron gate (z = 7.6, gate gap x in [-1.5, 1.5]) ----
  for (const [wx, ww] of [[-4.4, 5.8], [4.4, 5.8]]) {
    B.add(plaster, metreUV(box(ww, 1.55, 0.26, wx, 0.8, 7.6), 0.5));
    B.add(brick, metreUV(box(ww + 0.06, 0.14, 0.34, wx, 1.62, 7.6), 0.8));
  }
  for (const wx of [-7.2, 7.2]) {
    B.add(plaster, metreUV(box(0.26, 1.55, 14.8, wx, 0.8, 0.2), 0.5));
  }
  for (const px of [-1.55, 1.55]) {
    B.add(plaster, metreUV(box(0.45, 2.05, 0.45, px, 1.05, 7.6), 0.6));
    B.add(brick, box(0.54, 0.14, 0.54, px, 2.12, 7.6));
  }
  // gate nameplate: "राजेश निवास • DIGHA"
  const signTex = own.tex(canvasTex(256, 96, (g) => {
    g.fillStyle = '#f6efe2'; g.fillRect(0, 0, 256, 96);
    g.strokeStyle = '#7e2f1b'; g.lineWidth = 6; g.strokeRect(5, 5, 246, 86);
    g.fillStyle = '#2c1e16'; g.font = `bold 24px ${DEVA}`; g.textAlign = 'center'; g.fillText('शर्मा निवास', 128, 42);
    g.fillStyle = '#6c4936'; g.font = `bold 14px ${LATIN}`; g.fillText('DIGHA • PATNA', 128, 70);
  }));
  B.add(own.std({ map: signTex, roughness: 0.65 }), box(0.75, 0.28, 0.04, 2.25, 1.38, 7.75));

  // open iron gate leaves (swung inward so actors walk straight through)
  for (const side of [-1, 1]) {
    const gx = side * 1.48;
    const leaf = box(0.05, 1.65, 1.38, gx, 0.88, 6.86, 0, side * 0.22);
    B.add(iron, leaf);
  }

  // potted plants by the veranda
  for (const px of [-2.3, 0.1, 2.8]) {
    B.add(potMat, cyl(0.22, 0.15, 0.36, 10, px, 0.24, 3.05));
    B.add(leafMat, new THREE.DodecahedronGeometry(0.28, 0).translate(px, 0.56, 3.05));
  }

  B.build(group, own, { name: 'mama house' });

  // ---- OBB colliders (walls & compound wall, leaving gate & stairs open) ----
  const addObb = (lx, lz, hw, hl, ly0 = 0, h = 4) => {
    own.obb(world, f.wx(lx, lz), f.wz(lx, lz), hw, hl, yaw, cy + ly0, h);
  };
  addObb(-0.5, -2.5, 4.7, 3.9, 0, 7.2);   // main house block
  addObb(-4.4, 7.6, 2.9, 0.2, 0, 1.8);    // compound wall left
  addObb(4.4, 7.6, 2.9, 0.2, 0, 1.8);     // compound wall right

  // ---- walk height query for actors climbing stairs & veranda ----
  function heightAt(wx, wz, _y) {
    const [lx, lz] = f.toLocal(wx, wz);
    if (lx < -7.5 || lx > 7.5 || lz < -7.0 || lz > 10.5) return null;
    if (lx >= STAIR_X0 - 0.15 && lx <= STAIR_X1 + 0.15 && lz <= STAIR_Z0 + 0.25 && lz >= 0.0) {
      if (lz <= STAIR_Z1) return cy + STAIR_Y1;
      const t = (STAIR_Z0 - lz) / (STAIR_Z0 - STAIR_Z1);
      return cy + STAIR_Y0 + (STAIR_Y1 - STAIR_Y0) * Math.max(0, Math.min(1, t));
    }
    if (lx >= -5.3 && lx <= 5.95 && lz >= -0.2 && lz <= 2.9 && (_y == null || _y > cy + 2.2)) return cy + STAIR_Y1;
    if (lx >= -4.0 && lx <= 3.0 && lz >= 1.3 && lz <= 3.0) return cy + 0.16;
    if (lz <= 8.5) return cy + 0.08;
    return null;
  }

  const mk = (lx, ly, lz, lyaw = 0) => ({ x: f.wx(lx, lz), y: cy + ly, z: f.wz(lx, lz), yaw: yaw + lyaw });
  const anchors = {
    autoDrop: mk(0.2, 0.04, 10.8, PI / 2),
    cigaretteSpot: mk(2.1, 0.05, 8.9, PI + 0.4),
    gate: mk(0.0, 0.08, 7.6, PI),
    gateInside: mk(0.0, 0.08, 6.1, 0),
    stairsBottom: mk(5.3, STAIR_Y0, 5.45, PI),
    stairsMid: mk(5.3, (STAIR_Y0 + STAIR_Y1) / 2, 3.2, PI),
    stairsTop: mk(5.3, STAIR_Y1, 0.85, -PI / 2),
    upperDoor: mk(1.6, STAIR_Y1, 1.3, 0),
    mamaDoor: mk(-1.0, 0.16, 1.55, 0),
    mamaStart: mk(-0.8, 0.16, 2.2, 0),
    raghuSideReveal: mk(3.6, 0.08, 5.8, -PI / 2),
    hugSpot: mk(0.0, 0.08, 5.4, 0),
    bulletPark: mk(-3.0, 0.08, 5.0, 0.45),
    camStreet: mk(4.4, 1.65, 13.4, -0.5),
    camGate: mk(2.8, 1.65, 10.2, -0.45),
    camStairs: mk(2.1, 2.2, 5.8, -0.8),
    camHug: mk(2.4, 1.48, 5.9, -0.7),
  };

  game?.scene?.add(group);
  return {
    group, anchors, heightAt,
    frame: () => ({ x: cx, y: cy, z: cz, yaw }),
    update() {},
    dispose() {
      group.removeFromParent();
      own.track(group);
      own.dispose();
    },
  };
}
export default buildMamaHouse;
