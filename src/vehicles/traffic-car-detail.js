import * as THREE from 'three';

// Coordinates are in the source atlas, normalized to a 512px square. Body and
// window islands share the albedo atlas, so they need separate surface responses.
const ATLASES = {
  hatch: {
    glass: [[108,62,273,112], [76,97,159,158], [278,117,329,159],
      [109,223,261,264], [80,253,145,309], [287,265,331,310],
      [128,358,277,390], [113,378,171,434], [291,388,330,434],
      [385,99,450,153], [425,123,470,260], [380,255,431,300]],
    plate: [386,384,126,49],
  },
  sedan: {
    glass: [[114,55,253,104], [39,98,124,140], [213,97,260,141],
      [121,202,257,232], [87,225,145,274], [224,227,276,275],
      [118,321,243,355], [89,350,127,393], [212,344,257,393],
      [468,136,512,211], [444,209,471,338], [472,323,512,382]],
    plate: [389,0,123,50],
  },
  suv: {
    glass: [[128,51,306,85], [117,80,179,135], [326,81,373,138],
      [124,186,298,224], [105,210,153,272], [295,208,336,274],
      [126,321,279,354], [106,348,150,404], [275,364,302,404],
      [428,82,465,226], [463,210,512,255], [472,36,512,67]],
    plate: [383,356,129,48],
  },
  ev: {
    glass: [[110,54,285,92], [421,75,506,131],
      [54,172,236,212], [418,242,505,312],
      [80,380,220,412], [414,431,503,490]],
    plate: [252,416,23,96],
  },
};

const atlasFor = name => {
  if (/^Traffic_Hatchback_01/i.test(name)) return ATLASES.hatch;
  if (/^Traffic_Luxury_01/i.test(name)) return ATLASES.sedan;
  if (/^Traffic_SUV_01/i.test(name)) return ATLASES.suv;
  if (/^traffic_ev_01_body/i.test(name)) return ATLASES.ev;
  return null;
};
const between = (x, y, [left, top, right, bottom]) =>
  x >= left && y >= top && x <= right && y <= bottom;
const smooth = THREE.MathUtils.smoothstep;
const materials = new WeakMap();
const surfaceMaps = new WeakMap();

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function copyUV(texture, source) {
  texture.flipY = source.flipY;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  texture.repeat.copy(source.repeat);
  texture.offset.copy(source.offset);
  texture.anisotropy = 8;
  return texture;
}

// The traffic mesh and the detailed cabin share a registration across takeovers.
function registration(ctx, atlas, scaleX, scaleY) {
  const [x, y, width, height] = atlas.plate;
  const ev = atlas === ATLASES.ev;
  const w = ev ? height : width, h = ev ? width : height;
  ctx.save();
  ctx.scale(scaleX, scaleY);
  ctx.translate(x + (ev ? width : 0), y);
  if (ev) ctx.rotate(Math.PI / 2);
  ctx.fillStyle = ev ? '#246246' : '#e3e4df';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = ev ? '#e6e9e2' : '#555b5f';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.roundRect(w * .11, h * .17, w * .78, h * .66, h * .06);
  ctx.stroke();
  ctx.fillStyle = '#215c92';
  ctx.fillRect(w * .137, h * .205, w * .084, h * .59);
  ctx.fillStyle = '#f7fbff';
  ctx.font = `bold ${h * .15}px Arial, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText('SIM', w * .179, h * .56, w * .078);
  ctx.restore();
}

// Repaint the shared atlas once on load, never per frame or per traffic instance.
const printed = new WeakSet();
export function printTrafficPlate(material) {
  const atlas = atlasFor(material.name);
  const texture = material.map;
  if (!atlas || !texture?.image || texture.isCompressedTexture) return;
  material.userData.plateIsland = atlas.plate;
  if (printed.has(texture.source)) return;
  const { width, height } = texture.image;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(texture.image, 0, 0);
  registration(ctx, atlas, width / 512, height / 512);
  texture.image = canvas;
  texture.needsUpdate = true;
  printed.add(texture.source);
}

function bodyTextures(source, atlas) {
  const { width, height } = source.image;
  const canvas = makeCanvas(width, height), mask = makeCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const target = mask.getContext('2d');
  ctx.drawImage(source.image, 0, 0);
  const albedo = ctx.getImageData(0, 0, width, height);
  const reuseMask = surfaceMaps.get(source.image);
  if (!reuseMask) {
    const surface = target.createImageData(width, height);
    const [px, py, pw, ph] = atlas.plate;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const ax = x * 512 / width, ay = y * 512 / height;
      const r = albedo.data[i], g = albedo.data[i + 1], b = albedo.data[i + 2];
      const light = Math.max(r, g, b);
      const isPlate = ax >= px && ay >= py && ax < px + pw && ay < py + ph;
      const glass = atlas.glass.some(zone => between(ax, ay, zone))
        ? (1 - smooth(light, 95, 144)) * (1 - smooth(light - Math.min(r, g, b), 21, 50))
        : 0;
      const paint = (1 - glass) * smooth(light, 39, 93);
      // R: clearcoat, G: roughness, B: metalness (the standard glTF packing).
      surface.data[i] = isPlate ? 16 : 235 * glass + 182 * paint;
      surface.data[i + 1] = isPlate ? 106 : 157 - 118 * glass - 86 * paint;
      surface.data[i + 2] = isPlate ? 5 : 26 * paint;
      surface.data[i + 3] = 255;
      // Lift the baked shadow slightly in the surrounding paint. The sky and
      // clearcoat now provide the distinct highlight rather than the albedo.
      const matteLift = 8 * paint * (1 - smooth(light, 75, 160));
      for (let c = 0; c < 3; c++) {
        albedo.data[i + c] = albedo.data[i + c] * (1 - .31 * glass) + matteLift;
      }
    }
    ctx.putImageData(albedo, 0, 0);
    target.putImageData(surface, 0, 0);
    const pbr = copyUV(new THREE.CanvasTexture(mask), source);
    surfaceMaps.set(source.image, { pbr, paint: albedo });
  } else {
    ctx.putImageData(reuseMask.paint, 0, 0);
  }
  registration(ctx, atlas, width / 512, height / 512);
  const map = copyUV(new THREE.CanvasTexture(canvas), source);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, pbr: surfaceMaps.get(source.image).pbr };
}

export function detailTrafficBody(material) {
  const atlas = atlasFor(material.name);
  if (!atlas || !material.map?.image) return material;
  if (!materials.has(material)) {
    const { map, pbr } = bodyTextures(material.map, atlas);
    materials.set(material, new THREE.MeshPhysicalMaterial({
      name: material.name, map, alphaMap: material.alphaMap, alphaTest: material.alphaTest, color: material.color, side: material.side,
      roughness: 1, roughnessMap: pbr, metalness: 1, metalnessMap: pbr,
      clearcoat: 1, clearcoatMap: pbr, clearcoatRoughness: .18, envMapIntensity: 1.28,
    }));
    materials.get(material).userData.cabinLining = material.userData.cabinLining;
    materials.get(material).userData.plateIsland = atlas.plate;
  }
  return materials.get(material);
}

let tyreGeometry, tyreMaterial;
export function detailTrafficTyre(radius, width) {
  if (!tyreGeometry) {
    // Normalized profile across the tyre. The curved shoulder catches light and
    // the centre opening leaves the model's rim and hub visible.
    const profile = [
      [.66,-.512], [.77,-.527], [.87,-.509], [.944,-.448], [.983,-.348],
      [1.013,-.21], [1.019,-.08], [1.019,.08], [1.013,.21],
      [.983,.348], [.944,.448], [.87,.509], [.77,.527], [.66,.512],
    ];
    tyreGeometry = new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 56)
      .rotateZ(-Math.PI / 2);

    // A repeatable asymmetric tread with two drainage channels and short sipes.
    // Single low-amplitude bump texture shared by all the detailed tyres.
    const tread = makeCanvas(256, 128), ctx = tread.getContext('2d');
    ctx.fillStyle = '#9b9b9b'; ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#4c4c4c';
    for (const y of [47, 79]) ctx.fillRect(0, y, 256, 2);
    ctx.strokeStyle = '#676767'; ctx.lineWidth = 1.3;
    for (let x = -16; x < 256; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 38); ctx.lineTo(x + 4, 47); ctx.lineTo(x + 1, 55);
      ctx.moveTo(x + 4, 70); ctx.lineTo(x + 8, 79); ctx.lineTo(x + 4, 88);
      ctx.stroke();
    }
    const bumpMap = new THREE.CanvasTexture(tread);
    bumpMap.anisotropy = 8;
    tyreMaterial = new THREE.MeshStandardMaterial({
      color: 0x242523, roughness: .86, metalness: 0, bumpMap, bumpScale: .0014,
    });
  }
  const tyre = new THREE.Mesh(tyreGeometry, tyreMaterial);
  tyre.scale.set(width, radius, radius);
  tyre.castShadow = true;
  tyre.receiveShadow = true;
  return tyre;
}

// Preserve the atlas's bulb housings, reflector patterns and red/clear lenses.
export function detailTrafficLamp(lens, original) {
  lens.color.setHex(0xffffff);
  lens.map = original.map;
  lens.emissiveMap = original.map;
  lens.roughness = .24;
  lens.metalness = .16;
}

// Traced window boundaries in the four shared atlases. The front and back
// islands on the mirrored cars end at the body centreline.
const windows = new Map([
  ['Bolero', [
    'M129 141H238L236 177H131Z M72 452H199L204 498Q136 507 67 498Z',
    'M8 218L44 209V268H8Z M8 286H43V341H8Z M8 357H43V420L8 403Z',
    'M190 209L226 218V269H190Z M190 286H225V341H190Z M190 357H225V405L190 421Z',
  ]],
  [ATLASES.hatch, [
    'M120 67L194 74L199 106Q163 102 120 67Z M207 75L265 79Q263 110 236 107L211 107Z',
    'M83 102L151 117L149 157L80 157Z M284 122H316L323 158H284Z',
    'M120 228H188L193 257H158Q146 257 120 228Z M202 229H255L254 257H204Z',
    'M87 258L135 269V309H84Z M293 309V279Q293 270 303 270H317V309Z',
  ]],
  [ATLASES.ev, [
    'M201 58H281V87H236Z M291 59H306L304 86H291Z',
    'M436 79H498V126H436Z M342 66H417V85H342Z',
    'M87 380L151 386L155 408Q121 404 87 380Z M158 387L209 391Q194 409 162 409Z',
    'M414 447Q414 438 424 438H488Q499 438 498 449L493 487H418Z M290 389H371V412H290Z',
  ]],
  [ATLASES.sedan, [
    'M130 215L144 207H152V226Z M157 207H194L192 229H165L157 226Z M209 207H252L226 225L205 229Z',
    'M232 238L269 232V278H231Z M101 232L136 237V278H99Z',
    'M126 329H141V343Z M146 329H171L172 352Q157 350 146 345Z M185 329H229Q213 351 184 352Z',
    'M220 360L249 352V393H220Z M95 354L122 358V393H95Z',
  ]],
  [ATLASES.suv, [
    'M155 56L214 60L217 80Q180 77 155 56Z M224 61L281 65Q257 79 226 80Z',
    'M128 78L172 93V138H124Z M327 104H345L350 111V140H327Z',
  ]],
]);
const masks = new Map();
export function glazeTrafficCar(root, bolero = false) {
  const panels = [];
  root.traverse(mesh => {
    if (!mesh.isMesh || (bolero && !mesh.name.includes('body_Bolero'))) return;
    const atlas = bolero ? 'Bolero' : atlasFor(mesh.material.name);
    if (!atlas || !mesh.material.map) return;
    if (!masks.has(atlas)) {
      const mask = (invert) => {
        const c = makeCanvas(1024,1024), ctx = c.getContext('2d');
        const size = bolero ? 620 : 512;
        ctx.scale(1024/size,1024/size);
        ctx.fillStyle = invert ? 'white' : 'black';
        ctx.fillRect(0,0,size,size);
        ctx.fillStyle = invert ? 'black' : 'white';
        for (const path of windows.get(atlas)) ctx.fill(new Path2D(path));
        return copyUV(new THREE.CanvasTexture(c),mesh.material.map);
      };
      const pane = new THREE.MeshStandardMaterial({
        name:'Clear cabin pane', color:0xc6dbe0, transparent:true, opacity:.105, alphaTest:.048,
        depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true, roughness:.055,
        alphaMap:mask(false),envMapIntensity:1.4,
      });
      masks.set(atlas,{body:mask(true),pane});
    }
    const {body,pane} = masks.get(atlas);
    const paint = mesh.material.clone();
    if (bolero) {
      paint.roughness = .57;
      paint.metalness = .22;
      paint.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          if (!gl_FrontFacing) diffuseColor.rgb = vec3(.022);
        `);
      };
    }
    paint.alphaMap=body;
    paint.alphaTest=.5;
    paint.side=THREE.DoubleSide;
    paint.userData.cabinLining = true;
    mesh.material=paint;
    const glazing=mesh.clone(false);
    glazing.name='clear_pane';
    glazing.material=pane;
    panels.push([mesh.parent,glazing]);
  });
  for (const [parent,mesh] of panels) parent.add(mesh);
  return panels.length>0;
}
