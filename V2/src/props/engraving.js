// The engraved bed and the glass share the console's existing placements
// and batches. No screen-space decals. The lathe marks follow their gears.
import * as T from 'three';
const pitch = (28 * Math.PI) / 180;
const panel = new T.Matrix4()
  .makeRotationY((-35 * Math.PI) / 180)
  .multiply(new T.Matrix4().makeTranslation(0, 1.7, 2.35))
  .multiply(new T.Matrix4().makeRotationX(pitch));
const coordinates = panel.clone().invert();

export function convexDials() {
  const pos = [],
    norm = [],
    uv = [],
    colors = [],
    indices = [];
  const p = new T.Vector3(),
    n = new T.Vector3();
  const row = 40;
  const profile = [
    [0, 0.0542, 0],
    [0.037, 0.0536, 0.048],
    [0.061, 0.0518, 0.098],
    [0.069, 0.0496, 0.31],
    [0.071, 0.045, 0.65],
    [0.0716, 0.042, 0.89],
  ];
  for (const x of [-0.38, 0.38]) {
    const base = pos.length / 3;
    for (let j = 0; j < profile.length; j++) {
      const [r, h, a] = profile[j];
      for (let k = 0; k < (j === 0 ? 1 : row); k++) {
        const c = Math.cos((k * Math.PI * 2) / row),
          s = -Math.sin((k * Math.PI * 2) / row);
        p.set(x + r * c, h, r * s - 0.02).applyMatrix4(panel);
        n.set(a * c, 1 - a * 0.77, a * s).transformDirection(panel);
        pos.push(p.x, p.y, p.z);
        norm.push(n.x, n.y, n.z);
        uv.push(0.5 + (r * c) / 0.144, 0.5 - (r * s) / 0.144);
        colors.push(62102, 64894, 65535, 65535);
        if (j > 0) {
          const hi = base + 1 + row * (j - 1);
          const v = hi + k,
            w = hi + ((k + 1) % row);
          if (j === 1) indices.push(base, v, w);
          else indices.push(v - row, v, w, v - row, w, w - row);
        }
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new T.BufferAttribute(new Float32Array(pos.length / 3), 1));
  g.setAttribute('color', new T.Uint16BufferAttribute(colors, 4, true));
  g.setIndex(indices);
  return g;
}

export function agedMetal(sh, engraving) {
  sh.uniforms.uStamp = { value: engraving };
  sh.uniforms.uDashboard = { value: coordinates };
  sh.vertexShader =
    'uniform mat4 uDashboard; varying vec3 vPanel; varying vec3 vFrame;\n' +
    sh.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
    // Transform unskinned coordinates, so lathe marks track the axle.
    vPanel=(uDashboard*vec4(position,1.)).xyz;
    vFrame=vec3(vPanel.x,.97+.8829476*vPanel.y-.46947156*vPanel.z,
                             .46947156*vPanel.y+.8829476*vPanel.z);`
    );
  sh.fragmentShader =
    'uniform sampler2D uStamp; varying vec3 vPanel; varying vec3 vFrame;\n' +
    sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
    vec2 etchedUV=vec2(.5+vPanel.x/1.344,1.-(vPanel.z+.238)/.472);
    vec3 stamp=texture2D(uStamp,etchedUV).rgb;
    // Restrict the lettering to the black plate, under every toggle,
    // bezel and bolt. Apply contact shade separately from exposed paint.
    float sheet=(1.-step(.00052,abs(vPanel.y-.030705)))
              *(1.-step(.025,abs(.35-vColor.a)))
              *step(abs(etchedUV.x-.5),.497)*step(abs(etchedUV.y-.5),.497);
    vec2 xy=vec2(abs(vFrame.x),vFrame.y);
    vec3 rel=vec3(length(xy-vec2(.2241,.7048)),length(xy-vec2(.4161,.7048)),length(xy-vec2(.38,.50)));
    float axisPart=step(.22,vFrame.z)*step(vFrame.z,.54)*step(xy.x,.61)*step(xy.y,.91)*step(.218,xy.y);
    float brass=smoothstep(.21,.49,vColor.r-vColor.b)*axisPart;
    float latheD=min(rel.z, min(rel.x, rel.y));
    float fillet=smoothstep(.008,.027,latheD);
    float rate=1.-smoothstep(.00072,.0037,fwidth(latheD));
    float rings=sin(1238.*latheD)*.038+sin(2134.*latheD)*.067;
    float steel=clamp(vColor.a*2.-.8,0.,1.);
    vec2 toolUV=vFrame.xy*vec2(38.,23.)+.41*vFrame.zz+vec2(.48,1.84);
    float scaleL=1.-smoothstep(.008,.026,max(fwidth(vFrame.x),fwidth(vFrame.y)));
    float patinaMask=clamp((.834-sampledDiffuseColor.r)*3.98,0.,1.);
    float age=(.71*dbNoise(toolUV*.23)+.29*dbNoise(toolUV*1.36));
    float tarnish=clamp(1.55*(age-.51)+patinaMask*.73,0.,1.)*scaleL;
    vec3 mill=diffuseColor.rgb*mix(vec3(.91,.78,.58),vec3(1.21,1.09,.98),age);
    mill*=vec3(1.04,1.06,1.12)*(1.+rate*fillet*rings);
    vec3 bronze=mix(mill,mill*vec3(.55,.71,.74),tarnish*.67);
    vec3 oxide=vec3(.072,.16,.119);
    diffuseColor.rgb=mix(diffuseColor.rgb,bronze,brass);
    diffuseColor.rgb=mix(diffuseColor.rgb,oxide,smoothstep(.62,.89,tarnish)*brass*.46);
    diffuseColor.rgb*=1.+(.29*(age-.46)-.15*patinaMask)*steel*scaleL;
    float inscription=stamp.r*sheet;
    vec3 plaque=mix(vec3(.020,.032,.040),vec3(.044,.055,.059),sampledDiffuseColor.r);
    plaque*=.73+.43*age;
    plaque*=1.-.78*stamp.g;
    plaque=mix(plaque,vec3(.36,.33,.25),stamp.b*.38);
    plaque=mix(plaque,vec3(.905,.729,.368),stamp.r);
    diffuseColor.rgb=mix(diffuseColor.rgb,plaque,sheet);
  `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
    float roughnessFactor = mix(.51,.23,vColor.a)+.14*patinaMask;
    roughnessFactor+=brass*(.15*tarnish+rate*.46*rings);
    roughnessFactor=mix(roughnessFactor,.429-.18*stamp.r+.091*stamp.g,sheet);
    `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
    float metalnessFactor = vColor.a*(.946-.10*patinaMask-.16*tarnish);
    metalnessFactor=mix(metalnessFactor,.38+.29*stamp.r,sheet);
    `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
    // Offset the reflected image at either edge of a milled character.
    vec3 e = vec3(dFdx(inscription),dFdy(inscription),0.);
    normal=normalize(normal+e*.16*sheet);`
      );
}

// Stove enamel with a fine orange peel, patches burnished by handling,
// and darker dust gathered against the metal rim. Preserve the lens shade.
export function enamelWear(sh) {
  sh.uniforms.uDashboard = { value: coordinates };
  sh.vertexShader =
    'uniform mat4 uDashboard; varying vec3 vEnamel;\n' +
    sh.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
    vEnamel=(uDashboard*vec4(position,1.)).xyz;`
    );
  sh.fragmentShader =
    'varying vec3 vEnamel;\n' +
    sh.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
    vec2 eDim=vEnamel.xz+vEnamel.y*vec2(.471,-1.62);
    vec2 frameE=vec2(abs(vEnamel.x),abs(vEnamel.z+.0131));
    float hood=step(abs(.55-vColor.a),.028)*step(abs(vEnamel.y),.058)*step(frameE.x,.77)*step(frameE.y,.31);
    float fineGrain=dbNoise(eDim*201.);
    float grainK=1.-smoothstep(.004,.009,length(fwidth(eDim)));
    float wear=dbNoise(eDim*18.)*.73+fineGrain*.27;
    float nearRim=min(abs(frameE.x-.747),abs(abs(vEnamel.z)-.276));
    float plateD=length(max(frameE-vec2(.65,.21),0.));
    float closeD=1.-smoothstep(.001,.024,plateD);
    float worn=hood*(1.-smoothstep(.001,.014,nearRim))*smoothstep(.39,.7,wear);
    vec3 basePaint=diffuseColor.rgb;
    basePaint*=mix(vec3(1.),vec3(.78,1.08,1.08)*(.803+.41*wear),.85*hood);
    basePaint*=1.-.63*closeD*hood;
    diffuseColor.rgb=mix(basePaint,vec3(.246,.213,.154),worn);
  `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
    float roughnessFactor = mix(vColor.a,.45+.23*(wear-.5),hood)-.17*worn;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
    vec2 peel=vec2(dFdx(fineGrain),dFdy(fineGrain));
    normal=normalize(normal+vec3(peel,0.)*.185*grainK*hood);`
      );
}
