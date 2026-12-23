# Performance Strategy

## Stack and hot paths
- Expo/React Native metronome with an Express 5 static-file server. Active API: uncached `GET /api/time`; `/` and `/manifest` also route native manifests using `expo-platform`.
- Timing-sensitive user handlers: primary playback start and BPM/pattern re-renders (`usePlaybackControl`, `useAudioPipeline`, `useMetronomeScreen` via `renderMeasureAbortable`), sample recording/import save (`useNoteSampleSave`), notebook playback, audio export, score-library open, and backup export/restore (`lib/backup/full.ts`, `lib/backup/shared.ts`).
- Sample save uses seven separate 50 ms debounced writers. Keep the first durable sample-map check, TTS pending-file guards, per-key ordering and retries when optimizing this path.
- Independent stereo sample keys currently preload serially; consider bounded concurrency, not unbounded decoding.
- Audio cleanup must preserve cross-profile references and active/pending file leases. Batch/coalesce cleanup rather than removing safety checks.
- Backup export/restore allows up to 500 audio files and 100 images (up to 60 MiB total base64). Image header/footer validation should inspect boundary slices rather than decoding full payloads on the JS thread.

## Data and scale
- No active server database connection, ORM, schema or SQL migrations. Data persists in on-device AsyncStorage and local files.
- Saved scores have an ID-only index and per-document values. Practice entries, activity histories, media references and settings also live in AsyncStorage. Raw whole-store reads include all local profiles.
- Activity log retention is 730 days. No observed user collection sizes, production load, or query plans are available; do not assume large tables.

## Evidence and budgets
- Runtime/deployment logs contain startup messages, not timed slow handlers. Deployment health-check 500s preceded the server listening; they do not establish request latency.
- No explicit performance budget supplied. Prefer source-derived timer/serial-I/O evidence and clearly label conditional estimates.
- `docs/audio-worklet-evaluation.md` records a historical Node mixer baseline of 1.17–1.42 ms per one-second stereo measure (2026-09-03). This is not a current mobile measurement or evidence that ordinary short renders are slow.
- Preserve cancellation and responsiveness in measure rendering and exports; batch work by aggregate bytes, samples, or elapsed wall time rather than yielding on every tick or small encoder chunk.

## Dismissed categories
- (None yet)
