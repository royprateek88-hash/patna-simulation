// Serial A/B runner. Keep every trial, including competing browser workloads.
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
const [mode='drive',duration='35',seed='77',density='48',weather='clear',hour='15']=process.argv.slice(2);
const base=process.env.PATNA_BASE;
const order=process.env.ORDER || 'ABBAAB';
if(!process.env.CHECK_HOST && order.includes('A')) assert.ok(base,'Set PATNA_BASE to the V3 source snapshot');
const root=fileURLToPath(new URL('..',import.meta.url));
// Inspect process ancestry directly. A browser can be launched by a shell,
// a test runner with a truncated command name, or an unrelated project.
function competition(pid) {
  const tree=new Map();
  for(const line of execFileSync('ps',['-Ao','pid=,ppid=,args='],{encoding:'utf8',maxBuffer:16*1024*1024}).split('\n')){
    const m=line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if(m) tree.set(+m[1],{parent:+m[2],browser:/^(?:[^ ]*\/)?(?:chrome-headless-shell|headless_shell|chromium)(?: |$)/.test(m[3])});
  }
  let other=0;
  for(const [id,p] of tree){
    if(!p.browser || tree.get(p.parent)?.browser)continue;
    let ancestor=id;
    for(let i=0;i<32 && ancestor && ancestor!==pid;i++) ancestor=tree.get(ancestor)?.parent;
    if(!pid || ancestor!==pid) other++;
  }
  return other;
}
if(process.env.CHECK_HOST) {
  console.log({browsers:competition(),load:os.loadavg()});
  process.exit(0);
}
for(const variant of order) {
  const start=Date.now();
  while(competition() && Date.now()-start<Number(process.env.QUIET_WAIT || 120)*1000) await wait(5000);
  if(process.env.STRICT_HOST && competition()) throw Error('Competing Chromium still active');
  const env={...process.env,ORDER:variant};
  if(variant==='B' && mode!=='trace') delete env.PATNA_BASE;
  const args=mode==='isolate'?['tools/drive-isolate.mjs',duration,seed]:mode==='trace'?['tools/world-ab.mjs',duration,seed,process.env.LOC || 'marine-drive']:
    ['tools/living-realtime.mjs',mode,duration,seed,density,weather,hour];
  const startUTC=new Date().toISOString(), load=os.loadavg();
  const child=spawn(process.execPath,args,{cwd:root,env,stdio:['ignore','pipe','inherit']});
  let data='',overlap=competition(child.pid);
  const monitor=setInterval(()=>{overlap=Math.max(overlap,competition(child.pid));},2000);
  child.stdout.on('data',b=>data+=b);
  const code=await new Promise(resolve=>child.once('close',resolve));
  clearInterval(monitor);
  assert.equal(code,0,data.slice(-400));
  const result=JSON.parse(data);
  console.log(JSON.stringify({monitor:"chromium-roots",variant,startUTC,load,endLoad:os.loadavg(),overlap,...result}));
}
