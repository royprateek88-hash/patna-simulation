import { WU } from '../env/wet.js';

// The fleet meshes use metres in the vehicle frame. Keep road spray attached
// to the panels through turns and instance transforms, with no extra passes.
function coat(shader) {
  shader.uniforms.bodyWet = WU.uWetW;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 bodyPoint;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nbodyPoint=position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 bodyPoint;
      uniform float bodyWet;
      float panelHash(vec2 uv) {
        vec3 p=fract(uv.xyx*vec3(.1031,.103,.0973));
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float nearBody=1.-smoothstep(12.,44.,length(vViewPosition));
      float along=bodyPoint.z+bodyPoint.x*.71;
      vec2 panelUV=vec2(along,bodyPoint.y);
      float footprint=length(fwidth(panelUV));
      float grit=panelHash(floor(panelUV*vec2(135.,210.)));
      float flecks=(grit-.5)*(1.-smoothstep(.002,.012,footprint));
      float lowerPanel=1.-smoothstep(.23,.82,bodyPoint.y+.035*sin(along*8.)+.12*flecks);
      float dust=lowerPanel*(.15+.12*flecks)*nearBody;
      vec3 sediment=mix(vec3(.215,.153,.092),vec3(.061,.046,.034),bodyWet);
      diffuseColor.rgb=mix(diffuseColor.rgb,sediment,dust);
      diffuseColor.rgb*=1.+flecks*.032*nearBody;`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.65,dust*1.8);
      roughnessFactor=mix(roughnessFactor,.18,bodyWet*.46);`)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness=clamp(material.clearcoatRoughness+dust*.86+
          .022*nearBody*(.5+flecks)-bodyWet*.018,.052,.48);
        material.clearcoat*=1.-dust*1.9;
      #endif`);
}

export function roadPaint(material) {
  material.onBeforeCompile=coat;
  material.customProgramCacheKey=()=> 'vehicle-road-paint-1';
  return material;
}

// THREE.Material.clone does not retain custom shader callbacks.
export function copyFinish(source) {
  const m=source.clone();
  m.onBeforeCompile=source.onBeforeCompile;
  m.customProgramCacheKey=source.customProgramCacheKey;
  return m;
}
