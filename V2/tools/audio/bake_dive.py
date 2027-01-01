#!/usr/bin/env python3
"""Trim the two short, isolated water entries for the creek."""
from pathlib import Path
import subprocess
import sys
import numpy as np
from bake_steps import HZ, read_mono, filtered, rms

# Both transients stay at 45 ms. Leave a silent end for pitch changes.
def bake(source, destination):
    data = filtered(read_mono(source), 117)
    takes = []
    t = np.arange(HZ) / HZ
    for start in (.297, 6.818):
        i = int(round((start - .045) * HZ))
        a = data[i:i+HZ].copy()
        a *= np.clip(t/.018,0,1)**2 * np.clip((.93-t)/.28,0,1)**2
        # Round off the very sharp second attack. Retain the little
        # splash and distinct returning drips of the softer first take.
        a = .77 * np.tanh(a * (.067/rms(a)))
        assert np.isfinite(a).all() and not np.any(a[t >= .95])
        print(f'{start:.3f}s peak {np.max(np.abs(a)):.4f} rms {rms(a):.4f} start {np.argmax(np.abs(a)>.04)/HZ:.4f}s')
        takes.append(a)
    cmd = ['ffmpeg','-nostdin','-v','error']
    pcm = np.rint(np.concatenate(takes)*32767).astype('<i2').tobytes()
    subprocess.run(cmd + ['-n','-ar',str(HZ),'-ac','1','-f','s16le','-i','-','-map_metadata','-1',
                          '-c:a','flac','-compression_level','12',str(destination)],input=pcm,check=True)
    assert subprocess.run(cmd+['-i',str(destination),'-f','s16le','-'],capture_output=True,
                          check=True).stdout==pcm

if __name__=='__main__':
    if len(sys.argv)!=3:
        raise SystemExit("Pass the original dive.wav and an unused output .flac path")
    bake(Path(sys.argv[1]),Path(sys.argv[2]))
