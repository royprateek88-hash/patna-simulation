// Boring Road is a selectable start in the connected Patna city. It reuses the same
// surveyed city world and places the player on the mapped Boring Road traffic lanes.
import { buildRealWorld, loadRealMap } from '../marine-drive/world.js';
import { buildAbutments } from '../../realmap/abutments.js';
import { adoptTraffic } from '../../realmap/traffic-bridge.js';
import { realLife } from '../../realmap/life.js';
import { cityStreetActivity } from '../../realmap/bailey-road.js';
import { cityFrame } from '../geography.js';

const BAND = { buildings: 900, ground: 2800, city: 2100, floodplain: 3000, floodplainFine: 1200 };
const DIR = new URL('../../../assets/osm/', import.meta.url).href;
const BORING_ROAD = cityFrame.project(25.615, 85.11528);

export default {
  id: 'boring-road',
  name: 'Boring Road',
  subtitle: 'J.P.N. Path · Patna',
  zone: 'Boring Road',
  corridor: true,
  osm: { centre: [25.62, 85.14], bbox: [25.555, 85.06, 25.668, 85.28], dir: DIR },
  traffic: { perLane: 68, perLaneLow: 40 },
  loadData: survey => loadRealMap(DIR, survey),
  async build(scene, ctx) {
    const world = await buildRealWorld(scene, ctx.quality, {
      progress: ctx.progress,
      osm: ctx.data,
      sky: ctx.sky,
      band: ctx.query.get('band') === 'trim' ? BAND : {},
      infill: ctx.query.get('fill') !== '0',
      forceInfill: ctx.query.get('fill') === '1',
    });
    const defaultSpawn = world.spawn.bind(world);
    const boringSpawn = () => {
      const routes = (world.cityStreetActivity || cityStreetActivity(world)).routes;
      let best = null, bestDistance = Infinity;
      for (const route of routes) {
        if (!/boring road/i.test(route.name || '') || typeof route.nearest !== 'function') continue;
        const s = route.nearest(BORING_ROAD.x, BORING_ROAD.z, route.len / 2, route.n);
        const pose = route.sample(s, {});
        const distance = Math.hypot(pose.x - BORING_ROAD.x, pose.z - BORING_ROAD.z);
        if (distance < bestDistance) { best = pose; bestDistance = distance; }
      }
      return best ? { x: best.x, y: best.y, z: best.z, yaw: best.yaw } : defaultSpawn(new URLSearchParams());
    };
    world.spawn = params => {
      const requested = params.get('at') || '';
      if (params.has('s') || (requested && !/boring/i.test(requested))) return defaultSpawn(params);
      return boringSpawn();
    };
    return world;
  },
  async attach({ scene, world, traffic, quality }) {
    for (const mesh of buildAbutments(world.cws).meshes) scene.add(mesh);
    adoptTraffic(traffic, world);
    return realLife(scene, world, quality, traffic.paths);
  },
};
