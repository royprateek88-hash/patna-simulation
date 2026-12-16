import * as THREE from 'three';
import * as SkeletonUtils from '../../lib/addons/SkeletonUtils.js';
import { portraitShader, portraitFor } from '../pedestrians/portraits.js';
import { faceShader } from '../pedestrians/officer-face.js';
import { FAR_SCAN } from '../pedestrians/scan-review.js';

// The cheapest crowd tier: one camera-facing card per person, cut from that person's own rig. Every template
// the crowd can draw (base cast, streamed cast, district rigs) owns one row of the atlas, rendered here from the
// same meshes and materials as its avatar, so a person keeps body, clothes and colours when the avatar is released.
// A row holds these poses, each seen from the front, the left side (mirrored for the right) and the back.
const STILL = ['idle', 'sitC', 'sitG', 'crouch'], WALK = 8, RUN = 6;
const POSES = STILL.length + WALK + RUN, VIEWS = 3;
const TALL = 2.2, WIDE = 1.1, RUN_WIDE = 1.5, BELOW = .03;   // metres covered by a cell
// Wardrobe texels are stored at full alpha, everything else at PLAIN. The atlas is premultiplied, so colour stays
// right under filtering and the alpha also tells the tint where the clothes are.
const PLAIN = .8;
const SPARE = 1;   // rows kept for a rig a district registers later

function cardMaterial(source, tpl) {
  const wardrobe = source.name === 'NPC_Wardrobe', base = wardrobe && tpl.palettes?.[0];
  const material = new THREE.MeshLambertMaterial({
    map: source.map, color: source.color, side: source.side, vertexColors: source.vertexColors,
    alphaTest: source.alphaTest || (source.transparent ? .35 : 0), blending: THREE.NoBlending,
  });
  if (base) material.color.multiply(new THREE.Color(base));
  const portrait = portraitFor(source), face = source.name === 'NPC_Skin' && tpl.faceMap;
  material.onBeforeCompile = (shader) => {
    if (portrait) portraitShader(shader, portrait, new THREE.Vector3());
    if (face) faceShader(shader, face);
    shader.uniforms.cardInk = { value: wardrobe ? 1 : PLAIN };
    shader.fragmentShader = 'uniform float cardInk;\n' + shader.fragmentShader
      .replace('#include <dithering_fragment>', 'gl_FragColor = vec4(gl_FragColor.rgb * cardInk, cardInk);');
  };
  material.customProgramCacheKey = () => 'card-bake' + (portrait ? '-portrait' : '') + (face ? '-face' : '');
  return material;
}

export class PeopleCards {
  constructor(scene, templates, capacity, { low = false } = {}) {
    this.templates = templates;   // live, like the avatar pool's list
    this.capacity = capacity;
    this.rows = [];               // per template: { ready, tall }
    this.queue = [];
    this.inks = [];
    this.cell = low ? 48 : 64;
    this.stats = { ms: 0, worst: 0, renders: 0 };
    this.tints = new Map();
    this.slots = new THREE.Vector2(POSES * VIEWS, 1);
    this.mesh = this.buildMesh();
    scene.add(this.mesh);
  }

  buildMesh() {
    const geo = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
    const attribute = (size) => new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('cardCell', this.cells = attribute(2));
    geo.setAttribute('cardTint', this.tint = attribute(3));
    this.atlas = { value: null };
    this.sun = { value: new THREE.Vector3(0, 1, 0) };   // towards the scene's main light, as the shader's light 0
    const mat = new THREE.MeshStandardMaterial({ alphaTest: .34, alphaToCoverage: true, roughness: .9 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.cardAtlas = this.atlas;
      shader.uniforms.cardSlots = { value: this.slots };
      shader.uniforms.cardSun = this.sun;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec2 cardCell; attribute vec3 cardTint;
          uniform vec2 cardSlots; uniform vec3 cardSun;
          varying vec2 vCard; varying vec3 vCardTint;`)
        .replace('#include <uv_vertex>', `
          vec3 cardAt = instanceMatrix[3].xyz;
          vec2 toEye = normalize(cameraPosition.xz - cardAt.xz);
          float cardScale = length(instanceMatrix[1].xyz);
          // which side of the body faces the camera
          float ahead = dot(toEye, instanceMatrix[2].xz) / cardScale, left = dot(toEye, instanceMatrix[0].xz) / cardScale;
          float cardView = ahead > .7 ? 0. : ahead < -.7 ? 2. : 1.;
          vec2 cardUv = uv;
          if (cardView == 1. && left < 0.) cardUv.x = 1. - cardUv.x;
          vCard = (vec2(cardCell.x * ${VIEWS}. + cardView, cardCell.y) + mix(vec2(.012, .006), vec2(.988, .994), cardUv)) / cardSlots;
          vCardTint = cardTint;`)
        // A body is round: across its width the sun side, the shaded side and the lit rim average to what the
        // avatar shows. Shading the card itself that way splits it down the middle under a side sun, so the card
        // gets one normal that catches that average, and the renderer's own lights and shadows do the rest.
        .replace('#include <beginnormal_vertex>', `
          float cardWidth = cardCell.x >= ${(STILL.length + WALK).toFixed(1)} ? ${RUN_WIDE} : ${WIDE};
          vec3 cardFront = normalize(vec3(toEye.x, .2, toEye.y)), cardSide = vec3(toEye.y, 0., -toEye.x);
          // the body's normals are cardFront turned sideways by up to 50 degrees: average their sun term, then turn
          // cardFront sideways (the least way) to the angle that receives that much
          float sunAhead = dot(cardFront, cardSun), sunSide = dot(cardSide, cardSun), cardLit = 0.;
          for (int i = 0; i < 8; i++) { float s = (float(i) - 3.5) * .34; cardLit += max(0., (sunAhead + s * sunSide) * inversesqrt(1. + s * s)) / 8.; }
          float sunAt = atan(sunSide, sunAhead), turn = acos(clamp(cardLit / max(length(vec2(sunAhead, sunSide)), 1e-4), -1., 1.));
          float turnA = mod(sunAt + turn + PI, PI2) - PI, turnB = mod(sunAt - turn + PI, PI2) - PI;
          float cardTurn = abs(turnA) < abs(turnB) ? turnA : turnB;
          vec3 cardNormal = cardFront * cos(cardTurn) + cardSide * sin(cardTurn);
          vec3 objectNormal = transpose(mat3(instanceMatrix)) * cardNormal;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position.x * cardWidth * toEye.y, position.y * ${TALL} - ${BELOW}, -position.x * cardWidth * toEye.x) * cardScale;`)
        .replace('#include <project_vertex>', `
          vec4 mvPosition = viewMatrix * modelMatrix * vec4(cardAt + transformed, 1.0);
          gl_Position = projectionMatrix * mvPosition;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D cardAtlas; varying vec2 vCard; varying vec3 vCardTint;`)
        .replace('#include <map_fragment>', `
          vec4 card = texture2D(cardAtlas, vCard);
          diffuseColor.rgb *= card.rgb / max(card.a, .02) * mix(vec3(1.), vCardTint, smoothstep(${PLAIN}, 1., card.a));
          diffuseColor.a = min(1., card.a / ${PLAIN});`)
        // Folds and limbs shade part of a sunlit body and catch some sun on a backlit one; a flat card has neither.
        // Values fitted to the avatars seen from four sides of the sun.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directDiffuse *= .75;
          #if NUM_DIR_LIGHTS > 0
            reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI * .04;
          #endif`);
    };
    mat.customProgramCacheKey = () => 'crowdCard';
    const mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    mesh.frustumCulled = false; mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = 'crowd cards';
    mesh.onBeforeRender = (renderer, scene) => {
      // three puts the shadow-casting directional light first; that is the sun by day and the moon by night
      if (this.light?.parent !== scene) this.light = scene.children.find((o) => o.isDirectionalLight && o.castShadow) || null;
      if (!this.light) return;
      const m = this.light.matrixWorld.elements, t = this.light.target.matrixWorld.elements;
      this.sun.value.set(m[12] - t[12], m[13] - t[13], m[14] - t[14]).normalize();
    };
    return mesh;
  }

  // ---------- drawing ----------
  isReady(id) { return !!this.rows[id]?.ready; }
  // Can this person be drawn as themselves? Otherwise their row moves to the front of the bake.
  has(id) {
    if (this.isReady(id)) return true;
    const k = this.queue.findIndex((job) => job.id === id);
    if (k > 0 && !this.queue[0].root) this.queue.unshift(...this.queue.splice(k, 1));
    return false;
  }
  set(n, matrix, id, pose, palette) {
    this.mesh.setMatrixAt(n, matrix);
    this.cells.setXY(n, pose, id);
    const { r, g, b } = this.tintOf(id, palette);
    this.tint.setXYZ(n, r, g, b);
  }
  // Rows are baked in the template's first palette; the instance carries the change from it.
  tintOf(id, palette) {
    const key = id + ':' + palette;
    let tint = this.tints.get(key);
    if (!tint) {
      const base = new THREE.Color(this.templates[id].palettes?.[0] || 0xffffff);
      tint = new THREE.Color(palette || 0xffffff);
      tint.setRGB(tint.r / base.r, tint.g / base.g, tint.b / base.b);
      this.tints.set(key, tint);
    }
    return tint;
  }
  static pose(p) {
    if (p.mode === 'sit') return p.act === 'sitG' ? 2 : 1;
    const phase = p.phase ?? p.ph ?? 0;
    if (p.animSpeed > 2.55) return STILL.length + WALK + Math.floor(phase * RUN) % RUN;
    if (p.animSpeed > .095) return STILL.length + Math.floor(phase * WALK) % WALK;
    return p.act === 'crouch' ? 3 : 0;
  }
  commit(n) {
    this.mesh.count = n;
    if (!n) return;
    for (const attribute of [this.mesh.instanceMatrix, this.cells, this.tint]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  // ---------- baking ----------
  // Called ahead of a scene render. `ms` bounds the CPU time spent; Infinity (under the loading screen) bakes all.
  bake(renderer, ms) {
    for (let id = this.rows.length; id < this.templates.length; id++) { this.rows.push({ ready: false, tall: 1 }); this.queue.push({ id, pose: 0 }); }
    if (!this.queue.length) return false;
    const start = performance.now(), target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
    if (!this.target) this.open(renderer);
    renderer.setClearColor(0, 0);
    if (this.templates.length > this.limit) this.reserve(renderer);
    const done = [];
    let finished = false;
    while (this.queue.length) {
      const job = this.queue[0];
      if (!job.root) this.pose(job);
      this.shoot(renderer, job);
      const last = ++job.pose === POSES;
      // Mip levels cover the whole atlas: build them once per finished batch, with its last copy.
      const mips = last && (this.queue.length === 1 || performance.now() - start > ms || ms < Infinity);
      this.copy(renderer, job, mips);
      if (last) { this.queue.shift(); this.close(job); done.push(job.id); }
      if (mips) { for (const id of done.splice(0)) this.rows[id].ready = true; finished = true; }
      if (performance.now() - start > ms) break;
    }
    renderer.autoClear = autoClear; renderer.setClearColor(clear, alpha);
    renderer.setRenderTarget(target, face, mip);
    if (!this.queue.length) { this.scratch.dispose(); this.scratch = null; }
    const spent = performance.now() - start;
    this.stats.ms += spent; this.stats.worst = Math.max(this.stats.worst, spent);
    return finished;
  }

  open(renderer) {
    const w = this.cell, h = w * 2;
    this.studio = new THREE.Scene();
    this.studio.matrixWorldAutoUpdate = false;
    // Even light: the card holds the surface colour and the game's own sun and sky light it.
    const sky = new THREE.HemisphereLight(0xffffff, 0xa6a29c, Math.PI * 1.12);
    this.studio.add(sky); sky.updateMatrixWorld();
    this.cameras = [[0, 1], [1, 0], [0, -1]].map(([x, z], k) => {
      const camera = new THREE.OrthographicCamera(-.5, .5, 1, 0, .5, 7);
      camera.position.set(x * 4, 0, z * 4); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
      camera.viewport = new THREE.Vector4(k * w * 2, 0, w * 2, h * 2);
      return camera;
    });
    this.rig = new THREE.ArrayCamera(this.cameras);
    this.printer = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { source: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'uniform sampler2D source; varying vec2 at; void main() { gl_FragColor = texture2D(source, at); }',
    }));
    this.printer.frustumCulled = false;
    this.flat = new THREE.Camera();
    this.reserve(renderer);
    // A lost context takes the atlas contents with it; everything is drawn again from the rigs.
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      for (const job of this.queue) if (job.root) this.close(job);
      this.queue = []; this.rows = [];
    });
  }

  // The atlas holds the rigs known so far. When the cast arrives it grows, keeping the rows already drawn.
  reserve(renderer) {
    const old = this.target, w = this.cell, source = this.printer.material.uniforms.source;
    this.limit = this.templates.length + SPARE;
    const target = this.target = new THREE.WebGLRenderTarget(POSES * VIEWS * w, this.limit * w * 2, {
      colorSpace: THREE.SRGBColorSpace, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
    });
    if (old) {
      source.value = old.texture;
      target.viewport.set(0, 0, old.width, old.height);
      renderer.autoClear = false;
      renderer.setRenderTarget(target);
      renderer.render(this.printer, this.flat);
      old.dispose();
      source.value = this.scratch?.texture || null;
    }
    this.atlas.value = target.texture;
    this.slots.y = this.limit;
  }

  pose(job) {
    const tpl = this.templates[job.id], root = job.root = SkeletonUtils.clone(tpl.root);
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1);
    job.materials = new Map();
    const drop = [];
    root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mesh.visible = !(tpl.scan && mesh.name !== FAR_SCAN) && !(tpl.adults && mesh.userData.crowdDetail === 1);
      if (!mesh.visible) { drop.push(mesh); return; }
      mesh.frustumCulled = false;
      const source = mesh.material;
      if (!job.materials.has(source)) job.materials.set(source, cardMaterial(source, tpl));
      mesh.material = job.materials.get(source);
    });
    for (const mesh of drop) if (!mesh.children.length) mesh.removeFromParent();
    root.updateMatrixWorld(true);
    // a porter's load stands above the usual frame
    const top = Math.max(0, ...this.loads(root).map((mesh) => new THREE.Box3().setFromObject(mesh).max.y));
    this.rows[job.id].tall = Math.max(1, (top + .08) / (TALL - BELOW));
    job.mixer = new THREE.AnimationMixer(root);
    this.scratch ??= new THREE.WebGLRenderTarget(VIEWS * this.cell * 2, this.cell * 4, { colorSpace: THREE.SRGBColorSpace });
    this.printer.material.uniforms.source.value = this.scratch.texture;
  }
  loads(root) { const out = []; root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh && o.visible) out.push(o); }); return out; }

  shoot(renderer, job) {
    const { clips, gaits } = this.templates[job.id], k = job.pose, { mixer, root } = job;
    const running = k >= STILL.length + WALK, moving = k >= STILL.length;
    const name = running ? ['run', 'sprint', 'walk'].find((key) => clips[key]) : moving ? 'walk' : STILL[k];
    const clip = clips[name] || (k === 2 && clips.sitC) || clips.idle;
    // Moving cards step through whole frames, so take the middle of each, in the stride phase the avatar uses.
    const step = running ? (k - STILL.length - WALK + .5) / RUN : (k - STILL.length + .5) / WALK;
    const time = moving ? (step + (gaits?.[name]?.offset || 0)) % 1 * clip.duration : Math.min(.68, clip.duration * .4);
    mixer.stopAllAction(); mixer.clipAction(clip).reset().play().time = time; mixer.update(0);
    root.updateMatrixWorld(true);
    const { tall } = this.rows[job.id], width = (running ? RUN_WIDE : WIDE) * tall / 2;
    for (const camera of this.cameras) {
      camera.left = -width; camera.right = width; camera.bottom = -BELOW * tall; camera.top = (TALL - BELOW) * tall;
      camera.updateProjectionMatrix();
    }
    this.studio.add(root);
    renderer.autoClear = true;
    renderer.setRenderTarget(this.scratch);
    renderer.render(this.studio, this.rig);
    this.studio.remove(root);
    this.stats.renders++;
  }
  copy(renderer, { id, pose }, mips) {
    const w = this.cell, { target } = this;
    target.texture.generateMipmaps = mips;
    target.viewport.set((pose - 1) * VIEWS * w, id * w * 2, VIEWS * w, w * 2);
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.printer, this.flat);
  }
  close(job) {
    job.mixer.stopAllAction(); job.mixer.uncacheRoot(job.root);
    // Materials stay: releasing the last user of a program would compile it again for the next rig.
    this.inks.push(...job.materials.values());
    const skeletons = new Set(); job.root.traverse((o) => { if (o.skeleton) skeletons.add(o.skeleton); });
    for (const skeleton of skeletons) skeleton.dispose();
    job.root = null;
  }
  bytes() { return this.target ? Math.round(this.target.width * this.target.height * 4 * 4 / 3) : 0; }
}
