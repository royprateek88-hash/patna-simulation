import { Matrix4, Vector3, Mesh, MeshStandardMaterial } from 'three';

// The pole mesh pivots about its own footing. Keep every other instance
// untouched, including the shared emissive material on the lamp heads.
const base = new Matrix4(),
  pose = new Matrix4(),
  hidden = new Matrix4().makeScale(0, 0, 0);

export function registerPoles(world, poles, heads, height, lights, perPole = 1, disableGlow) {
  const entries = (world.streetlights ||= []);
  const batch = new Set();
  poles.updateWorldMatrix(true, false);
  const position = new Vector3();
  for (let i = 0; i < poles.count; i++) {
    poles.getMatrixAt(i, base);
    const [x, y, z] = base.elements.slice(12, 15);
    position.set(x, y, z).applyMatrix4(poles.matrixWorld);
    const o = world.addOBB(position.x, position.z, 0.15, 0.15, 0, position.y, height);
    o.bottom = position.y;
    o.top = position.y + height;
    const pole = {
      poles,
      heads,
      i,
      height,
      lights: lights.slice(i * perPole, (i + 1) * perPole),
      disableGlow,
      x,
      y,
      z,
      angle: 0,
      rate: 0,
      failed: false,
      obstacle: o,
    };
    o.pole = pole;
    entries.push(pole);
    batch.add(pole);
  }
  // The station district streams in and out independently of the main map.
  return () => {
    for (const pole of batch) world.movingPoles?.delete(pole);
    world.streetlights = world.streetlights.filter((p) => !batch.has(p));
    world.obbs = world.obbs.filter((o) => !batch.has(o.pole));
    for (const list of world.grid.values()) {
      for (let i = list.length - 1; i >= 0; i--) if (batch.has(list[i].pole)) list.splice(i, 1);
    }
  };
}

export function hitPole(world, p, c, nx, nz, speed) {
  if (p.failed || speed < 1.5) return 1;
  const severity = speed * Math.sqrt(c.dyn.mass / 1500);
  if (!p.axis) {
    p.poles.getMatrixAt(p.i, base);
    p.original = base.clone().setPosition(0, 0, 0);
    p.axis = new Vector3(-nz, 0, nx).normalize();
  }
  const moving = (world.movingPoles ||= new Set());
  moving.add(p);
  p.rate = Math.min(2.8, severity * 0.135);
  if (severity < 6) return 1;
  p.failed = true;
  p.axis.set(-nz, 0, nx).normalize();
  // Keep the unlit housing attached to the falling mast.
  const material = (world.brokenLampMaterial ||= new MeshStandardMaterial({ color: 0x414448, roughness: 0.72 }));
  p.housing = new Mesh(p.heads.geometry, material);
  p.housing.userData.sharedParts = true;
  p.housing.matrixAutoUpdate = false;
  p.housing.position.copy(p.heads.position);
  p.heads.parent.add(p.housing);
  p.heads.setMatrixAt(p.i, hidden);
  p.heads.instanceMatrix.needsUpdate = true;
  for (const light of p.lights) light[3] = 0;
  p.disableGlow?.(p.i, hidden);
  // The broken footing stays below the chassis. The car sheds speed
  // breaking the mount instead of rebounding off an invisible wall.
  p.obstacle.broken = true;
  return Math.min(0.85, 4.2 / severity);
}

export function updatePoles(world, dt) {
  const moving = world.movingPoles;
  if (!moving?.size) return;
  for (const p of moving) {
    if (p.failed) {
      p.rate += dt * (((1.5 * 9.81) / p.height) * Math.sin(p.angle) - 0.3 * p.rate);
      p.angle += p.rate * dt;
      if (p.angle >= Math.PI / 2 - 0.045) {
        p.angle = Math.PI / 2 - 0.045;
        moving.delete(p);
      }
    } else {
      p.rate -= dt * (23 * p.angle + 5 * p.rate);
      p.angle += p.rate * dt;
      if (Math.abs(p.rate) + Math.abs(p.angle) < 0.002) {
        p.angle = 0;
        p.rate = 0;
        moving.delete(p);
      }
    }
    pose.makeRotationAxis(p.axis, p.angle).multiply(p.original).setPosition(p.x, p.y, p.z);
    p.poles.setMatrixAt(p.i, pose);
    p.poles.instanceMatrix.needsUpdate = true;
    if (p.failed) {
      p.housing.matrix.multiplyMatrices(p.heads.matrix, pose);
      p.housing.matrixWorldNeedsUpdate = true;
    } else {
      p.heads.setMatrixAt(p.i, pose);
      p.heads.instanceMatrix.needsUpdate = true;
    }
  }
}
