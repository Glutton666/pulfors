#!/usr/bin/env python3
"""Shape the user's own recorded strikes into drum strokes for the rudiment exercises.

Needs numpy. Sources are the recordings in assets/sounds/source-takes.
Two recordings are laid on one attack: crispSnap gives the snap, roundTap the
body. Each stroke kind differs in tone and length, not only in level, and the
left hand is a slightly lower, duller copy so that fast strokes do not sound
like one sample repeated.

    python3 scripts/rudiment-strikes.py [output folder] [snap take] [body take]
"""
from pathlib import Path
import sys
import wave

import numpy as np

SR = 44100
SOUNDS = Path(__file__).resolve().parents[1] / "assets" / "sounds"
# pitch, highest frequency, full length until (s), fade (s), peak dB, body share
KINDS = {
    "accent": (1.00, 15000, 0.070, 0.095, -2.0, 0.70),
    "tap": (0.96, 7500, 0.040, 0.075, -9.0, 0.60),
    "light": (1.03, 5000, 0.018, 0.045, -15.0, 0.35),
}
HANDS = {"r": (1.0, 1.0), "l": (0.965, 0.82)}


def take(name):
    with wave.open(str(SOUNDS / "source-takes" / f"{name}.wav")) as w:
        a = np.frombuffer(w.readframes(-1), "<i2").astype(float) / 32768
    # Start 0.7 ms before the hit, so room noise ahead of it is gone.
    hit = int(np.argmax(np.abs(a) > 0.12 * np.abs(a).max()))
    a = a[max(0, hit - int(0.0007 * SR)):]
    return a / np.abs(a).max()


def band(a, low, high):
    """Zero-padded smooth band limit; removes room hum below and hiss above."""
    n = 2 * len(a)
    f = np.fft.rfftfreq(n, 1 / SR)
    gain = 1 / np.sqrt(1 + (low / np.maximum(f, 1)) ** 8) / np.sqrt(1 + (f / high) ** 6)
    return np.fft.irfft(np.fft.rfft(a, n) * gain, n)[: len(a)]


def pitch(a, ratio):
    return np.interp(np.arange(0, len(a) - 1, ratio), np.arange(len(a)), a)


def stroke(snap, body, kind, hand):
    ratio, high, hold, fade, peak, share = KINDS[kind]
    tune, dull = HANDS[hand]
    length = int((hold + fade) * SR)
    parts = [np.pad(pitch(a, ratio * tune), (0, length))[:length] for a in (snap, body)]
    mix = band(parts[0], 130, high * dull) + share * band(parts[1], 130, min(high, 3000) * dull)
    t = np.arange(length) / SR
    mix *= np.where(t < hold, 1, 0.5 + 0.5 * np.cos(np.pi * np.clip((t - hold) / fade, 0, 1)))
    mix[:13] *= np.linspace(0, 1, 13)
    return mix * 10 ** (peak / 20) / np.abs(mix).max()


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else SOUNDS / "rudiment"
    snap, body = take(sys.argv[2] if len(sys.argv) > 2 else "crispSnap"), take(sys.argv[3] if len(sys.argv) > 3 else "roundTap")
    out.mkdir(parents=True, exist_ok=True)
    for kind in KINDS:
        for hand in HANDS:
            with wave.open(str(out / f"{kind}-{hand}.wav"), "wb") as w:
                w.setparams((1, 2, SR, 0, "NONE", ""))
                w.writeframes((stroke(snap, body, kind, hand) * 32767).round().astype("<i2").tobytes())


if __name__ == "__main__":
    main()
