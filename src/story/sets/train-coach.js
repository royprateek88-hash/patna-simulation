// Story set: an Indian Railways LHB non-AC coach (SETS role) for Act 1 Scenes 1-3 and 5.
// One full coach is built inside and out: cut-out barred windows with raised glass and louvre shutters,
// 3+3 bays of rexine benches (or 2S chair car racks / sleeper berths), caged ceiling fans that spin,
// luggage racks, toilets and the door vestibules, the livery skin (same LHB profile and door positions as
// src/locations/patna-junction/rail-trains.js), bogies and an open door with steps. Plain neighbour coaches
// (instanced shells) make it read as a rake from outside.
//
//   buildTrainCoach(game, place, opts) -> Set
//     place.path [[x,y,z],...] (rail centreline, y = rail top)  -> moving: the coach runs along it
//     place {x,y,z,yaw, door:{x,y,z}}  (a platform from places.js)   -> parked beside the platform, door open
//     opts: { kind: 'chair'|'sleeper', speed (m/s), start (m along the path), loop, neighbours, label,
//             doorSide: 1|-1, trackSide, railY, dressing (bags on racks), quality }
//   Set: group, anchors (world, refreshed every update), local (coach-space anchors), frame(), update(dt, t),
//        dispose(), mount(obj, anchorName | {x,y,z,yaw}), toWorld(local), setSpeed(v), park(place), run(place),
//        setDoor(0..1), moving, speed, distance
//
// Coach space: origin on the rail top at the coach centre, +z = direction of travel (front), +x = left.
import * as THREE from 'three';
import { Owned, Batch, box, cyl, rod, rbox, metreUV, canvasTex, speckle, groundFn, place as placeGeo, DEVA, LATIN, rng, TAU, tint } from './kit.js';

const L = 22.3, HALF = L / 2;               // LHB body length (rail-tex.js COACH.L)
const PITCH = 23.54, BOGIE = 7.45;           // coupled pitch and bogie centres (rail-trains.js)
const FY = 1.30;                             // floor top above rail top
const WO = 1.62, WI = 1.50;                  // outer skin and inner lining half-widths
const SOLE = 1.12, CANT = 3.28;              // solebar and cantrail heights
const SILL = 2.12, HEAD = 2.82;              // window opening
const BAYS = 8, BAY = 2.0, B0 = -8.0;        // passenger bays from z -8 to +8
const WIN = 1.1;                             // window width
const DOOR_Z = HALF - 0.94, DOOR_W = 0.78, DOOR_TOP = FY + 1.9;
const AISLE0 = 0.38, AISLE1 = 0.92;          // aisle between the main bays (-x) and the side seats (+x)
const PROFILE = [[1.62, 3.28], [1.57, 3.52], [1.44, 3.73], [1.2, 3.88], [0.8, 3.98], [0.4, 4.02], [0, 4.04]];
const CEIL = [[1.5, 3.05], [1.42, 3.3], [1.22, 3.47], [0.7, 3.56], [0, 3.58]];

// ---------------------------------------------------------------- textures
function liveryTex(label, kind) {
  // side sheet: u along the body as seen from that side, v from the solebar (0) to the cantrail (1)
  return canvasTex(2048, 256, (g, W, H) => {
    const R = rng(label.length * 31 + 7), px = W / L, y = (h) => H - (h - SOLE) / (CANT - SOLE) * H;
    g.fillStyle = '#8d1a1e'; g.fillRect(0, 0, W, H);                                  // IR red
    g.fillStyle = '#7a1418'; g.fillRect(0, y(1.55), W, y(SOLE) - y(1.55));            // darker skirt
    g.fillStyle = '#cbc5b6'; g.fillRect(0, y(HEAD + 0.12), W, y(SILL - 0.16) - y(HEAD + 0.12));   // window band
    g.fillStyle = '#e0b43a'; g.fillRect(0, y(SILL - 0.16), W, 5); g.fillRect(0, y(HEAD + 0.12) - 5, W, 5);
    speckle(g, W, H, 9000, 0.08, 2, R);
    const win = (zc, w, top, bot, frost) => {   // painted glass: shows on the plain neighbour coaches
      const x0 = (zc - w / 2) * px, x1 = (zc + w / 2) * px;
      g.fillStyle = '#3a3d40'; g.fillRect(x0 - 4, y(top) - 4, x1 - x0 + 8, y(bot) - y(top) + 8);
      const gr = g.createLinearGradient(0, y(top), 0, y(bot)); gr.addColorStop(0, frost ? '#9aa2a4' : '#55636c'); gr.addColorStop(1, frost ? '#7e8689' : '#1d252b');
      g.fillStyle = gr; g.fillRect(x0, y(top), x1 - x0, y(bot) - y(top));
      if (!frost) { g.fillStyle = 'rgba(20,20,20,0.75)'; for (let k = 1; k < 5; k++) g.fillRect(x0, y(bot) + (y(top) - y(bot)) * k / 5, x1 - x0, 3); }
    };
    for (let b = 0; b < BAYS; b++) win(HALF + B0 + BAY * (b + 0.5), WIN, HEAD, SILL);
    for (const zc of [HALF - 8.75, HALF + 8.75]) win(zc, 0.5, HEAD - 0.1, SILL + 0.2, true);   // toilets
    for (const zc of [0.94, L - 0.94]) {   // doors
      const x0 = (zc - DOOR_W / 2) * px, x1 = (zc + DOOR_W / 2) * px;
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x0 - 3, y(DOOR_TOP) - 3, x1 - x0 + 6, y(SOLE) - y(DOOR_TOP) + 3);
      g.fillStyle = '#86181c'; g.fillRect(x0, y(DOOR_TOP), x1 - x0, y(SOLE) - y(DOOR_TOP));
      g.fillStyle = '#2a2f33'; g.fillRect(x0 + 0.17 * px, y(DOOR_TOP - 0.18), 0.44 * px, y(SILL + 0.1) - y(DOOR_TOP - 0.18));
      g.fillStyle = '#d8d8d0'; g.fillRect(x1 - 0.12 * px, y(FY + 0.95), 4, 26);
    }
    g.fillStyle = '#f3efe2'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = `bold 30px ${LATIN}`; g.fillText(label, 2.0 * px, y(1.55)); g.fillText(label, (L - 3.0) * px, y(1.55));
    g.font = `bold 15px ${LATIN}`; g.fillText(kind === 'sleeper' ? 'SLEEPER CLASS' : 'SECOND SITTING', 7.2 * px, y(1.6));
    g.fillText('ECR  LHB  ' + (21000 + Math.floor(R() * 8000)) + '   PNBE', 7.2 * px, y(1.4));
    g.font = `bold 20px ${DEVA}`; g.fillText(kind === 'sleeper' ? 'शयनयान' : 'द्वितीय श्रेणी', 13.2 * px, y(1.55));
    // destination board: PATNA JN
    g.fillStyle = '#f4f1e6'; g.fillRect(9.6 * px, y(HEAD + 0.5), 3.1 * px, 30); g.fillStyle = '#1b2a6a'; g.font = `bold 18px ${LATIN}`; g.textAlign = 'center';
    g.fillText('DELHI  -  PATNA JN', 11.15 * px, y(HEAD + 0.5) + 15);
    const gr = g.createLinearGradient(0, y(1.6), 0, H); gr.addColorStop(0, 'rgba(40,30,20,0)'); gr.addColorStop(1, 'rgba(40,30,20,0.55)');
    g.fillStyle = gr; g.fillRect(0, y(1.6), W, H - y(1.6));
  });
}
function floorTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6d6a63'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, 0.22, 1.6);
    g.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * 8; x < w; x += 16) g.fillRect(x, y, 4, 4);   // anti-slip studs
  }, { repeat: true });
}
function laminateTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d9cfb8'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(150,120,80,${Math.random() * 0.05})`; g.fillRect(0, Math.random() * h, w, 1 + Math.random() * 3); }
    speckle(g, w, h, 3000, 0.06, 1.5);
    g.fillStyle = 'rgba(90,70,40,0.25)'; g.fillRect(0, 0, w, 2);   // panel joint
  }, { repeat: true });
}
function rexineTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#2d4d86'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2500, 0.1, 1.5);
    g.strokeStyle = 'rgba(15,25,50,0.5)'; g.lineWidth = 2; for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  }, { repeat: true });
}
function signTex() {
  // atlas: 0 berth / seat number plates, 1 no-smoking, 2 coach plate, 3 emergency window, 4 toilet
  return canvasTex(512, 256, (g) => {
    g.fillStyle = '#f2efe6'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#1d2d6b'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#fff'; g.font = `bold 46px ${LATIN}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('33  34  35', 128, 44); g.font = `bold 26px ${DEVA}`; g.fillText('सीट संख्या', 128, 96);
    g.fillStyle = '#fff'; g.fillRect(256, 0, 256, 128); g.strokeStyle = '#c4161c'; g.lineWidth = 9; g.beginPath(); g.arc(320, 64, 44, 0, TAU); g.stroke();
    g.fillStyle = '#222'; g.fillRect(292, 58, 56, 12); g.fillStyle = '#c4161c'; g.save(); g.translate(320, 64); g.rotate(-0.78); g.fillRect(-44, -5, 88, 10); g.restore();
    g.fillStyle = '#222'; g.font = `bold 22px ${DEVA}`; g.fillText('धूम्रपान', 430, 44); g.fillText('निषेध', 430, 74); g.font = `bold 16px ${LATIN}`; g.fillText('NO SMOKING', 430, 104);
    g.fillStyle = '#8d1a1e'; g.fillRect(0, 128, 256, 128); g.fillStyle = '#fff'; g.font = `bold 64px ${LATIN}`; g.fillText('S4', 128, 180); g.font = `bold 18px ${LATIN}`; g.fillText('PNBE  12394', 128, 232);
    g.fillStyle = '#c4161c'; g.fillRect(256, 128, 128, 128); g.fillStyle = '#fff'; g.font = `bold 15px ${LATIN}`; g.fillText('EMERGENCY', 320, 175); g.fillText('WINDOW', 320, 197); g.font = `bold 15px ${DEVA}`; g.fillText('आपात खिड़की', 320, 222);
    g.fillStyle = '#e8e4d8'; g.fillRect(384, 128, 128, 128); g.fillStyle = '#123'; g.font = `bold 20px ${LATIN}`; g.fillText('TOILET', 448, 175); g.font = `bold 22px ${DEVA}`; g.fillText('शौचालय', 448, 210);
  });
}
const atlasUV = (g, cell) => {   // map a plane's uv into one atlas cell [u0, v0, u1, v1]
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, cell[0] + uv.getX(i) * (cell[2] - cell[0]), cell[1] + uv.getY(i) * (cell[3] - cell[1]));
  return g;
};
const CELL = { seat: [0, 0.5, 0.5, 1], smoke: [0.5, 0.5, 1, 1], plate: [0, 0, 0.5, 0.5], emergency: [0.5, 0, 0.75, 0.5], toilet: [0.75, 0, 1, 0.5] };

// ---------------------------------------------------------------- geometry helpers
// side wall in the (z, y) plane with rectangular holes; side = +1 (left, +x) or -1, facing outward (out = 1) or in
function wallWithHoles(side, x, z0, z1, y0, y1, holes, outward) {
  const s = new THREE.Shape(), u = (z) => -side * z * (outward ? 1 : -1);
  // openings reaching the bottom edge (doors) become notches in the outline, the rest are holes
  const notches = holes.filter((h) => h[2] <= y0 + 1e-3).sort((p, q) => p[0] - q[0]);
  const pts = [[z0, y0]];
  for (const [a, b, , d] of notches) pts.push([a, y0], [a, d], [b, d], [b, y0]);
  pts.push([z1, y0], [z1, y1], [z0, y1]);
  pts.forEach(([z, y], i) => (i ? s.lineTo(u(z), y) : s.moveTo(u(z), y)));
  for (const [a, b, c, d] of holes) {
    if (c <= y0 + 1e-3) continue; const h = new THREE.Path(); h.moveTo(u(a), c); h.lineTo(u(a), d); h.lineTo(u(b), d); h.lineTo(u(b), c); h.closePath(); s.holes.push(h); }
  const g = new THREE.ShapeGeometry(s);
  // shape plane (u, y, 0) facing +z -> rotate so it faces +-x
  const outN = side * (outward ? 1 : -1);
  g.rotateY(outN > 0 ? Math.PI / 2 : -Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}
// sweep a 2D cross-section (half profile mirrored) along z
function sweep(half, z0, z1, inward) {
  const full = half.map(([x, y]) => [x, y]).concat(half.slice(0, -1).reverse().map(([x, y]) => [-x, y]));
  const pos = [], uv = []; let arc = 0;
  for (let i = 1; i < full.length; i++) {
    const [ax, ay] = full[i - 1], [bx, by] = full[i], l = Math.hypot(bx - ax, by - ay);
    const A = [ax, ay, z0], B = [bx, by, z0], C = [bx, by, z1], D = [ax, ay, z1];
    const quad = inward ? [A, B, C, A, C, D] : [A, C, B, A, D, C];
    const uvq = inward ? [[arc, z0], [arc + l, z0], [arc + l, z1], [arc, z0], [arc + l, z1], [arc, z1]] : [[arc, z0], [arc + l, z1], [arc + l, z0], [arc, z0], [arc, z1], [arc + l, z1]];
    for (const p of quad) pos.push(...p); for (const t of uvq) uv.push(...t);
    arc += l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
function endCap(half, z, facing, yBase) {
  const full = half.map(([x, y]) => [x, y]).concat(half.slice(0, -1).reverse().map(([x, y]) => [-x, y]));
  const s = new THREE.Shape(); s.moveTo(full[0][0], yBase);
  for (const [x, y] of full) s.lineTo(x, y);
  s.lineTo(full[full.length - 1][0], yBase); s.closePath();
  const g = new THREE.ShapeGeometry(s);
  if (facing < 0) g.rotateY(Math.PI);
  return g.translate(0, 0, z);
}

// ---------------------------------------------------------------- the coach
function coachInterior(own, M, kind, R) {
  const b = new Batch();
  const holes = [];
  for (let i = 0; i < BAYS; i++) { const zc = B0 + BAY * (i + 0.5); holes.push([zc - WIN / 2, zc + WIN / 2, SILL, HEAD]); }
  const toiletHoles = [[8.5, 9.0, SILL + 0.2, HEAD - 0.1], [-9.0, -8.5, SILL + 0.2, HEAD - 0.1]];
  const doorHole = (zc) => [zc - DOOR_W / 2, zc + DOOR_W / 2, SOLE - 0.18, DOOR_TOP];
  const doors = { front: DOOR_Z, back: -DOOR_Z };
  // ---- shell: outer skin (livery) with real openings, inner lining, roof, ends
  for (const side of [1, -1]) {
    // every door opening is cut; closed doors get a leaf (below), the open one swings in
    const h = [...holes, ...toiletHoles, doorHole(doors.front), doorHole(doors.back)];
    const outer = wallWithHoles(side, side * WO, -HALF, HALF, SOLE, CANT, h, true);
    // livery uv: u along the body as seen from this side
    const p = outer.attributes.position, uv = outer.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, side > 0 ? (HALF - p.getZ(i)) / L : (p.getZ(i) + HALF) / L, (p.getY(i) - SOLE) / (CANT - SOLE));
    b.add(M.livery, outer);
    const inner = metreUV(wallWithHoles(side, side * WI, -HALF + 0.05, HALF - 0.05, FY - 0.02, 3.06, h, false), 0.5);
    b.add(M.lining, inner);
    // window and door reveals (between skin and lining)
    for (const [a, c, y0, y1] of h) {
      const zc = (a + c) / 2, w = c - a, xr = side * (WI + WO) / 2, d = WO - WI;
      b.add(M.frame, box(d + 0.02, 0.04, w + 0.04, xr, y0 - 0.02, zc), box(d + 0.02, 0.04, w + 0.04, xr, y1 + 0.02, zc),
        box(d + 0.02, y1 - y0, 0.04, xr, (y0 + y1) / 2, a - 0.02), box(d + 0.02, y1 - y0, 0.04, xr, (y0 + y1) / 2, c + 0.02));
    }
  }
  b.add(M.roof, sweep(PROFILE, -HALF, HALF, false));
  b.add(M.ceiling, metreUV(sweep(CEIL, -HALF + 0.05, HALF - 0.05, true), 0.5));
  b.add(M.chassis, box(2 * WO, 0.06, L, 0, SOLE + 0.03, 0));                       // solebar / underside
  b.add(M.floor, metreUV(box(2 * WI, 0.04, L - 0.1, 0, FY - 0.02, 0), 0.5));
  for (const s of [1, -1]) {
    b.add(M.endWall, endCap(PROFILE, s * HALF, s, SOLE));
    // gangway bellows + fall plate
    b.add(M.rubber, box(1.3, 2.25, 0.42, 0, FY + 1.1, s * (HALF + 0.2)));
    b.add(M.chassis, box(0.5, 0.18, 0.3, 0, 0.92, s * (HALF + 0.45)));             // CBC coupler head
  }
  // ---- toilets (main side, both ends) and wash basins (side-seat side)
  for (const s of [1, -1]) {
    const z0 = s * 8.0, z1 = s * 9.6, zm = (z0 + z1) / 2, len = Math.abs(z1 - z0);
    b.add(M.lining, metreUV(box(0.05, 3.06 - FY, len, AISLE0 - 0.08, (FY + 3.06) / 2, zm), 0.5));    // toilet front wall
    b.add(M.lining, metreUV(box(WI + AISLE0 - 0.08, 3.06 - FY, 0.05, (-WI + AISLE0 - 0.08) / 2, (FY + 3.06) / 2, z0), 0.5));
    b.add(M.lining, metreUV(box(WI + AISLE0 - 0.08, 3.06 - FY, 0.05, (-WI + AISLE0 - 0.08) / 2, (FY + 3.06) / 2, z1), 0.5));
    b.add(M.door, box(0.03, 1.85, 0.62, AISLE0 - 0.05, FY + 0.93, zm));             // toilet door
    b.add(M.steel, box(0.04, 0.03, 0.12, AISLE0 - 0.03, FY + 1.0, zm - s * 0.22));
    b.add(M.sign, atlasUV(new THREE.PlaneGeometry(0.22, 0.22).rotateY(Math.PI / 2).translate(AISLE0 - 0.02, FY + 1.6, zm), CELL.toilet));
    // wash basin + mirror opposite
    b.add(M.steel, box(0.42, 0.14, 0.5, WI - 0.22, FY + 0.85, zm), box(0.06, 0.8, 0.06, WI - 0.1, FY + 0.4, zm));
    b.add(M.mirror, box(0.01, 0.5, 0.42, WI - 0.01, FY + 1.35, zm));
    // vestibule partition with the passage (x AISLE0-0.05 .. AISLE1+0.1) and the gangway end wall
    const zp = z1 + s * 0.02;
    b.add(M.lining, metreUV(box(WI - AISLE1 - 0.1, 3.06 - FY, 0.05, (WI + AISLE1 + 0.1) / 2, (FY + 3.06) / 2, zp), 0.5));
    b.add(M.lining, metreUV(box(AISLE1 + 0.1 - AISLE0 + 0.05, 3.06 - FY - 2.05, 0.05, (AISLE0 - 0.05 + AISLE1 + 0.1) / 2, FY + 2.05 + (3.06 - FY - 2.05) / 2, zp), 0.5));
    const ze = s * (HALF - 0.08);
    for (const [x0, x1] of [[-WI, -0.55], [0.55, WI]]) b.add(M.lining, metreUV(box(x1 - x0, 3.06 - FY, 0.04, (x0 + x1) / 2, (FY + 3.06) / 2, ze), 0.5));
    b.add(M.lining, metreUV(box(1.1, 3.06 - FY - 2.0, 0.04, 0, FY + 2.0 + (3.06 - FY - 2.0) / 2, ze), 0.5));
    b.add(M.floor, metreUV(box(1.1, 0.03, 0.4, 0, FY, s * (HALF + 0.1)), 0.5));    // gangway plate
    b.add(M.sign, atlasUV(new THREE.PlaneGeometry(0.5, 0.5).rotateY(s > 0 ? Math.PI : 0).translate(-0.9, FY + 1.85, z0 - s * 0.03), CELL.smoke));
  }
  // ---- bays
  const seatTop = FY + 0.45, bench = [];
  const benchAt = (x0, x1, zBack, facing, side) => {   // facing +1: occupants face +z
    const w = x1 - x0, xc = (x0 + x1) / 2, d = 0.48, zc = zBack + facing * (d / 2 + 0.06);
    b.add(M.rexine, metreUV(rbox(w - 0.04, 0.1, d, 0.035).translate(xc, seatTop - 0.05, zc), 1.5));
    b.add(M.rexine, metreUV(placeGeo(rbox(w - 0.04, 0.62, 0.09, 0.035), xc, seatTop + 0.36, zBack + facing * 0.08, facing * -0.12, 0, 0), 1.5));
    b.add(M.steel, box(w, 0.04, d, xc, seatTop - 0.12, zc), box(0.04, seatTop - FY - 0.12, 0.04, x0 + 0.05, (FY + seatTop - 0.12) / 2, zc + facing * 0.16),
      box(0.04, seatTop - FY - 0.12, 0.04, x1 - 0.05, (FY + seatTop - 0.12) / 2, zc + facing * 0.16));
    b.add(M.trim, box(w, 1.05, 0.03, xc, FY + 0.53, zBack + facing * 0.015));         // back panel (shared with the next bay)
    bench.push({ x0, x1, zc, facing, side });
  };
  for (let i = 0; i < BAYS; i++) {
    const za = B0 + BAY * i, zb = za + BAY, zc = (za + zb) / 2;
    benchAt(-WI, AISLE0, za, 1, 'main'); benchAt(-WI, AISLE0, zb, -1, 'main');
    benchAt(AISLE1, WI, za, 1, 'side'); benchAt(AISLE1, WI, zb, -1, 'side');
    // small fold-down table under the main window, bottle holder, coat hooks
    b.add(M.trim, box(0.32, 0.03, 0.5, -WI + 0.17, FY + 0.72, zc), box(0.05, 0.12, 0.05, -WI + 0.03, FY + 0.65, zc));
    b.add(M.steel, cyl(0.012, 0.012, 0.05, 6, -WI + 0.03, FY + 1.5, zc - 0.4, 0, 0, Math.PI / 2));
    b.add(M.sign, atlasUV(new THREE.PlaneGeometry(0.24, 0.12).rotateY(Math.PI / 2).translate(-WI + 0.01, HEAD + 0.12, zc), CELL.seat));
    if (i === 3) b.add(M.sign, atlasUV(new THREE.PlaneGeometry(0.22, 0.22).rotateY(-Math.PI / 2).translate(WI - 0.01, HEAD + 0.16, zc), CELL.emergency));
    // window furniture: horizontal bars, lower sill, glass shutter (raised or down), louvre shutter
    for (const side of [1, -1]) {
      const xi = side * (WI - 0.015);
      for (let k = 1; k <= 4; k++) b.add(M.steel, rod([xi, SILL + (HEAD - SILL) * k / 5, zc - WIN / 2], [xi, SILL + (HEAD - SILL) * k / 5, zc + WIN / 2], 0.009, 6));
      b.add(M.trim, box(0.09, 0.03, WIN + 0.06, side * (WI - 0.04), SILL - 0.01, zc));
      const pick = R();
      const xg = side * (WI + 0.04), hW = HEAD - SILL;
      const glassUp = i === 4 && side < 0 ? true : pick < 0.55;   // Raghu's window: glass up, open to the morning
      const louvre = !glassUp && pick > 0.88;
      if (glassUp) b.add(M.glass, box(0.008, hW * 0.42, WIN - 0.02, xg, HEAD - hW * 0.21 + 0.02, zc));
      else b.add(M.glass, box(0.008, hW - 0.02, WIN - 0.02, xg, (SILL + HEAD) / 2, zc));
      b.add(M.frame, box(0.03, 0.03, WIN, xg, glassUp ? HEAD - hW * 0.42 + 0.02 : SILL + 0.015, zc));
      if (louvre) for (let k = 0; k < 9; k++) b.add(M.frame, placeGeo(new THREE.BoxGeometry(0.006, 0.07, WIN - 0.02), side * (WI + 0.075), SILL + 0.06 + k * (hW - 0.1) / 8, zc, 0, 0, side * 0.5));
    }
    // ceiling fans: two per bay over the main bench, one over the side seats every other bay
    // (blades are instanced and spun in update)
  }
  // luggage racks (2S) or berths (sleeper)
  if (kind === 'sleeper') {
    for (let i = 0; i < BAYS; i++) {
      const za = B0 + BAY * i, zb = za + BAY;
      for (const [z, f] of [[za, 1], [zb, -1]]) {
        const zc = z + f * 0.36;
        for (const yb of [FY + 1.12, FY + 1.92]) {   // middle (open) and upper berths across the bay
          b.add(M.rexine, metreUV(rbox(1.86, 0.07, 0.6, 0.03).translate((-WI + AISLE0) / 2, yb, zc), 1.5));
          b.add(M.steel, box(1.86, 0.03, 0.6, (-WI + AISLE0) / 2, yb - 0.05, zc));
          b.add(M.steel, rod([AISLE0 - 0.05, yb - 0.02, zc + f * 0.28], [AISLE0 - 0.05, yb + 0.62, z + f * 0.02], 0.006, 5));   // hanging chain
        }
      }
      b.add(M.rexine, metreUV(rbox(0.56, 0.07, 1.86, 0.03).translate((AISLE1 + WI) / 2, FY + 1.92, (za + zb) / 2), 1.5));   // side upper
      b.add(M.steel, box(0.56, 0.03, 1.86, (AISLE1 + WI) / 2, FY + 1.87, (za + zb) / 2));
      for (let k = 0; k < 3; k++) b.add(M.steel, box(0.3, 0.025, 0.06, AISLE1 + 0.2, FY + 0.7 + k * 0.42, zb - 0.12));   // ladder rungs
    }
  } else {
    for (const side of [1, -1]) {
      const x0 = side * (WI - 0.02), x1 = side * (WI - 0.44), y = FY + 1.86;
      for (const xr of [x0, (x0 + x1) / 2, x1]) b.add(M.steel, rod([xr, y, B0 + 0.05], [xr, y, -B0 - 0.05], 0.011, 6));
      b.add(M.steel, rod([x1, y + 0.1, B0 + 0.05], [x1, y + 0.1, -B0 - 0.05], 0.011, 6));
      for (let i = 0; i <= BAYS * 2; i++) {
        const z = B0 + 0.05 + (BAY * BAYS - 0.1) * i / (BAYS * 2);
        b.add(M.steel, rod([x0, y + 0.22, z], [x1, y + 0.1, z], 0.012, 5), rod([x1, y + 0.1, z], [x1, y, z], 0.01, 5), rod([x0, y, z], [x1, y, z], 0.01, 5));
      }
    }
  }
  // ceiling fan cages + motors, light fittings, grab handles
  const fans = [];
  for (let i = 0; i < BAYS; i++) {
    const zc = B0 + BAY * (i + 0.5);
    for (const [x, z] of [[-0.6, zc - 0.5], [-0.6, zc + 0.5], ...(i % 2 ? [] : [[AISLE1 + 0.15, zc]])]) {
      const y = 3.36;
      fans.push([x, y - 0.16, z]);
      b.add(M.fanBody, cyl(0.03, 0.03, 0.14, 8, x, y - 0.07, z), cyl(0.075, 0.065, 0.06, 14, x, y - 0.17, z));
      for (const [r, yy] of [[0.24, y - 0.12], [0.24, y - 0.22], [0.14, y - 0.26]]) b.add(M.fanBody, new THREE.TorusGeometry(r, 0.005, 4, 24).rotateX(Math.PI / 2).translate(x, yy, z));
      for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; b.add(M.fanBody, rod([x + Math.cos(a) * 0.24, y - 0.12, z + Math.sin(a) * 0.24], [x + Math.cos(a) * 0.14, y - 0.26, z + Math.sin(a) * 0.14], 0.004, 3)); }
    }
    // tube light on the cove each side
    for (const side of [1, -1]) b.add(M.tube, box(0.05, 0.05, 1.2, side * 1.3, 3.33, zc));
    b.add(M.steel, rod([AISLE0 + 0.02, 3.3, zc - 0.9], [AISLE0 + 0.02, 3.3, zc + 0.9], 0.012, 6));
  }
  // closed exterior door leaves (the open one is a separate pivoting mesh)
  return { b, fans, bench };
}

function chassisGeo(b, M) {
  b.add(M.chassis, box(2.1, 0.5, L - 1.2, 0, 0.88, 0));
  for (const [z, l] of [[-5.2, 1.8], [-1.8, 1.2], [1.6, 2.2], [5.0, 1.4]]) b.add(M.chassis, box(1.6, 0.36, l, 0, 0.8, z));
  for (const bz of [-BOGIE, BOGIE]) {
    for (const s of [-1, 1]) {
      b.add(M.bogie, box(0.18, 0.3, 3.1, s * 1.0, 0.57, bz));
      b.add(M.spring, cyl(0.13, 0.13, 0.22, 10, s * 1.0, 0.84, bz));
      b.add(M.damper, box(0.1, 0.1, 0.36, s * 1.22, 0.62, bz + 0.9));
      for (const az of [-1.28, 1.28]) {
        b.add(M.wheel, cyl(0.4575, 0.4575, 0.12, 18, s * 0.79, 0.4575, bz + az, 0, 0, Math.PI / 2));
        b.add(M.bogie, box(0.2, 0.18, 0.3, s * 1.0, 0.46, bz + az));
      }
    }
    b.add(M.bogie, box(2.2, 0.18, 0.5, 0, 0.69, bz));
    for (const az of [-1.28, 1.28]) b.add(M.wheel, cyl(0.08, 0.08, 1.7, 8, 0, 0.4575, bz + az, 0, 0, Math.PI / 2));
  }
  for (const s of [-1, 1]) b.add(M.roof, box(1.35, 0.32, 2.1, 0, 4.0, s * (HALF - 2.2)));   // roof vents / AC-less ventilators
}

// ---------------------------------------------------------------- materials
function materials(own, label, kind) {
  const std = (o) => own.std(o);
  const warm = 0x1c140c;    // faint warm emissive fill: the cabin never drops to black away from the windows
  const M = {
    livery: std({ map: own.tex(liveryTex(label, kind)), roughness: 0.45, metalness: 0.25 }),
    lining: std({ map: own.tex(laminateTex()), roughness: 0.55, emissive: warm, emissiveIntensity: 1 }),
    ceiling: std({ color: 0xf0ece2, roughness: 0.8, emissive: warm, emissiveIntensity: 1.2 }),
    floor: std({ map: own.tex(floorTex()), roughness: 0.7, emissive: warm, emissiveIntensity: 0.6 }),
    rexine: std({ map: own.tex(rexineTex()), roughness: 0.45, emissive: 0x0a0c14 }),
    trim: std({ color: 0x8a8070, roughness: 0.6, emissive: warm, emissiveIntensity: 0.6 }),
    steel: std({ color: 0xbfc3c6, metalness: 0.85, roughness: 0.32, envMapIntensity: 0.8 }),
    frame: std({ color: 0x7d8286, metalness: 0.7, roughness: 0.4 }),
    glass: std({ color: 0x9fb4b8, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 1.4, side: THREE.DoubleSide }),
    mirror: std({ color: 0xc8ccd0, metalness: 1, roughness: 0.06, envMapIntensity: 1.2 }),
    door: std({ color: 0x9a8e78, roughness: 0.6 }),
    roof: std({ color: 0x8e9396, metalness: 0.5, roughness: 0.55 }),
    endWall: std({ color: 0x5a5d60, roughness: 0.7 }),
    rubber: std({ color: 0x151515, roughness: 0.9 }),
    chassis: std({ color: 0x2b2c2e, roughness: 0.75, metalness: 0.3 }),
    bogie: std({ color: 0x26282a, roughness: 0.7, metalness: 0.4 }),
    spring: std({ color: 0x3b2a20, roughness: 0.6 }),
    damper: std({ color: 0x7a1a1a, roughness: 0.5 }),
    wheel: std({ color: 0x6a6d70, roughness: 0.35, metalness: 0.8 }),
    fanBody: std({ color: 0x2f3f52, roughness: 0.45, metalness: 0.4 }),
    blade: std({ color: 0xd8d4c8, roughness: 0.5, side: THREE.DoubleSide }),
    tube: std({ color: 0xffffff, emissive: 0xfff2dc, emissiveIntensity: 0.35, roughness: 0.3 }),
    sign: std({ map: own.tex(signTex()), roughness: 0.5, emissive: warm }),
    luggage: std({ vertexColors: true, roughness: 0.7 }),
  };
  M.sign.map.colorSpace = THREE.SRGBColorSpace;
  return M;
}

// ---------------------------------------------------------------- path following
class RailPath {
  constructor(pts, ground) {
    this.p = pts.map((q) => {
      if (q.length >= 3) return [q[0], Number.isFinite(q[1]) ? q[1] : ground(q[0], q[2]) + 0.32, q[2]];
      return [q[0], ground(q[0], q[1]) + 0.32, q[1]];
    });
    this.cum = [0];
    for (let i = 1; i < this.p.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(this.p[i][0] - this.p[i - 1][0], this.p[i][2] - this.p[i - 1][2]));
    this.len = this.cum[this.cum.length - 1];
  }
  at(s, out) {
    // beyond the ends: extend straight so a coach never folds back on itself
    const n = this.p.length;
    let i0, i1, t;
    if (s <= 0) { i0 = 0; i1 = 1; t = s / (this.cum[1] || 1); }
    else if (s >= this.len) { i0 = n - 2; i1 = n - 1; t = 1 + (s - this.len) / ((this.cum[n - 1] - this.cum[n - 2]) || 1); }
    else { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.cum[m] <= s) lo = m; else hi = m; } i0 = lo; i1 = hi; t = (s - this.cum[lo]) / ((this.cum[hi] - this.cum[lo]) || 1); }
    const a = this.p[i0], b = this.p[i1];
    out.x = a[0] + (b[0] - a[0]) * t; out.y = a[1] + (b[1] - a[1]) * t; out.z = a[2] + (b[2] - a[2]) * t;
    return out;
  }
}

// ---------------------------------------------------------------- build
export async function buildTrainCoach(game, place = {}, opts = {}) {
  const own = new Owned(), world = game?.world, ground = groundFn(world);
  const quality = opts.quality || game?.quality || {};
  const kind = opts.kind || place.kind || 'chair', label = opts.label || (kind === 'sleeper' ? 'S4' : 'D3');
  const R = rng(1402);
  const M = materials(own, label, kind);
  const group = new THREE.Group(); group.name = 'story:trainCoach';
  const body = new THREE.Group(); body.name = 'coach'; group.add(body);   // sways inside group
  const { b, fans } = coachInterior(own, M, kind, R);
  chassisGeo(b, M);
  // luggage dressing on the racks / under the benches: a few bags and a bedroll (one vertex-coloured mesh)
  if (opts.dressing !== false) {
    const bags = [];
    for (let i = 0; i < 14; i++) {
      const side = R() < 0.5 ? 1 : -1, z = B0 + 0.4 + R() * (BAY * BAYS - 0.8), w = 0.3 + R() * 0.35, h = 0.18 + R() * 0.2;
      if (Math.abs(z - (B0 + BAY * 4.5)) < 1.4 && side < 0) continue;   // keep Raghu's bay clear for the cameras
      const g = kind === 'sleeper' ? rbox(w, h, 0.4, 0.05).translate(side > 0 ? 1.2 : -0.6, FY + 0.06 + h / 2, z) : rbox(0.36, h, w, 0.05).translate(side * (WI - 0.24), FY + 1.88 + h / 2 + 0.02, z);
      bags.push(tint(g, [0x3a3f6a, 0x6a2a2a, 0x2f2f2f, 0x5a4a2a, 0x2a5a4a, 0x7a5a3a][(R() * 6) | 0]));
    }
    b.add(M.luggage, ...bags);
  }
  const meshes = b.build(body, own, { name: 'coach', shadow: false, receive: false });
  for (const m of meshes) if (m.material === M.glass) m.renderOrder = 2;
  // spinning fan blades (three per fan, instanced)
  const bladeGeo = own.geo(new THREE.BoxGeometry(0.2, 0.006, 0.055).translate(0.12, 0, 0));
  const blades = new THREE.InstancedMesh(bladeGeo, M.blade, fans.length * 3); blades.name = 'fan blades';
  body.add(blades);
  const fanPhase = fans.map(() => R() * TAU), fanSpeed = fans.map(() => 9 + R() * 4);
  const _o = new THREE.Object3D();
  const poseFans = (t) => {
    fans.forEach(([x, y, z], i) => { for (let k = 0; k < 3; k++) { _o.position.set(x, y, z); _o.rotation.set(0, fanPhase[i] + t * fanSpeed[i] + k * TAU / 3, 0.08); _o.updateMatrix(); blades.setMatrixAt(i * 3 + k, _o.matrix); } });
    blades.instanceMatrix.needsUpdate = true;
  };
  poseFans(0);
  // the opening door: a leaf on a hinge in each door opening; only the chosen one opens
  const leafGeo = own.geo(metreUV(box(0.05, DOOR_TOP - SOLE + 0.14, DOOR_W, 0, 0, -DOOR_W / 2), 1));
  const leaves = [];
  for (const side of [1, -1]) for (const zc of [DOOR_Z, -DOOR_Z]) {
    const hinge = new THREE.Group(); hinge.position.set(side * (WO - 0.03), (DOOR_TOP + SOLE - 0.14) / 2, zc + DOOR_W / 2);
    const leaf = new THREE.Mesh(leafGeo, M.door); leaf.name = 'door leaf'; hinge.add(leaf);
    body.add(hinge); leaves.push({ side, zc, hinge });
  }
  // steps below the door openings (fixed footboards both sides at both ends, like the real LHB)
  const sb = new Batch();
  for (const side of [1, -1]) for (const zc of [DOOR_Z, -DOOR_Z]) {
    sb.add(M.steel, box(0.32, 0.04, DOOR_W, side * (WO - 0.1), SOLE - 0.22, zc), box(0.2, 0.035, DOOR_W, side * (WO - 0.05), 0.66, zc));
    sb.add(M.chassis, box(0.02, FY - 0.92, DOOR_W, side * (WO - 0.27), (FY + 0.92) / 2, zc));
    sb.add(M.chassis, box(0.04, SOLE - 0.62, 0.04, side * (WO + 0.15), (SOLE + 0.62) / 2, zc - DOOR_W / 2), box(0.04, SOLE - 0.62, 0.04, side * (WO + 0.15), (SOLE + 0.62) / 2, zc + DOOR_W / 2));
    for (const dz of [-1, 1]) sb.add(M.steel, rod([side * (WO + 0.06), FY + 0.1, zc + dz * (DOOR_W / 2 + 0.1)], [side * (WO + 0.06), FY + 1.5, zc + dz * (DOOR_W / 2 + 0.1)], 0.016, 8));
  }
  sb.build(body, own, { name: 'door steps', shadow: false });

  // ---- neighbour coaches: instanced plain shells (skin with painted windows + roof + chassis)
  const nN = opts.neighbours ?? (quality.low ? 2 : 4);
  let neighbours = null;
  if (nN > 0) {
    const nb = new Batch();
    for (const side of [1, -1]) {
      const g = wallWithHoles(side, side * WO, -HALF, HALF, SOLE, CANT, [], true);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, side > 0 ? (HALF - p.getZ(i)) / L : (p.getZ(i) + HALF) / L, (p.getY(i) - SOLE) / (CANT - SOLE));
      nb.add(M.livery, g);
    }
    const tmp = new THREE.Group();
    nb.add(M.roof, sweep(PROFILE, -HALF, HALF, false));
    for (const s of [1, -1]) nb.add(M.endWall, endCap(PROFILE, s * HALF, s, SOLE)), nb.add(M.rubber, box(1.3, 2.25, 0.42, 0, FY + 1.1, s * (HALF + 0.2)));
    chassisGeo(nb, M);
    const parts = nb.build(tmp, own, { name: 'neighbour' });
    neighbours = parts.map((m) => { const im = new THREE.InstancedMesh(m.geometry, m.material, nN); im.name = 'neighbour coaches'; im.castShadow = false; im.frustumCulled = false; group.add(im); return im; });
  }

  // ---- warm sun patches: each window's light projected onto the benches / floor, moved with the sun
  const patchMat = own.basic({ color: 0xffc88a, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false, toneMapped: true });
  const nWin = BAYS * 2, patchPos = new Float32Array(nWin * 12), patchIdx = [];
  for (let i = 0; i < nWin; i++) patchIdx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  const patchGeo = own.geo(new THREE.BufferGeometry());
  patchGeo.setAttribute('position', new THREE.BufferAttribute(patchPos, 3)); patchGeo.setIndex(patchIdx);
  const patches = new THREE.Mesh(patchGeo, patchMat); patches.name = 'sun patches'; patches.frustumCulled = false; patches.renderOrder = 3;
  body.add(patches);
  const sunLocal = new THREE.Vector3(), sunWorld = new THREE.Vector3(0.25, 0.38, 0.89).normalize();
  let sunLight = null;
  game?.scene?.traverse?.((o) => { if (!sunLight && o.isDirectionalLight && o.castShadow) sunLight = o; });
  const findSun = () => {
    if (sunLight) { sunWorld.copy(sunLight.position).sub(sunLight.target.position); if (sunWorld.lengthSq() > 1e-6) sunWorld.normalize(); }
  };
  const updatePatches = (flicker) => {
    sunLocal.copy(sunWorld).applyAxisAngle(new THREE.Vector3(0, 1, 0), -group.rotation.y);
    const up = Math.max(0.12, sunLocal.y), lit = sunLocal.y > 0.03;
    let k = 0;
    for (let i = 0; i < BAYS; i++) for (const side of [1, -1]) {
      const zc = B0 + BAY * (i + 0.5);
      const sunSide = Math.sign(sunLocal.x) === side && lit;
      for (const [dz, y] of [[-WIN / 2, SILL], [WIN / 2, SILL], [WIN / 2, HEAD], [-WIN / 2, HEAD]]) {
        // light enters at (side*WI, y, zc+dz) travelling along -sun; hit the bench plane (or the floor across the aisle)
        const plane = FY + 0.47, t = (y - plane) / up;
        let x = side * WI - sunLocal.x * t, z = zc + dz - sunLocal.z * t;
        x = Math.max(-WI + 0.02, Math.min(WI - 0.02, x));
        const o = k * 3; patchPos[o] = sunSide ? x : 0; patchPos[o + 1] = sunSide ? plane + 0.005 : -10; patchPos[o + 2] = sunSide ? z : 0; k++;
      }
    }
    patchGeo.attributes.position.needsUpdate = true; patchGeo.computeBoundingSphere();
    patchMat.opacity = 0.3 * flicker * Math.min(1, sunLocal.y * 4);
  };

  // ---- anchors (coach space; y above the rail top)
  const rz = B0 + BAY * 4;                         // Raghu's bay (glass up on the -x side)
  const local = {
    windowSeat: { x: -WI + 0.3, y: FY, z: rz + 0.36, yaw: 0, seatY: 0.45, sit: true },
    oppositeSeat: { x: -WI + 0.3, y: FY, z: rz + BAY - 0.36, yaw: Math.PI, seatY: 0.45, sit: true },
    aisleSeat: { x: AISLE0 - 0.3, y: FY, z: rz + 0.36, yaw: 0, seatY: 0.45, sit: true },
    sideSeat: { x: (AISLE1 + WI) / 2, y: FY, z: rz + 0.36, yaw: 0, seatY: 0.45, sit: true },
    window: { x: -WI - 0.05, y: (SILL + HEAD) / 2, z: rz + BAY / 2, yaw: -Math.PI / 2 },          // centre of his window
    windowOut: { x: -WI - 6, y: 2.2, z: rz + BAY / 2 + 8, yaw: -Math.PI / 2 },                   // a point on the passing world to look at
    camWindow: { x: AISLE0 - 0.05, y: FY + 1.25, z: rz + BAY - 0.25, yaw: Math.PI + 0.55 },      // across the bay, on Raghu and the window
    camOverShoulder: { x: -WI + 0.75, y: FY + 1.05, z: rz + 0.05, yaw: 0.25 },                   // behind his shoulder, phone in frame
    camOutside: { x: -WO - 2.2, y: 2.4, z: rz + BAY / 2 - 1.2, yaw: Math.PI / 2 + 0.4 },         // outside the window, looking in
    aisle: { x: (AISLE0 + AISLE1) / 2, y: FY, z: rz + BAY / 2, yaw: 0 },
    rackAbove: { x: -WI + 0.24, y: FY + 1.95, z: rz + 0.6, yaw: 0 },
  };
  const doorAnchors = (side, zc) => {
    Object.assign(local, {
      vestibule: { x: side * 0.5, y: FY, z: zc - Math.sign(zc) * 0.05, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 },
      doorInside: { x: side * (WI - 0.15), y: FY, z: zc, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 },
      doorStep: { x: side * (WO - 0.1), y: SOLE - 0.2, z: zc, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 },
      doorOut: { x: side * (WO + 0.7), y: FY - 0.5, z: zc, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 },           // platform, just outside the door (platform = rail + 0.8)
      helper: { x: side * (WO + 0.75), y: FY - 0.5, z: zc - Math.sign(zc) * 0.75, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2 },   // the teen, facing the door
      luggageDrop: { x: side * (WO + 1.3), y: FY - 0.5, z: zc - Math.sign(zc) * 0.4, yaw: 0 },
      camDoor: { x: side * (WO + 3.2), y: FY + 0.3, z: zc - Math.sign(zc) * 3.5, yaw: 0 },
      gangway: { x: 0, y: FY, z: Math.sign(zc) * (HALF - 0.4), yaw: zc > 0 ? 0 : Math.PI },
    });
  };

  // ---- state
  const state = { mode: 'moving', path: null, s: 0, speed: 0, loop: true, door: 0, doorSide: -1, doorZ: DOOR_Z, t: 0, sunT: 0, pole: 0 };
  const anchors = {};
  const pa = {}, pb = {};
  const refreshAnchors = () => {
    group.updateMatrixWorld(true);
    const m = body.matrixWorld, v = new THREE.Vector3();
    for (const [k, a] of Object.entries(local)) {
      v.set(a.x, a.y, a.z).applyMatrix4(m);
      const o = anchors[k] || (anchors[k] = {});
      Object.assign(o, a, { x: v.x, y: v.y, z: v.z, yaw: group.rotation.y + a.yaw });
    }
  };
  // neighbours are children of `group`, so their matrices are relative to it: simpler to place them in
  // group space directly (coupled behind / ahead on the local z axis, following the path's curvature)
  const poseNeighbours = () => {
    if (!neighbours) return;
    const half = Math.ceil(nN / 2), inv = new THREE.Matrix4().copy(group.matrix).invert();
    for (let k = 0; k < nN; k++) {
      const off = k < half ? (k + 1) * PITCH : -(k - half + 1) * PITCH;
      if (state.mode === 'moving' && state.path) {
        state.path.at(state.s + off + BOGIE, pa); state.path.at(state.s + off - BOGIE, pb);
        _o.position.set((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, (pa.z + pb.z) / 2); _o.rotation.set(0, Math.atan2(pa.x - pb.x, pa.z - pb.z), 0);
        _o.updateMatrix(); _o.matrix.premultiply(inv);
      } else { _o.position.set(0, 0, off); _o.rotation.set(0, 0, 0); _o.updateMatrix(); }
      for (const im of neighbours) im.setMatrixAt(k, _o.matrix);
    }
    for (const im of neighbours) im.instanceMatrix.needsUpdate = true;
  };
  const pose = () => {
    if (state.mode === 'moving' && state.path) {
      const p = state.path;
      p.at(state.s + BOGIE, pa); p.at(state.s - BOGIE, pb);
      group.position.set((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, (pa.z + pb.z) / 2);
      group.rotation.set(0, Math.atan2(pa.x - pb.x, pa.z - pb.z), 0);
    }
    group.updateMatrix();
    poseNeighbours();
    refreshAnchors();
  };
  const setDoor = (k) => {
    state.door = Math.max(0, Math.min(1, k));
    for (const l of leaves) {
      const open = l.side === state.doorSide && Math.abs(l.zc - state.doorZ) < 0.1 ? state.door : 0;
      // inward swing against the vestibule wall (hinge on the gangway side of the opening)
      l.hinge.rotation.y = l.side * open * Math.PI * 0.5 * (l.zc > 0 ? 1 : -1);
      l.hinge.position.z = l.zc + (l.zc > 0 ? DOOR_W / 2 : -DOOR_W / 2);
      l.hinge.children[0].position.z = l.zc > 0 ? 0 : DOOR_W;
    }
  };
  const run = (pl, o = {}) => {
    const pts = pl?.path || pl?.trainApproach?.path || o.path;
    if (!pts || pts.length < 2) return false;
    state.mode = 'moving'; state.path = new RailPath(pts, ground);
    state.s = o.start ?? opts.start ?? Math.min(state.path.len * 0.5, 40); state.speed = o.speed ?? opts.speed ?? 16; state.loop = o.loop ?? opts.loop ?? true;
    setDoor(0); pose();
    return true;
  };
  const park = (pl, o = {}) => {
    // stand at a platform: place.door is the platform point just outside the open door, place.yaw the
    // track direction (the coach's +z). The door faces the platform: from opts / place.doorSide, from
    // place.trackSide (the track's side of the platform point), or towards the platform centre (place.x, z).
    const door = pl.door || pl, yaw = pl.yaw ?? 0;
    const Xx = Math.cos(yaw), Xz = -Math.sin(yaw), Fx = Math.sin(yaw), Fz = Math.cos(yaw);   // coach +x and +z in world
    let d = o.doorSide ?? opts.doorSide ?? pl.doorSide;
    const ts = o.trackSide ?? opts.trackSide ?? pl.trackSide;
    if (d == null && ts != null) d = -ts;
    if (d == null) d = pl.door && Number.isFinite(pl.x) ? Math.sign((pl.x - door.x) * Xx + (pl.z - door.z) * Xz) || -1 : -1;
    // platform top -> rail top (IR high-level platform: 0.8 m above the rail, patna-junction/rail.js H)
    const platY = Number.isFinite(door.y) ? door.y : ground(door.x, door.z);
    const railY = o.railY ?? opts.railY ?? pl.railY ?? platY - 0.8;
    const doorZ = (o.doorEnd ?? opts.doorEnd ?? 1) * DOOR_Z, off = WO + 0.7;
    const cx = door.x - Xx * d * off - Fx * doorZ, cz = door.z - Xz * d * off - Fz * doorZ;
    state.mode = 'parked'; state.speed = 0; state.doorSide = d; state.doorZ = doorZ;
    group.position.set(cx, railY, cz); group.rotation.set(0, yaw, 0);
    doorAnchors(d, doorZ);
    setDoor(o.door ?? 1); pose();
    return true;
  };
  doorAnchors(-1, DOOR_Z);
  if (!run(place, opts)) {
    if (Number.isFinite(place.x) || place.door) park(place, opts);
    else { group.position.set(0, ground(0, 0) + 0.32, 0); state.mode = 'parked'; pose(); }
  }
  findSun(); updatePatches(1);
  game?.scene?.add(group);

  return {
    group, anchors, local,
    get moving() { return state.mode === 'moving' && state.speed > 0; },
    get speed() { return state.speed; },
    get distance() { return state.s; },
    get mode() { return state.mode; },
    frame() { return { x: group.position.x, y: group.position.y, z: group.position.z, yaw: group.rotation.y }; },
    toWorld(a) { return new THREE.Vector3(a.x, a.y, a.z).applyMatrix4(body.matrixWorld); },
    // parent an actor body / prop / camera rig to the coach at a local anchor so it rides along
    mount(obj, at = 'windowSeat') {
      const a = typeof at === 'string' ? local[at] : at;
      body.add(obj); if (a) { obj.position.set(a.x, a.y, a.z); obj.rotation.set(0, a.yaw || 0, 0); }
      return obj;
    },
    unmount(obj) { if (obj.parent === body) { obj.updateMatrixWorld(true); const m = obj.matrixWorld.clone(); body.remove(obj); game?.scene?.add(obj); m.decompose(obj.position, obj.quaternion, obj.scale); } },
    setSpeed(v) { state.speed = Math.max(0, v); },
    setDoor, park, run,
    update(dt, t = state.t + dt) {
      state.t = t;
      if (state.mode === 'moving' && state.path && state.speed > 0) {
        state.s += state.speed * dt;
        if (state.s > state.path.len - BOGIE) state.s = state.loop ? BOGIE + (state.s - state.path.len + BOGIE) % Math.max(1, state.path.len - 2 * BOGIE) : state.path.len - BOGIE;
        pose();
      }
      // ride: a little roll and bounce that grows with speed (bogie hunting + rail joints)
      const v = state.mode === 'moving' ? Math.min(1, state.speed / 20) : 0;
      body.rotation.z = v * (Math.sin(t * 1.7) * 0.004 + Math.sin(t * 4.3) * 0.0015);
      body.position.y = v * (Math.sin(t * 7.1) * 0.003 + Math.max(0, Math.sin(state.s * 0.24)) ** 40 * 0.006);
      poseFans(t);
      // the sun through the windows, interrupted by the OHE masts every ~60 m
      state.sunT -= dt; if (state.sunT <= 0) { state.sunT = 1; findSun(); }
      const mast = state.mode === 'moving' ? ((state.s % 60) / 60) : 0.5, flick = mast > 0.04 && mast < 0.06 ? 0.25 : 1;
      updatePatches(flick);
      if (state.mode !== 'moving') refreshAnchors();
    },
    dispose() {
      game?.scene?.remove(group);
      for (const im of neighbours || []) im.dispose();
      blades.dispose();
      own.track(group); own.dispose();
    },
  };
}
export default buildTrainCoach;
