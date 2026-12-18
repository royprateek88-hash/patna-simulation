// One copy of identical GLB buffer views per roster. Reassemble the original
// GLB before handing it to the regular loader (including Draco and materials).
export function unpackModels(buffer, ids, dictionary) {
  const n = new DataView(buffer).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const body = new Uint8Array(buffer, 4 + n);
  return ids.map(id => {
    const { size, parts } = index[id];
    if (!Number.isSafeInteger(size) || size < 20 || size > (body.length + (dictionary?.length || 0)) * 4) throw Error('Invalid model length');
    const model = new Uint8Array(size);
    let offset = 0;
    for (const [start, length, shared] of parts) {
      const source = shared ? dictionary : body;
      if (start < 0 || length < 0 || start + length > source.length) throw Error('Invalid model range');
      model.set(source.subarray(start, start + length), offset);
      offset += length;
    }
    if (offset !== size || new DataView(model.buffer).getUint32(8, true) !== size) throw Error('Incomplete GLB');
    return model.buffer;
  });
}

async function fetchPack(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error('HTTP ' + response.status);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// Keys are release manifest objects. Hold only the reusable views and share
// in-flight fetches when a district is already close at startup.
const dictionaries = new WeakMap();
function sharedViews(folder, files) {
  if (!files?.dictionary) return;
  if (!dictionaries.has(files)) {
    const task = fetchPack(new URL(files.dictionary,folder)).then(bytes => new Uint8Array(bytes))
      .catch(error => { dictionaries.delete(files); throw error; });
    dictionaries.set(files, task);
  }
  return dictionaries.get(files);
}

export async function loadModels(folder, ids, loader, pack, required = false, files) {
  const collect = jobs => required ? Promise.all(jobs) : Promise.allSettled(jobs);
  const original = id => loader.loadAsync(new URL(id + (id === 'Auto' ? '.glb?v=7' : '.glb'), folder).href);
  if (pack && typeof DecompressionStream === 'function') {
    try {
      const [bytes, dictionary] = await Promise.all([fetchPack(new URL(pack,folder)), sharedViews(folder,files)]);
      const models = unpackModels(bytes, ids, dictionary);
      return collect(models.map((data, i) =>
        loader.parseAsync(data, folder.href).catch(() => original(ids[i]))));
    } catch (error) {
      console.warn('[models] pack unavailable, using original files', error);
    }
  }
  return collect(ids.map(original));
}
