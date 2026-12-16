// Local plastic dents. Vehicle meshes share cached geometry, so copy only
// panels that actually intersect the impact and release those copies on reset.
import { Vector3, Matrix4 } from 'three';
const point = new Vector3(),
  vertex = new Vector3(),
  direction = new Vector3(),
  inverse = new Matrix4();
export function dent(c) {
  const p = c.impactContact,
    n = c.impactN;
  if (!c.rigid || !p || !n || c.impact < 5 || !c.model) return;
  const radius = Math.min(1.35, 0.55 + c.impact * 0.04);
  const depth = Math.min(0.32, (c.impact - 4) * 0.016);
  const damage = (c.damage ||= new Map());
  c.model.updateWorldMatrix(true, true);
  c.model.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || !mesh.geometry.attributes.position || mesh.name.startsWith('int_'))
      return;
    const source = mesh.geometry;
    inverse.copy(mesh.matrixWorld).invert();
    point.set(p.x, p.y ?? c.y + 0.55, p.z).applyMatrix4(inverse);
    direction.set(n.x, n.y || 0, n.z).transformDirection(inverse);
    const scale = Math.max(0.001, mesh.matrixWorld.getMaxScaleOnAxis());
    const range = radius / scale;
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
  });
}

export function repair(c) {
  if (!c.damage) return;
  for (const [mesh, original] of c.damage) {
    mesh.geometry.dispose();
    mesh.geometry = original;
  }
  c.damage.clear();
}
