// Recompute the route table from the recorded intervals. Pool the samples
// before calculating percentiles so a short camera cut has its real weight.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readings } from './device/readings.js';

const sections = {
  all: /./,
  approach: /-(cut|board)$/,
  cuts: /-cut$/,
  board: /-board$/,
  pans: /^[^-]+$/,
  inMotion: /^[^-]+$|-(open|close|ride)$/,
  lifts: /-(open|close|ride)$/,
  rides: /-ride$/,
  doors: /-(open|close)$/,
};

export function summarizeLive({ results, overall }) {
  const phases = Object.entries(results);
  assert.equal(phases.length, 61, 'Expected six camera setups, seven movement phases and twelve complete rides');
  for (const [name, phase] of phases) {
    for (const [key, value] of Object.entries(readings(phase.samples)))
      assert.deepEqual(phase[key], value, name + ' ' + key);
  }
  const groups = {};
  for (const [name, pattern] of Object.entries(sections)) {
    const selected = phases.filter(([key]) => pattern.test(key));
    const samples = selected.flatMap(([, phase]) => phase.samples);
    const stats = readings(samples);
    const worst = selected.find(([, phase]) => phase.slowestMs === stats.slowestMs)[0];
    const field = samples.map((s) => s.field);
    groups[name] = { ...stats, worst, field: [Math.min(...field), Math.max(...field)] };
    if (name === 'all') assert.deepEqual(stats, overall);
  }
  assert.equal(groups.inMotion.intervals + groups.approach.intervals, overall.intervals);
  return groups;
}

// Rebuild the long expedition from its recorded frames. Keep the entire
// interval series as the headline result. A second view separates the first
// four opening frames and the stationary wait for night from player travel.
export function summarizeWalk(run) {
  const { samples, overall, checkpoints, night: [from, to] } = run;
  assert.ok(run.finished && run.error === 0, 'Expected a completed 3D journey');
  assert.equal(checkpoints.length, 40);
  assert.equal(checkpoints.at(-1).name, 'Started the credits');
  assert.equal(checkpoints.at(-1).end, samples.length);
  assert.ok(Number.isInteger(from) && Number.isInteger(to) && 4 < from && from <= to && to < samples.length);
  assert.deepEqual(overall, readings(samples));
  assert.deepEqual(run.nightWait, to > from ? readings(samples.slice(from, to)) : null);
  const withoutWait = samples.slice(0, from).concat(samples.slice(to));
  assert.deepEqual(run.withoutWait, readings(withoutWait));
  let start = 0, over100 = 0, duringWait = 0, active = 0, duration = 0;
  const pauses = new Map();
  for (const { name, end, stats } of checkpoints) {
    assert.ok(Number.isInteger(end) && end >= start);
    if (end > start) assert.deepEqual(stats, readings(samples.slice(start, end)), name);
    for (let i = start; i < end; ++i) {
      const ms = samples[i].intervalMs;
      if (ms <= 100) continue;
      ++over100;
      if (i >= from && i < to) ++duringWait;
      else if (i >= 4) {
        ++active;
        duration += ms;
        const row = pauses.get(name) ?? { count: 0, longest: 0 };
        row.count++;
        row.longest = Math.max(row.longest, ms);
        pauses.set(name, row);
      }
    }
    start = end;
  }
  const field = samples.reduce(([lo, hi], s) => [Math.min(lo, s.field), Math.max(hi, s.field)], [Infinity, 0]);
  return {
    browser: run.browser, mobile: run.mobile, readyAt: run.ready.readyAt ?? null, overall, field,
    allOver100ms: over100, nightOver100ms: duringWait, firstFour: samples.slice(0, 4).map(s => s.intervalMs),
    playAfterOpening: readings(withoutWait.slice(4)), playOver100ms: active,
    totalDurationMsOver100: +duration.toFixed(1), byCheckpoint: Object.fromEntries(pauses),
  };
}

if (import.meta.main) {
  const paths = process.argv.slice(2);
  if (!paths.length) paths.push('tools/qa/out/live/profile.json');
  for (const path of paths) {
    const profile = JSON.parse(await readFile(path, 'utf8'));
    if (profile.checkpoints) {
      const s = summarizeWalk(profile);
      console.log(path, s.browser, s.mobile ? 'touch' : 'desktop', profile.live ? 'live' : 'fixed steps');
      const row = ({ intervals, fps, p95Ms, p99Ms, slowestMs }, over100ms) =>
        ({ intervals, fps, p95Ms, p99Ms, slowestMs, over100ms });
      console.table({
        whole: row(s.overall, s.allOver100ms),
        play: row(s.playAfterOpening, s.playOver100ms),
        ...(profile.nightWait && { nightWait: row(profile.nightWait, s.nightOver100ms) }),
      });
      console.log('Opening intervals (ms)', s.firstFour);
      if (s.playOver100ms) console.table(s.byCheckpoint);
      continue;
    }
    console.log(path, profile.browser, profile.viewport, profile.mobile ? 'touch' : 'desktop');
    const rows = {};
    for (const [section, group] of Object.entries(summarizeLive(profile))) {
      const { intervals, fps, p95Ms, slowestMs, over20_8ms, worst } = group;
      rows[section] = { intervals, fps, p95Ms, slowestMs, over20_8ms, worst };
    }
    console.table(rows);
  }
}
