import * as THREE from 'three';

const armBone = /^(?:Left|Right)(?:(?:Fore)?Arm\d*|Hand.*)$/;

function armsOnly(mesh) {
  const source = mesh.geometry;
  const { skinIndex, skinWeight } = source.attributes;
  if (!skinIndex || !skinWeight) return null;
  const isArm = mesh.skeleton.bones.map(bone => armBone.test(bone.name.replace(/^mixamorig\d*:?/, '').replace(/_\d+$/, '')));
  const part = new Uint8Array(skinIndex.count);
  for (let i = 0; i < part.length; i++) {
    let weight = 0;
    for (let slot = 0; slot < 4; slot++) {
      if (isArm[skinIndex.getComponent(i, slot)]) weight += skinWeight.getComponent(i, slot);
    }
    part[i] = weight >= .61;
  }

  const index = source.index;
  const count = index?.count ?? part.length;
  const keep = [];
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i;
    const b = index ? index.getX(i + 1) : i + 1;
    const c = index ? index.getX(i + 2) : i + 2;
    if (part[a] && part[b] && part[c]) keep.push(a,b,c);
  }
  if (!keep.length) return null;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setIndex(keep);
  return geometry;
}

// This view uses the same skeleton and wheel IK as the third-person driver.
// Only arms are submitted, which keeps the avatar's head out of the camera.
export class CockpitArms {
  constructor(avatar) {
    this.group = new THREE.Group();
    this.group.name = 'Cockpit driver arms';
    this.group.userData.noReflect = true;
    this.parts = [];
    for (const source of avatar.meshes) {
      if (!source.isSkinnedMesh) continue;
      const geometry = armsOnly(source);
      if (!geometry) continue;
      const mesh = new THREE.SkinnedMesh(geometry, source.material);
      mesh.bindMode = source.bindMode;
      mesh.bind(source.skeleton, source.bindMatrix);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.parts.push({ source, mesh });
    }
    avatar.root.parent.add(this.group);
  }

  show(visible) {
    this.group.visible = visible;
    if (!visible) return;
    for (const { source, mesh } of this.parts) {
      source.updateWorldMatrix(true, false);
      mesh.matrix.copy(source.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }
}
