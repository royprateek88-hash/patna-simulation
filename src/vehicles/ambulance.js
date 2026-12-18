import * as THREE from 'three';
import { roadPaint } from './finish.js';

// One shared conversion for the dispatch fleet and the two playable medical jobs.
// Coordinates are in the Innova body frame. Project the vinyl on the original
// paint so it moves with the doors and follows the wheel arches.
let kit, vinyl, bonnet;
const red = '#cb2233',
  blue = '#103660',
  yellow = '#ffcc33';
function artwork(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  c.fillStyle = '#f4f6f5';
  c.fillRect(0, 0, w, h);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  draw(c);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
function text(c, value, x, y, size, color) {
  c.fillStyle = color;
  c.font = '900 ' + size + 'px Arial, sans-serif';
  c.fillText(value, x, y);
}
function sideArt(c) {
  c.fillStyle = red;
  c.fillRect(0, 83, 2048, 28);
  c.fillRect(0, 338, 2048, 57);
  c.fillStyle = yellow;
  c.fillRect(0, 397, 2048, 15);
  for (let i = 0; i < 64; i++) {
    c.fillStyle = i % 2 ? blue : yellow;
    c.fillRect(i * 32, 414, 32, 30);
  }
  // Reflective stripes on both faces, with the unit number on the front door.
  for (const x of [840, 1208]) {
    text(c, x < 1024 ? 'AMBULANCE' : '102', x, 195, x < 1024 ? 42 : 92, red);
    text(c, x < 1024 ? 'BIHAR  •  102' : 'MEDICAL RESPONSE', x, 265, x < 1024 ? 38 : 29, blue);
  }
}
function build() {
  const root = new THREE.Group();
  root.name = '102 medical conversion';
  const white = new THREE.MeshStandardMaterial({ color: 0xe9efef, roughness: 0.34, metalness: 0.14 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x182531, roughness: 0.53 });
  function part(geo, mat, x, y, z, ry = 0) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    root.add(mesh);
    return mesh;
  }
  const profile = new THREE.Shape();
  profile.moveTo(-1.91, 1.6);
  profile.lineTo(0.5, 1.6);
  profile.quadraticCurveTo(0.29, 1.945, -0.08, 1.963);
  profile.lineTo(-1.78, 1.963);
  profile.quadraticCurveTo(-1.96, 1.94, -1.91, 1.6);
  const cap = new THREE.ExtrudeGeometry(profile, {
    depth: 1.09,
    bevelSize: 0.055,
    bevelThickness: 0.065,
    bevelSegments: 5,
    curveSegments: 9,
  });
  cap.translate(0, 0, -0.545);
  cap.rotateY(-Math.PI / 2);
  part(cap, white, 0, 0, 0);
  const board = (w, h, map) =>
    new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({
        map,
        roughness: 0.55,
        emissiveMap: map,
        emissive: 0xffffff,
        emissiveIntensity: 0.16,
      })
    );
  const panel = board(
    1.75,
    0.245,
    artwork(1024, 144, (c) => {
      c.fillStyle = red;
      c.fillRect(0, 0, 1024, 144);
      text(c, 'AMBULANCE', 397, 77, 106, 'white');
      text(c, '102', 896, 76, 110, yellow);
    })
  );
  const privacy = board(
    1.39,
    0.35,
    artwork(768, 192, (c) => {
      c.fillStyle = blue;
      c.fillRect(0, 0, 768, 192);
      text(c, 'एम्बुलेंस', 254, 103, 88, 'white');
      text(c, '102', 609, 105, 127, yellow);
    })
  );
  for (const side of [-1, 1]) {
    const label = panel.clone();
    label.position.set(side * 0.614, 1.805, -0.853);
    label.rotation.y = (side * Math.PI) / 2;
    root.add(label);
    const film = privacy.clone();
    film.position.set(side * 0.761, 1.331, -1.14);
    film.rotation.order = 'YXZ';
    film.rotation.y = (side * Math.PI) / 2;
    film.rotation.x = -0.36;
    root.add(film);
    for (const z of [-1.66, -0.32]) part(new THREE.BoxGeometry(0.12, 0.052, 0.18), dark, side * 0.38, 2.027, z);
  }
  const rear = board(
    1.03,
    0.25,
    artwork(640, 156, (c) => {
      c.fillStyle = blue;
      c.fillRect(0, 0, 640, 156);
      text(c, 'AMBULANCE', 320, 82, 82, 'white');
    })
  );
  rear.position.set(0, 1.804, -1.985);
  rear.rotation.y = Math.PI;
  root.add(rear);
  const vent = part(new THREE.CylinderGeometry(0.17, 0.19, 0.052, 32), white, 0, 2.041, -1.27);
  vent.name = 'Extraction vent';
  for (let i = -3; i <= 3; i++) part(new THREE.BoxGeometry(0.24, 0.006, 0.012), dark, 0, 2.069, -1.27 + i * 0.032);
  return root;
}
export function fitAmbulance(model) {
  if (model.variant !== 'Innova') return;
  kit ||= build();
  vinyl ||= artwork(2048, 512, sideArt);
  bonnet ||= artwork(768, 160, (c) => {
    text(c, 'AMBULANCE', 384, 84, 109, red);
  });
  const group = kit.clone();
  model.body.add(group);
  // Both Innova mesh tiers use shader53 for the shell and door skins.
  // This material belongs to the unit, never to a civilian clone.
  const mat = roadPaint(
    new THREE.MeshPhysicalMaterial({ color: 0xf3f6f6, roughness: 0.33, clearcoat: 0.7, metalness: 0.09 })
  );
  mat.userData.paint = true;
  mat.name = '102 ambulance paint';
  model.paint.set('medical', mat);
  model.model.traverse((o) => {
    if (o.isMesh && o.material.name === 'Attitude_Black_pbr_shader53') o.material = mat;
  });
  const before = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => '102-road-wrap-v1';
  mat.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.uniforms.medicalWrap = { value: vinyl };
    shader.uniforms.hood = { value: bonnet };
    shader.fragmentShader =
      'uniform sampler2D medicalWrap,hood;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
   if(abs(bodyPoint.x)>.71 && bodyPoint.y>.35 && bodyPoint.y<1.14 && abs(bodyPoint.z)<2.19){
    vec2 tuv=vec2(.5-sign(bodyPoint.x)*bodyPoint.z/4.8,(bodyPoint.y-.35)/.79);
    diffuseColor.rgb=texture2D(medicalWrap,tuv).rgb;
   }
   if(abs(bodyPoint.x)<.66 && bodyPoint.y>1. && bodyPoint.z>1.61 && bodyPoint.z<1.95)
    diffuseColor.rgb=texture2D(hood,vec2(.5-bodyPoint.x/1.32,(1.95-bodyPoint.z)/.34)).rgb;
   if(bodyPoint.z< -2.19 && bodyPoint.y<.61 && bodyPoint.y>.41){
    float stripe=step(.5,fract((bodyPoint.y+abs(bodyPoint.x)*.65)*5.));
    diffuseColor.rgb=mix(vec3(.64,.016,.033),vec3(1.,.62,.025),stripe);
   }`
      );
  };
  return group;
}
