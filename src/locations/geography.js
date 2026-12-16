// The same equirectangular metric projection as the OSM bakes. A change of
// origin also changes east-west scale, so translation alone is insufficient.
export const metresPerDegree = 6371008.8 * Math.PI / 180;
export function geographicFrame(lat0, lon0) {
  const east = metresPerDegree * Math.cos(lat0 * Math.PI / 180);
  return {
    lat0, lon0, east,
    project(lat, lon) { return {x:(lat-lat0)*metresPerDegree,z:(lon-lon0)*east}; },
    unproject(x,z) { return {lat:lat0+x/metresPerDegree,lon:lon0+z/east}; },
  };
}
export const cityFrame = geographicFrame(25.62,85.14);
export function districtTransform(frame) {
  const origin = cityFrame.project(frame.lat0,frame.lon0);
  const scaleZ = cityFrame.east/frame.east;
  return {
    origin, scaleZ,
    toCity(x,z) { return {x:origin.x+x,z:origin.z+z*scaleZ}; },
    fromCity(x,z) { return {x:x-origin.x,z:(z-origin.z)/scaleZ}; },
  };
}

export function isUnifiedCity(query) {
  return !query.has('legacyLocations') && !query.has('bakeCity') &&
    query.get('map') !== 'compact' && query.get('loc') !== 'compact';
}
