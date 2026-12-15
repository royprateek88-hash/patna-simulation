"""Download Patna's Google Open Buildings v3 polygons and 2023 temporal height crops.
Usage: python tools/osm/fetch-patna-roofs.py tools/osm/cache
Dependencies: rasterio with GDAL HTTP support. Downloads about 1.6 GB of polygons.
"""
import gzip
import json
from pathlib import Path
import sys
from urllib.request import urlopen
import rasterio
from rasterio.warp import transform_bounds
from rasterio.windows import Window

cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
storage = 'https://storage.googleapis.com/'
for token in ('39ed','39f3'):
    dest = cache/(token+'.csv')
    if dest.exists():
        continue
    url = storage+'open-buildings-data/v3/polygons_s2_level_6_gzip_no_header/'+token+'_buildings.csv.gz'
    with urlopen(url,timeout=120) as response, gzip.GzipFile(fileobj=response) as stream, dest.with_suffix('.tmp').open('wb') as out:
        for line in stream:
            y,x,_ = line.split(b',',2)
            if 25.555<=float(y)<=25.668 and 85.06<=float(x)<=85.28:
                out.write(line)
    dest.with_suffix('.tmp').replace(dest)

def crop(url, dest):
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY=3):
        path = '/vsicurl/'+url
        with rasterio.open(path) as full:
            overview = full.overviews(2).index(4)
        with rasterio.open(path,OVERVIEW_LEVEL=overview) as src:
            bounds = transform_bounds('EPSG:4326',src.crs,85.059,25.554,85.281,25.669)
            window = src.window(*bounds).round_offsets().round_lengths().intersection(Window(0,0,src.width,src.height))
            data = src.read([2,3],window=window)
            with rasterio.open(dest.with_suffix('.tmp'),'w',driver='GTiff',width=data.shape[2],height=data.shape[1],
                               count=2,crs=src.crs,transform=src.window_transform(window),dtype=data.dtype,
                               compress='deflate',tiled=True) as out:
                out.write(data)
    dest.with_suffix('.tmp').replace(dest)

with urlopen(storage+'open-buildings-temporal-data/v1/manifests/39_EPSG_32645_2023_06_30.json') as f:
    manifest = json.load(f)
west,south,east,north = transform_bounds('EPSG:4326','EPSG:32645',85.06,25.555,85.28,25.668)
for tile in manifest['tilesets'][0]['sources']:
    a = tile['affineTransform']
    x,y = a['translateX'],a['translateY']
    if x>=east or x+a['scaleX']*tile['dimensions']['width']<=west or y<=south or y+a['scaleY']*tile['dimensions']['height']>=north:
        continue
    url = manifest['uriPrefix'].replace('gs://',storage)+tile['uris'][0]
    dest = cache/Path(url).name
    if not dest.exists():
        crop(url,dest)
