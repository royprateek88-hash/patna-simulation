"""Resample ESA WorldCover v200 N24E084 onto Patna's 8 m terrain grid.
Pass a local GeoTIFF as the first argument or read the published COG.
"""
import gzip
import json
from pathlib import Path
import sys

import numpy as np
import rasterio
from rasterio.windows import from_bounds

root = Path(__file__).resolve().parents[2]/'assets/osm'
meta = json.loads((root/'land.json').read_text())
north = np.pi*6371008.8/180
east = north*np.cos(np.deg2rad(25.62))
lat = 25.62+(meta['x1']-(np.arange(meta['h'])+.5)*meta['cell'])/north
lon = 85.14+(meta['z0']+(np.arange(meta['w'])+.5)*meta['cell'])/east
url = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N24E084_Map.tif'
with rasterio.open(sys.argv[1] if len(sys.argv)>1 else url) as src:
    w = from_bounds(lon.min()-.001,lat.min()-.001,lon.max()+.001,lat.max()+.001,src.transform)
    w = w.round_offsets().round_lengths()
    a = src.read(1,window=w)
    grid = src.window_transform(w)
    row = ((lat-grid.f)/grid.e).astype(int)
    col = ((lon-grid.c)/grid.a).astype(int)
    cover = a[row[:,None],col]
    # Preserve only the land classes used by the renderer.
    cover[~np.isin(cover,[10,20,30,40,50])] = 0
(root/'city/cover.bin.gz').write_bytes(gzip.compress(cover.tobytes(),mtime=0))
