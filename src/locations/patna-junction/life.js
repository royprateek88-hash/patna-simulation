// Life at Patna Junction: passengers, coolies, vendors. (First cut: the shared stand-ins.)
import { noCrowd, noLife } from '../../realmap/index.js';

export function stationLife(scene, world) {
  return { crowd: noCrowd(scene, world), life: noLife() };
}
