// The original game shares this origin. localStorage ignores URL paths,
// so give the side-by-side deployment its own manual save and preferences.
// Standalone installations keep their existing keys and save format.
export function storageKey(key, pathname = globalThis.location?.pathname ?? '/') {
  return pathname === '/v2' || pathname.startsWith('/v2/') ? 'v2:' + key : key;
}
