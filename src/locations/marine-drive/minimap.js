import { drawPatrolMarkers } from '../../ui/hud.js';
import { SpatialGrid } from '../../realmap/city.js';
import { CW_IN, CW_OUT } from '../../realmap/data.js';
import { streetWidth } from '../../realmap/network.js';

// Build the static raster and spatial indexes once per world. The HUD calls
// drawMinimap each frame with the current heading, position and traffic.
export function installMinimap(W, { osm, river, allB, streets, links, RB, cws, index, ghatZones }) {
  const mapCanvas = document.createElement('canvas');
  {
    // land raster as an image whose pixel x axis = world x (north) and y axis = world z (east)
    const Lw = osm.land.w,
      Lh = osm.land.h,
      src = osm.land.img.data;
    mapCanvas.width = Lh;
    mapCanvas.height = Lw;
    const g = mapCanvas.getContext('2d'),
      id = g.createImageData(Lh, Lw);
    const COLS = [
      [43, 43, 48],
      [22, 56, 74],
      [120, 108, 82],
      [44, 64, 44],
      [47, 90, 44],
      [70, 96, 52],
      [52, 70, 44],
      [56, 56, 60],
      [46, 62, 46],
    ];
    for (let r = 0; r < Lh; r++)
      for (let cI = 0; cI < Lw; cI++) {
        const cls = src[r * Lw + cI],
          col = COLS[cls] || COLS[0];
        const px = Lh - 1 - r,
          py = cI,
          o = (py * Lh + px) * 4;
        id.data[o] = col[0];
        id.data[o + 1] = col[1];
        id.data[o + 2] = col[2];
        id.data[o + 3] = 255;
      }
    g.putImageData(id, 0, 0);
    river.paintMinimap(g, osm.land); // [real-river]
  }
  const bGrid = new SpatialGrid(100);
  for (const b of allB) {
    let x0 = 1e9,
      z0 = 1e9,
      x1 = -1e9,
      z1 = -1e9;
    for (const [x, z] of b.pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    bGrid.addBox(x0, z0, x1, z1, b);
  }
  const sGrid = new SpatialGrid(100);
  for (const s of streets)
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const [ax, az] = s.pts[i],
        [bx, bz] = s.pts[i + 1];
      sGrid.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [
        ax,
        az,
        bx,
        bz,
        streetWidth(s),
      ]);
    }
  const mappedRoads = new SpatialGrid(100);
  for (const l of [...links, ...RB.decks])
    for (let i = 1; i < l.p.length; i++) {
      const [ax, az] = l.p[i - 1],
        [bx, bz] = l.p[i];
      mappedRoads.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), [
        ax,
        az,
        bx,
        bz,
        l.hw * 2,
      ]);
    }
  const mapByWidth = new Map(),
    mapSeen = new Set(),
    mapQuery = {};
  W.drawMinimap = (g, S, px, pz, heading, traffic, parked) => {
    const sc = 0.6;
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#2b2b30';
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(heading);
    g.scale(-sc, -sc);
    g.translate(-px, -pz);
    g.imageSmoothingEnabled = true;
    g.drawImage(mapCanvas, osm.land.x0, osm.land.z0, osm.land.x1 - osm.land.x0, osm.land.z1 - osm.land.z0);
    // one path per street width and one for all buildings: a stroke or fill per segment was most of the cost
    const reach = S / 2 / sc + 14;
    g.strokeStyle = '#4a4a50';
    g.lineCap = 'round';
    for (const list of mapByWidth.values()) list.length = 0;
    mapSeen.clear();
    for (const seg of sGrid.around(px, pz, reach, mapSeen)) {
      if (!mapByWidth.has(seg[4])) mapByWidth.set(seg[4], []);
      mapByWidth.get(seg[4]).push(seg);
    }
    mapByWidth.forEach((list, width) => {
      if (!list.length) return;
      g.lineWidth = width;
      g.beginPath();
      for (const [ax, az, bx, bz] of list) {
        g.moveTo(ax, az);
        g.lineTo(bx, bz);
      }
      g.stroke();
    });
    g.fillStyle = '#3c3a40';
    g.beginPath();
    mapSeen.clear();
    if (W.overview) {
      const r = W.overview.records;
      for (const i of W.overview.near(px, pz, reach, mapSeen)) {
        g.rect(r[i] / 10, r[i + 1] / 10, (r[i + 2] - r[i]) / 10, (r[i + 3] - r[i + 1]) / 10);
      }
    } else
      for (const b of bGrid.around(px, pz, reach, mapSeen)) {
        const pts = b.pts;
        g.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
        g.closePath();
      }
    g.fill();
    g.strokeStyle = '#6a6d76';
    g.lineWidth = CW_OUT - CW_IN;
    for (let ci = 0; ci < cws.length; ci++) {
      const c = cws[ci],
        r = index.query(px, pz, 400, ci, mapQuery);
      if (!r) continue;
      g.beginPath();
      for (let i = Math.max(0, r.i - 120), k = 0; i < Math.min(c.n, r.i + 120); i++, k++) {
        const off = (CW_IN + CW_OUT) / 2;
        const x = c.x[i] + c.nx[i] * off,
          z = c.z[i] + c.nz[i] * off;
        k ? g.lineTo(x, z) : g.moveTo(x, z);
      }
      g.stroke();
    }
    g.strokeStyle = '#5e6068';
    mapSeen.clear();
    for (const [ax, az, bx, bz, width] of mappedRoads.around(px, pz, reach, mapSeen)) {
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(ax, az);
      g.lineTo(bx, bz);
      g.stroke();
    }
    g.fillStyle = '#c9ab80';
    for (const gz of ghatZones) {
      g.beginPath();
      g.arc(gz.ex, gz.ez, 12, 0, Math.PI * 2);
      g.fill();
    }
    if (traffic)
      for (const v of traffic.vehicles) {
        if (!v.active || Math.abs(v.z - pz) > 320 || Math.abs(v.x - px) > 320) continue;
        g.fillStyle =
          v.type === 'bike' ? '#c9d3e0' : v.type === 'bus' || v.type === 'truck' ? '#f0b040' : '#e8e8e8';
        g.fillRect(v.x - 1, v.z - 2, 2, 4);
      }
    g.fillStyle = '#58c4ff';
    for (const p of parked || []) g.fillRect(p.x - 1.2, p.z - 2.2, 2.4, 4.4);
    drawPatrolMarkers(g, traffic?.patrols, traffic?.age);
    g.restore();
    g.save();
    g.translate(S / 2, S / 2);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(6, 7);
    g.lineTo(0, 3);
    g.lineTo(-6, 7);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    // north marker (the Ganga is to the north)
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(heading - Math.PI / 2);
    g.fillStyle = '#7fd0ff';
    g.font = 'bold 11px system-ui';
    g.textAlign = 'center';
    g.fillText('N · GANGA', 0, -S / 2 + 16);
    g.restore();
  };
}
