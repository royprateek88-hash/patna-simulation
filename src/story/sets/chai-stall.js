// Story set: Marine Drive kulhad chai stall dressing (SETS role) for Act 1 Epilogue.
// Built at places.chaiStall (counter + park): timber & steel tea cart, painted Hindi/English board,
// steaming brass kettle on burner, biscuit jar, stacked kulhads, plastic stools, table & bamboo umbrella.
import * as THREE from 'three';
import {
  Owned, Batch, box, cyl, rod, metreUV, canvasTex, glowTex, groundFn, Frame, DEVA, LATIN,
} from './kit.js';

const PI = Math.PI;

export async function buildChaiStall(game, place = {}) {
  const own = new Owned();
  const world = game?.world;
  const ground = groundFn(world);
  const c = place.counter || place;
  const cx = c.x ?? place.x ?? 0, cz = c.z ?? place.z ?? 0, yaw = c.yaw ?? place.yaw ?? 0;
  const cy = Number.isFinite(c.y) ? c.y : ground(cx, cz);
  const f = new Frame(cx, cy, cz, yaw);

  const group = new THREE.Group();
  group.name = 'story:chai-stall';
  f.apply(group);

  const B = new Batch();
  const wood = own.std({ color: 0x6f4729, roughness: 0.85 });
  const steel = own.std({ color: 0xc8ccd0, metalness: 0.86, roughness: 0.25 });
  const brass = own.std({ color: 0xc99c3c, metalness: 0.88, roughness: 0.28 });
  const iron = own.std({ color: 0x26292e, metalness: 0.6, roughness: 0.5 });
  const clay = own.std({ color: 0xa65430, roughness: 0.92 });
  const plasticBlue = own.std({ color: 0x2255b8, roughness: 0.48 });
  const glass = own.std({ color: 0xdff0f2, roughness: 0.12, transparent: true, opacity: 0.45 });
  const canopy = own.std({ color: 0xd8742a, roughness: 0.82, side: THREE.DoubleSide });
  const bamboo = own.std({ color: 0x9b804a, roughness: 0.82 });

  // ---- tea counter / cart ----
  B.add(wood, box(1.5, 0.82, 0.78, 0, 0.41, 0));
  B.add(steel, box(1.56, 0.04, 0.84, 0, 0.84, 0));
  // burner + steaming brass kettle
  B.add(iron, cyl(0.14, 0.16, 0.08, 12, -0.35, 0.9, 0.05));
  B.add(brass, cyl(0.11, 0.13, 0.18, 14, -0.35, 1.03, 0.05));
  B.add(brass, rod([-0.24, 1.05, 0.05], [-0.14, 1.13, 0.05], 0.015));   // spout
  // stacked kulhads + biscuit jar + milk pot
  for (let row = 0; row < 2; row++) for (let k = 0; k < 4; k++) {
    B.add(clay, cyl(0.036, 0.024, 0.068, 10, 0.18 + k * 0.085, 0.895 + row * 0.065, -0.15));
  }
  B.add(glass, cyl(0.09, 0.09, 0.22, 12, 0.52, 0.97, 0.12));
  B.add(own.std({ color: 0xc92820, roughness: 0.4 }), cyl(0.095, 0.095, 0.03, 12, 0.52, 1.09, 0.12));
  B.add(steel, cyl(0.11, 0.1, 0.18, 12, 0.0, 0.95, 0.14));

  // painted signboard
  const boardTex = own.tex(canvasTex(256, 96, (g) => {
    g.fillStyle = '#1b4738'; g.fillRect(0, 0, 256, 96);
    g.strokeStyle = '#ffd27a'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 88);
    g.fillStyle = '#ffd27a'; g.font = `bold 28px ${DEVA}`; g.textAlign = 'center'; g.fillText('गंगा कुल्हड़ चाय', 128, 42);
    g.fillStyle = '#fff'; g.font = `bold 15px ${LATIN}`; g.fillText('KULHAD CHAI  •  ₹10', 128, 72);
  }));
  B.add(own.std({ map: boardTex, roughness: 0.65 }), box(1.36, 0.46, 0.03, 0, 0.48, 0.41));

  // bamboo umbrella + warm bulb
  B.add(bamboo, cyl(0.026, 0.03, 2.45, 8, -0.58, 1.22, -0.25));
  B.add(canopy, new THREE.ConeGeometry(1.45, 0.42, 8, 1, true).translate(-0.58, 2.48, -0.25));
  const bulbMat = own.mat(new THREE.MeshBasicMaterial({ color: 0xffe4a8 }));
  B.add(bulbMat, new THREE.SphereGeometry(0.05, 8, 6).translate(0, 2.15, 0.15));

  // blue plastic stools & small table in front (+z)
  const addStool = (sx, sz) => {
    B.add(plasticBlue, cyl(0.17, 0.17, 0.04, 10, sx, 0.43, sz));
    for (const dx of [-0.1, 0.1]) for (const dz of [-0.1, 0.1]) B.add(plasticBlue, cyl(0.02, 0.015, 0.42, 6, sx + dx, 0.21, sz + dz));
  };
  addStool(-0.55, 1.35);
  addStool(0.55, 1.35);
  addStool(1.25, 0.95);
  B.add(plasticBlue, metreUV(box(0.6, 0.04, 0.6, 0, 0.56, 1.45), 1));
  for (const dx of [-0.24, 0.24]) for (const dz of [-0.24, 0.24]) B.add(plasticBlue, cyl(0.025, 0.02, 0.55, 6, dx, 0.27, 1.45 + dz));

  B.build(group, own, { name: 'chai stall' });

  // steam wisps above the kettle
  const steamTex = own.tex(glowTex());
  const puffs = [0, 1, 2].map(() => {
    const m = new THREE.Sprite(own.mat(new THREE.SpriteMaterial({ map: steamTex, color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false })));
    m.position.set(-0.35, 1.15, 0.05); m.scale.setScalar(0.16);
    group.add(m);
    return m;
  });

  own.obb(world, cx, cz, 0.42, 0.78, yaw, cy, 2.5);

  const mk = (lx, lz, lyaw = 0, ly = 0) => ({ x: f.wx(lx, lz), y: cy + ly, z: f.wz(lx, lz), yaw: yaw + lyaw });
  const park = place.park ? { x: place.park.x, y: place.park.y ?? cy, z: place.park.z, yaw: place.park.yaw ?? yaw } : mk(2.8, 2.8, PI / 2);
  const anchors = {
    park,
    counter: mk(0, 0.95, PI),
    hawker: mk(0, -0.75, 0),
    raghuSeat: mk(-0.55, 1.35, PI),
    mamaSeat: mk(0.55, 1.35, PI),
    raghuStand: mk(-0.5, 1.05, PI - 0.15),
    mamaStand: mk(0.45, 1.05, PI + 0.15),
    camCounter: mk(1.85, 2.5, -0.7, 1.48),
    camPair: mk(0, 3.05, 0, 1.48),
    pairFocus: mk(-.025, 1.05, 0, 1.32),
    camWide: mk(3.6, 4.4, -0.8, 1.85),
    camRiver: mk(-2.4, 3.2, 0.6, 1.55),
  };

  game?.scene?.add(group);
  return {
    group, anchors,
    frame: () => ({ x: cx, y: cy, z: cz, yaw }),
    update(_dt, t = 0) {
      puffs.forEach((s, i) => {
        const k = (t * 0.42 + i / 3) % 1;
        s.position.set(-0.35 + Math.sin(t * 2 + i) * 0.03, 1.15 + k * 0.42, 0.05 + Math.cos(t * 1.5 + i) * 0.02);
        s.scale.setScalar(0.12 + k * 0.28);
        s.material.opacity = 0.34 * Math.sin(PI * k);
      });
    },
    dispose() {
      group.removeFromParent();
      own.track(group);
      own.dispose();
    },
  };
}
export default buildChaiStall;
