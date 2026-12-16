// Extend the existing Marine Drive street bake with mapped streets in the
// extracts used for routing. Endpoints survive the original simplification.
import fs from 'node:fs';
import path from 'node:path';
import {cityFrame} from '../../src/locations/geography.js';
const dir=process.argv[2];
const base='assets/osm', target=base+'/city';
const map=JSON.parse(fs.readFileSync(base+'/streets.json')), ways=new Map(), nodes=new Map();
for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.json'))){
  for(const e of JSON.parse(fs.readFileSync(path.join(dir,file))).elements){
    if(e.type==='node')nodes.set(e.id,e);
    if(e.type==='way' && e.tags?.highway)ways.set(e.id,e);
  }
}
function endpoints(a,b){return [a.join(','),b.join(',')].sort().join('/')}
const original=new Map();
for(const [i,[,br,flat]] of map.s.entries()){
  if(br)continue;
  let x=0,z=0;
  for(let j=0;j<flat.length;j+=2){x+=flat[j];z+=flat[j+1]}
  const key=endpoints(flat.slice(0,2),[x,z]);
  if(!original.has(key))original.set(key,[]);
  original.get(key).push(i);
}
const replaced={}, used=new Set();
const classes={trunk:0,primary:0,secondary:1,tertiary:2,residential:3,unclassified:3,living_street:3,service:4,pedestrian:5,footway:5,path:5};
const extra=[];
for(const w of ways.values()){
  const t=w.tags,c=classes[t.highway.replace(/_link$/,'')];
  if(c===undefined || t.area==='yes' || t.bridge && t.bridge!=='no' || t.tunnel && t.tunnel!=='no' || Number(t.layer)>0 || /Ganga Path|Marine Drive/i.test(t.name||''))continue;
  const pts=w.nodes.map(id=>{
    const n=nodes.get(id);if(!n)return null;
    const p=cityFrame.project(n.lat,n.lon);return [Math.round(p.x*10),Math.round(p.z*10)];
  });
  if(pts.length<2 || pts.some(p=>!p))continue;
  const k=endpoints(pts[0],pts.at(-1));
  const flat=[];let x=0,z=0;
  for(const [a,b] of pts){flat.push(a-x,b-z);x=a;z=b}
  const row=[c,0,flat,t.name||''];
  const owners=original.get(k)||[];
  const index=owners.find(i=>!used.has(i) && map.s[i][0]===c);
  if(index===undefined){extra.push(row);continue}
  used.add(index);
  // Straight chords in the legacy generalisation can cut across roundabout
  // islands. Retain the existing record's ownership and restore its OSM shape.
  if(flat.length>map.s[index][2].length)replaced[index]=row;
}
fs.mkdirSync(target,{recursive:true});
fs.writeFileSync(target+'/extra-streets.json',JSON.stringify(extra));
fs.writeFileSync(target+'/street-replacements.json',JSON.stringify(replaced));
console.log(extra.length,'additional ways;',Object.keys(replaced).length,'restored centrelines');

// A bridge has a single geometry and collision owner. Retain original bridge
// records, restore missing mapped spans and leave station-owned spans local.
const station=JSON.parse(fs.readFileSync('assets/locations/patna-junction/map.json'));
const stationIds=new Set(station.streetIds.filter((id,i)=>station.streets[i][1]));
const existing=new Set(JSON.parse(fs.readFileSync(base+'/bridges.json')).bridges.map(b=>b.id));
const links=new Set(JSON.parse(fs.readFileSync(base+'/road.json')).links.map(l=>l.id));
const bridges=[];
const elevatedFootNodes=new Set();
for(const way of ways.values()){
  if(way.tags.bridge && way.tags.bridge!=='no' && /^(footway|pedestrian|path)$/.test(way.tags.highway)){
    for(const n of way.nodes)elevatedFootNodes.add(n);
  }
}
const stairEnds=new Set([...ways.values()].filter(w=>w.tags.highway==='steps').flatMap(w=>[w.nodes[0],w.nodes.at(-1)]));
for(const w of ways.values()){
  const t=w.tags;
  if(!t.bridge || t.bridge==='no' || stationIds.has(w.id) || existing.has(w.id) || links.has(w.id))continue;
  if((classes[t.highway.replace(/_link$/,'')]===undefined && t.highway!=='steps') || w.nodes.some(id=>!nodes.has(id)))continue;
  const p=w.nodes.flatMap(id=>{
    const n=nodes.get(id),v=cityFrame.project(n.lat,n.lon);
    return [Math.round(v.x*10)/10,Math.round(v.z*10)/10];
  });
  const foot=/^(footway|pedestrian|path|steps)$/.test(t.highway);
  const ends=[w.nodes[0],w.nodes.at(-1)];
  const footProfile=foot?{
    foot:t.highway, width:parseFloat(t.width)||2.4,
    // OSM gives us the landings and flights. Without surveyed elevations,
    // use the local flyover clearance only on landings connected to a stair.
    raised:ends.map(n=>elevatedFootNodes.has(n) && stairEnds.has(n))
  }:{};
  bridges.push({...footProfile,id:w.id,n:t.name||'',k:'road',lanes:parseInt(t.lanes)||2,oneway:t.oneway==='yes',
    layer:Number(t.layer)||1,p,ends:[w.nodes[0],w.nodes.at(-1)],nodes:w.nodes,atGrade:['ground','ground']});
}
fs.writeFileSync(target+'/bridges.json',JSON.stringify({bridges,stationIds:[...stationIds].filter(id=>existing.has(id))}));
