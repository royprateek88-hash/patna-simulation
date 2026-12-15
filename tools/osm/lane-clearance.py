"""After patna-streets.py --survey, clip only conflicting satellite detections.
Argument is the number of pre-existing patna-streets.json ways. Run map-footprints.mjs next.
"""
from collections import Counter
from pathlib import Path
import gzip, hashlib, json, sys
import numpy as np
import shapely as sh

city = Path(__file__).resolve().parents[2]/'assets/osm/city'
root = city/'buildings'
manifest = json.loads((root/'index.json').read_text())
ways = json.loads((city/'patna-streets.json').read_text())['streets'][int(sys.argv[1]):]
reserves = []
for row in ways:
    pts = np.array(row[2]).reshape(-1,2).cumsum(0)/10
    reserves.append(sh.LineString(pts).buffer(row[5][0]/2+.30,quad_segs=4))
tree = sh.STRtree(reserves)
stats = Counter()
changes = []
for tile in manifest['tiles']:
    if not tile.get('buildings'):
        continue
    source = root/tile['buildings']
    rows = json.loads(gzip.decompress(source.read_bytes()))
    updated = []
    changed = False
    for b in rows:
        p = sh.Polygon(b['pts'])
        if not p.exterior.is_ccw:
            stats['clockwise']+=1
        ids = tree.query(p,predicate='intersects')
        if not len(ids):
            updated.append(b)
            continue
        if b.get('osm') or b.get('landmark') or b.get('name') or b.get('hsrc')=='recorded':
            raise ValueError(f'Conflict with protected building in {source}')
        changed = True
        result = p.difference(sh.union_all(tree.geometries[ids]))
        pieces = []
        for part in sh.get_parts(result):
            if part.geom_type!='Polygon' or part.area<16 or part.interiors:
                continue
            outer = sh.orient_polygons(part.simplify(.035))
            pts = np.round(sh.get_coordinates(outer)[:-1],2).tolist()
            if not sh.Polygon(pts).is_valid:
                continue
            item = dict(b,pts=pts,roadClipped=True)
            item.pop('box',None)
            item['spec'] = dict(b['spec'],area=round(outer.area,2))
            pieces.append(item)
        stats['split' if len(pieces)>1 else 'clipped' if pieces else 'removed']+=1
        updated.extend(pieces)
    if changed:
        payload = gzip.compress(json.dumps(updated,separators=(',',':'),ensure_ascii=False).encode(),mtime=0)
        digest = hashlib.sha256(payload).hexdigest()[:12]
        tile['buildings'] = f"city_{tile['x']}_{tile['z']}_{digest}.gz"
        changes.append((source,root/tile['buildings'],payload))
for old,path,payload in changes:
    path.write_bytes(payload)
(root/'index.json').write_text(json.dumps(manifest,separators=(',',':')))
used = {t['buildings'] for t in manifest['tiles']}
for old,path,payload in changes:
    if old.name not in used:
        old.unlink()
print(stats,len(changes))
