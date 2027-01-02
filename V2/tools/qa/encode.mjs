// Optional FFmpeg finish for the fixed-step game capture. There are no
// replacement shots, additional lighting effects, or external soundtracks.
// Usage: node tools/qa/encode.mjs <reel directory> [output.mp4]
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || 'tools/qa/out/reel';
const output = process.argv[3] || join(dir, 'Dreambound.mp4');
const { release, width, height, seconds, fps } = JSON.parse(readFileSync(join(dir, 'reel.json'), 'utf8'));
const frames = seconds * fps;
const channels = 2,
  hz = 48000;
const mix = join(dir, 'mix.f32le');
assert.ok(Number.isInteger(frames) && frames > 0);
assert.equal(statSync(mix).size, seconds * hz * channels * 4);
for (let i = 0; i < frames; ++i) {
  const file = join(dir, String(i).padStart(4, '0') + '.png');
  assert.ok(statSync(file).size > 10000, 'Missing screenshot ' + file);
}

function run(program, args) {
  const r = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error(program + ' failed. ' + r.stderr.slice(-2000));
  return r;
}
const ffmpeg = (args) => run('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', ...args]);
const levels = (log) => {
  const summary = log.split('Summary:').at(-1);
  const integrated = Number(summary.match(/I:\s+([-\d.]+) LUFS/)?.[1]);
  const peak = Number(summary.match(/Peak:\s+([-\d.]+) dBFS/)?.[1]);
  assert.ok(Number.isFinite(integrated) && Number.isFinite(peak));
  return { integrated, peak };
};
const meter = 'ebur128=peak=true:framelog=verbose';
const pcm = ['-f', 'f32le', '-ar', String(hz), '-ac', String(channels), '-i', mix];
const raw = levels(ffmpeg([...pcm, '-af', meter, '-f', 'null', '-']).stderr);
const gain = Math.min(-2 - raw.peak, -18.5 - raw.integrated).toFixed(1);
console.log('Source', raw, 'Gain', gain, 'dB');
const picture =
  'fade=t=in:d=0.42,fade=t=out:st=' +
  (seconds - 0.68).toFixed(2) +
  ':d=0.68,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
const sound = 'volume=' + gain + 'dB,afade=t=in:d=0.42,afade=t=out:st=' + (seconds - 0.88).toFixed(2) + ':d=0.88';
const title = 'Dreambound V2 · Fixed-step camera tour' + (release ? ' · Build ' + release : '');
ffmpeg([
  '-n',
  '-framerate',
  String(fps),
  '-i',
  join(dir, '%04d.png'),
  ...pcm,
  '-vf',
  picture,
  '-c:v',
  'libx264',
  '-preset',
  'slow',
  '-crf',
  '15',
  '-threads',
  '3',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-af',
  sound,
  '-c:a',
  'aac',
  '-b:a',
  '256k',
  '-movflags',
  '+faststart',
  '-metadata',
  'title=' + title,
  output,
]);
const probe = JSON.parse(
  run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output]).stdout
);
const video = probe.streams.find((s) => s.codec_type === 'video');
const audio = probe.streams.find((s) => s.codec_type === 'audio');
assert.equal(+video.nb_frames, frames);
assert.equal(probe.format.tags.title, title);
assert.deepEqual([video.width, video.height, audio.channels, +audio.sample_rate], [width, height, channels, hz]);
assert.ok(Math.abs(+probe.format.duration - seconds) < 1 / fps);
const decoded = ffmpeg([
  '-xerror',
  '-i',
  output,
  '-vf',
  'blackdetect=d=0.5:pix_th=0.02,freezedetect=n=-60dB:d=0.3',
  '-af',
  meter,
  '-f',
  'null',
  '-',
]).stderr;
const events = decoded.split('\n').filter((row) => /black_start:|freeze_start:/.test(row));
assert.deepEqual(events, []);
const final = levels(decoded);
assert.ok(final.peak < 0, 'Clipped audio');
console.log('PASS', output, {
  seconds,
  frames,
  width,
  height,
  fps,
  channels,
  hz,
  bytes: statSync(output).size,
  ...final,
});
