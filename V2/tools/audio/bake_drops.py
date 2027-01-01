#!/usr/bin/env python3
"""Optional source bake for the mono cave impacts. See README.md."""
from pathlib import Path
import sys
import subprocess
from bake_steps import read_mono, filtered, HZ, SLOT
import numpy as np

PEAKS = (0.390, 2.486, 4.258, 6.246, 7.696, 8.964, 10.858, 12.906)


def bake(source, dest):
    raw = filtered(read_mono(source), 172)
    for_bank = []
    for time in PEAKS:
        i = int(round((time - .045)*HZ))
        part = raw[i:i+SLOT].copy()
        peak = np.max(np.abs(part))
        part /= max(peak, .001)
        env = np.arange(SLOT)/HZ
        part *= np.minimum(1, env*100) * np.clip((.407-env)/.172, 0, 1)**2
        part = .63*np.tanh(part*1.8)
        assert np.max(np.abs(part)) > .35 and np.max(np.abs(part)) < .64
        assert not np.any(part[int(.42*HZ):])
        for_bank.append(part)
        print(f'{time:6.3f}s peak {peak:.4f} rms {np.mean(part**2)**.5:.4f}')
    audio = np.concatenate(for_bank)
    pcm = np.rint(audio*32767).astype('<i2').tobytes()
    cmd = ['ffmpeg', '-loglevel', 'error', '-nostdin']
    subprocess.run(cmd + ['-n', '-ar', str(HZ), '-ac', '1', '-f', 's16le', '-i', '-',
                          '-map_metadata', '-1', '-c:a', 'flac', '-compression_level', '12', str(dest)],
                   check=True, input=pcm)
    result = subprocess.run(cmd + ['-i', str(dest), '-f', 's16le', '-'], capture_output=True, check=True)
    assert result.stdout == pcm


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit("Pass the source drops.wav and a fresh output .flac path")
    bake(Path(sys.argv[1]), Path(sys.argv[2]))
