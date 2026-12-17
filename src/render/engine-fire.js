import * as THREE from 'three';

// One shared dynamic billboard batch, with a bounded pool. Older particles
// stay in world space as the vehicle moves away. No textures to download.
export function engineFire(scene) {
  const capacity = 192;
  const geo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  geo.setIndex(quad.index);
  geo.setAttribute('position', quad.attributes.position);
  const centers = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(
    THREE.DynamicDrawUsage
  );
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    THREE.DynamicDrawUsage
  );
  geo.setAttribute('centerLife', centers);
  geo.setAttribute('shape', shape);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `
      attribute vec3 centerLife;
      attribute vec4 shape;
      varying vec2 local;
      varying vec4 params;
      void main(){
        params=shape;
        local=position.xy*2.;
        vec4 view=modelViewMatrix*vec4(centerLife,1.);
        view.xy+=position.xy*shape.xy;
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `
      varying vec2 local;
      varying vec4 params;
      void main(){
        vec2 p=local;
        float age=params.z;
        float kind=params.w;
        float wave=sin(7.*p.y-12.*age)*.095+cos(9.*p.x+7.*age)*.055;
        bool flame=kind>1.5;
        if(flame)p.x=p.x*(1.1+.6*p.y)+wave;
        float a=1.-smoothstep(.08,1.,length(p)+wave*.6);
        vec3 rgb=flame ? mix(vec3(1.8,.106,.006),vec3(3.,1.5,.15),a*(1.-age))
          : mix(vec3(.39),vec3(.032,.029,.028),kind);
        gl_FragColor=vec4(rgb,a*(1.-age)* (flame?.96:.45));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'Engine smoke and flame';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 6;
  scene.add(mesh);
  const pool = Array.from({ length: capacity }, () => ({ life: 0 }));
  let next = 0,
    seq = 0;
  function emit(car, kind) {
    mesh.visible = true;
    const p = pool[next++ % capacity],
      flame = kind === 2;
    const angle = ++seq * 2.39996;
    const side = car.dims.W * 0.21 * Math.cos(angle);
    const nose = car.type === 'bike' ? 0 : car.dims.L * 0.33;
    const s = Math.sin(car.yaw),
      c = Math.cos(car.yaw);
    p.x = car.x + s * nose + c * side;
    p.z = car.z + c * nose - s * side;
    p.y = car.y + car.dims.H * 0.52;
    p.life = p.max = flame ? 0.44 + 0.12 * Math.cos(angle) : 1.95 + 0.5 * Math.sin(angle);
    p.dx = (car.wreck?.vx ?? car.vx ?? s * car.speed) * 0.12 + 0.44 * Math.cos(angle);
    p.dz = (car.wreck?.vz ?? car.vz ?? c * car.speed) * 0.12 + 0.42 * Math.sin(angle);
    p.kind = kind;
    p.angle = angle;
    p.owner = car;
    p.condition = car.condition;
  }
  return {
    source(car, state, dt) {
      const fire = state === 'fire';
      car.plumeTime = (car.plumeTime || 0) + dt;
      const rate = fire ? 0.039 : state === 'heavy' ? 0.08 : 0.14;
      if (car.plumeTime < rate) return;
      car.plumeTime %= rate;
      emit(car, state === 'smoke' ? 0 : 1);
      if (fire) {
        emit(car, 2);
        emit(car, 2);
      }
    },
    update(dt) {
      if (!mesh.visible) return;
      let n = 0;
      for (const p of pool) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0 || p.owner.condition !== p.condition) {
          p.life = 0;
          p.owner = p.condition = null;
          continue;
        }
        const age = 1 - p.life / p.max,
          flame = p.kind === 2;
        p.x += (p.dx * (1 - age) + 0.25) * dt;
        p.z += p.dz * (1 - age) * dt;
        p.y += dt * (flame ? 1.8 : 1.34);
        centers.setXYZ(n, p.x, p.y, p.z);
        const size = flame ? 0.49 + 0.12 * Math.sin(p.angle + age * 9) : 0.45 + age * 2.3;
        shape.setXYZW(n++, size, flame ? size * 2.6 : size, age, p.kind);
      }
      mesh.visible = n > 0;
      geo.instanceCount = n;
      if (n) centers.needsUpdate = shape.needsUpdate = true;
    },
  };
}
