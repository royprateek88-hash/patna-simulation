// Boring Road (J.P.N. Path) landmark and street kit, generated as GLBs.
//   node tools/assets/build-boring-road.mjs
// Writes assets/models/boring-road/boring-road.glb: one named node per landmark and street-kit item.
// Geometry is modelled here in metres (+Y up, front faces +Z, origin at ground centre); the shop boards,
// hoardings and banners are painted as SVG into one signage atlas (Hindi in Nirmala UI / Mangal, English in
// Arial) and every surface texture is procedural. Material names the runtime reacts to (src/realmap/boring-road.js):
//   sign_lit   backlit flex boards and hoardings (glow at night)
//   window_lit glazing with lit rooms behind (glow at night)
//   glass      showroom and curtain-wall glass
// References: docs/boring-road/references.md (OSM footprints, street photos used only as visual reference).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';

const require = createRequire(import.meta.url);
const draco3d = require('draco3dgltf');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'assets/models/boring-road');
const HI = 'Nirmala UI, Mangal', EN = 'Arial';

// ---------------------------------------------------------------------------------------------------------------
// Signage atlas: 2048 px wide shelves. Each board is an SVG fragment drawn into its own rectangle.
// ---------------------------------------------------------------------------------------------------------------
const ATLAS_W = 2048;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, '&apos;');
// shrink a line until it fits maxW (Arial bold averages ~0.6 em per glyph; Devanagari clusters are wider)
const fit = (size, s, maxW, hindi = false) => Math.min(size, maxW / Math.max(1, [...s].length * (hindi ? .5 : .7)));
const txt = (x, y, size, fill, s, { font = EN, weight = 'bold', anchor = 'middle', italic = false, spacing = 0 } = {}) =>
  `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''} fill="${fill}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ''}>${esc(s)}</text>`;
// flex board: coloured panel, Hindi line over English line, a phone strip, a little sun-fade at the top edge
function board(w, h, bg, hindi, english, { fg = '#fff', accent = '#ffd84a', sub = '', logo = null } = {}) {
  const fade = `<rect width="${w}" height="${h * .18}" fill="#fff" opacity=".10"/>`;
  const lx = logo ? h * .62 : 0;
  const mid = (w + lx) / 2;
  const icon = logo ? `<circle cx="${h * .36}" cy="${h * .5}" r="${h * .3}" fill="${logo}"/><circle cx="${h * .36}" cy="${h * .5}" r="${h * .3}" fill="none" stroke="#fff" stroke-width="5"/>` : '';
  const room = (w - lx) * .92;
  const sizeH = fit(h * .36, hindi, room, true);
  const sizeE = fit(hindi ? h * .26 : h * .4, english, room);
  return `<rect width="${w}" height="${h}" fill="${bg}"/>${fade}${icon}` +
    (hindi ? txt(mid, h * .44, sizeH, fg, hindi, { font: HI }) : '') +
    txt(mid, hindi ? h * .76 : h * .62, sizeE, accent, english) +
    (sub ? txt(mid, h * .94, fit(h * .1, sub, room), fg, sub, { weight: 'normal' }) : '') +
    `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="4"/>`;
}
// coaching hoarding with topper portraits as simple silhouettes (no real faces)
function coaching(w, h, bg, name, lines, hindi, accent = '#ffd400') {
  const n = 3, r = h * .11, col = w * .54;
  let toppers = '';
  for (let i = 0; i < n; i++) {
    const cx = w * .6 + i * r * 2.5, cy = h * .5;
    toppers += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f6f1e6"/><circle cx="${cx}" cy="${cy - r * .25}" r="${r * .42}" fill="#4a3426"/>` +
      `<path d="M${cx - r * .75} ${cy + r * .85} Q${cx} ${cy - r * .1} ${cx + r * .75} ${cy + r * .85}Z" fill="#30425e"/>` +
      `<rect x="${cx - r}" y="${cy + r * 1.05}" width="${r * 2}" height="${h * .1}" fill="${accent}"/>` +
      txt(cx, cy + r * 1.05 + h * .08, h * .07, '#111', ['AIR 12', 'AIR 47', 'RANK 3'][i]);
  }
  return `<rect width="${w}" height="${h}" fill="${bg}"/><rect y="${h * .8}" width="${w}" height="${h * .2}" fill="${accent}"/>` +
    txt(w * .04, h * .22, fit(h * .17, name, w * .92), '#fff', name, { anchor: 'start' }) +
    txt(w * .04, h * .38, fit(h * .1, hindi, col, true), accent, hindi, { anchor: 'start', font: HI }) +
    lines.map((l, i) => txt(w * .04, h * .53 + i * h * .1, fit(h * .075, '• ' + l, col), '#fff', '• ' + l, { anchor: 'start', weight: 'normal' })).join('') +
    toppers + txt(w / 2, h * .935, fit(h * .09, 'ADMISSION OPEN · BORING ROAD, PATNA', w * .9), '#111', 'ADMISSION OPEN · BORING ROAD, PATNA');
}
function adBrand(w, h, bg, big, small, fg = '#fff', accent = '#ffd84a') {
  return `<rect width="${w}" height="${h}" fill="${bg}"/><circle cx="${w * .86}" cy="${h * .5}" r="${h * .55}" fill="#fff" opacity=".12"/>` +
    txt(w * .06, h * .5, fit(h * .3, big, w * .88, /[ऀ-ॿ]/.test(big)), fg, big, { anchor: 'start', font: /[ऀ-ॿ]/.test(big) ? HI : EN }) + txt(w * .06, h * .78, fit(h * .13, small, w * .88), accent, small, { anchor: 'start' });
}

// green overhead direction sign (NHAI style): header with the junction name, then arrow columns
const arrow = (dir, cx, cy, k) => {
  const r = { up: 0, right: 90, down: 180, left: -90, upright: 45, upleft: -45 }[dir];
  return `<g transform="translate(${cx} ${cy}) rotate(${r}) scale(${k})"><path d="M0 -40 L28 -6 L10 -6 L10 40 L-10 40 L-10 -6 L-28 -6Z" fill="#fff"/></g>`;
};
function gantrySign(w, h, cols) {
  const head = h * .26, cw = w / cols.length;
  return `<rect width="${w}" height="${h}" fill="#0a6b3b"/><rect x="8" y="8" width="${w - 16}" height="${h - 16}" fill="none" stroke="#fff" stroke-width="5" rx="10"/>` +
    `<rect x="8" y="8" width="${w - 16}" height="${head}" fill="#07552e" rx="10"/>` +
    txt(w / 2, head * .72, fit(head * .62, 'लोहिया पथ चक्र  ·  LOHIA PATH CHAKRA', w * .9, true), '#fff', 'लोहिया पथ चक्र  ·  LOHIA PATH CHAKRA', { font: HI }) +
    cols.map(([dir, hi, en], i) => {
      const cx = cw * i + cw / 2;
      return (i ? `<rect x="${cw * i - 2}" y="${head + 20}" width="4" height="${h - head - 40}" fill="#fff" opacity=".7"/>` : '') +
        arrow(dir, cx, head + h * .2, h * .0035) +
        txt(cx, head + h * .46, fit(h * .13, hi, cw * .86, true), '#fff', hi, { font: HI }) +
        txt(cx, head + h * .62, fit(h * .11, en, cw * .86), '#fff', en);
    }).join('');
}
const SIGNS = [
  // landmark name boards
  ['gvmall', 1024, 256, board(1024, 256, '#0d2c63', 'जी वी मॉल', 'G V MALL', { accent: '#ffffff', sub: 'BORING ROAD CHAURAHA' })],
  ['hangout', 1024, 192, board(1024, 192, '#1b1b1b', '', 'THE HANGOUT CAFE', { accent: '#ff9a2e', sub: 'FAMILY RESTAURANT · GROUND FLOOR' })],
  ['vmart', 512, 160, board(512, 160, '#c4161c', '', 'V-MART', { accent: '#fff' })],
  ['nath', 1024, 192, board(1024, 192, '#f2efe6', 'नाथ टावर', 'NATH TOWER', { fg: '#7a1d1d', accent: '#1f1f1f' })],
  ['boringcafe', 1024, 256, board(1024, 256, '#232a2e', '', 'THE BORING CAFÉ', { accent: '#f5c542', sub: '3RD & 4TH FLOOR · CAFE · ROOFTOP' })],
  ['harilal', 1024, 256, board(1024, 256, '#b3121b', 'हरिलाल्स स्वीट्स', "HARILAL'S", { sub: 'SWEETS · BAKERY · NAMKEEN · SINCE 1983' })],
  ['ancollege', 1024, 192, board(1024, 192, '#6b1414', 'अनुग्रह नारायण महाविद्यालय, पटना', 'A. N. COLLEGE, PATNA', { accent: '#f3d36b' })],
  ['pwc', 1024, 192, board(1024, 192, '#f4efe2', 'पटना वीमेंस कॉलेज', "PATNA WOMEN'S COLLEGE", { fg: '#1d3b6e', accent: '#7a1d1d', sub: 'AUTONOMOUS · PATNA UNIVERSITY' })],
  ['police', 512, 128, board(512, 128, '#1d3f8f', 'यातायात पुलिस', 'TRAFFIC POLICE', { accent: '#fff' })],
  ['momo', 512, 128, board(512, 128, '#e4572e', 'मोमो कॉर्नर', 'MOMO CORNER', { accent: '#fff8d6' })],
  ['litti', 512, 128, board(512, 128, '#2f6b2f', 'लिट्टी चोखा', 'LITTI CHOKHA', { accent: '#ffe066' })],
  ['chai', 512, 128, board(512, 128, '#7a3b12', 'कुल्हड़ चाय', 'KULHAD CHAI', { accent: '#ffd59a' })],
  // shopfront boards (real OSM names along the corridor plus ordinary trades)
  ['s_burger', 512, 128, board(512, 128, '#f3e6cf', '', 'BURGER KING', { accent: '#d62300' })],
  ['s_dominos', 512, 128, board(512, 128, '#0b6aa2', '', "DOMINO'S PIZZA", { accent: '#fff' })],
  ['s_chunilal', 512, 128, board(512, 128, '#5b1f6a', 'चुन्नीलाल मेगा मार्ट', 'CHUNILAL MEGA MART', { accent: '#ffd84a' })],
  ['s_vimal', 512, 128, board(512, 128, '#1c2541', 'विमल', 'VIMAL', { accent: '#e0c068' })],
  ['s_sevika', 512, 128, board(512, 128, '#6d0f12', 'सेविका ज्वेलर्स', 'SEVIKA JEWELLERS', { accent: '#f2c94c' })],
  ['s_jyoti', 512, 128, board(512, 128, '#ffffff', 'ज्योति पुंज हॉस्पिटल', 'JYOTI PUNJ HOSPITAL', { fg: '#c4161c', accent: '#0b5394' })],
  ['s_kokomojo', 512, 128, board(512, 128, '#14281d', '', 'KOKOMOJO CAFÉ', { accent: '#f6bd60' })],
  ['s_underground', 512, 128, board(512, 128, '#111111', '', 'UNDERGROUND CAFE', { accent: '#e63946' })],
  ['s_quality', 512, 128, board(512, 128, '#fff3c4', 'क्वालिटी कॉर्नर', 'QUALITY CORNER', { fg: '#8a1c1c', accent: '#1b4332' })],
  ['s_hdfc', 512, 128, board(512, 128, '#0f3f8f', '', 'HDFC BANK', { accent: '#fff', logo: '#e31e24' })],
  ['s_union', 512, 128, board(512, 128, '#c8102e', 'यूनियन बैंक', 'UNION BANK OF INDIA', { accent: '#fff' })],
  ['s_mobile', 512, 128, board(512, 128, '#00205b', 'श्री मोबाइल', 'SHREE MOBILE ZONE', { accent: '#7fdbff' })],
  ['s_medical', 512, 128, board(512, 128, '#0a7d3c', 'आरोग्य मेडिकल', 'AAROGYA MEDICAL HALL', { accent: '#fff', logo: '#ffffff' })],
  ['s_tailor', 512, 128, board(512, 128, '#3d2c8d', 'जैको टेलर्स', 'JAICO TAILORS', { accent: '#ffd84a' })],
  ['s_stationery', 512, 128, board(512, 128, '#ffb000', 'राज स्टेशनरी', 'RAJ STATIONERY', { fg: '#222', accent: '#7a1d1d' })],
  ['s_pw', 512, 128, board(512, 128, '#111111', '', 'PW VIDYAPEETH', { accent: '#ffffff', sub: 'IIT-JEE · NEET' })],
  ['s_khan', 512, 128, board(512, 128, '#0b3d2e', 'खान ग्लोबल स्टडीज़', 'KHAN GLOBAL STUDIES', { accent: '#ffd84a' })],
  ['s_cc', 512, 128, board(512, 128, '#0d47a1', '', 'CHARTERED COMMERCE', { accent: '#fff', sub: 'CA · CS · CMA' })],
  ['s_planet', 512, 128, board(512, 128, '#4a148c', '', 'PLANET SUCCESS', { accent: '#ffd84a' })],
  ['s_eduteria', 512, 128, board(512, 128, '#f4511e', '', 'EDUTERIA', { accent: '#fff' })],
  // hoardings and banners
  ['h_khan', 768, 384, coaching(768, 384, '#0b3d2e', 'KHAN GLOBAL STUDIES', ['BPSC · UPSC · SSC · RAILWAY', 'NEW BATCH FROM 1st JANUARY'], 'बिहार का सबसे भरोसेमंद संस्थान')],
  ['h_pw', 768, 384, coaching(768, 384, '#121212', 'PW VIDYAPEETH', ['IIT-JEE · NEET · FOUNDATION', 'SCHOLARSHIP TEST EVERY SUNDAY'], 'अब पटना में भी', '#e9ff3b')],
  ['h_cc', 768, 384, coaching(768, 384, '#0d47a1', 'CHARTERED COMMERCE', ['CA FOUNDATION · INTER · FINAL', '100+ SELECTIONS THIS YEAR'], 'कॉमर्स की पढ़ाई, पटना में')],
  ['h_planet', 768, 384, coaching(768, 384, '#4a148c', 'PLANET SUCCESS', ['NEET · JEE · BOARDS', 'SMALL BATCHES · DOUBT CLASSES'], 'सफलता की गारंटी', '#ffb300')],
  ['h_mobile', 768, 384, adBrand(768, 384, '#e10600', 'MEGA SALE', 'MOBILES · TVs · ACs — BORING ROAD STORE')],
  ['h_jewel', 768, 384, adBrand(768, 384, '#5c0a0a', 'शादी कलेक्शन', 'SEVIKA JEWELLERS · BORING ROAD', '#ffe9a8', '#f2c94c')],
  ['h_realty', 768, 384, adBrand(768, 384, '#155e63', '2 & 3 BHK', 'READY TO MOVE · S.K. PURI · BOOK NOW')],
  ['h_hospital', 768, 384, adBrand(768, 384, '#ffffff', '24×7 EMERGENCY', 'JYOTI PUNJ HOSPITAL · BORING ROAD', '#c4161c', '#0b5394')],
  // Lohia Path Chakra (Hartali Mor) gantries and plaque
  ['g_boring', 1024, 320, gantrySign(1024, 320, [['up', 'बोरिंग रोड', 'BORING ROAD'], ['right', 'गांधी मैदान', 'GANDHI MAIDAN'], ['left', 'हवाई अड्डा', 'AIRPORT']])],
  ['g_bailey', 1024, 320, gantrySign(1024, 320, [['up', 'बेली रोड', 'BAILEY ROAD'], ['upright', 'अटल पथ', 'ATAL PATH'], ['left', 'बोरिंग रोड', 'BORING ROAD']])],
  ['g_court', 1024, 320, gantrySign(1024, 320, [['up', 'हाई कोर्ट', 'HIGH COURT'], ['right', 'सचिवालय', 'SECRETARIAT'], ['left', 'सर्पेन्टाइन रोड', 'SERPENTINE ROAD']])],
  ['chakra_plaque', 1024, 256, board(1024, 256, '#2b2b2b', 'लोहिया पथ चक्र', 'LOHIA PATH CHAKRA', { accent: '#e9c46a', sub: 'HARTALI MOR · PATNA' })],
  // building textures (not lit)
  ['t_window', 256, 256, null], ['t_shutter', 256, 256, null], ['t_plaster', 256, 256, null], ['t_acp', 256, 256, null],
];

function windowTile() {
  // one bay x one storey: frame, two glass panes with a curtain or a lit room, sill and lintel
  return `<rect width="256" height="256" fill="#e9e4da"/><rect x="34" y="52" width="188" height="150" fill="#3a3f45"/>` +
    `<rect x="42" y="60" width="82" height="134" fill="#9db3c2"/><rect x="132" y="60" width="82" height="134" fill="#8aa1b2"/>` +
    `<rect x="42" y="60" width="82" height="60" fill="#d8c9a8" opacity=".55"/><path d="M42 60 L124 60 L124 194 L42 194Z" fill="url(#g)" opacity=".35"/>` +
    `<rect x="26" y="202" width="204" height="10" fill="#cfc8bb"/><rect x="26" y="40" width="204" height="12" fill="#d6d0c4"/>` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`;
}
// night emission for the window tile: only the panes light, one warm room and one curtained
function windowGlowTile() {
  return '<rect width="256" height="256" fill="#000"/><rect x="42" y="60" width="82" height="134" fill="#ffcf8a"/>' +
    '<rect x="132" y="60" width="82" height="134" fill="#6b5236"/><rect x="42" y="60" width="82" height="60" fill="#ffe2b0"/>';
}
function shutterTile() {
  let s = '<rect width="256" height="256" fill="#8d9195"/>';
  for (let y = 0; y < 256; y += 8) s += `<rect y="${y}" width="256" height="3" fill="#6d7175"/><rect y="${y + 3}" width="256" height="1" fill="#b4b8bb"/>`;
  return s + '<rect y="236" width="256" height="20" fill="#5d6064"/><rect x="118" y="238" width="20" height="10" fill="#2e3033"/>';
}
// broad, faint blotches with monsoon streaks below the top edge: dusty paint, not stone
function noiseTile(base, dark, seed, freq = '0.035', strength = .55) {
  return `<filter id="n${seed}"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="4" seed="${seed}"/>` +
    `<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${strength} 0"/></filter>` +
    `<rect width="256" height="256" fill="${base}"/><rect width="256" height="256" fill="${dark}" filter="url(#n${seed})"/>` +
    Array.from({ length: 7 }, (_, i) => `<rect x="${(i * 41 + seed * 13) % 240}" y="0" width="${3 + i % 3}" height="${60 + (i * 37) % 90}" fill="${dark}" opacity=".05"/>`).join('') +
    `<rect y="236" width="256" height="20" fill="${dark}" opacity=".12"/>`;
}

async function buildAtlas() {
  const placed = {};
  let x = 0, y = 0, row = 0;
  for (const [id, w, h] of SIGNS) {
    if (x + w > ATLAS_W) { x = 0; y += row; row = 0; }
    placed[id] = { x, y, w, h };
    x += w; row = Math.max(row, h);
  }
  const H = Math.pow(2, Math.ceil(Math.log2(y + row)));
  const body = SIGNS.map(([id, w, h, svg]) => {
    const p = placed[id];
    const inner = svg ?? (id === 't_window' ? windowTile() : id === 't_shutter' ? shutterTile()
      : id === 't_plaster' ? noiseTile('#ebe4d6', '#8a7658', 3, '0.012', .16) : noiseTile('#d9dde0', '#5b636b', 9, '0.01', .1));
    return `<svg x="${p.x}" y="${p.y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ATLAS_W}" height="${H}">${body}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const rect = {};
  for (const [id, { x: px, y: py, w, h }] of Object.entries(placed)) {
    const e = 1.5;   // inset against mip bleed
    rect[id] = [(px + e) / ATLAS_W, (py + e) / H, (px + w - e) / ATLAS_W, (py + h - e) / H];
  }
  return { png, rect, height: H };
}

// ---------------------------------------------------------------------------------------------------------------
// Tiny mesh builder: quads into per-material buckets, then one glTF mesh per node.
// ---------------------------------------------------------------------------------------------------------------
class Part {
  constructor() { this.b = new Map(); }
  bucket(mat) { if (!this.b.has(mat)) this.b.set(mat, { p: [], n: [], uv: [], i: [] }); return this.b.get(mat); }
  // quad a-b-c-d counter-clockwise seen from the front; uv: [u0,v0,u1,v1] (v0 = top of the image)
  quad(mat, a, b, c, d, uv = [0, 0, 1, 1]) {
    const B = this.bucket(mat), base = B.p.length / 3;
    const ux = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], vx = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [ux[1] * vx[2] - ux[2] * vx[1], ux[2] * vx[0] - ux[0] * vx[2], ux[0] * vx[1] - ux[1] * vx[0]];
    const l = Math.hypot(...n) || 1;
    for (const v of [a, b, c, d]) { B.p.push(...v); B.n.push(n[0] / l, n[1] / l, n[2] / l); }
    const [u0, v0, u1, v1] = uv;
    B.uv.push(u0, v1, u1, v1, u1, v0, u0, v0);
    B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // axis-aligned box from (x0,y0,z0) to (x1,y1,z1); faces: {front,back,left,right,top,bottom} -> [mat, uv] or mat
  // 'tile' uv repeats the texture every `tile` metres (window tiles use one bay x one storey).
  box(x0, y0, z0, x1, y1, z1, mat, { tile = 0, faces = {}, skip = '' } = {}) {
    const f = (k) => faces[k] ?? mat;
    const tuv = (w, h) => tile ? [0, 0, w / (tile.x ?? tile), h / (tile.y ?? tile)] : [0, 0, 1, 1];
    const get = (k, w, h) => { const v = f(k); return Array.isArray(v) ? v : [v, tuv(w, h)]; };
    const W = x1 - x0, H = y1 - y0, D = z1 - z0;
    if (!skip.includes('F')) { const [m, uv] = get('front', W, H); this.quad(m, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uv); }
    if (!skip.includes('B')) { const [m, uv] = get('back', W, H); this.quad(m, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], uv); }
    if (!skip.includes('R')) { const [m, uv] = get('right', D, H); this.quad(m, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], uv); }
    if (!skip.includes('L')) { const [m, uv] = get('left', D, H); this.quad(m, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], uv); }
    if (!skip.includes('T')) { const [m, uv] = get('top', W, D); this.quad(m, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], uv); }
    if (!skip.includes('D')) { const [m, uv] = get('bottom', W, D); this.quad(m, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], uv); }
  }
  // flat panel facing +Z (or rotated about Y by yaw), centred at (cx, cy, cz)
  panel(mat, cx, cy, cz, w, h, uv, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (dx, dy) => [cx + dx * c, cy + dy, cz - dx * s];
    this.quad(mat, P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2), uv);
  }
  // vertical cylinder (pole, water tank)
  cylinder(mat, cx, y0, cz, r, h, seg = 10, cap = true) {
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
      const p = (a, y) => [cx + Math.sin(a) * r, y, cz + Math.cos(a) * r];
      this.quad(mat, p(a0, y0), p(a1, y0), p(a1, y0 + h), p(a0, y0 + h), [k / seg, 0, (k + 1) / seg, 1]);
      if (cap) { const B = this.bucket(mat); const base = B.p.length / 3; for (const v of [[cx, y0 + h, cz], p(a1, y0 + h), p(a0, y0 + h)]) { B.p.push(...v); B.n.push(0, 1, 0); B.uv.push(.5, .5); } B.i.push(base, base + 1, base + 2); }
    }
  }
  // box with centre c and half-extent vectors u (right), v (up), w (front)
  obox(mat, c, u, v, w) {
    const P = (a, b, d) => [c[0] + u[0] * a + v[0] * b + w[0] * d, c[1] + u[1] * a + v[1] * b + w[1] * d, c[2] + u[2] * a + v[2] * b + w[2] * d];
    this.quad(mat, P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1));
    this.quad(mat, P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1));
    this.quad(mat, P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1));
    this.quad(mat, P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1));
    this.quad(mat, P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1));
    this.quad(mat, P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1));
  }
  tris() { let t = 0; for (const B of this.b.values()) t += B.i.length / 3; return t; }
}

// ---------------------------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------------------------
const FH = 3.4;   // commercial storey height
let R;           // atlas rects, set after the atlas is built
const win = { x: 3.2, y: FH };
const plasterTile = 2.5;

// shopfront row along the +Z face of a block: shutters / glass bays and a flex board over each bay
function shopfronts(P, x0, x1, z, boards, { depth = .25, h = 3.1 } = {}) {
  const n = boards.length, bw = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const a = x0 + i * bw, b = a + bw;
    const open = i % 3 !== 2;
    // pillar between bays
    P.box(a, 0, z - .05, a + .3, h + 1.4, z + .15, 'plaster', { tile: plasterTile });
    // shutter box and bay
    if (open) {
      P.box(a + .3, 0.15, z - depth, b, h - .2, z - depth + .05, 'glass');
      P.box(a + .3, h - .2, z - depth, b, h, z + .1, 'shutter', { tile: 2 });
      P.box(a + .3, 0, z - depth - 1.2, b, .15, z + .3, 'tile', { tile: 1 });   // tiled step
    } else {
      P.panel('shutter', (a + b) / 2 + .15, h / 2, z, bw - .3, h, [R.t_shutter[0], R.t_shutter[1], R.t_shutter[2], R.t_shutter[3]]);
    }
    // flex board above the bay, slightly proud of the wall
    const r = R[boards[i]];
    P.box(a + .2, h + .1, z + .05, b - .1, h + 1.3, z + .25, 'steel', { faces: { front: ['sign_lit', r] } });
  }
}

// upper floors on a block face: windows (window_lit tile) in plaster, optional AC units on brackets
function upperFloors(P, x0, x1, z, y0, floors, { acp = false } = {}) {
  const w = x1 - x0, H = floors * FH;
  if (acp) {
    // curtain wall with ACP fins and floor bands
    P.box(x0 + .4, y0, z - .3, x1 - .4, y0 + H, z - .2, 'glass', { tile: win });
    P.panel('window_lit', (x0 + x1) / 2, y0 + H / 2, z - .19, w - .8, H, [0, 0, (w - .8) / win.x, floors]);
    for (let k = 0; k <= floors; k++) P.box(x0, y0 + k * FH - .18, z - .3, x1, y0 + k * FH + .22, z + .05, 'acp');
    for (let f = x0; f <= x1 + .01; f += (x1 - x0) / 6) P.box(f - .15, y0, z - .3, f + .15, y0 + H, z + .15, 'acp');
  } else {
    P.panel('window_lit', (x0 + x1) / 2, y0 + H / 2, z + .01, w, H, [0, 0, w / win.x, floors]);
    for (let k = 1; k <= floors; k++) P.box(x0 - .1, y0 + k * FH - .2, z - .05, x1 + .1, y0 + k * FH, z + .35, 'plaster', { tile: plasterTile });
    // AC outdoor units every other bay
    for (let k = 0; k < floors; k++) for (let b = x0 + 1.2 + (k % 2) * 3.2; b < x1 - 1; b += 6.4) {
      P.box(b, y0 + k * FH + .4, z + .02, b + .85, y0 + k * FH + 1, z + .35, 'ac');
    }
  }
}

function roofKit(P, x0, x1, z0, z1, y, { tanks = 2, hoarding = null, hoardingW = 9 } = {}) {
  // parapet
  P.box(x0, y, z0, x1, y + 1, z0 + .2, 'plaster', { tile: plasterTile });
  P.box(x0, y, z1 - .2, x1, y + 1, z1, 'plaster', { tile: plasterTile });
  P.box(x0, y, z0, x0 + .2, y + 1, z1, 'plaster', { tile: plasterTile });
  P.box(x1 - .2, y, z0, x1, y + 1, z1, 'plaster', { tile: plasterTile });
  // black plastic water tanks on a stand
  for (let k = 0; k < tanks; k++) {
    const cx = x0 + 2 + k * 1.8, cz = z0 + 2;
    P.box(cx - .8, y, cz - .8, cx + .8, y + .8, cz + .8, 'steel');
    P.cylinder('tank', cx, y + .8, cz, .62, 1.25, 12);
  }
  if (hoarding) {
    // steel frame rooftop hoarding facing +Z
    const hw = hoardingW, hh = hw / 2, cx = (x0 + x1) / 2, cz = z1 - 1.5, base = y + 1.5;
    for (const dx of [-hw / 2 + .5, hw / 2 - .5]) P.box(cx + dx - .12, y, cz - .6, cx + dx + .12, base + hh, cz - .4, 'steel');
    P.box(cx - hw / 2, base, cz - .3, cx + hw / 2, base + hh, cz - .15, 'steel', { faces: { front: ['sign_lit', R[hoarding]] } });
    P.box(cx - hw / 2, base - .25, cz - .2, cx + hw / 2, base - .12, cz + .6, 'steel');   // catwalk
  }
}

function gvMall() {
  const P = new Part(), w = 24, d = 40, x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  const floors = 5, top = FH * floors + 1.2;
  P.box(x0, 0, z0, x1, top, z1, 'plaster', { tile: plasterTile, faces: { front: 'acp', top: 'roof' }, skip: 'D' });
  // ground floor: big glass entrance with The Hangout Cafe on one side and V-Mart on the other
  P.box(x0 + .6, .2, z1, x1 - .6, 4.4, z1 + .08, 'glass');
  P.box(-3, 0, z1, 3, 4.6, z1 + 2.8, 'acp', { skip: 'D', faces: { bottom: 'acp' } });   // entrance canopy
  P.box(-3.2, 4.6, z1 + 2.2, 3.2, 5.6, z1 + 2.9, 'steel', { faces: { front: ['sign_lit', R.hangout] } });
  P.box(x0 + .8, 4.5, z1 + .1, -3.6, 5.7, z1 + .35, 'steel', { faces: { front: ['sign_lit', R.vmart] } });
  P.box(3.6, 4.5, z1 + .1, x1 - .8, 5.7, z1 + .35, 'steel', { faces: { front: ['sign_lit', R.s_dominos] } });
  // curtain wall above, mall name across the top band
  upperFloors(P, x0, x1, z1 + .3, 5.8, floors - 1, { acp: true });
  P.box(-9, top - 3.2, z1 + .35, 9, top - .3, z1 + .6, 'steel', { faces: { front: ['sign_lit', R.gvmall] } });
  // sides: plaster with windows and a big wrap banner
  for (const [side, x] of [['R', x1], ['L', x0]]) {
    const yaw = side === 'R' ? Math.PI / 2 : -Math.PI / 2;
    for (let f = 1; f < floors; f++) P.panel('window_lit', x + (side === 'R' ? .02 : -.02), 4.8 + f * FH - FH / 2 + .9, 0, d - 4, FH * .55, [0, .2, (d - 4) / win.x, .8], yaw);
  }
  P.box(x1 + .05, 6, 2, x1 + .3, 14, 18, 'steel', { faces: { right: ['sign_lit', R.h_mobile] } });
  roofKit(P, x0, x1, z0, z1, top, { tanks: 3, hoarding: 'h_khan', hoardingW: 14 });
  return P;
}

function nathTower() {
  const P = new Part(), w = 14, d = 16, x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  const floors = 6, top = FH * floors + .6;
  P.box(x0, 0, z0, x1, top, z1, 'plaster', { tile: plasterTile, faces: { top: 'roof' }, skip: 'D' });
  shopfronts(P, x0, x1, z1, ['s_mobile', 's_medical', 's_stationery', 's_tailor']);
  upperFloors(P, x0, x1, z1, 4.6, floors - 1);
  // The Boring Café across floors 3-4, coaching banner on floor 2, name board at the top
  P.box(x0 + .5, 4.6 + 2 * FH + .4, z1 + .4, x1 - .5, 4.6 + 4 * FH - .3, z1 + .6, 'steel', { faces: { front: ['sign_lit', R.boringcafe] } });
  P.box(x0 + .5, 4.6 + .4, z1 + .4, x1 - .5, 4.6 + FH - .3, z1 + .6, 'steel', { faces: { front: ['sign_lit', R.s_pw] } });
  P.box(-5, top - 2.2, z1 + .3, 5, top - .2, z1 + .5, 'steel', { faces: { front: ['sign_lit', R.nath] } });
  // stair core glazing on the right side, balconies on the left side
  P.panel('glass', x1 + .02, top / 2, z1 - 3, 2.4, top - 2, [0, 0, 1, 6], Math.PI / 2);
  roofKit(P, x0, x1, z0, z1, top, { tanks: 2 });
  return P;
}

function harilals() {
  const P = new Part(), w = 12, d = 12, x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  const floors = 3, top = FH * floors + .5;
  P.box(x0, 0, z0, x1, top, z1, 'plaster', { tile: plasterTile, faces: { top: 'roof' }, skip: 'D' });
  // the sweet counter: full glass, tiled plinth, red awning, big board
  P.box(x0 + .4, .2, z1, x1 - .4, 3.4, z1 + .08, 'glass');
  P.box(x0 + .4, 0, z1 + .1, x1 - .4, 1.1, z1 + .8, 'tile', { tile: .6 });
  P.box(x0 + .5, 1.1, z1 + .15, x1 - .5, 1.5, z1 + .75, 'glass');   // display case top
  const aw = P.bucket('awning');
  void aw;
  P.quad('awning', [x0, 3.6, z1 + 1.8], [x1, 3.6, z1 + 1.8], [x1, 4.4, z1 + .1], [x0, 4.4, z1 + .1], [0, 0, 6, 1]);
  P.box(x0 + .2, 4.5, z1 + .05, x1 - .2, 6.6, z1 + .3, 'steel', { faces: { front: ['sign_lit', R.harilal] } });
  upperFloors(P, x0, x1, z1, 6.8, floors - 2);
  roofKit(P, x0, x1, z0, z1, top, { tanks: 2, hoarding: 'h_jewel', hoardingW: 10 });
  return P;
}

// college gate: two pillars, a lintel with the name board, two wickets, boundary wall each side (along X)
function collegeGate(boardId, { body = 'gate', trim = 'trim', wall = 30, arch = false } = {}) {
  const P = new Part(), gw = 9;
  for (const s of [-1, 1]) {
    const cx = s * (gw / 2 + .6);
    P.box(cx - .8, 0, -.8, cx + .8, 6.4, .8, body, { tile: 1.5 });
    P.box(cx - .95, 6.4, -.95, cx + .95, 6.8, .95, trim);
    P.box(cx - .6, 6.8, -.6, cx + .6, 7.6, .6, body, { tile: 1.5 });
    P.cylinder('lamp', cx, 7.6, 0, .32, .5, 8);
    // wicket gate frame
    const wx = s * (gw / 2 + 2.4);
    P.box(wx - .35, 0, -.4, wx + .35, 3.4, .4, body, { tile: 1.5 });
    // boundary wall with railing
    const a = s > 0 ? wx + .35 : -wall, b = s > 0 ? wall : wx - .35;
    P.box(Math.min(a, b), 0, -.25, Math.max(a, b), 1.6, .25, body, { tile: 1.5, faces: { top: trim } });
    for (let r = Math.min(a, b) + .5; r < Math.max(a, b); r += 2.5) P.box(r - .2, 1.6, -.2, r + .2, 2.6, .2, body, { tile: 1.5 });
    P.box(Math.min(a, b), 2.45, -.05, Math.max(a, b), 2.55, .05, 'steel');
    P.box(Math.min(a, b), 1.6, -.03, Math.max(a, b), 2.5, .03, 'railing', { tile: { x: 1, y: .9 } });
  }
  // lintel with name board (both faces)
  const ly = arch ? 5.4 : 5.6;
  P.box(-gw / 2 - 1.4, ly, -.6, gw / 2 + 1.4, ly + 1.6, .6, trim);
  P.box(-gw / 2 - .8, ly + .1, .6, gw / 2 + .8, ly + 1.5, .7, 'steel', { faces: { front: ['sign_lit', R[boardId]] } });
  P.box(-gw / 2 - .8, ly + .1, -.7, gw / 2 + .8, ly + 1.5, -.6, 'steel', { faces: { back: ['sign_lit', R[boardId]] } });
  if (arch) {
    // pediment over the lintel: a stepped gable in the college's cream and maroon
    P.quad(trim, [-gw / 2 - 1.4, ly + 1.6, .6], [gw / 2 + 1.4, ly + 1.6, .6], [0, ly + 3.2, .6], [0, ly + 3.2, .6]);
    P.quad(trim, [gw / 2 + 1.4, ly + 1.6, -.6], [-gw / 2 - 1.4, ly + 1.6, -.6], [0, ly + 3.2, -.6], [0, ly + 3.2, -.6]);
  }
  // iron gate leaves, half open
  P.box(-gw / 2, 0, -.05, -.4, 2.8, .05, 'railing', { tile: { x: 1, y: 1 } });
  P.box(.4, 0, -.05, gw / 2, 2.8, .05, 'railing', { tile: { x: 1, y: 1 } });
  return P;
}

// street kit: each item is its own node, origin at its foot, front +Z
function unipole(adId) {
  const P = new Part(), hw = 9, hh = 4.5, top = 9;
  P.cylinder('steel', 0, 0, 0, .35, top - hh / 2, 12);
  P.box(-.8, top - hh / 2 - .4, -.8, .8, top - hh / 2, .8, 'steel');
  P.box(-hw / 2, top - hh / 2, -.15, hw / 2, top + hh / 2, .15, 'steel', { faces: { front: ['sign_lit', R[adId]], back: ['sign_lit', R[adId]] } });
  P.box(-hw / 2, top - hh / 2 - .25, .15, hw / 2, top - hh / 2 - .12, .9, 'steel');
  return P;
}
function policeBooth() {
  const P = new Part();
  P.cylinder('steel', 0, 0, 0, .9, .25, 12);
  P.box(-.75, .25, -.75, .75, 2.3, .75, 'boothwhite');
  P.box(-.65, 1.2, .74, .65, 2.1, .78, 'glass');
  P.box(-.9, 2.3, -.9, .9, 2.85, .9, 'boothred', { faces: { front: ['sign_lit', R.police], back: ['sign_lit', R.police] } });
  P.quad('boothred', [-1.3, 2.85, 1.3], [1.3, 2.85, 1.3], [0, 3.6, 0], [0, 3.6, 0]);
  P.quad('boothred', [1.3, 2.85, -1.3], [-1.3, 2.85, -1.3], [0, 3.6, 0], [0, 3.6, 0]);
  P.quad('boothred', [1.3, 2.85, 1.3], [1.3, 2.85, -1.3], [0, 3.6, 0], [0, 3.6, 0]);
  P.quad('boothred', [-1.3, 2.85, -1.3], [-1.3, 2.85, 1.3], [0, 3.6, 0], [0, 3.6, 0]);
  return P;
}
function cart(boardId, canopy) {
  const P = new Part();
  // pushcart on two bicycle wheels with a tarp canopy and a lit board
  P.box(-1, .7, -.55, 1, .95, .55, 'wood');
  P.box(-.95, .95, -.5, .95, 1.25, .5, 'steelbright');
  for (const s of [-1, 1]) { P.box(-.05 + s * .75, 0, -.6, .05 + s * .75, .7, -.5, 'steel'); P.box(-.05 + s * .75, 0, .5, .05 + s * .75, .7, .6, 'steel'); }
  P.cylinder('tyre', -1, .0, 0, .34, .12, 10);
  for (const [x, z] of [[-.95, -.5], [.95, -.5], [-.95, .5], [.95, .5]]) P.box(x - .03, 1.25, z - .03, x + .03, 2.3, z + .03, 'steel');
  P.quad(canopy, [-1.2, 2.3, .75], [1.2, 2.3, .75], [1.2, 2.45, -.75], [-1.2, 2.45, -.75]);
  P.box(-.95, 1.85, .5, .95, 2.25, .56, 'steel', { faces: { front: ['sign_lit', R[boardId]] } });
  P.cylinder('steelbright', .5, 1.25, 0, .22, .45, 10);   // steamer / kettle
  P.cylinder('lamp', -.4, 2.1, 0, .08, .15, 6);
  return P;
}
function verticalSign(ids) {
  const P = new Part(), h = .95;
  P.box(-.06, 0, -.06, .06, ids.length * h + 2.6, .06, 'steel');
  ids.forEach((id, i) => {
    const y = 2.6 + i * h;
    P.box(-1.6, y, -.1, 1.6, y + h - .08, .1, 'steel', { faces: { front: ['sign_lit', R[id]], back: ['sign_lit', R[id]] } });
  });
  return P;
}

// overhead direction gantry over a carriageway: posts at +-7 m, truss beam, double-sided sign (back is plain steel)
function gantry(signId) {
  const P = new Part(), half = 7, top = 7.6;
  for (const s of [-1, 1]) {
    P.box(s * half - .25, 0, -.25, s * half + .25, top, .25, 'steel_galv');
    P.box(s * half - .5, 0, -.5, s * half + .5, .4, .5, 'roof');   // footing
  }
  P.box(-half - .3, top - .9, -.2, half + .3, top - .7, .2, 'steel_galv');
  P.box(-half - .3, top - .1, -.2, half + .3, top + .1, .2, 'steel_galv');
  for (let x = -half; x < half; x += 1.4) P.obox('steel_galv', [x + .7, top - .4, 0], [.7, .3, 0], [-.05, .05, 0], [0, 0, .06]);
  P.box(-4.6, top - 2.9, .22, 4.6, top + .1, .35, 'steel_galv', { faces: { front: ['sign_lit', R[signId]] } });
  return P;
}
// a 24-spoke steel chakra on a stone plinth with the name plaque, for the junction island
function chakraMonument() {
  const P = new Part(), cy = 5.2, Rr = 2.6;
  P.box(-3, 0, -2, 3, .5, 2, 'roof');
  P.box(-2.4, .5, -1.5, 2.4, 1.9, 1.5, 'gate', { tile: 1.5, faces: { front: ['sign_lit', R.chakra_plaque] } });
  P.box(-2.6, 1.9, -1.7, 2.6, 2.2, 1.7, 'trim_ochre');
  for (const s of [-1, 1]) P.box(s * 1.2 - .18, 2.2, -.18, s * 1.2 + .18, cy - Rr * .55, .18, 'steelbright');
  const seg = 48;
  for (let k = 0; k < seg; k++) {   // rim
    const a = (k + .5) / seg * Math.PI * 2, t = Math.PI * 2 * Rr / seg / 2 + .02;
    const u = [Math.cos(a + Math.PI / 2) * t, Math.sin(a + Math.PI / 2) * t, 0], v = [Math.cos(a) * .16, Math.sin(a) * .16, 0];
    P.obox('steelbright', [Math.cos(a) * Rr, cy + Math.sin(a) * Rr, 0], u, v, [0, 0, .14]);
  }
  for (let k = 0; k < 24; k++) {   // spokes
    const a = k / 24 * Math.PI * 2, r = Rr / 2;
    P.obox('steelbright', [Math.cos(a) * r, cy + Math.sin(a) * r, 0], [Math.cos(a) * r, Math.sin(a) * r, 0], [-Math.sin(a) * .045, Math.cos(a) * .045, 0], [0, 0, .06]);
  }
  P.cylinder('steelbright', 0, cy - .001, -.2, .32, .001, 16, false);
  P.obox('steelbright', [0, cy, 0], [.34, 0, 0], [0, .34, 0], [0, 0, .2]);   // hub
  return P;
}
// one flex board, 1 x 1 m, centred, front +Z: the runtime scales it per bay and picks its sign from the atlas rects
function flexBoard() {
  const P = new Part();
  P.box(-.5, -.5, -.06, .5, .5, 0, 'steel');
  P.quad('sign_lit', [-.48, -.46, .005], [.48, -.46, .005], [.48, .46, .005], [-.48, .46, .005], [0, 0, 1, 1]);
  return P;
}

// ---------------------------------------------------------------------------------------------------------------
// glTF writer
// ---------------------------------------------------------------------------------------------------------------
async function texturePNG(svgBody, size = 256) {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${svgBody}</svg>`)).png().toBuffer();
}

async function writeGLB(file, nodes, atlas, tex) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(path.basename(file, '.glb'));
  const T = (name, png) => doc.createTexture(name).setImage(png).setMimeType('image/png');
  const signTex = T('boring_signs', atlas.png);
  const windowTex = T('window_bay', tex.window), windowGlowTex = T('window_glow', tex.windowGlow), plasterTex = T('plaster', tex.plaster), acpTex = T('acp', tex.acp);
  const shutterTex = T('shutter', tex.shutter), railTex = T('railing', tex.railing), tileTex = T('floor_tile', tex.tile);
  const M = (name, c, r = .85, m = 0, map = null, extra = {}) => {
    const mat = doc.createMaterial(name).setBaseColorFactor([...c, extra.alpha ?? 1]).setRoughnessFactor(r).setMetallicFactor(m);
    if (map) mat.setBaseColorTexture(map);
    if (extra.alpha < 1) mat.setAlphaMode('BLEND');
    if (extra.mask) mat.setAlphaMode('MASK').setAlphaCutoff(.5);
    if (extra.double) mat.setDoubleSided(true);
    return mat;
  };
  const mats = {
    plaster: M('plaster_dusty', [1, 1, 1], .92, 0, plasterTex),
    acp: M('acp_panel', [.84, .86, .88], .38, .55, acpTex),
    roof: M('roof_concrete', [.62, .6, .56], .95),
    glass: M('glass', [.36, .48, .54, .82], .08, .6, null, { alpha: .82 }),
    window_lit: M('window_lit', [1, 1, 1], .35, 0, windowTex).setEmissiveTexture(windowGlowTex).setEmissiveFactor([1, 1, 1]),
    sign_lit: M('sign_lit', [1, 1, 1], .5, 0, signTex),
    shutter: M('shutter', [1, 1, 1], .6, .5, shutterTex),
    steel: M('steel_dark', [.18, .19, .2], .55, .7),
    steelbright: M('steel_bright', [.78, .79, .8], .25, .9),
    steel_galv: M('steel_galvanised', [.62, .64, .66], .45, .8),
    tile: M('floor_tile', [1, 1, 1], .4, 0, tileTex),
    tank: M('water_tank', [.07, .07, .08], .5),
    ac: M('ac_unit', [.88, .88, .86], .5, .1),
    awning: M('awning_red', [.62, .08, .07], .8, 0, null, { double: true }),
    gate: M('gate_cream', [.93, .86, .7], .9, 0, plasterTex),
    gate_white: M('gate_white', [.97, .96, .92], .9, 0, plasterTex),
    trim: M('trim_maroon', [.42, .09, .08], .7),
    trim_ochre: M('trim_ochre', [.78, .55, .18], .75),
    railing: M('railing', [1, 1, 1], .5, .6, railTex, { mask: true, double: true }),
    lamp: M('lamp', [1, .93, .75], .3),
    boothwhite: M('booth_white', [.95, .95, .93], .6),
    boothred: M('booth_red', [.74, .1, .1], .6, 0, null, { double: true }),
    wood: M('cart_wood', [.45, .29, .16], .9),
    tyre: M('tyre', [.05, .05, .05], .9),
    tarp_blue: M('tarp_blue', [.12, .32, .62], .85, 0, null, { double: true }),
    tarp_orange: M('tarp_orange', [.86, .42, .1], .85, 0, null, { double: true }),
    tarp_green: M('tarp_green', [.16, .45, .2], .85, 0, null, { double: true }),
  };
  // the runtime maps board UVs into these atlas rects ([u0, v0, u1, v1], v0 at the image top)
  scene.setExtras({ signRects: Object.fromEntries(Object.entries(atlas.rect).filter(([id]) => /^(s_|h_)/.test(id))) });
  let tris = 0;
  for (const [name, P] of nodes) {
    const mesh = doc.createMesh(name);
    for (const [key, B] of P.b) {
      const mat = mats[key];
      if (!mat) throw Error('unknown material ' + key);
      mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(B.p)).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(B.n)).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(B.uv)).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(B.i)).setBuffer(buffer)));
    }
    scene.addChild(doc.createNode(name).setMesh(mesh));
    tris += P.tris();
  }
  // drop textures no material uses (the gates do not need the window tile, etc.)
  const used = new Set(doc.getRoot().listMeshes().flatMap(m => m.listPrimitives().map(p => p.getMaterial())));
  for (const m of doc.getRoot().listMaterials()) if (!used.has(m)) m.dispose();
  for (const t of doc.getRoot().listTextures()) if (!t.listParents().some(p => p !== doc.getRoot())) t.dispose();
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule(),
  });
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 86 }),
    draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  );
  const bytes = await io.writeBinary(doc);
  fs.writeFileSync(path.join(OUT, file), bytes);
  return { file, tris, kb: (bytes.byteLength / 1024).toFixed(0) };
}

// ---------------------------------------------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
for (const stale of ['boring-road-landmarks.glb', 'signage-atlas.png', 'signs-preview.png']) fs.rmSync(path.join(OUT, stale), { force: true });
const atlas = await buildAtlas();
R = atlas.rect;
fs.writeFileSync(path.join(ROOT, 'docs/boring-road/signs-atlas.png'), atlas.png);   // review copy, not shipped
const railing = '<rect width="256" height="256" fill="none"/>' + Array.from({ length: 9 }, (_, i) => `<rect x="${i * 32 + 12}" width="8" height="256" fill="#2b2b2b"/>`).join('') +
  '<rect y="0" width="256" height="14" fill="#2b2b2b"/><rect y="242" width="256" height="14" fill="#2b2b2b"/>';
const tex = {
  window: await texturePNG(windowTile()),
  windowGlow: await texturePNG(windowGlowTile()),
  plaster: await texturePNG(noiseTile('#ebe4d6', '#8a7658', 3, '0.012', .16)),
  acp: await texturePNG(noiseTile('#dfe3e6', '#5b636b', 9, '0.01', .1)),
  shutter: await texturePNG(shutterTile()),
  railing: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">${railing}</svg>`)).png().toBuffer(),
  tile: await texturePNG('<rect width="256" height="256" fill="#c9b9a3"/><path d="M0 128H256M128 0V256" stroke="#8e7f6c" stroke-width="4"/>' +
    '<rect width="256" height="256" fill="none" stroke="#8e7f6c" stroke-width="6"/>'),
};
for (const old of ['gv-mall', 'nath-tower', 'harilals', 'an-college-gate', 'pwc-gate', 'kit']) fs.rmSync(path.join(OUT, old + '.glb'), { force: true });
// One file, one copy of the signage atlas: landmarks and the street kit are separate named nodes.
const results = [await writeGLB('boring-road.glb', [
  ['gv_mall', gvMall()], ['nath_tower', nathTower()], ['harilals', harilals()],
  ['an_college_gate', collegeGate('ancollege', { body: 'gate', trim: 'trim' })],
  ['pwc_gate', collegeGate('pwc', { body: 'gate_white', trim: 'trim_ochre', arch: true })],
  ['unipole_khan', unipole('h_khan')], ['unipole_pw', unipole('h_pw')], ['unipole_cc', unipole('h_cc')],
  ['unipole_planet', unipole('h_planet')], ['unipole_realty', unipole('h_realty')], ['unipole_hospital', unipole('h_hospital')],
  ['unipole_mobile', unipole('h_mobile')], ['unipole_jewel', unipole('h_jewel')],
  ['police_booth', policeBooth()],
  ['cart_momo', cart('momo', 'tarp_orange')], ['cart_litti', cart('litti', 'tarp_green')], ['cart_chai', cart('chai', 'tarp_blue')],
  ['vsign_a', verticalSign(['s_khan', 's_cc', 's_planet', 's_eduteria'])],
  ['vsign_b', verticalSign(['s_jyoti', 's_medical', 's_mobile'])],
  ['vsign_c', verticalSign(['s_chunilal', 's_vimal', 's_sevika', 's_quality'])],
  ['vsign_d', verticalSign(['s_kokomojo', 's_underground', 's_burger'])],
  ['vsign_e', verticalSign(['s_hdfc', 's_union', 's_tailor', 's_stationery'])],
  ['gantry_boring', gantry('g_boring')], ['gantry_bailey', gantry('g_bailey')], ['gantry_court', gantry('g_court')],
  ['chakra_monument', chakraMonument()], ['flex_board', flexBoard()],
], atlas, tex)];
for (const r of results) console.log(`${r.file.padEnd(20)} ${String(r.tris).padStart(6)} tris  ${r.kb} KB`);
