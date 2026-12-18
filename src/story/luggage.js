// Luggage follows the support surface and torso. Never inherit a swinging wrist.
import { MathUtils, Vector3, Quaternion } from 'three';
import { reach } from '../people/rig.js';

const identity = new Quaternion();
const point = new Vector3(),
  pole = new Vector3(),
  grip = new Vector3();
export function carryLuggage(actor, dt) {
  const { props, body, group, speed } = actor;
  const bag = props.get('suitcase'),
    duffel = props.get('duffel');
  if ((!bag && !duffel) || !body.bones) return;
  group.updateWorldMatrix(true, true);
  const b = body.bones;
  const elapsed = body.lowerBagsAt == null ? 0 : body.time - body.lowerBagsAt;
  const release = MathUtils.smoothstep(elapsed, 0.48, 0.84);
  if (duffel) {
    // The spare hand steadies the strap instead of swinging through the bag.
    group.worldToLocal(b.LeftArm.getWorldPosition(point));

    // The long strap arches 22 cm above the origin. Keep the barrel behind the elbow.
    duffel.position.set(point.x - 0.12, point.y - 0.183, point.z - 0.325);
    const slide = MathUtils.smoothstep(elapsed, 0, 0.66);
    const down = MathUtils.smoothstep(elapsed, 0.65, 1.46);
    duffel.position.lerp(grip.set(0.52, 1.015, 0.06), slide);
    duffel.position.y = MathUtils.lerp(duffel.position.y, 0.32, down);
    duffel.rotation.set(-0.06 * (1 - slide), 0, 0.025 * Math.min(speed, 2) * Math.sin(body.time * 5));
    grip
      .set(point.x + 0.01, point.y - 0.235, point.z + 0.175)
      .lerp(point.copy(duffel.position).add(pole.set(-0.045, 0.056, 0.018)), slide);
    const hold = 1 - (body.weights?.shock || 0);
    reach(
      b.LeftArm,
      b.LeftForeArm,
      b.LeftHand,
      group.localToWorld(grip),
      pole.set(1, -1, -0.15).transformDirection(group.matrixWorld),
      hold
    );
  }
  if (!bag) return;
  const lift = (bag.userData.lift = MathUtils.damp(bag.userData.lift || 0, bag.userData.lifting ? 1 : 0, 10, dt));
  const roll = (bag.userData.roll = MathUtils.damp(
    bag.userData.roll || 0,
    lift > 0.1 ? 0 : Math.min(1, speed / 1.2),
    8,
    dt
  ));
  const tilt = roll * 0.44;
  bag.rotation.set(tilt, Math.PI, 0);
  const { axle, gripZ, radius } = bag.userData;
  const x = -0.409,
    z = -0.046 - 0.19 * roll;
  // The leading pair of casters supports the tilted case. Transform its axle
  // before querying the floor so the handle follows ramps and pavement seams.
  point.set(0, -axle.height, -axle.depth).applyQuaternion(bag.quaternion);
  const clearance = radius - point.y;
  group.localToWorld(point.set(x, 0, z + point.z));
  const floor = actor.groundAt(point.x, point.z, actor.y);
  const rise = Math.abs(floor - actor.y) < 0.3 ? floor - actor.y : 0;
  bag.position.set(x, clearance + MathUtils.lerp(rise, 0.088, lift), z);
  if (release === 1) return;
  grip.set(0, 0, gripZ).applyQuaternion(bag.quaternion).add(bag.position);
  grip.x += 0.035;
  grip.y += 0.042;
  grip.z += 0.046;
  reach(
    b.RightArm,
    b.RightForeArm,
    b.RightHand,
    group.localToWorld(grip),
    pole.set(-1, -0.4, -0.85).transformDirection(group.matrixWorld),
    1 - release
  );
  // Aim the palm down around the horizontal bar.
  b.RightHand.getWorldPosition(point);
  b.RightHandMiddle1.getWorldPosition(pole).sub(point).normalize();
  grip.set(-0.035, -0.042, -0.046).transformDirection(group.matrixWorld);
  const q = bag.userData.align;
  b.RightHand.getWorldQuaternion(q);
  pole.applyQuaternion(q.invert());
  grip.applyQuaternion(q);
  b.RightHand.quaternion.multiply(q.setFromUnitVectors(pole, grip).rotateTowards(identity, release * Math.PI));
  b.RightHand.updateMatrixWorld(true);
}
