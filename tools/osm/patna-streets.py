"""python tools/osm/patna-streets.py eastern-zone-261214.osm.pbf
Requires osmium, numpy, Pillow and Shapely 2. Then run streetmesh.mjs --city.
OSM contributors ODbL 1.0. The current building tiles are a clearance mask.
"""
from pathlib import Path
import gzip, json, math, sys
import numpy as np
import osmium as osm
import shapely as sh
from PIL import Image

root = Path(__file__).resolve().parents[2] / 'assets/osm'
read = lambda f: json.loads((root/f).read_text())
rows = read('streets.json')['s']
for i, row in read('city/street-replacements.json').items():
    rows[int(i)] = row
rows += read('city/extra-streets.json') + read('city/osm-additions.json')['streets']
roads = [sh.LineString(np.array(row[2]).reshape(-1, 2).cumsum(0) / 10)
         for row in rows if not row[1] and row[0] < 5 and len(row[2]) >= 4]
existing = sh.STRtree(roads)
buildings = []
for tile in read('city/buildings/index.json')['tiles']:
    if tile.get('buildings'):
        with gzip.open(root/'city/buildings'/tile['buildings']) as f:
            buildings.extend(sh.Polygon(b['pts']) for b in json.load(f))
blocks = sh.STRtree(buildings)
land = np.array(Image.open(root/'land.png'))
north = 6371008.8 * math.pi / 180
east = north * math.cos(math.radians(25.62))
classes = {'primary':0,'secondary':1,'tertiary':2,'unclassified':3,'residential':3,'living_street':3,'service':4}

def extract():
    source = osm.FileProcessor(sys.argv[1]).with_locations('sparse_mem_array')
    for way in source.with_filter(osm.filter.EntityFilter(osm.osm.WAY)).with_filter(osm.filter.KeyFilter('highway')):
        if len(way.nodes)<2 or way.tags.get('highway') not in classes:
            continue
        p = way.nodes[0].location
        if not p.valid() or not (25.555<p.lat<25.668 and 85.06<p.lon<85.28):
            continue
        yield way.id, [[round((n.lat-25.62)*north,1),round((n.lon-85.14)*east,1)] for n in way.nodes], dict(way.tags)

def profile(t, cls, length):
    ow = {'yes':1,'1':1,'true':1,'-1':-1}.get(t.get('oneway'),0)
    width = ([8.5,7.5,6.5] if ow else [12,10,8])[cls] if cls<3 else (
        3.4 if cls==4 else 5.9 if length>=180 else 4.8 if length>=50 else 3.6)
    src = 'estimated:class'
    if t.get('lanes','').isdigit() and 1<=int(t['lanes'])<=5:
        width,src = int(t['lanes'])*3.3+(1 if ow else 1.4),'osm:lanes'
    try:
        measured=float(t.get('width','').removesuffix('m'))
        if 2.3<=measured<=[17,13,10,7,5][cls]:
            width,src=measured,'osm:width'
    except ValueError:
        pass
    return [round(min(width,[17,13,10,7,5][cls]),1),src,ow]

def build(ways):
    additions, lines = [], []
    for key,r,t in ways:
        if t.get('highway') not in classes or t.get('access') in ('private','no') or t.get('motor_vehicle')=='no':
            continue
        if any(t.get(k,'no')!='no' for k in ['bridge','tunnel','area']) or t.get('layer','0')!='0':
            continue
        line=sh.LineString(r)
        a,b,c,d=line.bounds
        if line.length<5 or a<-7200 or b<-8050 or c>5300 or d>14000:
            continue
        pts=sh.line_interpolate_point(line,[.1,.33,.5,.66,.9],normalized=True)
        if len(set(existing.query(pts,predicate='dwithin',distance=3.5)[0]))>2:
            continue
        cls=classes[t['highway']]
        spec=profile(t,cls,line.length)
        if len(blocks.query(line,predicate='dwithin',distance=spec[0]/2+.2)):
            continue
        p=sh.get_coordinates(sh.line_interpolate_point(line,np.linspace(0,line.length,math.ceil(line.length/4)+1)))
        if np.isin(land[1949-((p[:,0]+7300)//8).astype(int),((p[:,1]+8100)//8).astype(int)],[1,2]).any():
            continue
        flat=np.diff(np.rint(np.array(r)*10).astype(int),axis=0,prepend=[[0,0]]).flatten().tolist()
        additions.append([cls,0,flat,t.get('name',''),int(key),spec])
        lines.append(line)
    # Only publish components that meet existing asphalt. Preserve true cul-de-sacs.
    index=sh.STRtree(lines)
    keep=set(index.query(roads,predicate='dwithin',distance=2.5)[1])
    queue=list(keep)
    while queue:
        i=queue.pop()
        for j in index.query(lines[i],predicate='dwithin',distance=1.5):
            if j not in keep:
                keep.add(j)
                queue.append(j)
    print(len(keep),'connected additions,',round(sum(lines[i].length for i in keep)/1000,2),'km')
    out={'src':'OpenStreetMap contributors, ODbL 1.0, Geofabrik 2026-12-14','streets':[additions[i] for i in sorted(keep)]}
    (root/'city/patna-streets.json').write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False)+'\n')

if __name__=='__main__':
    build(extract())
