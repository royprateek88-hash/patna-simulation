import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Carriageway,RoadIndex,CW_IN,CW_OUT} from '../../src/realmap/data.js';
import {boxOf,carriageways} from './city-geometry.js';
import {deckStrips,deckClearance} from '../../src/realmap/deck-clearance.js';
import assert from 'node:assert/strict';
const base='assets/osm/', city=base+'city/buildings/', chunks=base+'chunks/';
const json=file=>JSON.parse(fs.readFileSync(file));
const road=json(base+'road.json');
const cws=[new Carriageway(road.eb,1),new Carriageway(road.wb,-1)];
const index=new RoadIndex(cws);
for(const c of cws)c.pair(c===cws[0]?cws[1]:cws[0],index);
const deck=carriageways(cws.map(c=>({cls:0,pts:Array.from(c.x,(_,i)=>{const {x,z}=c.at(i,(CW_IN+CW_OUT)/2);return [x,z]})})),()=>CW_OUT-CW_IN+1);
const tiles=new Map();
for(const path of [chunks,city])for(const t of json(path+'index.json').tiles)tiles.set(t.x+':'+t.z,t.buildings&&path+t.buildings);
// Independent reference sweep, with circular end caps. Sample every
// metre across the footprint envelopes, including the four corners.
const clearance=deckClearance(deckStrips(cws));
const stats={metres:cws.map(c=>Math.round(c.len)),buildings:0,removed:0,boxes:0,hidden:0};
const check=(box,label)=>{
  const [x,z,X,Z]=box;
  // Skip boxes outside the corridor using a conservative probe.
  if (!index.query((x+X)/2,(z+Z)/2,12+Math.hypot(X-x,Z-z)/2)) return;
  assert.ok(deck.boxClear(x,z,X,Z,1,.5),label+' still touches asphalt '+box);
};
for (const [key,file] of tiles) {
  if (!file) continue;
  for (const b of JSON.parse(gunzipSync(fs.readFileSync(file)))) {
    stats.buildings++;
    if (!clearance.keep(b)) { stats.removed++; continue; }
    check(boxOf(b.pts),key);
  }
}
const manifest=json(city+'index.json');
for (const name of [manifest.overview,manifest.clusters]) {
  const bytes=gunzipSync(fs.readFileSync(city+name));
  const records=new Int32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  clearance.clearBoxes(records);
  for (let i=0;i<records.length;i+=6) {
    stats.boxes++;
    if (!records[i+4]) { stats.hidden++; continue; }
    check([records[i]/10,records[i+1]/10,records[i+2]/10,records[i+3]/10],name);
  }
}
console.log(stats);
