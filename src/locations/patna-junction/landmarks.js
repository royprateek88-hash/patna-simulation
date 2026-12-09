// Patna Junction's two landmark models: the station's main building and Mahavir Mandir.
// Built by tools/blender/build_patna_landmarks.py (decals from tools/assets/landmark-atlas.mjs), Draco + WebP.
//
//   const { colliders, update, setNight } = await loadLandmarks(scene, { place, onNight, quality });
//
// Model convention: metres, +y up, origin = centre of the OSM footprint's oriented bounding box at ground level,
// local +z = the front (station: the forecourt façade, facing NNW; temple: the entrance, facing east), +x = to the
// right of someone looking at the front. World = rotateY(yaw) * local + (x, y, z) in the location frame
// (x metres north, z metres east of 25.6030 N, 85.1370 E). models/landmarks.json holds the exact OSM placement
// and the colliders in model space; place(name) may move a model, but a place within 30 m / 0.12 rad of the
// OSM one is treated as the same spot and snapped to it (the footprints are what the city cut out).
import * as THREE from 'three';

const BASE = new URL('../../../assets/locations/patna-junction/models/', import.meta.url).href;
const NAMES = ['station', 'mahavir-mandir'];
const LOD_FAR = { station: 320, 'mahavir-mandir': 200 };

// emissive response per material: [day, night] intensity (setNight blends)
const GLOW = {
  sign_lit: [0, 2.6], screen: [0.55, 1.2], window_lit: [0.15, 1.1], window_lit_warm: [0, 1.3], platform_glow: [0.35, 1.0],
  interior_glow: [0.25, 1.4], lamp: [0.2, 2.2], led_yellow: [0, 3], led_purple: [0, 3], led_white: [0, 2.5],
};

async function getLoader(opts) {
  if (opts.loader) return opts.loader;
  return (await import('../../assets.js')).loader;
}

export async function loadLandmarks(scene, opts = {}) {
  const loader = await getLoader(opts);
  const info = await fetch(BASE + 'landmarks.json').then((r) => r.json());
  const low = !!opts.quality?.low;
  const group = new THREE.Group(); group.name = 'patna-junction landmarks'; scene.add(group);
  const glowMats = [], flags = [], colliders = [];

  const loadOne = async (name) => {
    const [hi, lo] = await Promise.all([low ? null : loader.loadAsync(BASE + name + '.glb'), loader.loadAsync(BASE + name + '_lod1.glb')]);
    const osm = info[name];
    let p = opts.place?.(name) || null;
    if (!p || (Math.hypot(p.x - osm.x, p.z - osm.z) < 30 && Math.abs(Math.atan2(Math.sin(p.yaw - osm.yaw), Math.cos(p.yaw - osm.yaw))) < 0.12)) p = { ...osm, y: p?.y ?? 0 };
    const lod = new THREE.LOD(); lod.name = name;
    for (const [g, dist] of [[hi, 0], [lo, hi ? LOD_FAR[name] : 0]]) {
      if (!g) continue;
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material, n = m.name;
        const overlay = /^decal|^grime/.test(n);
        o.castShadow = !overlay && !/^(flag|led_|lamp|window|screen|sign_lit|platform_glow|interior)/.test(n);
        o.receiveShadow = true;
        if (overlay) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
        if (n === 'grime') { m.depthWrite = false; m.transparent = true; o.renderOrder = 1; }
        if (GLOW[n]) { m.userData.glow = GLOW[n]; if (!m.emissiveMap) m.emissive ??= new THREE.Color(1, 1, 1); glowMats.push(m); }
        if (n === 'flag') flags.push({ mesh: o, base: o.geometry.attributes.position.array.slice() });
        o.matrixAutoUpdate = false; o.updateMatrix();
      });
      lod.addLevel(g.scene, dist);
    }
    lod.position.set(p.x, p.y || 0, p.z); lod.rotation.y = p.yaw; lod.updateMatrix(); lod.matrixAutoUpdate = false;
    group.add(lod);
    // colliders to the location frame
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const W = (x, z) => [p.x + x * c + z * s, p.z - x * s + z * c];
    for (const k of info.colliders[name] || []) {
      if (k.pts) colliders.push({ pts: k.pts.map(([x, z]) => W(x, z)), y0: 0, y1: k.y1, name });
      else if (k.r) { const [x, z] = W(k.x, k.z); colliders.push({ x, z, r: k.r, y1: k.y1, name }); }
      else { const [x, z] = W(k.x, k.z); colliders.push({ x, z, hw: k.hw, hl: k.hl, yaw: p.yaw + k.yaw, y1: k.y1, name }); }
    }
    return lod;
  };
  const lods = await Promise.all(NAMES.map(loadOne));

  // flag: hoisted along local +u from the mast; a travelling wave grows towards the fly end
  const fi = info.flag;
  for (const f of flags) {
    const a = f.base, n = a.length / 3, u = new Float32Array(n);
    // flag direction: from the mast to the vertex farthest from it (horizontal)
    let far = 0, dx = 1, dz = 0;
    for (let i = 0; i < n; i++) { const ex = a[i * 3] - fi.mast[0], ez = a[i * 3 + 2] - fi.mast[1], d = Math.hypot(ex, ez); if (d > far) { far = d; dx = ex / d; dz = ez / d; } }
    for (let i = 0; i < n; i++) u[i] = ((a[i * 3] - fi.mast[0]) * dx + (a[i * 3 + 2] - fi.mast[1]) * dz) / far;
    Object.assign(f, { u, nx: -dz, nz: dx });
  }
  let night = 0;
  const setNight = (v) => {
    night = v;
    for (const m of glowMats) { const [d, n] = m.userData.glow; m.emissiveIntensity = d + (n - d) * v; }
  };
  setNight(0);
  opts.onNight?.(setNight);

  let t = 0, acc = 0;
  const update = (dt = 1 / 60) => {
    t += dt; acc += dt;
    if (acc < 1 / 30) return; acc = 0;           // flag at 30 Hz is plenty
    for (const f of flags) {
      const pos = f.mesh.geometry.attributes.position, a = pos.array, b = f.base;
      for (let i = 0; i < f.u.length; i++) {
        const u = f.u[i], w = Math.sin(u * 7 - t * 5.5) * 0.45 * u + Math.sin(u * 13 - t * 9) * 0.08 * u;
        a[i * 3] = b[i * 3] + f.nx * w; a[i * 3 + 1] = b[i * 3 + 1] - u * u * 0.25; a[i * 3 + 2] = b[i * 3 + 2] + f.nz * w;
      }
      pos.needsUpdate = true; f.mesh.geometry.computeVertexNormals();
    }
  };
  return { group, lods, colliders, update, setNight, placement: { station: info.station, 'mahavir-mandir': info['mahavir-mandir'] } };
}
