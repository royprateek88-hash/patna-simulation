import { circleOBB } from '../src/core/collision.js';
// Headless keyboard driver. Re-plan a short stretch every tenth of a second.
// All distances are in world metres. Keep the authored route as the preferred line.
export function driver(game) {
  const seen = new Set();
  let stalled = 0,
    reverse = 0,
    offset = 0,
    limit = Infinity,
    ticks = 0;
  const { world, traffic } = game;
  function follow(path, i, speed) {
    const v = game.car;
    const point = (j) => path[Math.min(path.length - 1, j)];
    const [x, z] = point(i),
      [a, b] = point(i + 3);
    const yaw = Math.atan2(a - x, b - z),
      fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    const lateral = (v.x - x) * fz - (v.z - z) * fx;
    if (ticks++ % 6 === 0) {
      const near = traffic
        .near(v.x, v.z, 55)
        .filter((o) => o.active && Math.abs(o.y - v.y) < 2 && Math.hypot(o.x - v.x, o.z - v.z) < 55);
      for (const o of near) if (!o.parked && o.speed > 0.5) seen.add(o);
      const obstacles = near.concat(game.police.active);
      stalled = speed > 0 && v.speed < 0.35 ? stalled + 1 : 0;
      if (stalled > 21) {
        reverse = 15;
        stalled = 0;
      }
      if (reverse > 0) reverse--;
      let best = Infinity,
        choice = 0;
      for (const lane of [0, 1.5, 3, 4.5, -1.5, -3, -4.5, 6, -6]) {
        let score = Math.abs(lane) * 1.5 + Math.abs(offset - lane) * 0.85 + (lane < 0 ? 0.4 : 0);
        let cap = Infinity;
        const look = Math.min(42, Math.max(15, v.speed * 2.4));
        for (let j = 1; j <= Math.ceil(look / 2); j++) {
          const [px, pz] = point(i + j),
            [qx, qz] = point(i + j + 1);
          const angle = Math.atan2(qx - px, qz - pz);
          const s = Math.sin(angle),
            c = Math.cos(angle);
          const dist = j * 2,
            f = Math.min(1, dist / Math.max(8, v.speed * 0.85));
          const side = lateral + (lane - lateral) * f * f * (3 - 2 * f);
          const u = px + side * c,
            w = pz - side * s;
          // Short median ends can fit entirely between the 4 m wall probes.
          // Check them at every route point, including clearance to steer.
          if (world.dividerAt?.(u,w) && world.near(w).some(o =>
            o.divider && circleOBB(u,w,v.dims.W*.55+.65,o,{},v.y,v.dims.H))) {
            score += 800;
            cap = Math.min(cap,Math.sqrt(10*Math.max(0,dist-5)));
            break;
          }
          if (
            j % 2 === 0 &&
            (world.near(w).some((o) => circleOBB(u, w, v.dims.W * 0.55, o, {}, v.y, v.dims.H)) ||
              (lane && world.bounds(u, w, v.dims.W * 0.5, false, u, v.y)))
          ) {
            score += 800;
            break;
          }
          const t = dist / Math.max(6, v.speed);
          for (const o of obstacles) {
            const dx = o.x + Math.sin(o.yaw) * o.speed * t - u,
              dz = o.z + Math.cos(o.yaw) * o.speed * t - w;
            const along = Math.abs(dx * s + dz * c),
              side = Math.abs(dx * c - dz * s);
            if (along > 9 || side > 6) continue;
            const cos = Math.cos(o.yaw - angle),
              sin = Math.abs(Math.sin(o.yaw - angle));
            const gap = side - (v.dims.W + Math.abs(cos) * o.dims.W + sin * o.dims.L) / 2;
            const room = along - (v.dims.L + Math.abs(cos) * o.dims.L + sin * o.dims.W) / 2;
            if (gap < 0.6 && room < 1.5) {
              score += (Math.min(1, 0.6 - gap) * 300) / (dist + 2);
              cap = Math.min(cap, Math.sqrt(Math.max(0, Math.max(0, o.speed * cos) ** 2 + 10 * (dist - 5))));
            }
          }
          if (score > best) break;
        }
        if (score < best) {
          best = score;
          choice = lane;
          limit = cap;
        }
      }
      offset = choice;
    }
    const j = i + Math.max(4, Math.round(v.speed * 0.37));
    const [px, pz] = point(j),
      [qx, qz] = point(j + 1);
    const angle = Math.atan2(qx - px, qz - pz);
    const steer =
      Math.sin(Math.atan2(px + offset * Math.cos(angle) - v.x, pz - offset * Math.sin(angle) - v.z) - v.yaw) -
      v.steer * 0.055;
    if (reverse && speed) return ['KeyS', steer > 0 ? 'KeyD' : 'KeyA'];
    const target = Math.min(speed, Math.max(3.2, limit), Math.abs(steer) > 0.25 ? 7 : Infinity);
    const keys = target === 0 ? ['Space'] : v.speed < target ? ['KeyW'] : v.speed > target + 0.8 ? ['KeyS'] : [];
    if (Math.abs(steer) > 0.012) keys.push(steer > 0 ? 'KeyA' : 'KeyD');
    return keys;
  }
  return { follow, seen };
}
