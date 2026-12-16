import { GROUND } from './data.js';
import { G2 } from './river-model.js';

// Keep the same seasonal river exclusion for streamed footprints and every
// skyline LOD. The river height comes from the terrain the renderer draws.
export function floodplainMask(model, terrain, waterline) {
  const { NX, NZ, x0, z0, R } = model;
  const flooded = new Uint8Array(R.length);
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NZ; j++) {
      const k = i * NZ + j;
      if (R[k] && terrain.at(x0 + i * G2, z0 + j * G2) < waterline) flooded[k] = 1;
    }
  }
  return { NX, NZ, x0, z0, flooded };
}

export function buildingWater(land, { NX, NZ, x0, z0, flooded }) {
  return (x, z) => {
    const i = Math.round((x - x0) / G2), j = Math.round((z - z0) / G2);
    return land.classAt(x, z) === 1 ||
      (i >= 0 && j >= 0 && i < NX && j < NZ && flooded[i * NZ + j] === 1);
  };
}

export function filterWaterBuildings(buildings, wet) {
  return buildings.filter(({ pts, visualReplacement }) => {
    if (visualReplacement) return true;
    let x = 0, z = 0, wetCorners = 0;
    for (const [px, pz] of pts) {
      x += px; z += pz;
      if (wet(px, pz)) wetCorners++;
    }
    return !wet(x / pts.length, z / pts.length) && wetCorners * 2 <= pts.length;
  });
}

export function clearWaterBoxes(records, wet, terrain) {
  for (let i = 0; i < records.length; i += 6) {
    if (!records[i + 4]) continue;
    const x = (records[i] + records[i + 2]) * .05, z = (records[i + 1] + records[i + 3]) * .05;
    if (wet(x, z)) records[i + 4] = 0;
    else if (terrain && x>0) {
      const rise = terrain.at(x,z)-GROUND;
      if (rise>3) records[i+4]+=Math.round(rise*10);
    }
  }
}
