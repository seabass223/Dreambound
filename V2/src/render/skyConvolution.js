// Capture all sky faces under the same light. Filter them over the next
// few frames, then exchange complete environments. The material renderer
// never sees a mix of two skies at different roughness levels.
import * as T from 'three';

export function skyConvolution(renderer, sky, scene) {
  const pmrem = new T.PMREMGenerator(renderer);
  const cube = new T.CubeCamera(
    0.1,
    100,
    new T.WebGLCubeRenderTarget(64, { type: T.HalfFloatType, generateMipmaps: false })
  );
  let active = null,
    spare = null,
    next = 0;
  // r186 renders every GGX level in one call. Its per-level helpers
  // already implement the same VNDF sampling, shared scratch target
  // and edge padding. Fall back to the public API if they change.
  const split =
    typeof pmrem._textureToCubeUV === 'function' &&
    typeof pmrem._applyGGXFilter === 'function' &&
    Array.isArray(pmrem._lodMeshes);
  const api = {
    get ready() {
      return !!active;
    },
    get working() {
      return next !== 0;
    },
    get current() {
      return active;
    },
    // Preload, context restoration and deterministic captures need
    // a complete result right away. Discard any pending exchange.
    refresh() {
      next = 0;
      cube.update(renderer, sky);
      active = pmrem.fromCubemap(cube.renderTarget.texture, active);
      scene.environment = active.texture;
      return active;
    },
    advance() {
      if (!active || !split || pmrem._lodMeshes.length < 2) return api.refresh();
      const previous = renderer.getRenderTarget(),
        face = renderer.getActiveCubeFace(),
        mip = renderer.getActiveMipmapLevel();
      const auto = renderer.autoClear,
        xr = renderer.xr.enabled;
      try {
        renderer.xr.enabled = false;
        if (!next) {
          // Allocate at most one extra 336 x 256 half-float map.
          if (!spare) {
            spare = active.clone();
            // Like a fresh PMREM target, keep the unused padding clear.
            spare.scissorTest = true;
          }
          cube.update(renderer, sky);
          pmrem._textureToCubeUV(cube.renderTarget.texture, spare);
          next = 1;
        } else {
          renderer.autoClear = false;
          // The 32px level has four times the pixels of each following
          // 16px level. Give it a frame to itself.
          const levels = pmrem._lodMeshes.length;
          const stop = Math.min(levels, next + (next === 1 ? 1 : 3));
          while (next < stop) {
            pmrem._applyGGXFilter(spare, next - 1, next);
            next++;
          }
          if (next === levels) {
            spare.scissorTest = false;
            spare.viewport.set(0, 0, spare.width, spare.height);
            spare.scissor.copy(spare.viewport);
            const old = active;
            active = spare;
            spare = old;
            next = 0;
            scene.environment = active.texture;
          }
        }
      } finally {
        renderer.autoClear = auto;
        renderer.setRenderTarget(previous, face, mip);
        renderer.xr.enabled = xr;
      }
      return active;
    },
  };
  return api;
}
