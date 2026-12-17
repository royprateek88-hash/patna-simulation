import { runEngineChecks } from './engine-checks.js';

const game = document.querySelector('#game');
const scenario = document.querySelector('#scenario');
const result = document.querySelector('#result');
const button = document.querySelector('#run');
const assert = (value, message) => { if (!value) throw new Error(message); };
const breathe = () => new Promise(resolve=>setTimeout(resolve,0));

async function fixture(name) {
  const vehicles = { splendor:'SplendorPlus', pulsar:'Pulsar150', ybr:'YBR125', classic:'Classic350',
    bike: 'Motorbike_03', scooter: 'Motorbike_02', swift: 'Swift', fortuner: 'Fortuner', rickshaw: 'Erick',
    sealed: 'Hatchback_02', baleno: 'Baleno', bolero: 'Bolero', 'scorpio-glass': 'Scorpio' };
  const vehicle = vehicles[name] || 'ScorpioS11';
  const real = name.startsWith('simulation-') && name !== 'simulation-police';
  const density = name === 'simulation-checkpost' ? 8 : name === 'simulation-bailey' ? 44 : name === 'simulation-traffic' ? 28 : ['takeover', 'baleno', 'bolero'].includes(name) ? 24 : 0;
  const url = new URL('../?capture=1&map='+(real?'real':'compact')+'&mode=custom&time=day&q=low&traffic='+density+'&z=-946&car='+vehicle, location.href);
  url.searchParams.set('fixture', String(performance.now()));
  const params = new URLSearchParams(location.search);
  for (const key of ['physics', 'assist']) if (params.has(key)) url.searchParams.set(key, params.get(key));
  game.src = url.href;
  await new Promise((resolve,reject)=>{
    const start=performance.now();
    const poll=setInterval(()=>{
      const frame = game.contentWindow;
      if(frame?.location.href === url.href && frame.__game && frame.__press) { clearInterval(poll); resolve(); }
      else if(performance.now()-start>45000) { clearInterval(poll); reject(new Error('The scene did not load')); }
    },80);
  });
  if (vehicles[name]) assert(game.contentWindow.__game.car.variant === vehicle, 'Wrong fixture for '+vehicle);
  return game.contentWindow;
}

button.addEventListener('click',async()=>{
  button.disabled=true; result.textContent='Loading test fixture…';
  try {
    const name=scenario.value, win=await fixture(name), g=win.__game, v=g.car, player=g.walker.av;
    if (name.startsWith('simulation-')) {
      result.textContent='Passed '+name+'\n'+await runEngineChecks(win,name);
      return;
    }
    const phases=new Set(), doorStates=new Set();
    const {shoeGap}=await win.Function('return import("/src/people/shoe-contact.js")')();
    const previousHands=new Map();
    const checkMotion=(av,phase)=>{
      av.root.updateMatrixWorld(true);
      for (const i of [0,1]) {
        const gap=shoeGap(av,i,g.world,g.car.y);
        assert(gap>=-.005,'Shoe below road in '+phase+' by '+(-gap).toFixed(3)+' m');
      }
      for (const side of ['Left','Right']) {
        const hand=av.bones[side+'Hand'];
        const position=hand.getWorldPosition(av.root.position.clone());
        const old=previousHands.get(hand);
        if (old) {
          assert(old.position.distanceTo(position)<.15,'Hand jumped in '+phase);
          assert(old.rotation.angleTo(hand.quaternion)<.42,'Wrist snapped in '+phase);
        }
        previousHands.set(hand,{position,rotation:hand.quaternion.clone()});
      }
    };
    let maxGrip=0, count=0;
    const step=(low=false)=>{
      if(low) win.__advance(.082); else win.__step(1/60,[],false);
      const j=g.jack;
      if(j) phases.add(j.phase);
      if(name==='takeover' && j?.door && ['reach','open','vacate','transfer','close'].includes(j.phase)) {
        checkMotion(player,j.phase);
        if(j.pv.npc) checkMotion(j.pv.npc.avatar,j.phase);
      } else previousHands.clear();
      if (v.type === 'bike' && j) {
        for (const bone of Object.values(player.bones)) {
          assert(Number.isFinite(bone.position.lengthSq() + bone.quaternion.lengthSq()), 'Invalid '+bone.name+' in '+j.phase);
        }
      }
      if(j?.door) doorStates.add(j.door.state);
      const contact=player.doorContact;
      if(contact?.weight>.98 && (j?.phase==='open'||j?.door?.state==='closing')) maxGrip=Math.max(maxGrip,contact.error);
    };
    const advance=(n,low=false)=>{for(let i=0;i<n;i++) step(low);};
    const press=()=>win.__press('KeyF');
    const use=(expected,spam=false,low=false)=>{
      press();
      step(low);
      assert(g.jack,'The interaction did not start from '+g.mode);
      let n=0;
      while(g.jack && n++<390) {
        if(spam&&n%3===0) press();
        step(low);
      }
      assert(g.mode===expected && !g.jack && !v.interaction,'The interaction did not settle in '+expected);
      advance(16);
      assert(g.walker.av===player,'Player rig was replaced');
      for(const d of v.doors.values()) assert(d.state==='closed'&&!d.owner,'Door state or reservation leaked');
    };
    for(const agent of g.traffic.vehicles) {
      if(Math.abs(agent.z-v.z)<90) {g.traffic.hide(agent); agent.respawn=360;}
    }
    step();

    if(name==='door') {
      const walls=[-1,1].map(side=>{
        const box=g.world.addOBB(v.x+side*(v.dims.W*.5+.80),v.z,.28,3);
        box.top=3; return box;
      });
      press(); step();
      assert(!g.jack&&g.mode==='car','Exit was accepted between two walls');
      advance(15); walls[1].top=-15;
      press(); step();
      assert(g.jack?.side===1,'Passenger side was not selected');
      win.__press('Escape'); advance(15);
      assert(!g.jack&&!v.interaction,'Cancellation left a reservation');
      walls.forEach(w=>w.top=-15);
      advance(15);
      press();
      while(g.jack?.phase!=='transfer'&&count++<140) step();
      assert(g.jack?.phase==='transfer','Exit did not reach the committed transfer');
      walls[0].top=3; press(); advance(130);
      assert(g.mode==='car'&&!v.interaction,'Obstructed exit failed to recover into the seat');
      walls[0].top=-15;
      v.speed=3; v.vz=3; press(); step();
      assert(!g.jack&&g.mode==='car','Moving exit was accepted');
      v.speed=v.vz=0; advance(18);
      const neighbors=[-1,1].map(side=>({x:v.x+side*(v.dims.W+.63),z:v.z,y:v.y,yaw:v.yaw,dims:v.dims,speed:0}));
      g.world.parked.push(...neighbors);
      press(); step();
      assert(!g.jack,'Exit was accepted between adjacent vehicles');
      g.world.parked.splice(-neighbors.length);
      advance(16);
      const ground=g.world.heightAt;
      g.world.heightAt=(x,z,y)=>ground(x,z,y)+(Math.abs(x-v.x)>v.dims.W*.5+.35?.7:0);
      press(); step();
      assert(!g.jack,'Exit was accepted across an unsafe height change');
      g.world.heightAt=ground;
      advance(16);
      const d=v.getDoor(-1), fixtureOwner={};
      d.request(fixtureOwner,true);
      while(d.state==='opening') d.step(1/60);
      d.release(fixtureOwner);
      use('foot'); use('car');
      assert(phases.has('recover'),'Recovery was not observed');
    } else if (['takeover','baleno','bolero'].includes(name)) {
      use('foot');
      const w=g.walker;
      w.z+=7; w.vx=w.vz=0;
      const assetsUrl = new URL('../src/core/assets.js', location.href).href;
      const { A, occupants } = await win.Function('url', 'return import(url)')(assetsUrl);
      const variant = name === 'takeover' ? 'ScorpioS11' : name === 'bolero' ? 'Bolero' : 'Baleno';
      const original = g.traffic.vehicles.find(q => q.variant === variant && q.seats.length);
      const staged={...original,cell:undefined,x:w.x+1.68,y:w.y,z:w.z+.24,yaw:0,speed:0,active:true};
      if (name !== 'takeover') staged.seats = occupants(variant, staged.type, staged.dims, 12);
      g.traffic.reindex(staged);
      assert(g.interactions.start({kind:'ai',v:staged}),'Could not reserve the stopped occupied ' + variant);
      let actor, previous, riders, maxStep=0;
      const releasedBefore = new Set(g.crowd.people);
      for(let n=0;n<720&&g.jack;n++) {
        step();
        const j=g.jack;
        if(j?.pv?.npc) actor=j.pv.npc.avatar;
        if(j?.pv && !riders) riders=j.pv.passengers.map(group => group.occupant);
        if(j?.phase==='vacate'&&actor) {
          const {x,z}=actor.root.position;
          if(previous) maxStep=Math.max(maxStep,Math.hypot(x-previous.x,z-previous.z));
          previous={x,z};
        }
      }
      assert(g.crowd.people.some(p=>p.exDriver&&p.av===actor),'The NPC rig was replaced or did not exit');
      assert(g.mode==='car'&&!g.jack&&!staged.jacked&&maxStep<.15,'Takeover did not complete cleanly');
      if (name !== 'takeover') {
        const released = g.crowd.people.filter(p => p.exDriver && !releasedBefore.has(p));
        assert(released.length === staged.seats.length && !g.car.passengers.length, variant+' occupant was duplicated or left behind');
        assert(released.every(p => p.visualTpl === p.tpl && p.av?.tpl === A.people[p.tpl]), 'An occupant changed model on exit');
        assert(riders.length === staged.seats.length - 1 && riders.every((avatar,i) =>
          avatar?.tpl === A.people[staged.seats[i+1].who] && released.some(p => p.av === avatar)),
          'A passenger rig was replaced between the seat and the road');
        const before = staged.seats.map(s => s.who).sort().join();
        assert(released.map(p => p.tpl).sort().join() === before, 'The people outside differ from the seated occupants');
        for (const door of g.car.doors.values()) {
          if (name === 'baleno') assert(door.pivot.children.some(o => /^door.*glass/i.test(o.name)), 'Baleno window is detached from its hinge');
          assert(door.state === 'closed' && !door.owner, variant+' door stayed open following the handoff');
        }
      }
    } else if(v.type==='bike') {
      use('foot'); v.tipped=1; advance(90);
      assert(v.lean>.52,'Unsupported bike did not fall');
      use('car');
    } else if (name === 'swift' || name === 'scorpio-glass') {
      const doors = [...v.doors.values()];
      assert(doors.length === 2, 'Front hinges are missing');
      const panes = doors.map(d => d.pivot.children.find(o => /^door.*glass/i.test(o.name)));
      assert(panes.every(Boolean), 'The front window is detached from its hinge');
      const centers = panes.map(p => {
        const mesh = p.isMesh ? p : p.children.find(o => o.isMesh);
        assert(mesh, 'Front window has no rendered mesh');
        mesh.geometry.computeBoundingBox();
        const local = mesh.geometry.boundingBox.getCenter(p.position.clone());
        return { mesh, local, closed: mesh.localToWorld(local.clone()) };
      });
      press();
      let paneTravel = 0;
      for (let n = 0; n < 390; n++) {
        step();
        for (let i = 0; i < panes.length; i++) {
          const pane = panes[i], d = doors[i];
          assert(pane.parent === d.pivot, 'The door lost the window during the swing');
          paneTravel = Math.max(paneTravel, centers[i].mesh.localToWorld(centers[i].local.clone()).distanceTo(centers[i].closed));
        }
        if (!g.jack && g.mode === 'foot') break;
      }
      assert(g.mode === 'foot' && paneTravel > .3, 'Exit did not swing the glass outward');
      use('car');
    } else if (name === 'sealed') {
      // no door parts: fade at the driver door, stand clear of the body, opacity restored afterwards
      use('foot');
      const c=Math.cos(v.yaw), s=Math.sin(v.yaw), dx=g.walker.x-v.x, dz=g.walker.z-v.z;
      assert(Math.abs(dx*c-dz*s)-v.dims.W/2>=g.walker.r-.01,'Sealed-cabin exit left the walker overlapping the body');
      assert(!g.walker.av.faded && !g.walker.av.fadeMats?.on,'Walker stayed faded after getting out');
      use('car');
      assert(!g.walker.av.fadeMats?.on,'Walker stayed faded after getting in');
    } else {
      const cycles = name==='stress' ? 50 : 3;
      for(let i=0;i<cycles;i++) {
        if (name==='stress' && i%10===0) {
          press(); advance(6);
          win.__press('Escape'); advance(24);
          assert(g.mode==='car'&&!g.jack&&!v.interaction,'Cancelled interaction left a lock at cycle '+i);
        }
        use('foot',i%4===0,i%3===0);
        use('car',i%4===0,i%3===0);
        result.textContent='Running '+name+' · '+(i+1)+' / '+cycles+' cycles';
        if(i%4===0) await breathe();
      }
      count=cycles;
    }
    assert(maxGrip<.045,'The wrist lost contact by more than 45 mm');
    win.__step(1/60);
    result.textContent='Passed '+name+(name==='stress'||name==='fortuner'?' · '+count+' consecutive cycles':'')+
      '\nPhases observed · '+[...phases].join(' → ')+'\nDoor states · '+[...doorStates].join(' → ')+
      '\nLargest fully engaged wrist error · '+Math.round(maxGrip*1000)+' mm';
  } catch(error) {
    result.textContent='Failed · '+error.message;
  } finally { button.disabled=false; }
});
