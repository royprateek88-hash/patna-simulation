# Experimental WebGPU renderer (branch `gfx/webgpu`)

Run with `?renderer=webgpu`. Without the flag the game loads the WebGL build and renderer exactly as on
`gfx/next`; that is the fallback, and it stays the default. Where a browser has no WebGPU,
`WebGPURenderer` drops to its own WebGL 2 backend (`window.__renderBackend` says which is running).

## Status

- Boots and runs on the WebGPU backend (Apple M4, Metal 3, headless Chromium) with no errors.
- Not ported yet, so these look wrong under `?renderer=webgpu`:
  - The sky: a `ShaderMaterial`, so the stand-in draws nothing and the sky is black.
  - Lighting: no environment map, because the sky also feeds it.
  - Traffic wheels: float beside the cars, because they are placed by a vertex-shader injection.
  - The GLSL looks of roads, ground, trees and houses: they fall back to plain standard materials.

## Audit of the WebGL architecture (three.js r170)

| What | Count | Where | WebGPU path |
| --- | --- | --- | --- |
| `onBeforeCompile` GLSL injections | 71 in 31 files | `road-look.js` (roads, stone, pavers), `ground-pbr.js`, `trees.js` and `tree-impostor.js`, `houses.js` and `house-pbr.js`, `core/assets.js` (vehicles, wheels), `env/wet.js`, `chowpati.js`, and others | Ignored by `WebGPURenderer`. Each look becomes TSL nodes on a `MeshStandardNodeMaterial` (`colorNode`, `roughnessNode`, `normalNode`, `positionNode`). `road-look.js`'s `inject()` is the one funnel for most of them, so porting it ports many at once. |
| `ShaderMaterial` | 8 | sky (2), weather, wet, screen effects, vehicle shadows, `patna-props.js`, `drive-life.js` | The shim's stand-in hides them. Each port registers `webgpuPorts[name]`. |
| Global shader-chunk edits | 1 | `sky.js installAtmosphericDepth` (sun-directional haze, shadow rim fade, tile screen-door fade) | One `scene.fogNode` in TSL, plus a shadow-rim term. |
| WebGL render targets | 8 | `main.js`, `stream/chunks.js`, `car-reflections.js` (cube camera), `screen-effects.js`, `sky.js` | `RenderTarget` / `CubeRenderTarget` work under WebGPU. Only the GLSL passes that read them need porting. |
| Post chain | 1 | `screen-effects.js` (GTAO, depth-aware upsample, bloom, grade, FXAA, grain) | Three's TSL `PostProcessing` with `pass()`, `ao()`, `bloom()` and a TSL grade node. This is also where real indirect light (SSGI) and better AO become possible. |

The shim (`lib/three-webgpu.js`) covers the import-level gaps: `ShaderChunk`, `UniformsLib`, `ShaderLib`,
`UniformsUtils` and `ShaderMaterial`. It also covers two runtime ones: scene-field defaults on `Object3D`,
and the r170 `compileAsync` argument shift.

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
