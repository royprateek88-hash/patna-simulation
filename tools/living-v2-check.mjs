import assert from 'node:assert/strict';
import { Navigation } from '../src/sim/navigation.js';
import { Regional } from '../src/sim/regional.js';
import { mind, Incidents } from '../src/sim/minds.js';
import { Routines } from '../src/sim/routines.js';
import { Crew } from '../src/sim/interactions.js';

function path(x=0,y=0) {
  return {open:true,len:900,localSpeed:10,sample(s,out) {return Object.assign(out,{x,y,z:s,yaw:0});}};
}
const paths=[path(),path(1),path(2),path(0,8)];
const zones=paths.map(()=>[]);
function join(i,j,s) {
  const z={i,j,sI:s,sJ:s};
  zones[i].push(z);zones[j].push(z);
}
join(0,1,100);join(1,2,300);join(0,2,600);join(0,3,50);
const traffic={paths,zones,near:()=>[]};
const nav=new Navigation(traffic);
assert.equal(nav.route(paths[0],0,paths[3],500,0),null);
assert.equal(nav.route(paths[0],0,paths[2],700,0).turns.length,1);
nav.blocked.set(paths[0],{s:350,until:100});
const detour=nav.route(paths[0],0,paths[2],700,2);
assert.equal(detour.turns.length,2);
assert.equal(nav.route(paths[0],0,paths[2],700,101).turns.length,1);
assert.equal(nav.route(paths[0],800,paths[2],300,1),null);
for(const edge of detour.turns) {
  for (const f of [0,1]) {
    const point=nav.turn(edge,f,{});
    assert.equal(point.z,(f?edge.end:edge.start).z);
    assert.equal(point.x,(f?edge.end:edge.start).x);
  }
}
const a={...paths[1].sample(180,{}),s:180,lane:1,mind:mind('one'),active:true};
const events=new Incidents(1), regional=new Regional(traffic,events,nav);
events.publish('crash',a,0,5,'impact');
for(let t=0;t<=60;t++) { events.tick(t);regional.update(t,{x:1000,z:60}); }
assert.equal(events.outcomes['regional clearance'],1);
assert.equal(events.totals.rescue,0);
const v=events.publish('violation',a,65,1,'speeding');
assert.ok(!v.remote && !v.arrival && !v.hit);
events.tick(80);
assert.equal(events.totals.unobserved,1);
assert.equal(events.totals.expired,0);
const e=events.publish('violation',a,81,1,'speeding');
e.witnessed=true;events.tick(94);
assert.equal(events.outcomes['no patrol route'],1);
assert.equal(events.totals.expired,1);
const env={time:{ist:{hour:10}}};
const r=new Routines(env,traffic);
r.update(a,a.mind,10,true);
assert.equal(a.mind.goal,'work');
assert.ok(a.mind.destination.z>a.z);
env.time.ist.hour=21;r.update(a,a.mind,900,false);
assert.equal(a.mind.goal,'home');
assert.equal(a.mind.destination.z,a.z);
env.time.ist.hour=23;r.update(a,a.mind,1800,false);
assert.equal(a.mind.goal,'rest');
const dims={W:2,L:4,H:2};
const u={x:1,y:0,z:171,speed:0,yaw:0,dims,seat:{visible:true}};
const target={...a,dims};
const crowd={layout:{capacity:10},people:[],away:Array(50),initPerson(){},living:{traffic}};
const crew=new Crew(crowd,{canReach:()=>true});
assert.equal(crew.approach(u,{target},1,[u,target]),false);
assert.equal(crowd.people.length,1);
assert.equal(u.seat.visible,false);
assert.equal(crew.approach(u,{target},2,[u,target]),false);
Object.assign(u.person,u.goal);
assert.equal(crew.approach(u,{target},3,[u,target]),false);
assert.equal(crew.approach(u,{target},6,[u,target]),true);
assert.equal(crew.recall(u),false);
Object.assign(u.person,u.exit);
assert.equal(crew.recall(u),true);
assert.equal(crowd.people.length,0);
assert.equal(u.seat.visible,true);
console.log('PASS portal routing, deck separation, detour, disconnected fallback, regional handoff, outcomes, schedules, crew');

// Optional physical-layer inputs are read-only and isolated by elevation.
const {priority}=await import('../src/sim/behaviour.js');
const obstruction={x:1,z:193,y:7,yaw:0,hw:1,hl:2};
const sim={dispatch:{nav,pool:[]},events,traffic:{paths,physics:{obstaclesNear:()=>[obstruction]}},obstacles:[]};
const driver={...a,dims,mech:Object.freeze({drivable:true}),speed:11};
assert.equal(priority(sim,driver,driver.mind,101),false);
obstruction.y=0;
assert.ok(priority(sim,driver,driver.mind,102));
assert.ok(driver.mind.cap<driver.speed && nav.blocked.get(paths[1]).until>102);
driver.mech=Object.freeze({drivable:false});
assert.ok(priority(sim,driver,driver.mind,103));
assert.equal(driver.mind.cap,0);
const lanes=[path(),path(3.4)];
for (const [i,lane] of lanes.entries()) Object.assign(lane,{mainline:true,adjacent:1-i,straight:()=>true,nearest:(x,z)=>z});
const parallel=new Navigation({paths:lanes,zones:[[],[]]});
parallel.blocked.set(lanes[0],{s:32,until:30});
assert.equal(parallel.route(lanes[0],5,lanes[0],180,10).turns.length,2);
assert.equal(parallel.route(lanes[0],5,lanes[0],180,31).turns.length,0);
console.log('PASS optional obstacle contract, immobilisation, parallel lane diversion and reopening');

// More roads than patrols. A short connector beyond the population cap
// must still admit a reserve via its mapped boundary.
{
  const roads=Array.from({length:62},(_,i)=>path(i*10));
  roads[61].len=300;
  const fleet={paths:roads,zones:[]}, reports=new Incidents();
  const service=new Regional(fleet,reports,new Navigation(fleet));
  for(let i=0;i<6;i++) service.indexRoutes();
  assert.equal(service.units.length,48);
  assert.equal(service.regions.size,62);
  reports.publish('crash',{...roads[61].sample(170,{}),s:170,lane:61},0,4,'impact');
  for(let t=0;t<60;t++) {reports.tick(t);service.update(t,{x:-500,z:0});}
  assert.equal(reports.outcomes['regional clearance'],1);
  assert.equal(service.units.length,49);
  console.log('PASS reserve on road 62 with 48 patrols');
}

{
  const main=path(), feeder=path(1);
  main.len=8000;
  const crossing={i:0,j:1,sI:5400,sJ:180};
  feeder.sample=(s,out)=>Object.assign(out,{x:1,y:0,z:5220+s,yaw:0});
  const fleet={paths:[main,feeder],zones:[[crossing],[crossing]]}, reports=new Incidents();
  const service=new Regional(fleet,reports,new Navigation(fleet));
  const scene=reports.publish('crash',{...main.sample(5600,{}),s:5600,lane:0},0,6,'impact');
  service.update(4,{x:0,z:0});
  assert.equal(service.units.find(u=>u.job===scene)?.base,5404);
  service.update(5,{x:0,z:5500});
  assert.equal(scene.remote,false);
  assert.equal(service.stats.handovers,1);
  assert.equal(reports.totals.resolved,0);
  console.log('PASS long corridor dispatch from feeder and local handover');
}
