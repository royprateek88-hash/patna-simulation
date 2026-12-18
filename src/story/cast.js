// Story cast: the chapter's character bodies and their clips (docs/story/chapter-1.md, "cast.js").
// Bodies are recoloured crowd models (tools/assets/make-story-cast.mjs) on their source's unchanged rig, so the
// crowd pack's baked clips drive them directly; assets/anims/story-motion.bin.gz adds what that pack lacks
// (UAL Interact on every base rig, the teen's whole set) and is baked by tools/assets/bake-story-motion.mjs.
// Nothing here downloads until loadCast() is called: free roam never pays for the story cast.
import * as THREE from 'three';
import { A } from '../core/asset-registry.js';
import { gltfLoader } from '../core/asset-cache.js';
import { loadMotion } from '../core/motion-loader.js';
import { holdProp } from './hand-props.js';
import { perform, speak } from './performance.js';
import { Avatar } from '../people/avatar.js';
import { measureGaits, fallbackMotion, reach } from '../people/rig.js';
import { applyPortrait } from '../pedestrians/portraits.js';

const ROOT = new URL('../../', import.meta.url).href;
export const CAST = ['raghu', 'mamaji', 'girl', 'teen', 'pickpocket', 'autoDriver', 'hawker'];

// file: model under assets/models; base: the crowd rig whose baked clips fit it; face: face-atlas landmarks
const BODIES = {
  raghu: { file: 'story/raghu', base: 'man_pattern', face: 'hero' },
  mamaji: { file: 'story/mamaji', base: 'man_kurta', face: 'man_kurta', faceMap: 'story/mamaji-face.webp' },
  girl: { file: 'story/girl', base: 'woman_saree', face: 'woman_saree' },
  teen: { file: 'crowd/teen', base: 'teen' },
  pickpocket: { file: 'story/pickpocket', base: 'man_tshirt', face: 'man_tshirt' },
  autoDriver: { file: 'story/autoDriver', base: 'man_plain', face: 'man_plain' },
  hawker: { file: 'story/hawker', base: 'man_kurta2', face: 'man_kurta2' },
};

// contract clip name -> key in the baked packs. walk is the mocap walk the player uses (natural ~1.4 m/s);
// stroll is the crowd's slower UAL walk.
const CLIPS = {
  idle: 'idle', walk: 'walk2', stroll: 'walk', run: 'run', sprint: 'sprint', carry: 'carry', consume: 'eat',
  interact: 'interact', crouch: 'crouch', rail: 'rail', phone: 'phone', phoneTalk: 'phoneI', talk: 'talk',
  talkIdle: 'talkI', sitIdle: 'sitI', sitTalk: 'sitT', sitCar: 'sitC', sitGround: 'sitG', yes: 'yes',
  foldArms: 'fold', ride: 'ride', wave: 'idle',
};
// what to play when a body lacks a clip (the women have no sprint; a failed pack leaves idle/walk/run)
const FALLBACK = { sprint: 'run', run: 'walk', stroll: 'walk', carry: 'walk', walk: 'stroll', phoneTalk: 'phone', phone: 'talkIdle',
  talk: 'talkIdle', sitTalk: 'sitIdle', sitIdle: 'sitCar', sitGround: 'sitIdle', consume: 'interact', interact: 'yes', foldArms: 'idle' };
const GAITS = { walk2: 1, walk: 1, run: 1, sprint: 1, carry: 1 };
const OVERLAYS = ['hug', 'lookDown', 'pranam', 'wave', 'shock', 'warm', 'frown', 'lowerPhone'];

let crowdMotion = null, storyMotion = null, atlas = null;
const templates = new Map(), ready = new Map();   // id -> Promise<template>, id -> template

const texture = (url) => new THREE.TextureLoader().loadAsync(url).then((map) => {
  map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.anisotropy = 4;
  return map;
});

// The base rig's clips: the free-roam crowd already holds them in memory (A.people); a page without the game
// (or a base the release pack trimmed, the teen) reads the packs itself.
async function baseClips(base) {
  const live = A.people?.find((p) => p.name === base);
  if (live?.clips?.walk2) return live.clips;
  crowdMotion ||= loadMotion().catch(() => ({}));
  return (await crowdMotion)[base]?.clips || {};
}

// A static clip from the bike-rider pose src/people/avatar.js builds for live riders (Avatar.seatPose 'bike').
function rideClip(tpl) {
  const av = new Avatar({ ...tpl, portrait: null });
  av.seatPose('bike', 1);
  const tracks = Object.values(av.bones).map((bone) => {
    const v = bone.quaternion.toArray();
    return new THREE.QuaternionKeyframeTrack(bone.name + '.quaternion', [0, 1], [...v, ...v]);
  });
  av.dispose();
  return new THREE.AnimationClip('ride', 1, tracks);
}

async function loadTemplate(id) {
  const spec = BODIES[id];
  if (!spec) throw new Error('Unknown cast member ' + id);
  storyMotion ||= loadMotion(ROOT + 'assets/anims/story-motion.bin.gz').catch((error) => {
    console.warn('[story] story motion unavailable', error.message);
    return {};
  });
  atlas ||= A.people?.find((p) => p.portrait)?.portrait.map ? Promise.resolve(A.people.find((p) => p.portrait).portrait.map)
    : texture(ROOT + 'assets/pedestrians/faces.webp').catch(() => null);
  const url = ROOT + 'assets/models/' + spec.file + '.glb';
  const [gltf, base, extra, faces, ownFace] = await Promise.all([
    gltfLoader.loadAsync(url).catch(() => gltfLoader.loadAsync(url)),
    baseClips(spec.base), storyMotion, atlas,
    spec.faceMap ? texture(ROOT + 'assets/models/' + spec.faceMap).catch(() => null) : null,
  ]);
  const root = gltf.scene;
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    // as the crowd templates (src/core/assets.js loadPeople): skinned bounds are the bind pose's
    mesh.castShadow = true; mesh.frustumCulled = false;
    if (mesh.material.map) mesh.material.map.anisotropy = 4;
    if (mesh.material.alphaTest > 0) mesh.material.alphaToCoverage = true;
    mesh.material.envMapIntensity = .7;
  });
  let clips = { ...base, ...(extra[spec.base]?.clips || {}) };
  if (!clips.idle || !clips.walk) clips = { ...fallbackMotion(root).clips, ...clips };
  const tpl = { name: id, root, clips, gaits: {}, combat: {}, story: true };
  if (spec.face && (ownFace || faces)) {
    // the landmarks are the source model's; the portrait profile rides on the template as the crowd's does
    const host = { name: spec.face, root };
    applyPortrait(host, ownFace || faces);
    tpl.portrait = host.portrait;
  }
  clips.ride = rideClip(tpl);
  // measureGaits poses the template root; put it back in its bind pose for the clones and the rider pose
  const rest = [];
  root.traverse((o) => { if (o.isBone) rest.push([o, o.position.clone(), o.quaternion.clone()]); });
  tpl.gaits = measureGaits(tpl);
  if (clips.carry) tpl.gaits.carry = measureGaits({ root, clips: { walk: clips.carry } }).walk;
  for (const [bone, p, q] of rest) { bone.position.copy(p); bone.quaternion.copy(q); }
  root.updateMatrixWorld(true);
  tpl.available = Object.keys(CLIPS).filter((name) => clips[CLIPS[name]]);
  return tpl;
}

// Idempotent: resolves when every requested body and its clips are ready.
export async function loadCast(ids = CAST) {
  await Promise.all(ids.map((id) => {
    if (!templates.has(id)) {
      templates.set(id, loadTemplate(id).then((tpl) => { ready.set(id, tpl); return tpl; })
        .catch((error) => { templates.delete(id); throw error; }));
    }
    return templates.get(id);
  }));
}
export const castReady = (id) => ready.has(id);

// Frees the loaded bodies' GPU resources (live bodies must be disposed first). loadCast() loads them again.
export async function unloadCast() {
  const list = await Promise.allSettled([...templates.values()]);
  templates.clear(); ready.clear();
  const shared = await atlas;
  for (const { value: tpl } of list) {
    if (tpl?.portrait?.map && tpl.portrait.map !== shared) tpl.portrait.map.dispose();   // Mama ji's own face tile
    tpl?.root.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) o.material[key]?.dispose();
      o.material.dispose();
    });
  }
}

// A body for a loaded cast member (await loadCast first), added to `scene` when given.
export function spawnBody(id, scene) {
  const tpl = ready.get(id);
  if (!tpl) throw new Error(`Cast member ${id} is not loaded (await loadCast)`);
  return new Body(id, tpl, scene);
}

// scratch
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
const gq = new THREE.Quaternion(), lat = new THREE.Vector3(), up = new THREE.Vector3(), pole = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const damp = (from, to, rate, dt) => THREE.MathUtils.lerp(from, to, 1 - Math.exp(-rate * dt));

// Rotate a bone about a world axis through its own pivot (children follow), as the rigs' bone axes differ.
function turn(bone, axis, angle) {
  if (!bone?.parent || !angle) return;
  bone.parent.getWorldQuaternion(q2).invert();
  bone.getWorldQuaternion(q1);
  bone.quaternion.copy(q2.multiply(q1.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle))));
  bone.updateMatrixWorld(true);
}

class Body {
  constructor(id, tpl, scene) {
    this.id = id; this.tpl = tpl;
    this.avatar = new Avatar(tpl);
    this.bones = this.avatar.bones;
    this.mixer = this.avatar.mixer;
    this.group = new THREE.Group();
    this.group.name = 'story:' + id;
    this.group.add(this.avatar.root);
    this.clips = [...tpl.available];
    this.action = this.avatar.act.idle;
    this.actions = new Set([this.action]);
    this.key = 'idle'; this.name = 'idle'; this.rate = 1;
    this.weights = {}; this.targets = {};
    for (const o of OVERLAYS) this.weights[o] = this.targets[o] = 0;
    this.reaches = {};
    this.attached = new Set();
    this.time = 0;
    this.pending = null;
    this.onFinished = (e) => {
      if (this.pending && e.action === this.pending.action) { const done = this.pending.resolve; this.pending = null; done(); }
    };
    this.mixer.addEventListener('finished', this.onFinished);
    scene?.add(this.group);
  }

  // Cross-fades to a clip. Re-requesting the looping clip already playing keeps its phase (no restart).
  // at: start time in seconds. Resolves when a one-shot (loop: false) ends or is replaced; at once for loops.
  play(name, { loop = true, fade = .25, speed = 1, at = 0 } = {}) {
    let want = name, guard = 0;
    while (!this.tpl.clips[CLIPS[want]] && guard++ < 6) want = FALLBACK[want] || 'idle';
    const key = CLIPS[want] || 'idle', clip = this.tpl.clips[key] || this.tpl.clips.idle;
    this.targets.wave = name === 'wave' ? 1 : 0;
    this.name = name; this.rate = speed;
    const action = this.mixer.clipAction(clip);
    if (this.pending) { const done = this.pending.resolve; this.pending = null; done(); }
    if (action === this.action && loop && action.loop === THREE.LoopRepeat && action.isRunning() && !at) {
      this.key = key; action.timeScale = speed;
      return Promise.resolve();
    }
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    action.clampWhenFinished = !loop;
    action.time = Math.min(at, clip.duration);
    action.timeScale = speed;
    action.play();
    this.actions.add(action);
    for (const other of this.actions) {
      if (other === action || !other.isRunning()) continue;
      if (fade > 0) other.fadeOut(fade); else other.stop();
    }
    if (fade > 0) action.fadeIn(fade); else action.setEffectiveWeight(1);
    this.action = action; this.key = key;
    if (loop) return Promise.resolve();
    return new Promise((resolve) => { this.pending = { action, resolve }; });
  }

  // speed (m/s): a walking or running clip then steps at the ground speed instead of its own cadence
  sip(delay = 0) {
    if (this.held?.userData.prop === 'chaiCup') this.sipAt = this.time - this.heldAt + delay;
  }

  speak(words, duration, kind) { return speak(this, words, duration, kind); }

  update(dt, { speed = 0 } = {}) {
    this.time += dt;
    const gait = GAITS[this.key] && this.tpl.gaits[this.key];
    if (gait && speed > .05) this.action.timeScale = THREE.MathUtils.clamp(speed * this.action.getClip().duration / gait.stride, .3, 2.5);
    else this.action.timeScale = this.rate;
    // a clip holding a track still never rewrites that bone: start from the last keyed pose, not last frame's overlays
    const pose = this.avatar.clipPose;
    for (const [bone, q] of pose) bone.quaternion.copy(q);
    this.mixer.update(dt);
    for (const [bone, q] of pose) q.copy(bone.quaternion);
    this.avatar.seatedGaze?.(this.time, 0);   // portrait blinks
    for (const o of OVERLAYS) {
      const w = this.weights[o] = damp(this.weights[o], this.targets[o], 7, dt);
      if (w < .002 && this.targets[o] === 0) this.weights[o] = 0;
    }
    perform(this, dt);
    if (this.leanIn) {
      this.bones.Spine1.rotateX(.125 * this.leanIn);
      this.bones.Head.rotateX(-.09 * this.leanIn);
    }
    if (this.gesture > .002 || OVERLAYS.some((o) => this.weights[o] > 0) || Object.keys(this.reaches).length) this.overlay();
    this.handPose?.();
  }

  bone(name) { return this.bones[name] || null; }

  // Props ride on a bone; position/rotation are in the bone's frame, metres and radians (any bone scale undone).
  attach(object, boneName = 'RightHand', { position, rotation, scale } = {}) {
    const mount = object.userData?.attach || {};
    const bone = this.bone(boneName) || this.bone(mount.bone) || this.bone('RightHand');
    if (!bone) return;
    position ??= mount.position; rotation ??= mount.rotation; scale ??= mount.scale;
    bone.updateMatrixWorld(true);
    const s = bone.getWorldScale(v1).x / this.group.getWorldScale(v2).x || 1;
    bone.add(object);
    if (position) object.position.fromArray(position).divideScalar(s);
    if (rotation) object.rotation.set(rotation[0], rotation[1], rotation[2]);
    const k = scale === undefined ? 1 : scale;
    if (typeof k === 'number') object.scale.setScalar(k / s); else object.scale.fromArray(k).divideScalar(s);
    object.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    this.attached.add(object);
    if (['paanipuriPlate', 'phone', 'chaiCup'].includes(object.userData.prop)) {
      this.held = object;
      this.heldAt = this.time;
      this.sipAt = this.id === 'raghu' ? .25 : Infinity;
      this.handPose = holdProp(this, object);
    }
  }
  detach(object) {
    if (!this.attached.delete(object)) return;
    if (this.held === object && this.recipient) {
      this.recipient.bite = this.recipient.leanIn = 0;
      this.recipient = null;
    }
    if (this.held === object) { this.handPose = this.held = null; this.bite = 0; }
    object.removeFromParent();
  }

  // Procedural overlays on top of the clip, 0..1 (eased): 'hug', 'lookDown', 'pranam', 'wave'
  pose(name, weight = 1) {
    if (name in this.targets) this.targets[name] = THREE.MathUtils.clamp(weight, 0, 1);
  }
  // Holds a hand on a world point or object every frame (pillion hand on a shoulder, a grip on luggage).
  // side: 'Left' | 'Right'; target: Vector3 | Object3D | null (release).
  reach(side, target, weight = 1) {
    if (!target || weight <= 0) delete this.reaches[side];
    else this.reaches[side] = { target, weight };
  }

  overlay() {
    const b = this.bones, w = this.weights;
    this.group.updateMatrixWorld(true);
    this.group.getWorldQuaternion(gq);
    lat.set(1, 0, 0).applyQuaternion(gq);   // body's left; a positive turn about it pitches forward
    up.copy(UP);
    const local = (x, y, z) => this.group.localToWorld(v1.set(x, y, z));
    const arm = (side, point, weight, px, py, pz) => {
      pole.set(px, py, pz).applyQuaternion(gq);
      reach(b[side + 'Arm'], b[side + 'ForeArm'], b[side + 'Hand'], point, pole, weight);
    };
    const chestY = () => this.group.worldToLocal((b.Spine2 || b.Spine1 || b.Hips).getWorldPosition(v2)).y;
    if (this.gesture > .002 && (!this.attached.size || this.gestureSide === 'Left')) {
      const sign = this.gestureSide === 'Left' ? 1 : -1;
      arm(this.gestureSide, local(sign * .24, chestY() - .12 + .12 * this.gesture, .34), this.gesture, sign * .7, -1, -.1);
    }
    // The suitcase stays in his right hand as he feels for the missing glasses.
    if (w.shock > 0 && !this.reaches.Left) {
      const head = this.group.worldToLocal(b.Head.getWorldPosition(v2));
      arm('Left', local(head.x + .158, head.y - .06, head.z + .145), w.shock, 1, -.8, .1);
    }
    if (w.pranam > 0) {
      // bow from the waist toward the elder's feet; both hands reach to the ground just ahead
      const k = w.pranam;
      turn(b.Spine, lat, .42 * k); turn(b.Spine1, lat, .34 * k); turn(b.Spine2, lat, .2 * k);
      turn(b.Neck, lat, -.12 * k); turn(b.Head, lat, .18 * k);
      arm('Left', local(.225, .1, .495), k, .5, .2, -.8);
      arm('Right', local(-.225, .1, .495), k, -.5, .2, -.8);
    }
    if (w.hug > 0) {
      // arms ringed round someone standing ~.3 m in front: hands meet on their back (one over the shoulder,
      // one under the arm), elbows wide; chin turned past their shoulder
      const k = w.hug, y = chestY();
      turn(b.Spine2, lat, .055 * k);
      turn(b.Head, up, -.52 * k);
      b.Spine1.rotateZ(.18 * k);
      arm('Left', local(.16, y + .135, .445), k, 1, .05, -.25);
      arm('Right', local(-.03, y - .09, .445), k, -1, -.15, -.25);
    }
    if (w.lookDown > 0) {
      const k = w.lookDown;
      turn(b.Spine2, lat, .08 * k); turn(b.Neck, lat, .22 * k); turn(b.Head, lat, .38 * k);
    }
    if (w.wave > 0) {
      const k = w.wave, y = chestY();
      arm('Right', local(-.34 + .07 * Math.sin(this.time * 8), y + .42, .16), k, -.7, -.6, -.2);
    }
    for (const [side, { target, weight }] of Object.entries(this.reaches)) {
      const point = target.isObject3D ? target.getWorldPosition(v1) : v1.copy(target);
      arm(side, point, weight, side === 'Left' ? .5 : -.5, -.85, -.2);
      // The solver aims the wrist. At contact put the curled fingers on the
      // glasses instead, compensating for the current hand orientation.
      const grip = b[side + 'HandMiddle1'];
      if (weight === 1 && target.userData?.prop === 'goggles' && grip) {
        const wrist = b[side + 'Hand'].getWorldPosition(v2);
        point.add(wrist.sub(grip.getWorldPosition(lat)));
        arm(side, point, 1, side === 'Left' ? .5 : -.5, -.85, -.2);
      }
    }
  }

  dispose() {
    if (this.pending) { const done = this.pending.resolve; this.pending = null; done(); }
    for (const object of this.attached) object.removeFromParent();
    this.attached.clear();
    this.mixer.removeEventListener('finished', this.onFinished);
    this.avatar.dispose();
    this.group.removeFromParent();
  }
}
