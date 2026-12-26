#!/usr/bin/env python3
"""Generate the bundled hand-clap samples (three noise bursts and a short tail)."""

from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SOUND_DIR = Path(__file__).resolve().parents[1] / "assets" / "sounds"
SAMPLE_RATE = 44_100
DURATION_SECONDS = 0.2
# role: (peak, centre frequency in Hz)
ROLES = {"strong": (0.95, 1_150), "high": (0.80, 1_250), "low": (0.60, 1_000)}
# The first burst starts at zero so that the clap stays on the beat.
BURST_STARTS = (0.0, 0.009, 0.018)


def envelope(t: float) -> float:
    level = sum(math.exp(-(t - start) / 0.0035) for start in BURST_STARTS if t >= start)
    if t >= BURST_STARTS[-1]:
        level += 0.8 * math.exp(-(t - BURST_STARTS[-1]) / 0.035)
    fade_out = min(1.0, (DURATION_SECONDS - t) / 0.01)
    return level * fade_out


def band_pass(samples: list[float], frequency: float, q: float) -> list[float]:
    omega = 2 * math.pi * frequency / SAMPLE_RATE
    alpha = math.sin(omega) / (2 * q)
    a0, a1, a2 = 1 + alpha, -2 * math.cos(omega), 1 - alpha
    x1 = x2 = y1 = y2 = 0.0
    output = []
    for x in samples:
        y = (alpha * x - alpha * x2 - a1 * y1 - a2 * y2) / a0
        x1, x2, y1, y2 = x, x1, y, y1
        output.append(y)
    return output


def synthesize(peak: float, frequency: float) -> list[float]:
    noise = random.Random(7)
    count = round(SAMPLE_RATE * DURATION_SECONDS)
    shaped = [noise.uniform(-1, 1) * envelope(i / SAMPLE_RATE) for i in range(count)]
    filtered = band_pass(shaped, frequency, q=1.1)
    scale = peak / max(abs(value) for value in filtered)
    return [value * scale for value in filtered]


def main() -> None:
    for role, (peak, frequency) in ROLES.items():
        samples = synthesize(peak, frequency)
        with wave.open(str(SOUND_DIR / f"clap-{role}.wav"), "wb") as target:
            target.setnchannels(1)
            target.setsampwidth(2)
            target.setframerate(SAMPLE_RATE)
            target.writeframes(struct.pack(f"<{len(samples)}h", *(round(v * 32767) for v in samples)))


if __name__ == "__main__":
    main()
