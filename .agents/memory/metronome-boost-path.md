---
name: Metronome tone shaping path
description: Why XY tone shaping must use shared rendered PCM rather than separate platform effects.
---

Keep the realtime click path restricted to neutral tone. Non-neutral XY tone shaping must use shared rendered PCM, with gain applied once and linked limiting.

**Why:** Separate web and native gain/compressor paths produced inconsistent output. Shared PCM processing gives both platforms the same shaped waveform.

**How to apply:** When changing playback routing, volume handling, sound-set caches, or runtime rerenders, fail closed if required rendering fails. Treat aborts from superseded renders as normal, not fatal. Keep the active rendered player's output gain synced immediately for volume changes.

Limiter transfer must remain continuous where peaks first cross the ceiling. Use immediate linked gain reduction with a short release; switching from whole-buffer bypass to a separate soft-knee curve at the ceiling causes a large audible jump.

Tone shaping may extend click PCM with an audible tail. Measure-render overflow allocation must include the longest PCM from every layer sound set, not only the main set, or late layer tails are truncated instead of wrapping.

The sound fader's axes are independent effect strengths, not shares of a normalized mix. Compose horizontal temporal shaping (attack/resonance) followed by vertical spectral shaping (high/low), with a single final linked limiter. The vertical axis also moves pitch (up to 7 semitones each way).

**Why:** The user expects both effects together on a diagonal. Sum-normalizing the axes attenuated one setting whenever the other increased. Horizontal voicings must remain unchanged; independence applies to parameters, not to every final acoustic metric.

**How to apply:** Keep each axis's own smooth dead zone, exact centre bypass, saved coordinates and one tail allocation. Verify horizontal PCM against the prior formula and diagonals using level-normalized onset, spectral and resonance-tail measures.

Sound-set selection and its preview may occur in the same event; start the preview after the selection commits, using the shared PCM snapshot and latest-request ownership.

**Why:** Cancelling preview work on an identity change can cancel the newly requested, correct preview when the same event also changes the selected sound.

**How to apply:** Cancel superseded/closed preview requests, but do not start a new selection preview until its identity commit. Physical phone touch and acoustic response still require device testing.

Native one-shot previews must distinguish metadata availability from playback readiness and actual completion. Keep inactive preview sounds as PCM/assets, not an eagerly constructed native player for every role.

**Why:** Android's Expo Audio/Media3 duration metadata can be available while the player is still buffering; its loaded flag corresponds to the ready state. Native output startup also adds time that is not represented by PCM sample length. A large idle preview-player pool adds native resource pressure without helping the selected one-shot.

**How to apply:** Wait for native readiness, retain output through the completion notification with bounded failure cleanup, and keep preview-only startup accommodation separate from metronome scheduling. Automated mocked status tests and Android bundle exports do not verify physical speaker output.

For the sound formerly labeled “Tempo 스타일”, the user's request to increase attack means a stronger, clearer initial strike, not a longer, softer fade-in.

**Why:** The user explicitly selected “더 강하고 또렷하게” when asked to distinguish these meanings.

**How to apply:** Preserve that transient character in future tuning of this sound; do not interpret the request as increasing envelope rise time.

Judge fader strength after the playback gain and limiter, never on the shaped PCM alone.

**Why:** A phone tester heard no change at the vertical extremes. Bundled sounds are mostly one narrow tone, so a gentle equalizer only changed their level, and the 3.6x playback gain plus limiter restored it (about 0.5 dB difference left).

**How to apply:** Anchor the attack envelope and the vertical pitch shift at the strike, not at sample zero: recorded clips keep 10-25 ms before the hit. Scale attack in decibels so the limiter does not undo it halfway. The fader plays its own strong-beat preview once movement settles; native polygon playback still uses unshaped pooled assets.

Scheduled (TOT) start: play() to audible sound is unknown and slowest on first use, so `native-scheduled-preroll.ts` measures the lead player's position during the silent lead-in and jumps ahead before beat one. Do not shorten the 2.4 s lead-in; each measurement needs about 350 ms.
