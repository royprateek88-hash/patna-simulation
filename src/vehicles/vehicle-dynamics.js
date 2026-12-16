// Shared tyre model and the planar ?physics=v2 fallback. The latter is a 2D body on
// two axles with tyres that build sideways force from slip angle, peak and then fall away, and share one
// grip budget between braking or drive and cornering. The sprung body's pitch and roll are a spring-damper
// that lags the tyre forces, and the axle loads come from that body state: braking loads the nose and
// lightens the tail, a corner loads the outside wheels, and the car rocks back as it settles. What the
// player sees leaning is what moves the grip. Below walking pace the motion blends back to the plain
// steering geometry so parking stays exact.
//
// Body frame used here: u is speed along the heading f = (sin yaw, cos yaw), w the speed along
// s = (cos yaw, -sin yaw), and a positive yaw rate r turns f towards s (that is the direction a positive
// steer turns the car, matching the v1 model in player.js).

const G = 9.81;
const options = new URLSearchParams(globalThis.location?.search);
export const PHYSICS_V2 = options.get('physics') !== 'v1';
export const PHYSICS_3D = PHYSICS_V2 && options.get('physics') !== 'v2';
// counter-steer help for keyboard and touch (0 off .. 1 strong); ?assist=0..1
const assistParam = Number(options.get('assist') ?? NaN);
export const ASSIST = Number.isFinite(assistParam) && assistParam >= 0 ? Math.min(1, assistParam) : 0.55;

// rear: rear tyre grip over front (above 1 keeps the car stable; lower is more tail-happy), mass kg,
// h centre-of-gravity height m, front share of the static weight, driven wheels (F / R / A),
// mu tyre friction, inertia (yaw inertia over m*a*b), rollFront share of lateral load transfer on the
// front axle (more = more understeer), body natural frequency rad/s and damping ratio for the sprung
// mass, roll and pitch: body angle in rad per m/s2 of filtered acceleration (visual).
// 6-DOF only: kRoll and kPitch, radii of gyration over track and wheelbase; rollRate, body roll in
// degrees per g that anti-roll bars bring the springs up to (none: springs alone).
// Sources. Mass: kerb plus a driver, from maker listings. h is not published for these vehicles: it is an
// estimate of 0.355 (hatch), 0.365 (crossover, MPV) and 0.375 (ladder-frame SUV) times the published
// height, which puts the static stability factor T/2h in NHTSA's ranges for those classes (cars about
// 1.3-1.5, SUVs 1.0-1.3). Three-wheelers are summed by component, also an estimate. kRoll 0.45 and
// kPitch 0.52 are the class means of NHTSA's measured inertias (Heydinger et al., SAE 1999-01-1336:
// roll 0.44-0.46 x track, pitch 0.49-0.54 x wheelbase over seven classes); other types are box estimates.
// rollRate: passenger cars are typically 3-7 deg/g; buses and trucks are left on their springs.
export const DYN_TYPE = {
  hatch: { rear: 1.2, mass: 980, h: .54, front: .61, drive: 'F', mu: 1.0, inertia: 1.05, rollFront: .6, body: 9.4, damp: .46, roll: .0088, pitch: .0050, kRoll: .45, kPitch: .52, rollRate: 4.5 },
  sedan: { rear: 1.18, mass: 1250, h: .58, front: .59, drive: 'F', mu: 1.0, inertia: 1.1, rollFront: .58, body: 8.6, damp: .44, roll: .0098, pitch: .0056, kRoll: .45, kPitch: .52, rollRate: 5 },
  suv: { rear: 1.12, mass: 1850, h: .70, front: .54, drive: 'R', mu: .96, inertia: 1.18, rollFront: .56, body: 7.2, damp: .38, roll: .0130, pitch: .0066, kRoll: .45, kPitch: .52, rollRate: 6 },
  // Bajaj RE: 362-398 kg kerb, 2.00 m wheelbase, 1.15 m rear track, 1.70 m tall (maker). h: engine and
  // frame near 0.4 m, canopy near 1.1 m and the driver near 0.9 m give about 0.60 m (estimate).
  auto: { rear: 1.08, mass: 430, h: .60, front: .36, drive: 'R', mu: .9, inertia: .95, rollFront: .36, body: 8.0, damp: .36, roll: .0140, pitch: .0062, kRoll: .52, kPitch: .43 },
  bus: { rear: 1.2, mass: 9500, h: 1.18, front: .4, drive: 'R', mu: .86, inertia: 1.35, rollFront: .5, body: 5.4, damp: .36, roll: .0112, pitch: .0052, kRoll: .45, kPitch: .52 },
  truck: { rear: 1.2, mass: 8200, h: 1.12, front: .45, drive: 'R', mu: .86, inertia: 1.3, rollFront: .5, body: 5.6, damp: .36, roll: .0112, pitch: .0052, kRoll: .45, kPitch: .52 },
};
// h comments give the published height used for the estimate.
export const DYN_VARIANT = {
  Swift: { mass: 900 }, Alto: { mass: 760, h: .54 }, Baleno: { mass: 950, h: .53 },   // 1.53, 1.52, 1.50 m
  Creta: { mass: 1320, h: .60, roll: .0108 }, Brezza: { mass: 1220, h: .62, roll: .0108 },   // 1.635, 1.685 m
  Ertiga: { mass: 1200, h: .62, roll: .0105 }, Innova: { mass: 1750, h: .66, front: .54, drive: 'R', roll: .0115 },   // 1.69, 1.795 m
  Scorpio: { mass: 1850, h: .70 }, ScorpioS11: { mass: 1800, h: .75 }, Bolero: { mass: 1650, h: .71, mu: .92, roll: .0138 },   // 1.87, 1.995, 1.88 m
  Thar: { mass: 1700, h: .69, front: .55, mu: .93, roll: .0135, damp: .5, inertia: 1.3 },   // 1.844 m; short wheelbase: damped so it rocks less
  Roxx: { mass: 1950, h: .72 },   // 1.923 m
  Fortuner: { mass: 2100, h: .69, front: .53, inertia: 1.22 },   // 1.835 m
  // Battery pack under the seat: about 0.60 m with a driver (estimate).
  Erick: { mass: 380, h: .60, mu: .86, kRoll: .61, kPitch: .42 },
};
export const dynamicsFor = (type, variant) => ({ ...(DYN_TYPE[type] || DYN_TYPE.sedan), ...DYN_VARIANT[variant] });

// Tyre side-force curves (Pacejka-shaped, normalised to 1 at the peak): the force rises with slip angle,
// peaks near 7-8 deg and falls away when sliding. The fronts fall off further (an overdriven front
// scrubs wide: understeer) and the rears are a little stiffer and keep more when sliding, so the tail
// steps out when it is provoked (lift, brake or throttle mid-corner, handbrake) and a slide is catchable
// rather than a cliff.
const tyreF = (alpha) => Math.sin(1.6 * Math.atan(11 * alpha));     // sliding: ~0.59
const tyreR = (alpha) => Math.sin(1.32 * Math.atan(13 * alpha));    // sliding: ~0.87
const LOAD_SENS = 0.12;   // a tyre loaded twice as hard grips ~12% less per newton
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Grip of one axle (N): two wheels sharing the axle load, split by the lateral transfer.
function axleGrip(load, shift, nominal, mu) {
  const half = load / 2, s = Math.min(Math.abs(shift), half);
  const one = (fz) => fz * mu * Math.min(1.15, Math.max(.6, 1 - LOAD_SENS * (fz / nominal - 1)));
  return one(half + s) + one(half - s);
}

// One axle's forces in its own wheel frame: demanded longitudinal force (driving or braking), capped by
// grip, and side force from the slip angle with what the grip circle leaves over. lock: wheels locked
// (handbrake) or spinning past the limit slide and keep only a third of their side grip.
function axleForce(out, demand, grip, vLat, vLong, abs, lock, tyre) {
  let fx = demand, side;
  if (lock) { fx = Math.sign(demand) * Math.min(Math.abs(demand), grip * .8); side = .32; }
  else if (Math.abs(fx) > grip * (abs ? .9 : 1)) {
    if (abs) { fx = Math.sign(fx) * grip * .9; side = Math.sqrt(1 - .81); }
    else { fx = Math.sign(fx) * grip * .86; side = .38; out.spin = 1; }   // wheelspin
  } else side = Math.sqrt(Math.max(.12, 1 - (fx / grip) ** 2));
  const alpha = Math.atan(vLat / Math.max(Math.abs(vLong), 1.4));
  out.fx = fx; out.fy = -grip * side * tyre(alpha);
}

const fa = {}, ra = {};
// Advances the car's dynamics by dt. ctl: drive (N, + forward), brake (N, >= 0, foot brake),
// hand (bool), delta (front wheel angle rad), grip (surface and weather friction factor), resist
// (rolling resistance m/s2), grade (m/s2 along the heading). Reads and writes car.x/z are left to the
// caller; this updates car.vx, car.vz, car.yaw, car.yawRate and the body state, and returns what the
// frame did for the renderer and audio.
export function stepDynamics(car, dt, ctl) {
  const D = car.dyn, m = D.mass, L = car.wheelbase, a = L * (1 - D.front), b = L * D.front;
  const track = car.dims.W * .84, Iz = m * a * b * D.inertia;
  const nomF = m * G * D.front / 2, nomR = m * G * (1 - D.front) / 2;
  const driveF = D.drive === 'F' ? 1 : D.drive === 'A' ? .42 : 0;
  const mu = D.mu * ctl.grip, delta = ctl.delta, cd = Math.cos(delta), sd = Math.sin(delta);
  const n = Math.max(1, Math.ceil(dt * 240 - 1e-6)), h = dt / n;
  let yaw = car.yaw, r = car.yawRate || 0;
  let u = car.vx * Math.sin(yaw) + car.vz * Math.cos(yaw);
  let w = car.vx * Math.cos(yaw) - car.vz * Math.sin(yaw);
  let ax = car.dynAx || 0, axV = car.dynAxV || 0, ay = car.dynAy || 0, ayV = car.dynAyV || 0;
  let axSum = 0, slide = 0, rearSlip = 0;
  const k2 = D.body * D.body, c2 = 2 * D.damp * D.body;
  for (let i = 0; i < n; i++) {
    const au = Math.abs(u), dir = u < 0 ? -1 : 1;
    // axle loads from the sprung body: braking (ax < 0) loads the front, a corner the outside wheels
    const shiftLong = m * ax * D.h / L, shiftLat = m * ay * D.h / track;
    const loadF = Math.max(nomF * .3, 2 * nomF - shiftLong), loadR = Math.max(nomR * .3, 2 * nomR + shiftLong);
    const gripF = axleGrip(loadF, shiftLat * D.rollFront, nomF, mu), gripR = axleGrip(loadR, shiftLat * (1 - D.rollFront), nomR, mu * D.rear);
    // the foot brake never reverses the car: at most what stops it this step
    const brake = Math.min(ctl.brake, m * au / h);
    const fDemand = ctl.drive * driveF - dir * brake * .64;
    let rDemand = ctl.drive * (1 - driveF) - dir * brake * .36;
    const lock = ctl.hand && au > .4;
    if (ctl.hand) rDemand = -dir * Math.min(gripR * .8, m * au / h * .5) + (lock ? 0 : rDemand);
    fa.spin = ra.spin = 0;
    // front contact velocity in the steered wheel's frame; rear wheels point straight
    const vfx = u, vfy = w + r * a;
    axleForce(fa, fDemand, gripF, -vfx * sd + vfy * cd, vfx * cd + vfy * sd, brake > 0, false, tyreF);
    axleForce(ra, rDemand, gripR, w - r * b, u, brake > 0 && !ctl.hand, lock, tyreR);
    const fxF = fa.fx * cd - fa.fy * sd, fyF = fa.fx * sd + fa.fy * cd;
    // rolling resistance fades in over the first half metre per second so a weak engine can pull away
    const resist = Math.min(au / h, ctl.resist * Math.min(1, au / .5)) * dir;
    const Fx = fxF + ra.fx - m * resist + m * ctl.grade, Fy = fyF + ra.fy;
    const axB = Fx / m, ayB = Fy / m;
    u += (axB + r * w) * h;
    w += (ayB - r * u) * h;
    r += (a * fyF - b * ra.fy) / Iz * h;
    // walking pace: hand the motion back to the steering geometry (rear wheels roll without slip)
    const k = smooth(1.2, 4.5, Math.abs(u));
    if (k < 1) {
      const rK = u * Math.tan(delta) / L;
      r = rK + (r - rK) * k; w = rK * b + (w - rK * b) * k;
    }
    yaw += r * h;
    // sprung body: the felt accelerations follow the tyre forces through a soft spring and damper
    axV += (k2 * (axB - ax) - c2 * axV) * h; ax += axV * h;
    ayV += (k2 * (ayB - ay) - c2 * ayV) * h; ay += ayV * h;
    axSum += axB;
    slide = Math.max(slide, fa.spin, ra.spin, lock ? 1 : 0);
    rearSlip = Math.max(rearSlip, Math.abs(w - r * b));
  }
  if (Math.abs(u) + Math.abs(w) < .02 && !ctl.drive) { u = w = 0; r = 0; }
  car.yaw = yaw; car.yawRate = r;
  car.vx = Math.sin(yaw) * u + Math.cos(yaw) * w;
  car.vz = Math.cos(yaw) * u - Math.sin(yaw) * w;
  car.dynAx = ax; car.dynAxV = axV; car.dynAy = ay; car.dynAyV = ayV;
  return { u, w, r, ax, ay, axMean: axSum / n, slide, rearSlip };
}

// How far the car's travel points away from its nose (rad, sign of w); used by the counter-steer assist.
export const sideslip = (u, w) => Math.atan2(w, Math.max(Math.abs(u), 1));

// The driver's inputs as forces and a wheel angle for stepDynamics (shared by PlayerVehicle.update and
// tools/handling-test.mjs). s: throttle, brake (0..1), hand, reversing, forward and lateral speed,
// pedal (the smoothed throttle), steer (the smoothed wheel, -1..1), vmax, offRoad, aquaK, driven.
// The engine uses the original v1 tuning; the brakes stop a little longer than v1, about 30 m from
// 80 km/h, and the tyres, not a fixed rate, decide when they lock (ABS holds them just under).
export function driverControls(P, m, s) {
  const { forward } = s;
  let drive = 0, brake = 0, resist = (s.driven ? .68 : 2.8) + forward * forward * .0022;
  if (!s.hand && ((s.brake && !s.reversing) || (s.throttle && forward < -.18))) brake = m * Math.min(P.brake * .62, s.offRoad ? 6 : 8.4) * Math.max(s.brake, s.throttle) * s.aquaK;
  else if (s.reversing) { drive = forward > -6.2 ? -m * P.accel * .32 : 0; resist = 0; }
  else if (!s.hand) drive = m * s.pedal * P.accel * .69 * Math.min(1, Math.max(0, 1 - Math.max(0, forward) / s.vmax));
  // full lock shrinks with speed, less than v1 did: past the front tyres' grip the car pushes wide
  const maxTurn = P.steer / (1 + (Math.abs(forward) / 17) ** 1.5);
  // counter-steer help: past a few degrees of slide the front wheels turn towards where the car is going
  const beta = sideslip(forward, s.lateral), excess = Math.sign(beta) * Math.max(0, Math.abs(beta) - .07);
  const help = forward > 4 && !s.hand ? ASSIST * .85 * excess : 0;
  const delta = Math.min(P.steer, Math.max(-P.steer, s.steer * maxTurn + help));
  return { drive, brake, hand: s.hand, delta, resist, grip: 1, grade: 0 };
}

// Use the same combined-slip curves for each loaded wheel in the 3D solver.
export function tyreForce(out, demand, grip, lateral, forward, abs, lock, front) {
  axleForce(out, demand, grip, lateral, forward, abs, lock, front ? tyreF : tyreR);
}
