// A grass transform is a yaw with one horizontal scale, independent
// height, and two rise coefficients for the terrain. These eight
// numbers reconstruct every entry of the 4x4 affine matrix exactly.
// Interleave the three tint channels so one range upload updates both.
import * as T from 'three';
const patched = new WeakSet();

export function grassBuffer(capacity) {
  const buffer = new T.InstancedInterleavedBuffer(new Float32Array(capacity * 11), 11);
  buffer.setUsage(T.DynamicDrawUsage);
  const anchor = new T.InterleavedBufferAttribute(buffer, 4, 0);
  const basis = new T.InterleavedBufferAttribute(buffer, 4, 4);
  const tint = new T.InterleavedBufferAttribute(buffer, 3, 8);
  return { buffer, anchor, basis, tint };
}

function materialShape(m) {
  if (patched.has(m)) return;
  const decorate = m.onBeforeCompile,
    key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => key.call(m) + '|root';
  m.onBeforeCompile = (sh, r) => {
    decorate.call(m, sh, r);
    sh.vertexShader =
      'attribute vec4 grassRoot; attribute vec4 grassBasis;\n' +
      sh.vertexShader.replace(
        'void main() {',
        `
        #define instanceMatrix grassPose
        void main() {
          mat4 grassPose=mat4(
            vec4(grassBasis.x,grassBasis.z,grassBasis.y,0.),
            vec4(0.,grassRoot.w,0.,0.),
            vec4(-grassBasis.y,grassBasis.w,grassBasis.x,0.),
            vec4(grassRoot.xyz,1.));
      `
      );
  };
  patched.add(m);
}

function getMatrixAt(i, matrix) {
  const d = this.instanceMatrix.data.array,
    k = i * 11;
  return matrix.set(
    d[k + 4],
    0,
    -d[k + 5],
    d[k],
    d[k + 6],
    d[k + 3],
    d[k + 7],
    d[k + 1],
    d[k + 5],
    0,
    d[k + 4],
    d[k + 2],
    0,
    0,
    0,
    1
  );
}
function getColorAt(i, c) {
  return c.fromArray(this.instanceColor.data.array, i * 11 + 8);
}

// This is a read-only scatter mesh. All instance edits are made through
// the level's gather. Keep picking and the debug reporter on the same
// data as the shader. No separate CPU-side copy of the visible prefix.
export function bindGrass(mesh, packet) {
  const { anchor, basis, tint } = packet;
  mesh.geometry.setAttribute('grassRoot', anchor);
  mesh.geometry.setAttribute('grassBasis', basis);
  mesh.instanceMatrix = anchor;
  mesh.instanceColor = tint;
  mesh.getMatrixAt = getMatrixAt;
  mesh.getColorAt = getColorAt;
  materialShape(mesh.material);
}

export function storeGrass(data, k, matrix, color, i) {
  const a = 11 * k,
    b = 16 * i,
    c = 3 * i;
  data[a] = matrix[b + 12];
  data[a + 1] = matrix[b + 13];
  data[a + 2] = matrix[b + 14];
  data[a + 3] = matrix[b + 5];
  data[a + 4] = matrix[b];
  data[a + 5] = matrix[b + 2];
  data[a + 6] = matrix[b + 1];
  data[a + 7] = matrix[b + 9];
  data[a + 8] = color[c];
  data[a + 9] = color[c + 1];
  data[a + 10] = color[c + 2];
}
