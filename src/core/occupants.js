import { driverFits } from '../vehicles/driver-fit.js';
import * as THREE from 'three';
import * as SkeletonUtils from '../../lib/addons/SkeletonUtils.js';
import { mergeGeometries } from '../../lib/addons/BufferGeometryUtils.js';
import { CAR_SEATED_TIME, getBones, reach } from '../people/rig.js';
import { SCORPIO_S11, SCORPIO_S11_CABIN } from '../vehicles/scorpio-s11.js';
import { FORTUNER_CABIN } from '../vehicles/car-interior.js';
import { AVATARS, HERO } from './avatar-roster.js';
import { A } from './asset-registry.js';

// Bake a posed avatar into static meshes (for drivers / passengers sitting in open vehicles).
function bakePose(tpl, clip, t, who) {
  const root = SkeletonUtils.clone(tpl.root), mx = new THREE.AnimationMixer(root);
  const fit = driverFits[clip];
  const driving = clip === 'drive' || !!fit;
  mx.clipAction(tpl.clips[driving ? 'sitC' : clip] || tpl.clips.sitC || tpl.clips.idle).play(); mx.setTime(t); root.updateMatrixWorld(true);
  const out = [], v = new THREE.Vector3(), hips = new THREE.Vector3();
  const bones = getBones(root);
  bones.Hips?.getWorldPosition(hips);
  if (driving) {
    const goal = new THREE.Vector3(), pole = new THREE.Vector3();
    const {scale,depth} = fit ? driverSize(who,fit) : {};
    if (fit) bones.Spine?.rotateX(fit.pitch);
    for (const [name, side] of [['Left', 1], ['Right', -1]]) {
      if (fit) {
        goal.set(side*.12,fit.floor-fit.cushion+(.085-depth)*scale,fit.ankleZ-fit.z).divideScalar(scale).add(hips);
        reach(bones[name+'UpLeg'],bones[name+'Leg'],bones[name+'Foot'],goal,pole.set(0,.18,1));
        goal.set(side*fit.span,fit.controlY-fit.cushion-depth*scale,fit.controlZ-fit.z-.05).divideScalar(scale).add(hips);
      } else goal.set(side*.19,.25,.42).add(hips);
      reach(bones[name + 'Arm'], bones[name + 'ForeArm'], bones[name + 'Hand'], goal, pole.set(side * 0.45, -1, -0.18));
    }
  }
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const g = o.geometry.clone(),
      pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      o.applyBoneTransform(i, v);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    if (tpl.portrait) g.setAttribute('faceRest', o.geometry.attributes.position);
    for (const k of ['skinIndex', 'skinWeight']) g.deleteAttribute(k);
    g.applyMatrix4(o.matrixWorld).translate(-hips.x, -hips.y, -hips.z);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, o.material);
    m.name = 'rider';
    out.push(m);
  });
  return out;
}
// A figure frozen in one frame of a clip as a single static geometry (position + normal only): metres,
// feet at y = 0, facing +z. Monuments cast it in bronze. `hand` is the right hand's position in that frame.
export function statueFigure(who = 1, clip = 'walk', t = 0.32) {
  const tpl = A.people?.[who];
  if (!tpl) return null;
  const root = SkeletonUtils.clone(tpl.root),
    mx = new THREE.AnimationMixer(root);
  mx.clipAction(tpl.clips[clip] || tpl.clips.idle).play();
  mx.setTime(t);
  root.updateMatrixWorld(true);
  const parts = [],
    v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const src = o.geometry,
      n = src.attributes.position.count,
      pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (src.index) g.setIndex(src.index);
    g = g.toNonIndexed();
    g.computeVertexNormals();
    parts.push(g);
  });
  if (!parts.length) return null;
  const geo = mergeGeometries(parts, false);
  geo.computeBoundingBox();
  const bb = geo.boundingBox,
    hand = new THREE.Vector3();
  const bones = getBones(root);
  bones.RightHand?.getWorldPosition(hand);
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  hand.x -= (bb.min.x + bb.max.x) / 2;
  hand.y -= bb.min.y;
  hand.z -= (bb.min.z + bb.max.z) / 2;
  return { geo, hand, height: bb.max.y - bb.min.y };
}
// Shared baked poses keep seated drivers and families inexpensive to instance.
export function seatedPerson(who, pose = 'sitC') {
  const tpl = who === HERO.name ? A.hero : A.people[who];
  const poses = (tpl.seated ||= new Map());
  if (!poses.has(pose)) poses.set(pose, bakePose(tpl, pose, CAR_SEATED_TIME, who));
  return poses.get(pose);
}

// Thar's windscreen ends near +0.54 m. The occupant must sit aft of it
// even when the arm extends or the vehicle is viewed from its front quarter.
const THAR_CABIN = { front: -0.23, rear: -1.05, roof: 1.76, fore: 0.49, aft: -1.56, side: 0.71, hip: 0.94 };
// The 5-door Roxx is the Thar stretched 0.40 m behind the B-pillar.
const ROXX_CABIN = { ...THAR_CABIN, rear: -1.45, aft: -1.96 };
const poseBoxes = new WeakMap();

function poseBounds(meshes) {
  let box = poseBoxes.get(meshes);
  if (!box) {
    box = new THREE.Box3();
    for (const { geometry } of meshes) { geometry.computeBoundingBox(); box.union(geometry.boundingBox); }
    poseBoxes.set(meshes, box);
  }
  return box;
}

function driverSize(who,fit) {
  const meshes = seatedPerson(who,'drive');
  const box = poseBounds(meshes);
  if (box.depth === undefined) {
    let depth = 0;
    for (const m of meshes) {
      const p = m.geometry.attributes.position;
      for (let i=0; i<p.count; i++) {
        if (Math.abs(p.getZ(i)) < .12 && Math.abs(p.getX(i)) < .16) depth = Math.max(depth,-p.getY(i));
      }
    }
    box.depth = THREE.MathUtils.clamp(depth-.005,.085,.135);
  }
  // Scale about the cushion to preserve headroom without burying the pelvis.
  const scale = Math.min(.96,(fit.roof-fit.cushion-.028)/(box.max.y+box.depth));
  return {scale,depth:box.depth};
}

function fitSeat(seat, cabin, fit) {
  if (seat.driver && fit) {
    const {scale,depth} = driverSize(seat.who,fit);
    seat.scale = scale;
    seat.x = fit.x;
    seat.y = fit.cushion + depth * seat.scale;
    seat.z = fit.z;
    return seat;
  }
  const box = poseBounds(seatedPerson(seat.who,seat.driver ? 'drive' : 'sitC'));
  const s = seat.scale;
  seat.x = THREE.MathUtils.clamp(seat.x, -cabin.side - box.min.x * s, cabin.side - box.max.x * s);
  seat.y = Math.min(seat.y, cabin.roof - 0.035 - box.max.y * s);
  seat.z = THREE.MathUtils.clamp(seat.z, cabin.aft - box.min.z * s, cabin.fore - box.max.z * s);
  return seat;
}

// A traffic bike's rider is modelled into the bike (near batch and close-up model both draw that mesh), so
// the bike's variant fixes who rides it. This is the one identity record for that person: whoever gets off,
// is pulled off or stands up from the bike is this template, wearing this helmet, never a stand-in.
// Motorbike_02 is the scooter (red as authored, any scooter colour in traffic) ridden by a woman in a peach saree
// and red helmet; Motorbike_03 the
// motorcycle ridden by a man in a white kurta and a sand-coloured helmet.
const BIKE_RIDERS = {
  Pulsar150: { who: 3, helmet: 0x202125 },
  Classic350: { who: 5, helmet: 0x443427 },
  Motorbike_02: { who: 2, helmet: 0xb4302a },
  Motorbike_03: { who: 1, helmet: 0xc8ad6e },
};
export const bikeRider = (variant) => BIKE_RIDERS[variant] || { who: 1, helmet: 0x2a2a2a };

// An open-face helmet on an avatar's head bone, placed from the template's rest pose (so it sits right
// whatever pose the avatar is in when it is put on) and sized in metres whatever the rig's bone scale.
let helmetGeo, helmetTrim;
function buildHelmet() {
  // Extend the shell behind the ears, opening the front above the brow.
  const shell = new THREE.SphereGeometry(1, 32, 16);
  const points = shell.attributes.position,
    rim = [];
  for (let i = 0; i < points.count; i++) {
    const az = ((i % 33) * Math.PI) / 16;
    const front = THREE.MathUtils.smoothstep(Math.sin(az), 0.16, 0.65);
    const angle = (Math.floor(i / 33) / 16) * (2.48 - 0.8 * front);
    const x = -0.97 * Math.cos(az) * Math.sin(angle),
      y = Math.cos(angle),
      z = 1.09 * Math.sin(az) * Math.sin(angle);
    points.setXYZ(i, x, y, z);
    if (i >= 528 && i < 560) rim.push(new THREE.Vector3(x, y, z));
  }
  shell.computeVertexNormals();
  helmetGeo = shell;
  const edge = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 64, 0.033, 6, true);
  const pivot = new THREE.CylinderGeometry(0.115, 0.115, 0.075, 12).rotateZ(Math.PI / 2);
  helmetTrim = new THREE.Mesh(
    mergeGeometries([edge, pivot.clone().translate(0.965, -0.04, 0.1), pivot.translate(-0.965, -0.04, 0.1)]),
    new THREE.MeshStandardMaterial({ color: 0x5e6167, roughness: 0.42, metalness: 0.45 })
  );
}
const helmetMats = new Map(),
  helmetFits = new WeakMap();
const headBone = (root) => {
  let head = null;
  root.traverse((o) => {
    if (!head && o.isBone && /head/i.test(o.name) && !/top|end/i.test(o.name)) head = o;
  });
  return head;
};
function helmetFit(tpl) {
  if (helmetFits.has(tpl)) return helmetFits.get(tpl);
  const head = headBone(tpl.root);
  let fit = null;
  if (head) {
    tpl.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(tpl.root),
      at = head.getWorldPosition(new THREE.Vector3());
    // centred between the head bone and the crown, a touch forward
    const world = new THREE.Matrix4().compose(
      new THREE.Vector3(at.x, (at.y + box.max.y) / 2 + 0.026, at.z + 0.004),
      new THREE.Quaternion(),
      new THREE.Vector3(1, 1, 1)
    );
    const local = head.matrixWorld.clone().invert().multiply(world);
    fit = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
    local.decompose(fit.position, fit.quaternion, fit.scale);
    fit.r = Math.min(0.135, Math.max(0.11, (box.max.y - at.y) * 0.72));
  }
  helmetFits.set(tpl, fit);
  return fit;
}
export function wearHelmet(avatar, color) {
  const head = headBone(avatar.root),
    fit = helmetFit(avatar.tpl);
  if (!head || !fit) return null;
  if (!helmetGeo) buildHelmet();
  if (!helmetMats.has(color))
    helmetMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.05 }));
  const mesh = new THREE.Mesh(helmetGeo, helmetMats.get(color));
  mesh.add(helmetTrim.clone());
  mesh.name = 'helmet';
  mesh.castShadow = true;
  mesh.position.copy(fit.position);
  mesh.quaternion.copy(fit.quaternion);
  mesh.scale.copy(fit.scale).multiplyScalar(fit.r);
  head.add(mesh);
  mesh.userData.avatar = avatar;
  return mesh;
}

export function occupants(variant, type, dims, seed, player = false) {
  if (type === 'bike') return [];
  const men = [0, 1, 3, 5, 6];
  const driver = player ? HERO.name : men[seed % men.length];
  const w = dims.W,
    h = dims.H,
    l = dims.L;
  const seat = (x, y, z, who, scale = 1, driver = false) => ({ x, y, z, who, scale, driver });
  if (type === 'auto') {
    const electric = variant === 'Erick';
    const cabin = {
      side: electric ? 0.48 : 0.56,
      roof: electric ? 1.69 : 1.55,
      fore: electric ? 0.99 : 0.92,
      aft: -1.06,
    };
    const seats = [seat(0, electric ? 0.83 : 0.74, electric ? 0.41 : 0.32, driver, 0.91, true)];
    if (seed % 5 !== 0) seats.push(seat(0.23, 0.79, -0.49, seed % 2 ? 2 : 4, 0.9));
    if (seed % 3 === 0) seats.push(seat(-0.23, 0.79, -0.53, (seed + 1) % 7, 0.9));
    return seats.map((s) => fitSeat(s, cabin, driverFits[variant]));
  }
  if (type === 'bus' || type === 'truck') {
    const cabin = {
      roof: h * (type === 'bus' ? 0.78 : 0.94),
      side: w * 0.34,
      fore: l * 0.46,
      aft: type === 'bus' ? -l * 0.46 : l * 0.25,
    };
    const seats = [seat(-w * 0.22, h * (type === 'bus' ? 0.54 : 0.61), l / 2 - 1.05, driver, 0.98, true)];
    if (type === 'bus') {
      for (let i = 0; i < 7; i++) {
        if ((seed + i * 13) % 5 < 2) continue;
        seats.push(
          seat(w * (i % 2 ? -0.26 : 0.26), h * 0.51, l * 0.26 - i * l * 0.1, (seed + i) % AVATARS.length, 0.96)
        );
      }
    }
    return seats.map((s) => fitSeat(s, cabin, driverFits[variant]));
  }
  const classic = variant === SCORPIO_S11;
  const cabin = variant === 'Bolero'
    ? { front:.06, rear:-.76, hip:.879, seatX:.38, side:.71, roof:1.67, fore:.645, aft:-1.33 }
    : classic
    ? SCORPIO_S11_CABIN
    : variant === 'Fortuner'
      ? FORTUNER_CABIN
      : variant === 'Thar'
        ? THAR_CABIN
        : variant === 'Roxx'
          ? ROXX_CABIN
          : {
              front: -l * 0.045,
              rear: -l * 0.25,
              roof: h * 0.91,
              fore: l * 0.14,
              aft: -l * 0.34,
              side: w * 0.35,
              hip: h * 0.46,
            };
  const seatX = classic ? 0.4 : (cabin.seatX ?? w * 0.21);
  const seats = [seat(-seatX, cabin.hip, cabin.front, driver, 0.92, true)];
  if (seed % 5 < 3) seats.push(seat(seatX, cabin.hip, cabin.front, seed % 2 ? 4 : 2, 0.91));
  if (seed % 5 === 1 || seed % 5 === 2) {
    seats.push(seat(w * 0.19, cabin.hip - 0.03, cabin.rear, (seed + 1) % 7, 0.91));
    if (seed % 5 === 2) seats.push(seat(-w * 0.19, cabin.hip - 0.03, cabin.rear, (seed + 3) % 7, 0.89));
  }
  return seats.map((s) => fitSeat(s, cabin, driverFits[variant]));
}
