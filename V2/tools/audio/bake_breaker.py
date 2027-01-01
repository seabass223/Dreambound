#!/usr/bin/env python3
"""Cut the return and closing throws into three-quarter-second slots."""
from pathlib import Path
import subprocess
import sys
import numpy as np
from bake_steps import HZ, read_mono, filtered, rms


def bake(source, destination):
    data = filtered(read_mono(source), 55)
    length = HZ * 3 // 4
    t = np.arange(length) / HZ
    takes = []
    for start, target in ((.590, .087), (2.078, .104)):
        offset = int(round((start - .028) * HZ))
        a = data[offset:offset + length].copy()
        a *= np.clip(t / .014, 0, 1) ** 2 * np.clip((.68 - t) / .23, 0, 1) ** 2
        # Keep the quiet spring pickup and steel tail. Round the
        # impact slightly to leave headroom for the panel resonance.
        a = .79 * np.tanh(a * (target / rms(a[:HZ // 4])))
        onset = np.argmax(np.abs(a) > .024) / HZ
        assert np.isfinite(a).all() and not np.any(a[t >= .7])
        print(f'{start:.3f}s onset {onset:.4f}s peak {np.max(np.abs(a)):.4f} '
              f'rms {rms(a[:HZ // 4]):.4f}')
        takes.append(a)
    cmd = ['ffmpeg', '-nostdin', '-v', 'error']
    pcm = np.rint(np.concatenate(takes) * 32767).astype('<i2').tobytes()
    subprocess.run(cmd + ['-n', '-ar', str(HZ), '-ac', '1', '-f', 's16le', '-i', '-',
                           '-map_metadata', '-1', '-c:a', 'flac', '-compression_level', '12',
                           str(destination)], input=pcm, check=True)
    assert subprocess.run(cmd + ['-i', str(destination), '-f', 's16le', '-'],
                          capture_output=True, check=True).stdout == pcm


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Pass the original breaker.wav and an unused output .flac path')
    bake(Path(sys.argv[1]), Path(sys.argv[2]))
