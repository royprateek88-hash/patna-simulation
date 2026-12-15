// Marine Drive: the real-scale J.P. Ganga Path corridor (Digha to Didarganj) from OpenStreetMap.
// The builder is world.js; the shared pieces it is made of live in src/realmap/.
import { buildRealWorld, loadRealMap } from './world.js';
import { buildAbutments } from '../../realmap/abutments.js';
import { adoptTraffic } from '../../realmap/traffic-bridge.js';
import { realLife } from '../../realmap/life.js';

// How far from the road things are built / drawn (metres). Past ~1 km the city is a hazy roofline that the
// raised road's own trees and houses hide; the far floodplain is drawn on a coarser grid past floodplainFine.
const BAND = { buildings: 900, ground: 2800, city: 2100, floodplain: 3000, floodplainFine: 1200 };
const DIR = new URL('../../../assets/osm/', import.meta.url).href;

export default {
  id: 'marine-drive',
  name: 'Marine Drive',
  subtitle: 'J.P. Ganga Path',
  zone: 'JP Ganga Path',
  corridor: true,   // the J.P. Ganga Path overlays on the full map (fullmap.js)
  osm: { centre: [25.62, 85.14], bbox: [25.555, 85.06, 25.668, 85.28], dir: DIR },
  traffic: { perLane: 76, perLaneLow: 44 },
  loadData: survey => loadRealMap(DIR, survey),
  build: (scene, ctx) => buildRealWorld(scene, ctx.quality, {
    progress: ctx.progress, osm: ctx.data, sky: ctx.sky, band: ctx.query.get('band') === 'trim' ? BAND : {},   // full 21 km Marine Drive with its whole city by default; ?band=trim for the lighter test build
    infill: ctx.query.get('fill') !== '0', forceInfill: ctx.query.get('fill') === '1',
  }),
  async attach({ scene, world, traffic, quality }) {
    // abutment walls closing the embankment at each viaduct end, then the mapped lanes and bridge routes
    for (const m of buildAbutments(world.cws).meshes) scene.add(m);
    adoptTraffic(traffic, world);
    return realLife(scene, world, quality, traffic.paths);
  },
};
