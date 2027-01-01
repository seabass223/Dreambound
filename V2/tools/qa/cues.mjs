import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

// Include all of the local recordings even on a disconnected replay.
// A bare count would let an obsolete asset cover a missing new sound.
export const cues = (await readdir(new URL('../../public/sound/', import.meta.url)))
  .filter((name) => name.endsWith('.flac'))
  .map((name) => name.slice(0, -5))
  .sort();
assert.deepEqual(cues, ['breaker', 'canopy', 'collapse', 'depth', 'dive', 'drops', 'lift', 'squall', 'steps', 'wings']);

export async function decoded(page, timeout = 25000) {
  try {
    await page.waitForFunction(
      (keys) => audio.field && keys.every((k) => audio.field.buffers[k]?.duration > 0),
      cues,
      { timeout }
    );
  } finally {
    const ready = await page.evaluate(() => Object.keys(window.audio?.field?.buffers ?? {}).sort());
    assert.deepEqual(ready, cues);
  }
}
