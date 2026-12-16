"""Extract named public destinations and localities from the same OSM PBF as patna-streets.py."""
import itertools, json, math, sys
from pathlib import Path
import osmium as osm
from shapely.geometry import Polygon, LineString

root = Path(__file__).resolve().parents[2] / 'assets/osm'
base = json.loads((root/'poi.json').read_text())
existing = base['pois'] + base['places'] + json.loads((root/'city/osm-additions.json').read_text())['pois']
out = {'places': [], 'pois': []}
types = {
    'place': 'suburb neighbourhood quarter locality town',
    'amenity': 'college school university hospital clinic pharmacy bank market marketplace bus_station restaurant cafe fast_food cinema police library theatre place_of_worship fuel',
    'tourism': 'museum hotel attraction gallery',
    'shop': 'books mobile_phone furniture electronics supermarket clothes bakery convenience mall department_store travel_agency',
}
north = math.pi * 6371008.8 / 180
east = north * math.cos(math.radians(25.62))

def point(p):
    return round((p.lat-25.62)*north, 1), round((p.lon-85.14)*east, 1)

for obj in osm.FileProcessor(sys.argv[1]).with_locations('sparse_mem_array').with_filter(osm.filter.KeyFilter(*types)):
    if obj.is_relation() or 'name' not in obj.tags:
        continue
    key = next((k for k,v in types.items() if obj.tags.get(k) in v.split()), None)
    if not key or obj.tags.get('access') == 'private':
        continue
    if obj.is_way() and (len(obj.nodes)<4 or not obj.is_closed()):
        continue
    p = obj.location if obj.is_node() else obj.nodes[0].location
    if not p.valid() or not (25.555<p.lat<25.668 and 85.06<p.lon<85.28):
        continue
    x,z = point(p)
    if obj.is_way():
        centre = Polygon([point(n.location) for n in obj.nodes]).representative_point()
        x,z = round(centre.x,1),round(centre.y,1)
    name = obj.tags.get('name:en',obj.tags['name']).strip()
    place = key == 'place'
    if place and obj.id in {1258339551,1258340752}:  # private homes tagged as neighbourhoods
        continue
    if not name or len(name)>70 or any(a['n'].casefold()==name.casefold() and
            math.hypot(x-a['x'],z-a['z']) < (900 if place else 75) for a in existing):
        continue
    row = dict(n=name,x=x,z=z,k=key,v=obj.tags[key],osm=obj.id if obj.is_node() else -obj.id)
    if place:
        row['k'] = row.pop('v')
    out['places' if place else 'pois'].append(row)
    existing.append(row)
# Names for districts without place nodes. Anchor to the halfway point of
# their longest named local street, not a surveyed administrative boundary.
anchors = {
    'AG Colony Market Road':'AG Colony', 'Magistrate Colony Path - 3':'Magistrate Colony',
    'Tejaswee Nagar Road':'Tejaswee Nagar', 'Ramnagari Road':'Ramnagari',
    'Hanuman Nagar Main Road':'Hanuman Nagar',
    'Rajbanshi Nagar Road':'Rajbanshi Nagar', 'Bhagwat Nagar Main Road':'Bhagwat Nagar',
    'Nehru Nagar':'Nehru Nagar',
    'Priyadarshi Nagar':'Priyadarshi Nagar', 'Progressive Colony Road':'Progressive Colony',
    'Surya Vihar Colony':'Surya Vihar Colony', 'Bihar Text Book Colony':'Bihar Text Book Colony',
}
rows = json.loads((root/'streets.json').read_text())['s']
for i,row in json.loads((root/'city/street-replacements.json').read_text()).items():
    rows[int(i)] = row
rows += json.loads((root/'city/extra-streets.json').read_text())
for f in ('patna-streets','osm-additions'):
    rows += json.loads((root/f'city/{f}.json').read_text())['streets']
for road,label in anchors.items():
    lines = []
    for row in rows:
        if row[1] or len(row)<4 or (row[3] or '').casefold()!=road.casefold():
            continue
        coords = [itertools.accumulate(row[2][i::2]) for i in (0,1)]
        lines.append(LineString([(x/10,z/10) for x,z in zip(*coords)]))
    if lines:
        mid = max(lines,key=lambda line:line.length).interpolate(.5,normalized=True)
        out['places'].append(dict(n=label,k='neighbourhood',x=round(mid.x,1),z=round(mid.y,1),street=road))
# Use a named public destination where street names span different districts.
for poi,label in {
    'Patliputra Colony Main Field':'Patliputra Colony', 'Kurji Market':'Kurji',
    'Bankipur Post Office':'Bankipur', 'Kankarbagh police station':'Kankarbagh',
    'Patrakar Nagar police station':'Patrakar Nagar', 'Police Station,Beur':'Beur',
    'agam kuaa thana':'Agam Kuan', 'hanuman mandir,mithapur':'Mithapur',
}.items():
    ref = next(p for p in existing if p['n']==poi)
    out['places'].append(dict(n=label,k='neighbourhood',x=ref['x'],z=ref['z'],anchor=poi))
(root/'city/localities.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',',':')))
print(len(out['pois']), [p['n'] for p in out['places']])
