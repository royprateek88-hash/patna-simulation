import { circleOBB } from '../core/collision.js';
import { rng } from '../core/geo.js';
import { roadFrame, streetFootpath, streetWidth } from '../realmap/network.js';

const CELL = 72;
const quantize = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];
const cellKey = (x, z) => x + ':' + z;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);

function projection(a, b, x, z) {
  const dx = b.x - a.x, dz = b.z - a.z;
  return clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
}

function index(map, x, z, item) {
  const key = cellKey(x, z);
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(item);
}

function indexSegment(map, a, b, padding, item) {
  const [x0, z0] = quantize(Math.min(a.x, b.x) - padding, Math.min(a.z, b.z) - padding);
  const [x1, z1] = quantize(Math.max(a.x, b.x) + padding, Math.max(a.z, b.z) + padding);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) index(map, x, z, item);
}

// Check a corridor covering the whole crossing and the vehicle's travel over the clearance window.
// It uses ground-level traffic and the player's vehicle via the existing simulation inputs.
export function clearCrossing(from, to, pace, vehicles) {
  const length = distance(from, to);
  const ux = (to.x - from.x) / length, uz = (to.z - from.z) / length;
  const seconds = length / Math.max(1, pace) + 1.25;
  for (const v of vehicles) {
    if (Math.abs(v.y - from.y) > 1.35) continue;
    const vx = v.vx ?? Math.sin(v.yaw) * (v.speed || 0);
    const vz = v.vz ?? Math.cos(v.yaw) * (v.speed || 0);
    const vehicleRadius = Math.hypot((v.dims?.L || 4) * .5, (v.dims?.W || 2) * .5) + .45;
    const x = v.x - from.x, z = v.z - from.z;
    const along = x * ux + z * uz, side = x * uz - z * ux;
    const da = vx * ux + vz * uz, ds = vx * uz - vz * ux;
    const start = Math.max(0, Math.min((-.9 - side - vehicleRadius) / (ds || 1), (.9 - side + vehicleRadius) / (ds || 1)));
    const end = Math.min(seconds, Math.max((-.9 - side - vehicleRadius) / (ds || 1), (.9 - side + vehicleRadius) / (ds || 1)));
    if (Math.abs(ds) < .04) {
      if (Math.abs(side) > .9 + vehicleRadius) continue;
      const projected = along + da * seconds;
      if (Math.min(along, projected) <= length + vehicleRadius && Math.max(along, projected) >= -vehicleRadius) return false;
    } else if (start <= end) {
      const a = along + da * start, b = along + da * end;
      if (Math.min(a, b) <= length + vehicleRadius && Math.max(a, b) >= -vehicleRadius) return false;
    }
  }
  return true;
}

export class SidewalkCrowd {
  constructor(world) {
    this.world = world;
    this.points = new Map();
    this.roads = new Map();
    this.cells = new Map();
    this.vehicles = [];
    const osm = world.osm;
    if (!world.streets || !world.walkAt || !(world.streetTiles || osm?.streetMesh)) return;
    const frontages = new Set([...(world.baileyRoad?.footways || []), ...(world.cityStreetActivity?.footways || [])]);
    for (const street of world.streets) {
      const { cls, br, pts: polyline } = street;
      if (br || cls === 5) continue;
      const width = streetWidth(street) / 2, pavement = streetFootpath(street);
      for (let j = 1; j < polyline.length; j++) {
        const a = { x: polyline[j - 1][0], z: polyline[j - 1][1] };
        const b = { x: polyline[j][0], z: polyline[j][1] };
        if (distance(a, b) < .25) continue;
        indexSegment(this.roads, a, b, width + .1, { a, b, width, cls });
      }
      // The street mesh only raises main-road pavements. A narrower local
      // lane can leave a walkable strip of earth between asphalt and houses.
      const verge = !!world.unifiedCity && (cls === 3 || cls === 4) && !street.crossSection;
      if ((!verge && !pavement) || frontages.has(street)) continue;
      const frames = roadFrame(polyline);
      for (const side of street.crossSection?.outside ? [street.crossSection.outside] : [-1, 1]) {
        const offset = side * (width + (verge ? .85 : pavement * .58));
        const line = polyline.map(([x, z], i) => ({ x: x + frames[i][0] * offset, z: z + frames[i][1] * offset }));
        let prev;
        for (let j = 1; j < line.length; j++) {
          const a = line[j - 1], b = line[j], length = distance(a, b);
          const steps = Math.max(1, Math.ceil(length / 2.6));
          for (let i = j === 1 ? 0 : 1; i <= steps; i++) {
            const u = i / steps, node = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, side, verge };
            if (prev) { node.prev = prev; prev.next = node; }
            index(this.points, ...quantize(node.x, node.z), node);
            prev = node;
          }
        }
      }
    }
    // Map the actual paths as walking routes, leaving motor traffic on
    // the ring roads. The existing crowd pool handles streaming and limits.
    for (const points of world.maidanPaths || []) {
      let prev;
      for (let i=1;i<points.length;i++) {
        const [x,z]=points[i-1], [u,v]=points[i];
        const n=Math.ceil(Math.hypot(u-x,v-z)/2.6);
        for (let j=i===1?0:1;j<=n;j++) {
          const node={x:x+(u-x)*j/n,z:z+(v-z)*j/n,side:1,maidan:true};
          if (prev) { prev.next=node; node.prev=prev; }
          index(this.points,...quantize(node.x,node.z),node);
          prev=node;
        }
      }
    }
    this.destinations = new Map();
    for (const poi of osm.poi?.pois || []) {
      const role = poi.v === 'police' ? 'police'
        : poi.k === 'office' || /bank|college|university|school/.test(poi.v) ? 'office'
        : poi.k === 'shop' || /cafe|restaurant|marketplace|fast_food/.test(poi.v) ? 'shop' : null;
      if (role) indexSegment(this.destinations, poi, poi, 40, { ...poi, role });
    }
  }

  blocked(x, z, radius, y) {
    const w = this.world, walls = w.walkerWalls ? w.walkerWalls(x, z) : w.near(z);
    const hit = this._hit ||= {};
    for (let i = 0; i < walls.length; i++) {
      if (circleOBB(x, z, radius, walls[i], hit, y)) return true;
    }
    return false;
  }

  walksHere(x, z, verge = false) {
    const w = this.world;
    const base = w.groundAt(x, z);
    if (verge) {
      if (!w.streetTiles.readyAt(x, z) || w.pedestrianRoadAt(x, z, base, .36) ||
          w.buildingWaterAt(x, z) || w.waterDepth(x, z) > 0) return false;
      const y = w.walkAt(x, z, base, base);
      return Math.abs(y - w.terrainAt(x, z)) < .25 &&
        !w.bounds(x, z, .38, true, x, y) &&
        !this.blocked(x, z, .38, y);
    }
    if (w.maidanTrail?.(x,z)) return !w.pedestrianRoadAt?.(x,z,base) &&
      !this.blocked(x, z, .42, base);
    return w.walkAt(x, z, base, base) - w.heightAt(x, z, base, base) > .09 && !w.pedestrianRoadAt?.(x, z, base) && !w.inHouse?.(x, z, .26);
  }

  usable(node) {
    if (this.world.streetTiles && !this.world.streetTiles.readyAt(node.x, node.z)) return false;
    if (node.ok === undefined) node.ok = this.walksHere(node.x, node.z, node.verge);
    return node.ok;
  }

  clearStep(a, b) {
    if (!b || !this.usable(b)) return false;
    // A pole, corner or side street can interrupt two valid endpoints.
    const n = a.verge ? Math.ceil(distance(a,b) / .55) : 2;
    for (let i=1; i<n; i++) {
      if (!this.walksHere(a.x + (b.x-a.x)*i/n, a.z + (b.z-a.z)*i/n, a.verge)) return false;
    }
    return true;
  }

  roadAt(x, z) {
    const list = this.roads.get(cellKey(...quantize(x, z))) || [];
    return list.find(({ a, b, width }) => {
      const u = projection(a, b, x, z);
      return Math.hypot(a.x + (b.x - a.x) * u - x, a.z + (b.z - a.z) * u - z) < width - .12;
    });
  }

  crossing(node, side) {
    // A raised footpath interrupted by a through side street can be crossed at its
    // mouth. Arterials, elevated roads, junction interiors and unmapped gaps are excluded.
    const first = node[side];
    if (!first) return null;
    let far = first, length = distance(node, far);
    while (!this.usable(far) && far[side] && length < 12) { far = far[side]; length = distance(node, far); }
    if (length < 4 || length > 12 || !this.usable(far)) return null;
    const x = (node.x + far.x) * .5, z = (node.z + far.z) * .5;
    const road = this.roadAt(x, z);
    if (!road || road.cls < 3) return null;
    const ax = road.b.x - road.a.x, az = road.b.z - road.a.z;
    if (Math.abs((far.x - node.x) * ax + (far.z - node.z) * az) > length * Math.hypot(ax, az) * .56) return null;
    for (const mix of [.25, .5, .75]) {
      const px = node.x + (far.x - node.x) * mix, pz = node.z + (far.z - node.z) * mix;
      const surface = this.roadAt(px, pz);
      if (surface && surface.cls < 3 || this.world.inHouse?.(px, pz, .25)
        || this.world.trafficSurfaceAt?.(px, pz, this.world.groundAt(px, pz), 0)) return null;
    }
    const from = { x: node.x, z: node.z, y: this.height(node.x, node.z) };
    const to = { x: far.x, z: far.z, y: this.height(far.x, far.z) };
    if (Math.abs(from.y - to.y) > .6) return null;
    return { from, to, target: far, side, yaw: heading(node, far) };
  }

  height(x, z, y) { return this.world.walkAt(x, z, y ?? this.world.groundAt(x, z)); }

  stream(crowd, focus, t) {
    // New tiles may not be ready during the initial camera settle time.
    // Only allow a local refill on arrival, never on continuous drives.
    if (!this.lastFocus || distance(focus, this.lastFocus) > 180) this.arrivalUntil = t + 4;
    this.lastFocus = {x: focus.x, z: focus.z};
    const [gx, gz] = quantize(focus.x, focus.z);
    for (const [key, cell] of this.cells) {
      if (Math.max(Math.abs(cell.x - gx), Math.abs(cell.z - gz)) <= 5) continue;
      const keep = (p) => p.chunk !== key;
      crowd.people = crowd.people.filter(keep);
      crowd.away = crowd.away.filter(keep);
      crowd.groups = crowd.groups.filter(keep);
      this.cells.delete(key);
    }
    const radius = crowd.quality.low || (crowd.quality.budget || 0) >= 2 ? 3 : 4;
    const cells = [];
    for (let x = gx - radius; x <= gx + radius; x++) for (let z = gz - radius; z <= gz + radius; z++) {
      const cell = cellKey(x, z), key = 'sidewalk:' + cell;
      if (this.cells.has(key) || !this.points.has(cell)) continue;
      const tiles = this.world.streetTiles;
      if (tiles && ![0, CELL - 1].every(dx => [0, CELL - 1].every(dz => tiles.readyAt(x * CELL + dx, z * CELL + dz)))) continue;
      cells.push({ key, x, z });
    }
    cells.sort((a, b) => Math.hypot(a.x - gx, a.z - gz) - Math.hypot(b.x - gx, b.z - gz));
    for (const cell of cells.slice(0, 6)) {
      if (crowd.people.length + crowd.away.length >= crowd.layout.capacity - 10) break;
      this.spawn(crowd, cell, t <= this.arrivalUntil ? focus : null);
    }
  }

  spawn(crowd, { key, x, z }, arrival) {
    this.cells.set(key, { x, z });
    const R = rng((x * 73856093) ^ (z * 19349663) ^ 23917);
    const spots = this.points.get(cellKey(x, z));
    const places = this.destinations.get(cellKey(x, z)) || [];
    const count = Math.min(places.length ? 10 : 6, Math.ceil(spots.length / 5));
    const assigned = [];
    for (let i = 0; i < count * 3 && assigned.length < count; i++) {
      const node = spots[Math.floor(R() * spots.length)];
      if (!this.usable(node) || !node.prev || !node.next || assigned.some(p => distance(p, node) < 1.4)) continue;
      let next = R() < .5 ? 'prev' : 'next';
      if (node.verge) {
        // Keep village crowds near houses, not strung through open fields.
        if (!places.length && !this.world.overview?.contains(node.x, node.z, 16)) continue;
        if (!this.clearStep(node, node[next])) {
          next = next === 'prev' ? 'next' : 'prev';
          if (!this.clearStep(node, node[next])) continue;
        }
      }
      const poi = places.find(place => distance(place, node) < (place.role === 'police' ? 30 : 18));
      const look = poi?.role === 'shop' ? heading(node, poi) : heading(node, node[next]);
      const role = poi?.role === 'police' && R() < .32 ? 'police' : poi?.role === 'office' && R() < .57 ? 'office' : undefined;
      const p = { x: node.x, z: node.z, y: this.height(node.x, node.z), yaw: look, look, role, v: 1.03 + R() * .52,
        zone: 'sidewalk', ar: node.verge ? 'sidewalk' : 'city', busy: places.length ? .85 : .42, cityWalk: true, citizen: key + ':' + assigned.length, chunk: key, sidewalk: node, footward: next, mode: 'stand', path: [], spd: 0, hp: 3,
        shop: poi?.role === 'shop' ? poi : null, timer: .3 + R() * (poi?.role === 'shop' ? 12 : 3) };
      if (R() < .17) p.act = 'phoneI';
      crowd.initPerson(p);
      assigned.push(p);
    }
    const shoppers = assigned.filter(p => p.shop);
    for (const p of shoppers) {
      if (p.mate) continue;
      const mate = shoppers.find(q => q !== p && !q.mate && q.shop === p.shop && distance(q, p) < 4);
      if (!mate) continue;
      p.mate = mate; mate.mate = p;
      p.chat = true; p.ct = 2 + R() * 2; p.spk = true; p.act = 'talk';
      mate.look = heading(mate, p);
    }
    for (const p of assigned) {
      if (crowd.living?.fares.reserved(p.citizen)) continue;
      if ((!arrival || distance(arrival, p) > 75) && crowd.shouldDefer?.(p)) { p.away = true; p.envSeen = true; crowd.away.push(p); }
      else crowd.people.push(p);
    }
    if (assigned.length) crowd.envFresh = true;
  }

  // Distinct OSM ways often end at the same corner. Only stitch loaded
  // walkable pavement. Never use a nearby node as a road crossing.
  continuation(from,side,goal) {
    if(from[side] || !goal) return;
    const [x,z]=quantize(from.x,from.z);
    const back=from[side==='next'?'prev':'next'];
    let best, score=distance(from,goal);
    for(let i=x-1;i<=x+1;i++) for(let j=z-1;j<=z+1;j++) {
      for(const b of this.points.get(cellKey(i,j)) || []) {
        if(b===from || b===back || !!b.verge!==!!from.verge || !!b.maidan!==!!from.maidan) continue;
        const gap=distance(from,b);
        if(gap>3.2 || !this.usable(b)) continue;
        const dir=!b.prev?'next':!b.next?'prev':null;
        if(!dir || !b[dir] || b[dir]===from) continue;
        const cost=distance(b[dir],goal)+gap*.25;
        if(cost>=score-.2 || !this.clearStep(b,b[dir])) continue;
        let clear=true;
        for(let k=0;k<=8;k++) {
          const ax=from.x+(b.x-from.x)*k/8,az=from.z+(b.z-from.z)*k/8;
          if(!this.walksHere(ax,az,from.verge) || this.roadAt(ax,az)) {clear=false;break;}
        }
        if(clear) {best={node:b,dir};score=cost;}
      }
    }
    return best;
  }

  decide(person, { go, stand }, random) {
    const from = person.sidewalk;
    person.streetCrossing = null;
    const side = person.footward;
    // When a diversion or a horn interrupts the route, walk back to the last safe path node.
    if (distance(person, from) > 4) {
      if (distance(person, from) < 11) go([from]);
      else stand(2, 4, heading(person, from));
      return;
    }
    if (person.shop && !person.didShop && random() < .32) {
      person.didShop = true;
      stand(3.5, 11, heading(person, person.shop));
      person.act = person.chat ? 'talk' : random() < .45 ? 'talkI' : 'idle2';
      return;
    }
    person.didShop = false;
    const path = [];
    let current = from;
    for (let i = 0, steps = 10 + Math.floor(random() * 14); i < steps; i++) {
      const next = current[side];
      if (!this.clearStep(current, next)) break;
      path.push(next);
      current = next;
    }
    if (path.length) { person.act = 'idle'; go(path); return; }
    const branch=this.continuation(from,side,person.mind?.destination);
    if(branch) {
      person.footward=branch.dir;person.act='idle';
      go([branch.node,branch.node[branch.dir]]);return;
    }
    const cross = !from.verge && !from.maidan && this.crossing(from, side);
    if (cross && distance(person, from) < .85) {
      person.streetCrossing = cross;
      person.mode = 'crossWait'; person.timer = .35 + random();
      return;
    }
    person.footward = side === 'next' ? 'prev' : 'next';
    stand(1.5, person.shop ? 10 : 4.5, person.shop ? heading(person, person.shop) : person.yaw);
    person.act = random() < .24 ? 'phoneI' : person.chat ? 'talk' : 'fold';
  }

  exitRoute(person, x, z) {
    const start = person.sidewalk;
    const path = [];
    let node = start;
    const side = !start.prev || start.next && distance(start.next, { x, z }) > distance(start.prev, { x, z }) ? 'next' : 'prev';
    for (let i = 0; i < 12 && node[side]; i++) {
      const next = node[side];
      if (!this.clearStep(node, next)) break;
      path.push(next);
      node = next;
    }
    return path;
  }

  reach(person, target) {
    if (target === person.sidewalk.prev || target === person.sidewalk.next) person.sidewalk = target;
  }

  updateCrossing(person, dt, t, traffic, parked, threats) {
    const { from, to, target, yaw } = person.streetCrossing;
    if (person.mode === 'crossWait') {
      person.head = Math.sin(t * 2.3 + person.ph * 5) * .82;
      person.timer -= dt;
      if (person.timer <= 0) {
        const vehicles = traffic.near((from.x + to.x) * .5, (from.z + to.z) * .5, 125, this.vehicles);
        for (const v of parked) vehicles.push(v);
        for (const v of threats) if (v.player) vehicles.push(v);
        if (clearCrossing(from, to, 1.35, vehicles)) {
          person.mode = 'crossing';
          person.act = 'idle';
        }
        person.timer = .75 + person.ph;
      }
      return [yaw, 0];
    }
    if (distance(person, to) < .48) {
      person.sidewalk = target; person.streetCrossing = null;
      person.mode = 'stand'; person.timer = .45 + person.ph;
      person.look = heading(to, target[person.footward] || from); person.head = 0;
      return [person.look, 0];
    }
    person.head = Math.sin(t * 1.6 + person.ph * 5) * .38;
    return [heading(person, to), 1.55];
  }

  constrain(person) {
    if (!['walk', 'stand', 'crossWait'].includes(person.mode) || this.walksHere(person.x, person.z, person.sidewalk.verge)) return;
    const from = person.sidewalk, to = person.path[0] || from;
    const u = projection(from, to, person.x, person.z);
    person.x = from.x + (to.x - from.x) * u;
    person.z = from.z + (to.z - from.z) * u;
    if (!this.walksHere(person.x, person.z, person.sidewalk.verge)) { person.x = from.x; person.z = from.z; }
  }
}
