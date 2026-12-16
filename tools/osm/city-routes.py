"""Bake directed reference routes from OSM API 0.6 map.json extracts.
Usage: python3 tools/osm/city-routes.py EXTRACT_DIRECTORY OUTPUT.json
Coordinates remain OSM node IDs until after routing; crossings without a common
node cannot connect. Foot routes start on a walkable approach near the river.
"""
import collections
import heapq
import json
import math
import pathlib
import sys

nodes, ways, relations = {}, {}, {}
for path in sorted(pathlib.Path(sys.argv[1]).glob('*.json')):
    for e in json.loads(path.read_text())['elements']:
        {'node': nodes, 'way': ways, 'relation': relations}[e['type']][e['id']] = e

K = 6371008.8 * math.pi / 180
def point(n):
    p = nodes[n]
    return ((p['lat']-25.62)*K, (p['lon']-85.14)*K*math.cos(math.radians(25.62)))

excluded_drive_ways = set()
restrictions = collections.defaultdict(list)
for rel in relations.values():
    tags = rel.get('tags', {})
    if tags.get('type') != 'restriction' or set(tags.get('except','').split(';')) & {'motorcar','motor_vehicle','vehicle'}:
        continue
    members = {m['role']: m for m in rel['members']}
    if not all(k in members for k in ('via','from','to')): continue
    rule = next((tags[k] for k in ('restriction:motorcar','restriction:motor_vehicle','restriction') if k in tags),None)
    if not rule: continue
    if members['via']['type'] != 'node':
        excluded_drive_ways.update(m['ref'] for m in rel['members'] if m['role']=='via')
        continue
    restrictions[members['via']['ref'], members['from']['ref']].append((rule,members['to']['ref']))

def graph(mode):
    edges = collections.defaultdict(list)
    for wid,w in ways.items():
        if mode=='drive' and wid in excluded_drive_ways: continue
        t = w.get('tags', {})
        h = t.get('highway')
        if h not in ('motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','residential','service','unclassified','living_street','footway','pedestrian','steps','path'):
            continue
        if mode=='drive' and h in ('path','footway','pedestrian','steps'):
            continue
        if mode=='walk' and (t.get('bridge','no')!='no' or t.get('tunnel','no')!='no') and h not in ('footway','pedestrian','steps','path','residential','living_street'):
            if t.get('foot') not in ('yes','designated') and t.get('sidewalk') not in ('left','right','both','yes'): continue
        if mode=='walk' and h.startswith(('motorway','trunk')) and t.get('foot')!='yes':
            continue
        access=t.get('foot' if mode=='walk' else 'motorcar',t.get('access','yes') if mode=='walk' else t.get('motor_vehicle',t.get('vehicle',t.get('access','yes'))))
        if access not in ('yes','designated','permissive','official'): continue
        keys = ('foot','access') if mode=='walk' else ('motorcar','motor_vehicle','vehicle','access')
        if any(k+':conditional' in t for k in keys): continue
        direction=t.get('oneway:foot','no') if mode=='walk' else t.get('oneway:motorcar',t.get('oneway:motor_vehicle',t.get('oneway','yes' if h=='motorway' or t.get('junction')=='roundabout' else 'no')))
        for a,b in zip(w['nodes'],w['nodes'][1:]):
            if a not in nodes or b not in nodes: continue
            def blocked(n):
                tags=nodes[n].get('tags',{})
                access=next((tags[k] for k in keys if k in tags),None)
                if access is not None: return access not in ('yes','designated','permissive','official')
                barrier=tags.get('barrier')
                if mode=='drive': return barrier in ('bollard','block','cycle_barrier','stile','gate','lift_gate','fence','wall')
                return barrier in ('wall','fence','block')
            if blocked(a) or blocked(b): continue
            length=math.dist(point(a),point(b))
            if direction!='-1': edges[a].append((b,wid,length))
            if direction not in ('yes','1','true'): edges[b].append((a,wid,length))
    return edges

def route(edges,src,dst,mode):
    heap=[(0,src,0,0)]
    prev={(src,0,0):None}
    costs={(src,0,0):0}
    while heap:
        cost,n,way,prior=heapq.heappop(heap)
        state=n,way,prior
        if cost!=costs[state]:continue
        if n==dst:break
        for nxt,w,length in edges[n]:
            if mode=='drive' and any((typ=='no_u_turn' and w==to and (way!=w or nxt==prior)) or
                (typ.startswith('no_') and typ!='no_u_turn' and w==to) or
                (typ.startswith('only_') and w!=to) for typ,to in restrictions.get((n,way),())):continue
            highway=ways[w]['tags']['highway']
            if mode=='walk':
                # Prefer footways and quieter side streets over busy arterials.
                weight={'footway':.8,'pedestrian':.8,'primary':2,'secondary':1.8,'tertiary':1.3}.get(highway,1)
                step=length*weight
            else:
                # Cost in seconds. Include the time to negotiate a turning
                # movement so a sharp reversal is not priced as a through lane.
                speed={'motorway':18,'trunk':13,'primary':11,'secondary':9,'service':4}.get(highway,7)
                step=length/speed
                if prior and w!=way:
                    px,pz=point(prior);x,z=point(n);nx,nz=point(nxt)
                    turn=abs(math.atan2((x-px)*(nz-z)-(z-pz)*(nx-x),(x-px)*(nx-x)+(z-pz)*(nz-z)))
                    step+=turn*3
            k=nxt,w,n
            if cost+step>=costs.get(k,math.inf):continue
            costs[k]=cost+step;prev[k]=state;heapq.heappush(heap,(cost+step,*k))
    else:raise RuntimeError('Disconnected route')
    chain=[]
    while state:
        chain.append([state[0],state[1]]);state=prev[state]
    return chain[::-1]

result={'attribution':'© OpenStreetMap contributors, ODbL 1.0','routes':{},'nodes':{},'ways':{}}
for mode in ('drive','walk'):
    edges=graph(mode)
    def nearest(lat,lon,eligible):
        return min((n for n in edges if eligible(n)),key=lambda n:(nodes[n]['lat']-lat)**2+((nodes[n]['lon']-lon)*.902)**2)
    start=nearest(25.648,85.092,lambda n:any(('Ganga Path' in ways[w]['tags'].get('name','') if mode=='drive' else ways[w]['tags'].get('highway') in ('footway','pedestrian','residential')) for _,w,_ in edges[n]))
    if mode=='drive':
        # Match the playable eastbound shoulder at chainage 640 m to the next
        # directed OSM vertex on that carriageway.
        road=json.loads(pathlib.Path('assets/osm/road.json').read_text())['eb']
        i=round(640*len(road['x'])/road['len'])
        x,z=road['x'][i],road['z'][i]
        def eastbound(n):
            a,b=point(n)
            return b>=z and any(point(k)[1]>b and ways[w]['tags'].get('highway')=='motorway'
                and 'Ganga Path' in ways[w]['tags'].get('name','') for k,w,_ in edges[n])
        start=min((n for n in edges if eastbound(n)),key=lambda n:math.dist((x,z),point(n)))
    end=nearest(25.6037,85.137,lambda n:True)
    for name,a,b in [('out',start,end),('back',end,start)]:
        path=route(edges,a,b,mode)
        result['routes'][mode+'-'+name]=path
        for n,w in path:
            result['nodes'][n]=[round(v,3) for v in point(n)]
            if w:result['ways'][w]=ways[w]['tags']
        print(mode,name,len(path),round(sum(math.dist(point(a[0]),point(b[0])) for a,b in zip(path,path[1:]))),'m')
pathlib.Path(sys.argv[2]).write_text(json.dumps(result,separators=(',',':')))
