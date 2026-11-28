#!/usr/bin/env python3
"""Voice S/A/N from retained user-recorded strikes, not gain-only copies.

Requires ffmpeg. The source-takes WAVs are trimmed, unvoiced strikes from
the user's recordings; never use a previous generated role as the source.
"""

import array
import math
from pathlib import Path
import subprocess
import sys
import wave


SOUND_DIR = Path(__file__).resolve().parents[1] / "assets" / "sounds"
SETS = (
    "clearClick", "brightTick", "sparkTap", "crispSnap", "roundTap",
    "resonantTap", "deepKnock", "drySnap",
)
SAMPLE_RATE = 44100
FRAME_COUNT = 7938  # 180 ms, with zero padding after each voiced tail
# Pitch/spectral envelope and decay, as well as level, distinguish the roles.
ROLES = {
    "strong": (1.32, 14500, 0.065, 0.090, -2),
    "accent": (1.00, 8500, 0.035, 0.065, -4),
    "normal": (0.78, 4000, 0.018, 0.045, -7),
}


def voice(source, role):
    pitch, cutoff, fade_start, fade_duration, peak_db = ROLES[role]
    filters = (
        f"asetrate={round(SAMPLE_RATE * pitch)},aresample={SAMPLE_RATE},"
        f"highpass=f=90,lowpass=f={cutoff},"
        "afade=t=in:d=0.0003,"
        f"afade=t=out:st={fade_start}:d={fade_duration},"
        f"apad=whole_len={FRAME_COUNT},atrim=end_sample={FRAME_COUNT}"
    )
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(source), "-af", filters,
        "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-",
    ])
    values = array.array("f")
    values.frombytes(raw)
    if sys.byteorder != "little":
        values.byteswap()
    peak = max(abs(value) for value in values)
    if peak < 0.00001:
        raise ValueError(f"{source.name}: silent source")
    gain = math.pow(10, peak_db / 20) / peak
    pcm = array.array("h", (
        round(max(-1, min(1, value * gain)) * 32767) for value in values
    ))
    if sys.byteorder != "little":
        pcm.byteswap()
    return pcm.tobytes()


def main():
    destination_dir = SOUND_DIR / "recorded-roles"
    destination_dir.mkdir(exist_ok=True)
    for name in SETS:
        source = SOUND_DIR / "source-takes" / f"{name}.wav"
        if not source.is_file():
            raise FileNotFoundError(f"Missing retained user-recorded take: {source}")
        for role in ROLES:
            destination = destination_dir / f"{name}-{role}.wav"
            with wave.open(str(destination), "wb") as output:
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(SAMPLE_RATE)
                output.writeframes(voice(source, role))
        print(f"{name}: voiced Strong / Accent / Normal")


if __name__ == "__main__":
    main()
