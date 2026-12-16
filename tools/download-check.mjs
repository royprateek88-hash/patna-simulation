// Loopback HTTP fixture. Playwright route interception disables Chromium's HTTP cache.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, extname, sep } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import assert from 'node:assert/strict';

const root = resolve(process.env.BUILD || '.'), source = resolve(process.env.SOURCE || root);
const code = readFileSync(resolve(root,'index.html'),'utf8').match(/src="\.\/(code-[a-f0-9]+|src)\/main.js"/)[1];
const headersText = readFileSync(resolve(root,'_headers'),'utf8');
const immutableCode = headersText.includes('/'+code+'/*\n  Cache-Control: public, max-age=31536000, immutable');
const profile = mkdtempSync(resolve(tmpdir(), 'patna-cache-'));
const query = '?debug&autostart&mode=custom&loc=marine-drive&simSeed=77&traffic=48&weather=clear&hour=15&q=balanced';
const types = {'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.json':'application/json',
  '.wasm':'application/wasm','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml',
  '.glb':'model/gltf-binary','.woff2':'font/woff2','.flac':'audio/flac','.wav':'audio/wav','.css':'text/css'};
const seen = new Map();
const fallback = process.env.BREAK_PACKS === '1';
const grouped = readFileSync(resolve(source,code,'core/delivery.js'),'utf8').includes('"patrol":');
const capture = process.env.DRIVE_PNG;
const normal = process.env.NORMAL === '1';
const failures = new Set();
let hits = [];
const server = createServer((req,res)=>{
  const url = new URL(req.url,'http://localhost');
  const file = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
  const base = file.startsWith('src/') ? source : root;
  const full = resolve(base,file);
  if (!full.startsWith(base + sep) || !/^(assets\/|code-[a-f0-9]+\/|src\/|lib\/|index\.html$|icon|manifest|apple-touch)/.test(file)) return res.writeHead(404).end();
  if (fallback && /-[0-9a-f]{20}\.(bin\.gz|flac|woff2|webp|glb)$/.test(file)) {
    failures.add(file);
    return res.writeHead(404).end();
  }
  const ext = extname(file);
  let data = seen.get(file);
  if (!data) {
    try { data = readFileSync(full); } catch { return res.writeHead(404).end(); }
    if (['.js','.mjs','.json','.html','.css','.svg'].includes(ext))
      data = brotliCompressSync(data,{params:{[constants.BROTLI_PARAM_QUALITY]:5}});
    seen.set(file,data);
  }
  const headers = {'Content-Type':types[ext]||'application/octet-stream','ETag':'"fixture-'+data.length+'"',
    'Cache-Control':immutableCode && file.startsWith(code+'/')?'public, max-age=31536000, immutable':
      file.startsWith('lib/')?'public, max-age=2592000, immutable':
      file.startsWith('assets/') && !file.endsWith('/index.json')?'public, max-age=604800, stale-while-revalidate=2592000':'no-cache'};
  if (['.js','.mjs','.json','.html','.css','.svg'].includes(ext)) headers['Content-Encoding']='br';
  const cached = req.headers['if-none-match'] === headers.ETag;
  hits.push([file,cached ? 0 : data.length]);
  res.writeHead(cached?304:200,headers).end(cached?undefined:data);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const results = [];
try {
  for (const visit of (fallback || normal || capture ? ['cold'] : ['cold','return'])) {
    hits = [];
    const browser = await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1280,height:720},
      args:process.platform==='darwin'?['--use-angle=metal','--ignore-gpu-blocklist']:[]});
    try {
      const page = browser.pages()[0], errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if (/skipped incomplete|bundled base cast|Audio recording unavailable/.test(m.text()) || (!fallback && m.text().includes("pack unavailable"))) errors.push(m.text());});
      await page.addInitScript(()=>{let n=77;Math.random=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);});
      await page.goto('http://127.0.0.1:'+server.address().port+'/'+(normal ? '' : capture ? query + '&capture&intro=0' : query));
      if (capture) {
        await page.waitForFunction(()=>window.__step,null,{timeout:180000});
        const pixels = await page.evaluate(async landmark => {
          for (let i = 0; i < 90; i++) __step(1/60, i < 60 ? ['KeyW'] : [], i%5 === 4);
          if (landmark) {
            const g = __game, model = g.scene.getObjectByName('Golghar, Patna');
            if (!model) throw Error('Missing Golghar');
            const focus = model.position.clone();
            focus.y += 10;
            g.setSceneryFocus(focus);
            g.camera.position.copy(focus);
            g.camera.position.x += 48;
            g.camera.position.y += 5;
            g.camera.lookAt(focus);
            g.camera.updateMatrixWorld();
            for (let i=0; i<80; i++) {
              g.draw();
              await new Promise(requestAnimationFrame);
            }
          }
          __game.draw();
          return __game.renderer.domElement.toDataURL().split(',')[1];
        }, !!process.env.GOLGHAR);
        assert.deepEqual(errors, []);
        writeFileSync(capture,Buffer.from(pixels,'base64'));
        continue;
      }
      if (normal) {
        await page.locator('#gateSkip:visible, #playCity:visible').first().waitFor({timeout:150000});
        if (await page.locator('#gateSkip').isVisible()) await page.locator('#gateSkip').click();
        await page.locator('#playCity').click({timeout:60000});
        await page.locator('#loading').waitFor({state:'detached',timeout:60000});
        await page.keyboard.down('w');
        await page.waitForTimeout(3000);
        await page.keyboard.up('w');
        console.log('Entry', (await page.locator('body').innerText()).slice(0,160),errors);
        assert.deepEqual(errors,[]);
        continue;
      }
      await page.waitForFunction(()=>window.__game&&!document.getElementById('loading'),null,{timeout:150000});
      const ready = hits.reduce((s,r)=>s+r[1],0);
      await page.keyboard.down('w');
      await page.waitForTimeout(5000);
      await page.keyboard.up('w');
      const stats = await page.evaluate(async code=>{
        const {A,CARS}=await import('/'+code+'/core/assets.js');
        return {cast:A.pedestrians.length,cars:CARS.filter(k=>A.veh[k]).length,samples:__game.sound?.stats?.samples,car:__game.car.variant,x:__game.car.x,z:__game.car.z};
      },code);
      const summary={visit,ready,bytes:hits.reduce((s,r)=>s+r[1],0),requests:hits.length,stats,errors};
      console.log(summary);
      results.push({...summary,hits:hits.slice()});
      assert.deepEqual(errors,[]);
      assert.equal(stats.cast,grouped ? 15 : 18);
      if (grouped) {
        if ((process.env.PATROL && visit === 'cold') || fallback) {
          // Inject a focus change only after the measured drive. Keep the
          // extra requests separate from the ordinary benchmark.
          const start = hits.length;
          const patrol = await page.evaluate(async code=>{
            const {A}=await import('/'+code+'/core/assets.js');
            const {crowd,world}=__game;
            const focus=world.osm.poi.pois.find(p=>p.v==='police');
            crowd.layout.stream(crowd,focus,100);
            const until = performance.now()+30000;
            while (!A.patrolReady && performance.now()<until) await new Promise(r=>setTimeout(r,50));
            const count = A.templates.length;
            if (A.patrolReady) await A.loadPatrol();
            return [A.pedestrians.length, A.pedestrians.filter(t=>t.role==='police').length,
              A.pedestrians.every((t,i)=>A.templates[t.templateIndex ?? A.castBase+i]===t),count===A.templates.length];
          },code);
          assert.deepEqual(patrol,[18,4,true,true]);
          console.log('Controlled patrol load',patrol,hits.slice(start).reduce((n,h)=>n+h[1],0));
          assert.deepEqual(errors,[]);
        }
      }
      assert.equal(stats.cars,18);
      assert.equal(stats.samples,31);
      if (fallback) {
        console.log('Missing release files tested',failures.size);
        assert.ok(failures.size >= 40);
      }
      if (immutableCode && visit === 'return') assert.ok(!hits.some(([file])=>file.startsWith(code+'/')));
      if (immutableCode && !fallback) assert.ok(!hits.some(([file])=>file.endsWith('.wav') || file.endsWith('.ttf') ||
        /^assets\/(pedestrians\/(adults\/)?|models\/cars\/)[^/]+\.glb$/.test(file)));
    } finally { await browser.close(); }
  }
  if(process.env.OUT) writeFileSync(process.env.OUT,JSON.stringify(results));
} finally { server.close(); rmSync(profile,{recursive:true,force:true}); }
