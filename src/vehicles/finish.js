import { WU } from '../env/wet.js';

// The fleet meshes use metres in the vehicle frame. Keep road spray attached
// to the panels through turns and instance transforms, with no extra passes.
function coat(shader) {
  shader.uniforms.bodyWet = WU.uWetW;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float crush;\nvarying float bodyCrush;\nvarying vec3 bodyPoint;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nbodyPoint=position;\nbodyCrush=crush;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec3 bodyPoint;
      varying float bodyCrush;
      uniform float bodyWet;
      float panelHash(vec2 uv) {
        vec3 p=fract(uv.xyx*vec3(.1031,.103,.0973));
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float nearBody=1.-smoothstep(12.,44.,length(vViewPosition));
      float along=bodyPoint.z+bodyPoint.x*.71;
      vec2 panelUV=vec2(along,bodyPoint.y);
      float footprint=length(fwidth(panelUV));
      float grit=panelHash(floor(panelUV*vec2(135.,210.)));
      float flecks=(grit-.5)*(1.-smoothstep(.002,.012,footprint));
      float lowerPanel=1.-smoothstep(.23,.82,bodyPoint.y+.035*sin(along*8.)+.12*flecks);
      float dust=lowerPanel*(.15+.12*flecks)*nearBody;
      vec3 sediment=mix(vec3(.215,.153,.092),vec3(.061,.046,.034),bodyWet);
      diffuseColor.rgb=mix(diffuseColor.rgb,sediment,dust);
      diffuseColor.rgb*=1.+flecks*.032*nearBody;
      // Crushed panels lose their paint along the folds: long scrapes down to
      // primer and steel. Undamaged meshes have no crush attribute and read 0.
      float scrape=0.;
      if(bodyCrush>.02){
        // Broad worn patches, broken up by fine scratches and small chips.
        vec3 at=bodyPoint*5.3;
        float patchy=sin(at.x*1.7+sin(at.y*2.3))*sin(at.y*2.1+at.z*1.3)*sin(at.z*1.9+at.x*.7)*.5+.5;
        float worn=smoothstep(.04,.5,bodyCrush)*smoothstep(.42,.86,patchy+bodyCrush*.16);
        float slant=bodyPoint.y+along*.07;
        float lane=floor(slant*310.),dash=floor(along*8.+panelHash(vec2(lane,3.))*9.);
        float line=step(.80,panelHash(vec2(dash,lane)));
        float chip=step(.90,panelHash(floor(panelUV*vec2(150.,165.))));
        float sharp=1.-smoothstep(.003,.014,footprint);
        float grain=mix(.26,max(line*.9,chip),sharp);
        scrape=worn*grain;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.275,.28),scrape*.8);
        diffuseColor.rgb*=1.-.16*bodyCrush;
      }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.65,dust*1.8);
      roughnessFactor=mix(roughnessFactor,.18,bodyWet*.46);
      roughnessFactor=mix(roughnessFactor,.62,scrape);`)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoatRoughness=clamp(material.clearcoatRoughness+dust*.86+
          .022*nearBody*(.5+flecks)-bodyWet*.018,.052,.48);
        material.clearcoat*=(1.-dust*1.9)*(1.-scrape)*(1.-.35*bodyCrush);
      #endif`);
}

export function roadPaint(material) {
  material.onBeforeCompile=coat;
  material.customProgramCacheKey=()=> 'vehicle-road-paint-3';
  return material;
}

// THREE.Material.clone does not retain custom shader callbacks.
export function copyFinish(source) {
  const m=source.clone();
  m.onBeforeCompile=source.onBeforeCompile;
  m.customProgramCacheKey=source.customProgramCacheKey;
  return m;
}

// Laminated glass stays in its frame when it breaks. Cracks spread from the
// damaged edge and the crushed pane turns white.
export function crackedGlass(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float crush;\nvarying float paneCrush;\nvarying vec3 panePoint;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\npaneCrush=crush;\npanePoint=position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying float paneCrush;
      varying vec3 panePoint;
      vec2 paneHash(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.xx+q.yz)*q.zy);
      }
      // Distance to the nearest border between irregular shards.
      float shards(vec2 p) {
        vec2 cell=floor(p),part=fract(p);
        float a=8.,b=8.;
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
          vec2 g=vec2(float(x),float(y));
          float d=length(g+paneHash(cell+g)-part);
          if(d<a){b=a;a=d;}else b=min(b,d);
        }
        return b-a;
      }`)
    .replace('#include <opaque_fragment>', `if(paneCrush>.015){
        vec2 pane=vec2(panePoint.x+panePoint.z*.83,panePoint.y+panePoint.z*.31);
        float coarse=shards(pane*7.),fine=shards(pane*21.);
        float width=max(.035,length(fwidth(pane))*9.);
        float crack=(1.-smoothstep(0.,width,coarse))*smoothstep(.015,.12,paneCrush);
        crack=max(crack,(1.-smoothstep(0.,width*2.2,fine))*smoothstep(.12,.45,paneCrush));
        float frost=smoothstep(.15,.9,paneCrush)*.3;
        float white=max(crack*.85,frost);
        outgoingLight=mix(outgoingLight,vec3(.56,.62,.64)*(.35+.65*min(1.,dot(outgoingLight,vec3(1.4))+.45)),white);
        diffuseColor.a=max(diffuseColor.a,white);
      }
      #include <opaque_fragment>`);
}
