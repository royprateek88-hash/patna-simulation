import { WU } from '../env/wet.js';

// Limit grazing reflections on cutout foliage, including distant canopy cards.
export function leafLight(sh) {
  sh.uniforms.leafWet = WU.uWetW;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float leafWet;')
    .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      normal = normalize(vNormal);
      #if NUM_DIR_LIGHTS > 0
        vec3 sun = directionalLights[0].direction;
        float through = max(0., -dot(normal, sun));
        normal = normalize(normal + sun * .38);
        diffuseColor.rgb *= mix(vec3(1.), vec3(1.16, 1.23, .92), through);
      #endif`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .57, leafWet);
      diffuseColor.rgb *= 1. - .16 * leafWet;`)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      material.specularColor = vec3(.013 + .009 * leafWet);
      material.specularF90 = .026 + .023 * leafWet;`);
}
