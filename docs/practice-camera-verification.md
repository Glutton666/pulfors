# Practice Camera & Media Integration — Verification Report

## Scope & Architecture Summary
- **Beat Mode Media Parity**: Unified Beat landscape media attachment with Note mode (`NoteMediaSetup`), supporting photos, video files, audio files, and YouTube links with start/first-beat/speed/volume/offset controls, safe legacy migration (`kind: "video"` → `kind: "media"`), independent media playback vs. metronome-synced start, and manual-pause preservation.
- **Beat Landscape Timelapse & Recent 1–60s Replay**:
  - `ON AIR` placed on the left edge opposite the media selector, with Camera/Media view switching decoupled from capture lifecycle.
  - Front camera default (facing & mic configurable only in Settings), 1–10s timelapse interval (default 2s, 30FPS silent output), tap to pause/resume only previously active items, 4-second right-drag hold to end without stopping metronome.
  - Left-drag enters 1–60s recent replay using a continuous `MediaRecorder` compressed chunk ring buffer (`CompressedChunkRingBuffer`, no periodic stop/restart) and immutable frozen snapshot; +/- knob drag adjusts start; auto-loops without play/pause buttons; swaps layout to the larger Beat indicator side when needed; tapping the Beat indicator prompts gallery save and restores exact pre-replay state.
  - Optional earphone historical click overlay (OFF by default) maps recorded historical clicks/tempos/pauses with single-applied base offset + adjustable replay offset + reset.
  - Timelapse save modal supports optional burned-in practice info (`HH:MM~HH:MM · 연습 N분 · X~Y BPM`) with live preview, distinguishing active practice time, capture time, and 30FPS output duration, and waits for metronome stop before heavy encoding.
- **Note Mode Normal Video Recording**:
  - Moved "불러오기" into the collapsible practice-source shelf alongside `ON AIR`.
  - Angle-check preview before start, hidden preview during recording, persistent recording status bar visible even when shelf is collapsed.
  - Queue transitions keep recording; natural completion ends recording; manual queue stop keeps recording; restarting queue during recording or manually resuming after background plays a 1-measure count-in (using the current queue item's meter, denominator, and effective BPM) with epoch cancellation.

## Platform Support Matrix
| Platform | Beat Media Parity | Camera Preview & Continuous Recording | Timelapse 30FPS Export & Replay | Status |
| --- | --- | --- | --- | --- |
| **Web (Chrome / Safari / Edge with `MediaRecorder`)** | Supported | Supported (`getUserMedia` + continuous `MediaRecorder`) | Supported (canvas 30FPS WebM + Blob download) | Implemented & verified via unit/typecheck/lint/i18n |
| **iOS / Android (Expo Go)** | Supported | **Not supported** (requires native module / dev build) | **Not supported** | Explicitly detected and explained in UI (`nativeDevBuildRequired`); never faked |
| **iOS / Android (Native Development Build)** | Supported | Requires native camera + ring-buffer module + gallery library (`expo-camera` / native AVAssetWriter & MediaCodec + `expo-media-library`) | Requires native encoder & hardware verification | **Not verified in this container** (no physical iOS/Android hardware available) |

## Automated Checks Executed
- `npm run typecheck` (app TypeScript)
- `npm run typecheck:server` (server TypeScript)
- `npx tsx scripts/check-i18n-keys.ts` (static i18n key parity)
- `npm run lint` (ESLint)
- `npm test -- --runInBand` (full Jest suite including `tests/practice-camera.test.ts`, `tests/practice-camera-lifecycle.test.tsx`, and `tests/landscape-media-view.test.tsx`):
  - Pure helper tests: Beat media parity, settings sanitization, ownership guard, tap pause/resume, background policies, 4s right-drag hold, replay bounds & click timeline, stats tracker, and WebM EBML init-header + Cluster-aligned replay trimming.
  - Hook lifecycle tests (`tests/practice-camera-lifecycle.test.tsx`): verifies timelapse frame capture continues via the session-owned off-DOM `<video>` element after switching to Media view (`videoElementRef.current = null`), repeated Note ON AIR presses are safe no-ops that preserve the live stream and chunks, and Note count-in fires audible `playCountInClick` callbacks on every preparatory beat.
  - Note: headless Jest uses synthetic `MediaRecorder`/stream mocks; real browser hardware decoding and physical iOS/Android native recording remain outside unit-test scope.

## Unverified / Remaining Device Constraints
- Physical iPhone and Android 30+ minute soak testing (camera OFF vs. camera ON click drop/duplicate comparison, max interval deviation, A/V drift, peak RAM including encoder/decoder/raw frames, thermal throttling) cannot be run inside this Linux container and must be executed on real devices once the native development build camera module is wired.
