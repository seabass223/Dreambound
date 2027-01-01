#!/usr/bin/env python3
"""Optional source bake for the 48 kHz footstep bank.

The nine in-game surfaces use eight mono sets, four takes apiece. Each
slot is half a second. The final guard is silent to allow for resampling.
The game ships the finished FLAC, so a normal build needs none of this
script's dependencies or untrimmed source recordings.
"""
from pathlib import Path
import subprocess
import sys
import numpy as np
from scipy.io.wavfile import read
from scipy.signal import butter, sosfilt

HZ = 48000
SLOT = HZ // 2
SOURCES = {
    "grass": [0.136, 1.198, 3.302, 5.388],
    "soil": [0.184, 2.230, 3.230, 4.248],
    "gravel": [0.418, 1.288, 3.752, 4.542],
    "rock": [0.912, 2.054, 4.234, 6.568],
    "wood": [0.066, 1.774, 4.498, 5.960],
    "rung": [0.134, 1.266, 4.584, 6.722],
    "metal": [0.156, 1.174, 3.342, 5.530],
    "wade": [1.390, 2.897, 4.331, 5.784],
}


def read_mono(path):
    hz, data = read(path)
    assert data.dtype == np.int16 and hz == HZ and data.ndim == 2 and data.shape[1] == 2
    return data.astype(np.float64).mean(axis=1) / 32768


def filtered(x, frequency, kind="highpass"):
    return sosfilt(butter(2, frequency, kind, fs=HZ, output="sos"), x)


def rms(x):
    return np.sqrt(np.mean(x * x))


def aligned(x, t):
    peak = round(t * HZ)
    start = max(0, peak - round(0.064 * HZ))
    win = x[start:peak + 1200]
    threshold = max(np.max(np.abs(win)) * 0.031, 2 / 32768)
    attack = start + np.where(np.abs(win) >= threshold)[0][0]
    left = max(attack - 240, 0)
    a = x[left:left + SLOT].copy()
    if len(a) < SLOT:
        a = np.pad(a, (0, SLOT - len(a)))
    a[:144] *= np.sin(np.linspace(0, np.pi / 2, 144)) ** 2
    a[14400:21120] *= np.cos(np.linspace(0, np.pi / 2, 6720)) ** 2
    a[21120:] = 0
    a = filtered(a, 57)
    return a / rms(a)


def add(source, layer, weight, delay=0):
    pos = round(delay * HZ)
    sample = np.zeros_like(source)
    sample[pos:] = layer[:SLOT - pos]
    return source + sample * (weight / rms(sample))


def make(root, dest):
    parts = {k: [aligned(read_mono(root / (k + '.wav')), t) for t in times]
             for k, times in SOURCES.items()}
    plate = read_mono(root / 'plate.wav')
    decay = np.exp(-np.arange(SLOT) / (HZ * .097))
    plates = [filtered(aligned(plate, t), 210) * decay
              for t in (.300, 3.454, .486, 3.782)]
    bank = []
    for name, samples in parts.items():
        for i, x in enumerate(samples):
            # Leave space for ambience, cues and the near bus
            # reverb. Bind a soft secondary toe contact to the heel.
            toe = filtered(parts['soil'][(i + 1) % 4], 1400)
            grit = filtered(parts['gravel'][(i + 3) % 4], 2000)
            sole = filtered(parts['metal'][i], 265, 'lowpass')
            delay = (.071, .048, .058, .079)[i]
            if name in ('grass', 'soil', 'gravel'):
                x = add(x, sole, .37, .002)
            elif name == 'rock':
                x = add(x, grit, .089, delay)
                x = add(x, sole, .32)
            elif name == 'wood':
                x = add(x, toe, .072, delay)
            elif name == 'rung':
                x = add(x, toe, .056, delay)
            elif name == 'metal':
                x = add(add(x, plates[i], .36, .008), toe, .056, delay)
            elif name == 'wade':
                # A loose stone under the moving water and a little
                # weight as the foot strikes the creek bed.
                x = add(add(x, grit, .14, delay), sole, .34, .014)
            x *= .034 / rms(x)
            x = .88 * np.tanh(x / .88)
            x[:48] = x[21600:] = 0
            print(name, i, 'peak', round(np.max(np.abs(x)), 4), 'rms', round(rms(x), 4),
                  'above 650 Hz', round(rms(filtered(x, 650)) / rms(x), 3))
            assert .027 < rms(x) < .036 and np.max(np.abs(x)) < .9
            bank.append(x)
    pcm = np.rint(np.concatenate(bank) * 32767).astype('<i2').tobytes()
    assert len(pcm) == SLOT * 2 * 4 * len(SOURCES)
    cmd = ['ffmpeg', '-loglevel', 'error', '-nostdin']
    subprocess.run(cmd + ['-n', '-ar', str(HZ), '-ac', '1', '-f', 's16le', '-i', '-',
                          '-map_metadata', '-1', '-c:a', 'flac', '-compression_level', '12', str(dest)],
                   check=True, input=pcm)
    result = subprocess.run(cmd + ['-i', str(dest), '-f', 's16le', '-'], capture_output=True, check=True)
    assert result.stdout == pcm, 'FLAC round trip'


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Pass a directory containing the original nine WAVs and a fresh output .flac path')
    make(Path(sys.argv[1]), Path(sys.argv[2]))
