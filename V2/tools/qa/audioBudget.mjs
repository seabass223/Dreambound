// Measure control events across a repeatable mix. This uses the project's
// reference audio graph and a 60 Hz camera, independent of wall time.
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { AudioEngine } from '../../src/audio/engine.js';
import { OfflineCtx, mulberry32 } from '../audio/wal.mjs';

const channels = [
  'fire',
  'firepit',
  'generator',
  'electronics',
  'electronics',
  'roomtone',
  'terminal',
  'hvac',
  'waterfall',
  'cascade',
  'stream',
  'stream',
];
const ctx = new OfflineCtx(48000);
const stats = { setValueAtTime: 0, setTargetAtTime: 0 };
const prototype = Object.getPrototypeOf(ctx.listener.positionX);
const methods = Object.keys(stats).map((name) => [name, prototype[name]]);
const originalRandom = Math.random;
try {
  Math.random = mulberry32(31279);
  for (const [name, fn] of methods) {
    prototype[name] = function (...args) {
      stats[name]++;
      return fn.apply(this, args);
    };
  }
  const engine = new AudioEngine();
  const camera = new PerspectiveCamera();
  for (const [i, name] of channels.entries()) {
    engine.registerEmitter(name, new Vector3(i * 10, 2, 2), i === 2 || i === 5 ? 'tunnel' : 'surface');
  }
  engine.start(ctx);
  // Match the three decoded ambient buses without requiring a FLAC decoder.
  for (const name of ['canopy', 'squall', 'depth']) engine.field.layers[name] = ctx.createGain().gain;
  const env = { ground: new Vector3() };
  const frames = 3600;
  for (let i = 0; i < frames; i++) {
    ctx.currentTime = i / 60;
    const t = ctx.currentTime % 12;
    env.zone = t > 4 && t < 7 ? 'tunnel' : 'surface';
    env.indoor = t < 2;
    env.underDome = t < 3;
    env.room = t > 6 && t < 7;
    env.inCar = Math.abs(4 - t) < 0.6 || Math.abs(7 - t) < 0.6;
    env.altDeg = t <= 6 ? 19 : t < 9 ? (9 - t) * 8 - 6 : -10;
    camera.position.set(t < 2 ? 0 : t < 6 ? Math.min((t - 2) * 10, 20) : 95, 2, 1);
    camera.rotation.y = t > 2 && t < 10 ? (t - 2) * 0.25 : 0;
    env.ground.copy(camera.position);
    engine.setStorm(t > 7.5 && t < 10.5 ? 0.8 : 0);
    engine.emitters[8].off = t > 8;
    engine.emitters[2].mul = t > 5.2 ? 0.18 : 1;
    engine.update(1 / 60, camera, env);
    assert.ok(engine.listenerPos.equals(camera.position));
    assert.ok(engine.listenerQuat.equals(camera.quaternion));
  }
  assert.ok(stats.setTargetAtTime > 3600 && stats.setTargetAtTime < 50000, JSON.stringify(stats));
  assert.ok(stats.setValueAtTime > 9000 && stats.setValueAtTime < 18000, JSON.stringify(stats));
  console.log('PASS audio control changes', {
    frames,
    ...stats,
    total: stats.setValueAtTime + stats.setTargetAtTime,
    nodes: ctx.nodes.length,
  });
} finally {
  Math.random = originalRandom;
  for (const [name, fn] of methods) prototype[name] = fn;
}
