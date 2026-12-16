import assert from 'node:assert/strict';
import { LivingWorld } from '../src/sim/living-world.js';
import { mind, axes } from '../src/sim/minds.js';

const road={len:2000,open:true,mainline:true,adjacent:1,straight:()=>true,wrap:s=>Math.max(0,Math.min(2000,s)),
  sample(s,out){return Object.assign(out,{x:0,y:0,z:s,yaw:0});}};
const dims={W:2,H:2,L:4};
const vehicle=(id,s,speed=5)=>({id,s,z:s,y:0,x:0,lane:0,active:true,yaw:0,speed,des:12,dims,type:'sedan',gap:100});
const walker=(key,z)=>({citizen:key,zone:'sidewalk',mode:'stand',x:3,y:0,z,hp:3,path:[],sidewalk:{}});
function fixture() {
  const traffic={vehicles:[],paths:[road],rel:(_,s)=>s,near(){return this.vehicles;},
    shouldYield:(v,u)=>v.s>u.s, inView:()=>false,
    roomAt:(p,obs)=>![...obs,...traffic.vehicles].some(v=>Math.abs(v.z-p.z)<4 && Math.abs(v.x-p.x)<2)};
  const crowd={people:[],nearby(){return this.people;},hearHorn(){this.heard=true;}};
  const police={world:{cityPosts:[]},level:0,canReach:(p,v)=>Math.abs(p.y-v.y)<1.6,
    createUnit:()=>({model:{group:{},showTraffic(){}},lights:[],v:{},dims})};
  const sim=new LivingWorld(traffic,crowd,police,{rain:0},{balanced:true});
  const focus={x:0,y:0,z:500}, obstacles=[],solid=[],scene=[];
  const tick=(n=1)=>{for(let i=0;i<n;i++){
    obstacles.length=solid.length=scene.length=0;
    sim.update(sim.t+1/60,1/60,focus,obstacles,solid,scene);
    for (const v of traffic.vehicles) {
      if (v.mind?.cap===0) v.speed=Math.max(0,v.speed-.13);
      v.z=v.s+=v.speed/60;
    }
  }};
  return {sim,traffic,crowd,police,tick,focus};
}
assert.deepEqual(mind('A').traits,mind('A').traits);
assert.notDeepEqual(mind('A').traits,mind('B').traits);
assert.equal(axes.length,9);
{
  const {sim,traffic,police,tick}=fixture();
  const v=vehicle(1,500,4); traffic.vehicles.push(v);
  police.world.cityPosts.push({agent:{...walker('officer',500),y:7}});
  sim.violation(v,'speeding');
  assert.equal(sim.events.active[0].witnessed,false);
  tick(610); assert.equal(sim.events.totals.pursuit,0);
  police.world.cityPosts[0].agent.y=0;
  v.mind.caution=0; v.mind.lastOffence=0; sim.violation(v,'speeding');
  tick(60); assert.equal(sim.events.totals.pursuit,1);
  tick(1300);
  assert.equal(sim.events.totals.citation,1);
  assert.equal(sim.events.active.length,0);
  assert.equal(v.mind.cap,Infinity);
  assert.equal(police.level,0);
  sim.events.publish('violation',v,sim.t,1,'test');
  v.mind=null; tick();
  assert.equal(sim.events.active.length,0);
}
{
  const {sim,traffic,crowd,tick}=fixture();
  const a=vehicle(1,500,12), b=vehicle(2,504,0), c=vehicle(3,480,0);
  traffic.vehicles.push(a,b,c);
  const helper=walker('help',502), high=walker('bridge',500);
  high.y=8;
  Object.assign(sim.pedestrian(helper).traits,{fear:0,helpfulness:1,awareness:.5,confidence:.8});
  crowd.people.push(helper,high);
  sim.contact(a,b,a,{x:0,y:0,z:-1},12,8000,1200,1200,0); a.speed=0; tick();
  assert.equal(sim.events.active.length,1);
  assert.equal(helper.mind.state,'call for help');
  assert.equal(high.mind.recent,0);
  assert.equal(c.mind.state,'slow for incident');
  assert.ok(c.mind.cap<7);
  traffic.vehicles.pop();
  tick(1200);
  assert.equal(sim.events.totals.rescue,1);
  assert.equal(sim.events.totals.resolved,1);
  assert.equal(sim.events.active.length,0);
  assert.equal(a.mind.cap,Infinity);
  assert.ok(sim.dispatch.pool.length<=3);
}
{
  const {sim,crowd,traffic,tick}=fixture();
  const v=vehicle(4,500,1);
  v.lead=vehicle(5,510,0); v.gap=8; v.cool=-1;
  traffic.vehicles.push(v);
  Object.assign(sim.driver(v).traits,{aggression:1,compliance:0,urgency:1,patience:0,confidence:1});
  tick(300); assert.ok(crowd.heard); assert.ok(v.mind.squeeze);
  const p=walker('district:17',500);
  sim.pedestrian(p).recent=42;
  crowd.people=[walker('district:17',500)]; tick(20);
  assert.equal(crowd.people[0].mind.recent,42);
  for (let i=0;i<3100;i++) sim.pedestrian(walker('other:'+i,500));
  assert.equal(sim.memory.size,2048);
}
{
  const {sim,traffic,crowd,tick}=fixture();
  traffic.paths=[{...road,autoStand:true}];
  const auto=vehicle(2,500,0);
  auto.type='auto'; auto.seats=[{driver:true}];
  const rider={...walker('station:1',499.65),x:1.5,tpl:2};
  traffic.vehicles.push(auto);
  crowd.people.push(rider); crowd.away=[]; crowd.layout={capacity:100}; crowd.initPerson=()=>{};
  sim.pedestrian(rider).traits.urgency=1;
  tick(35);
  assert.equal(auto.seats.length,2);
  assert.equal(crowd.people.length,0);
  const pass=walker('street:1',501);
  pass.sidewalk={x:2,z:500}; pass.role='office';
  crowd.people.push(pass);
  tick(1200);
  assert.equal(auto.seats.length,1);
  assert.equal(sim.fares.dropped,1);
  assert.equal(crowd.people[1].mind,rider.mind);
  assert.equal(sim.fares.riding.size,0);
}
{
  const {sim,traffic,tick}=fixture();
  const v=vehicle(1,500,0),oncoming=vehicle(2,519,0);
  traffic.paths=[{...road,borrow:1.5,residential:true,mainline:false}];
  v.type='bike'; v.lead=vehicle(3,504,0); v.gap=4;
  traffic.vehicles.push(v);
  Object.assign(sim.driver(v).traits,{aggression:1,urgency:1,confidence:1,compliance:0});
  tick(90); assert.ok(v.mind.dodge>sim.t);
  oncoming.yaw=Math.PI; traffic.vehicles.push(oncoming);
  tick(20); assert.equal(v.mind.dodge,0);
  v.leadKind='obs'; v.lead={r:.5};
  tick(20); assert.equal(v.mind.state,'yield to pedestrian');
}
{
  const {sim,traffic,crowd,tick}=fixture();
  for (let i=0;i<160;i++) traffic.vehicles.push(vehicle(i,300+i*5,0));
  for (let i=0;i<320;i++) crowd.people.push(walker('street:'+i,280+i*3));
  const start=performance.now();
  tick(60*1800);
  assert.ok(crowd.people.every(p=>p.mind?.last===0 && p.mind.next>1795));
  assert.ok(traffic.vehicles.every(v=>v.mind.last>1795));
  assert.ok(sim.events.active.length<=16 && sim.dispatch.pool.length<=3);
  console.log({seconds:1800,decisions:sim.decisions,msPerStep:(performance.now()-start)/108000});
}
console.log('Living world checks passed');
