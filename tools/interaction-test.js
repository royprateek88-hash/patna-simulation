const game = document.querySelector('#game');
const scenario = document.querySelector('#scenario');
const result = document.querySelector('#result');
const button = document.querySelector('#run');
const assert = (value, message) => { if (!value) throw new Error(message); };

button.addEventListener('click',async () => {
  button.disabled=true; result.textContent='Loading test fixture…';
  try {
    const name=scenario.value;
    game.src='../?capture=1&inspect=1&q=low&traffic=24&car='+(name==='bike'?'Motorbike_02':'ScorpioS11');
    await new Promise((resolve,reject)=>{
      const start=performance.now();
      const poll = setInterval(()=>{
        if (game.contentWindow?.__game) { clearInterval(poll); resolve(); }
        else if (performance.now()-start>45000) { clearInterval(poll); reject(new Error('The scene did not load')); }
      },80);
    });
    const win=game.contentWindow, g=win.__game;
    const phases=new Set();
    const run=(ticks,keys=[])=>{
      for(let n=0;n<ticks;n++) {
        win.__step(1/60,keys,n===ticks-1);
        if(g.jack) phases.add(g.jack.phase);
      }
    };
    const use=()=>win.__press('KeyF');
    const v=g.car;
    for(const target of g.traffic.vehicles) {
      if(Math.abs(target.z-v.z)>90) continue;
      g.traffic.hide(target); target.respawn=60;
    }
    const avatar=g.walker.av;
    run(2);
    if(name==='door') {
      const barriers=[-1,1].map(side=>{
        const box=g.world.addOBB(v.x+side*(v.dims.W*.5+.80),v.z,.28,3);
        box.top=3; return box;
      });
      use(); run(2);
      assert(!g.jack&&g.mode==='car','Exit proceeded through two solid obstructions');
      barriers[1].top=-15;
      use(); run(10);
      assert(g.jack?.side===1,'Passenger door was not selected');
      win.__press('Escape'); run(20);
      assert(!v.interaction&&g.mode==='car','Cancellation left a reservation');
      barriers[0].top=-15;
      use(); run(48);
      assert(g.jack?.phase==='transfer','Exit did not reach the committed transfer');
      use(); barriers[0].top=3; run(100);
      assert(!g.jack&&g.mode==='car'&&!v.interaction,'A newly blocked exit did not return to the seat');
      barriers[0].top=-15;
    }
    use(); run(152);
    assert(g.mode==='foot'&&g.walker.av===avatar,'The player did not exit with the same rig');
    if(name==='bike') {
      v.tipped=1;
      run(90);
      assert(v.lean>.52,'Unsupported bike did not fall');
    }
    if(name==='takeover') {
      const person=g.walker;
      person.z+=7; person.vx=person.vz=0;
      const original=g.traffic.vehicles.find(q=>q.type==='suv'&&q.seats.length);
      const staged={...original,cell:undefined,x:person.x+1.66,y:person.y,z:person.z+.24,yaw:0,speed:0,active:true};
      g.traffic.reindex(staged);
      assert(g.interactions.start({kind:'ai',v:staged}),'Could not reserve the stopped occupied car');
      let actor,previous,maxStep=0;
      for(let n=0;n<360&&g.jack;n++) {
        win.__step(1/60,[],false);
        const j=g.jack;
        if(j) phases.add(j.phase);
        if(j?.pv?.npc) actor=j.pv.npc.avatar;
        if(j?.phase==='vacate'&&actor) {
          const point=actor.root.position;
          if(previous) maxStep=Math.max(maxStep,Math.hypot(point.x-previous.x,point.z-previous.z));
          previous={x:point.x,z:point.z};
        }
      }
      run(1);
      assert(g.crowd.people.some(p=>p.exDriver&&p.av===actor),'The driver was replaced during the handoff');
      assert(maxStep<.16&&!staged.jacked,'Driver position or reservation jumped during transfer');
    } else {
      for(let cycle=0;cycle<2;cycle++) {
        use(); run(200);
        assert(g.mode==='car'&&!v.interaction,'Entry did not finish and release the vehicle');
        if(!cycle) { use(); run(150); assert(g.mode==='foot','Repeat exit failed'); }
      }
    }
    assert(g.mode==='car'&&g.walker.av===avatar&&!g.jack,'Player did not reach a stable driving state');
    result.textContent='Passed '+name+'\nPhases observed · '+[...phases].join(' → ');
  } catch(error) {
    result.textContent='Failed · '+error.message;
  } finally { button.disabled=false; }
});
