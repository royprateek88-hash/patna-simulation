// Audit or export the undirected centreline coverage of both OSM bakes.
// Snap independently rounded copies of the same vertex across bakes only.
// Grade changes and turn restrictions require original OSM way/node IDs before
// this graph can be used for vehicle routing.
import fs from 'node:fs';
import {cityTransform} from '../../src/locations/patna-junction/geo.js';
const read = file => JSON.parse(fs.readFileSync(new URL('../../assets/'+file,import.meta.url)));
const marine=read('osm/streets.json'), station=read('locations/patna-junction/map.json');
const points=[], buckets=new Map(), edges=new Set(), links=[];
let shared=0, reused=0;
function append(rows, junction){
  const local=new Map();
  for(const [cls, bridge, path] of rows){
    let x=0,z=0,prev;
    for(let i=0;i<path.length;i+=2){
      x+=path[i];z+=path[i+1];
      const key=x+','+z;
      let id=local.get(key);
      if(id===undefined){
        const p=junction?cityTransform.toCity(x/10,z/10):{x:x/10,z:z/10};
        const a=Math.floor(p.x), b=Math.floor(p.z);
        if(junction){
          let best=.15;
          for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
            for(const j of buckets.get((a+dx)+','+(b+dz))||[]){
              const dist=Math.hypot(points[j][0]-p.x,points[j][1]-p.z);
              if(dist<best){id=j;best=dist}
            }
          }
          if(id!==undefined)shared++;
        }
        if(id===undefined){
          id=points.length;points.push([p.x,p.z]);
          if(!junction){const k=a+','+b;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(id)}
        }
        local.set(key,id);
      }
      if(prev!==undefined && prev!==id){
        const e=[Math.min(id,prev),Math.max(id,prev),bridge].join(':');
        if(!edges.has(e)){edges.add(e);links.push([prev,id,cls,bridge])}else reused++;
      }
      prev=id;
    }
  }
}
append(marine.s,false);append(station.streets,true);
console.log({vertices:points.length,segments:links.length,sharedVertices:shared,duplicateSegments:reused});
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify({origin:marine.meta,points,links}));
