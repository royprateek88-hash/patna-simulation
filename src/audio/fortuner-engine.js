import { FORTUNER_BANK } from './fortuner-bank.js';

const SAMPLE_RATE = 24000;
const IGNITION_ORDERS_PER_MINUTE = 30; // Four cylinders, four strokes.
const MIN_RPM = FORTUNER_BANK[0][1];
const MAX_RPM = 3000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mix = (a, b, amount) => a + (b - a) * amount;
const ease = amount => amount * amount * (3 - 2 * amount);

export class FortunerEngine {
  constructor(rate) {
    this.rate = rate;
    this.rpm = MIN_RPM;
    this.load = this.gain = this.phase = this.toneState = 0;
    this.roadLevel = this.roadLow = this.roadHigh = 0;
    this.noiseSeed = 47563;
    this.treadFilter = -Math.expm1(-2 * Math.PI * 370 / rate);
    this.mixSmoothing = 1 - Math.exp(-1 / (.072 * rate));
  }

  recording(samples, rate) {
    this.samples = samples;
    this.gain = 0;
    if (!samples?.length || !rate) return;

    const scale = rate / SAMPLE_RATE;
    this.loops = FORTUNER_BANK.map(([mode, rpm, offset, length, cycles]) => ({
      mode, rpm, cycles, start: Math.round(offset * scale),
      length: Math.min(samples.length, Math.round((offset + length) * scale)) - Math.round(offset * scale),
      weight: 0, target: 0,
    }));
    const idle = this.loops[0];
    this.coast = [idle, ...this.loops.filter(loop => loop.mode === 'coast')];
    this.cruise = [idle, ...this.loops.filter(loop => loop.mode === 'cruise')];
    this.pull = [idle, ...this.loops.filter(loop => loop.mode === 'pull' || loop.mode === 'rev')]
      .sort((a, b) => a.rpm - b.rpm);
  }

  blend(bank, level) {
    if (level === 0) return;
    const upper = bank.findIndex(loop => loop.rpm > this.rpm);
    if (upper < 1) {
      bank[upper === 0 ? 0 : bank.length - 1].target += level;
      return;
    }

    const a = bank[upper - 1], b = bank[upper];
    const fraction = ease((this.rpm - a.rpm) / (b.rpm - a.rpm));
    a.target += level * (1 - fraction);
    b.target += level * fraction;
  }

  render(out, target) {
    if (!this.samples?.length || (!target.gain && this.gain < .0001)) {
      out.fill(0);
      return;
    }
    const rpm = clamp(target.rpm * target.doppler, MIN_RPM, MAX_RPM);
    const elapsed = out.length / this.rate;
    const previousRpm = this.rpm;
    this.rpm = mix(this.rpm, rpm, -Math.expm1(-elapsed / .10));
    this.load = mix(this.load, target.load, -Math.expm1(-elapsed / .13));
    const load = this.load;
    const pull = ease(clamp((load - .24) / .60, 0, 1));
    const coast = ease(clamp((.28 - load) / .42, 0, 1)) * (1 - pull);
    for (const loop of this.loops) loop.target = 0;
    this.blend(this.coast, coast);
    this.blend(this.cruise, 1 - pull - coast);
    this.blend(this.pull, pull);

    // Keep the firing phase coherent across RPM and load layers. The PCM
    // already has phase-matched, overlapped seams. No carrier is synthesized.
    // Independent recordings lose level at the midpoint of a linear fade.
    for (const loop of this.loops) loop.target = Math.sqrt(loop.target);
    const rpmToPhase = 1 / (IGNITION_ORDERS_PER_MINUTE * this.rate);
    const initialStep = previousRpm * rpmToPhase;
    const stepChange = (this.rpm - previousRpm) * rpmToPhase / out.length;
    const phaseStart = this.phase + initialStep + .5 * stepChange;
    this.phase += out.length * (initialStep + .5 * out.length * stepChange);
    out.fill(0);
    for (const loop of this.loops) {
      if (loop.target === 0 && loop.weight < .0001) continue;
      let cycle = phaseStart % loop.cycles;
      let advance = initialStep + 1.5 * stepChange;
      const ratio = loop.length / loop.cycles;
      for (let i = 0; i < out.length; i++) {
        loop.weight = mix(loop.weight, loop.target, this.mixSmoothing);
        const position = cycle * ratio, index = Math.min(loop.length - 1, Math.floor(position));
        const a = this.samples[loop.start + index];
        const next = index + 1 === loop.length ? 0 : index + 1;
        out[i] += mix(a, this.samples[loop.start + next], position - index) * loop.weight;
        cycle += advance;
        advance += stepChange;
        if (cycle >= loop.cycles) cycle -= loop.cycles;
      }
    }
    // A lift closes down the bright mechanical clatter while the crank is
    // still spinning. Keep the cutoff continuous through shifts and re-entry.
    const cutoff = 1800 + 5800 * pull + 1700 * (1 - coast - pull);
    const tone = -Math.expm1(-2 * Math.PI * cutoff / this.rate);
    const rolling = clamp(target.speed / 30, 0, 1);
    const road = rolling * (.085 + target.rough * .12 + target.skid * .18);
    const spray = .06 + target.wet * .40 + target.skid * .25;
    const hissFilter = -Math.expm1(-2 * Math.PI * (1200 + rolling * 1400) / this.rate);
    const gain = target.gain * (1 - .32 * coast);
    for (let i = 0; i < out.length; i++) {
      this.gain = mix(this.gain, gain, this.mixSmoothing);
      this.toneState += (out[i] - this.toneState) * tone;
      this.noiseSeed = (Math.imul(1664525, this.noiseSeed) + 1013904223) | 0;
      const noise = this.noiseSeed / 2147483648;
      this.roadLow += (noise - this.roadLow) * this.treadFilter;
      this.roadHigh += (noise - this.roadHigh) * hissFilter;
      this.roadLevel = mix(this.roadLevel, road, this.mixSmoothing);
      const tires = this.roadLevel * (this.roadLow + spray * (this.roadHigh - this.roadLow));
      out[i] = (this.toneState + tires) * this.gain;
    }
  }
}
