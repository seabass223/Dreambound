// Render random points and samples across the narrow interfaces shared by weather,
// lighting and leaf transmission. Compare against the original unbounded masks on
// the same GPU so different vendors' arithmetic cannot move the reference seams.
import assert from 'node:assert/strict';
import { openBrowser } from './browser.mjs';

const reference = `
// 1 inside the Tower bunker's hood, stairwell and room (world/bunker.js), 0 outside: its frame at (uBunA.z, uBunB.x,
// uBunA.w) turned so local +x is (cos, -sin) of uBunA.xy; uBunB = (y, landing ceiling, slope start z, slope);
// uBunC = (stairwell half width, room start z, room half width, room ceiling); uBunD = (far end z, on).
float bunkerMask(vec3 p) {
  if (uBunD.y < 0.5) return 0.0;
  vec2 d = p.xz - uBunA.zw;
  float lx = d.x * uBunA.x - d.y * uBunA.y, lz = d.x * uBunA.y + d.y * uBunA.x, ly = p.y - uBunB.x;
  float room = step(uBunC.y, lz);
  float hw = mix(uBunC.x, uBunC.z, room) + 0.06;
  float ceil = mix(uBunB.y - max(0.0, lz - uBunB.z) * uBunB.w, uBunC.w, room) + 0.05;
  return step(abs(lx), hw) * step(0.12, lz) * step(lz, uBunD.x) * step(ly, ceil);
}
// How deep down the bunker p is: 0 by its door, rising to 1 between frame z = uBunD.z and uBunD.w (down the stair), where
// no daylight reaches even through the open door (0 everywhere while uBunD.w <= uBunD.z).
float bunkerDeep(vec3 p) {
  if (uBunD.w <= uBunD.z) return 0.0;
  vec2 d = p.xz - uBunA.zw;
  return bunkerMask(p) * smoothstep(uBunD.z, uBunD.w, d.x * uBunA.y + d.y * uBunA.x);
}
// The mine adit's drive: uMineA = (cos, sin of its yaw, portal x, z), local +z out of the portal; uMineB = (floor y,
// crown above it, depth, on). Fades in over the first metres behind the portal, where the daylight still reaches.
float mineMask(vec3 p) {
  if (uMineB.w < 0.5) return 0.0;
  vec2 d = p.xz - uMineA.zw;
  float lx = d.x * uMineA.x - d.y * uMineA.y, lz = d.x * uMineA.y + d.y * uMineA.x, ly = p.y - uMineB.x;
  return step(abs(lx), 1.75) * smoothstep(0.3, -1.6, lz) * step(-uMineB.z, lz) * step(-0.4, ly) * step(ly, uMineB.y);
}
// 1 inside an interior (under the cabin's roof, inside the observatory's drum and dome, in the bunker, down the mine
// adit), 0 outside.
float oldRoom(vec3 p) {
  float m = 0.0;
  if (uIntA.z > uIntA.x) {
    float hd = (uIntA.w - uIntA.y) * 0.5;
    float roofY = mix(uIntB.z, uIntB.y, clamp(abs(p.z - uIntB.w) / hd, 0.0, 1.0)) + 0.03;
    m = smoothstep(uIntA.x, uIntA.x + 0.12, p.x) * smoothstep(uIntA.z, uIntA.z - 0.12, p.x)
      * smoothstep(uIntA.y, uIntA.y + 0.12, p.z) * smoothstep(uIntA.w, uIntA.w - 0.12, p.z)
      * step(uIntB.x - 0.3, p.y) * smoothstep(roofY, roofY - 0.04, p.y);
  }
  // Observatory: uObsA = (centre x, centre z, drum inner radius, floor y), uObsB = (wall top, dome centre y, dome radius, on).
  if (uObsB.w > 0.5) {
    float r = length(p.xz - uObsA.xy);
    float drum = smoothstep(uObsA.z + 0.12, uObsA.z + 0.05, r) * step(uObsA.w - 0.3, p.y) * step(p.y, uObsB.x + 0.1);
    float dome = smoothstep(uObsB.z - 0.035, uObsB.z - 0.045, distance(p, vec3(uObsA.x, uObsB.y, uObsA.y))) * step(uObsB.x - 0.2, p.y);
    m = max(m, max(drum, dome));
  }
  return max(max(m, bunkerMask(p)), mineMask(p));
}
`;
const browser = await openBrowser();
try {
  const page = await browser.newPage();
  await page.route('**/roomtest.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
  );
  await page.goto(new URL('roomtest.html', process.env.GAME_URL || 'http://localhost:5173/').href);
  const result = await page.evaluate(async (original) => {
    const { INTERIOR_GLSL } = await import('/src/render/materials.js');
    const size = 512,
      n = size * size;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: false });
    if (!gl) throw Error('WebGL2 unavailable');
    const program = gl.createProgram();
    const shader = (type, s) => {
      const a = gl.createShader(type);
      gl.shaderSource(a, '#version 300 es\nprecision highp float;\n' + s);
      gl.compileShader(a);
      if (!gl.getShaderParameter(a, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(a));
      gl.attachShader(program, a);
    };
    shader(
      gl.VERTEX_SHADER,
      `void main() { gl_Position=vec4(gl_VertexID==1 ? 3.0 : -1.0,gl_VertexID==2 ? 3.0 : -1.0,0.,1.); }`
    );
    shader(
      gl.FRAGMENT_SHADER,
      INTERIOR_GLSL +
        '\n' +
        original +
        `
    uniform highp sampler2D points;
    out vec4 report;
    void main(){
      vec3 p=texelFetch(points,ivec2(gl_FragCoord.xy),0).xyz;
      vec2 a=roomLighting(p), b=vec2(oldRoom(p),bunkerDeep(p));
      report=vec4(float(!(abs(a.x-b.x)<1.e-5)),float(!(abs(a.y-b.y)<1.e-5)),
        float((interiorMask(p)>0.001)!=(b.x>0.001)),float(b.x>0.001));
    }`
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.disable(gl.DITHER);
    const pts = new Float32Array(4 * n),
      pixels = new Uint8Array(4 * n);
    let seed = 64029;
    const r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const report = { points: 0, inside: 0, depth: 0, coverage: 0, rain: 0, examples: [] };
    const set = (k, ...v) => gl.uniform4f(gl.getUniformLocation(program, 'u' + k), ...v);
    for (let run = 0; run < 8; run++) {
      const on = +(run !== 7),
        yaw = run * Math.PI * 0.353,
        cos = Math.cos(yaw),
        sin = Math.sin(yaw),
        slope = run % 2 ? 0.19 : 0.26;
      set('IntA', -5.18, -4.25, on ? 7.45 : -5.18, 4.25);
      set('IntB', 0.65, 3.9278, 6.95, 0);
      set('ObsA', 285, 245, 5.15, 40.33);
      set('ObsB', 44, 43.9, 5.8, on);
      set('BunA', cos, sin, 95, -335);
      set('BunB', 8, 2.5, 1.3, slope);
      set('BunC', 0.7, 8.06, 2.4, -1.79);
      set('BunD', 11.74, on, 1, run === 6 ? 1 : 4);
      set('MineA', cos, sin, 285, 220);
      set('MineB', 17, 2.5, 19, on);
      for (let j = 0; j < n; j++) {
        let x, y, z;
        const s = () => 2 * r() - 1;
        switch (j % 6) {
          case 0:
            z = 4.4 * s();
            x = j % 12 < 6 ? 1.12 + 6.5 * s() : (r() > 0.5 ? -5.12 : 7.39) + s() * 0.1;
            y = run % 2 ? 6.96 - 3.0222 * Math.min(1, Math.abs(z) / 4.25) + s() * 0.038 : 3 + 4 * s();
            break;
          case 1: {
            const t = 6.283185 * r(),
              a = 1.57 * r(),
              b = run % 2 ? 5.76 + s() * 0.015 : 5.9 * r();
            x = 285 + Math.cos(t) * Math.cos(a) * b;
            z = 245 + Math.sin(t) * Math.cos(a) * b;
            y = 43.9 + Math.sin(a) * b;
            break;
          }
          case 2: {
            const t = 6.283185 * r(),
              rad = 5.23 + s() * 0.1;
            x = 285 + Math.cos(t) * rad;
            z = 245 + Math.sin(t) * rad;
            y = 42 + s() * 2.25;
            break;
          }
          case 3: {
            const lz = 6 + 6.2 * s(),
              lx = s() * (lz >= 8.06 ? 2.55 : 0.85);
            x = 95 + cos * lx + sin * lz;
            z = -335 - sin * lx + cos * lz;
            y =
              run % 2
                ? 8.05 + (lz >= 8.06 ? -1.79 : 2.5 - slope * Math.max(0, lz - 1.3)) + 0.2 * s()
                : 7 + 6 * s();
            break;
          }
          case 4: {
            const lz = run % 2 ? -0.7 + 1.15 * s() : -9 + 10.2 * s(),
              lx = 1.95 * s();
            x = 285 + cos * lx + sin * lz;
            z = 220 - sin * lx + cos * lz;
            y = 18 + 1.78 * s();
            break;
          }
          default:
            x = 570 * s();
            y = 100 * s();
            z = 570 * s();
        }
        pts[4 * j] = x;
        pts[4 * j + 1] = y;
        pts[4 * j + 2] = z;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, size, size, 0, gl.RGBA, gl.FLOAT, pts);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (gl.getError() !== gl.NO_ERROR) throw Error('GL error');
      for (let j = 0; j < pixels.length; j += 4) {
        report.points++;
        report.coverage += !!pixels[j];
        report.depth += !!pixels[j + 1];
        report.rain += !!pixels[j + 2];
        report.inside += !!pixels[j + 3];
        if ((pixels[j] || pixels[j + 1] || pixels[j + 2]) && report.examples.length < 3)
          report.examples.push([run, ...pts.slice(j, j + 3)]);
      }
    }
    return report;
  }, reference);
  console.log(result);
  assert.ok(result.inside > 200000 && result.inside < result.points * 0.75);
  assert.equal(result.depth + result.coverage + result.rain, 0);
  console.log('PASS interior');
} finally {
  await browser.close();
}
