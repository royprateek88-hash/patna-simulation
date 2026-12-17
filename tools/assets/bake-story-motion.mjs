// Bakes and packs the story cast's extra clips, assets/anims/story-motion.bin.gz:
//   python -m http.server 5330 --bind 127.0.0.1   (from the repository root)
//   node tools/assets/bake-story-motion.mjs [http://127.0.0.1:5330]
// Drives tools/bake-story-motion.html in headless Chrome (the same retarget path as the crowd bake), then
// runs pack-motion.mjs on the result. CHROME overrides the browser path.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..');
const base = (process.argv[2] || 'http://127.0.0.1:5330').replace(/\/$/, '');
const file = path.join(ROOT, 'assets/anims/story-motion.bin.gz');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.goto(base + '/tools/bake-story-motion.html');
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const data = await page.evaluate(() => window.bakeStoryMotion());
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
} finally { await browser.close(); }
execFileSync(process.execPath, [path.join(HERE, 'pack-motion.mjs'), file], { stdio: 'inherit' });
console.log('story-motion.bin.gz', fs.statSync(file).size, 'bytes');
