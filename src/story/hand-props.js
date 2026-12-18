// Solve hands after the base clip in actor space so the props stay steady
// through wrist rotations, including when the train moves.
import * as THREE from 'three';
import { reach } from '../people/rig.js';

export function holdProp(body, prop) {
  const b = body.bones,
    root = body.group;
  const bite = prop.getObjectByName('filled puri');
  const phone = prop.userData.prop === 'phone';
  if (!b.RightHandIndex1 || !b.LeftHandMiddle1) return null;
  root.add(prop);
  prop.scale.setScalar(1);
  prop.rotation.set(0, 0, 0);
  const start = body.time;
  const v = () => new THREE.Vector3();
  const wrist = v(),
    pole = v(),
    lip = v(),
    goal = v(),
    x = v(),
    y = v(),
    z = v(),
    base = v(),
    dir = v();
  const matrix = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    inv = q.clone(),
    parent = q.clone(),
    palm = q.clone();
  const step = THREE.MathUtils.smoothstep;
  function basis(across, forward, out) {
    y.copy(forward).normalize();
    z.crossVectors(across, y).normalize();
    x.crossVectors(y, z);
    return out.setFromRotationMatrix(matrix.makeBasis(x, y, z));
  }
  // Align the actual palm, independent of the imported skeleton's bone roll.
  function hand(side, point, forward, across) {
    const key = side + 'Hand',
      hand = b[key];
    const up = side === 'Left';
    wrist.copy(point).addScaledVector(forward.normalize(), up ? -0.073 : phone ? -0.066 : -0.112);
    pole.set(up ? 0.66 : -0.72, -1, -0.16).transformDirection(root.matrixWorld);
    reach(b[side + 'Arm'], b[side + 'ForeArm'], hand, root.localToWorld(wrist), pole, 1);
    hand.getWorldPosition(wrist);
    dir.subVectors(b[key + 'Middle1'].getWorldPosition(dir), wrist);
    base.subVectors(b[key + 'Index1'].getWorldPosition(base), b[key + 'Pinky1'].getWorldPosition(pole));
    basis(base, dir, inv).invert();
    basis(across.transformDirection(root.matrixWorld), forward.transformDirection(root.matrixWorld), q);
    hand.parent.getWorldQuaternion(parent).invert();
    hand.getWorldQuaternion(palm);
    hand.quaternion.copy(parent.multiply(q).multiply(inv).multiply(palm));
    hand.updateMatrixWorld(true);
  }
  const forward = v(),
    across = v();
  if (!bite)
    return function hold() {
      const t = body.time - start;
      const k = phone
        ? step(t, 0, 0.98) * (1 - body.weights.lowerPhone)
        : step(t, body.sipAt, body.sipAt + 1.12) - step(t, body.sipAt + 1.84, body.sipAt + 2.92);
      const tilt = phone
        ? 0
        : step(t, body.sipAt + 0.92, body.sipAt + 1.52) - step(t, body.sipAt + 1.69, body.sipAt + 2.22);
      b.Spine2.rotateX((phone ? 0.096 : 0.048) * k);
      b.Neck.rotateX((phone ? 0.24 : 0.045) * k - 0.085 * tilt);
      b.Head.rotateX((phone ? 0.19 : 0.045) * k - 0.058 * tilt);
      root.updateWorldMatrix(true, true);
      root.worldToLocal(b.Head.getWorldPosition(lip));
      if (phone) {
        prop.rotation.set(0.49, 0.12 + Math.PI, 0.04);
        goal.set(-0.15, lip.y - 0.36, 0.29).lerp(wrist.set(-0.073, lip.y - 0.196, 0.405), k);
      } else {
        prop.rotation.set(-0.64 * tilt, 0, 0.05 * k);
        lip.y -= 0.062 - 0.024 * tilt;
        // The inside rim comes toward the lips as the kulhad tips.
        lip.z += 0.147 + 0.014 * tilt;
        goal.set(-0.196, 1.135 + 0.012 * Math.sin(2 * t), 0.295).lerp(lip, k);
        goal.z += 0.1 * Math.sin(Math.PI * k);
      }
      prop.position.copy(goal);
      if (phone) {
        // The chassis is 72 x 155 x 8.5 mm. Support its back with the four
        // fingers and bring only the thumb around the near edge to the glass.
        const local = (x, y, z) => wrist.set(x, y, z).applyQuaternion(prop.quaternion).add(prop.position);
        goal.copy(local(0.031, -0.013, -0.031));
        hand(
          'Right',
          goal,
          forward.set(-0.88, 0.38, 0).applyQuaternion(prop.quaternion),
          across.set(0.38, 0.88, 0).applyQuaternion(prop.quaternion)
        );
        for (const name of ['Index', 'Middle', 'Ring', 'Pinky']) {
          for (let i = 1; i <= 3; i++) b['RightHand' + name + i].quaternion.identity();
        }
        local(0.043, -0.01, 0.019);
        pole.set(1, 0, 0.3).applyQuaternion(prop.quaternion).transformDirection(root.matrixWorld);
        reach(b.RightHandThumb1, b.RightHandThumb2, b.RightHandThumb3, root.localToWorld(wrist), pole, 1);
        b.RightHandThumb3.quaternion.identity();
        return;
      }
      goal.x -= 0.04;
      forward.set(0.74, 0.21 + 0.38 * k, 0.55 - 0.91 * k);
      hand('Right', goal, forward, across.set(0, 0.82, -0.56));
      const radius = 0.031;
      for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
        const key = 'RightHand' + f;
        if (!b[key + '3']) continue;
        const thumb = f === 'Thumb';
        wrist.set(
          0.003,
          thumb ? 0.004 : f === 'Index' ? 0.018 : f === 'Middle' ? 0.003 : f === 'Ring' ? -0.01 : -0.023,
          thumb ? -radius : radius
        );

        wrist.applyQuaternion(prop.quaternion);
        wrist.add(prop.position);
        pole.set(-1, 0.1, thumb ? -1 : 1).transformDirection(root.matrixWorld);
        reach(b[key + '1'], b[key + '2'], b[key + '3'], root.localToWorld(wrist), pole, 0.93);
      }
    };
  return function feed() {
    const t = body.time - start;
    const pick = step(t, 0.45, 1.32),
      lift = step(t, 1.43, 2.45),
      lower = step(t, 2.65, 3.74);
    const biteTime = step(t, 2.36, 2.55);
    const gaze = step(t, 0.12, 0.88) - step(t, 1.75, 2.34);
    const chew = (step(t, 2.5, 2.74) - step(t, 3.42, 3.88)) * Math.sin(t * 15);
    const recipient = body.recipient;
    if (!recipient?.bones?.Head) return;
    recipient.leanIn = step(t, 1.38, 2.35) - step(t, 2.7, 3.74);
    recipient.bite = 0.95 * (step(t, 2.13, 2.42) - step(t, 2.56, 2.73)) + 0.22 * Math.abs(chew);
    b.Neck.rotateX(0.192 * gaze + 0.07 * lift * (1 - lower));
    b.Head.rotateX(0.15 * gaze);
    root.updateWorldMatrix(true, true);
    const bowl = prop.position.set(0.176, 1.115 + 0.011 * Math.sin(2 * t) + 0.026 * gaze, 0.27);
    hand(
      'Left',
      goal.copy(bowl).addScaledVector(y.set(0, 1, 0), -0.044),
      forward.set(-0.49, -0.07, 1),
      across.set(1, 0, 0.49)
    );
    // Straighten the supporting fingers instead of inheriting a closed idle fist.
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const key = 'LeftHand' + finger;
      for (let i = 1; i <= 3; i++) b[key + i].quaternion.identity();
    }
    for (let i = 1; i <= 3; i++) b['LeftHandThumb' + i].quaternion.identity();
    // Track the receiving actor, including her lean, instead of Raghu's mouth.
    recipient.bones.Head.getWorldPosition(lip);
    lip.addScaledVector(
      dir.set(0, 0, 1).transformDirection(recipient.group.matrixWorld),
      0.142 - 0.023 * biteTime
    );
    root.worldToLocal(lip);
    lip.y -= 0.008;

    goal.set(-0.16, 1.07, 0.3).lerp(bowl, pick);
    goal.y += 0.046 * pick + 0.145 * Math.sin(Math.PI * pick);
    goal.lerp(lip, lift);
    goal.x -= 0.084 * Math.sin(Math.PI * lift);
    goal.y += 0.046 * Math.sin(Math.PI * lift);
    goal.lerp(wrist.set(-0.18, 1.08, 0.295), lower);
    goal.z -= 0.07 * Math.sin(Math.PI * lower);
    const raised = lift * (1 - lower);
    hand(
      'Right',
      wrist.copy(goal).addScaledVector(y.set(0, 1, 0), 0.035 * pick * (1 - lift)),
      forward.set(1 - 0.72 * raised, -0.07 + 0.35 * raised - 0.92 * pick * (1 - lift), 0.18 + 0.82 * raised),
      across.set(0, 0.65, -1)
    );
    // Close the thumb and first two fingers around the shell, then release at the lips.
    const pinch = step(t, 1.05, 1.43) - step(t, 2.55, 2.82);
    if (pinch > 0) {
      for (const finger of ['Thumb', 'Index', 'Middle']) {
        const key = 'RightHand' + finger;
        const side = finger === 'Thumb' ? -1 : 1;
        wrist.copy(goal);
        wrist.y += side * 0.028;
        wrist.z += finger === 'Middle' ? 0.015 : -0.006;
        pole.set(-0.1, side, 0.1).transformDirection(root.matrixWorld);
        reach(b[key + '1'], b[key + '2'], b[key + '3'], root.localToWorld(wrist), pole, pinch);
      }
    }
    if (t >= 1.43) bite.position.copy(goal).sub(bowl);
    bite.visible = t < 2.55;
  };
}
