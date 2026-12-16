// Diagnostic hooks served in memory by tools/headless.mjs. Never imported by the game.
export function hook(file,source) {
  if(file!=='src/main.js')return source;
  const start='  try { playFrame(now);';
  if(!source.includes(start))throw Error('frame hook changed');
  return source.replace(start,`  try {
    const probe=window.driveProbe;
    if(!probe) playFrame(now);
    else {
      probe.begin(now);
      try { playFrame(now); } finally { probe.end(frameBudget); }
    }`);
}

export function install() {
  const g=window.__game,renderer=g.renderer,gl=renderer.getContext();
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2'), info=renderer.info;
  const active=[],free=[],tasks=[];
  const observer=new PerformanceObserver(list=>{
    for(const e of list.getEntries())tasks.push({start:e.startTime,ms:e.duration});
  });
  observer.observe({type:'longtask'});
  const counters={},functions=[];
  for(const k of ['texImage2D','texSubImage2D','compressedTexSubImage2D','bufferData','bufferSubData',
    'createBuffer','createTexture','deleteTexture','deleteBuffer','deleteProgram','deleteFramebuffer','compileShader',
    'linkProgram','getProgramParameter','getShaderInfoLog','getUniformLocation','getAttribLocation']){
    const original=gl[k];
    counters[k]={calls:0,ms:0};
    gl[k]=function(){
      const start=performance.now(),v=original.apply(this,arguments);
      counters[k].calls++;counters[k].ms+=performance.now()-start;
      return v;
    };
    functions.push(k);
  }
  let first,query,record,lastForced=0,lastDeferred=0;
  info.autoReset=false;
  function poll(){
    if(!ext)return;
    const invalid=gl.getParameter(ext.GPU_DISJOINT_EXT);
    while(active.length && (invalid || gl.getQueryParameter(active[0].q,gl.QUERY_RESULT_AVAILABLE))){
      const {q,r}=active.shift();
      if(!invalid)r.gpuMs=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
      free.push(q);
    }
  }
  window.driveProbe={
    begin(timestamp){
      const now=performance.now();
      if(!first)first={start:now,callbackMs:0,callbacks:0,skips:0,gpuMs:null};
      record=first;
      record.enter=now;record.timestamp=timestamp;record.callbacks++;
      poll();
      info.reset();
      if(ext && active.length<12){
        query=free.pop() || gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
      }
    },
    end(budget){
      const drew=info.render.calls>0;
      if(query){
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        active.push({q:query,r:drew?record:{}});query=null;
      }
      record.callbackMs+=performance.now()-record.enter;
      if(!drew)record.skips++;
      record.calls=info.render.calls;record.triangles=info.render.triangles;
      record.forced=budget.forced-lastForced;
      record.deferred=budget.deferred-lastDeferred;
      lastForced=budget.forced;lastDeferred=budget.deferred;
      record.halfRate=g.pacing.halfRate; record.refresh=g.pacing.refresh;
    },
    take(save){
      const r=first;
      first=null;
      if(!r)return;
      if(save){
        r.gl={};
        r.rigid=g.traffic.vehicles.filter(v=>v.rigid).length;
        r.pending=g.world.streetTiles?.running.size;
        r.active=g.traffic.vehicles.filter(v=>v.active).length;
        r.memory={...info.memory};
      }
      for(const name of functions){
        const c=counters[name];
        if(save && c.calls)r.gl[name]={...c};
        c.calls=c.ms=0;
      }
      return r;
    },
    async finish(){
      delete window.driveProbe;
      for(let i=0;active.length && i<15;i++){await new Promise(requestAnimationFrame);poll();}
      observer.disconnect();
      for(const q of free)gl.deleteQuery(q);
      for(const {q} of active)gl.deleteQuery(q);
      info.autoReset=true;
      return tasks;
    }
  };
}

export function stacks(data,profile,origin,pauses) {
  const nodes=new Map(profile.nodes.map(n=>[n.id,n])),parents=new Map();
  for(const node of nodes.values())for(const c of node.children || []) parents.set(c,node.id);
  const samples=[];
  let t=profile.startTime;
  for(let i=0;i<profile.samples.length;i++){
    t+=profile.timeDeltas[i]; samples.push({t,id:profile.samples[i]});
  }
  const label=id=>{
    const f=nodes.get(id).callFrame;
    return (f.functionName||'<anonymous>')+(f.url?' '+f.url.replace('http://game.local/','')+':'+(f.lineNumber+1):'');
  };
  for(const f of data.worstFrames){
    const end=origin.ts+f.seconds*1e6, start=end-f.ms*1000;
    const hits=new Map();
    for(const s of samples) if(s.t>=start && s.t<end) hits.set(s.id,1+(hits.get(s.id)||0));
    f.jsSamples=[...hits].sort((a,b)=>b[1]-a[1]).map(([id,n])=>{
      const stack=[];
      while(id && stack.length<14){stack.push(label(id));id=parents.get(id);}
      return {n,stack};
    });
    const p=f.probe;
    f.gc=pauses.filter(e=>e.ts<end && e.ts+e.dur>start).map(e=>({kind:e.name,ms:e.dur/1000}));
    f.longTasks=data.tasks.filter(e=>e.start<data.epoch+f.seconds*1000 && e.start+e.ms>data.epoch+f.seconds*1000-f.ms);
    f.outsideMs=f.ms-(p?.callbackMs || 0);
  }
}

// Associate synchronous driver queries with the object currently drawn.
// Collect only the first use of each program, never read extra GL state.
export function identifyPrograms(){
  const r=__game.renderer,gl=r.getContext(),draw=r.renderBufferDirect,log=gl.getProgramInfoLog;
  const start=performance.now(),uses=window.programUses=[];
  let mesh,material;
  r.renderBufferDirect=function(camera,scene,geometry,m,o){
    mesh=o;material=m;
    return draw.apply(this,arguments);
  };
  gl.getProgramInfoLog=function(program){
    const now=performance.now(),v=log.call(this,program),ms=performance.now()-now;
    const owner=r.info.programs.find(p=>p.program===program);
    const path=[];
    for(let o=mesh;o;o=o.parent)path.push(o.name||o.type);
    uses.push({at:now-start,ms,path,material:material?.name,type:material?.type,attributes:Object.keys(mesh?.geometry?.attributes||{}),
      vertices:mesh?.geometry?.attributes?.position?.count,source:mesh?.material?.name,id:owner?.id,key:owner?.cacheKey?.slice(0,180)});
    return v;
  };
}
