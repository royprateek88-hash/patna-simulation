import * as THREE from 'three';
import { Avatar } from '../people/people.js';
import { reach } from '../people/rig.js';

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
  man.root.rotation.y = 0.63;
  return {
    group,
    pose(matrix, phase) {
      group.visible = true;
      group.matrix.identity();
      group.updateMatrixWorld(true);
      for (const [joint, rotation] of rest) joint.quaternion.copy(rotation);
      // Longer loaded stroke, quicker return. Knees compress before the pull.
      phase -= .24 * Math.cos(phase);
      const swing = Math.cos(phase),
        lift = Math.max(0, -Math.sin(phase));
      const dip = 0.5 + 0.5 * Math.sin(phase);
      man.root.position.set(0.06, 0.65, -2.97 + 0.087 * swing);
      b.Hips.rotateY(-.105 * Math.cos(phase+.3));
      b.Spine.rotateX(0.11 + 0.2 * dip);
      b.Spine2.rotateZ(.08 * Math.sin(phase-.31));
      b.Spine1.rotateY(-0.17 * swing);
      b.Head.rotateX(-0.12 * dip);
      b.Head.rotateY(-0.39 + 0.16 * Math.cos(phase+.42));
      man.root.updateMatrixWorld(true);
      b.Hips.getWorldPosition(point);
      man.root.position.y += 1.49 - 0.081 * (.5+.5*Math.sin(phase+.32)) - point.y;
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
      axis.set(-0.35 - 0.08 * lift, 1, -0.51 * swing).normalize();
      center.set(0.385, 1.78 + 0.18 * lift - 0.09 * dip, -2.65 + 0.11 * swing);
      bamboo.position.copy(center).addScaledVector(axis, -0.45 + 0.34 * lift);
      bamboo.quaternion.setFromUnitVectors(up, axis);
      for (const sign of [1, -1]) {
        const side = sign > 0 ? 'Left' : 'Right';
        point.copy(center).addScaledVector(axis, sign * 0.215);
        point.z -= 0.045;
        reach(b[side + 'Arm'], b[side + 'ForeArm'], b[side + 'Hand'], point, bend.set(sign * 0.8, -1, -0.2));
      }
      group.matrix.copy(matrix);
      group.updateMatrixWorld(true);
    },
  };
}
