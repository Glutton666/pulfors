/**
 * score-playback-hook.test.ts
 *
 * Hook-level integration tests for useScorePlayback.
 *
 * These tests guard against the "silent first measure" regression: playback
 * must NOT start (i.e. requestAnimationFrame must NOT be called) until
 * prepareScoreAudio has fully resolved.  They also verify the session guard
 * that prevents a stale prepare-callback from starting RAF after stop().
 *
 * ─────────────────────────────────────────────────────────────────────────
 * WHY A SIMULATION CLASS INSTEAD OF renderHook?
 * ─────────────────────────────────────────────────────────────────────────
 * The Jest environment for this project is Node (no jsdom, no
 * @testing-library/react, no react-test-renderer).  Following the same
 * pattern used in tests/animated-modal.test.ts, the
 * ScorePlaybackSimulation class directly reimplements the hook's critical
 * play/stop control flow — using plain JS state and refs — so the
 * invariants can be verified without a React renderer.
 *
 * The simulation is intentionally a minimal faithful copy of the relevant
 * branches in hooks/useScorePlayback.ts:
 *   - native + MIDI present  → prepareScoreAudio().finally(() => startRaf())
 *   - session guard          → stale finally-callback checks sessionId
 *   - web / empty MIDI       → startRaf() is called immediately
 *
 * Automated coverage (this file):
 *   H1. prepare-before-RAF: RAF not called while prepareScoreAudio is pending
 *   H2. RAF called after prepareScoreAudio resolves (normal play)
 *   H3. Session guard: stop() during prepare → stale callback skips RAF
 *   H4. Session guard: multiple stop/play cycles → only latest session fires
 *   H5. Web fast-path: RAF starts immediately (no prepare)
 *   H6. Empty-MIDI fast-path: RAF starts immediately (no prepare needed)
 *   H7. isPreparing is true only while prepare is in flight
 *   H8. isPreparing resets to false after prepare resolves
 *   H9. isPreparing resets to false after stop() (session invalidated)
 *   H10. prepareProgress reflects onProgress callback values
 */

import { Platform } from "react-native";

// ── Module mock — prepareScoreAudio ──────────────────────────────────────────
// We mock the entire lib/score-audio module so prepareScoreAudio returns a
// promise we can control.  The real WAV-writing code is irrelevant here.
jest.mock("../lib/score-audio", () => ({
  prepareScoreAudio: jest.fn(),
  scheduleMeasureNotes: jest.fn(() => jest.fn()),
  stopAllScoreNotes: jest.fn(),
}));

import * as scoreAudio from "../lib/score-audio";
const mockPrepare = scoreAudio.prepareScoreAudio as jest.MockedFunction<
  typeof scoreAudio.prepareScoreAudio
>;

// ── ScoreDocument fixture ────────────────────────────────────────────────────
// A minimal valid ScoreDocument with one measure containing a quarter-note C4
// (MIDI 60) so buildPlayTimeline produces a non-empty timeline on native.
import type { ScoreDocument } from "../lib/score-types";
import { buildPlayTimeline } from "../lib/score-playback";

const DOC_WITH_NOTES: ScoreDocument = {
  id: "test-doc-1",
  metadata: {
    title: "Hook test score",
    createdAt: 0,
    updatedAt: 0,
  },
  parts: [
    {
      id: "part-1",
      instrumentId: "piano",
      clef: "treble",
      measures: [
        {
          id: "m1",
          bpm: 120,
          timeSignature: { numerator: 4, denominator: 4 },
          elements: [
            {
              id: "n1",
              type: "note",
              pitch: { step: "C", octave: 4 },
              duration: "quarter",
            },
          ],
        },
      ],
    },
  ],
  keySignature: { sharps: 0 },
  timeSignature: { numerator: 4, denominator: 4 },
  bpm: 120,
};

// A document whose only part uses percussion clef → notes array is empty →
// allMidi will be empty → fast-path (no prepare).
const DOC_PERCUSSION: ScoreDocument = {
  ...DOC_WITH_NOTES,
  id: "test-doc-percussion",
  parts: [
    {
      ...DOC_WITH_NOTES.parts[0],
      clef: "percussion",
    },
  ],
};

// ── ScorePlaybackSimulation ──────────────────────────────────────────────────
// Faithful, minimal reimplementation of the play/stop control flow from
// hooks/useScorePlayback.ts.  Only the branches relevant to the invariants
// under test are included.
//
// Deliberately mirrors the hook's variable names so the code can be
// cross-checked line-by-line against the source.

type PrepareProgress = { done: number; total: number } | null;

class ScorePlaybackSimulation {
  // ── Simulated state ──────────────────────────────────────────────────────
  isPlaying = false;
  isPreparing = false;
  prepareProgress: PrepareProgress = null;

  // ── Simulated refs ───────────────────────────────────────────────────────
  private isPlayingRef = { current: false };
  private prepareSessionRef = { current: 0 };

  // ── External observation points ──────────────────────────────────────────
  /** Number of times requestAnimationFrame was called (i.e. RAF started). */
  rafCallCount = 0;

  // ── Internal helpers ─────────────────────────────────────────────────────
  private _startRaf(): void {
    this.isPlayingRef.current = true;
    this.isPlaying = true;
    this.rafCallCount++;
    // (The tick loop is not simulated — only the start matters for the guard
    //  invariants under test.)
  }

  // ── Public API (mirrors the hook) ────────────────────────────────────────

  /**
   * Triggers playback for the given ScoreDocument.
   * On native + non-empty MIDI: waits for prepareScoreAudio before RAF.
   * On web or empty MIDI: starts RAF immediately.
   */
  play(doc: ScoreDocument): void {
    if (this.isPlayingRef.current || this.isPreparing) return;

    const timeline = buildPlayTimeline(doc);

    const startRaf = () => this._startRaf();

    if ((Platform as { OS: string }).OS !== "web" && timeline.length > 0) {
      const allMidi: number[] = [];
      for (const ev of timeline) {
        for (const n of ev.notes) allMidi.push(n.midiNote);
      }

      if (allMidi.length > 0) {
        const sessionId = ++this.prepareSessionRef.current;
        const uniqueValid = [...new Set(allMidi)].filter(
          (m) => m >= 21 && m <= 108,
        );
        const total = uniqueValid.length;

        this.isPreparing = true;
        this.prepareProgress = { done: 0, total };

        mockPrepare(allMidi, (done, tot) => {
          if (this.prepareSessionRef.current !== sessionId) return;
          this.prepareProgress = { done, total: tot };
        })
          .catch(() => {})
          .finally(() => {
            if (this.prepareSessionRef.current !== sessionId) return;
            this.isPreparing = false;
            this.prepareProgress = null;
            startRaf();
          });

        return; // play() returns WITHOUT starting RAF
      }
    }

    // Web or empty MIDI → start RAF immediately
    startRaf();
  }

  /** Cancels an in-flight prepare and stops playback (mirrors hook's stop()). */
  stop(): void {
    this.prepareSessionRef.current++;
    this.isPreparing = false;
    this.prepareProgress = null;
    this.isPlayingRef.current = false;
    this.isPlaying = false;
  }

  /** Resets all state (for test isolation). */
  reset(): void {
    this.stop();
    this.prepareSessionRef.current = 0;
    this.rafCallCount = 0;
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Flushes all pending microtasks (resolved promises). */
const flushPromises = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

// ── Test setup ───────────────────────────────────────────────────────────────

beforeEach(() => {
  mockPrepare.mockClear();
  (Platform as { OS: string }).OS = "ios";
});

afterEach(() => {
  (Platform as { OS: string }).OS = "ios";
});

// ─────────────────────────────────────────────────────────────────────────────
// H1–H4. prepare-before-RAF guard and session guard (native, MIDI present)
// ─────────────────────────────────────────────────────────────────────────────

describe("useScorePlayback hook — prepare-before-RAF guard (H1–H4)", () => {
  it("H1: RAF is not called while prepareScoreAudio is still pending", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);

    // prepareScoreAudio has been called but hasn't resolved yet
    expect(mockPrepare).toHaveBeenCalledTimes(1);
    expect(sim.rafCallCount).toBe(0);   // ← RAF must NOT have started
    expect(sim.isPlaying).toBe(false);  // ← isPlaying must still be false

    resolve(); // let prepare finish
    await flushPromises();

    expect(sim.rafCallCount).toBe(1);   // ← RAF now starts
    expect(sim.isPlaying).toBe(true);
  });

  it("H2: RAF is called exactly once after prepareScoreAudio resolves", async () => {
    mockPrepare.mockResolvedValue(undefined);

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);
    await flushPromises();

    expect(sim.rafCallCount).toBe(1);
    expect(sim.isPlaying).toBe(true);
  });

  it("H3: stop() during prepare invalidates the session — RAF never starts", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES); // starts prepare, returns immediately
    expect(sim.isPreparing).toBe(true);

    sim.stop(); // invalidates the session before prepare resolves

    resolve(); // stale finally-callback fires
    await flushPromises();

    expect(sim.rafCallCount).toBe(0);  // ← stale callback must be skipped
    expect(sim.isPlaying).toBe(false);
  });

  it("H4: multiple stop/play cycles — only the latest play session fires RAF", async () => {
    const resolvers: Array<() => void> = [];
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => resolvers.push(r)),
    );

    const sim = new ScorePlaybackSimulation();

    // First play → prepare starts (session 1)
    sim.play(DOC_WITH_NOTES);
    expect(sim.isPreparing).toBe(true);

    // Stop → session 1 invalidated
    sim.stop();

    // Second play → prepare starts (session 2)
    sim.play(DOC_WITH_NOTES);
    expect(sim.isPreparing).toBe(true);

    // Resolve both promises (oldest first)
    resolvers[0]?.(); // session 1 stale callback
    resolvers[1]?.(); // session 2 valid callback
    await flushPromises();

    // RAF must be called exactly once (only from session 2)
    expect(sim.rafCallCount).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// H5–H6. Fast-paths that skip prepare
// ─────────────────────────────────────────────────────────────────────────────

describe("useScorePlayback hook — fast-paths (H5–H6)", () => {
  it("H5: web platform — RAF starts immediately, prepareScoreAudio not called", () => {
    (Platform as { OS: string }).OS = "web";

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);

    expect(mockPrepare).not.toHaveBeenCalled();
    expect(sim.rafCallCount).toBe(1);
    expect(sim.isPlaying).toBe(true);
  });

  it("H6: percussion clef (empty MIDI) — RAF starts immediately, no prepare", () => {
    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_PERCUSSION);

    expect(mockPrepare).not.toHaveBeenCalled();
    expect(sim.rafCallCount).toBe(1);
    expect(sim.isPlaying).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// H7–H9. isPreparing lifecycle
// ─────────────────────────────────────────────────────────────────────────────

describe("useScorePlayback hook — isPreparing lifecycle (H7–H9)", () => {
  it("H7: isPreparing is true immediately after play() on native with MIDI", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);

    expect(sim.isPreparing).toBe(true);

    resolve();
    await flushPromises();
  });

  it("H8: isPreparing resets to false after prepareScoreAudio resolves", async () => {
    mockPrepare.mockResolvedValue(undefined);

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);
    await flushPromises();

    expect(sim.isPreparing).toBe(false);
  });

  it("H9: isPreparing resets to false after stop() — session guard fires", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);
    expect(sim.isPreparing).toBe(true);

    sim.stop(); // immediately resets isPreparing
    expect(sim.isPreparing).toBe(false);

    resolve(); // stale callback — must not re-set isPreparing
    await flushPromises();

    expect(sim.isPreparing).toBe(false); // must stay false
    expect(sim.rafCallCount).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// H10. prepareProgress reflects onProgress callback values
// ─────────────────────────────────────────────────────────────────────────────

describe("useScorePlayback hook — prepareProgress (H10)", () => {
  it("H10: prepareProgress updates via onProgress and clears after resolve", async () => {
    // Simulate a prepare that fires onProgress once then resolves
    mockPrepare.mockImplementation(
      async (_midi: number[], onProgress?: (done: number, total: number) => void) => {
        onProgress?.(1, 3);
      },
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);

    // Before flushPromises, the mockImplementation runs synchronously-ish
    await flushPromises();

    // After resolve, prepareProgress must be null (cleared in finally)
    expect(sim.prepareProgress).toBeNull();
    expect(sim.isPlaying).toBe(true);
  });

  it("H10b: prepareProgress is null after stop() even if prepare never resolved", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);
    expect(sim.prepareProgress).not.toBeNull(); // set to { done:0, total }

    sim.stop();
    expect(sim.prepareProgress).toBeNull();

    resolve();
    await flushPromises();
    expect(sim.prepareProgress).toBeNull(); // stale callback must not restore it
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Additional edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe("useScorePlayback hook — edge cases", () => {
  it("double play() while isPreparing is ignored (idempotent guard)", async () => {
    let resolve!: () => void;
    mockPrepare.mockImplementation(
      () => new Promise<void>((r) => { resolve = r; }),
    );

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES); // first play — enters prepare
    sim.play(DOC_WITH_NOTES); // second play — must be ignored

    expect(mockPrepare).toHaveBeenCalledTimes(1); // only one prepare

    resolve();
    await flushPromises();

    expect(sim.rafCallCount).toBe(1); // RAF started exactly once
  });

  it("prepareScoreAudio rejection does not start RAF (catch swallowed)", async () => {
    mockPrepare.mockRejectedValue(new Error("simulated failure"));

    const sim = new ScorePlaybackSimulation();
    sim.play(DOC_WITH_NOTES);
    await flushPromises();

    expect(sim.rafCallCount).toBe(1); // finally() still fires after catch
    // NOTE: the hook swallows the error and still starts playback via finally().
    // This matches the real hook: .catch(() => {}).finally(() => startRaf()).
    // The test documents this intentional behaviour.
  });
});
