#!/usr/bin/env python3
"""Separate rapid take-offs from the 48 kHz dry field recording."""
from pathlib import Path
import sys
import subprocess
import numpy as np
from bake_steps import HZ, filtered, read_mono

# Align the first audible beat of each flutter to the first downstroke.
PEAKS = (.385, 2.41, 4.445, 6.43, 8.40)


def bake(source, dest):
    x = filtered(read_mono(source), 240)
    bank = []
    t = np.arange(HZ) / HZ
    for peak in PEAKS:
        i = int(round((peak - .097)*HZ))
        feather = x[i:i + HZ].copy()
        feather *= np.clip(t/.033, 0, 1)**2 * np.clip((.928-t)/.208, 0, 1)**2
        feather = .69*np.tanh(feather * (.13/np.mean(feather**2)**.5))
        assert .4 < np.abs(feather).max() < .7
        assert np.all(feather[int(.94*HZ):] == 0)
        bank.append(feather)
        print(f'{peak:.2f}s  peak {np.max(np.abs(feather)):.5f}, RMS {np.mean(feather**2)**.5:.5f}')
    pcm = np.rint(np.concatenate(bank)*32767).astype('<i2').tobytes()
    cmd = ['ffmpeg', '-loglevel', 'error', '-nostdin']
    subprocess.run(cmd + ['-n', '-ar', str(HZ), '-ac', '1', '-f', 's16le', '-i', '-',
                          '-map_metadata', '-1', '-c:a', 'flac', '-compression_level', '12', str(dest)],
                   check=True, input=pcm)
    assert subprocess.run(cmd + ['-i', str(dest), '-f', 's16le', '-'],
                          capture_output=True, check=True).stdout == pcm


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit("Pass the source wings.wav and a fresh output .flac path")
    bake(Path(sys.argv[1]), Path(sys.argv[2]))
