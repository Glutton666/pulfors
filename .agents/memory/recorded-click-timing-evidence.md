---
name: Recorded click timing evidence
description: Avoid misleading onset, drift and duplicate-click conclusions when measuring acoustic metronome recordings.
---

Anchor onset detection on the connected strong attack rather than the first low-threshold crossing in a long preceding window. Cross-check original samples, channels and threshold variants; separately audit close transient candidates that a normal click detector's refractory window suppresses.

**Why:** Small unrelated noises before a click can look like early attacks, and a weaker extra impulse can be hidden by grouping it with the next stronger click. Neither finding alone establishes a metronome scheduling fault.

**How to apply:** Preserve suspicious extra transients as uncertain evidence, compare their original waveform/spectrum/channel balance with ordinary clicks, and do not count masked or unidentifiable signals as confirmed missing/duplicated beats.

Report startup intervals, fixed-target cumulative offset and fitted-tempo residual jitter separately. Treat sample spacing, detector time step and acoustic accuracy as different quantities.

**Why:** A single short startup interval can accidentally cancel a long-term clock-rate difference, making the whole-file average look exact. Acoustic recordings combine recorder and playback clocks; below-step standard deviations do not establish hardware precision.

**How to apply:** Show both full-train and post-startup statistics, define phase versus interval residuals, test filter delay/ringing and sensitivity, and avoid attributing tiny rate differences or absolute latency to a browser without an independent clock/event reference.
