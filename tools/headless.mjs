// Shared headless-browser plumbing for the tools: serves the checkout from disk at http://game.local/
// (no local server) and opens pages in a GPU-backed Chromium. Needs `npm install` in tools/ once, and a
// Chromium that playwright-core can find (`npx playwright-core install chromium`).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.mp4': 'video/mp4', '.webp': 'image/webp',
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
};

export async function launch({ width = 1280, height = 720, scale = 1, mobile = false } = {}) {
  const { chromium } = require('playwright-core');
  // Keep Chromium's native backend and driver checks on Windows and Linux.
  // Forcing the Mac backend there can turn a laptop profile into a software render.
  const backend = process.platform === 'darwin' ? ['--use-angle=metal', '--ignore-gpu-blocklist'] : [];
  const browser = await chromium.launch({ headless: true, args: [...backend, '--enable-gpu', '--mute-audio'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale,
    ...(mobile ? { screen: { width, height }, isMobile: true, hasTouch: true } : {}) });
  return { browser, context };
}

// Opens a project page. Returns the page plus what it fetched and logged, for load budgets.
export async function openPage(context, target, { blockWeather = true, secure = false, shellOnly = false, sourceRoot = ROOT, transform = null } = {}) {
  const page = await context.newPage();
  const net = { bytes: 0, requests: 0, files: [] }, errors = [], info = [];
  const origin = secure ? 'https://game.local/' : 'http://game.local/';
  await page.route(origin + '**', (route) => {
    let file = path.join(ROOT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (file.startsWith(ROOT) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    if (shellOnly && file === path.join(ROOT, 'src/main.js'))
      return route.fulfill({ contentType: 'text/javascript', body: '' });
    const relative=path.relative(ROOT,file);
    const source=relative.startsWith('src/') ? path.join(sourceRoot,relative) : file;
    if (!fs.existsSync(source)) return route.fulfill({status:404,body:'missing source'});
    const data=fs.readFileSync(source);
    const body=transform && relative.endsWith('.js') ? Buffer.from(transform(relative,data.toString())) : data;
    net.bytes += body.length; net.requests++; net.files.push([path.relative(ROOT, file), body.length]);
    route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body });
  });
  if (blockWeather) await page.route(/open-meteo\.com/, (route) => route.abort());
  page.on('pageerror', (error) => errors.push('pageerror ' + error.message));
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' && !/open-meteo|ERR_FAILED/.test(text)) errors.push('console ' + text.slice(0, 400));
    else if (text.startsWith('[')) info.push(text.slice(0, 2000));
  });
  await page.goto(origin + target);
  return { page, net, errors, info };
}
