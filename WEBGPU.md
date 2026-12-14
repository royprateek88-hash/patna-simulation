# WebGPU compatibility check

Run `node tools/webgpu-check.mjs` from the repository root with the usual Playwright tooling installed. The test uses an isolated HTTPS fixture and the Three.js r170 WebGPU build under `tools/`. It checks the rendered pixels of a simple scene on forced WebGL 2 and automatic backend selection. Look at the reported backend to see whether native WebGPU actually ran.

The game keeps its WebGL renderer. The prototype from `gfx/webgpu` depended on placeholder shader tables and was missing sky, lighting, road surfaces and correct wheel transforms. A successful fixture checks backend availability only.

## Historical audit from the prototype

Counts below describe the original branch. The game has changed since the audit.

| What | Count | Where | WebGPU path |
| --- | --- | --- | --- |
| `onBeforeCompile` GLSL injections | 71 in 31 files | `road-look.js` (roads, stone, pavers), `ground-pbr.js`, `trees.js` and `tree-impostor.js`, `houses.js` and `house-pbr.js`, `core/assets.js` (vehicles, wheels), `env/wet.js`, `chowpati.js`, and others | Ignored by `WebGPURenderer`. Each look becomes TSL nodes on a `MeshStandardNodeMaterial` (`colorNode`, `roughnessNode`, `normalNode`, `positionNode`). `road-look.js`'s `inject()` is the one funnel for most of them, so porting it ports many at once. |
| `ShaderMaterial` | 8 | sky (2), weather, wet, screen effects, vehicle shadows, `patna-props.js`, `drive-life.js` | The prototype hid these materials. They need native shader implementations. |
| Global shader-chunk edits | 1 | `sky.js installAtmosphericDepth` (sun-directional haze, shadow rim fade, tile screen-door fade) | One `scene.fogNode` in TSL, plus a shadow-rim term. |
| WebGL render targets | 8 | `main.js`, `stream/chunks.js`, `car-reflections.js` (cube camera), `screen-effects.js`, `sky.js` | `RenderTarget` / `CubeRenderTarget` work under WebGPU. Only the GLSL passes that read them need porting. |
| Post chain | 1 | `screen-effects.js` (GTAO, depth-aware upsample, bloom, grade, FXAA, grain) | Three's TSL `PostProcessing` with `pass()`, `ao()`, `bloom()` and a TSL grade node. This is also where real indirect light (SSGI) and better AO become possible. |

## Port order

1. **Sky dome** to TSL. The domes, the physical gradient, haze, sun disc and moon are needed for any
   comparison; clouds, monsoon deck and rain come next. Use a PMREM of the sky for `scene.environmentNode`.
2. **Atmospheric fog** as `scene.fogNode`.
3. **Vehicle and wheel vertex placement** (`core/assets.js`). This is gameplay-visible.
4. **`road-look.js inject()`** to a TSL builder: asphalt, markings, pavers, granite, stone, concrete, grime.
5. **Ground splat**, tree impostors, houses.
6. **Post**: TSL `PostProcessing` with GTAO, bloom and grade, then contact shadows and SSR for wet roads.
7. **Parity check**: the same `tools/` screenshots under both renderers, and frame-time comparison on the M4.
   Promote only when WebGPU matches or beats WebGL at the same preset.
