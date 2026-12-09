// Use the station's own filtered footprints (including authored landmark and
// rail exclusions) inside its surveyed extent. Retain corridor records outside.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {launch,openPage,ROOT} from '../headless.mjs';
import {cityTransform} from '../../src/locations/patna-junction/geo.js';
import {bakeClusters} from './district-clusters.mjs';

const base=path.join(ROOT,'assets/osm/chunks'),out=path.join(ROOT,'assets/osm/city/buildings');
const read=name=>JSON.parse(fs.readFileSync(path.join(base,name)));
const original=read('index.json');
const frame=JSON.parse(fs.readFileSync(path.join(ROOT,'assets/locations/patna-junction/map.json'))).meta.frame;
const unpack=name=>JSON.parse(gunzipSync(fs.readFileSync(path.join(base,name))));
fs.mkdirSync(out,{recursive:true});
function pack(stem,bytes){
  const bin=gzipSync(bytes,{level:9});
  const name=stem+'_'+createHash('sha256').update(bin).digest('hex').slice(0,12)+'.gz';
  fs.writeFileSync(path.join(out,name),bin);
  return name;
}
const inside=(x,z)=>{
  const p=cityTransform.fromCity(x,z);
  return p.x>=frame[0] && p.z>=frame[1] && p.x<=frame[2] && p.z<=frame[3];
};
function center(pts){
  return pts.reduce(([x,z],[a,b])=>[x+a/pts.length,z+b/pts.length],[0,0]);
}
const {browser,context}=await launch();
try{
  const {page}=await openPage(context,'?legacyLocations&capture&loc=patna-junction&q=low&bakeCity');
  await page.waitForFunction(()=>window.__game?.world.bakeCity,null,{timeout:120000});
  const station=await page.evaluate(()=>({rows:__game.world.allB,info:__game.world.bakeCity}));
  const groups=new Map(),ids=new Set();
  for(const row of station.rows){
    const [a,b]=center(row.pts),c=cityTransform.toCity(a,b);
    if(!inside(c.x,c.z))continue;
    delete row.rec;delete row.bb;
    row.pts=row.pts.map(([a,b])=>{const p=cityTransform.toCity(a,b);return [p.x,p.z]});
    const key=Math.floor(c.x/original.size)+':'+Math.floor(c.z/original.size);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const manifest={tiles:[]},overview=[];
  for(const t of original.tiles){
    const key=t.x+':'+t.z,added=groups.get(key)||[];
    const rows=t.buildings?unpack(t.buildings):[];
    const owned=rows.filter(row=>!inside(...center(row.pts)));
    if(owned.length!==rows.length || added.length){groups.set(key,owned.concat(added));ids.add(t.x<<16|t.z&65535)}
  }
  const oldBounds=gunzipSync(fs.readFileSync(path.join(base,original.overview)));
  for(let i=0;i<oldBounds.length;i+=24)if(!ids.has(oldBounds.readInt32LE(i+20)))overview.push(oldBounds.subarray(i,i+24));
  for(const [key,rows] of groups){
    const [x,z]=key.split(':').map(Number);
    const buildings=rows.length?pack('city_'+x+'_'+z,JSON.stringify(rows)):null;
    manifest.tiles.push({x,z,buildings});
    for(const row of rows){
      const xs=row.pts.map(p=>p[0]),zs=row.pts.map(p=>p[1]);
      const v=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs),row.h].map(n=>Math.round(n*10));
      overview.push(Buffer.from(Int32Array.from([...v,x<<16|z&65535]).buffer));
    }
  }
  const bounds=Buffer.concat(overview);
  manifest.overview=pack('overview',bounds);
  const info=unpack(original.city);
  const project=o=>({...o,...cityTransform.toCity(o.x,o.z)});
  info.signs=info.signs.filter(s=>!inside(s.x,s.z)).concat(station.info.signs.map(project));
  info.tanks=info.tanks.filter(([x,y,z])=>!inside(x,z)).concat(station.info.tanks.map(([x,y,z])=>{const p=cityTransform.toCity(x,z);return [p.x,y,p.z]}));
  manifest.city=pack('city',JSON.stringify(info));
  bakeClusters(manifest,bounds,out);
  console.log(station.rows.length,'station buildings;',manifest.tiles.length,'replaced districts');
}finally{await browser.close()}
