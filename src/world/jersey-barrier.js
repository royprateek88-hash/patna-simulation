import * as THREE from 'three';
import { A } from '../core/assets.js';

export const JERSEY_BARRIER_WIDTH = 0.62;

// The packed GLB keeps both paint styles as named nodes. Renderers instance a selected
// node along their own paths; collision and bridge deck geometry remains world-owned.
export const jerseyBarrierSource = (variant = 'yellowBlack') => A.roadBarriers?.[variant] ?? null;

export function jerseyBarrierMeshes(placements, variant = 'yellowBlack', batchSize = 256) {
  const source = jerseyBarrierSource(variant);
  if (!source || !placements.length) return [];
  const meshes = [];
  for (let start = 0; start < placements.length; start += batchSize) {
    const subset = placements.slice(start, start + batchSize);
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, subset.length);
    mesh.name = `Jersey barriers (${variant})`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const transform = new THREE.Object3D();
    for (let i = 0; i < subset.length; i++) {
      const p = subset[i];
      transform.position.set(p.x, p.y, p.z);
      transform.rotation.set(p.pitch ?? 0, p.yaw ?? 0, p.roll ?? 0);
      transform.scale.set(p.scaleX ?? 1, p.scaleY ?? 1, p.scaleZ ?? 0.992);
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  return meshes;
}
