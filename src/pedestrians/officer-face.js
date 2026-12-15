import * as THREE from 'three';

// The reference was made against an orthographic render of this rig,
// 216 mm square, centred at 1.61 m. Coordinates come from the rest mesh,
// before skinning and eyelid morphs, so expressions carry the detail along.
export function faceShader(shader, map) {
  shader.uniforms.officerAlbedo = { value:map };
  shader.vertexShader = 'varying vec3 officerRest;\n' + shader.vertexShader.replace(
    '#include <uv_vertex>', '#include <uv_vertex>\n officerRest = position;');
  shader.fragmentShader = 'varying vec3 officerRest; uniform sampler2D officerAlbedo;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    vec3 mm = (officerRest - vec3(0., 1.61, 0.)) * 1000.;
    vec2 uvFace = vec2(.5) + vec2(mm.x, -mm.y) / 216.;
    float jaw = smoothstep(-99.,-67.,mm.y);
    float edge = 1.-smoothstep(51.,73.,abs(mm.x));
    float front = smoothstep(69.,117.,mm.z) * edge * jaw * (1.-smoothstep(64.,83.,mm.y));
    // Register the mouth seam and nose independently of the brow.
    uvFace.y -= .017 * smoothstep(.47,.74,uvFace.y);
    // Never project a pupil onto the eyelids. Reserve the inner orbital
    // area for the moving eyes and the lids of the original mesh.
    vec2 eye = vec2((abs(mm.x)-30.8)/16.,(mm.y-21.5)/6.);
    float socket = length(eye);
    float mask = smoothstep(.86,1.36,socket);
    vec3 ink = texture2D(officerAlbedo,uvFace).rgb;
    vec3 lid = diffuseColor.rgb * vec3(.52,.42,.39);
    float rim = 1.-smoothstep(.24,.86,abs(eye.y-.23+.15*eye.x));
    lid *= 1.-.41*rim;
    vec3 complexion = mix(lid,ink*vec3(.97,.97,.96),mask);
    // Keep the inner mouth in shade where the lips part.
    float lip = 1.-smoothstep(.7,2.9,abs(mm.y+52.3));
    float inner = (1.-smoothstep(145.,151.,mm.z))*(1.-smoothstep(13.,22.,abs(mm.x)));
    complexion *= 1.-.91*lip*inner;
    diffuseColor.rgb = mix(diffuseColor.rgb,complexion,front);
    `);
}

// Independent uniforms per active avatar. The GPU moves the iris on the
// corneal surface inside the original socket, leaving its rim in place.
export function createOfficerEyes(avatar) {
  const eye = (avatar.adultNear ?? avatar.meshes).find(m=>m.material.name==='NPC_Eyes');
  if (!eye) return;
  const material = eye.material = eye.material.clone();
  const gaze = new THREE.Vector2();
  // The original pedestrian pack uses a different UV island for each
  // eye. Locate both irises in rest space on these meshes.
  const split = avatar.tpl?.portrait && !avatar.tpl.adults;
  material.roughness = .32;
  material.onBeforeCompile = shader => {
    shader.uniforms.look = {value:gaze};
    if (split) {
      shader.uniforms.eyeRig={value:avatar.tpl.portrait.rig};
      shader.vertexShader = 'varying vec2 orbit; uniform vec4 eyeRig;\n' + shader.vertexShader.replace(
        '#include <uv_vertex>', `#include <uv_vertex>
          orbit=(position.xy*1000.-vec2(sign(position.x)*eyeRig.y,eyeRig.x))/31.;`);
    }
    shader.fragmentShader = (split ? 'varying vec2 orbit;\n' : '')+'uniform vec2 look;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 local = ${split ? 'orbit' : '(vMapUv - .5) * vec2(1.15,1.14)'};
      vec2 offset = local - look;
      float r = length(offset);
      vec3 iris = ${split ? `mix(vec3(.063,.029,.014) * smoothstep(.057,.092,r),
        vec3(.64,.56,.5),smoothstep(.163,.19,r))` : 'texture2D(map, clamp(offset+.5,0.,1.)).rgb'};
      // Tint the sclera near the lid and keep a small corneal catchlight.
      float lid = smoothstep(-.12,.16,local.y);
      iris *= mix(vec3(.31,.24,.22),vec3(.86,.80,.77),lid);
      iris *= 1.-.58*smoothstep(.23,.45,abs(local.x));
      iris *= mix(.70,.95,smoothstep(.15,.24,r));
      iris += vec3(.64,.74,.84)*exp(-2300.*dot(offset+vec2(.047,.056),offset+vec2(.047,.056)));
      diffuseColor.rgb *= iris;
    `);
  };
  material.customProgramCacheKey = ()=>split ? 'street-eyes' : 'constable-eye-v1';
  avatar.gaze = gaze;
  avatar.eyeMaterial = material;
}

const {clamp, damp, smoothstep} = THREE.MathUtils;
export function lookAtTraffic(a, target, dt, phase) {
  // Short saccades lead a slower, acceleration-limited neck turn. Looking
  // across the road shouldn't snap the neck when traffic changes direction.
  const t=a.gt + phase*13;
  const yaw=clamp(target,-1.02,1.02);
  let left=Math.min(dt,.25);
  while (left>1e-8) {
    const step=Math.min(left,1/120);
    const acceleration=clamp(100*(yaw-a.hy)-20*a.turnRate,-21,21);
    a.turnRate=clamp(a.turnRate+acceleration*step,-2.55,2.55);
    a.hy=clamp(a.hy+a.turnRate*step,-1.05,1.05);
    // The upper body follows a sustained look, not every eye dart.
    a.shoulderYaw=damp(a.shoulderYaw,a.hy*.18,4,step);
    left-=step;
  }
  if (a.gaze) {
    const shift=.008*Math.tanh(9*Math.sin(t*2.3+.7*Math.sin(t)));
    a.gaze.x=damp(a.gaze.x,clamp((yaw-a.hy)*.38+shift,-.105,.105),28,dt);
    a.gaze.y=damp(a.gaze.y,.003+.009*Math.sin(t*1.8)+.006*Math.sin(t*4.2),16,dt);
  }
}

export function officerBlink(t) {
  // Four unevenly spaced closures, each with a faster downstroke.
  const phase=t%15.7;
  const d=phase>=12.84 ? phase-12.84 : phase>=8.25 ? phase-8.25 : phase>=4.9 ? phase-4.9 : phase;
  return smoothstep(d,0,.068)*(1-smoothstep(d,.08,.209));
}
