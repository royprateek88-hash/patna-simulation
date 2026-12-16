// Run only on a quiet host. Save rejected runs as well as accepted ones.
// Resume the same directory after a conflict. Use a fresh directory for a different build.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const dir=path.resolve(process.argv[2] || 'stall-results');
fs.mkdirSync(dir,{recursive:true});
const tape=path.join(dir,'drive.json'),file=path.join(dir,'runs.jsonl');
const hash=()=>{
  const h=createHash('sha256');
  for(const f of fs.readdirSync('src',{recursive:true}).filter(x=>x.endsWith('.js')).sort())h.update(f).update(fs.readFileSync(path.join('src',f)));
  for(const f of ['drive-isolate','stall-suite','stall-probe','living-realtime','living-pacing','headless'])h.update(fs.readFileSync('tools/'+f+'.mjs'));
  return h.digest('hex');
};
const source=hash(),prior=fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(x=>JSON.parse(x)):[];
assert.ok(prior.every(r=>r.source===source),'Build changed. Choose a fresh results directory.');
function run(label,off='',profile=''){
  if(prior.some(r=>r.label===label && r.overlap===0))return;
  const live=label.startsWith('live');
  const env={...process.env,STRICT_HOST:'1',ORDER:'B',TAPE:tape,PROFILE:profile,OFF:off};
  const result=spawnSync(process.execPath,['tools/living-pacing.mjs',...(live?
    ['drive','35','77','48','clear','15']:['isolate','1200','77'])],{env,encoding:'utf8',maxBuffer:32*1024*1024});
  if(result.status!==0)throw Error(result.stderr || String(result.error));
  const r=JSON.parse(result.stdout);
  assert.equal(hash(),source,'Source changed during benchmark');
  fs.appendFileSync(file,JSON.stringify({source,label,...r})+'\n');
  console.log(label,off,r.fps.toFixed(2),r.low1.toFixed(2),r.p99.toFixed(2),r.overlap?'CONTAMINATED':'clear');
  if(r.overlap){
    if(label==='record')fs.renameSync(tape,tape+'.rejected-'+Date.now());
    throw Error('Another Chromium workload started. Rerun with the same output directory when idle.');
  }
}
if(!process.env.REPLAY_ONLY){
  for(let i=1;i<=3;i++)run('live-'+i);
  run('live-profile','','deep');
}
run('record');
const cases=['budget','shadow','stream','ground','post','animation','traffic','ai','physics','contacts','nav','background','audio','shadow+post'];
for(let pass=0;pass<Number(process.env.PASSES || 2);pass++){
  let i=0;
  for(const name of pass%2?[...cases].reverse():cases){
    if(i%4===0)run('control-'+pass+'-'+i);
    run(name+'-'+pass,name);
    i++;
  }
  run('control-'+pass+'-end');
}
