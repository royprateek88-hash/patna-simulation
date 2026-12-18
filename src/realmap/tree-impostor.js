import * as THREE from 'three';
import { leafLight } from './leaf-light.js';
import { treeViews } from './tree-views.js';

// Complementary screen-door coverage keeps the two representations from
// stacking at full brightness. Use the same stable pixel mask on both.
export function treeTransition(shader, far) {
  if (far) {
    shader.vertexShader = 'attribute float nearWeight; varying float vFade;\n' +
      shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n vFade = nearWeight;');
  }
  shader.fragmentShader = 'varying float vFade;\n' + shader.fragmentShader
    .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
      float treeNoise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      if (treeNoise ${far ? '<' : '>='} vFade) discard;`);
}

// Each view is baked around the same model-space centre and at the same scale.
// Orient the card in that view's basis, including from directly above in drone mode.
export function treeImpostor(kinds, texture) {
  const shapes = kinds.map(k => treeViews[k.name]);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial({map:texture, alphaTest:.36, alphaToCoverage:true, roughness:1});
  material.onBeforeCompile = shader => {
    leafLight(shader);
    treeTransition(shader, true);
    shader.uniforms.treeShape = {value:shapes.map(({center,side}) => new THREE.Vector4(...center,side))};
    shader.vertexShader = 'attribute float treeKind; uniform vec4 treeShape[5];\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      vec4 shape = treeShape[int(treeKind)];
      vec3 treeCenter = shape.xyz;
      vec3 origin = (instanceMatrix * vec4(treeCenter,1.)).xyz;
      vec3 viewRay = cameraPosition - origin;
      mat3 basis = mat3(instanceMatrix);
      vec3 axisScale = max(vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])),vec3(.000001));
      vec3 ray = (viewRay * basis) / axisScale;
      ray.y = max(0.,ray.y);
      ray /= max(.00001,dot(abs(ray),vec3(1.)));
      vec2 cell = clamp(floor((vec2(ray.x+ray.z, ray.x-ray.z)+1.)*2.+.5),0.,4.);
      vec2 lattice = cell*.5-1.;
      vec2 xz = vec2(lattice.x+lattice.y,lattice.x-lattice.y)*.5;
      vec3 normal = normalize(vec3(xz.x,1.-abs(xz.x)-abs(xz.y),xz.y));
      vec3 right = normal.y>.999 ? vec3(1.,0.,0.) : normalize(cross(vec3(0.,1.,0.),normal));
      vec3 transformed = treeCenter + (right*position.x + cross(normal,right)*position.y)*shape.w;
      vec2 atlasTile=vec2(mod(treeKind,3.),floor(treeKind/3.));
      vMapUv=(atlasTile+(cell+clamp(uv,.005,.995))*.2)/vec2(3.,2.);
    `).replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);');
  };
  return material;
}
