// Link without evaluating. The game needs a browser to run, but missing named
// exports, broken paths and case errors should fail before we launch Chromium.
import { readdirSync, readFileSync } from 'node:fs';
import { SourceTextModule } from 'node:vm';

const root = new URL('../../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const modules = new Map();
const files = new Set();
for (const folder of ['src/', 'lib/']) {
  const base = new URL(folder, root);
  for (const path of readdirSync(base, { recursive: true })) {
    if (path.endsWith('.js')) files.add(new URL(path, base).href);
  }
}

function load(url) {
  if (!files.has(url.href)) throw Error('Missing module or incorrect case in ' + url.href);
  if (!modules.has(url.href)) {
    modules.set(url.href, new SourceTextModule(readFileSync(url, 'utf8'), { identifier: url.href }));
  }
  return modules.get(url.href);
}

function resolve(specifier, parent) {
  return load(
    Object.hasOwn(imports, specifier) ? new URL(imports[specifier], root) : new URL(specifier, parent.identifier)
  );
}

// Visit lazy district entry points and workers too, even when main.js has
// no static import for them.
const source = new URL('src/', root).href;
for (const href of files) {
  if (!href.startsWith(source)) continue;
  const module = load(new URL(href));
  if (module.status === 'unlinked') await module.link(resolve);
}
console.log('Linked', modules.size, 'modules using the game import map');
