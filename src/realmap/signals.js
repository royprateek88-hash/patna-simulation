import * as THREE from 'three';

// Two opposing approaches share a phase. Each change includes amber and an
// all-red clearance interval. These are simulated timings, not municipal data.
export function phaseAt(time, offset) {
  const t = (time + offset) % 36;
  return t < 14 ? 2 : t < 17 ? 1 : 0;
}

export function citySignals(scene, traffic, world) {
  const approaches = [], junctions = [];
  const paths = traffic.paths;
  const parallel = new Map();
  // Use existing conflicts between through streets, not projected crossings
  // between a flyover and its service road.
  for (let i = 0; i < paths.length; i++) {
    const a = paths[i];
    if (!a.localSpeed) continue;
    for (const z of traffic.zones[i]) {
      const b = paths[z.j];
      if (z.i !== i || z.merge || !b.localSpeed || z.sI < 28 || z.sJ < 28) continue;
      const p = a.sample(z.sI, {}), q = b.sample(z.sJ, {});
      if (Math.abs(Math.cos(p.yaw - q.yaw)) > .45 || Math.abs(p.y - q.y) > .45 ||
          Math.abs(p.y - world.terrainAt(p.x, p.z)) > .35) continue;
      let node = junctions.find(n => (n.x-p.x)**2 + (n.z-p.z)**2 < 24**2);
      if (!node) {
        node = { x:p.x, z:p.z, yaw:p.yaw, offset: junctions.length * 7 % 36 };
        junctions.push(node);
      }
      for (const [path, s] of [[a,z.sI], [b,z.sJ]]) {
        if (path.signals?.some(stop => Math.abs(stop.s - (s-9)) < 45)) continue;
        const stop = path.sample(s - 9, {});
        if (Math.abs(Math.cos(stop.yaw - path.sample(s, {}).yaw)) < .95) continue;
        stop.s = s - 9;
        stop.head = true;
        if (path.parallel) {
          if (!parallel.has(path.parallel)) parallel.set(path.parallel, []);
          parallel.get(path.parallel).push(stop);
        }
        stop.sn = Math.sin(stop.yaw); stop.cs = Math.cos(stop.yaw);
        stop.offset = node.offset + (Math.abs(Math.cos(stop.yaw - node.yaw)) < .7 ? 18 : 0);
        stop.phase = phaseAt(0, stop.offset);
        (path.signals ||= []).push(stop);
        approaches.push(stop);
      }
    }
  }
  if (!approaches.length) return null;
  // Adjacent lanes meet a cross street at slightly different distances.
  // Align the paint to a single stop line and share the kerb-side signal.
  for (const group of parallel.values()) for (const a of group) for (const b of group) {
    if (a === b || a.offset !== b.offset || Math.cos(a.yaw - b.yaw) < .98) continue;
    const dx = b.x - a.x, dz = b.z - a.z;
    const along = dx * a.sn + dz * a.cs, side = dx * a.cs - dz * a.sn;
    if (Math.abs(along) > 7 || side > -2 || side < -5) continue;
    b.head = false;
    b.s -= along;
    b.x -= along * a.sn; b.z -= along * a.cs;
    b.yaw = a.yaw; b.sn = a.sn; b.cs = a.cs;
  }
  const batch = (geo, material, n) => {
    const mesh = new THREE.InstancedMesh(geo, material, n * approaches.length);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  };
  const housing = batch(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color:0x262925 }), 2);
  const discs = batch(new THREE.CircleGeometry(1, 12), new THREE.MeshBasicMaterial({ toneMapped:false }), 3);
  const stripes = batch(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new THREE.MeshStandardMaterial({ color:0xd2cdbd, roughness:.77, polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-3 }), 6);
  const m = new THREE.Matrix4(), scale = new THREE.Vector3(), color = new THREE.Color();
  const lit = [0xff2418, 0xffb314, 0x19ff89];
  const nearby = [];
  let due = 0, previous = null, previousDistance = 0;
  return {
    approaches,
    // The bumper must actually cross the line. Spawning, resetting or
    // travelling on a stacked deck must never count as running a red.
    crossing(car) {
      let next = null, distance = 14;
      if (car) for (const p of nearby) {
        if (Math.abs(car.y - p.y) > 1.5 || Math.cos(car.yaw - p.yaw) < .8) continue;
        const dx = p.x - car.x, dz = p.z - car.z;
        if (Math.abs(dx * p.cs - dz * p.sn) > 1.85) continue;
        const d = dx * p.sn + dz * p.cs - car.dims.L * .5;
        if (d >= -3 && d < distance) { distance = d; next = p; }
      }
      const violation = next && next === previous && next.phase === 0 &&
        previousDistance > 0 && distance <= 0 && previousDistance - distance < 4 && car.speed > 1;
      previous = next; previousDistance = distance;
      return !!violation;
    },
    update(time, focus) {
      if (time < due) return;
      due = time + .12;
      nearby.length = 0;
      housing.count = discs.count = stripes.count = 0;
      for (const p of approaches) {
        p.phase = phaseAt(time, p.offset);
        if ((p.x-focus.x)**2 + (p.z-focus.z)**2 > 225**2) continue;
        nearby.push(p);
        const { sn, cs } = p;
        const put = (mesh, side, ahead, up, w, h, depth) => {
          const x = p.x + side * cs + ahead * sn, z = p.z - side * sn + ahead * cs;
          m.makeRotationY(p.yaw + Math.PI).scale(scale.set(w,h,depth));
          m.setPosition(x, world.terrainAt(x,z) + up, z);
          mesh.setMatrixAt(mesh.count++, m);
        };
        if (p.head) {
          put(housing, 1.92, 4, 1.52, .095, 3, .095);
          put(housing, 1.92, 4, 3.34, .48, 1.28, .3);
          for (let k = 0; k < 3; k++) {
            discs.setColorAt(discs.count, color.setHex(lit[k]).multiplyScalar(p.phase === k ? 2 : .035));
            put(discs, 1.92, 3.84, 3.74 - k*.4, .157, .157, 1);
          }
        }
        put(stripes, 0, 0, .072, 3.15, 1, .33);
        for (let k = -2; k <= 2; k++) put(stripes, k*.64, 2.4, .072, .36, 1, 2.55);
      }
      for (const mesh of [housing, discs, stripes]) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) if (attr) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, mesh.count * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
    },
  };
}
