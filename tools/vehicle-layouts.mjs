// Body boxes and wheel positions of the drivable models, as PlayerVehicle reads them from the GLBs
// (wheel pivot = centre of the wheel mesh bounds). Lets Node tests drive the 6-DOF solver on the
// same contact layout as the game. Columns: type, W, L, H, wheelbase, [front, x, z, radius] per wheel.
// Re-measure after a model change: new PlayerVehicle(scene, type, variant).wheels[i].base.
export const LAYOUTS = {
  Swift: ['hatch', 1.85, 4.01, 1.61, 2.46, [[1, -0.77, 1.21, 0.32], [0, -0.77, -1.24, 0.32], [0, 0.77, -1.24, 0.32], [1, 0.77, 1.21, 0.32]]],
  Alto: ['hatch', 1.76, 3.44, 1.52, 2.36, [[1, -0.65, 1.1, 0.26], [0, -0.65, -1.26, 0.26], [0, 0.65, -1.26, 0.26], [1, 0.65, 1.1, 0.26]]],
  Baleno: ['hatch', 1.95, 3.99, 1.61, 2.52, [[1, -0.74, 1.19, 0.32], [0, -0.74, -1.34, 0.33], [0, 0.74, -1.34, 0.33], [1, 0.74, 1.19, 0.32]]],
  Creta: ['sedan', 2.06, 4.33, 1.67, 2.61, [[1, 0.76, 1.3, 0.35], [1, -0.77, 1.3, 0.35], [0, 0.76, -1.31, 0.35], [0, -0.76, -1.31, 0.35]]],
  Brezza: ['sedan', 2.02, 4, 1.68, 2.5, [[1, -0.77, 1.23, 0.34], [0, -0.77, -1.27, 0.34], [1, 0.77, 1.23, 0.34], [0, 0.77, -1.27, 0.34]]],
  Ertiga: ['sedan', 2.03, 4.39, 1.9, 2.74, [[1, -0.76, 1.42, 0.31], [0, -0.76, -1.32, 0.31], [0, 0.77, -1.32, 0.31], [1, 0.77, 1.42, 0.31]]],
  Innova: ['suv', 2.08, 4.73, 1.75, 2.84, [[1, -0.77, 1.44, 0.34], [0, -0.77, -1.4, 0.34], [1, 0.77, 1.44, 0.34], [0, 0.77, -1.4, 0.34]]],
  Fortuner: ['suv', 2.12, 4.8, 1.88, 2.72, [[1, 0.75, 1.36, 0.39], [0, 0.75, -1.37, 0.39], [0, -0.75, -1.37, 0.39], [1, -0.75, 1.35, 0.4]]],
  Scorpio: ['suv', 2.18, 4.68, 1.85, 2.75, [[1, -0.77, 1.48, 0.38], [0, -0.77, -1.27, 0.38], [0, 0.79, -1.27, 0.38], [1, 0.79, 1.48, 0.38]]],
  ScorpioS11: ['suv', 2.2, 4.46, 1.99, 2.68, [[1, -0.78, 1.43, 0.37], [1, 0.78, 1.43, 0.37], [0, -0.78, -1.25, 0.37], [0, 0.78, -1.25, 0.37]]],
  Bolero: ['suv', 1.9, 4.09, 1.72, 2.5, [[1, -0.7, 1.49, 0.36], [0, -0.7, -1.01, 0.36], [1, 0.7, 1.49, 0.36], [0, 0.7, -1.01, 0.36]]],
  Thar: ['suv', 2, 3.98, 1.88, 2.39, [[1, 0.81, 1.35, 0.42], [0, -0.81, -1.03, 0.42], [0, 0.77, -1.03, 0.42], [1, -0.85, 1.36, 0.42]]],
  Roxx: ['suv', 2, 4.38, 1.88, 2.79, [[1, 0.81, 1.35, 0.42], [0, -0.81, -1.43, 0.42], [0, 0.77, -1.43, 0.42], [1, -0.85, 1.36, 0.42]]],
  Auto: ['auto', 1.35, 2.78, 1.7, 1.95, [[1, 0, 1, 0.23], [0, -0.56, -0.95, 0.23], [0, 0.56, -0.95, 0.23]]],
  Erick: ['auto', 1.22, 2.71, 1.85, 2.13, [[1, 0, 1.18, 0.27], [0, -0.46, -0.95, 0.27], [0, 0.46, -0.95, 0.27]]],
  Bus: ['bus', 3.84, 11, 4.25, 6.06, [[1, 1.25, 3.29, 0.63], [1, -1.25, 3.29, 0.63], [0, 1.25, -2.77, 0.63], [0, -1.25, -2.77, 0.63]]],
  Truck: ['truck', 2.78, 8.5, 3.12, 4.26, [[1, -1.08, 2.6, 0.57], [0, 0.93, -1.66, 0.57], [1, 1.07, 2.6, 0.57], [0, -0.94, -1.66, 0.57]]],
};

// A car record as PlayerVehicle hands it to advanceRigid, at rest at the origin facing +Z.
export function layoutCar(variant, dynamicsFor, extra = {}) {
  const [type, W, L, H, wheelbase, wheels] = LAYOUTS[variant];
  return {
    type, variant, wheelbase, dims: { W, L, H }, dyn: dynamicsFor(type, variant),
    wheels: wheels.map(([front, x, z, r]) => ({ front: !!front, base: { x, y: r, z }, r })),
    x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, spin: 0, ...extra,
  };
}

// A kerb face `hk` high at world x = face, the car sliding towards -x. Every tyre wall below the kerb
// top that reaches the face is stopped there (inelastic, frictionless). Call after each solver step.
const { Vector3 } = await import('three');
const at = new Vector3(), along = new Vector3(1, 0, 0);
export function kerbFace(c, face, hk, { pushAt, inverseMass }) {
  const b = c.rigid;
  for (const p of b.points) {
    at.copy(p.anchor).applyQuaternion(b.q);
    at.y += hk;
    // once the tyre bottom is above the kerb top it has cleared the face
    if (c.x + at.x > face || c.y + b.h + at.y - hk > hk) continue;
    const vn = c.vx + b.omega.y * at.z - b.omega.z * at.y;
    if (vn < 0) pushAt(c, at, along, -vn / inverseMass(c, at, along, 1));
  }
}
