import * as THREE from 'three';
import { circleOBB, sameLevel, vehicleBox } from '../core/collision.js';
import { wearHelmet } from '../core/assets.js';
import { CockpitArms } from '../vehicles/cockpit-arms.js';
import { FORTUNER_CABIN } from '../vehicles/car-interior.js';

export const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

// Scratch vectors belong to a single camera. Read mutable gameplay state once per update.
export function createCameraRig({
  world,
  parked,
  traffic,
  camS,
  camera,
  interactions,
  walker,
  exteriorOnlyCar,
  inputCache,
  police,
  reducedMotion,
  Q,
  REAL,
  quality,
  scene,
  sky,
  sunDir,
  shadowHalf,
  shadowTexel,
  sun,
  state,
}) {
  let cockpitArms;
  const v3 = new THREE.Vector3(),
    look = new THREE.Vector3();
  const shadowX = new THREE.Vector3(),
    shadowY = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  const shadowFocus = new THREE.Vector3(),
    shadowAhead = new THREE.Vector3();
  const cameraHit = new THREE.Vector3(),
    cameraAnchor = new THREE.Vector3(),
    cameraPushBox = {};
  const cameraBodies = [],
    cameraNear = [],
    cameraBoxes = [],
    cameraPush = {};
  function easeCameraObstruction(subject, focus, desired, dt) {
    let usable = 1;
    const length = focus.distanceTo(desired);
    const steps = Math.min(18, Math.ceil(length / 0.65));
    const props = world.near((focus.z + desired.z) / 2);
    cameraBodies.length = 0;
    for (const v of parked) if (v !== subject) cameraBodies.push(v);
    for (const v of traffic.near(focus.x, focus.z, length + 2, cameraNear))
      if (v !== subject) cameraBodies.push(v);
    for (let k = 0; k < cameraBodies.length; k++) vehicleBox(cameraBodies[k], (cameraBoxes[k] ||= {}));
    scan: for (let i = 2; i <= steps; i++) {
      const p = cameraHit.lerpVectors(focus, desired, i / steps),
        y = p.y - 0.18;
      for (const w of props) {
        if (
          (w.top ?? 3) > y &&
          (!Number.isFinite(w.bottom) || p.y >= w.bottom - 0.18) &&
          circleOBB(p.x, p.z, 0.22, w, cameraPush, y)
        ) {
          usable = Math.max(0.2, (i - 1.6) / steps);
          break scan;
        }
      }
      for (let k = 0; k < cameraBodies.length; k++) {
        const v = cameraBodies[k];
        if (y <= v.y + v.dims.H && p.y >= v.y - 0.18 && circleOBB(p.x, p.z, 0.22, cameraBoxes[k], cameraPush)) {
          usable = Math.max(0.2, (i - 1.6) / steps);
          break scan;
        }
      }
    }
    // the boom shortens fast but continuously, and lengthens slowly, so a passing lamp post does not make it jump
    const arm = camS.arm ?? 1;
    camS.arm = THREE.MathUtils.damp(arm, usable, usable < arm ? 26 : 7, dt);
    desired.lerp(focus, 1 - camS.arm);
  }
  // The eye and hood follow the interpolated chassis, including inverted poses.
  // Keep the external chase camera level for a clear view of a rollover.
  const mountedQ = new THREE.Quaternion();
  function mountCamera(car, side, height, ahead, heading, pitch) {
    const h = car.rigid.h;
    mountedQ.multiplyQuaternions(car.group.quaternion, car.chassis.quaternion);
    camera.position
      .set(side, height - h, ahead)
      .applyQuaternion(mountedQ)
      .add(car.group.position);
    camera.position.y += h;
    look.set(Math.sin(heading), pitch, Math.cos(heading)).applyQuaternion(mountedQ).add(camera.position);
    camera.up.set(0, 1, 0).applyQuaternion(mountedQ);
  }

  function updateCamera(dt) {
    const { mode, car, career, t, motionAmount } = state;
    camera.up.set(0, 1, 0);
    const interaction = interactions.active;
    const inTransfer = interaction && ['transfer', 'recover', 'close'].includes(interaction.phase);
    const tgt = mode === 'car' ? car : walker;
    const inside = inTransfer ? THREE.MathUtils.smoothstep(interaction.progress, 0.1, 0.83) : 0;
    // A sealed cabin switches rigs while invisible. Track the exit
    // point throughout the fade so the camera never follows that jump.
    const exit = inTransfer && interaction.fade && interaction.arrest ? interaction.stand : null;
    const baseX = exit ? car.x + Math.cos(car.yaw)*exit.x + Math.sin(car.yaw)*exit.z : walker.x;
    const baseZ = exit ? car.z - Math.sin(car.yaw)*exit.x + Math.cos(car.yaw)*exit.z : walker.z;
    const followY = exit ? car.y : inTransfer ? THREE.MathUtils.lerp(walker.y, interaction.pv.y, inside) : tgt.y;
    // follow height is low-passed so stairs / kerbs don't shake the view
    if (camS.py === undefined || !camS.init) camS.py = followY;
    camS.py += (followY - camS.py) * Math.min(1, dt * (mode === 'car' ? 9 : 4.5));
    const px = inTransfer ? THREE.MathUtils.lerp(baseX, interaction.pv.x, inside) : tgt.x;
    const pz = inTransfer ? THREE.MathUtils.lerp(baseZ, interaction.pv.z, inside) : tgt.z;
    const py = camS.py;
    camS.idle += dt;
    const exteriorOnly = exteriorOnlyCar();
    if (exteriorOnly && camS.mode === 5) camS.mode = 2;
    const arrestView = police.detained || (police.arrest?.reach > 0 && mode === 'car' && !reducedMotion);
    if (mode === 'car' && (!arrestView || reducedMotion)) {
      camS.yaw += angleDelta(car.yaw, camS.yaw) * Math.min(1, dt * 3.4);
      if (camS.idle > 1.6) {
        camS.uYaw *= Math.exp(-dt * 2.2);
        camS.uPitch += (0 - camS.uPitch) * Math.min(1, dt * 1.5);
      }
    } else if (mode === 'foot') {
      if (camS.idle > 1.6 && walker.speed > 0.5 && inputCache.mz > 0)
        camS.yaw += angleDelta(walker.yaw, camS.yaw + camS.uYaw) * Math.min(1, dt * 1.4);
      // a carjack: swing round to a three-quarter view from behind and outside the door, so the door
      // opening, the driver being dragged out and where he lands are not hidden behind the player
      if (
        interaction?.occupied &&
        interaction.pv &&
        interaction.door &&
        ['align', 'reach', 'open', 'vacate'].includes(interaction.phase)
      ) {
        const v = interaction.pv,
          lx = -interaction.side * 2.6,
          lz = 1.7,
          c = Math.cos(v.yaw),
          sn = Math.sin(v.yaw);
        const want = Math.atan2(lx * c + lz * sn, -lx * sn + lz * c);
        camS.yaw += angleDelta(want, camS.yaw + camS.uYaw) * Math.min(1, dt * 2.6);
      }
    }
    // A rear chase view puts the arresting officer between the lens
    // and the driver. Hold a side view until the transfer is over.
    if (arrestView && !reducedMotion) {
      const side = police.arrest.zone?.side;
      const desired = side ? car.yaw - side * 1.53 : walker.yaw + 0.75;
      camS.yaw += angleDelta(desired, camS.yaw + camS.uYaw) * (1 - Math.exp(-dt * 10));
      camS.uPitch = THREE.MathUtils.damp(camS.uPitch, 0, 6, dt);
    }
    let yaw = camS.yaw + camS.uYaw;
    if (!arrestView && mode === 'car' && camS.mode === 0 && camS.idle > 1.6) {
      // Start with a view of the flank. Once the driver sets off, settle into the lane view.
      if (car.speed > 1.4) camS.departed = true;
      const target = camS.departed ? 0 : -0.27;
      camS.shoulderYaw = THREE.MathUtils.lerp(camS.shoulderYaw ?? target, target, 1 - Math.exp(-dt * 2));
      yaw += camS.shoulderYaw;
    }
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    const spd = mode === 'car' ? car.speed : walker.speed;
    let fov = 55;
    const indoors =
      mode === 'foot' && (world.playerHome?.indoors(px, pz, py) || world.stationHome?.indoors(px, pz, py));
    const m = arrestView
      ? 0
      : mode === 'car'
        ? camS.mode
        : camS.mode === 2 || (indoors && camS.mode !== 5)
          ? 0
          : camS.mode;
    const first = m === 5;
    car.driver.visible = false;
    walker.group.visible = !first && !walker.av.faded;
    const riding = mode === 'car' && car.type === 'bike';
    if (riding && !walker.helmet) walker.helmet = wearHelmet(walker.av, 0x292b30);
    if (walker.helmet) walker.helmet.visible = riding;
    const showArms = first && mode === 'car' && !!car.interior && !interactions.active && !walker.av.faded;
    if (showArms) cockpitArms ??= new CockpitArms(walker.av);
    cockpitArms?.show(showArms);
    const near = first ? 0.095 : 0.38;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    if (first) {
      // The Thar and Roxx have a modelled cabin: sit the eye at the driver's seat behind the wheel.
      const cabin = mode === 'car' && (car.variant === 'Thar' || car.variant === 'Roxx');
      const eye = mode === 'car' && car.interior && FORTUNER_CABIN.eye; // the player's Fortuner: driver's eye behind its wheel
      const heading = tgt.yaw,
        ahead = eye
          ? eye.ahead
          : mode === 'car'
            ? car.type === 'bike'
              ? 0.08
              : cabin
                ? -0.5
                : car.type === 'auto'
                  ? -0.15
                  : car.dims.L * 0.055
            : 0.14;
      const side = eye
        ? eye.side
        : mode === 'car' && car.type !== 'bike' && car.type !== 'auto'
          ? cabin
            ? -0.4
            : -0.39
          : 0;
      // other cars have no modelled cabin: the eye sits close behind the windscreen, where the view is the bonnet and the road
      const height = eye
        ? eye.height
        : mode === 'car'
          ? cabin
            ? 1.56
            : car.type === 'bike' || car.type === 'auto'
              ? car.dims.H * 0.84
              : car.dims.H * 0.775
          : 1.59;
      const sway = motionAmount * Math.sin(t * (mode === 'car' ? 9 : 7.3)) * Math.min(0.032, spd * 0.009);
      camera.position.set(
        px + Math.sin(heading) * ahead + Math.cos(heading) * side,
        py + height + sway,
        pz + Math.cos(heading) * ahead - Math.sin(heading) * side
      );
      const pitch = -camS.uPitch;
      look.set(camera.position.x + fx * 12, camera.position.y + Math.tan(pitch) * 12, camera.position.z + fz * 12);
      if (mode === 'car' && car.rigid && !inTransfer)
        mountCamera(car, side, height + sway, ahead, yaw - heading, Math.tan(pitch));
      camera.lookAt(look);
      fov = 67 + motionAmount * Math.min(8, spd * 0.18);
    } else if (m === 0 || m === 1) {
      const big = mode === 'car' ? Math.max(car.dims.L, 3.6) : 1.2;
      const boomLoad =
        mode === 'car' ? motionAmount * THREE.MathUtils.clamp((car.accelLong || 0) * 0.043, -0.32, 0.24) : 0;
      camS.boomLoad = THREE.MathUtils.damp(camS.boomLoad || 0, boomLoad, 6, dt);
      const fall = police.arrest?.fall;
      const falling = fall
        ? THREE.MathUtils.smoothstep(fall.time, 0, 0.5) * (1 - THREE.MathUtils.smoothstep(fall.time, 1.05, 1.95))
        : 0;
      const onFootDistance = police.detained
        ? 3.35 + falling * 0.95
        : indoors
          ? Math.min(2.45 * camS.zoom, 2.65)
          : 4.2 * camS.zoom;
      const dist =
        (mode === 'car' ? ((m === 1 ? 2.1 : 1.15) * big + 2.4 + spd * 0.04) * camS.zoom : onFootDistance) +
        camS.boomLoad;
      const h =
        (mode === 'car' ? (m === 1 ? 3.6 : 1.45) + car.dims.H * 0.41 : indoors ? 1.45 : 1.9) +
        camS.uPitch * dist * 0.9;
      const shoulder = mode === 'car' && m === 0 && !arrestView ? 0.72 * camS.zoom : 0;
      const footRise =
        mode === 'foot' && !inTransfer
          ? Math.sin(walker.phase * 4 * Math.PI) * Math.min(0.027, spd * 0.009) * motionAmount
          : 0;
      v3.set(px - fx * dist + fz * shoulder, py + h + footRise, pz - fz * dist - fx * shoulder);
      const gh = world.heightAt(v3.x, v3.z, py) + 0.5;
      camS.gh = camS.gh === undefined ? gh : camS.gh + (gh - camS.gh) * Math.min(1, dt * 4);
      if (v3.y < camS.gh) v3.y = camS.gh;
      if (!camS.init) {
        camS.pos.copy(v3);
        camS.init = true;
      } else if (camS.followX !== undefined) {
        // Translate the rig with its subject; damp the boom in the subject's frame.
        camS.pos.x += px - camS.followX;
        camS.pos.z += pz - camS.followZ;
      }
      camS.followX = px;
      camS.followZ = pz;
      camS.pos.lerp(v3, 1 - Math.exp(-dt * (mode === 'car' ? 14 : 10)));
      camera.position.copy(camS.pos);
      // keep the lens out of passing bodies; the push is eased so a car brushing past does not jolt the view
      let pushX = 0,
        pushZ = 0;
      const lens = (v) => {
        if (v === tgt || !sameLevel(camera.position.y - 0.18, 0.36, v)) return;
        const hit = circleOBB(
          camera.position.x + pushX,
          camera.position.z + pushZ,
          0.34,
          vehicleBox(v, cameraPushBox),
          cameraPush
        );
        if (hit) {
          pushX += hit.x;
          pushZ += hit.z;
        }
      };
      for (const v of traffic.near(camS.pos.x, camS.pos.z, 9, cameraNear)) lens(v);
      for (const v of parked) lens(v);
      if (police) for (const v of police.active) lens(v);
      const ease = 1 - Math.exp(-dt * 18);
      camS.pushX = (camS.pushX || 0) + (pushX - (camS.pushX || 0)) * ease;
      camS.pushZ = (camS.pushZ || 0) + (pushZ - (camS.pushZ || 0)) * ease;
      camera.position.x += camS.pushX;
      camera.position.z += camS.pushZ;
      const lead = mode === 'car' && !interaction && !arrestView ? 4 : 0.48 - falling * 0.86;
      look.set(
        px + fx * lead,
        py +
          (police.detained && mode === 'foot'
            ? 0.89 - 0.41 * falling
            : mode === 'car' && !interaction
              ? 1.1 + car.dims.H * 0.3
              : 1.4),
        pz + fz * lead
      );
      if (Q.get('interactCam') === '1' && !reducedMotion && interaction?.pv && camS.idle > 1.5) {
        const v = interaction.pv;
        cameraHit.set(v.x, v.y + 1.05, v.z);
        look.lerp(cameraHit, inTransfer ? 0.39 : 0.23);
      }
      const mounted = mode === 'car' || inTransfer;
      const body = inTransfer ? interaction.pv : car;
      cameraAnchor.set(px, mounted ? body.y + body.dims.H + 0.24 : py + 1.5, pz);
      easeCameraObstruction(mounted ? body : tgt, cameraAnchor, camera.position, dt);
      camera.lookAt(look);
      fov = 54 + motionAmount * Math.min(9, spd * 0.21);
    } else if (m === 2) {
      const cy = car.yaw + camS.uYaw;
      const hx = Math.sin(car.yaw),
        hz = Math.cos(car.yaw);
      const hood = car.type === 'bike' ? 0.1 : car.dims.L * 0.28;
      const hoodY = exteriorOnly
        ? Math.max(py, car.y) + car.dims.H + 0.13
        : py + car.dims.H * (car.type === 'bike' ? 1 : 0.88);
      camera.position.set(px + hx * hood, hoodY, pz + hz * hood);
      look.set(
        camera.position.x + Math.sin(cy) * 10,
        camera.position.y - 0.6 + camS.uPitch * -8,
        camera.position.z + Math.cos(cy) * 10
      );
      if (car.rigid) mountCamera(car, 0, hoodY - py, hood, camS.uYaw, -0.06 - camS.uPitch * 0.8);
      camera.lookAt(look);
      fov = 68 + motionAmount * Math.min(12, spd * 0.2);
    } else if (m === 3) {
      const digha = REAL
        ? 0
        : THREE.MathUtils.smoothstep(-pz, 1230, 1385) * THREE.MathUtils.smoothstep(fz, 0.3, 0.95);
      const distance = 78 + digha * 158;
      const angle = yaw - 0.39 - digha * 0.065;
      v3.set(
        px - Math.sin(angle) * distance,
        py + 56 + digha * 43 + camS.uPitch * 32,
        pz - Math.cos(angle) * distance
      );
      if (!camS.init) {
        camS.pos.copy(v3);
        camS.init = true;
      }
      camS.pos.lerp(v3, 1 - Math.exp(-dt * 3));
      camera.position.copy(camS.pos);
      const lead = 34 - digha * 99;
      look.set(px + fx * lead + 23, py - 3, pz + fz * lead);
      camera.lookAt(look);
      fov = 55;
    } else {
      const c = camS.cine;
      if (!c || Math.hypot(c.x - px, c.z - pz) > 95 || c.t > 9) {
        const side = [16.5, -14.5, 0, 21][(Math.random() * 4) | 0];
        const ahead = 50 + Math.random() * 30;
        const height = side === 0 ? 10 : side === 21 ? 2.2 : 1.4;
        if (REAL) {
          const heading = tgt.yaw,
            tx = Math.sin(heading),
            tz = Math.cos(heading);
          const x = px + tx * ahead + tz * side,
            z = pz + tz * ahead - tx * side;
          const base = world.heightAt(x, z, py);
          camS.cine = { x, y: Math.max(base, py - 2) + height, z, t: 0 };
        } else {
          const dir = Math.cos(car.yaw) >= 0 ? 1 : -1;
          camS.cine = { x: side, y: height, z: pz + dir * ahead, t: 0 };
        }
      }
      camS.cine.t += dt;
      camera.position.set(camS.cine.x, camS.cine.y, camS.cine.z);
      look.set(px, py + 1, pz);
      camera.lookAt(look);
      fov = Math.max(
        18,
        Math.min(55, (1400 / Math.max(10, Math.hypot(camS.cine.x - px, camS.cine.z - pz))) * 0.9)
      );
    }
    // At street level, avoid submitting districts beyond the opaque part
    // of the atmospheric shader. The sky writes its own far-plane depth.
    // Give tall buildings extra clearance and retain distant aerial views.
    if (!quality.high) {
      const horizon = camera.position.y > 45 ? 6200 : Math.min(6200, Math.max(1250, 4.1 / scene.fog.density));
      if (camera.far < horizon || camera.far > horizon + 160) {
        camera.far = Math.min(6200, Math.ceil(horizon / 100) * 100);
        camera.updateProjectionMatrix();
      }
    }
    if (Math.abs(camera.fov - fov) > 0.015) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }
    if (m === 4 && spd > 1) {
      const j = motionAmount * Math.min(0.042, spd * 0.00145);
      camera.position.y += Math.sin(t * 8.3 + 0.15) * j;
      camera.position.x += Math.sin(t * 4.71) * j * 0.55;
    }
    camS.bump = Math.max(
      (camS.bump || 0) * Math.exp(-dt * 12),
      mode === 'car' && car.impact > 3 ? Math.min(0.16, car.impact * 0.009) : 0
    );
    camera.position.y += camS.bump * motionAmount;
    if (career?.intro && mode === 'car') {
      const k = career.intro / 1.7,
        angle = car.yaw + k * 1.45;
      v3.set(px - 6 * Math.sin(angle), py + 2.6 + k, pz - 6 * Math.cos(angle));
      look.set(px, py + 1, pz);
      easeCameraObstruction(car, look, v3, dt);
      camera.position.lerp(v3, Math.min(1, k * 3));
      camera.lookAt(px, py + 1, pz);
    }
    sky.position.copy(camera.position);
    updateSunShadow(px, py, pz);
  }
  function updateSunShadow(px, py, pz) {
    // Stabilise the orthographic projection in the light's own pixel grid, including on ramps.
    shadowX.crossVectors(up, sunDir).normalize();
    shadowY.crossVectors(sunDir, shadowX);
    // centre the shadow box ~55% of its half-size ahead of the camera, along its view direction
    const view = shadowAhead.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0);
    if (view.lengthSq() > 1e-4) view.normalize().multiplyScalar(shadowHalf * 0.55);
    shadowFocus.set(px + view.x, py, pz + view.z);
    for (const axis of [shadowX, shadowY]) {
      const coordinate = shadowFocus.dot(axis);
      shadowFocus.addScaledVector(axis, Math.round(coordinate / shadowTexel) * shadowTexel - coordinate);
    }
    sun.target.position.copy(shadowFocus);
    sun.position.copy(shadowFocus).addScaledVector(sunDir, 320);
  }

  return {
    updateCamera,
    updateSunShadow,
    hideArms() {
      cockpitArms?.show(false);
    },
  };
}
