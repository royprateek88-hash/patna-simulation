// Patna Junction local frame, shared by the bake (tools/osm/build-location.mjs) and every module of this
// location: x = metres NORTH of the centre, z = metres EAST, y = up (same handedness as the Ganga Path map).
export const LAT0 = 25.6030, LON0 = 85.1370;
const RE = 6371008.8, D2R = Math.PI / 180;
export const KX = RE * D2R, KZ = RE * D2R * Math.cos(LAT0 * D2R);
export const toLocal = (lat, lon) => ({ x: (lat - LAT0) * KX, z: (lon - LON0) * KZ });
export const toLatLon = (x, z) => ({ lat: LAT0 + x / KX, lon: LON0 + z / KZ });
