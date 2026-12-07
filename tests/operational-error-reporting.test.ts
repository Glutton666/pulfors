import {
  _resetErrorTrackingForTests,
  _setErrorTrackerForTests,
  isNormalCancellation,
  reportOperationalFailure,
  sanitizeErrorContext,
  sanitizeErrorMessage,
} from "@/lib/error-tracking";
import {
  markAudioPlaying,
  markAudioRecoveryFailed,
  _resetAudioLifecycleForTests,
} from "@/lib/audio-lifecycle";

describe("operational error reporting", () => {
  const captured: { error: unknown; extra?: Record<string, unknown> }[] = [];
  const origError = console.error;

  beforeEach(() => {
    captured.length = 0;
    console.error = jest.fn();
    _resetErrorTrackingForTests();
    _resetAudioLifecycleForTests();
  });

  afterEach(() => {
    console.error = origError;
    _resetErrorTrackingForTests();
    _resetAudioLifecycleForTests();
  });

  test("scrubs local file paths, emails, and sensitive user-input keys", () => {
    const msg = sanitizeErrorMessage(
      new Error("Failed reading file:///var/mobile/Containers/user@example.com/song.wav at /Users/alice/secret.json"),
    );
    expect(msg).not.toContain("/var/mobile");
    expect(msg).not.toContain("/Users/alice");
    expect(msg).not.toContain("user@example.com");
    expect(msg).toContain("[redacted-path]");

    const ctx = sanitizeErrorContext({
      code: "export_failed",
      recoverable: true,
      retryCount: 2,
      photoUri: "file:///private/photo.jpg",
      audioUri: "blob:https://app/123",
      username: "Alice",
      roomName: "Studio A",
      label: "My Setlist Song",
      json: '{"secret":1}',
      coords: "37.5,127.0",
    });
    expect(ctx).toEqual({
      code: "export_failed",
      recoverable: true,
      retryCount: 2,
    });
  });

  test("excludes normal cancellations from operational failure reports", () => {
    _setErrorTrackerForTests(
      {
        captureException: (error, hint) => captured.push({ error, extra: hint?.extra }),
        addBreadcrumb: () => {},
      },
      { dev: false },
    );

    expect(isNormalCancellation(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(true);
    expect(isNormalCancellation({ canceled: true })).toBe(true);
    expect(isNormalCancellation("user_cancelled")).toBe(true);
    expect(isNormalCancellation("superseded")).toBe(true);

    expect(
      reportOperationalFailure({
        domain: "backup",
        code: "import_cancelled",
        operation: "backup-import",
        error: { canceled: true },
      }),
    ).toBe(false);
    expect(
      reportOperationalFailure({
        domain: "playback",
        code: "start_aborted",
        operation: "metronome-playback",
        error: Object.assign(new Error("aborted"), { name: "AbortError" }),
      }),
    ).toBe(false);
    expect(captured).toHaveLength(0);
  });

  test("reports playback, recovery, backup, and storage failures independently in production and suppresses in dev", () => {
    _setErrorTrackerForTests(
      {
        captureException: (error, hint) => captured.push({ error, extra: hint?.extra }),
        addBreadcrumb: () => {},
      },
      { dev: true },
    );

    // Dev mode: accepted locally (console only), never transmitted remotely
    expect(
      reportOperationalFailure(
        {
          domain: "playback",
          code: "startup_failed",
          operation: "metronome-playback",
          error: new Error("AudioContext blocked"),
        },
        1000,
      ),
    ).toBe(true);
    expect(captured).toHaveLength(0);

    // Production mode: transmitted with scrubbed context
    _setErrorTrackerForTests(
      {
        captureException: (error, hint) => captured.push({ error, extra: hint?.extra }),
        addBreadcrumb: () => {},
      },
      { dev: false },
    );

    expect(
      reportOperationalFailure(
        {
          domain: "backup",
          code: "export_failed",
          operation: "backup-export",
          error: new Error("ENOENT /var/mobile/doc/backup.json"),
          context: { photoUri: "file:///secret.png", attempt: 1 },
        },
        2000,
      ),
    ).toBe(true);
    expect(captured).toHaveLength(1);
    expect(String(captured[0]!.error)).toContain("[backup:export_failed]");
    expect(String(captured[0]!.error)).not.toContain("/var/mobile");
    expect(captured[0]!.extra).toMatchObject({
      domain: "backup",
      code: "export_failed",
      operation: "backup-export",
      attempt: 1,
    });
    expect(captured[0]!.extra?.photoUri).toBeUndefined();
  });

  test("rate-limits duplicate fingerprints within cooldown window and allows after expiry", () => {
    _setErrorTrackerForTests(
      {
        captureException: (error, hint) => captured.push({ error, extra: hint?.extra }),
        addBreadcrumb: () => {},
      },
      { dev: false },
    );

    expect(
      reportOperationalFailure(
        { domain: "storage", code: "setlist_write_error", operation: "stage-setlist-save" },
        10_000,
        30_000,
      ),
    ).toBe(true);
    // Within 30s cooldown -> suppressed
    expect(
      reportOperationalFailure(
        { domain: "storage", code: "setlist_write_error", operation: "stage-setlist-save" },
        25_000,
        30_000,
      ),
    ).toBe(false);
    // Different code -> reported immediately
    expect(
      reportOperationalFailure(
        { domain: "storage", code: "setlist_read_error", operation: "stage-setlist-load" },
        25_000,
        30_000,
      ),
    ).toBe(true);
    // After 30s cooldown -> allowed again
    expect(
      reportOperationalFailure(
        { domain: "storage", code: "setlist_write_error", operation: "stage-setlist-save" },
        41_000,
        30_000,
      ),
    ).toBe(true);
    expect(captured).toHaveLength(3);
  });

  test("markAudioRecoveryFailed automatically reports recovery failure once per transition", () => {
    _setErrorTrackerForTests(
      {
        captureException: (error, hint) => captured.push({ error, extra: hint?.extra }),
        addBreadcrumb: () => {},
      },
      { dev: false },
    );

    markAudioPlaying();
    markAudioRecoveryFailed("watchdog");
    markAudioRecoveryFailed("watchdog"); // duplicate state transition ignored

    expect(captured).toHaveLength(1);
    expect(captured[0]!.extra).toMatchObject({
      domain: "recovery",
      code: "watchdog",
      operation: "audio-recovery",
      recoverable: true,
    });
  });
});
