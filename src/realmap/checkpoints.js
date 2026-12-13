import * as THREE from 'three';
import { signTexture } from '../core/tex.js';
import { LANES } from './data.js';

// A game rule shared by signs, AI approaches and the player's speed warning.
export const CHECK_SPEED = 30;
export function buildCheckpoints(scene, world, sites) {
  const map = signTexture(['बिहार पुलिस', 'CHECK POST', CHECK_SPEED + ' km/h'], {
    h: 384, bg: '#102f58', fg: '#fff4cd', hwy: true,
    font: i => i === 2 ? 'bold 99px Arial' : 'bold 64px "Kohinoor Devanagari", Arial',
  });
  const signs = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.57, .07),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x454545 }), sites.length);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(.085, 2.55, .085),
    new THREE.MeshStandardMaterial({ color: 0x858788 }), sites.length * 2);
  const paint = [], colors = [], m = new THREE.Matrix4();
  world.checkpoints = [];
  for (const [i, { frame, s }] of sites.entries()) {
    const c = frame.c;
    const point = (d, u) => {
      const p = frame.at(s - d, u), k = p.i;
      const f = (s - d - c.s[k]) / (c.s[k + 1] - c.s[k] || 1);
      p.y = THREE.MathUtils.lerp(c.elevation(k), c.elevation(k + 1), f);
      return p;
    };
    const center = point(0, 0);
    world.checkpoints.push(center);
    for (let lane = 0; lane < LANES.length; lane++) {
      const path = world.lanePaths[frame.ci * LANES.length + lane];
      const p = point(0, LANES[lane]);
      path.checkSpeed = CHECK_SPEED / 3.6;
      (path.checks ||= []).push(path.nearest(p.x, p.z, s, path.n));
    }
    const board = point(98, 5.6);
    m.makeRotationY(Math.atan2(-board.tx, -board.tz));
    signs.setMatrixAt(i, m.setPosition(board.x, board.y + 2.3, board.z));
    for (let j = 0; j < 2; j++) {
      const p = point(98, 4.9 + 1.4 * j);
      posts.setMatrixAt(2 * i + j, m.setPosition(p.x, p.y + 1.275, p.z));
    }
    // Progressively tighter transverse paint bands, draped over each carriageway.
    for (const d of [78, 75, 72, 55, 53, 51, 36, 34.7, 33.4, 32.1]) {
      for (const u of LANES) {
        const a = point(d, u - 1.59), b = point(d, u + 1.59);
        const e = point(d + .32, u - 1.59), f = point(d + .32, u + 1.59);
        for (const p of [a, b, e, e, b, f]) {
          paint.push(p.x, p.y + .034, p.z);
          colors.push(.73, d < 40 ? .49 : .71, d < 40 ? .065 : .62);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(paint, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const bands = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .68, side: THREE.DoubleSide, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  scene.add(signs, posts, bands);
}
