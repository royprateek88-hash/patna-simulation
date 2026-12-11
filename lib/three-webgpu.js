// [webgpu] experimental: the r170 WebGPU build plus stand-ins for the WebGL-only shader tables the game's GLSL
// code reaches for (ShaderChunk, UniformsLib, ShaderLib, UniformsUtils). Under WebGPURenderer the GLSL never runs:
// these only let the modules load, and each GLSL look is ported to TSL one at a time (see WEBGPU.md).
export * from './three.webgpu.min.js';
import { Color } from './three.webgpu.min.js';

export const ShaderChunk = new Proxy({}, { get: (t, k) => (k in t ? t[k] : ''), set: (t, k, v) => ((t[k] = v), true) });
export const UniformsLib = {
  fog: { fogDensity: { value: 0.00025 }, fogNear: { value: 1 }, fogFar: { value: 2000 }, fogColor: { value: new Color(0xffffff) } },
};
export const ShaderLib = {};
const cloneValue = (v) => (v && typeof v.clone === 'function' && !v.isTexture ? v.clone() : Array.isArray(v) ? v.slice() : v);
export const UniformsUtils = {
  clone(src) { const out = {}; for (const k in src) { out[k] = {}; for (const p in src[k]) out[k][p] = cloneValue(src[k][p]); } return out; },
  merge(list) { const out = {}; for (const u of list) Object.assign(out, UniformsUtils.clone(u)); return out; },
};

// GLSL ShaderMaterial does not run under WebGPURenderer. The stand-in keeps the game's code working (it sets
// .uniforms every frame) and draws nothing until that look has a TSL port registered under the material's
// `name` (webgpuPorts[name](params) -> a NodeMaterial whose uniforms read the same .uniforms objects).
import { MeshBasicNodeMaterial } from './three.webgpu.min.js';
export const webgpuPorts = {};
export const webgpuMissing = new Set();
export class ShaderMaterial extends MeshBasicNodeMaterial {
  constructor(params = {}) {
    super();
    const { uniforms = {}, vertexShader, fragmentShader, defines, extensions, glslVersion, lights, fog, ...rest } = params;
    this.uniforms = uniforms; this.defines = defines || {}; this.isShaderMaterialStandIn = true;
    const port = webgpuPorts[rest.name];
    for (const k of ['name', 'transparent', 'depthWrite', 'depthTest', 'side', 'blending', 'opacity', 'toneMapped', 'premultipliedAlpha']) if (k in rest) this[k] = rest[k];
    if (port) port(this, params);
    else { this.visible = false; webgpuMissing.add(rest.name || (fragmentShader || '').slice(0, 60)); }
  }
}

// The game compiles and draws plain groups as well as the scene (WebGLRenderer takes any Object3D);
// WebGPURenderer reads scene-only fields off whatever it is given, so give every Object3D their null defaults.
import { Object3D } from './three.webgpu.min.js';
for (const k of ['overrideMaterial', 'environment', 'background', 'fog', 'backgroundNode', 'environmentNode', 'fogNode'])
  if (!(k in Object3D.prototype)) Object.defineProperty(Object3D.prototype, k, { value: null, writable: true, configurable: true });

// r170 bug (fixed upstream in r171): Renderer.compileAsync calls _renderTransparents(list, camera, scene, lights)
// without the double-pass list, shifting every argument by one. Put it back.
import { WebGPURenderer } from './three.webgpu.min.js';
{
  const R = Object.getPrototypeOf(WebGPURenderer.prototype), orig = R._renderTransparents;
  R._renderTransparents = function (list, a, b, c, d) {
    return arguments.length === 4 ? orig.call(this, list, [], a, b, c) : orig.call(this, list, a, b, c, d);
  };
}
