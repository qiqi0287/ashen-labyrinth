# -*- coding: utf-8 -*-
"""Generate 'Grey Veil - Ember Nocturne', the global ambient loop for Ashen Labyrinth.

Original composition. No samples or third-party recordings are used; the mood is inspired by
the dark suspense / twisted-waltz ambience explored from Douyin results, but the melody, harmony,
arrangement and synthesis are newly written for this project.

Output: game/assets/audio/ambient_grey_veil.wav
Format: 60.000 s, 32 kHz, stereo, 16-bit PCM, seamless loop.
"""
import hashlib
import json
import math
import os
import time
import wave

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "game", "assets", "audio", "ambient_grey_veil.wav")
REPORT = os.path.join(ROOT, "tools", "qa-tools", "ambient_music_report.json")
SR = 32000
DURATION = 60.0
N = int(round(SR * DURATION))
assert N == SR * 60
SEED = 20261224
rng = np.random.default_rng(SEED)

NOTE_PC = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6,
           "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11}


def nf(name):
    if len(name) >= 3 and name[1] in "#b":
        pc = NOTE_PC[name[:2]]
        octv = int(name[2:])
    else:
        pc = NOTE_PC[name[0]]
        octv = int(name[1:])
    midi = 12 * (octv + 1) + pc
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def sstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def t_axis(sec):
    return np.arange(int(round(sec * SR)), dtype=np.float64) / SR


def rms_of(x):
    return float(np.sqrt(np.mean(np.asarray(x, dtype=np.float64) ** 2)))


def fit_rms(x, target, peak_limit=0.95):
    r = rms_of(x)
    if r < 1e-9:
        return x, 0.0, 0.0
    y = x * (target / r)
    p = float(np.max(np.abs(y)))
    if p > peak_limit:
        y *= peak_limit / p
    return y, target, float(np.max(np.abs(y)))


def pan_lr(pan):
    a = (float(pan) + 1.0) * math.pi / 4.0
    return math.cos(a), math.sin(a)


def add_circular(layer, x, at, gain=1.0, pan=0.0):
    """Add mono or stereo x to layer at time at (seconds), wrapping around the loop."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        gl, gr = pan_lr(pan)
        xs = np.empty((x.shape[0], 2), dtype=np.float64)
        xs[:, 0] = x * gl
        xs[:, 1] = x * gr
    else:
        xs = x
    if xs.shape[0] > N:
        xs = xs[:N]
    start = int(round(at * SR)) % N
    n = xs.shape[0]
    if n == 0:
        return
    end = start + n
    if end <= N:
        layer[start:end] += xs * gain
    else:
        first = N - start
        layer[start:] += xs[:first] * gain
        layer[:n - first] += xs[first:] * gain


def rfft_filter(x, gain_fn, length=None):
    n = len(x) if length is None else length
    X = np.fft.rfft(x, n=n, axis=0)
    f = np.fft.rfftfreq(n, d=1.0 / SR)
    g = gain_fn(f)
    if x.ndim == 2:
        g = g[:, None]
    return np.fft.irfft(X * g, n=n, axis=0)


def band_gain(lo=None, hi=None, order=2):
    def g(f):
        out = np.ones_like(f)
        if lo is not None:
            out *= 1.0 / np.sqrt(1.0 + (lo / np.maximum(f, 1e-6)) ** (2.0 * order))
        if hi is not None:
            out *= 1.0 / np.sqrt(1.0 + (f / hi) ** (2.0 * order))
        return out
    return g


def periodic_band_noise(lo, hi, seed, order=2):
    r = np.random.default_rng(seed)
    x = r.standard_normal(N)
    y = rfft_filter(x, band_gain(lo, hi, order))
    y -= y.mean()
    y /= (np.std(y) + 1e-12)
    return y


def local_band_noise(sec, lo, hi, seed, order=2):
    r = np.random.default_rng(seed)
    x = r.standard_normal(int(round(sec * SR)))
    y = rfft_filter(x, band_gain(lo, hi, order))
    y -= y.mean()
    y /= (np.std(y) + 1e-12)
    return y


# ---------------------------------------------------------------------------
# Pad / choir voices
# ---------------------------------------------------------------------------
PAD_EVENTS = [
    (-2.5, 18.0, ["D3", "F3", "A3", "E4"]),           # D minor add9
    (12.5, 18.0, ["Bb2", "D3", "F3", "A3", "D4"]),     # Bbmaj7 / D
    (27.5, 18.0, ["G2", "D3", "Bb3", "D4", "F4"]),     # Gm7 / D
    (42.5, 18.0, ["A2", "E3", "A3", "D4", "E4"]),      # Asus4 / D
]

pad = np.zeros((N, 2), dtype=np.float64)
for ev_i, (start, dur, notes) in enumerate(PAD_EVENTS):
    t = t_axis(dur)
    env = sstep(t / 3.0) * sstep((dur - t) / 4.0)
    for n_i, name in enumerate(notes):
        f0 = nf(name)
        for v, sign in enumerate((-1.0, 1.0)):
            detune = 1.0 + sign * 0.0022
            x = np.zeros(t.shape[0], dtype=np.float64)
            for h in range(1, 7):
                fh = f0 * h * detune
                if fh > SR * 0.45:
                    break
                phase = 2.0 * math.pi * ((n_i * 0.371 + h * 0.613 + ev_i * 0.193 + (v + 1) * 0.117) % 1.0)
                x += (1.0 / (h ** 1.62)) * np.sin(2.0 * math.pi * fh * t + phase)
            lfo_rate = 0.041 + 0.013 * n_i + 0.019 * ev_i
            lfo = 0.83 + 0.17 * np.sin(2.0 * math.pi * lfo_rate * t + n_i * 0.83 + ev_i * 0.47 + sign * 0.3)
            pan = (-0.38 if sign < 0 else 0.38) + (0.10 if (n_i + ev_i) % 2 else -0.10)
            add_circular(pad, x * env * lfo, start, gain=0.38, pan=pan)
pad = rfft_filter(pad, band_gain(80, 1900, 2))
pad, pad_rms, pad_peak = fit_rms(pad, 0.105)

# ---------------------------------------------------------------------------
# Constant D drone (frequency quantised to exact 60 s cycles for seamless looping)
# ---------------------------------------------------------------------------
t = np.arange(N, dtype=np.float64) / SR
drone = np.zeros((N, 2), dtype=np.float64)
drone_parts = [(36.708, 0.40), (73.416, 1.00), (110.0, 0.30), (146.832, 0.20)]
for idx, (f, amp) in enumerate(drone_parts):
    fq = round(f * DURATION) / DURATION
    cycles = round((1.0 / 30.0 + idx / 60.0) * DURATION)
    lfo = 0.82 + 0.18 * np.sin(2.0 * math.pi * (cycles / DURATION) * t + idx * 1.3)
    mono = np.sin(2.0 * math.pi * fq * t + idx * 0.7) * amp * lfo
    drone += mono[:, None] * 0.70710678
# gentle sub-harmonic movement on D2
fq2 = round(73.416 * DURATION) / DURATION
drone[:, 0] += 0.05 * np.sin(2.0 * math.pi * (fq2 / 2.0) * t + 0.4) * (0.8 + 0.2 * np.sin(2.0 * math.pi * (1.0 / 20.0) * t))
drone[:, 1] += 0.05 * np.sin(2.0 * math.pi * (fq2 / 2.0) * t + 0.55) * (0.8 + 0.2 * np.sin(2.0 * math.pi * (1.0 / 20.0) * t + 0.4))
# low periodic breath texture
for ch, seed in enumerate((7111, 7112)):
    low = periodic_band_noise(42, 220, seed, 2)
    drone[:, ch] += 0.16 * low * (0.56 + 0.22 * np.sin(2.0 * math.pi * (1.0 / 15.0) * t + 0.3 * ch) + 0.10 * np.sin(2.0 * math.pi * (1.0 / 30.0) * t + 1.0))
drone, drone_rms, drone_peak = fit_rms(drone, 0.075)

# ---------------------------------------------------------------------------
# Sparse glass music-box waltz (3/4 at 60 BPM, 20 bars = 60 s)
# ---------------------------------------------------------------------------
# (bar, beat (0..2), note, velocity); rests are simply omitted.
MELODY = [
    # bars 1-5: Dm(add9) with D pedal
    (0, 0, "D5", 0.70), (0, 1, "A4", 0.54), (0, 2, "F4", 0.46),
    (1, 0, "E4", 0.48), (1, 1, "F4", 0.50), (1, 2, "A4", 0.52),
    (2, 0, "D5", 0.66), (2, 1, "C5", 0.52), (2, 2, "A4", 0.48),
    (3, 0, "F4", 0.52), (3, 1, "E4", 0.48), (3, 2, "D4", 0.50),
    (4, 0, "A4", 0.54), (4, 1, "D5", 0.62),
    # bars 6-10: Bbmaj7 / D
    (5, 0, "F5", 0.64), (5, 1, "D5", 0.56), (5, 2, "Bb4", 0.48),
    (6, 0, "A4", 0.54), (6, 2, "F4", 0.44),
    (7, 0, "D5", 0.58), (7, 1, "F5", 0.60), (7, 2, "A5", 0.50),
    (8, 0, "G5", 0.58), (8, 1, "F5", 0.52), (8, 2, "D5", 0.48),
    (9, 0, "Bb4", 0.50), (9, 2, "D5", 0.54),
    # bars 11-15: Gm7 / D
    (10, 0, "G5", 0.62), (10, 1, "F5", 0.54), (10, 2, "D5", 0.50),
    (11, 0, "Bb4", 0.52), (11, 2, "D5", 0.54),
    (12, 0, "F5", 0.58), (12, 1, "D5", 0.52), (12, 2, "A4", 0.48),
    (13, 0, "Bb4", 0.50), (13, 1, "G4", 0.46),
    (14, 0, "D5", 0.56), (14, 1, "F5", 0.58), (14, 2, "A5", 0.50),
    # bars 16-20: A(add4) / D, resolving into the next loop's Dm
    (15, 0, "E5", 0.64), (15, 1, "D5", 0.56), (15, 2, "A4", 0.48),
    (16, 0, "C5", 0.54), (16, 2, "E5", 0.56),
    (17, 0, "A4", 0.50), (17, 1, "D5", 0.56), (17, 2, "E5", 0.52),
    (18, 0, "D5", 0.52), (18, 2, "A4", 0.46),
    (19, 0, "E5", 0.52), (19, 1, "D5", 0.50),
]

box = np.zeros((N, 2), dtype=np.float64)
note_rng = np.random.default_rng(SEED + 101)
BOX_DUR = 4.6
box_t = t_axis(BOX_DUR)
box_partials = [(1.0, 1.00, 1.20), (2.0, 0.25, 1.85), (2.76, 0.14, 2.50), (4.07, 0.07, 3.20), (5.40, 0.032, 4.10)]
for ev_i, (bar, beat, name, vel) in enumerate(MELODY):
    f0 = nf(name) * (2.0 ** (note_rng.uniform(-4.5, 4.5) / 1200.0))
    tempo_jitter = note_rng.uniform(-0.009, 0.009)
    when = bar * 3.0 + beat * 1.0 + tempo_jitter
    x = np.zeros(box_t.shape[0], dtype=np.float64)
    for (ratio, amp, decay) in box_partials:
        fh = f0 * ratio
        if fh > SR * 0.46:
            continue
        phase = note_rng.uniform(0.0, 2.0 * math.pi)
        x += amp * np.sin(2.0 * math.pi * fh * box_t + phase) * np.exp(-decay * box_t)
    # tine tick: short high-passed noise burst, almost subliminal
    tick = np.diff(note_rng.standard_normal(box_t.shape[0] + 1))
    tick *= np.exp(-box_t * 115.0)
    x += 0.018 * tick
    x *= sstep(box_t / 0.004) * sstep((BOX_DUR - box_t) / 0.7)
    pan = 0.24 * math.sin((ev_i + 1) * 2.399963)
    add_circular(box, x * vel, when, gain=0.80, pan=pan)
box = rfft_filter(box, band_gain(120, 6000, 2))
box, box_rms, box_peak = fit_rms(box, 0.040)

# ---------------------------------------------------------------------------
# Very low distant bells marking the four harmonic regions
# ---------------------------------------------------------------------------
TOLLS = [(0.0, "D2", 0.70), (15.0, "Bb1", 0.62), (30.0, "G1", 0.62), (45.0, "A1", 0.66)]
TOLL_DUR = 9.0
toll_t = t_axis(TOLL_DUR)
toll = np.zeros((N, 2), dtype=np.float64)
toll_partials = [(1.0, 1.00, 0.34), (2.0, 0.48, 0.52), (3.0, 0.22, 0.74), (4.2, 0.12, 0.95), (5.4, 0.065, 1.18), (6.8, 0.035, 1.35)]
for ev_i, (when, name, vel) in enumerate(TOLLS):
    f0 = nf(name)
    x = np.zeros(toll_t.shape[0], dtype=np.float64)
    for (ratio, amp, decay) in toll_partials:
        x += amp * np.sin(2.0 * math.pi * f0 * ratio * toll_t + ev_i * 0.7 + ratio * 0.43) * np.exp(-decay * toll_t)
    x *= sstep(toll_t / 0.03) * sstep((TOLL_DUR - toll_t) / 1.5)
    add_circular(toll, x * vel, when, gain=0.55, pan=(-0.08 if ev_i % 2 else 0.08))
toll = rfft_filter(toll, band_gain(35, 900, 2))
toll, toll_rms, toll_peak = fit_rms(toll, 0.020)

# ---------------------------------------------------------------------------
# Wind / air
# ---------------------------------------------------------------------------
wind = np.zeros((N, 2), dtype=np.float64)
for ch, seed in enumerate((8111, 8112)):
    main = periodic_band_noise(120, 1250, seed, 2)
    air = periodic_band_noise(1400, 4600, seed + 100, 2)
    mod_main = 0.62 + 0.22 * np.sin(2.0 * math.pi * (1.0 / 15.0) * t + 0.35 * ch) + 0.16 * np.sin(2.0 * math.pi * (1.0 / 12.0) * t + 1.1 + 0.6 * ch)
    mod_air = 0.48 + 0.28 * np.sin(2.0 * math.pi * (1.0 / 10.0) * t + 0.9 + 0.7 * ch) + 0.16 * np.sin(2.0 * math.pi * (1.0 / 20.0) * t + 0.2 * ch)
    wind[:, ch] = 0.80 * main * mod_main + 0.23 * air * mod_air
wind, wind_rms, wind_peak = fit_rms(wind, 0.024)

# ---------------------------------------------------------------------------
# Ghost "inhale" swells into each harmonic boundary
# ---------------------------------------------------------------------------
swell = np.zeros((N, 2), dtype=np.float64)
SWELL_DUR = 3.6
s = t_axis(SWELL_DUR)
u = s / SWELL_DUR
sw_env = sstep(u / 0.18) * (u ** 2.0) * (1.0 - sstep((u - 0.88) / 0.12))
for end_i, end_t in enumerate((15.0, 30.0, 45.0, 60.0)):
    l = local_band_noise(SWELL_DUR, 220, 2200, 9101 + end_i)
    r = local_band_noise(SWELL_DUR, 220, 2200, 9201 + end_i)
    st = np.column_stack([l, r]) * sw_env[:, None]
    add_circular(swell, st, end_t - SWELL_DUR, gain=1.0)
swell, swell_rms, swell_peak = fit_rms(swell, 0.013)

# ---------------------------------------------------------------------------
# Hall reverb (cyclic FFT convolution keeps the loop tail seamless)
# ---------------------------------------------------------------------------
def make_hall_ir(sec=3.8, seed=424242):
    r = np.random.default_rng(seed)
    n = int(round(sec * SR))
    tt = np.arange(n, dtype=np.float64) / SR
    noise = r.standard_normal((n, 2))
    ir = noise * np.exp(-tt * 1.72)[:, None]
    # a few early reflections
    for k in range(7):
        d = int((0.016 + 0.012 * k + 0.009 * r.random()) * SR)
        if d < n:
            ir[d, k % 2] += (0.52 / (1.0 + 0.7 * k)) * (1.0 if k % 2 else -1.0)
    # warm hall: band-limit the tail, then add a short pre-delay
    size = 1 << int(math.ceil(math.log2(n * 2)))
    X = np.fft.rfft(ir, n=size, axis=0)
    f = np.fft.rfftfreq(size, d=1.0 / SR)
    h = (1.0 / np.sqrt(1.0 + (f / 4200.0) ** 4.0)) * (1.0 / np.sqrt(1.0 + (170.0 / np.maximum(f, 1e-6)) ** 4.0))
    ir = np.fft.irfft(X * h[:, None], n=size, axis=0)[:n]
    pre = int(0.026 * SR)
    ir = np.vstack([np.zeros((pre, 2)), ir])[:n]
    # fade the very end, normalize energy per file
    ir[-int(0.35 * SR):] *= np.linspace(1.0, 0.0, int(0.35 * SR))[:, None]
    e = math.sqrt(float(np.sum(ir * ir)) / 2.0)
    if e > 0:
        ir /= e
    return ir


def cyclic_convolve(x, ir):
    X = np.fft.rfft(x, axis=0)
    I = np.fft.rfft(ir, n=N, axis=0)
    return np.fft.irfft(X * I, n=N, axis=0)


hall_ir = make_hall_ir()
send = pad * 0.75 + box * 1.55 + toll * 1.00 + swell * 1.20
wet = cyclic_convolve(send, hall_ir)
wet, wet_rms, wet_peak = fit_rms(wet, 0.033)

# ---------------------------------------------------------------------------
# Sum, gentle circular EQ, normalize, validate seam
# ---------------------------------------------------------------------------
mix = pad + drone + box + toll + wind + swell + wet
mix -= mix.mean(axis=0, keepdims=True)
mix = rfft_filter(mix, band_gain(22, 12000, 2))
peak_before = float(np.max(np.abs(mix)))
rms_before = rms_of(mix)
if peak_before > 0.93:
    mix *= 0.93 / peak_before
peak = float(np.max(np.abs(mix)))
rms = rms_of(mix)
d = np.abs(np.diff(mix, axis=0))
typical_diff = float(np.median(d))
seam_ratio = float(max(abs(mix[0, 0] - mix[-1, 0]), abs(mix[0, 1] - mix[-1, 1])) / (typical_diff + 1e-12))
mix = np.clip(mix, -0.999, 0.999)
pcm = np.int16(np.round(mix * 32767.0))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with wave.open(OUT, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
data = open(OUT, "rb").read()
report = {
    "title": "Grey Veil - Ember Nocturne",
    "description": "Original global ambient loop: D minor / Bbmaj7 / Gm7 / A(add4) over a D pedal, slow 3/4 glass music-box motif, low drone, air and convolution hall.",
    "file": os.path.relpath(OUT, ROOT).replace(os.sep, "/"),
    "bytes": len(data),
    "sha256": hashlib.sha256(data).hexdigest(),
    "durationSeconds": N / SR,
    "sampleRate": SR,
    "channels": 2,
    "sampleWidthBytes": 2,
    "loop": True,
    "bpm": 60,
    "timeSignature": "3/4",
    "sections": [
        {"start": 0, "end": 15, "pad": "Dm(add9) over D pedal"},
        {"start": 15, "end": 30, "pad": "Bbmaj7/D"},
        {"start": 30, "end": 45, "pad": "Gm7/D"},
        {"start": 45, "end": 60, "pad": "Asus4/D -> Dm"},
    ],
    "melodyNotes": len(MELODY),
    "layersRms": {"pad": pad_rms, "drone": drone_rms, "musicBox": box_rms, "toll": toll_rms, "wind": wind_rms, "swell": swell_rms, "hall": wet_rms},
    "layerPeaks": {"pad": pad_peak, "drone": drone_peak, "musicBox": box_peak, "toll": toll_peak, "wind": wind_peak, "swell": swell_peak, "hall": wet_peak},
    "peakBeforeNormalize": peak_before,
    "rmsBeforeNormalize": rms_before,
    "peak": peak,
    "rms": rms,
    "seamMaxStep": max(abs(mix[0, 0] - mix[-1, 0]), abs(mix[0, 1] - mix[-1, 1])),
    "seamVsMedianStep": seam_ratio,
    "generator": "tools/qa-tools/generate_ambient_music.py",
    "originalWork": True,
    "thirdPartyAudio": False,
    "styleReference": "Douyin / Qishui dark suspense and twisted-waltz tracks checked 2026-12-23 (no audio used)",
    "generatedAt": "2026-12-23",
}
with open(REPORT, "w", encoding="utf-8") as fh:
    json.dump(report, fh, ensure_ascii=False, indent=2)
print("WROTE", OUT, "bytes", len(data), "duration", N / SR, "peak", round(peak, 4), "rms", round(rms, 4), "seamRatio", round(seam_ratio, 2))
print("LAYER_RMS", {k: round(v, 4) for k, v in report["layersRms"].items()})
print("LAYER_PEAKS", {k: round(v, 4) for k, v in report["layerPeaks"].items()})
