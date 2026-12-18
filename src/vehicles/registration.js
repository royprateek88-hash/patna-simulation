import * as THREE from 'three';

// A permutation of the seven-digit range. The stride is coprime to 9,000,000,
// so issuing a plate never needs a retry or an ever-growing set of retired IDs.
const span = 9000000;
let cursor = Math.floor(Math.random() * span);
let stride = Math.floor(Math.random() * span) | 1;
while (stride % 3 === 0 || stride % 5 === 0) stride += 2;
const parking = new Map();
export function issuePlate() {
  cursor = (cursor + stride) % span;
  return 1000000 + cursor;
}
export function vehiclePlate(v) {
  if (v.plateId) return v.plateId;
  // Only authored parking bays need a saved identity across district rebuilds.
  if (v.parked && v.key) {
    if (!parking.has(v.key)) parking.set(v.key, issuePlate());
    return (v.plateId = parking.get(v.key));
  }
  return (v.plateId = issuePlate());
}
export function plateLabel(id) {
  const s = String(id);
  return `PS ${s.slice(0, 3)}-${s.slice(3)}`;
}

// One shared strip of glyphs for the whole fleet. The map and bump textures
// remain shared even when a pooled car changes its occupant and registration.
let glyphs;
function glyphMap() {
  if (glyphs) return glyphs;
  const canvas = document.createElement('canvas');
  canvas.width = 128 * 14;
  canvas.height = 192;
  const g = canvas.getContext('2d');
  g.fillStyle = 'white';
  g.font = 'bold 166px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [...'0123456789PS- '].forEach((c, i) => g.fillText(c, i * 128 + 64, 102, 112));
  glyphs = new THREE.CanvasTexture(canvas);
  glyphs.flipY = false;
  return glyphs;
}

// Rectangles are expressed in top-down canvas coordinates, including the
// sideways EV texture island. Digit indices 0..10 correspond to PS 123-4567.
function layout(mat) {
  const data = mat.userData;
  if (data.plateIsland) {
    const [x, y, w, h] = data.plateIsland;
    return `vec2 p=(q*512.-vec2(${x}.,${y}.))/vec2(${w}.,${h}.);
      ${w < h ? 'p=vec2(p.y,1.-p.x);' : ''}
      float ink=printLine((p-vec2(.237,.25))/vec2(.63,.52),0,11);`;
  }
  if (mat.name === 'number_plate')
    return `float ink=printLine((q-vec2(.05,.01))/vec2(.90,.14),0,11)
    +printLine((q-vec2(.10,.30))/vec2(.80,.19),0,6)
    +printLine((q-vec2(.20,.51))/vec2(.60,.19),7,4);`;
  if (mat.name === 'Number_Plate') return 'float ink=printLine((q-vec2(.065,.17))/vec2(.87,.66),0,11);';
  if (data.plateBack)
    return `float ink=printLine((q-vec2(.03,.02))/vec2(.94,.46),0,6)
    +printLine((q-vec2(.15,.52))/vec2(.70,.46),7,4);`;
  return mat.name === 'hsrp_plate'
    ? 'float ink=printLine((q-vec2(.135,.14))/vec2(.82,.74),0,11);'
    : 'float ink=printLine((q-vec2(.03,.06))/vec2(.94,.88),0,11);';
}

const readGlyph = `
flat varying highp int plateNumber;
uniform sampler2D plateGlyphs;
float printLine(vec2 uv, int start, int count) {
  vec2 scale = vec2(float(count)/14.,1.);
  vec2 dx=dFdx(uv)*scale, dy=dFdy(uv)*scale;
  if(any(lessThan(uv,vec2(0.))) || any(greaterThanEqual(uv,vec2(1.)))) return 0.;
  float col=uv.x*float(count);
  int i=int(col)+start;
  int divisor=i==3?1000000:i==4?100000:i==5?10000:i==7?1000:i==8?100:i==9?10:1;
  int glyph=i==0?10:i==1?11:i==2?13:i==6?12:(plateNumber/divisor)%10;
  return textureGrad(plateGlyphs,vec2((float(glyph)+fract(col))/14.,uv.y),dx,dy).a;
}`;

function bind(material, id) {
  const body = layout(material);
  const light = material.userData.plateIsland?.[2] === 23;
  const code = `vec2 q=vec2(vMapUv.x,${material.map.flipY ? '1.-' : ''}vMapUv.y);
    ${body}
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(${light ? '.91' : '.006'}),ink);`;
  // These two-sided atlas shells have no inner skin. Apply lining after
  // cloning the registered material so the plate shader cannot overwrite it.
  const lining = material.userData.cabinLining;
  material.customProgramCacheKey = () => (lining ? 'lined:' : 'registration:') + code;
  material.onBeforeCompile = (shader) => {
    if (lining) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        if (!gl_FrontFacing) {
          diffuseColor.rgb = vec3(.018,.019,.021);
          metalnessFactor = 0.;
          roughnessFactor = .84;
        }`
      );
    }
    shader.uniforms.plateGlyphs = { value: glyphMap() };
    shader.uniforms.vehicleNumber = id;
    shader.vertexShader =
      'flat varying highp int plateNumber; uniform float vehicleNumber;\n' +
      shader.vertexShader.replace(
        '#include <color_vertex>',
        `
      #ifdef USE_INSTANCING_COLOR
        plateNumber=int(instanceColor.r);
        vColor.rgb=vec3(1.);
      #else
        #include <color_vertex>
        plateNumber=int(vehicleNumber);
      #endif`
      );
    shader.fragmentShader =
      readGlyph +
      '\n' +
      shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + code)
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1.-ink;'
        );
  };
}

// Parking row culling already compacts instanceColor with the transforms.
// Seven digits fit exactly in Float32. No extra draw or geometry per car.
const batched = new WeakMap();
export function plateBatch(mesh, vehicles) {
  const mat = mesh.material;
  if (!mat.userData.registration && !mat.userData.plateIsland) return null;
  if (!batched.has(mat)) {
    const copy = mat.clone();
    bind(copy, { value: 0 });
    batched.set(mat, copy);
  }
  mesh.material = batched.get(mat);
  const attr = (mesh.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(mesh.instanceMatrix.count * 3),
    3
  ));
  if (vehicles) vehicles.forEach((v, i) => attr.setX(i, vehiclePlate(v)));
  else attr.setUsage(THREE.DynamicDrawUsage);
  return attr;
}

export function assignPlates(root, plateId) {
  const number = { value: plateId };
  const materials = [];
  root.traverse((o) => {
    const source = o.material;
    if (!o.isMesh || !(source.userData.registration || source.userData.plateIsland)) return;
    const mat = (o.material = source.clone());
    mat.userData.registration = plateLabel(plateId);
    bind(mat, number);
    materials.push(mat);
  });
  return {
    set(id) {
      number.value = id;
      for (const mat of materials) mat.userData.registration = plateLabel(id);
    },
    dispose() {
      for (const mat of materials) mat.dispose();
    },
  };
}
