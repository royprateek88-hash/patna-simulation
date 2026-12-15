// ESA WorldCover is a land class per 10 m pixel. Individual tree positions
// are estimates. Stream through the existing district atlas and near LOD.
import { treeMatrix } from './trees.js';

export function coverTrees(tile, land, world, foliage, low) {
  if (!land.cover) return;
  const size=world.streetTiles.size, x0=tile.x*size, z0=tile.z*size;
  const occupied=new Set();
  const key=(x,z)=>Math.floor((x-x0)/6)*1000+Math.floor((z-z0)/6);
  for (const row of foliage) occupied.add(key(row[13],row[15]));
  let seed=(Math.imul(tile.x,73856093)^Math.imul(tile.z,19349663)^0xadd5)>>>0;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const start=foliage.length, limit=low?220:580;
  // Traverse a permutation so a dense stand does not use the entire
  // district budget before the other side of the street is reached.
  const n=Math.floor(size/10);
  for(let i=0; i<n*n && foliage.length-start<limit; i++) {
    const j=(i*947)%(n*n);
    const x=x0+(Math.floor(j/n)+.15+random()*.7)*10;
    const z=z0+(j%n+.15+random()*.7)*10;
    const cell=land.h-1-Math.floor((x-land.x0)/land.cell);
    const col=Math.floor((z-land.z0)/land.cell);
    if (cell<0 || cell>=land.h || col<0 || col>=land.w) continue;
    const index=cell*land.w+col, c=land.cover[index], cls=land.data[index];
    if (!c || (cls!==0 && cls!==3 && cls!==6 && cls!==7)) continue;
    const verge=c===40 && (land.cover[index+1]!==40 || land.cover[index+land.w]!==40);
    const probability=c===10 ? .89 : c===20 ? .35 : verge ? .17 : c===30 ? .045 : .012;
    if (random()>probability*(low ? .51 : 1) || !world.offRoad(x,z) ||
        world.containsBuilding(x,z,2) || world.buildingWaterAt(x,z)) continue;
    const k=key(x,z);
    if (occupied.has(k) || occupied.has(k+1) || occupied.has(k-1) ||
        occupied.has(k-1000) || occupied.has(k+1000)) continue;
    occupied.add(k);
    const scale=(c===10 ? .85 : .66)+random()*.56;
    const kind=random()<.55?0:random()<.65?1:3;
    const mat=treeMatrix(x,world.terrainAt(x,z)-.12,z,scale,kind===1?1:0,random()*Math.PI*2);
    const light=.78+random()*.24;
    foliage.push([kind,...mat.elements,.79*light,.96*light,.72*light]);
  }
}
