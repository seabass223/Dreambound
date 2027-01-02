// Compare equal numbers of warmed passes from two V2 releases. The first
// file identifies the earlier build. Each JSON file describes one run.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const mean = (v, digits = 3) => +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(digits);

export function summarizeSurfaces(runs) {
  assert.ok(runs.length >= 2);
  const { device, mobile, width, height, aa, phase, frames, batches, cases } = runs[0];
  const setup = { device, mobile, width, height, aa, phase, frames, batches };
  const paths = Object.keys(cases);
  const versions = [...new Set(runs.map(run => run.version))];
  assert.equal(versions.length, 2, 'Supply runs from two builds');
  for (const { version, cases: shots, contacts, ...settings } of runs) {
    assert.match(version, /^\d{13}$/);
    assert.deepEqual(settings, setup, 'Mismatched device or render settings');
    assert.deepEqual(Object.keys(shots), paths);
    for (const [name, shot] of Object.entries(shots)) {
      for (const key of ['from', 'to']) assert.deepEqual(shot[key], cases[name][key], name);
      for (const key of ['ms', 'calls', 'triangles']) {
        assert.equal(shot[key].length, batches, name);
        assert.ok(shot[key].every(x => Number.isFinite(x) && x > 0), name);
      }
    }
  }
  const summary = { ...setup, framesPerRun: paths.length * frames * batches };
  for (const [i, version] of versions.entries()) {
    const matches = runs.filter(run => run.version === version);
    assert.equal(matches.length, runs.length / 2, 'Unequal number of runs');
    const { contacts } = matches[0];
    for (const run of matches) assert.deepEqual(run.contacts, contacts);
    const views = {};
    for (const name of [...paths, 'all']) {
      const names = name === 'all' ? paths : [name];
      const values = (run, key) => names.flatMap(path => run.cases[path][key]);
      const average = (key, places) => mean(matches.flatMap(run => values(run, key)), places);
      views[name] = {
        ms: average('ms', 3),
        calls: average('calls', 2),
        triangles: average('triangles', 0),
        runMs: matches.map(run => mean(values(run, 'ms'))),
      };
    }
    summary[i ? 'after' : 'before'] = { version, contacts, views };
  }
  return summary;
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  const runs = await Promise.all(files.map(async file => JSON.parse(await readFile(file, 'utf8'))));
  const data = summarizeSurfaces(runs);
  console.log(data.device, data.width, data.height, data.aa, data.framesPerRun, 'frames per pass');
  for (const side of [data.before, data.after]) {
    console.log(side.version);
    console.table(side.views);
  }
}
