"""Merge public footprint sources without moving buildings to fit a street.
Usage: python tools/osm/patna-footprints.py CACHE EASTERN.osm.pbf AUGMENT.json
Then node tools/osm/clear-city-buildings.mjs AUGMENT.json --only-augment --preserve
Requires shapely 2, osmium, rasterio, numpy, Pillow. See CREDITS.md for source files.
"""
from collections import defaultdict, Counter
import csv, gzip, json, math, sys
from pathlib import Path
import numpy as np
import osmium as osm
from PIL import Image
import rasterio
from rasterio.warp import transform
import shapely as sh

cache, source, output = map(Path, sys.argv[1:4])
# Second pass for tight streets. Lower-confidence roofs require a positive
# building height response inside the polygon from the temporal raster.
small = '--small-roofs' in sys.argv
tight = '--tight' in sys.argv or small
root = Path(__file__).resolve().parents[2]/'assets/osm'
def read(name):
    return json.loads((root/name).read_text())

north = math.pi*6371008.8/180
east = north*math.cos(math.radians(25.62))
def xy(lat, lon):
    return round((lat-25.62)*north, 2), round((lon-85.14)*east, 2)

def osm_shapes():
    ways = osm.FileProcessor(str(source)).with_locations('sparse_mem_array')
    for w in ways.with_filter(osm.filter.EntityFilter(osm.osm.WAY)).with_filter(osm.filter.KeyFilter('building')):
        if len(w.nodes)<4 or not w.is_closed() or w.tags['building'] in ('no','roof','construction','ruins'):
            continue
        p = w.nodes[0].location
        if not p.valid() or not (25.555<p.lat<25.668 and 85.06<p.lon<85.28):
            continue
        h = None
        for field in ('height','building:levels'):
            try:
                n = float(w.tags.get(field,'').removesuffix('m'))
                if field=='building:levels':
                    n = n*3.1+.45
                if 2.5<=n<=65:
                    h = round(n,2)
                    break
            except ValueError:
                continue
        yield [xy(n.lat,n.lon) for n in w.nodes][:-1], h, w.id

def google_shapes():
    for token in ('39ed','39f3'):
        with (cache/(token+'.csv')).open() as f:
            for lat,lon,area,confidence,wkt,code in csv.reader(f):
                if small and not (.65<=float(confidence)<.75 and 14<=float(area)<=400):
                    continue
                if not small and (float(confidence)<(.75 if tight else .85) or float(area)<20):
                    continue
                p = sh.from_wkt(wkt)
                if p.geom_type=='Polygon' and not p.interiors:
                    yield [xy(y,x) for x,y in p.exterior.coords[:-1]], None, None, float(confidence)

def microsoft_shapes():
    rows = json.loads((cache/'msbuildings.json').read_text())['buildings']
    for b in rows:
        yield [xy(*pt) for pt in b['c'][:-1]], None, None

# Resolve every tile once, including the original corridor and adjoining districts.
md = read('chunks/index.json')
files = {}
for folder in ('chunks','city/buildings'):
    for t in read(folder+'/index.json')['tiles']:
        files[t['x'],t['z']] = root/folder/t['buildings'] if t.get('buildings') else None
blocks = []
for file in files.values():
    if file:
        with gzip.open(file) as f:
            blocks.extend(sh.Polygon(b['pts']) for b in json.load(f))
existing = sh.STRtree(blocks)
parks = sh.STRtree([sh.Polygon(r) for _,_,r in read('city/grounds.json')])
land = np.asarray(Image.open(root/'land.png'))
meta = read('land.json')
roads = read('streets.json')['s']
for i,r in read('city/street-replacements.json').items():
    roads[int(i)] = r
roads += read('city/extra-streets.json')
for file in ('osm-additions','patna-streets'):
    roads += read('city/'+file+'.json')['streets']
lines = defaultdict(list)
for r in roads:
    if len(r[2])>=4:
        dist = [11,9,7,3.85,2.85,2.3][r[0]]
        if tight and not r[1] and len(r)>5 and r[5]:
            dist = r[5][0]/2+.55
        elif tight and not r[1] and r[0]>=3:
            dist = [3.25,2.15,1.35][r[0]-3]
        lines[dist].append(sh.LineString(np.array(r[2]).reshape(-1,2).cumsum(0)/10))
if tight:
    for b in read('city/osm-additions.json')['bridges']+read('city/bridges.json')['bridges']:
        lines[2.6+1.75*b.get('lanes',1)].append(sh.LineString(np.array(b['p']).reshape(-1,2)))
streets = [(d,sh.STRtree(gs)) for d,gs in lines.items()]
height_tiles = []
for path in sorted(cache.glob('tile_*.tif')):
    with rasterio.open(path) as r:
        height_tiles.append((r.bounds, ~r.transform, r.read()))
if len(height_tiles)!=5:
    raise ValueError('Expected five cropped height tiles')

def estimate(p, x, y):
    # Sample the 2 m grid only within this roof, never the taller neighbour.
    for bounds,inv,grid in height_tiles:
        if not (bounds.left<=x<bounds.right and bounds.bottom<y<=bounds.top):
            continue
        c,r = inv*(x,y)
        radius = min(12, math.ceil(math.sqrt(p.area)/3))
        i,j = max(0,int(r)-radius),max(0,int(c)-radius)
        h,prob = grid[:,i:int(r)+radius+1,j:int(c)+radius+1]
        a,b = np.nonzero(prob>.5)
        u,v = inv.a,inv.e
        # UTM grid convergence in Patna is under one degree.
        good = sh.contains_xy(p,p.centroid.x+(a+i+.5-r)/v,p.centroid.y+(b+j+.5-c)/u)
        values = h[a[good],b[good]]
        if len(values)>=3:
            n = round(float(np.percentile(values,85)),1)
            if 2.5<=n<=60:
                return n
    return None

accepted = defaultdict(list)
districts = defaultdict(lambda:dict(add=[],drop=[],set=[]))
stats = Counter()
def cells(p):
    a,b,c,d = p.bounds
    return [(i,j) for i in range(int(a//30),int(c//30)+1) for j in range(int(b//30),int(d//30)+1)]

def process(batch,src):
    polygons = np.array([sh.Polygon(a[0]) for a in batch],dtype=object)
    areas = sh.area(polygons)
    mask = sh.is_valid(polygons) & (areas>=(14 if small else 18)) & (areas<15000)
    for index in (existing, parks):
        mask[index.query(polygons,predicate='intersects')[0]] = False
    for d,index in streets:
        idx = np.flatnonzero(mask)
        mask[idx[index.query(polygons[idx],predicate='dwithin',distance=d)[0]]] = False
    if small:
        # Require the entire cold skyline box to fit behind the kerb.
        for d,index in streets:
            idx = np.flatnonzero(mask)
            mask[idx[index.query(sh.envelope(polygons[idx]),predicate='dwithin',distance=d+.35)[0]]] = False
    idx = np.flatnonzero(mask)
    if not len(idx):
        return
    x,z = sh.get_coordinates(sh.centroid(polygons[idx])).T
    e,n = transform('EPSG:4326','EPSG:32645',85.14+z/east,25.62+x/north)
    for k,i in enumerate(idx):
        pts,h,way = batch[i][:3]
        p = polygons[i]
        a,b,c,d = p.bounds
        if a<-7200 or b<-8050 or c>5300 or d>14000 or min(c-a,d-b)<2.3:
            continue
        if any(land[meta['h']-1-int((u-meta['x0'])//8),int((v-meta['z0'])//8)] in (1,2,4,5,8) for u,v in pts):
            continue
        keys = cells(p)
        if any(p.intersects(q) for key in keys for q in accepted[key]):
            continue
        hsrc = 'recorded'
        if h is None:
            h = estimate(p,e[k],n[k])
            hsrc = 'gob25' if h else 'estimated'
        if len(batch[i])>3 and batch[i][3]<.85 and h is None:
            continue
        for key in keys:
            accepted[key].append(p)
        cx,cz = (sum(q)/len(q) for q in zip(*pts))
        key = f"{math.floor(cx/md['size'])}:{math.floor(cz/md['size'])}"
        districts[key]['add'].append(dict(pts=pts,h=h,hsrc=hsrc,src=src,id=way))
        stats[src]+=1
        stats[hsrc]+=1

for src,shapes in [('OpenStreetMap',osm_shapes),('Google Open Buildings',google_shapes),('Microsoft ML Buildings',microsoft_shapes)]:
    if small and src!='Google Open Buildings':
        continue
    batch=[]
    for row in shapes():
        if len(row[0])<3:
            continue
        batch.append(row)
        if len(batch)==5000:
            process(batch,src)
            batch=[]
    if batch:
        process(batch,src)
    print(stats,flush=True)
output.write_text(json.dumps(dict(districts=districts),separators=(',',':')))
