import { boundary } from './maidan-survey.js';
import { BORING_PLOTS } from './boring-road-plots.js';
// Real heights and finishes for Patna's named landmarks, applied to the building records wherever they
// come from (the live city build in cityside.js, or the baked district tiles in the street worker), so the
// survey's estimated heights do not leave an 18-storey tower as a 4-storey brick block.
//
// Sources: Biscomaun Tower is Patna's 18-storey tower on the west side of Gandhi Maidan; City Centre
// (Ambuja Neotia, Budh Marg) is a multi-storey glass-fronted mall; the Mahatma Gandhi statue (2013, Ram Sutar)
// stands on an open plinth at the ground's corner, so the footprint detected over it is removed.
// Pure data + arithmetic: this runs inside a worker too (no DOM, no three.js).
const FH = 3.1, PLINTH = 0.45;   // city-houses.js storey height and plinth

// Biscomaun Bhawan and the Shri Krishna Memorial Hall are rebuilt as models (LANDMARK_MODELS below).
export const LANDMARK_SPECS = [
  { n: 'City Centre Mall', x: -254.9, z: -490.8, floors: 5, paint: 0xd9dde0, clearInside: true },   // a 4-storey arcade
  { n: 'Srikrishna Science Centre', x: -410.6, z: 108.7, floors: 4, paint: 0xd8c39a, r: 12 },
];
// The main historic block is the only long footprint at this centre. The annexes keep their own geometry.
function isCourtMain(x, z, span) {
  return Math.hypot(x + 1224, z + 1486) < 22 && span > 180;
}

// open ground the survey covered with a footprint: the Gandhi statue's plinth; the Karuna Stupa's podium at
// Buddha Smriti Park (cityside.js builds the stupa itself)
// The landmarks round Gandhi Maidan that maidan-landmarks.js rebuilds from their footprints and photographs; each
// clears the generic footprint within `clear` m of its centre. verified / approx say what each model rests on.
// The first edge faces the Maidan. Rectangular footprints from OSM, except
// Maurya where the mapped hotel point and courtyard photographs guide the fit.
export const MAIDAN_FRONTS = [
  {id:'maurya',n:'Hotel Maurya',x:-453,z:237,w:51,d:16,yaw:1.36,h:23,clear:6,
    verified:'Hotel Maurya POI 1356109153, pale recessed window surrounds and tall portico in hotel photographs',
    approx:'slab outline, entrance depth, roof height and bay count'},
  {id:'panache',n:'The Panache',x:-536.55,z:389,w:21.6,d:19.25,yaw:1.207,h:31.45,clear:7,
    verified:'OSM way 648460609, red spandrels, central glass strip and glazed upper floors in hotel photographs',
    approx:'bay widths, podium and roof equipment'},
  {id:'mona',n:'Mona Cinema',x:-233,z:878.8,w:36.75,d:17.5,yaw:2.579,h:19.05,clear:8,
    verified:'OSM way 590736678 and Mona Cinema point 1356116434',
    approx:'arcade, cinema marquee, cladding and glazing'},
  {id:'regent',n:'Regent Cinema',x:-330.7,z:930.4,w:20.4,d:29.3,yaw:2.859,h:15.95,clear:7,
    verified:'OSM way 590736680 and Regent Fun Cinemas point 1464780482',
    approx:'entrance, signage, materials and cinema volume'},
  {id:'khadi',n:'Khadi Mall',x:-303.25,z:879.4,w:22.2,d:21.7,yaw:3.137,h:10.2,clear:7,
    verified:'OSM way 771817579, three levels',
    approx:'shopfront, screen detailing and colours'},
  {id:'udyog',n:'Udyog Bhavan',x:-400.1,z:875,h:22.15,clear:13,
    ring:[[-363.6,895.5],[-356.6,870.2],[-423.1,854.6],[-429.8,854.6],[-434.9,856.5],[-439.1,862.2],[-443.6,875],[-418.6,882.1],[-416.1,873.4],[-392.1,878.2],[-394.6,889.1]],
    verified:'OSM way 590736674 with two rear wings facing away from the ground',
    approx:'seven floors, facade, concrete fins and lettering'},
];

export const LANDMARK_MODELS = [
  { id: 'sabhyata', n: 'Sabhyata Dwar', x: 214.3, z: 389.1, clear: 10,
    verified: 'OSM footprint 24.6 x 6.9 m (way 875652132), 32 m high, buff and red sandstone, two-tier ogee arches on banded red columns, Megasthenes inscription, chakra roundels, stupa and lion capital on top, faces the Ganga',
    approx: 'arch and cornice proportions, lion capital, inscription placement, garden paths and planting' },
  { id: 'biscomaun', n: 'Biscomaun Tower', x: -306.5, z: 81.8, clear: 14,
    verified: 'OSM footprint (way 323806664), 18 floors, white slab with punched windows and AC units, green-banded arcade under the roof, glazed revolving-restaurant drum, tricolour crown, antennas',
    approx: 'storey height, drum diameters, the service core position' },
  { id: 'gyan', n: 'Gyan Bhawan', x: 107, z: 323, clear: 8,
    verified: 'OSM footprint (way 590736711), 25 m (Google Open Buildings 2.5D), cream walls with blue curtain glazing, curved white roof canopy, ज्ञान भवन lettering',
    approx: 'placement of the glazing and the canopy span' },
  { id: 'bapu', n: 'Bapu Sabhagar', x: 44, z: 411, clear: 22,
    verified: 'circular OSM footprint about 104 m across, 22 m (Google Open Buildings 2.5D), 5,000-seat hall (Wikipedia)',
    approx: 'north-south span fitted between the service lanes, glazing and rib spacing on the curved roof' },
  { id: 'skm', n: 'Shri Krishna Memorial Hall', x: 16.1, z: 686.4, clear: 40,
    verified: 'circular OSM footprint about 64 m across (way 315604518), a broad low white dome ringed by small vaulted entrance hoods on slender posts (Commons photograph)',
    approx: 'hood count, span and height; dome height' },
  { id: 'kargil', n: 'Kargil Chowk', x: -153.6, z: 829.8, clear: 19,
    verified: 'OSM roundabout (way 133727151), white chhatri of four slender columns with cusped arches under a dome, red panels, black-and-white bollards',
    approx: 'chhatri height and column spacing' },
  { id: 'gandhi', n: 'Mahatma Gandhi statue', x: -137.1, z: 253.5, clear: 14,
    verified: '22 m in all: 12.2 m bronze on a 7.3 m pedestal over steps (Wikipedia); standing in a shawl with two children, on a wave over a scroll lettered मेरा जीवन ही मेरा सन्देश है; chamfered pink sandstone pedestal in ashlar courses with a framed bronze relief (अंग्रेजों भारत छोड़ो : अगस्त क्रांति 1942), बापू label, white marble plaque, flood lights at the top corners (Commons photograph)',
    approx: 'the figures are the game\'s own people posed under a modelled shawl, not the sculpture; the relief is a drawn frieze; side and rear panel subjects' },
  { id: 'biscomaun-office', n: 'Biscomaun Bhawan', x: -314.5, z: 122, clear: 13,
    verified: 'OSM way 1120344942, five floors, bilingual rooftop name facing Gandhi Maidan',
    approx: 'window spacing, entrance, sign proportions and finishes' },
  ...MAIDAN_FRONTS,
];
export const LANDMARK_CLEAR = [{ x: -1482, z: -401, r: 40 }, ...LANDMARK_MODELS.map((L) => ({ x: L.x, z: L.z, r: L.clear })),
  ...BORING_PLOTS.filter((P) => P.clear).map((P) => ({ x: P.x, z: P.z, r: P.clear }))];
// Golghar Park, the walled garden round Golghar (OSM way 207748176, ODbL), city frame metres. Nothing but the
// dome stands in it: the survey's detections inside are tree crowns and the fountain (cityside.js builds both).
export const GOLGHAR_PARK = [[84.6, -161.9], [57.9, -8.7], [-16.5, -19.8], [-14.2, -41.2], [-89.4, -51.6], [-82.0, -114.3], [-63.4, -185.8], [13.8, -172.5]];
export function inGolgharPark(x, z) {
  let c = false;
  for (let i = 0, j = GOLGHAR_PARK.length - 1; i < GOLGHAR_PARK.length; j = i++) {
    const [xi, zi] = GOLGHAR_PARK[i], [xj, zj] = GOLGHAR_PARK[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
// Campuses whose every footprint takes one finish. Bihar Museum (Maki and Associates, 2017): low pavilions in
// rust-brown corten south of Bailey Road (x < xMax keeps the north side out). Patna High Court (1916): white
// neo-classical ranges; cityside.js adds the dome over the main hall.
export const LANDMARK_ZONES = [
  // Match only the mapped bank footprints. Retain their existing height estimates.
  { n: 'SBI Patna Main Branch', x: -230, z: 97, r: 6, minArea: 700, paint: 0xede8dc, maxFloors: Infinity },
  { n: 'SBI Local Head Office', x: -158, z: 111, r: 6, minArea: 700, paint: 0xedeae1, maxFloors: Infinity },
  { n: 'Bihar Museum', x: -1335, z: -1870, r: 135, xMax: -1215, paint: 0x8a4a2a, maxFloors: 4, kind: 'gallery' },
  { n: 'Patna High Court', x: -1240, z: -1440, r: 130, minArea: 1800, paint: 0xf1eee6, floors: 4, replace: true },
];
const areaOf = (pts) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]; return Math.abs(a) / 2; };

const centroid = (pts) => { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } return [x / pts.length, z / pts.length]; };
const inside = (pts, x, z) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
};
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

// The vector ring retains both tips lost by the old raster outline.
export function maidanOutline() { return boundary; }

export function maidanContains(ring, x, z) {
  return x >= -556 && x <= -43 && z >= 174 && z <= 841 && inside(ring, x, z);
}
// The open middle of Gandhi Maidan: the real ground is bare grass for rallies and the Republic Day parade, its trees
// stand only in a band along the boundary wall. True more than `edge` metres inside the outline.
export function maidanOpen(ring, x, z, edge = 18) {
  if (!ring.length || !maidanContains(ring, x, z)) return false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) < edge) return false;
  }
  return true;
}

// Surveyed outside walls in the convention precinct. The east block's survey
// spans the open court. Its inner returns, roof bays and finishes are estimates.
export const CONVENTION_WINGS = [
  { floors:5, color:0xe7dfcf, ring:[[160.1,407.9],[140.5,488.7],[144.5,489.7],[140.6,505.7],
    [81,491.3],[85.8,471.4],[90.4,472.5],[109.1,395.6],[124,399.2],[106,473.4],[129,479],[147,404.7]] },
  { floors:2, color:0xefdac3, ring:[[189.4,299.4],[220.4,307.4],[213.2,335.3],[182.1,327.2]] },
  { floors:4, color:0xeac3ad, ring:[[193.9,334.5],[185.7,365.9],[170.6,361.9],[178.8,330.5]] },
];
const wingBounds = CONVENTION_WINGS.map(({ring}) => {
  const xs = ring.map(p=>p[0]), zs = ring.map(p=>p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
});
// Cold collision and skyline bakes split an angled footprint into inset boxes.
function conventionWing(x,z,x1,z1,packed = false) {
  return x>=80 && x<=221 && z>=295 && z<=506 &&
    wingBounds.some(([a,b,c,d],i) => packed
      ? x>=a-.1 && z>=b-.1 && x1<=c+.1 && z1<=d+.1 && inside(CONVENTION_WINGS[i].ring,(x+x1)/2,(z+z1)/2)
      : Math.abs(x-a)<.5 && Math.abs(z-b)<.5 && Math.abs(x1-c)<.5 && Math.abs(z1-d)<.5);
}

// Mutates `list` in place (removals splice). Returns the number of records touched.
export function patchLandmarks(list, maidan, courtModel = false) {
  let n = 0;
  const hits = [];
  for (const L of LANDMARK_SPECS) {
    let best = null, bd = L.r ?? 20;
    for (const b of list) {
      const [cx, cz] = centroid(b.pts), d = Math.hypot(cx - L.x, cz - L.z);
      if ((b.name === L.n && d < 60) || (!b.name && L.r && d < bd)) { if (b.name === L.n) { best = b; break; } best = b; bd = d; }
    }
    if (!best) continue;
    const s = best.spec ||= {};
    Object.assign(s, { floors: L.floors, kind: 'inst', paint: L.paint, parapet: 1, unfinished: false, top: PLINTH + L.floors * FH });
    best.h = s.top; best.landmark = L.n;
    if (best.color) best.color = [(L.paint >> 16) & 255, (L.paint >> 8) & 255, L.paint & 255].map((v) => srgbToLinear(v / 255));
    hits.push([best, L]); n++;
  }
  const named = new Set(hits.map(([b]) => b));
  for (const Z of LANDMARK_ZONES) for (const b of list) {
    if (named.has(b)) continue;
    const [cx, cz] = centroid(b.pts);
    if (Math.hypot(cx - Z.x, cz - Z.z) > Z.r || (Z.xMax !== undefined && cx > Z.xMax) || (Z.minArea && areaOf(b.pts) < Z.minArea)) continue;
    const s = b.spec ||= {}, floors = Z.floors ?? Math.max(1, Math.min(Z.maxFloors, s.floors || Math.round((b.h - PLINTH) / FH)));
    Object.assign(s, { floors, kind: Z.kind || 'inst', paint: Z.paint, parapet: 1, unfinished: false, top: PLINTH + floors * FH });
    b.h = s.top; b.landmark = Z.n;
    if (courtModel && Z.n === 'Patna High Court') {
      const xs = b.pts.map(p => p[0]);
      if (isCourtMain(cx, cz, Math.max(...xs) - Math.min(...xs))) b.visualReplacement = b.noDetail = true;
    }
    if (b.color) b.color = [(Z.paint >> 16) & 255, (Z.paint >> 8) & 255, Z.paint & 255].map((v) => srgbToLinear(v / 255));
    n++;
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i]; if (b.landmark) continue;
    const [cx, cz] = centroid(b.pts);
    if (cx>80 && cx<225 && cz>295 && cz<510) {
      const xs = b.pts.map(p=>p[0]), zs = b.pts.map(p=>p[1]);
      if (conventionWing(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
        list.splice(i,1); n++; continue;
      }
    }
    const clear = maidanContains(maidan, cx, cz) || LANDMARK_CLEAR.some((c) => Math.hypot(cx - c.x, cz - c.z) < c.r) || inGolgharPark(cx, cz)
      || hits.some(([h, L]) => L.clearInside && inside(h.pts, cx, cz));
    if (clear) { list.splice(i, 1); n++; }
  }
  return n;
}

// The far skyline's packed bounds (district-overview.js: int32 [x0, z0, x1, z1, h] in decimetres + a tile key,
// stride 6): raise the landmark boxes to the same height.
export function patchOverview(bounds, maidan, courtModel = false) {
  for (let i = 0; i + 5 < bounds.length; i += 6) {
    const cx = (bounds[i] + bounds[i + 2]) / 20, cz = (bounds[i + 1] + bounds[i + 3]) / 20;
    for (const L of LANDMARK_SPECS) if (Math.hypot(cx - L.x, cz - L.z) < 8) bounds[i + 4] = Math.round((PLINTH + L.floors * FH) * 10);
    if (courtModel && isCourtMain(cx, cz, (bounds[i + 2] - bounds[i]) / 10)) bounds[i + 4] = -1;
    if (conventionWing(bounds[i]/10,bounds[i+1]/10,bounds[i+2]/10,bounds[i+3]/10,true)) bounds[i+4] = 0;
    if (maidanContains(maidan, cx, cz) || LANDMARK_CLEAR.some(c => Math.hypot(cx - c.x, cz - c.z) < c.r) || inGolgharPark(cx, cz)) bounds[i + 4] = 0;
  }
}

// Microsoft's machine-detected footprints (tagged 2 / 3) that lie wholly on mapped park or pitch land are
// tents, stages and shade structures, not houses: Gandhi Maidan had two flats standing on its lawn.
// Mapped OSM buildings in parks (museums, temples, pavilions) are kept.
export function dropParkDetections(list, land) {
  if (!land) return 0;
  const open = (x, z) => { const c = land.classAt(x, z); return c === 4 || c === 5; };
  let n = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    // tagged 2 also marks OSM footprints whose height was estimated: only a machine source counts here
    if (!(b.tagged >= 2) || b.name || /OpenStreetMap/i.test(b.src || '') || !b.pts?.length) continue;
    let cx = 0, cz = 0;
    for (const [x, z] of b.pts) { cx += x / b.pts.length; cz += z / b.pts.length; }
    if (open(cx, cz) && b.pts.every(([x, z]) => open(x, z))) { list.splice(i, 1); n++; }
  }
  return n;
}
