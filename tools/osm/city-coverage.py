"""Run with eastern-zone-261214.osm.pbf. Requires osmium, Shapely 2 and NumPy.
Outputs overlapping neighbourhood samples and a separate full extraction box.
"""
import csv
import gzip
import json
import math
from pathlib import Path
import sys

import numpy as np
import osmium as osm
import shapely as sh

root = Path(__file__).resolve().parents[2] / 'assets/osm'
north = 6371008.8 * math.pi / 180
east = north * math.cos(math.radians(25.62))
bounds = sh.box(-.065*north, -.08*east, .048*north, .14*east)


def read(name):
    return json.loads((root/name).read_text())


def game():
    rows = read('streets.json')['s']
    for i, row in read('city/street-replacements.json').items():
        rows[int(i)] = row
    rows += read('city/extra-streets.json')
    for name in ('osm-additions', 'patna-streets'):
        rows += read(f'city/{name}.json')['streets']
    roads = [sh.LineString(np.array(r[2]).reshape(-1, 2).cumsum(0)/10)
             for r in rows if r[0] < 5 and len(r[2]) >= 4]
    jp = read('road.json')
    for key in ('eb', 'wb'):
        roads.append(sh.LineString(list(zip(jp[key]['x'], jp[key]['z']))))
    bridges = read('city/bridges.json')
    extra = read('city/osm-additions.json')['bridges']
    replaced = set(bridges['stationIds']) | {r['id'] for r in extra}
    base = [r for r in read('bridges.json')['bridges'] if r.get('id') not in replaced]
    for r in jp['links'] + base + bridges['bridges'] + extra:
        if r.get('k', 'road') == 'road' and len(r['p']) >= 4:
            roads.append(sh.LineString(np.array(r['p']).reshape(-1, 2)))
    buildings, heights = [], []
    for tile in read('city/buildings/index.json')['tiles']:
        if tile.get('buildings'):
            with gzip.open(root/'city/buildings'/tile['buildings']) as f:
                for b in json.load(f):
                    buildings.append(sh.Polygon(b['pts']))
                    heights.append(b.get('hsrc', 'unknown'))
    return sh.STRtree(roads), sh.STRtree(buildings), np.array(heights)


def reference(path):
    classes = set('motorway trunk primary secondary tertiary unclassified residential living_street service'.split())
    classes.update([k+'_link' for k in ('motorway','trunk','primary','secondary','tertiary')])
    roads, buildings = [], []
    source = osm.FileProcessor(path).with_locations('sparse_mem_array')
    for w in source.with_filter(osm.filter.EntityFilter(osm.osm.WAY)).with_filter(osm.filter.KeyFilter('building','highway')):
        if len(w.nodes) < 2:
            continue
        start = w.nodes[0].location
        if not start.valid() or not (25.50 < start.lat < 25.72 and 85.0 < start.lon < 85.34):
            continue
        pts = [((p.lat-25.62)*north, (p.lon-85.14)*east) for p in w.nodes if p.location.valid()]
        if len(pts) != len(w.nodes):
            continue
        if w.tags.get('building') not in (None, 'no') and w.is_closed() and len(pts) >= 4:
            buildings.append(sh.Polygon(pts))
        if (w.tags.get('highway') in classes and w.tags.get('area') != 'yes'
                and w.tags.get('access') not in ('private','no')
                and w.tags.get('motor_vehicle') not in ('private','no')):
            roads.append(sh.LineString(pts))
    return roads, sh.point_on_surface(buildings)


def matches(tree, points, tolerance):
    result = np.zeros(len(points), dtype=bool)
    result[tree.query(points, predicate='dwithin', distance=tolerance)[0]] = True
    return result


def run(path):
    roads, centers = reference(path)
    lines, footprints, heights = game()
    # Equal-length bins per way. A short lane still contributes its full length.
    lengths = sh.length(roads)
    n = np.maximum(1, np.ceil(lengths/10).astype(int))
    weights = np.repeat(lengths/n, n)
    offset = np.arange(len(weights)) - np.repeat(n.cumsum()-n, n)
    points = sh.line_interpolate_point(np.repeat(roads, n), (offset+.5)*weights)
    near = matches(lines, points, 4)
    covered = matches(footprints, centers, 2)
    game_points = sh.point_on_surface(footprints.geometries)
    anchors = {p['n']:(p['x'], p['z']) for p in read('poi.json')['places']+read('city/localities.json')['places']}
    anchors.update({'Gandhi Maidan':(-299.7,507.8), 'Patna Junction':(-.017*north,-.003*east),
                    'Kacchi Dargah access':(-5501.5,12519.4)})
    out = csv.writer(sys.stdout, lineterminator='\n')
    headers = ['area','x_m','z_m','OSM_motor_km','within_4m_km','outside_4m_km',
                  'OSM_buildings','within_2m','outside_2m','game_footprints','recorded_height','gob25_height','other_height']
    out.writerow(headers)
    for name, xy in [('Full box', None), *sorted(anchors.items())]:
        def mask(pts):
            inside = sh.intersects(bounds, pts)
            return inside if xy is None else inside & sh.dwithin(pts, sh.Point(xy), 750)
        r, b, g = map(mask, (points, centers, game_points))
        h = heights[g]
        out.writerow([name, *(xy or ('','')), *[round(weights[m].sum()/1000, 3) for m in (r,r & near,r & ~near)],
                      b.sum(), (b & covered).sum(), (b & ~covered).sum(), g.sum(),
                      (h=='recorded').sum(), (h=='gob25').sum(), (~np.isin(h,['recorded','gob25'])).sum()])


    if len(sys.argv) > 2:
        # Non-overlapping bins reveal gaps away from named neighbourhoods.
        def buckets(pts):
            result = {}
            coords = np.floor(sh.get_coordinates(pts)/500).astype(int)
            for i in np.flatnonzero(sh.intersects(bounds, pts)):
                result.setdefault(tuple(coords[i]), []).append(i)
            return result

        rs, bs, gs = map(buckets, (points, centers, game_points))
        with open(sys.argv[2], 'w', newline='') as stream:
            tile_out = csv.writer(stream, lineterminator='\n')
            tile_out.writerow(['tile', *headers[1:]])
            for x,z in sorted(rs.keys() | bs.keys() | gs.keys()):
                r,b,g = (m.get((x,z), []) for m in (rs,bs,gs))
                w = weights[r]
                h = heights[g]
                tile_out.writerow([f'{x}:{z}', x*500+250, z*500+250,
                                   *[round(v/1000, 3) for v in (w.sum(), w[near[r]].sum(), w[~near[r]].sum())],
                                   len(b), covered[b].sum(), (~covered[b]).sum(), len(g),
                                   (h=='recorded').sum(), (h=='gob25').sum(), (~np.isin(h,['recorded','gob25'])).sum()])


if __name__ == '__main__':
    run(sys.argv[1])
