// Render the loading loop with the real scene. Requires ffmpeg with libx264.
import { launch, openPage } from './headless.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
const out = 'assets/ui/loading/';
const { browser, context } = await launch({ width: 1600, height: 900 });
try {
  const { page, errors } = await openPage(
    context,
    '?capture&loc=marine-drive&q=high&time=sunset&s=3000&mode=custom&weather=clear&traffic=12',
  );
  await page.waitForFunction(() => window.__step, null, { timeout: 180000 });
  await page.evaluate(() => {
    for (let i = 0; i < 50; i++) __step(1 / 60, [], true);
    window.shot = (t, poster) => {
      const g = __game,
        c = g.car,
        cam = g.camera;
      const phase = 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
      const a = c.yaw - 0.48 - 0.28 * phase,
        d = 8 - 0.78 * phase;
      cam.position.set(c.x + Math.sin(a) * d, c.y + 1 + 0.4 * phase, c.z + Math.cos(a) * d);
      cam.lookAt(c.x, c.y + 1.54, c.z);
      cam.fov = 35;
      cam.setViewOffset(1600, 900, -295, 0, 1600, 900);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      g.draw();
      return g.renderer.domElement
        .toDataURL(poster ? 'image/webp' : 'image/jpeg', poster ? 0.9 : 0.95)
        .split(',')[1];
    };
    for (let i = 0; i < 5; i++) window.shot(0, true);
  });
  fs.writeFileSync(out + 'kurji.webp', Buffer.from(await page.evaluate(() => window.shot(0, true)), 'base64'));
  const enc = spawn(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      '24',
      '-i',
      '-',
      '-vf',
      'scale=1280:720',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-crf',
      '23',
      '-movflags',
      '+faststart',
      '-an',
      out + 'kurji.mp4',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const done = once(enc, 'close');
  try {
    for (let i = 0; i < 240; i++) {
      const data = await page.evaluate((i) => {
        __step(1 / 60, [], false);
        return window.shot(i / 240, false);
      }, i);
      if (!enc.stdin.write(Buffer.from(data, 'base64'))) await once(enc.stdin, 'drain');
    }
  } finally {
    enc.stdin.end();
  }
  if ((await done)[0] || errors.length) throw Error(errors.join('\n') || 'Encoding failed');
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-i',
    out + 'kurji.mp4',
    '-an',
    '-vf',
    'scale=768:432',
    '-c:v',
    'libx264',
    '-crf',
    '24',
    '-movflags',
    '+faststart',
    '-threads',
    '4',
    out + 'kurji-mobile.mp4',
  ]);
} finally {
  await browser.close();
}
