import * as T from 'three';
import { bikes } from './bike-specs.js';
import { commuterBike, addPlates } from './commuter.js';

// GLBs are in metres, +Z forward with their origin between the axles.
// Source and adaptation credits in CREDITS.md.
export function roadBike(source, rider, id, far) {
  const fit = bikes[id],
    custom = id === 'SplendorPlus';
  const root = new T.Group(),
    pivot = new T.Group();
  root.name = 'veh_' + id;
  root.userData.bikeAsset = fit.model;
  pivot.name = 'commuter_fork';
  pivot.position.z = fit.fork;
  root.add(pivot);
  const enamel = custom ? new T.MeshStandardMaterial({ color: 0x11141b, metalness: 0.46, roughness: 0.24 }) : null;
  for (const part of source.children) {
    // Traffic uses reduced meshes sharing the same texture atlas.
    const reduced = part.name.startsWith('far_');
    if (reduced !== far && !['head', 'tail'].includes(part.name)) continue;
    const key = part.name.replace(/^far_/, '');
    if (custom && ['head', 'cowl', 'tank'].includes(key)) continue;
    const node = part.clone(true);
    node.name = key;
    if (custom) node.scale.z *= fit.base / bikes.YBR125.base;
    node.traverse((o) => {
      if (!o.isMesh) return;
      if (custom && ['panels', 'guard'].includes(key)) o.material = enamel;
      o.material.userData.real = true;
      if (o.material.map) o.material.map.anisotropy = 4;
    });
    if (['bars', 'head', 'cowl', 'guard'].includes(node.name)) {
      node.position.z -= pivot.position.z;
      pivot.add(node);
    } else root.add(node);
  }
  if (custom) {
    const kit = commuterBike([], id, far, true);
    for (const panel of [...kit.children]) if (panel.name === 'tankKit') root.add(panel);
    for (const panel of [...kit.getObjectByName('commuter_fork').children]) {
      if (['cowlKit', 'head'].includes(panel.name)) {
        panel.position.z = -fit.fork;
        pivot.add(panel);
      }
    }
  }
  if (!far) {
    addPlates(root, pivot, fit, 0, 0);
    const rear = root.getObjectByName('registrationBack'),
      front = pivot.getObjectByName('registrationFront');
    const pulsar = id === 'Pulsar150';
    rear.position.set(0, pulsar ? 0.787 : 0.695, pulsar ? -0.981 : (-0.966 * fit.base) / 1.29);
    rear.rotation.x = pulsar ? 0.31 : 0.57;
    front.position.set(0, custom ? 0.789 : pulsar ? 0.752 : 0.778, custom ? 0.198 : pulsar ? 0.266 : 0.134);
  }
  for (const { geo, mat } of rider) {
    const mesh = new T.Mesh(geo, mat);
    mesh.name = 'rider';
    mesh.position.set(0, fit.hip, -0.17);
    root.add(mesh);
  }
  return root;
}
