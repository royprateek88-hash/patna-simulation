// Retain local metres for authored assets and the legacy bake.
import { geographicFrame, districtTransform, metresPerDegree } from '../geography.js';
export const LAT0 = 25.6030, LON0 = 85.1370;
const frame = geographicFrame(LAT0,LON0);
export const KX = metresPerDegree, KZ = frame.east;
export const toLocal = frame.project, toLatLon = frame.unproject;
export const cityTransform = districtTransform(frame);
