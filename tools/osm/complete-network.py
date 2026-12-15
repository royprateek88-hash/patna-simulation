"""Extend the published road network from an Eastern Zone PBF.
python tools/osm/complete-network.py eastern.osm.pbf --survey --network
"""
import runpy
from pathlib import Path
import json
import sys

import numpy as np
import osmium as osm
import shapely as sh

if not {'--survey','--network'}.issubset(sys.argv):
    raise SystemExit('Use --survey --network to retain existing road indices')
base = runpy.run_path(str(Path(__file__).with_name('patna-streets.py')))
root, read, classes, profile = (base[k] for k in ('root','read','classes','profile'))
existing, roads, known, land = (base[k] for k in ('existing','roads','known','land'))
protected = sh.STRtree(base['blocks'].geometries[np.asarray(base['protected'])])
bounds = sh.box(-7200,-8050,5300,14000)
north, east = base['north'], base['east']


def source():
    data = osm.FileProcessor(sys.argv[1]).with_locations('sparse_mem_array')
    for w in data.with_filter(osm.filter.EntityFilter(osm.osm.WAY)).with_filter(osm.filter.KeyFilter('highway')):
        if w.id in known or w.tags.get('highway') not in classes or len(w.nodes)<2:
            continue
        p = w.nodes[0].location
        if not p.valid() or not (25.50 < p.lat < 25.72 and 85.0 < p.lon < 85.34):
            continue
        tags = dict(w.tags)
        if any(tags.get(k) in ('no','private') for k in ('access','motor_vehicle','motorcar')):
            continue
        if any(tags.get(k,'no')!='no' for k in ('area','tunnel')):
            continue
        if not all(n.location.valid() for n in w.nodes):
            continue
        pts = [(round((n.lat-25.62)*north,1), round((n.lon-85.14)*east,1)) for n in w.nodes]
        yield w.id, sh.LineString(pts), tags, [n.ref for n in w.nodes]


def usable(line):
    # Exclude runs already drawn by the corridor, bridge or street renderer.
    n = max(3, int(np.ceil(line.length / 5)))
    samples = sh.line_interpolate_point(line, (np.arange(n)+.5)/n, normalized=True)
    match = existing.query(samples,predicate='dwithin',distance=2.5)[0]
    if len(np.unique(match)) >= .65*n:
        return False
    x,z = sh.get_coordinates(samples).T
    water = np.isin(land[1949-((x+7300)//8).astype(int),((z+8100)//8).astype(int)],[1,2])
    return not water.any() or (x.max() < -3500 and z.max() < 5000 and water.sum()*5 <= 20)


lines, entries, crossings = [], [], []
for key, geom, tags, nodes in source():
    cls = classes[tags['highway']]
    if '--far-bank' in sys.argv and geom.bounds[0] < 500:
        continue
    if tags.get('bridge','no')!='no':
        # Keep short, isolated spans distinct from their two surface approaches.
        if (tags.get('bridge')=='yes' and tags.get('layer','1')=='1' and 4<=geom.length<=40
                and bounds.contains(geom) and geom.bounds[2]<-3500 and geom.bounds[3]<5000):
            crossings.append((key,geom,tags,nodes))
        continue
    if tags.get('layer','0')!='0':
        continue
    for line in sh.get_parts(geom if bounds.covers(geom) else geom.intersection(bounds)):
        if line.geom_type!='LineString' or line.length<3 or not usable(line):
            continue
        line = sh.remove_repeated_points(sh.LineString(np.round(sh.get_coordinates(line),1)))
        spec = profile(tags,cls,line.length)
        near = protected.query(line,predicate='dwithin',distance=spec[0]/2+.35)
        if len(near):
            gap = min(sh.distance(line,protected.geometries[near]))
            width = np.floor((2*gap-.7)*10)/10
            if width < (3 if cls>=3 else 5) or spec[1]=='osm:width':
                continue
            spec[:2] = [float(width),'estimated:clearance']
        flat = np.diff(np.rint(sh.get_coordinates(line)*10).astype(int),axis=0,prepend=[[0,0]])
        entries.append([cls,0,flat.ravel().tolist(),tags.get('name',''),key,spec])
        lines.append(line)

# Only use a bridge where both ends touch actual surface streets. A second
# bridge meeting an end is a separate case that needs a ramp survey.
surface = sh.STRtree(roads+lines)
decks = []
for key, line, tags, nodes in crossings:
    if any(not len(surface.query(sh.Point(pt),predicate='dwithin',distance=.35))
           for pt in (line.coords[0],line.coords[-1])):
        continue
    if len(existing.query(line.interpolate(.5,normalized=True),predicate='dwithin',distance=1.5)):
        continue
    lanes = int(tags['lanes']) if tags.get('lanes','').isdigit() else 1
    if len(base['blocks'].query(line,predicate='dwithin',distance=lanes*1.75+.5)):
        continue
    decks.append(dict(id=key,n=tags.get('name',''),k='road',lanes=lanes,oneway=tags.get('oneway')=='yes',
                      layer=1,p=sh.get_coordinates(line).ravel().tolist(),ends=[nodes[0],nodes[-1]],
                      nodes=nodes,atGrade=['ground','ground']))
    lines.append(line)

index = sh.STRtree(lines)
keep = set(index.query(roads,predicate='dwithin',distance=1.5)[1])
if '--far-bank' in sys.argv:
    # Villages on the opposite bank have their own road networks. Keep
    # connected groups without inventing a crossing over the river.
    seen = set(keep)
    for start in range(len(entries)):
        if start in seen:
            continue
        group = {start}
        stack = [start]
        while stack:
            i = stack.pop()
            for j in index.query(lines[i],predicate='dwithin',distance=1.5):
                if j not in group:
                    group.add(j)
                    stack.append(j)
        seen.update(group)
        if len(group)>=2 and sum(lines[i].length for i in group)>=150:
            keep.update(group)
queue = list(keep)
while queue:
    i = queue.pop()
    for j in index.query(lines[i],predicate='dwithin',distance=1.5):
        if j not in keep:
            keep.add(j)
            queue.append(j)
new = [r for i,r in enumerate(entries) if i in keep]
bridges = [r for i,r in enumerate(decks,len(entries)) if i in keep]
print(len(new), 'segments', sum(lines[i].length for i in keep if i<len(entries))/1000, 'km')
print('Bridges', [r['id'] for r in bridges])
for name, field, extra in [('patna-streets','streets',new),('osm-additions','bridges',bridges)]:
    path = root/'city'/(name+'.json')
    obj = json.loads(path.read_text())
    obj[field].extend(extra)
    path.write_text(json.dumps(obj,separators=(',',':'),ensure_ascii=False)+'\n')
