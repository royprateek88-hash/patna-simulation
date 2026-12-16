import { delivery } from '../core/delivery.js';
import { loadModels } from '../core/model-pack.js';
import { officerBlink } from './officer-face.js';
import * as THREE from 'three';

const paletteMaterials = new WeakMap();

export async function loadPedestrianCast(root, loader, loadMotion, { adults = false, group = 'all' } = {}) {
  const folder = new URL(adults ? 'assets/pedestrians/adults/' : 'assets/pedestrians/', root);
  const response = await fetch(new URL('roster.json', folder));
  if (!response.ok) throw new Error('Pedestrian roster could not be loaded');
  const rawEntries = await response.json();
  const entries = rawEntries.filter(e => e.role !== 'student' && !/^campus-/.test(e.id) &&
    (group === 'all' || (e.role === 'police') === (group === 'patrol')));
  const files = adults ? delivery.adults : delivery.pedestrians;
  const release = group === 'patrol' ? files?.patrol : group === 'all' && files?.patrol ? null : files;
  const [motion, models] = await Promise.all([
    release ? loadMotion(new URL(release.motion, folder)).catch(() => loadMotion(new URL('motion.bin.gz', folder)))
      : loadMotion(new URL('motion.bin.gz', folder)),
    loadModels(folder, entries.map(e => e.id), loader, release?.models, false, files),
  ]);
  const sharedTextures = new Map();
  return models.flatMap((result, i) => {
    const { id, role, gender, palettes, card } = entries[i];
    if (result.status !== 'fulfilled' || !motion[id]?.clips?.idle || !motion[id]?.gaits?.walk) {
      console.warn('[pedestrians] skipped incomplete asset', id);
      return [];
    }
    const model = result.value.scene;
    model.traverse((mesh) => {
      if (!mesh.isSkinnedMesh) return;
      mesh.frustumCulled = false;
      if (adults) {
        mesh.userData.crowdDetail ??= mesh.parent?.userData.crowdDetail;
        if (mesh.userData.crowdDetail === 2) mesh.visible = false;
      }
      const material = mesh.material;
      material.envMapIntensity = .72;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) {
        const texture = material[key];
        if (!texture?.name.startsWith('npc-')) continue;
        const signature = texture.name + ':' + texture.colorSpace;
        let shared = sharedTextures.get(signature);
        if (!shared) { shared = texture; sharedTextures.set(signature, texture); }
        shared.anisotropy = 4;
        material[key] = shared;
      }
      if (material.alphaTest > 0) material.alphaToCoverage = true;
      if (material.name === 'NPC_Skin') configureSkin(material);
    });
    return [{ name: id, root: model, role, gender, palettes, card, pedestrian: true, adults, ...motion[id] }];
  });
}

function configureSkin(material) {
  // A small wrapped direct term approximates dermal scattering at ears and noses.
  // It uses the existing sun and shadow contribution, with the original PBR term intact.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float skinWrap = max(0.0, dot(geometryNormal, directionalLights[0].direction) * 0.74 + 0.26);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * reflectedLight.directDiffuse
          * vec3(0.075, 0.032, 0.019) * (1.0 - skinWrap);
      #endif`);
  };
  material.customProgramCacheKey = () => 'npc-skin-wrap';
}

export function applyWardrobe(avatar, palette) {
  if (!avatar.wardrobe || avatar.palette === palette) return;
  avatar.palette = palette;
  let materials = paletteMaterials.get(avatar.wardrobeBase);
  if (!materials) paletteMaterials.set(avatar.wardrobeBase, materials = new Map());
  if (!materials.has(palette)) {
    const material = avatar.wardrobeBase.clone();
    if (palette) material.color.multiply(new THREE.Color(palette));
    materials.set(palette, material);
  }
  avatar.wardrobe.material = materials.get(palette);
}

export function selectAppearance(person, cast, legacyCount, roll) {
  if (!cast.length || person.zone === 'kid' || person.s < .81 || person.exDriver) return;
  const rawRole = person.role === 'student' ? 'everyday' : person.role;
  const role = rawRole || (person.zone === 'keeper' ? 'vendor' : person.zone === 'jog' ? 'everyday'
    : roll < .16 ? 'elder' : roll < .42 ? 'office' : roll < .54 ? 'vendor' : 'everyday');
  const gender = [2, 4].includes(person.tpl) ? 0 : 1;
  const officer = role === 'police' && (person.sidewalk?.post || person.service) && cast.find(model => model.checkpoint);
  let eligible = officer ? [officer] : cast.filter((model) => !model.checkpoint && model.role === role && (rawRole || model.gender === gender));
  // A fast relocation may beat the patrol download. Keep the same fully
  // dressed checkpoint rig for that person's lifetime, never swap a visible actor.
  if (!eligible.length && role === 'police') eligible = cast.filter(model => model.checkpoint);
  if (!eligible.length) eligible = cast.filter((model) => model.role === 'everyday' && model.gender === gender);
  if (!eligible.length) eligible = cast.filter((model) => model.role === role);
  if (!eligible.length) eligible = cast.filter((model) => model.role !== 'police');
  if (!eligible.length) return;
  const model = eligible[Math.floor(person.ph * eligible.length) % eligible.length];
  const index = Math.min(model.palettes.length - 1, Math.floor(roll * 11) % model.palettes.length);
  person.visualTpl = model.templateIndex ?? (legacyCount + cast.indexOf(model));
  person.role = model.role;
  person.palette = model.palettes[index];
  person.appearance = model.name + '-' + (index + 1);
  person.itpl = model.card;
  if (model.role === 'elder') person.v = Math.min(person.v, 1.12);
}

const stanceJoints = [['LeftUpLeg',-.115],['LeftFoot',.115],['LeftArm',-.045],
  ['RightUpLeg',.115],['RightFoot',-.115],['RightArm',.045]];
const axis = new THREE.Vector3(), delta = new THREE.Quaternion(), parentWorld = new THREE.Quaternion();
function dutyStance(avatar, strength) {
  // The civilian idle is very wide. Narrow it in the character's frame
  // before foot planting, counter-rotating the ankles to keep soles flat.
  for (const [part, amount] of stanceJoints) {
    const joint = avatar.bones[part];
    joint.parent.getWorldQuaternion(parentWorld);
    axis.set(0,0,1).applyQuaternion(avatar.root.quaternion).applyQuaternion(parentWorld.invert());
    joint.quaternion.premultiply(delta.setFromAxisAngle(axis, amount*strength));
  }
}

export function poseFace(avatar, motion, speed, act) {
  const { face, gt, seed } = avatar;
  const phase = motion.facePhase ?? seed / (2*Math.PI);
  const time = gt + phase * 11;
  if (avatar.gaze?.isVector3) avatar.gaze.z = officerBlink(time);
  if (!avatar.tpl.pedestrian) return;
  if (avatar.tpl.checkpoint && motion.standing && !motion.fighting && speed < .5) {
    dutyStance(avatar, 1 - THREE.MathUtils.smoothstep(speed,.04,.5));
  }
  const blink = officerBlink(time);
  if (face) {
    const { Blink, Speak } = face.morphTargetDictionary;
    // A little lid tension changes with the gaze. Retain the full
    // authored closure when the eye blinks.
    const squint = .075 + .044 * Math.sin(time * 1.8) + .07 * Math.abs(avatar.hy || 0);
    face.morphTargetInfluences[Blink] = blink + squint * (1-blink);
    if (Speak !== undefined) {
      const speaks = /^(talk|phone|sitT|sitL|serve)/.test(act) && speed < .25;
      const syllable = .48 + Math.sin(time * 7.2) * .24 + Math.sin(time * 19.9 + seed) * .21;
      const phrase = THREE.MathUtils.smoothstep(Math.sin(time*2.4+seed),-.95,-.24);
      face.morphTargetInfluences[Speak] = speaks ? Math.max(0, syllable) * phrase * .36 : 0;
      if (speaks) avatar.bones.Head?.rotateX(.035 * phrase * Math.sin(time*4.8+seed));
    }
  }
  if (speed < .25 && !motion.fighting) {
    avatar.bones.Spine2?.rotateX(Math.sin(time * (1.47 + phase * .62)) * .012);
  }
}
