import * as THREE from 'three';

const profiles = new WeakMap();
export const portraitFor = material => profiles.get(material);

// Bind-pose landmarks in millimetres (eye height, half separation,
// eye depth, drop to lip seam), then atlas pixels (eye midpoint,
// half separation, lip Y). Keep IDs explicit as rosters may load partially.
const landmarks = {
  'patna-clerk': [1632,31,142,74,129,103,44,191],
  'patna-vendor': [1512,29,131,71,379,103,44,190],
  'patna-saree-shopper': [1372,28,139,59,630,102,46,194],
  'patna-shop-worker': [1425,28,124,62,880,108,42,192],
  'patna-traffic-officer': [1580,29,139,64,1132,106,42,190],
  'office-commuter': [1647,31,144,74,130,349,43,431],
  'office-administrator': [1436,28,124,61,381,353,41,439],
  'office-associate': [1386,28,119,60,632,351,42,441],
  'tea-vendor': [1567,30,137,71,882,349,41,439],
  'snack-vendor': [1544,30,134,70,1135,348,42,431],
  'retired-teacher': [1400,28,145,60,129,600,43,692],
  'retired-clerk': [1515,29,130,69,383,593,45,689],
  'traffic-constable': [1708,32,146,74,633,600,43,683],
  'beat-constable': [1434,28,123,61,883,604,40,689],
  'market-shopper': [1434,28,129,61,1136,603,42,688],
  'riverfront-walker': [1540,30,138,70,128,851,43,936],
  'neighbourhood-parent': [1562,30,136,70,382,850,42,936],
  man_tshirt: [1616,30,107,64,630,850,42,935],
  man_kurta: [1608,30,102,68,882,850,42,933],
  woman_saree: [1439,28,80,54,1133,852,41,935],
  man_pattern: [1592,30,104,62,131,1108,44,1191],
  woman_office: [1470,28,114,55,381,1110,41,1198],
  man_plain: [1618,30,104,63,631,1102,42,1187],
  man_kurta2: [1572,30,110,65,880,1106,45,1188],
  hero: [1592,30,104,62,1134,1105,42,1191],
};

export function portraitShader(shader, profile, expression, acting) {
  if (acting) shader.uniforms.acting = {value:acting};
  const {map, rig, tile, sculpted} = profile;
  Object.assign(shader.uniforms, {
    portraits:{value:map}, landmarks:{value:rig}, tile:{value:tile},
    expression:{value:expression}, sculpted:{value:sculpted}, spectacles:{value:profile.spectacles},
  });
  shader.vertexShader = `varying vec3 facePoint;
    #if !defined(USE_SKINNING) && !defined(CROWD_POSE)
      attribute vec3 faceRest;
    #endif
  ` + shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    #if defined(USE_SKINNING) || defined(CROWD_POSE)
      facePoint = position;
    #else
      facePoint = faceRest;
    #endif`);
  shader.fragmentShader = `varying vec3 facePoint;
    uniform sampler2D portraits;
    uniform vec4 landmarks, tile;
    uniform vec3 expression;
    ${acting ? 'uniform vec4 acting;' : ''}
    uniform bool sculpted, spectacles;
  ` + shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    vec3 mm = facePoint * 1000. - vec3(0.,landmarks.x,landmarks.z);
    vec2 p = vec2(mm.x / landmarks.y, -mm.y / landmarks.w);
    float weight = smoothstep(-60.,-18.,mm.z)
      * (1.-smoothstep(1.48,2.23,abs(p.x)))
      * smoothstep(-.85,-.48,p.y)*(1.-smoothstep(1.26,1.68,p.y));
    // Keep the office worker's spectacle frames in front of her skin.
    if (spectacles) weight *= 1.-smoothstep(10.,16.,mm.z);
    vec2 eye = vec2((abs(mm.x)-landmarks.y)/15.,mm.y/6.);
    float socket = length(eye);
    ${acting ? `
    // Atlas coordinates are relative to the eyes and mouth, independent of face size.
    float lips = 1.-smoothstep(.35,1.,length(vec2(p.x, (p.y-1.)*3.)));
    p.y += acting.z * .075 * (1.-smoothstep(.08,.32,abs(p.y+.22)))
      * smoothstep(.15,.65,abs(p.x));
    p.y += acting.y * .19 * lips * abs(p.x);
    p.x *= 1.+acting.w*.23*lips;
    vec2 mouth = vec2(p.x/.48,(p.y-1.)/(.012+.076*acting.x));
    p.y -= clamp(mouth.y,-1.,1.)*.065*acting.x*lips;
    ` : ''}
    vec2 pixel = tile.xy + p * vec2(tile.z,tile.w-tile.y);
    if (!sculpted) pixel -= expression.xy * 44. * (1.-smoothstep(.4,1.,socket));
    vec3 paint = texture2D(portraits,pixel/1254.).rgb;
    if (sculpted) {
      // Keep the moving eyeballs and authored eyelid folds visible.
      paint = mix(diffuseColor.rgb*vec3(.54,.44,.41),paint,smoothstep(.88,1.48,socket));
      paint *= 1.-.78*(1.-smoothstep(.7,2.8,abs(mm.y+landmarks.w)))
        *(1.-smoothstep(3.,10.,mm.z))*(1.-smoothstep(12.,21.,abs(mm.x)));
    } else if (expression.z > .001) {
      // Single-mesh characters have no eyelid morph. Close from above
      // with adjacent skin and a thin lash line along the moving edge.
      float edge = 1.8 - 2.45 * expression.z;
      float lid = smoothstep(edge-.22,edge+.1,eye.y)*(1.-smoothstep(.98,1.42,socket));
      vec3 skin = texture2D(portraits,(tile.xy+vec2(p.x*tile.z,16.))/1254.).rgb;
      paint = mix(paint,skin*(.84-.62*(1.-smoothstep(0.,.32,abs(eye.y-edge)))),lid);
    }
    ${acting ? `
    paint = mix(paint,vec3(.046,.009,.009),smoothstep(.03,.24,acting.x)
      * (1.-smoothstep(.68,1.15,length(mouth))));
    ` : ''}
    diffuseColor.rgb = mix(diffuseColor.rgb,paint,weight);
  `);
}

function bind(material, profile, expression = new THREE.Vector3(), acting) {
  profiles.set(material,profile);
  const original = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    original.call(material,shader);
    portraitShader(shader,profile,expression,acting);
  };
  material.customProgramCacheKey = () => acting ? 'portrait-story' : profile.sculpted ? 'portrait-skin' : 'portrait-base';
}

// The fitted sleeves compress against the upper arm during a raised-hand
// gesture. Leave clearance beneath the fabric, tapering to zero at the
// neckline and before the short cuff. Work once in the rest pose.
function fitShoulders(mesh, eyeHeight) {
  const {position,normal}=mesh.geometry.attributes;
  const p=position.clone();
  const {smoothstep}=THREE.MathUtils;
  for (let i=0;i<p.count;i++) {
    const x=Math.abs(p.getX(i)), drop=eyeHeight-p.getY(i);
    const amount=.016*smoothstep(x,.049,.073)*(1-smoothstep(x,.185,.221))
      * smoothstep(drop,.079,.116)*(1-smoothstep(drop,.31,.38));
    if (amount) p.setXYZ(i,p.getX(i)-amount*normal.getX(i),
      p.getY(i)-amount*normal.getY(i),p.getZ(i)-amount*normal.getZ(i));
  }
  mesh.geometry.setAttribute('position',p);
}

export function applyPortrait(tpl, map) {
  const data = landmarks[tpl.name];
  if (!map || !data) return;
  const sculpted = !!tpl.pedestrian;
  const profile = tpl.portrait = { map, sculpted, spectacles:tpl.name==='woman_office',
    rig:new THREE.Vector4().fromArray(data), tile:new THREE.Vector4().fromArray(data,4) };
  const remove = [], seen = new Set();
  tpl.root.traverse(m => {
    if (!m.isSkinnedMesh) return;
    const mat=m.material;
    if (mat.name==='NPC_Eyebrows' || (mat.name==='NPC_Hairline' && tpl.name==='patna-vendor')) remove.push(m);
    if (mat.name==='NPC_Skin' && (tpl.name==='patna-vendor' || tpl.name==='patna-shop-worker')) {
      fitShoulders(m,data[0]/1000);
    }
    if (sculpted ? mat.name!=='NPC_Skin' : tpl.name==='woman_saree' && !mat.name.startsWith('AvatarHead')) return;
    if (seen.has(mat)) return;
    seen.add(mat);
    if (sculpted) mat.color.multiply(new THREE.Color(.78,.69,.61));
    bind(mat,profile);
  });
  remove.forEach(m=>m.removeFromParent());
}

export function animatePortrait(avatar) {
  const matches = m => portraitFor(m.material) === avatar.tpl.portrait;
  const mesh = (avatar.tpl.story && avatar.meshes.find(m=>matches(m) && m.material.name==='Crowd atlas'))
    || avatar.meshes.find(matches);
  if (!mesh) return;
  avatar.gaze = new THREE.Vector3();
  avatar.eyeMaterial = mesh.material = mesh.material.clone();
  if (avatar.tpl.story) avatar.acting = new THREE.Vector4(0,0,0,0);
  bind(mesh.material,avatar.tpl.portrait,avatar.gaze,avatar.acting);
}
