// Check new and migrated career states, then exercise patrol, pause and duty UI.
import assert from 'node:assert/strict';
import { launch, openPage } from './headless.mjs';
import { fresh, story, jobs, completeStop, mission, restore, runGrade } from '../src/gameplay/career.js';

const old = fresh();
delete old.records;
delete old.cleanStreak;
delete old.bestStreak;
old.run = { id:'rush', i:1, left:252 };
old.chapter = 1;
const s = restore(JSON.stringify(old));
assert.equal(s.run.elapsed,48);
assert.equal(mission(s), story[1]);
assert.equal(runGrade(s.run, story[1]),'S');
s.run.left = 12;
assert.equal(runGrade(s.run, story[1]),'A');
s.run.hits = 1;
assert.equal(runGrade(s.run, story[1]),'B');
s.run.alerted = true;
assert.equal(runGrade(s.run, story[1]),'C');
completeStop(s,story[1]);
assert.equal(s.chapter,2);
s.run = {id:'rush',i:1,left:270,hits:0,elapsed:30};
const replay = restore(JSON.stringify(s));
assert.equal(mission(replay),story[1]);
assert.equal(completeStop(replay,story[1]),1000);
assert.equal(replay.chapter,2);
assert.equal(replay.rep,s.rep);
assert.deepEqual(replay.records.rush,{grade:'S',wins:2,time:30});
assert.equal(replay.cleanStreak,1);
replay.run={id:'king',i:0,left:1200};
assert.equal(restore(JSON.stringify(replay)).run,null);
assert.equal(jobs.length,6);

const {browser,context}=await launch({width:1280,height:720});
try {
  const {page,errors}=await openPage(context,'?capture&intro=0&q=low&mode=custom&hour=14&traffic=44&loc=marine-drive');
  await page.waitForFunction(()=>window.__game?.career,null,{timeout:120000});
  const act = a=>page.locator('#career [data-do="'+a+'"]').click({timeout:7000});
  const board = ()=>page.keyboard.press('j');
  await board();
  await act('join');
  await act('tab1');
  if (process.env.DUTY_SCREEN) await page.screenshot({path:process.env.DUTY_SCREEN});
  await act('watch');
  const result=await page.evaluate(()=>{
    const g=__game, c=g.career, p=g.police, v=g.car;
    const check=(ok,msg)=>{if(!ok)throw Error(msg)};
    const tick=n=>{for(let i=0;i<n;i++)__step(1/60,[],false);};
    const put=(q)=> {
      Object.assign(v,{x:q.x,y:q.y,z:q.z,vx:0,vz:0,vf:0,speed:0,spin:0});
      for(const u of g.traffic.near(v.x,v.z,18)) g.traffic.hide(u);
    };
    const labels = v.body.getObjectsByProperty('name','Bihar Police door');
    check(labels.length===2,'missing police livery '+labels.length);
    if (v.doors.size) check(labels.every(o=>[...v.doors.values()].some(d=>d.pivot===o.parent)),'floating police decal');
    put(c.target);tick(65);
    check(c.state.run?.i===1 && c.priority,'night shift did not start');
    const destination=c.target;
    put(destination);tick(100);
    check(c.state.run?.i===1,'premature passenger pickup');
    c.toggle();
    const left=c.state.run.left;
    tick(60);
    check(c.state.run.left===left,'duty timer ran during pause');
    c.toggle();
    put({...destination,z:destination.z+18}); tick(1);
    put(destination);tick(110);
    check(c.state.run.i===1,'partial hold survived leaving stop');
    tick(80);
    check(c.state.run.i===2,'passenger did not board');
    put(c.target);tick(130);
    check(!c.state.run && !c.priority && c.state.records.watch?.wins===1,'mission settlement');
    check(c.state.cash===6950,'wrong earnings');
    check(labels.every(o=>!o.parent),'borrowed door markings retained');
    tick(2);
    check(!g.fullmap.waypoint?.mission,'marker leak');
    p.report('red');
    // Stand at a real post in the separate police test. Here inject a
    // nearby officer to test the actual career charge and HUD deterministically.
    // Place the officer on the pavement outside the driver's door.
    const post={agent:{x:v.x-2.5*Math.cos(v.yaw),z:v.z+2.5*Math.sin(v.yaw),y:v.y,hp:3,mode:'stand'}};
    g.world.cityPosts.push(post);
    tick(65);
    check(p.status==='Police stop' && document.getElementById('wantedDetail').textContent.includes('ticket'),'missing ticket');
    tick(170);
    check(c.state.cash===6700 && !p.detained && !p.level,'minor offence');
    p.report('vehicle',2);
    for(let i=0;i<360 && !p.detained;i++) tick(1);
    check(p.detained && c.state.cash===6300,'detention fine '+[p.status,p.hold,c.state.cash]);
    tick(360);
    g.world.cityPosts.pop();
    check(!p.detained && !p.level && !p.active.length,'incomplete release');
    return c.state.records.watch;
  });
  await board();
  await act('detail');
  await page.evaluate(()=>{
    __game.police.report('checkpoint',2);
    __step(1/60,[],false);
    __game.police.clear();
  });
  await board();
  await act('retry');
  assert.equal(await page.evaluate(()=>__game.career.state.run?.id),'detail');
  await board();
  await act('quit');
  await act('close');
  assert.deepEqual(errors,[]);
  console.log('PASS save migration, grades, replay, interrupted pickup, clock, fines, release and retry',result);
} finally { await browser.close(); }
