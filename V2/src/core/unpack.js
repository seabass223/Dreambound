// The archive is deliberately self-identifying. Standard GLBs (including
// those served with HTTP compression) take the unchanged synchronous path.
export function unpackModel(bytes) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 6 || new DataView(bytes).getUint32(0) !== 0x494d5731)
    return null;
  const gz = new Uint8Array(bytes, 4);
  if (typeof DecompressionStream === 'function') {
    return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return import('three/addons/libs/fflate.module.js').then(({ gunzipSync }) => gunzipSync(gz).buffer);
}
