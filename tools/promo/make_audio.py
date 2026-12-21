#!/usr/bin/env python3
"""Synthesize the 45 s ambient soundtrack for the promo film."""
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
DURATION = 45.0
TOTAL = int(SR * DURATION)
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/promo-audio.wav")
rng = np.random.default_rng(7)


def midi(note):
    return 440.0 * 2 ** ((note - 69) / 12.0)


def envelope(t, attack, release, length):
    env = np.ones_like(t)
    if attack > 0:
        env = np.minimum(env, t / attack)
    if release > 0:
        env = np.minimum(env, np.maximum(0.0, (length - t) / release))
    return np.clip(env, 0.0, 1.0)


def smooth_env(t, attack, release, length):
    env = envelope(t, attack, release, length)
    return env * env * (3 - 2 * env)


def add_buffer(target, source, offset):
    start = int(offset * SR)
    if start >= TOTAL:
        return
    end = min(TOTAL, start + len(source))
    target[start:end] += source[: end - start]


left = np.zeros(TOTAL)
right = np.zeros(TOTAL)

# Scenario starts are also the musical changes.
segments = [
    (0.0, 5.2, [45, 52, 57, 60, 64], 45),       # Am : A2 E3 A3 C4 E4
    (5.2, 10.4, [41, 48, 53, 57, 60, 64], 41),  # Fmaj7
    (10.4, 17.4, [48, 55, 60, 64, 67], 48),     # C
    (17.4, 23.4, [43, 50, 55, 59, 62], 43),     # G
    (23.4, 29.4, [45, 52, 57, 60, 64], 45),     # Am
    (29.4, 35.4, [41, 48, 53, 57, 60, 64], 41), # F
    (35.4, 40.4, [48, 55, 60, 64, 67], 48),     # C
    (40.4, 45.0, [48, 55, 60, 64, 67, 72], 48), # C (resolve)
]

# Warm pad.
for start, end, notes, _ in segments:
    length = end - start
    t = np.arange(int(SR * length)) / SR
    env = smooth_env(t, min(0.9, length * 0.35), min(1.0, length * 0.4), length)
    lfo = 0.9 + 0.1 * np.sin(2 * np.pi * 0.08 * t + rng.uniform(0, 6.28))
    segment_l = np.zeros_like(t)
    segment_r = np.zeros_like(t)
    for i, note in enumerate(notes):
        freq = midi(note)
        detune = 1 + rng.uniform(-0.0025, 0.0025)
        phase = rng.uniform(0, 6.28)
        tone = (
            np.sin(2 * np.pi * freq * detune * t + phase)
            + 0.28 * np.sin(2 * np.pi * freq * detune * 2 * t + phase * 0.5)
            + 0.12 * np.sin(2 * np.pi * freq * detune * 3 * t + phase * 0.3)
        )
        tone *= env * lfo * (0.12 if i > 2 else 0.2)
        pan = np.clip(rng.uniform(-0.45, 0.45) + (i - len(notes) / 2) * 0.05, -0.7, 0.7)
        segment_l += tone * np.sqrt((1 - pan) / 2)
        segment_r += tone * np.sqrt((1 + pan) / 2)
    add_buffer(left, segment_l, start)
    add_buffer(right, segment_r, start)

# Low bass pulse following each chord.
for start, end, _, root in segments:
    length = end - start
    t = np.arange(int(SR * length)) / SR
    env = smooth_env(t, 0.05, 0.5, length)
    freq = midi(root - 12 if root > 45 else root)
    tone = np.sin(2 * np.pi * freq * t) * 0.55 + np.sin(2 * np.pi * freq * 2 * t) * 0.12
    pulse = 0.7 + 0.3 * np.cos(2 * np.pi * 0.5 * t)
    add_buffer(left, tone * env * pulse * 0.34, start)
    add_buffer(right, tone * env * pulse * 0.34, start)

# Soft plucked arpeggio and light percussion after the hook.
beat = 0.5
arp_pattern = [0, 2, 1, 3, 2, 1, 3, 0]
for start, end, notes, _ in segments:
    if start < 5.0:
        continue
    length = end - start
    count = int(length / (beat / 2))
    for step in range(count):
        t0 = start + step * (beat / 2)
        if t0 >= 40.4:
            break
        note = notes[arp_pattern[step % len(arp_pattern)] % len(notes)] + 12
        freq = midi(note)
        pluck_len = 0.55
        tt = np.arange(int(SR * pluck_len)) / SR
        env = np.exp(-tt / 0.16) * np.minimum(1, tt / 0.008)
        tone = (np.sin(2 * np.pi * freq * tt) + 0.2 * np.sin(2 * np.pi * freq * 2 * tt)) * env * 0.055
        pan = -0.35 if step % 2 == 0 else 0.35
        add_buffer(left, tone * np.sqrt((1 - pan) / 2), t0)
        add_buffer(right, tone * np.sqrt((1 + pan) / 2), t0)

# Kick every 1 s (soft, subby), hats on off-beats.
for t0 in np.arange(5.2, 40.2, 1.0):
    tt = np.arange(int(SR * 0.24)) / SR
    freq = 46 + 46 * np.exp(-tt / 0.045)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    env = np.exp(-tt / 0.085) * np.minimum(1, tt / 0.004)
    kick = np.sin(phase) * env * 0.22
    add_buffer(left, kick, t0)
    add_buffer(right, kick, t0)

for t0 in np.arange(5.45, 40.2, 1.0):
    tt = np.arange(int(SR * 0.06)) / SR
    noise = rng.normal(0, 1, len(tt))
    noise = np.diff(noise, prepend=noise[0])
    hat = noise * np.exp(-tt / 0.015) * 0.016
    pan = 0.3 if int(t0 * 2) % 2 else -0.3
    add_buffer(left, hat * np.sqrt((1 - pan) / 2), t0)
    add_buffer(right, hat * np.sqrt((1 + pan) / 2), t0)

# Airy transition whooshes and soft chimes at scene boundaries.
for boundary in [5.2, 10.4, 17.4, 23.4, 29.4, 35.4, 40.4]:
    length = 0.9
    start = boundary - 0.45
    tt = np.arange(int(SR * length)) / SR
    noise = rng.normal(0, 1, len(tt))
    # crude band-pass: keep a moving-average shaped noise
    noise = np.convolve(noise, np.ones(24) / 24, mode="same")
    env = np.sin(np.pi * tt / length) ** 2
    whoosh = noise * env * 0.3
    add_buffer(left, whoosh, start)
    add_buffer(right, whoosh, start)

    chime_len = 1.8
    ct = np.arange(int(SR * chime_len)) / SR
    for freq, amp in [(midi(76), 0.05), (midi(81), 0.03), (midi(88), 0.02)]:
        env = np.exp(-ct / 0.55) * np.minimum(1, ct / 0.01)
        tone = np.sin(2 * np.pi * freq * ct) * env * amp
        add_buffer(left, tone, boundary)
        add_buffer(right, tone, boundary)

# Fade the whole mix in and out and apply a gentle soft limiter.
fade_in = int(0.15 * SR)
fade_out = int(1.2 * SR)
for channel in (left, right):
    channel[:fade_in] *= np.linspace(0, 1, fade_in)
    channel[-fade_out:] *= np.linspace(1, 0, fade_out)
    np.tanh(channel * 1.2, out=channel)

peak = max(np.max(np.abs(left)), np.max(np.abs(right)))
if peak > 0:
    left *= 0.32 / peak
    right *= 0.32 / peak

stereo = np.stack([left, right], axis=1)
pcm = np.clip(stereo * 32767, -32768, 32767).astype(np.int16)

OUT.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(OUT), "wb") as handle:
    handle.setnchannels(2)
    handle.setsampwidth(2)
    handle.setframerate(SR)
    handle.writeframes(pcm.tobytes())
print(OUT)
