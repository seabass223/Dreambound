import * as T from 'three';
import { patchMaterial } from '../render/materials.js';
const P = (...v) => new T.Vector3(...v);
const tau = Math.PI * 2;

// Northern leopard frog. Axes in millimetres, nose along +Z. A paired
// rest and extended pose keeps the feet, webbing and joints attached
// through takeoff. One surface and one draw, even for the close model.
export function frog(fine) {
  const p = [],
    color = [],
    pose = [],
    tag = [],
    index = [];
  const paint = new T.Color();
  const moss = 0x719438,
    thyme = 0x54722e,
    pale = 0xf4e3a8,
    cream = 0xe2c779,
    flank = 0x688039,
    dark = 0x352921,
    black = 0x13150c;
  const put = (point, delta, key, hex, q = 1) => {
    p.push(point.x * 0.001, point.y * 0.001, point.z * 0.001);
    pose.push(delta.x * 0.001, delta.y * 0.001, delta.z * 0.001);
    const c = paint.set(hex).multiplyScalar(q);
    color.push(c.r, c.g, c.b);
    tag.push(key);
  };
  const ring = (sides, rows, f) => {
    const base = tag.length;
    for (let k = 0; k <= rows; k++)
      for (let j = 0; j < sides; j++) {
        f(k, Math.cos((tau * j) / sides), Math.sin((tau * j) / sides), k / rows, j);
        if (!k) continue;
        const a = base + sides * (k - 1) + j,
          b = base + sides * (k - 1) + ((j + 1) % sides);
        index.push(a, b, a + sides, b, b + sides, a + sides);
      }
  };
  const still = P();
  function oval(x, y, z, rx, ry, rz, key, col, n = 10, delta = still) {
    const sides = fine ? n : Math.max(4, Math.floor(0.54 * n));
    ring(sides, Math.max(3, Math.floor(0.6 * sides)), (k, c, s, f) => {
      const t = Math.PI * (f - 0.5);
      const r = Math.max(0.003, Math.cos(t));
      put(P(x + rx * r * c, y + ry * r * s, z + rz * Math.sin(t)), delta, key, col, 0.91 + 0.09 * r * s);
    });
  }
  // A flared knee and a narrower ankle. Endpoint offsets are supplied
  // independently so fingers follow the same wrist as the forearm.
  function link(a, b, r1, r2, col, da = still, db = still, n = 7) {
    const z = b.clone().sub(a).normalize();
    const x = z.clone().cross(P(0, 1, 0));
    if (x.lengthSq() < 0.001) x.copy(z).cross(P(1, 0, 0));
    x.normalize();
    const y = z.clone().cross(x).normalize();
    const target = b.clone().add(db).sub(a).sub(da).normalize();
    const turn = new T.Quaternion().setFromUnitVectors(z, target);
    const thick = r1 > 3;
    ring(fine ? n : 4, fine && thick ? 4 : 2, (k, c, s, f) => {
      const radius = (r1 * (1 - f) + r2 * f) * (0.72 + 0.395 * Math.sin(Math.PI * f));
      const v = x
        .clone()
        .multiplyScalar(c * radius)
        .addScaledVector(y, radius * s);
      const point = a.clone().lerp(b, f).add(v);
      const change = v.clone().applyQuaternion(turn).sub(v).add(da.clone().lerp(db, f));
      put(
        point,
        change,
        thick ? 2 : 1,
        col,
        0.89 + 0.13 * Math.sin(Math.PI * f) + (0.15 * v.y) / Math.max(0.1, radius)
      );
    });
  }
  // Tapered pelvis, saddle, shoulders, brow and wide upper jaw.
  const rows = [
    [-53, 20, 1, 1],
    [-47, 20, 15, 10],
    [-36, 23, 24, 16],
    [-18, 25, 29, 21],
    [-4, 27, 30, 22],
    [10, 32, 29, 19],
    [24, 35, 32, 18],
    [37, 36, 29, 14],
    [47, 32, 24, 11],
    [56, 31, 16, 7],
    [60, 31, 7, 4],
    [61, 31, 0.9, 0.5],
  ];
  const shell = fine ? rows : rows.filter((_, k) => k % 2 === 0 || k === 11);
  ring(fine ? 30 : 10, shell.length - 1, (k, c, s) => {
    const [z, y, rx, ry] = shell[k];
    const angle = Math.sign(c) * Math.abs(c) ** 0.9;
    const bulge = z > 12 ? Math.pow(Math.abs(c), 2) * Math.max(0, s) * 6 : 0;
    put(
      P(rx * angle, y + ry * s + bulge, z),
      still,
      3,
      s < -0.24 ? pale : s < 0.15 ? flank : moss,
      0.81 + 0.2 * s
    );
  });
  oval(0, 24.7, 35, 28, 7.2, 23, 1, cream, 14);
  oval(0, 21, 24, 24, 13, 22, 4, pale, 14);
  if (fine) oval(0, 25.6, 41, 27.4, 3.5, 17.4, 1, dark, 16);
  for (const side of [-1, 1]) {
    const V = (x, y, z) => P(side * x, y, z);
    const hip = V(17, 19, -35),
      knee = V(36, 16, 6),
      heel = V(40, 9, -40),
      foot = V(50, 3, 2);
    const dk = V(-10, -16, -77),
      dh = V(-14, -36, -75),
      df = V(-28, -44, -148);
    link(hip, knee, 16, 11, moss, still, dk, 11);
    link(knee, heel, 8.5, 7, flank, dk, dh, 9);
    link(heel, foot, 4.8, 3.2, thyme, dh, df);
    oval(knee.x, knee.y, knee.z, 8.2, 8.1, 8, 2, thyme, 8, dk);
    oval(heel.x, heel.y, heel.z, 5.3, 5.3, 5.3, 2, thyme, 7, dh);
    const elbow = V(35, 15, 1),
      wrist = V(34, 4, 29);
    const de = V(-4, 2, 19),
      dw = V(-7, 13, 21);
    link(V(22, 24, 15), elbow, 7, 5.6, flank, still, de, 8);
    link(elbow, wrist, 5.9, 3.7, moss, de, dw, 8);
    oval(elbow.x, elbow.y, elbow.z, 4.3, 4, 4.3, 1, thyme, 7, de);
    if (fine) {
      for (const hind of [false, true]) {
        const base = hind ? foot : wrist,
          delta = hind ? df : dw;
        let prevToe, prevBend;
        for (let j = 0; j < (hind ? 5 : 4); j++) {
          const alpha = (j - (hind ? 2 : 1.5)) * 0.41 + 0.27;
          const len = (hind ? 18 : 15) - Math.abs(1.9 - j) * 2;
          const toe = base.clone().add(V(Math.sin(alpha) * len, -2, len * Math.cos(alpha)));
          const bend = hind ? V(0, -4, -1.87 * len * Math.cos(alpha)).add(delta) : delta;
          if (hind && prevToe) {
            // The soft web ends partway along each toe. Both sides of
            // the membrane fold with the same two joints as the foot.
            const inner = base.clone().lerp(prevToe, 0.68);
            const outer = base.clone().lerp(toe, 0.68);
            const centre = base.clone().lerp(inner.clone().lerp(outer, 0.5), 0.81);
            const a = delta.clone().lerp(prevBend, 0.68),
              b = delta.clone().lerp(bend, 0.68);
            const mid = delta.clone().lerp(a.clone().lerp(b, 0.5), 0.81);
            for (const face of [-1, 1]) {
              const first = tag.length;
              for (const [v, d] of [
                [base, delta],
                [inner, a],
                [centre, mid],
                [outer, b],
              ])
                put(v, d, 1, 0x99813e, 0.84);
              const A = first + (face === 1 ? 1 : 3),
                B = first + (face === 1 ? 3 : 1);
              index.push(first, A, first + 2, first, first + 2, B);
            }
          }
          prevToe = toe;
          prevBend = bend;
          link(base, toe, 1.77, 0.88, 0xb79e54, delta, bend, 5);
          oval(toe.x, toe.y, toe.z, 1.58, 1.07, 2.05, 1, 0xd4ad62, 5, bend);
        }
      }
      // Cream dorsolateral folds and a narrow line along the mouth.
      let prev = null;
      for (const [z, y, rx, ry] of rows.slice(1, 8)) {
        const here = V(rx * 0.71, y + ry * 0.741 + 1.1, z);
        if (prev) link(prev, here, 1.4, 1.65, 0xcfd367, still, still, 5);
        prev = here;
      }
      const lip = [V(27, 28, 19), V(28, 27, 37), V(23, 26.1, 49), V(14, 26, 56), V(0, 26, 59)];
      for (let k = 1; k < lip.length; k++) link(lip[k - 1], lip[k], 1, 0.85, dark, still, still, 4);
      oval(side * 30.6, 34, 23, 2.45, 7.7, 7.4, 1, 0x3d421b, 10);
      oval(side * 31.7, 34, 23, 1.9, 5.65, 5.65, 1, 0x9f8445, 9);
      oval(side * 10.5, 38.35, 52.6, 2.12, 1.1, 2.61, 1, thyme, 9);
      oval(side * 10.7, 38.84, 53.3, 1.18, 0.86, 1.82, 1, black, 8);
    }
    // High-set bronze eyes with horizontal pupils, glints and a lid.
    oval(side * 21, 46, 35, 10, 10, 11, 2, thyme, 12);

    oval(side * 22.7, 49.4, 40, 8.9, 8.9, 9.2, 5, 0xe3a73f, 18);

    if (fine) {
      oval(side * 21.7, 55.6, 37.4, 9.5, 4.4, 9.5, 1, thyme, 10);
    }
  }
  const g = new T.BufferGeometry();
  g.setIndex(index);
  for (const [key, a] of Object.entries({ position: p, color, extend: pose, skin: tag }))
    g.setAttribute(key, new T.Float32BufferAttribute(a, key === 'skin' ? 1 : 3));
  g.computeVertexNormals();
  const copy = new T.Float32BufferAttribute(
    p.map((v, i) => v + pose[i]),
    3
  );
  g.setAttribute('position', copy);
  g.computeVertexNormals();
  g.setAttribute('openNormal', g.getAttribute('normal').clone());
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  g.boundingSphere = new T.Sphere(P(), 0.21);
  return g;
}

export function frogSkin(pose, shade) {
  const m = patchMaterial(
    new T.MeshStandardMaterial({ name: 'leopard frog', vertexColors: true, roughness: 0.41, envMapIntensity: 1.2 })
  );
  const patch = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'db:frog';
  m.onBeforeCompile = (sh, r) => {
    patch(sh, r);
    sh.uniforms.uPose = { value: pose };
    sh.uniforms.uOlive = { value: shade };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec4 uPose;
        attribute float skin;
        attribute vec3 extend,openNormal;
        varying vec4 vSkin;`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        objectNormal=mix(objectNormal,openNormal,uPose.y);
        if(dot(objectNormal,objectNormal)<.0001)objectNormal=normal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSkin=vec4(position*1000.,skin);
        transformed+=extend*uPose.y;
        if(skin==4.) {
          vec3 centre=vec3(0.,.024,.020);
          transformed=(transformed-centre)*(1.+vec3(.26,.56,.55)*uPose.x)+centre;
          transformed+=vec3(0.,-.004,.011)*uPose.x;
        }
        if(skin>4.)transformed.y=mix(transformed.y,.049,uPose.z*.975);
        transformed.y+=uPose.w*smoothstep(.005,.034,position.y);`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform vec3 uOlive;
      varying vec4 vSkin;
      float mottling(vec3 p){
        p=fract(p*vec3(.173,.143,.127));p+=dot(p,p.yzx+17.3);
        return fract((p.x+p.y)*p.z);
      }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 p=vSkin.xyz;
        float type=vSkin.w;
        float grade=smoothstep(8.,33.,p.y);
        float visible=1.-smoothstep(.68,4.2,length(fwidth(p)));
        float speck=mottling(floor(p*1.7));
        float cell=mottling(floor(p*.51));
        float dorsum=smoothstep(20.,42.,p.y);
        float stria=.5+.5*sin(1.5*p.x+.35*sin(p.z*.76)+.32*p.z+.59*speck);
        if (type>1.5 && type<3.5) {
          vec2 uv=vec2(p.x+.27*p.z+.5*p.y,p.z+.6*p.y)/vec2(9.8,11.0);
          uv.x+=sin(.32*p.z)*.19;
          uv.y+=sin(.23*p.x)*.14;
          vec2 id=floor(uv);
          float seed=mottling(vec3(id,23.));
          vec2 centre=.24+.53*vec2(seed,mottling(vec3(id,3.)));
          float d=distance(fract(uv),centre)/(.20+.13*seed);
          float spot=1.-smoothstep(.6,1.04,d+(speck-.5)*visible*.52);
          float edge=1.-smoothstep(1.,1.26,d);
          float coverage=(.28+.72*smoothstep(8.,28.,p.y))*(1.-.62*smoothstep(22.,48.,p.z));
          vec3 skinTone=diffuseColor.rgb*uOlive;
          float sideBand=smoothstep(.7,2.7,abs(p.y-32.-.091*p.z+1.4*sin(.18*p.z)));
          float stripe=(1.-sideBand)*smoothstep(17.,26.,abs(p.x))*smoothstep(-19.,14.,p.z);
          skinTone*=vec3(1.04,.94,.86)*(1.+.52*edge*coverage)*(1.-.51*stripe);
          skinTone*=1.+visible*(.34*(cell-.5)+dorsum*(stria-.5)*.19);
          skinTone=mix(skinTone,vec3(.031,.035,.009),.84*spot*coverage);
          float jaw=1.-smoothstep(.5,1.1,abs(p.y-26.75+.039*(p.z-34.)+1.4*sin(p.z*.12)));
          diffuseColor.rgb=mix(diffuseColor.rgb,skinTone,.47+.53*grade);
          diffuseColor.rgb*=1.-.53*jaw*smoothstep(28.,47.,p.z);
        }
        if(type<4.5) diffuseColor.rgb*=1.+.35*(speck-.5)*visible;
        if(type>3.5 && type<4.5){
          // Pale streaks over fine capillaries on the inflated vocal sac.
          float arc=atan(p.x,max(.1,p.z-16.))*23.+.34*sin(p.y);
          float fold=.5+.5*sin(arc*3.+cell*.46);
          diffuseColor.rgb*=mix(vec3(1.),vec3(1.,.85,.71)*(.87+.24*fold),visible);
        }
        float fleck=0.;
        if(type>4.5&&type<5.5) {
          // Paint the bronze iris and pupil together on one cornea.
          // Both eyes retain the same perspective even at grazing angles.
          vec3 w=vec3(abs(p.x)-22.7,p.y-49.4,p.z-40.);
          vec2 eye=vec2(dot(w.xz,vec2(.866,-.5)),w.y-.21);
          float facing=smoothstep(-.5,2.1,dot(w.xz,vec2(.5,.866)));
          float lid=length(eye*vec2(1.,1.065));
          float bronze=facing*(1.-smoothstep(6.8,7.81,lid));
          vec3 iris=mix(vec3(.89,.43,.054),vec3(.44,.21,.028),smoothstep(.2,8.,lid));
          float pupil=length(eye*vec2(.166,.434));
          float lines=sin(atan(eye.y,eye.x)*38.+3.7*lid+2.3*speck);
          iris*=.83+.147*lines+.43*speck;
          vec3 outer=mix(vec3(.032,.014,.007),iris,bronze);
          diffuseColor.rgb=mix(outer,vec3(.0018,.002,.0017),facing*(1.-smoothstep(.90,1.07,pupil)));
          fleck=(1.-smoothstep(.25,1.04,length(eye-vec2(-1.65,3.04))))*facing;
        }
        diffuseColor.rgb*=.59+.41*smoothstep(.3,13.,p.y);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor=type>4.5?.115:mix(.37,.234+.16*speck+.103*cell,visible);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance+=fleck*vec3(.64,.72,.8);`
      );
  };
  return m;
}
