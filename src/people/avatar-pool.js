import * as THREE from 'three';
import { A } from '../core/assets.js';
import { applyWardrobe } from '../pedestrians/cast.js';
import { FarCrowd } from './people-far.js';
import { Avatar } from './avatar.js';

// env-life: an umbrella held up in the right hand, or both hands over the head in the rain
const wpA = new THREE.Vector3(),
  wpB = new THREE.Vector3();
function weatherArms(a, p) {
  const r = a.root,
    s = r.scale.x,
    yaw = r.rotation.y,
    c = Math.cos(yaw),
    sn = Math.sin(yaw);
  const cover = p.coverO || 0,
    umb = p.umbO || 0;
  if (cover > 0.02 && a.bones.Head) {
    a.bones.Head.getWorldPosition(wpA);
    for (const [side, x] of [
      ['Left', 0.09],
      ['Right', -0.09],
    ]) {
      wpB
        .set(x * c + 0.06 * sn, 0.14, -x * sn + 0.06 * c)
        .multiplyScalar(s)
        .add(wpA);
      a.handTo(side, wpB, Math.min(1, cover));
    }
  } else if (umb > 0.02) {
    // local: right of the body (-x), in front (+z), a little above the shoulder
    wpB
      .set(-0.14 * c + 0.27 * sn, 1.22, 0.14 * sn + 0.27 * c)
      .multiplyScalar(s)
      .add(r.position);
    a.handTo('Right', wpB, Math.min(1, umb * 1.5));
    p.uh ||= new THREE.Vector3();
    a.bones.RightHand ? a.bones.RightHand.getWorldPosition(p.uh) : p.uh.copy(wpB);
  }
}

export class AvatarPool {
  // far: draw people past `farPose` m from baked vertex animation (people-far.js) instead of skinned avatars
  constructor(scene, capacity = 90, { far = false } = {}) {
    this.scene = scene;
    this.capacity = capacity;
    this.templates = A.templates || A.people; // live: districts may append templates after boot
    this.free = this.templates.map(() => []);
    this.active = new Set();
    this.count = 0;
    this.shadowRange = 19;
    this.nearPose = 18;
    this.midPose = 34; // m: posed every frame / every 2nd frame / every 4th beyond
    this.far = far && this.templates.length ? new FarCrowd(scene, this.templates, capacity) : null;
    this.farPose = 36;
    this.farPeople = new Set();
    this.lod = {
      tick: 0,
      drawn: 0,
      slots: 0,
      m: new THREE.Matrix4(),
      frustum: new THREE.Frustum(),
      s: new THREE.Vector3(),
      sphere: new THREE.Sphere(),
    };
    this._candidates = [];
    this._candPool = [];
    this._selected = new Set();
    this._farSet = new Set();
    this._groundAt = null;
    this._curY = 0;
    this._boundGround = (x, z) => this._groundAt(x, z, this._curY);
  }

  adopt(person, avatar) {
    this.scene.attach(avatar.root);
    avatar.poolId = this.templates.indexOf(avatar.tpl);
    person.av = avatar;
    this.active.add(person);
    this.count++;
  }

  // Back to the list of the template it was made from, whatever its person looks like by now.
  release(p) {
    const a = p.av;
    a.root.visible = false;
    a.root.removeFromParent();
    if (a.poolId < 0) {
      a.dispose();
      this.count--;
    } else (this.free[a.poolId] ??= []).push(a);
    p.av = null;
    this.active.delete(p);
  }

  // Animation LOD. Near people (and anyone fighting, falling, punched, hit or holding an umbrella) are
  // posed every frame with foot IK; further out the pose is re-sampled every 2nd, then every 4th frame with
  // the elapsed time (the body itself still moves every frame), people outside the view are not re-posed,
  // and when a person's pose and place are both unchanged their skeleton is neither re-walked nor re-uploaded.
  // Past a per-frame time budget the remaining (non-critical, not near) poses wait for a later frame.
  update(people, fx, fz, dt, rIn, visible, groundAt, levelAware = false, camera = null) {
    const lod = this.lod;
    if (camera) {
      camera.updateMatrixWorld();
      lod.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      lod.frustum.setFromProjectionMatrix(lod.m);
    }
    const t0 = performance.now(),
      budget = this.budgetMs ?? 4;

    const candidates = this._candidates,
      candPool = this._candPool;
    candidates.length = 0;
    let cIdx = 0;
    if (rIn > 0)
      for (let i = 0; i < people.length; i++) {
        const p = people[i],
          d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
        if (p.pin) {
          const e = candPool[cIdx] || (candPool[cIdx] = { score: 0, p: null });
          e.score = -1e3;
          e.p = p;
          candidates.push(e);
          cIdx++;
        } else if ((p.fall > 0.5 || (p.fall > 0 && p.av)) && d2 < 185 ** 2 && visible(p)) {
          // no card shows somebody lying down, so a fallen person keeps a rig as far out as cards are drawn
          const e = candPool[cIdx] || (candPool[cIdx] = { score: 0, p: null });
          e.score = -500;
          e.p = p;
          candidates.push(e);
          cIdx++;
        } else if (d2 < (rIn + (p.av ? 5 : 0)) ** 2 && visible(p)) {
          const e = candPool[cIdx] || (candPool[cIdx] = { score: 0, p: null });
          e.score = Math.sqrt(d2) - (p.av ? 4 : 0);
          e.p = p;
          candidates.push(e);
          cIdx++;
        }
      }
    if (candidates.length > 1) candidates.sort((a, b) => a.score - b.score);
    const selected = this._selected,
      limit = Math.min(candidates.length, this.limit || this.capacity);
    selected.clear();
    for (let i = 0; i < limit; i++) selected.add(candidates[i].p);
    // far tier: everyone past farPose (back to a full avatar inside farPose - 3 m) who is just standing,
    // sitting or walking about, once their template's poses are baked
    const far = this.far,
      farSet = this._farSet;
    farSet.clear();
    if (far) {
      if (far.queue.length) far.bake(1.5);
      far.begin();
      for (const p of selected) {
        if (
          p.pin ||
          p.flinch ||
          p.fall ||
          p.body ||
          p.doPunch ||
          p.mode === 'fight' ||
          p.umbO > 0.02 ||
          p.coverO > 0.02 ||
          (p.av && (p.av.pt || p.av.fw > 0.01))
        )
          continue;
        const r = p.vat ? this.farPose - 3 : this.farPose;
        if ((p.x - fx) ** 2 + (p.z - fz) ** 2 > r * r && far.add(p, dt)) farSet.add(p);
      }
      for (const p of this.farPeople) if (!farSet.has(p)) p.vat = false;
      for (const p of farSet) p.vat = true;
      this.farPeople.clear();
      for (const p of farSet) this.farPeople.add(p);
      far.end();
    }
    for (const p of this.active) {
      if (selected.has(p) && !farSet.has(p)) continue;
      this.release(p);
    }
    this._groundAt = groundAt;
    for (const p of selected) {
      if (farSet.has(p)) continue;
      if (!p.av) {
        const id = p.visualTpl ?? p.tpl;
        const available = (this.free[id] ??= []); // Districts can register additional templates after boot.
        let a = available.pop();
        if (!a) {
          if (this.count >= this.capacity) {
            const old = this.free.find((list) => list?.length)?.pop();
            if (old) {
              old.dispose();
              this.count--;
            }
          }
          a = new Avatar(this.templates[id]);
          a.poolId = id;
          a.root.userData.noReflect = true;
          this.count++;
          boundCrowdRig(a);
        }
        this.scene.add(a.root);
        p.av = a;
        a.root.visible = true;
        this.active.add(p);
        applyWardrobe(a, p.palette);
        a.gt = p.vt || 0;
        if (a.face) a.face.morphTargetInfluences.fill(0);
        if (a.tpl.checkpoint || a.tpl.portrait) {
          a.shoulderYaw = a.turnRate = 0;
          a.gaze?.setScalar(0);
          a.acting?.setScalar(0);
        }
        a.pt = 0;
        a.strike = null;
        a.hy = 0;
        a.cur = null;
        a.fw = 0;
        for (const f of a.feet) {
          f.weight = 0;
          f.planted = false;
        }
      }
      const a = p.av,
        r = a.root,
        f = p.fall || 0,
        mocapFall = Boolean(a.tpl.clips.fall);
      // full-body one-shots: a dive out of a car's way, or knocked down (punch / car) and getting back up
      const down =
        p.body && a.tpl.clips[p.body[0]]
          ? p.body
          : !mocapFall || !f
            ? null
            : p.mode === 'getup'
              ? ['getup', p.upT || 0]
              : [p.fallClip || 'fall', p.downT || 0];
      r.position.set(p.x, p.y + (mocapFall ? 0 : f * 0.12), p.z);
      r.rotation.set(mocapFall ? 0 : ((-f * Math.PI) / 2) * 0.96, p.yaw, 0, 'YXZ');
      r.scale.setScalar(p.s);
      const d2 = (p.x - fx) ** 2 + (p.z - fz) ** 2;
      a.shadow(d2 < this.shadowRange ** 2);
      if (a.scanNear) {
        const near = d2 < (a.scanNear.visible ? 8.5 : 7.5) ** 2;
        a.scanNear.visible = near;
        a.scanFar.visible = !near;
      }
      if (a.adultNear) {
        const detail = d2 < (a.adultNear[0].visible ? 8.5 : 7.5) ** 2;
        for (const mesh of a.adultNear) mesh.visible = detail;
        for (const mesh of a.adultCompact) mesh.visible = !detail;
      }
      if (p.doPunch) {
        a.punch(p.doPunch);
        p.doPunch = 0;
      }
      p.poseTime = (p.poseTime || 0) + dt;
      lod.s.set(p.x, p.y + 0.9 * p.s, p.z);
      const seen = !camera || lod.frustum.intersectsSphere(lod.sphere.set(lod.s, 1.35 * p.s));
      // A hidden rig can have an old world transform even if it stopped
      // walking. Pose it on the first visible frame before any reuse.
      const critical =
        (seen && !r.visible) ||
        !a.cur ||
        a.pt ||
        p.flinch ||
        f ||
        p.body ||
        p.mode === 'fight' ||
        a.fw > 0.01 ||
        p.umbO > 0.02 ||
        p.coverO > 0.02;
      if (!seen && !critical) {
        r.visible = d2 < this.shadowRange ** 2;
        if (!r.visible || d2 > 9) {
          const every = 6;
          const due =
            r.visible &&
            p.poseTime >= (every - 0.5) / 60 &&
            ((lod.tick + (a.slot ??= lod.slots++)) % every === 0 || p.poseTime > every / 60 + 0.08);
          if (!due || performance.now() - t0 > budget) {
            freeze(a, lod.drawn);
            continue;
          }
        }
      } else {
        r.visible = true;
        if (!critical && d2 > this.nearPose ** 2) {
          // every 2nd frame to 34 m, every 4th beyond (staggered by person)
          const every = d2 < this.midPose ** 2 ? 2 : 4;
          const due =
            p.poseTime >= (every - 0.5) / 60 &&
            ((lod.tick + (a.slot ??= lod.slots++)) % every === 0 || p.poseTime > every / 60 + 0.05);
          if (!due || performance.now() - t0 > budget) {
            freeze(a, lod.drawn);
            continue;
          }
        }
      }
      const poseTime = Math.min(p.poseTime, 0.25);
      p.poseTime = 0;
      thaw(a);
      this._curY = p.y;
      a.move(
        f > 0 ? 0 : p.animSpeed || 0,
        poseTime,
        f > 0 ? 'idle' : p.act || 'idle',
        p.gait,
        (p.head || 0) + (p.balance?.turn || 0) * 0.55,
        {
          phase: p.phase ?? p.ph,
          groundAt: levelAware ? this._boundGround : groundAt,
          lockFeet: d2 < 22 ** 2 && !down,
          onStep: d2 < 12 ** 2 && !down ? this.onStep : undefined,
          fighting: p.mode === 'fight',
          flinch: p.flinch,
          down,
          idle: p.idle,
          tempo: p.tempo,
          heavy: p.heavy,
          facePhase: p.ph,
          balance: !down && !f && p.mode !== 'sit' && p.mode !== 'fight' ? p.balance : null,
          standing:
            p.mode === 'stand' &&
            /^(idle|idle2|talk|talkI|phoneI|phone|fold|agree|yes|no|headShake)$/.test(p.act || 'idle'),
          alignFeet: Boolean(a.tpl.pedestrian) && d2 < 12 ** 2,
          reaction:
            f > 0 && d2 < 22 ** 2
              ? { time: p.mode === 'getup' ? p.upT : p.downT, recovering: p.mode === 'getup', vx: p.kx, vz: p.kz }
              : null,
        }
      );
      if (a.scanContacts) a.scanContacts.update(a, p.y, d2 < 12 ** 2 && !down && !f ? groundAt : null);
      if (!down && !f && (p.umbO > 0.02 || p.coverO > 0.02)) weatherArms(a, p);
      a.posed = true;
      a.movedAt = lod.drawn;
    }
    lod.tick++;
  }
}
// Three otherwise draws every part of a nearby off-camera pedestrian in
// the colour pass just to keep their shadow. Use a conservative whole-body
// sphere for each camera, including the sun. In mesh space this also handles
// the different authoring scales of the scans and clothed rigs. No per-frame
// vertex skinning is needed to compute the bounds.
function boundCrowdRig(a) {
  const relative = new THREE.Matrix4();
  a.root.updateMatrixWorld(true);
  for (const m of a.meshes) {
    if (!m.isSkinnedMesh || m.frustumCulled) continue;
    relative.copy(m.matrixWorld).invert().multiply(a.root.matrixWorld);
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.7, 0), 2.6).applyMatrix4(relative);
    m.frustumCulled = true;
  }
}

const skeletonUpdate = THREE.Skeleton.prototype.update,
  keep = () => {};
// A person who was not re-posed this frame: if the body has not moved either, its bones keep last frame's
// world matrices and bone texture. Otherwise the skeleton follows the moved body as usual. Several ticks can pass
// between two frames on a slow machine: `drawn` counts the frames, and a pose has to be in one before it is kept.
function freeze(a, drawn) {
  const r = a.root,
    k = (a.key ||= new Float64Array(6));
  const still =
    r.visible &&
    !a.posed &&
    a.movedAt !== drawn &&
    k[0] === r.position.x &&
    k[1] === r.position.y &&
    k[2] === r.position.z &&
    k[3] === r.rotation.x &&
    k[4] === r.rotation.y &&
    k[5] === r.scale.x;
  k[0] = r.position.x;
  k[1] = r.position.y;
  k[2] = r.position.z;
  k[3] = r.rotation.x;
  k[4] = r.rotation.y;
  k[5] = r.scale.x;
  a.posed = false;
  if (!still) a.movedAt = drawn;
  if (still === a.frozen) return;
  // matrixWorldAutoUpdate alone still traverses all child bones in r170.
  a.frozen = still;
  r.userData.restingPose = still;
  for (const sk of (a.skeletons ||= [...new Set(a.meshes.map((m) => m.skeleton).filter(Boolean))]))
    sk.update = still ? keep : skeletonUpdate;
}
function thaw(a) {
  a.key?.fill(NaN);
  if (!a.frozen) return;
  a.frozen = false;
  a.root.userData.restingPose = false;
  for (const sk of a.skeletons) sk.update = skeletonUpdate;
}
