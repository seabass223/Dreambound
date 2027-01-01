// Check ordered overrides from the browser and the headless terrain harness.
import assert from 'node:assert/strict';
for (const [i, [spec, geo, calm]] of [
  [undefined, true, true],
  ['0', false, false],
  ['1', true, true],
  ['0,+calmSmooth', true, true],
  ['0,+geo', true, false],
  ['-geo', false, false],
  ['-geo,+calmSmooth', true, true],
  ['+calmSmooth,-geo', false, false],
  ['0,+calmSmooth,-calmSmooth', true, false],
  ['-calmSmooth', true, false],
  ['-geo,+geo', true, false],
].entries()) {
  for (const browser of [false, true]) {
    globalThis.location = browser ? { search: spec ? '?walls=' + spec.replaceAll('+', '%2B') : '' } : undefined;
    globalThis.__WALLS = browser ? undefined : spec;
    const { WALLS } = await import('../../src/config.js?case=' + i + browser);
    assert.equal(WALLS.geo, geo, spec);
    assert.equal(WALLS.calmSmooth, calm, spec);
    assert.equal(WALLS.shoulder, false, spec);
    assert.equal(WALLS.relief, !spec?.startsWith('0'), spec);
  }
}
console.log('PASS ordered wall settings in browser and route tests');
