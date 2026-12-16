# Main roads the city bake is missing, from current OpenStreetMap data, as assets/osm/city/osm-additions.json.
#   curl Overpass for the way ids below (out body geom) > tools/osm/cache/gaps/ways.json
#   python3 tools/osm/osm-additions.py
#   python3 tools/osm/osm-additions.py --map-extracts kankarbagh.json patna-city.json
# The second command also accepts full OSM map API JSON extracts and retains their
# way IDs, width provenance and named public destinations.
# The source audit (assets/osm/city/source-audit.json) lists the mapped main roads the game does not draw. The ones
# inside the built world are added here, kept apart from extra-streets.json so a rerun of city-streets.mjs keeps them:
#   streets  at-grade ways, as streets.json rows [class, 0, decimetre deltas, name]; a way the game already draws in
#            part gets only its missing runs (one segment of overlap each side, so the asphalt joins)
#   bridges  raised ways (layer >= 1) as bridges.json records, replacing a record of the same id; they share OSM node ids with the existing decks, so the
#            bridge builder chains them on (the Kacchi Dargah-Bidupur bridge's interchange with NH-30), and an end
#            that meets an at-grade road is marked 'ground' so the ramp comes down to it
# Left out on purpose: underpasses (layer < 0, which need the terrain cut), and the two Ganga Path slip ramps by the
# Collectorate (1206596749, 1206596761), which the game already builds as its own slip lanes 10-20 m from where OSM
# draws them.
import collections, json, math, os, sys
from pathlib import Path
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MPD = 6371008.8 * math.pi / 180
EAST = MPD * math.cos(25.62 * math.pi / 180)
city = lambda n: ((n['lat'] - 25.62) * MPD, (n['lon'] - 85.14) * EAST)

AT_GRADE = [97955324, 997613439, 140114626, 997616662, 130683221, 997618420, 140114630, 780605201, 140115441,   # SW township
            207272960, 297119222, 746615437, 1290831749,                                                          # tertiary / secondary
            1537945142, 1323727745]                                                                               # Kacchi Dargah links at grade
RAISED = [1537945146, 1537945140, 1537945141, 1537945143, 1537945144, 1537945145, 1537945147]                               # Kacchi Dargah ramps
CLASS = {'trunk': 0, 'primary': 0, 'secondary': 1, 'tertiary': 2, 'motorway': 1, 'motorway_link': 3, 'trunk_link': 3}

def runs(w):
    """index ranges [a, b] of the way's points to add: the audit's missing segments, one segment of overlap each side"""
    a = audit.get(w['id'])
    n = len(w['geometry'])
    if not a or len(a['m']) != n - 1: return [(0, n - 1)]
    out, i = [], 0
    while i < n - 1:
        if a['m'][i]:
            j = i
            while j < n - 1 and a['m'][j]: j += 1
            out.append((max(0, i - 1), min(n - 1, j + 1)))
            i = j
        else: i += 1
    return out

def row(pts, cls, name):
    flat, x, z = [], 0, 0
    for px, pz in pts:
        X, Z = round(px * 10), round(pz * 10); flat += [X - x, Z - z]; x, z = X, Z
    return [cls, 0, flat, name]

# NH139 through Kankarbagh, the Kumhrar carriageways, and the signed street
# running south from Bhootnath More. These IDs follow the 2026 source audit.
# Read the whole alignment to keep the divided carriageways connected.
OLD_BYPASS_CONNECTORS = {388210924, 388216798, 1216334710, 1216334712}
OLD_BYPASS_NAMES = {'kankarbagh main road', 'kumhrar road'}
BHOOTNATH_CULVERTS = {1303822673: [12074656712, 12074656713], 1303823881: [12074675462, 9192464848]}

def reviewed_corridors(audit):
    streets, bridges = [], []
    for w in sorted(audit.values(), key=lambda w: w['id']):
        name = w['n'].casefold()
        old_bypass = name in OLD_BYPASS_NAMES or w['id'] in OLD_BYPASS_CONNECTORS
        if not old_bypass and name != 'bhootnath road':
            continue
        points = list(zip(w['p'][::2], w['p'][1::2]))
        label = 'Kankarbagh Main Road' if old_bypass else 'Bhootnath Road'
        if w['id'] in BHOOTNATH_CULVERTS:
            # A short culvert connects directly to the road at grade on both sides.
            nodes = BHOOTNATH_CULVERTS[w['id']]
            bridges.append({'id': w['id'], 'n': label, 'k': 'road', 'lanes': int(w['lanes'] or 2),
                            'oneway': False, 'layer': int(w['layer']), 'p': w['p'],
                            'ends': [nodes[0], nodes[-1]], 'nodes': nodes, 'atGrade': ['ground', 'ground']})
        elif not w['br'] and int(w['layer'] or 0) == 0:
            r = row(points, CLASS[w['hw']], label)
            r.append(w['id'])
            streets.append(r)
    return streets, bridges

def merge_extracts(out, files):
    """Restore at-grade ways missing from existing tiles, including local lanes."""
    assets = Path(ROOT) / 'assets/osm'
    def read(path):
        return json.loads((assets / path).read_text())

    elements = {}
    for file in files:
        for item in json.loads(Path(file).read_text())['elements']:
            elements[item['type'], item['id']] = item
    nodes = {i: item for (kind, i), item in elements.items() if kind == 'node'}

    streets = read('streets.json')['s']
    for i, r in read('city/street-replacements.json').items():
        streets[int(i)] = r
    out['streets'] = [r for r in out['streets'] if len(r) < 6]
    streets += read('city/extra-streets.json') + out['streets']

    def unpack(flat):
        x = z = 0
        for dx, dz in zip(flat[::2], flat[1::2]):
            x += dx
            z += dz
            yield x / 10, z / 10

    grid = collections.defaultdict(list)
    cell = 30
    def index(points, cls):
        for a, b in zip(points, points[1:]):
            for x in range(math.floor((min(a[0], b[0]) - 2) / cell), math.floor((max(a[0], b[0]) + 2) / cell) + 1):
                for z in range(math.floor((min(a[1], b[1]) - 2) / cell), math.floor((max(a[1], b[1]) + 2) / cell) + 1):
                    grid[x, z].append((a, b, cls))

    for r in streets:
        if not r[1]:
            index(list(unpack(r[2])), r[0])
    for link in read('road.json')['links']:
        if not link.get('br'):
            index(list(zip(link['p'][::2], link['p'][1::2])), link.get('streetClass') or 0)

    def covered(a, b, cls):
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        if length < .15:
            return True
        n = max(1, math.ceil(length / 7))
        for k in range(n):
            u = (k + .5) / n
            x, z = a[0] + u * dx, a[1] + u * dz
            match = False
            for (ax, az), (bx, bz), category in grid[math.floor(x / cell), math.floor(z / cell)]:
                if (cls == 5) != (category == 5):
                    continue
                X, Z = bx - ax, bz - az
                L = math.hypot(X, Z)
                if L <= .01 or abs(dx * X + dz * Z) < length * L * .88:
                    continue
                t = min(1, max(0, ((x - ax) * X + (z - az) * Z) / L ** 2))
                if math.hypot(x - ax - t * X, z - az - t * Z) < 1.2:
                    match = True
                    break
            if not match:
                return False
        return True

    rank = {**CLASS, 'residential': 3, 'unclassified': 3, 'living_street': 3, 'service': 4,
            'pedestrian': 5, 'footway': 5, 'path': 5}
    defaults = [12, 9, 7, 4.8, 3.4, 1.6]
    known = {r[4] for r in out['streets'] if len(r) > 4}
    added = []
    for (kind, i), w in sorted(elements.items()):
        if kind != 'way' or i in known:
            continue
        t = w.get('tags', {})
        hw = t.get('highway', '')
        cls = rank.get(hw.removesuffix('_link'))
        if cls is None or t.get('area') == 'yes' or t.get('bridge', 'no') != 'no' or t.get('tunnel', 'no') != 'no':
            continue
        if t.get('layer', '0') not in ('0', '') or t.get('footway') == 'crossing':
            continue
        if t.get('access') == 'private' or t.get('service') == 'driveway':
            continue
        ids = w.get('nodes', [])
        if len(ids) < 2 or any(k not in nodes for k in ids):
            continue
        points = [tuple(round(a, 1) for a in city(nodes[k])) for k in ids]
        mask = [not covered(a, b, cls) for a, b in zip(points, points[1:])]
        sense = {'yes': 1, '1': 1, '-1': -1}.get(t.get('oneway'), 1 if t.get('junction') == 'roundabout' else 0)
        try:
            width = float(t.get('width', '').replace(' m', '').split(';')[0])
            if not 1 <= width <= 25:
                raise ValueError()
            basis = 'osm:width'
        except ValueError:
            lanes = t.get('lanes', '').split(';')[0]
            if lanes.isdecimal() and 1 <= int(lanes) <= 8 and cls < 3:
                width, basis = int(lanes) * 3.3 + (1 if sense else 1.4), 'osm:lanes'
            else:
                width, basis = (defaults[cls] if not sense or cls >= 3 else defaults[cls] * .65), 'estimated:width'
        start = 0
        while start < len(mask):
            if not mask[start]:
                start += 1
                continue
            end = start + 1
            while end < len(mask) and mask[end]:
                end += 1
            run = points[start:end + 1]
            if sum(math.dist(a, b) for a, b in zip(run, run[1:])) >= 1.4:
                r = row(run, cls, t.get('name', ''))
                added.append(r + [i, [round(width, 1), basis, sense]])
                index(run, cls)
            start = end

    # Named storefronts and other public destinations supplement the city POIs.
    base = read('poi.json')['pois']
    seen = {(p['n'].casefold(), round(p['x']), round(p['z'])) for p in base}
    pois = []
    for n in nodes.values():
        t = n.get('tags', {})
        name = t.get('name') or t.get('name:en')
        kind = next((key for key in ('shop', 'amenity', 'tourism', 'office') if t.get(key)), None)
        if not name or kind is None:
            continue
        x, z = city(n)
        if (name.casefold(), round(x), round(z)) in seen:
            continue
        pois.append({'n': name, 'k': kind, 'v': t[kind], 'x': round(x, 1), 'z': round(z, 1), 'id': n['id']})

    out['streets'] += added
    out['pois'] = pois
    out['extractSource'] = 'OpenStreetMap contributors, ODbL 1.0 (OSM API, Kankarbagh and Patna City, 2026-12-12)'
    print(len(added), 'additional street runs,', len(pois), 'named destinations')

if '--corridors-only' in sys.argv or '--map-extracts' in sys.argv:
    filename = os.path.join(ROOT, 'assets/osm/city/osm-additions.json')
    out = json.load(open(filename))
    audit = {w['id']: w for w in json.load(open(os.path.join(ROOT, 'assets/osm/city/source-audit.json')))['ways']}
    streets, bridges = reviewed_corridors(audit)
    out['streets'] = [r for r in out['streets'] if len(r) != 5] + streets
    out['bridges'] = [b for b in out['bridges'] if b['id'] not in BHOOTNATH_CULVERTS] + bridges
    if '--map-extracts' in sys.argv:
        merge_extracts(out, sys.argv[sys.argv.index('--map-extracts') + 1:])
    json.dump(out, open(filename, 'w'), separators=(',', ':'))
    print(len(streets), 'reviewed street ways,', len(bridges), 'culverts')
    sys.exit()

ways = {w['id']: w for w in json.load(open(os.path.join(ROOT, 'tools/osm/cache/gaps/ways.json')))['elements'] if w['type'] == 'way'}
audit = {w['id']: w for w in json.load(open(os.path.join(ROOT, 'assets/osm/city/source-audit.json')))['ways']}
existing = {b['id'] for f in ('assets/osm/bridges.json', 'assets/osm/city/bridges.json') for b in json.load(open(os.path.join(ROOT, f)))['bridges']}

streets, bridges, log = [], [], []
at_nodes = set()
for i in AT_GRADE: at_nodes.update(ways[i]['nodes'])
for i in AT_GRADE:
    w = ways[i]; t = w['tags']; cls = CLASS[t['highway']]
    pts = [city(n) for n in w['geometry']]
    for a, b in runs(w):
        streets.append(row(pts[a:b + 1], cls, t.get('name', '')))
        log.append((i, t['highway'], 'street', round(sum(math.dist(pts[k], pts[k + 1]) for k in range(a, b)))))
# at-grade roads the ramps come down to (NH-30 and the township streets already in the game)
for w in ways.values():
    t = w['tags']
    if not t.get('bridge') and not t.get('layer') and w['id'] not in RAISED: at_nodes.update(w['nodes'])
for i in RAISED:
    # a raised way the bake already has is replaced (its record did not know its end meets the ground)
    w = ways[i]; t = w['tags']
    ends = [w['nodes'][0], w['nodes'][-1]]
    p = [round(v, 1) for n in w['geometry'] for v in city(n)]
    bridges.append({'id': i, 'n': t.get('name', ''), 'k': 'road', 'lanes': int(t.get('lanes', 1)), 'oneway': t.get('oneway') == 'yes',
                    'layer': int(t.get('layer', 1)), 'p': p, 'ends': ends, 'nodes': w['nodes'],
                    'atGrade': ['ground' if e in at_nodes else None for e in ends]})
    log.append((i, t['highway'], 'raised', [b for b in bridges[-1]['atGrade']]))
reviewed_streets, reviewed_bridges = reviewed_corridors(audit)
filename = Path(ROOT) / 'assets/osm/city/osm-additions.json'
current = json.loads(filename.read_text()) if filename.exists() else {}
out = {'src': 'OpenStreetMap contributors, ODbL 1.0 (Overpass, fetched 2026-12-10)',
       'streets': streets + reviewed_streets + [r for r in current.get('streets', []) if len(r) >= 6],
       'bridges': bridges + reviewed_bridges}
for key in ('pois', 'extractSource'):
    if key in current:
        out[key] = current[key]
filename.write_text(json.dumps(out, separators=(',', ':')))
for l in log: print(*l)
print(len(streets), 'street runs,', len(bridges), 'raised ways')
