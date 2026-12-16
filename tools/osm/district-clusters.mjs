// Reduce each 500 m district into 60 m building clusters. Keep their bounds and
// measured horizontal error in decimetres alongside the exact footprint overview.
import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export function bakeClusters(manifest, overview, out) {
  const groups = new Map(), errors = new Map();
  for(let pos=0;pos<overview.length;pos+=24){
    const [x,z,X,Z,h,id]=Array.from({length:6},(_,i)=>overview.readInt32LE(pos+4*i));
    const key=[id,Math.floor((x+X)/1200),Math.floor((z+Z)/1200)].join(':');
    const b=groups.get(key);
    if(b){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],z);b[2]=Math.max(b[2],X);b[3]=Math.max(b[3],Z);b[4]=Math.max(b[4],h)}
    else groups.set(key,[x,z,X,Z,h,id]);
    errors.set(id,Math.max(errors.get(id)||0,Math.hypot(X-x,Z-z)/10));
  }
  const packed=gzipSync(Buffer.from(Int32Array.from([...groups.values()].flat()).buffer));
  const hash=createHash('sha256').update(packed).digest('hex').slice(0,12);
  manifest.clusters='clusters_'+hash+'.gz';
  fs.writeFileSync(path.join(out,manifest.clusters),packed);
  for(const tile of manifest.tiles) tile.error=Math.ceil(errors.get((tile.x<<16)|(tile.z&65535))||8);
  const file=path.join(out,'index.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify(manifest));fs.renameSync(file+'.tmp',file);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const out='assets/osm/chunks', manifest=JSON.parse(fs.readFileSync(path.join(out,'index.json')));
  bakeClusters(manifest,gunzipSync(fs.readFileSync(path.join(out,manifest.overview))),out);
}
