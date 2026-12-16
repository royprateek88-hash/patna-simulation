import { SpatialGrid } from './city.js';
import { OpenLane } from './lanes.js';
import { roadFrame, streetWidth } from './network.js';

// Keep the district road index lightweight. Only resample the closest streets
// to the half-metre spacing used by vehicle physics. Never recycle a live lane.
export function neighbourhoodTraffic(traffic, world) {
  const grid = new SpatialGrid(90), roads = new Set(), slots = [];
  const capacity = traffic.quality.low ? 4 : 10;
  let eligible = 0;
  for (const road of world.streets) {
    if (road.br || road.cls !== 3 || streetWidth(road) < 4.2 || road.pts.length < 2) continue;
    let length = 0;
    const segments = [];
    for (let i=1; i<road.pts.length; i++) {
      const [x,z] = road.pts[i-1], [bx,bz] = road.pts[i];
      const len = Math.hypot(bx-x,bz-z);
      if (len < .6) continue;
      segments.push({x,z,dx:bx-x,dz:bz-z,len,road});
      length += len;
    }
    if (length < 80) continue;
    eligible++;
    for (const seg of segments) {
      const {x,z,dx,dz} = seg;
      grid.addBox(x+Math.min(0,dx),z+Math.min(0,dz),x+Math.max(0,dx),z+Math.max(0,dz),seg);
    }
  }
  traffic.stats.neighbourhoodRoads = eligible;
  const distances = new Map(), used = new Set();
  const make = (road,reverse) => {
    const pts = reverse ? road.pts.slice().reverse() : road.pts;
    const frame = roadFrame(pts), offset = road.ow ? 0 : Math.min(1.6,streetWidth(road)*.23);
    const lane = new OpenLane(pts.map(([x,z],i) => {
      x -= frame[i][0]*offset; z -= frame[i][1]*offset;
      return [x,z,world.terrainAt(x,z)+.045];
    }), road.name || 'Mohalla',false);
    lane.bikesOnly = streetWidth(road)<5.8;
    lane.localSpeed = lane.bikesOnly ? 3.8 : 4.6;
    lane.residential = true;
    if (!road.ow && !lane.bikesOnly && streetWidth(road)>=6.4) lane.borrow=offset;
    lane.general = true;
    return lane;
  };
  return (focus, borrowed, nearby) => {
    roads.clear(); distances.clear(); used.clear();
    for (const v of borrowed.keys()) used.add(v.lane);
    for (const seg of grid.around(focus.x,focus.z,100,roads)) {
      const {x,z,dx,dz,len,road} = seg;
      const t = Math.max(0,Math.min(1,((focus.x-x)*dx+(focus.z-z)*dz)/(len*len)));
      const d = (x+dx*t-focus.x)**2 + (z+dz*t-focus.z)**2;
      if (d < 95**2 && d < (distances.get(road) ?? Infinity)) distances.set(road,d);
    }
    const ordered = [...distances].sort((a,b)=>a[1]-b[1]);
    let count = 0;
    for (const [road] of ordered) {
      for (const reverse of road.ow ? [road.ow === -1] : [false,true]) {
        if (count >= capacity) return;
        let slot = slots.find(s=>s.road===road && s.reverse===reverse);
        if (!slot) {
          slot = slots.find(s=>!used.has(s.id) && !nearby.has(s.id) && !distances.has(s.road));
          if (!slot) {
            if (slots.length >= capacity) continue;
            slot = {id:traffic.paths.length};
            slots.push(slot);
            traffic.byLane.push([]); traffic.zones.push([]);
          }
          slot.road = road; slot.reverse = reverse;
          traffic.paths[slot.id] = make(road,reverse);
        }
        nearby.add(slot.id);
        count++;
      }
    }
  };
}
