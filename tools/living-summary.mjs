// Report all runs by default. Identify concurrent host workloads separately.
import fs from 'node:fs';
import assert from 'node:assert/strict';
function median(values) {
  values.sort((a,b)=>a-b);
  return +((values[(values.length-1)>>1]+values[values.length>>1])/2).toFixed(3);
}
for(const file of process.argv.slice(2)){
  const rows=fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  for(const variant of new Set(rows.map(r=>r.variant))){
    const runs=rows.filter(r=>r.variant===variant);
    const clean=runs.filter(r=>r.overlap===0);
    const key=r=>JSON.stringify([r.seed,r.loc,r.mode,r.weather,r.hour,r.density,r.profile,r.size]);
    assert.ok(rows.every(r=>key(r)===key(rows[0])),'Do not mix scenarios');
    for(const set of [runs,...(clean.length && clean.length!==runs.length?[clean]:[])]){
      const fields='fps low1 p95 p99 worst travel heapDeltaMiB heapMiB cpuMs gpuMs calls triangles gcMs'.split(' ');
      const stats={file,variant,n:set.length,overlaps:set.filter(r=>r.overlap>0).length};
      for(const k of fields) if(set.every(r=>Number.isFinite(r[k]))) stats[k]=median(set.map(r=>r[k]));
      const names=Object.keys(set[0].costs || {});
      stats.costs=Object.fromEntries(names.map(k=>[k,median(set.map(r=>r.costs[k]))]).sort((a,b)=>b[1]-a[1]));
      console.log(JSON.stringify(stats));
    }
  }
}
