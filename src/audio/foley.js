// A few filtered resonances and bursts, rendered once per variation on first use.
// [body Hz, grit Hz, seconds, gain, number of mechanical contacts]
const events = {
  step: [126, 1570, .14, .32, 2],
  pavers: [185, 2330, .12, .29, 2],
  sand: [84, 1160, .20, .29, 4],
  grass: [96, 2700, .19, .27, 5],
  land: [67, 880, .26, .43, 2],
  handle: [390, 2680, .09, .35, 3],
  hinge: [335, 1250, .32, .22, 6],
  close: [89, 1380, .26, .52, 2],
  mount: [103, 1320, .21, .34, 3],
  seat: [105, 520, .19, .25, 3],
  shock: [71, 1270, .19, .43, 3],
  startle: [285, 910, .21, .21, 3],
  shift: [134, 1970, .14, .23, 2],
  ignition: [83, 820, .43, .33, 5],
  shutdown: [85, 790, .37, .28, 4],
  electric: [679, 1820, .21, .18, 2],
  crash: [56, 1200, .51, .70, 7],
  kitchen: [490, 2890, .28, .21, 5],
};

export function foley(event, context, variation) {
  const [body, detail, duration, volume, ticks] = events[event] || events.step;
  const rate = 24000, n = Math.round(duration * rate);
  const buffer = context.createBuffer(1, n, rate), a = buffer.getChannelData(0);
  let random = 9741 * (variation + 1), fast = 0, slow = 0;
  const high = Math.exp(-2 * Math.PI * detail / rate);
  const low = Math.exp(-2 * Math.PI * body / rate);
  const strikes = Array.from({ length: ticks }, (_, i) => i * duration / (ticks + 2) * (.65 + variation * .075));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    random = (Math.imul(random, 1664525) + 1013904223) | 0;
    const noise = random / 2147483648;
    fast = high * fast + (1 - high) * noise;
    slow = low * slow + (1 - low) * noise;
    let value = 0;
    for (let k = 0; k < ticks && strikes[k] <= t; k++) {
      const local = t - strikes[k];
      const decay = Math.exp(-local * (9 + 18 * k / ticks) / Math.max(.55, duration * 5));
      const tone = Math.sin(2 * Math.PI * body * (1 + variation * .035 + k * .21) * local) * Math.exp(-local * 37);
      const texture = (fast - slow) * .7 + slow * .3;
      value += (texture + tone * (event === 'electric' ? .7 : .23)) * decay * Math.min(1, local * 1200) / (1 + k * .47);
    }
    a[i] = value * volume * Math.min(1, (n - 1 - i) / 512);
  }
  return buffer;
}
