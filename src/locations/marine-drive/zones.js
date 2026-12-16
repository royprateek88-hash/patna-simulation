import { STREET_WIDTHS } from '../../realmap/network.js';
import { maidanContains } from '../../realmap/landmark-patch.js';

export function installZones(W, { osm, river, streets, maidanRing, index }) {
  const places = osm.poi.places.filter((p) => /suburb|neighbourhood|quarter|locality/.test(p.k));
  const ghatNames = river.zones; // [real-river] OSM ghats + the known ones missing from the extract
  // well-known landmarks name the area around them (markets, maidans, hospitals, colleges)
  const landmarks = osm.poi.pois.filter(
    (p) =>
      /market|maidan|chowk|hospital|college|university|park|stadium|mandir|masjid|gurudwara|church|museum|court|secretariat|bhawan|bhavan|golambar|\bmor\b|club/i.test(
        p.n
      ) && p.n.length < 34
  );
  // the named street under the player (Bailey Road, Ashok Rajpath, Fraser Road...): 40 m cells of segments,
  // sticky while still on it so a cross street at a junction does not flicker the banner
  const ROAD_W = STREET_WIDTHS,
    roadGrid = new Map(),
    rk = (a, b) => a * 100003 + b;
  for (const st of streets) {
    if (!st.name || st.cls > 4 || (st.cls > 1 && st.br) || /ganga path|marine drive/i.test(st.name)) continue;
    const name = st.name
        .replace(/\s*\(.*?\)/g, '')
        .replace(/\s+(flyover|underpass)$/i, '')
        .trim(),
      half = (st.w || ROAD_W[st.cls]) / 2;
    for (let i = 0; i + 1 < st.pts.length; i++) {
      const [ax, az] = st.pts[i],
        [bx, bz] = st.pts[i + 1],
        seg = { ax, az, bx, bz, name, half };
      for (let gx = Math.floor(Math.min(ax, bx) / 40); gx <= Math.floor(Math.max(ax, bx) / 40); gx++)
        for (let gz = Math.floor(Math.min(az, bz) / 40); gz <= Math.floor(Math.max(az, bz) / 40); gz++) {
          const k = rk(gx, gz);
          if (!roadGrid.has(k)) roadGrid.set(k, []);
          roadGrid.get(k).push(seg);
        }
    }
  }
  const segDist = (s, x, z) => {
    const dx = s.bx - s.ax,
      dz = s.bz - s.az,
      L2 = dx * dx + dz * dz || 1,
      t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
    return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
  };
  let onRoad = null;
  const roadAt = (x, z) => {
    let best = null,
      bd = Infinity,
      keep = false;
    for (let gx = Math.floor(x / 40) - 1; gx <= Math.floor(x / 40) + 1; gx++)
      for (let gz = Math.floor(z / 40) - 1; gz <= Math.floor(z / 40) + 1; gz++)
        for (const sg of roadGrid.get(rk(gx, gz)) || []) {
          const d = segDist(sg, x, z);
          if (sg.name === onRoad && d < sg.half + 9) keep = true;
          if (d < sg.half + 3 && d < bd) {
            bd = d;
            best = sg.name;
          }
        }
    return (onRoad = keep ? onRoad : best);
  };
  W.zoneAt = (z, x) => {
    if (maidanContains(maidanRing, x, z)) return 'Gandhi Maidan';
    const landmark = W.landmarkAt?.(x, z);
    if (landmark) return landmark.n;
    let gb = null,
      gd = 420;
    for (const g of ghatNames) {
      const d = Math.hypot(g.x - x, g.z - z);
      if (d < gd) {
        gd = d;
        gb = g;
      }
    }
    if (gb) return gb.n;
    let lb = null,
      ld = 450;
    for (const p of landmarks) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < ld) {
        ld = d;
        lb = p;
      }
    }
    const road = roadAt(x, z);
    if (road) return lb && ld < 260 ? `${road} · ${lb.n}` : road;
    if (lb) return lb.n;
    let pb = null,
      pd = 2600;
    for (const p of places) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < pd && (!(p.street || p.anchor) || d < 650)) {
        pd = d;
        pb = p;
      }
    }
    return pb ? pb.n : index.about(x, z) > 1500 ? 'Patna' : 'JP Ganga Path';
  };

  return { places, ghatNames };
}
