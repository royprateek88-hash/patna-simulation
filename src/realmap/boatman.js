import { officerBlink } from '../pedestrians/officer-face.js';
import * as THREE from 'three';
import { Avatar } from '../people/people.js';
import { aimJoint, reach } from '../people/rig.js';

// Only nearby crew use skeletons. Solve in deck space, then carry the whole
// pose with the hull, including its waterline, heave, pitch and roll.
export function createBoatman(scene, template) {
  const group = new THREE.Group(),
    man = new Avatar(template);
  group.name = 'Naav pole stroke';
  group.matrixAutoUpdate = false;
  const length = 3.1;
  const bamboo = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.029, length, 9),
    new THREE.MeshStandardMaterial({ color: 0xb6975d, roughness: 0.72 }),
  );
  group.add(man.root, bamboo);
  scene.add(group);
  const rest = Object.values(man.bones).map((b) => [b, b.quaternion.clone()]);
  const axis = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  const point = new THREE.Vector3(),
    bend = new THREE.Vector3(),
    center = new THREE.Vector3();
  const b = man.bones;
  const radial = new THREE.Vector3(),
    tangent = new THREE.Vector3(),
    across = new THREE.Vector3();
  const offset = new THREE.Vector3(),
    twist = new THREE.Quaternion(),
    parent = new THREE.Quaternion();
  const grips = ['Left', 'Right'].map((side, i) => ({
    side,
    sign: i ? -1 : 1,
    normal: i ? new THREE.Vector3(-0.65, 0, 0.76).normalize() : new THREE.Vector3(1, 0, 0),
    fingers: ['Index', 'Middle', 'Ring', 'Pinky'].map((name) =>
      [1, 2, 3, 4].map((n) => b[side + 'Hand' + name + n]),
    ),
  }));

  function hold({ side, sign, normal, fingers }) {
    // Express the palm and wrist in the shaft frame. Both arms retain
    // elbow bend even at the ends of the stroke.
    radial.copy(normal).applyQuaternion(bamboo.quaternion);
    tangent.crossVectors(radial, axis).multiplyScalar(sign);
    point
      .copy(center)
      .addScaledVector(axis, sign * 0.17)
      .addScaledVector(radial, 0.041)
      .addScaledVector(tangent, -0.069);
    const wrist = b[side + 'Hand'];
    reach(b[side + 'Arm'], b[side + 'ForeArm'], wrist, point, bend.set(sign * 0.8, -1, -0.2));
    const index = fingers[0][0],
      middle = fingers[1][0],
      pinky = fingers[3][0];
    if (!middle || !index || !pinky) return;
    wrist.getWorldPosition(point).add(tangent);
    aimJoint(wrist, middle, point);
    // Keep the line of knuckles parallel to the pole, thumb uppermost.
    index.getWorldPosition(across).sub(pinky.getWorldPosition(offset));
    across.addScaledVector(tangent, -across.dot(tangent)).normalize();
    twist.setFromAxisAngle(tangent, Math.atan2(offset.crossVectors(across, axis).dot(tangent), across.dot(axis)));
    wrist.parent.getWorldQuaternion(parent);
    twist.multiply(parent).premultiply(parent.invert());
    wrist.quaternion.premultiply(twist);
    wrist.updateMatrixWorld(true);
    for (const finger of fingers) {
      for (let j = 0; j < 3; j++) {
        if (!finger[j] || !finger[j + 1]) break;
        const angle = 0.87 + j * 0.98;
        finger[j]
          .getWorldPosition(point)
          .addScaledVector(tangent, Math.cos(angle))
          .addScaledVector(radial, -Math.sin(angle));
        aimJoint(finger[j], finger[j + 1], point);
      }
    }
  }

  man.root.rotation.y = 0.63;
  return {
    group,
    pose(matrix, phase) {
      group.visible = true;
      group.matrix.identity();
      group.updateMatrixWorld(true);
      for (const [joint, rotation] of rest) joint.quaternion.copy(rotation);
      // Longer loaded stroke, quicker return. Knees compress before the pull.
      if (man.gaze?.isVector3) {
        man.gaze.set(.047*Math.cos(phase+.85),-.025*Math.sin(phase),officerBlink(phase/1.8));
      }
      phase -= 0.24 * Math.cos(phase);
      const swing = Math.cos(phase),
        lift = 0.5 * (Math.hypot(Math.sin(phase), 0.16) - Math.sin(phase));
      const dip = 0.5 + 0.5 * Math.sin(phase);
      man.root.position.set(0.06, 0.65, -2.97 + 0.087 * swing);
      b.Hips.rotateY(-0.105 * Math.cos(phase + 0.3));
      b.Spine.rotateX(0.11 + 0.2 * dip);
      b.Spine2.rotateZ(0.08 * Math.sin(phase - 0.31));
      b.Spine1.rotateY(-0.17 * swing);
      b.Head.rotateX(-0.12 * dip);
      b.Head.rotateY(-0.39 + 0.16 * Math.cos(phase + 0.42));
      man.root.updateMatrixWorld(true);
      b.Hips.getWorldPosition(point);
      man.root.position.y += 1.49 - 0.081 * (0.5 + 0.5 * Math.sin(phase + 0.32)) - point.y;
      man.root.updateMatrixWorld(true);
      for (const sign of [1, -1]) {
        const side = sign > 0 ? 'Left' : 'Right';
        reach(
          b[side + 'UpLeg'],
          b[side + 'Leg'],
          b[side + 'Foot'],
          point.set(0.05 + sign * 0.12, 0.74, -2.95 - sign * 0.17),
          bend.set(0.45, 0.1, 1),
        );
      }
      // Sweep the submerged end astern on the power stroke, then lift it
      // clear on recovery. Both hands follow fixed points on the same shaft.
      axis.set(-0.35 - 0.27 * lift, 1, -0.51 * swing).normalize();
      center.set(0.265, 1.845 + 0.125 * lift - 0.04 * dip, -2.705 + 0.045 * swing);
      bamboo.position.copy(center).addScaledVector(axis, -0.3);
      bamboo.quaternion.setFromUnitVectors(up, axis);
      for (const grip of grips) hold(grip);
      group.matrix.copy(matrix);
      group.updateMatrixWorld(true);
    },
  };
}
