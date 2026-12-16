import { dynamicsFor } from '../vehicles/vehicle-dynamics.js';

// Reduced lane model. Use the same variant and tyre data as the player.
// The friction circle leaves less braking authority during a turn.
export function limitAcceleration(v, requested, wet) {
  const d = (v.laneDynamics ||= dynamicsFor(v.type, v.variant));
  const mu = d.mu * (1 - 0.23 * wet);
  const lateral = v.lateralG || 0;
  const grip = 9.81 * Math.sqrt(Math.max(0, mu * mu - lateral * lateral));
  const wheelbase = Math.max(1.1, v.dims.L * 0.61);
  const front = Math.min(0.95, Math.max(0.05, d.front - ((v.accel || 0) * d.h) / (9.81 * wheelbase)));
  const driven = d.drive === 'R' ? 1 - front : d.drive === 'F' ? front : 1;
  const wear = v.wear;
  const force =
    requested < 0
      ? Math.max(-grip, requested * (wear?.brake ?? 1))
      : Math.min(grip * driven, requested * (wear?.power ?? 1));
  return force;
}

export function suspension(v, rate, dt) {
  const d = v.laneDynamics;
  v.lateralG = (rate * v.speed) / 9.81;
  if (!d || v.type === 'bike') return;
  const omega = Math.min(10, d.body || 6);
  const target = Math.max(-0.18, Math.min(0.18, -rate * v.speed * d.roll));
  const k = omega * omega,
    drag = 2 * omega * d.damp;
  v.rollRate = ((v.rollRate || 0) + dt * k * (target - (v.roll || 0))) / (1 + drag * dt + k * dt * dt);
  v.roll = (v.roll || 0) + v.rollRate * dt;
  v.dive = (v.dive || 0) + (-v.accel * d.pitch - (v.dive || 0)) * (1 - Math.exp(-omega * dt));
  v.pitch += v.dive;
}
