// Fail on first-use driver queries for the known Marine Drive shader variants.
// The route must be recorded on the baseline so an absent landmark cannot pass.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const {TAPE,PATNA_BASE}=process.env;
assert.ok(TAPE && PATNA_BASE,'Provide TAPE and PATNA_BASE');
const {route,seed}=JSON.parse(fs.readFileSync(TAPE));
const targets=[['Maidan tricolour','MeshStandardMaterial',261],['chowpati selfie','MeshDepthMaterial',4],
  ['Skin','MeshDepthMaterial',9814],['Trousers','MeshDepthMaterial',4082]];
for(const sourceRoot of [PATNA_BASE,root]){
  const p=spawnSync(process.execPath,['tools/drive-isolate.mjs',String(route.length),String(seed)],{
    cwd:root,env:{...process.env,TAPE:path.resolve(TAPE),PATNA_BASE:path.resolve(sourceRoot),CHECK_PROGRAMS:'1'},encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  const {uses,frames,travel,scale}=JSON.parse(p.stdout);
  assert.equal(frames,route.length);
  assert.equal(scale,1);
  console.log(sourceRoot,frames,travel,uses);
  for(const target of targets){
    const found=uses.some(row=>target.every((v,i)=>v===row[i]));
    assert.equal(found,sourceRoot===PATNA_BASE,'Unexpected first-use result for '+target.join(' '));
  }
}
