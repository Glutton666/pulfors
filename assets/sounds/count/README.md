# Offline count audio

## Male/female catalog

Runtime uses `ko-male-*`, `ko-female-*`, `en-male-*`, `en-female-*`.
The legacy language-only files remain for before/after comparison, not playback.
Korean now uses two independent professional Korean catalog speakers:
Min-joon (`nbrxrAz3eYm9NgojrmFK`, male) and Kelee K Seoul Narrator
(`5DWGv3VDkihNUcbvaonB`, female). They replace Yonsei and Yooni, whose
pronunciation was reported as English-like. Catalog labels are not evidence
that the replacement pronunciation is correct: human listening is still pending.
English uses Eric Smooth & Trustworthy
(`cjVigY5qzO86Huf0OWal`) and Bella Professional Bright Warm
(`hpp4J3VqNfWAUOO0d1Us`). These are distinct catalog speakers, not pitch-shifted
copies or user voice clones.

`scripts/build-voice-count-catalog.mjs` builds the offline catalog. Korean
uses one source recording per word, Eleven Multilingual v2, synthesis speed
1.2, with **no additional time compression or pitch change**. Low-threshold
silence trimming protects 20ms before and 80ms after detected activity;
normalization and sub-2ms edge fades leave speech intact.
English retains its existing individual words and `atempo=1.15` processing.
This replacement does not change English files, runtime mapping, scheduling,
emphasis, click mixing, voice-only mode, or Bar text TTS.

Rebuild only Korean with:

```
node scripts/build-voice-count-catalog.mjs --language ko \
  --korean-sources generated-artifacts/korean-count/sources.json
```

The source manifest must contain exactly 20 entries with `speaker`, `number`,
`word`, `language: "ko"`, `voiceId`, `name`, `modelId`, `synthesisSpeed`, and
the actual returned `source` file path, plus a top-level `provider`.
Sources and the comparison report are generated artifacts, not runtime assets.
Keep the raw MP3s alongside that manifest to rebuild or listen to the originals.
Missing/duplicate sources, incorrect words, and a shared male/female voice
are rejected. No implicit fallback to the rejected Korean source is allowed.
`--language en` rebuilds English without needing a Korean source manifest;
the default rebuilds both and requires one.

The user has also rejected the latest Eleven Multilingual v2 replacement.
That model supports Korean but does not support `language_code` enforcement.
Do not mark this catalog's pronunciation as resolved.

`scripts/generate-korean-count-source.mjs` now creates **candidate source files
only**, using Supertonic 2's local Chromium/WASM inference with explicit
`ko` language tokens and distinct built-in M1/F1 voices (no cloning).
Code is MIT; the model is OpenRAIL-M, which permits the generated output for
this disclosed synthetic-count use. The archived model is a build-time tool,
not a new runtime dependency; it is never shipped in the app. Existing
Playwright is used, and there are no added language/package dependencies.
Model data initially downloads from the public demo. Candidate raw WAVs
and source provenance stay under ignored `generated-artifacts/`.

```
node scripts/generate-korean-count-source.mjs
node scripts/build-korean-count-listening-report.mjs \
  --candidate-manifest generated-artifacts/korean-count-supertonic/sources.json
```

By default this generates only male/female 넷/오 for human listening. It
does not alter the bundle. `--all` expands to all ten words while preserving
the existing listening takes; `--force` explicitly regenerates them. Do not
expand or adopt this candidate until its actual pronunciation is accepted.
The candidate comparison embeds both the rejected synthesis originals and
the new originals, rather than claiming a file-duration test proves a fix.
The user has now also rejected the Supertonic 2 M1/F1 넷/오 listening sample.
Explicit Korean tokens alone did not resolve the reported pronunciation issue.
These takes are not approved for adoption; first clarify the remaining
pronunciation/accent/cadence defect before producing another full catalog.

`catalog-durations.json` records source, previous/new duration, processing
and leading silence removed for every number and speaker. Korean also records
speaker/model provenance, source SHA-256 and pending human pronunciation review.
`previousDurationMs` is the historical language-only catalog, not the immediately
previous male/female take. Settings uses this
metadata for the selected voice's overlap warning. Naturalness and the
perceived Korean 넷/오 distinction still require human listening; measurements
and automated PCM tests alone cannot establish pronunciation quality.

Voice-only removes primary and additional click layers but retains independent
recorded samples. Count Off restores clicks regardless of the remembered
output option. Speaker/output are immutable per-start audio snapshot values;
decoding identities include the speaker. Android sparse output mixes speech
and clicks into one descriptor per slot so mixed counts do not double the
native event limit.

These are independently generated generic catalog voices, not a cloned user
voice or extracted Tempo audio. No speech generation service is called by the app.

- Korean identifiers 0–9: 공, 일, 둘, 삼, 넷, 오, 육, 칠, 팔, 구.
- English identifiers 0–9: zero, one, two, three, four, five, six, seven, eight, nine.
  Both languages read the ones digit: English 10→zero, 11→one, …16→six.
  The former English 10–16 assets are retained for compatibility, but no longer
  used by the count scheduler or its duration warning.
- `scripts/build-metronome-audio.mjs` builds the legacy clips and Tempo clicks;
  `durations.json` records their lengths for before/after comparisons.
- `scripts/build-count-listening-report.mjs` creates a self-contained HTML
  listening comparison and a number-by-number duration table under the
  git/deployment-ignored `generated-artifacts/voice-count-comparison/` folder.
  This older report compares the legacy language-only recordings.
- For the new Korean replacement, use
  `node scripts/build-korean-count-listening-report.mjs`.
  First preserve the actual previous male/female WAVs in
  `generated-artifacts/korean-count/before/`. The self-contained
  `generated-artifacts/korean-count/comparison.html` compares all ten words
  for both speakers against those previous bundles and the new unprocessed
  synthesis originals, highlighting 넷 and 오. Do not mark pronunciation as
  resolved until a listener has compared these recordings.
- Runtime does not cut syllables or omit scheduled numbers to fit short slots.
  See `catalog-durations.json` for current clip lengths. At 240 BPM with nine subdivisions a
  slot is only 27.8 ms: spoken counts overlap, and clear intelligibility cannot
  be guaranteed. The settings screen explains this limitation.
- Role emphasis is independent of number identity. Count clips are mixed into
  the existing primary-slot PCM render, channel routing and linked limiter;
  rhythm layers and additional click links never create extra voice events.

The adjacent Tempo-style clicks are original mathematical synthesis based on
reference pitch/attack/decay observations. The reference recording is not an
app audio asset.
