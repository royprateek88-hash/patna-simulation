"""Conservative 2 m occupancy for placing props before districts load.
Run after map-footprints.mjs. Shares the terrain grid origin and dimensions.
"""
import gzip
import json
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin

root = Path(__file__).resolve().parents[2] / 'assets/osm'
meta = json.loads((root / 'land.json').read_text())
source = root / 'city/map-footprints.bin.gz'
data = np.frombuffer(gzip.decompress(source.read_bytes()), dtype='<i2')
scale = 4
size = meta['cell'] / scale
grid = np.zeros((meta['h'] * scale, meta['w'] * scale), dtype=np.uint8)
transform = from_origin(meta['z0'], meta['x1'], size, size)
i = 0
shapes = []
while i < len(data):
    x, z, count = map(int, data[i:i+3])
    i += 3
    for _ in range(count):
        n = int(data[i])
        i += 1
        points = data[i:i+2*n].reshape(-1, 2) / 10 + [x*500, z*500]
        i += 2*n
        if n < 3:
            continue
        ring = points[:, ::-1].tolist()
        shapes.append({'type': 'Polygon', 'coordinates': [ring + [ring[0]]]})
    if len(shapes) >= 20000 or i == len(data):
        rasterize(shapes, out=grid, transform=transform, all_touched=True, default_value=1)
        shapes.clear()
assert i == len(data)
mask = np.packbits(grid, bitorder='little')
(root / 'city/frontage.bin.gz').write_bytes(gzip.compress(mask.tobytes(), mtime=0))
