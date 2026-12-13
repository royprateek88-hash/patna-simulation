import * as THREE from 'three';
import { Tiles } from './batch.js';

// The rail and paired light arms are visible in the Phase I opening photographs.
// Positions are estimated from the space between the two mapped carriageways.
export function buildAtalMedian(world) {
  const segments = [];
  for (const road of world.streets) {
    if (road.crossSection?.kind !== 'atal-main') continue;
    const pts = road.ow === -1 ? road.pts.slice().reverse() : road.pts;
    for (let i = 1; i < pts.length; i++) {
      const [x, z] = pts[i - 1], [bx, bz] = pts[i], length = Math.hypot(bx - x, bz - z);
      if (length > 1) segments.push({ x, z, length, tx: (bx - x) / length, tz: (bz - z) / length, width: road.w });
    }
  }
  const tiles = new Tiles(500), lamps = [];
  const amber = new THREE.Color(0xc9991c), black = new THREE.Color(0x343333);
  const concrete = new THREE.Color(0x989387);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .74 });
  const clear = (x, z, y) => world.streetCls(x, z, .52) < 0
    && !world.trafficSurfaceAt(x, z, y, .52) && !world.containsBuilding?.(x, z, .52);
  let nextLamp = 0;
  for (const s of segments) {
    if (s.tx <= 0) continue; // build the centre separator once, from the northbound side
    const centre = distance => {
      const x = s.x + s.tx * distance, z = s.z + s.tz * distance;
      let closest = 20, point;
      for (const other of segments) {
        if (s.tx * other.tx + s.tz * other.tz > -.94) continue;
        const t = (x - other.x) * other.tx + (z - other.z) * other.tz;
        if (t < 0 || t > other.length) continue;
        const dx = other.x + t * other.tx - x, dz = other.z + t * other.tz - z, dist = Math.hypot(dx, dz);
        if (-s.tz * dx + s.tx * dz < 0 || dist >= closest || dist < (s.width + other.width) / 2 + 1.1) continue;
        closest = dist;
        const off = (dist + (s.width - other.width) / 2) * .5 / dist;
        point = [x + dx * off, z + dz * off];
      }
      return point;
    };
    for (let start = 0; start < s.length; start += 5) {
      const end = Math.min(start + 5, s.length), a = centre(start), b = centre(end);
      nextLamp -= end - start;
      if (!a || !b) continue;
      const [ax, az] = a, [bx, bz] = b, x = (ax + bx) / 2, z = (az + bz) / 2;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1 || length > end - start + .4) continue;
      const y = world.terrainAt(x, z), ay = world.terrainAt(ax, az), by = world.terrainAt(bx, bz);
      // Keep openings for every mapped turning lane and cross street.
      if (![0, .25, .5, .75, 1].every(u => clear(THREE.MathUtils.lerp(ax, bx, u), THREE.MathUtils.lerp(az, bz, u), THREE.MathUtils.lerp(ay, by, u)))) continue;
      const nx = (bz - az) / length, nz = (ax - bx) / length;
      const tile = tiles.get(x, z, 'Atal median');
      const edge = (px, py, pz, u, h) => [px + nx * u, py + h, pz + nz * u];
      const rail = (half, bottom, top, color) => {
        for (const side of [-1, 1]) {
          const u = half * side;
          tile.quad(edge(ax, ay, az, u, bottom), edge(bx, by, bz, u, bottom),
            edge(bx, by, bz, u, top), edge(ax, ay, az, u, top), [nx * side, 0, nz * side], null, color);
        }
        tile.quad(edge(ax, ay, az, -half, top), edge(ax, ay, az, half, top),
          edge(bx, by, bz, half, top), edge(bx, by, bz, -half, top), [0, 1, 0], null, color);
      };
      rail(.21, .015, .19, concrete);
      rail(.055, .98, 1.03, amber);
      rail(.035, .21, .26, black);
      const count = Math.ceil(length / .19);
      for (let i = 0; i < count; i++) {
        const u = (i + .5) / count, px = THREE.MathUtils.lerp(ax, bx, u), pz = THREE.MathUtils.lerp(az, bz, u);
        const base = THREE.MathUtils.lerp(ay, by, u);
        const dx = (bx - ax) / length * .022, dz = (bz - az) / length * .022;
        const color = ((i + Math.floor(start / 5) * 5) % 18) < 9 ? amber : black;
        tile.quad([px - dx, base + .23, pz - dz], [px + dx, base + .23, pz + dz],
          [px + dx, base + 1, pz + dz], [px - dx, base + 1, pz - dz], [nx, 0, nz], null, color);
      }
      const collider = world.addOBB(x, z, .21, length * .5, Math.atan2(bx - ax, bz - az));
      collider.top = Math.max(ay, by) + 1.03;
      if (nextLamp <= 0 && !world.overheadAt(x, z)) {
        lamps.push({ x, y: y + .17, z, nx, nz, deckY: y + .05 });
        nextLamp = 39;
      }
    }
  }
  material.side = THREE.DoubleSide;
  return { meshes: tiles.meshes({ 'Atal median': material }), lamps };
}
