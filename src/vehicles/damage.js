// Local plastic dents. Vehicle meshes share cached geometry, so copy only
// panels that actually intersect the impact and release those copies on reset.
import { Vector3, Matrix4 } from 'three';
const point = new Vector3(),
  vertex = new Vector3(),
  direction = new Vector3(),
  inverse = new Matrix4();
// Store both contacts before the next car clears its frame-local impact.
// Lane traffic can switch between an instanced mesh and a pooled detail car.
export function queueDent(c, p, n, strength, sign = 1) {
  if (strength < 5 || c.type === 'bike') return;
  const s = Math.sin(c.yaw),
    z = Math.cos(c.yaw);
  const x = p.x - c.x,
    y = p.y - c.y,
    dz = p.z - c.z;
  const hits = (c.panelHits ||= []);
  if (hits.length >= 8) return;
  hits.push({
    x: x * z - dz * s,
    y,
    z: x * s + dz * z,
    nx: sign * (n.x * z - n.z * s),
    ny: sign * n.y,
    nz: sign * (n.x * s + n.z * z),
    strength,
  });
}

export function syncDents(c, source = c) {
  const hits = source.panelHits;
  if (c.appliedHits && c.appliedHits !== hits) repair(c);
  if (!hits) return;
  c.appliedHits = hits;
  const s = Math.sin(c.yaw),
    z = Math.cos(c.yaw);
  for (let i = c.hitCount || 0; i < hits.length; i++) {
    const h = hits[i];
    dent(
      c,
      { x: c.x + h.x * z + h.z * s, y: c.y + h.y, z: c.z - h.x * s + h.z * z },
      { x: h.nx * z + h.nz * s, y: h.ny, z: -h.nx * s + h.nz * z },
      h.strength,
    );
  }
  c.hitCount = hits.length;
}

export function dent(c, p = c.impactContact, n = c.impactN, strength = c.impact) {
  if (!p || !n || strength < 5 || !c.model) return;
  const radius = Math.min(1.42, 0.55 + strength * 0.04);
  const depth = Math.min(0.35, (strength - 4) * 0.016);
  const damage = (c.damage ||= new Map());
  c.body.updateWorldMatrix(true, true);
  // Plates are attached directly to the chassis body on some cars. Move
  // the whole mounting plane with the bumper instead of bending its lettering.
  const deform = (mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.geometry.attributes.position || mesh.name.startsWith('int_'))
      return;
    const source = mesh.geometry;
    inverse.copy(mesh.matrixWorld).invert();
    point.set(p.x, p.y ?? c.y + 0.55, p.z).applyMatrix4(inverse);
    direction.set(n.x, n.y || 0, n.z).transformDirection(inverse);
    const scale = Math.max(0.001, mesh.matrixWorld.getMaxScaleOnAxis());
    const range = radius / scale;
    if (/^plate_(front|rear)$/.test(mesh.name)) {
      const weight = Math.max(0, 1 - point.lengthSq() / (range * range));
      if (!weight) return;
      const mounts = (c.damagedMounts ||= new Map());
      if (!mounts.has(mesh)) mounts.set(mesh, mesh.position.clone());
      const original = mounts.get(mesh);
      const travel = Math.min(0.38 - mesh.position.distanceTo(original), depth * weight ** 2);
      mesh.position.addScaledVector(direction.applyQuaternion(mesh.quaternion), Math.max(0, travel));
      return;
    }
    if (!source.boundingBox) source.computeBoundingBox();
    if (source.boundingBox.distanceToPoint(point) > range) return;
    const original = damage.get(mesh) || source;
    const base = original.attributes.position;
    let pos = source.attributes.position,
      changed = false;
    for (let i = 0; i < pos.count; i++) {
      vertex.fromBufferAttribute(pos, i);
      const d = vertex.distanceToSquared(point) / (range * range);
      if (d >= 1) continue;
      if (!damage.has(mesh)) {
        damage.set(mesh, source);
        mesh.geometry = source.clone();
        pos = mesh.geometry.attributes.position;
      }
      const moved = Math.hypot(vertex.x - base.getX(i), vertex.y - base.getY(i), vertex.z - base.getZ(i));
      const amount = Math.min(0.38 / scale - moved, (depth * (1 - d) ** 2) / scale);
      if (amount <= 0) continue;
      vertex.addScaledVector(direction, amount);
      pos.setXYZ(i, vertex.x, vertex.y, vertex.z);
      changed = true;
    }
    if (changed) {
      pos.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  };
  c.model.traverse(deform);
  for (const child of c.body.children) if (child.name.startsWith('plate_')) deform(child);
}

export function repair(c) {
  c.panelHits = c.appliedHits = null;
  c.hitCount = 0;
  if (c.damagedMounts) {
    for (const [mesh, pos] of c.damagedMounts) mesh.position.copy(pos);
    c.damagedMounts.clear();
  }
  if (!c.damage) return;
  for (const [mesh, original] of c.damage) {
    mesh.geometry.dispose();
    mesh.geometry = original;
  }
  c.damage.clear();
}
