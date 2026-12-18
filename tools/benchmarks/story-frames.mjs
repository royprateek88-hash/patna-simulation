// Playwright-side diagnostic. Don't mix synchronous pixel reads with pacing measurements.
export function observeStoryFrames(mode) {
  const g = window.__game,
    renderer = g.renderer,
    render = renderer.render;
  const data = (window.storyFrames = { mode, frames: [], flashes: [] });
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 27;
  const ctx = mode === 'visual' ? canvas.getContext('2d', { willReadFrequently: true }) : null;
  let previous, older, middle;
  const sample = () => {
    ctx.drawImage(renderer.domElement, 0, 0, 48, 27);
    const pixels = ctx.getImageData(0, 0, 48, 27).data;
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4)
      sum += 0.213 * pixels[i] + 0.715 * pixels[i + 1] + 0.072 * pixels[i + 2];
    return sum / (48 * 27);
  };
  renderer.render = function (scene, camera) {
    const result = render.apply(this, arguments);
    if (scene !== g.scene || camera !== g.camera) return result;
    const now = performance.now(),
      story = g.story;
    const phase = [story.current?.id, story.mode, g.mode].join('/');
    if (previous) data.frames.push([phase, now - previous, renderer.domElement.width]);
    previous = now;
    if (ctx) {
      // Sample after the composite, before the browser clears the WebGL back buffer.
      queueMicrotask(() => {
        const y = sample();
        data.frames.at(-1)?.push(y);
        if (
          older?.phase === phase &&
          middle.phase === phase &&
          Math.abs(older.y - y) < 12 &&
          Math.abs(middle.y - y) > 35 &&
          Math.abs(middle.y - older.y) > 35
        )
          data.flashes.push({ phase, frame: data.frames.length - 1, brightness: [older.y, middle.y, y] });
        older = middle;
        middle = { phase, y };
      });
    }
    return result;
  };
}

export function stats(frames) {
  const times = frames.map((f) => f[1]).sort((a, b) => a - b);
  const fps = (a) => (1000 * a.length) / a.reduce((x, y) => x + y, 0);
  const pct = (q) => times[Math.ceil(q * times.length) - 1];
  return {
    count: times.length,
    fps: fps(times),
    low1: fps(times.slice(-Math.ceil(times.length * 0.01))),
    p95: pct(0.95),
    p99: pct(0.99),
    worst: times.at(-1),
    over50: times.filter((t) => t > 50).length,
  };
}
