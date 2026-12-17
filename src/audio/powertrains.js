// Sound-only powertrain models. The driving simulation has no crankshaft or gearbox state,
// so these infer both from drivetrain speed, torque demand and the current shift.
const passenger = [1, .60, .40, .30, .235, .19];
const dieselGears = [1, .58, .37, .28, .215, .166];
const profile = (idle, limit, rpmPerMetre, cylinders, exhaust, grit, turbo, horn, recording, ratios = passenger) =>
  ({ idle, limit, rpmPerMetre, cylinders, exhaust, grit, turbo, horn, recording, ratios });
const diesel = (idle, limit, gain, exhaust, grit, turbo, horn, recording = 'diesel') =>
  profile(idle, limit, gain, 4, exhaust, grit, turbo, horn, recording, dieselGears);
const petrol = (idle, limit, gain, cylinders, exhaust, grit, horn, recording, turbo = 0) =>
  profile(idle, limit, gain, cylinders, exhaust, grit, turbo, horn, recording);
const electric = (gain, motor, horn, recording = null) =>
  profile(0, 9800, gain, 0, motor, .20, 0, horn, recording, null);
const fallbackSuv = diesel(740, 4500, 400, .75, .58, .80, [395, 500]);
const profiles = {
  Fortuner: profile(740, 3000, 365, 4, .75, .58, 0, [395, 500], 'fortuner-diesel', dieselGears),
  Fortuner2021: diesel(755, 4550, 413, .69, .61, .76, [392, 485], 'hilux-diesel'),
  Scorpio: diesel(785, 4200, 422, .82, .77, .48, [345, 430], 'mechanical-diesel'),
  ScorpioS11: diesel(775, 4600, 432, .80, .7, .67, [366, 460], 'passat-diesel'),
  Bolero: diesel(815, 3750, 442, .69, .90, .46, [328, 425], 'mechanical-diesel'),
  Thar: diesel(820, 4450, 451, .91, .72, .70, [376, 465], 'passat-diesel'),
  Roxx: diesel(760, 4580, 405, .86, .65, .73, [394, 476], 'passat-diesel'),
  Innova: diesel(725, 4400, 390, .53, .54, .52, [410, 513], 'hilux-diesel'),
  Bus: profile(555, 2750, 375, 6, .86, .71, .85, [210, 284], 'diesel', dieselGears),
  Truck: profile(585, 2650, 410, 6, .93, .78, .92, [195, 258], 'diesel', dieselGears),
  Swift: petrol(770, 6400, 605, 4, .49, .36, [435, 528], 'swift-petrol'),
  Baleno: petrol(715, 6200, 535, 4, .38, .31, [422, 508], 'esteem-petrol'),
  Alto: petrol(835, 5900, 675, 3, .39, .56, [500, 636], 'sandero-petrol'),
  Creta: petrol(765, 6250, 549, 4, .52, .34, [400, 493], 'accord-petrol'),
  Brezza: petrol(735, 6100, 554, 4, .45, .42, [417, 514], 'esteem-petrol'),
  Ertiga: petrol(750, 6070, 598, 4, .53, .43, [398, 480], 'esteem-petrol'),
  // Select one production powertrain for models sold with several engine options.
  Hatchback_01: profile(910, 5450, 710, 2, .36, .79, 0, [560, 690], 'sandero-petrol', [1, .60, .41, .30]),
  Hatchback_02: petrol(805, 6000, 637, 3, .42, .49, [480, 605], 'sandero-petrol'),
  EV_01: electric(333, .46, [590, 760], 'imiev-electric'),
  EV_02: electric(375, .52, [460, 580], 'plaid-electric'),
  SUV_04: petrol(780, 5900, 500, 3, .52, .57, [402, 490], 'sandero-petrol', .54),
  Luxury_02: petrol(730, 6450, 440, 4, .54, .28, [370, 470], 'accord-petrol', .60),
  Luxury_01: petrol(780, 6120, 455, 4, .46, .24, [387, 476], 'benz-petrol', .48),
  Auto: profile(1180, 5200, 770, 1, .64, .94, 0, [540, 801], 'single', [1, .65, .44, .32]),
  Motorbike_02: profile(1720, 7900, 325, 1, .30, .4, 0, [650], 'single', 'cvt'),
  SplendorPlus: profile(1360, 8200, 850, 1, .71, .44, 0, [510], 'single', [1, .65, .46, .36]),
  YBR125: profile(1320, 8900, 870, 1, .76, .48, 0, [480], 'single', [1, .65, .46, .36, .30]),
  Pulsar150: profile(1300, 9400, 875, 1, .92, .64, 0, [460], 'single', [1, .67, .49, .39, .32]),
  Classic350: profile(1050, 6200, 610, 1, .98, .81, 0, [385], 'single', [1, .65, .49, .39, .32]),
  Motorbike_03: profile(1010, 6100, 635, 1, .98, .52, 0, [485], 'single', [1, .70, .55, .44, .36]),
  Erick: electric(385, .84, [705, 945]),
};
export const engineRecordings = [...new Set(Object.values(profiles).map(p => p.recording).filter(Boolean))];
const recordedStarts = new Set([
  'diesel', 'fortuner-diesel', 'passat-diesel', 'mechanical-diesel',
  'esteem-petrol', 'sandero-petrol', 'accord-petrol',
]);
export function ignitionRecording(p) {
  if (p.recording === 'swift-petrol') return 'esteem-petrol-start';
  if (p.recording === 'hilux-diesel') return 'fortuner-diesel-start';
  if (recordedStarts.has(p.recording)) return p.recording + '-start';
  return p.cylinders >= 2 ? 'petrol-start' : null;
}
export function powertrain(vehicle) {
  return profiles[vehicle.variant] || (vehicle.type === 'suv' ? fallbackSuv : profiles[{ bike: 'Motorbike_03', auto: 'Auto', bus: 'Bus', truck: 'Truck' }[vehicle.type]]) || profiles.Swift;
}
export const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));

export class DrivetrainSound {
  constructor() { this.gear = 0; this.shift = 0; this.rpm = 0; }
  update(vehicle, p, dt) {
    const speed = Math.abs(vehicle.vf ?? vehicle.speed ?? 0);
    const accel = vehicle.accelLong ?? vehicle.accel ?? 0;
    const brake = vehicle.braking && !vehicle.reversing ? clamp(.30 - accel / 13) : 0;
    const pedal = vehicle.reversing ? .42 : clamp(vehicle.pedal ?? (.27 + accel * .24 + speed * .012));
    const recordedDiesel = p.recording === 'fortuner-diesel';
    const load = clamp(.10 + pedal * .70 + accel * .040 + speed * .005 - brake * .42);
    const base = speed * p.rpmPerMetre;
    const ratios = p.ratios;
    let rpm;
    const previous = this.gear;
    const reverse = (vehicle.vf ?? 0) < -.25;
    this.shift = Math.max(0, this.shift - dt);
    if (reverse && p.cylinders && Array.isArray(ratios)) {
      this.gear = 0;
      rpm = Math.max(p.idle + pedal * 290, base * 1.08);
    } else if (Array.isArray(ratios)) {
      if (!this.shift) {
        const up = recordedDiesel ? (pedal < .08 ? 2750 : 2050 + 700 * pedal) : p.limit * (.65 + .28 * pedal);
        const down = recordedDiesel ? 960 + 320 * pedal : p.limit * (.30 + .13 * pedal);
        if (base * ratios[this.gear] > up && this.gear < ratios.length - 1) this.gear++;
        else if (this.gear > 0 && base * ratios[this.gear] < down && base * ratios[this.gear - 1] < up * .94) this.gear--;
        if (previous !== this.gear) this.shift = .20;
      }
      // Slip in the clutch/converter fades as wheel torque catches up.
      const slip = pedal * p.limit * (.18 * clamp(1 - speed / 5) + .035);
      rpm = recordedDiesel
        ? Math.max(p.idle + pedal * 560, base * ratios[this.gear] + pedal * 150)
        : Math.max(p.idle + slip, base * ratios[this.gear] + pedal * 210);
    } else if (ratios === 'cvt') {
      rpm = p.idle + Math.min(base * .94 + pedal * Math.min(speed * 240, 2200), p.limit - p.idle);
    } else rpm = base;
    this.rpm = clamp(rpm, p.idle, p.limit);
    this.speed = speed;
    this.load = recordedDiesel
      ? clamp((.04 + pedal * .8 + accel * .035) * (1 - this.shift * 2.9) - brake * .38, -.28, 1)
      : load * (1 - this.shift * 2.9);
    this.brake = brake;
    this.changedGear = p.cylinders > 0 && (previous !== this.gear || Boolean(this.reverse) !== reverse);
    this.reverse = reverse;
    this.traction = clamp((vehicle.slip || 0) * .21 + (vehicle.aqua ? .24 : 0) + brake * clamp((speed - 4) * .055) * .22);
    return this;
  }
}
