/**
 * 중앙 에러 트래킹 추상화.
 *
 * 기본 동작은 콘솔 출력만 수행하는 no-op입니다.
 * Sentry를 활성화하려면:
 *   1) `EXPO_PUBLIC_SENTRY_DSN` 환경변수를 Replit Secrets(production)에 등록
 *   2) 앱 재시작 — `initErrorTracking()`이 프로덕션 환경에서만 SDK를 초기화합니다.
 *
 * 개발 환경(__DEV__ === true)에서는 DSN이 설정되어 있어도 Sentry를 초기화하지 않아
 * 개발 중 노이즈가 Sentry 대시보드에 유입되지 않습니다.
 * DSN이 없거나 패키지가 없으면 어떤 환경에서도 안전하게 콘솔 로깅만 수행합니다.
 *
 * 네이티브 크래시 수집(`enableNative: false`) 유지 사유:
 * - 현재 `package.json`의 `expo.install.exclude`에 `@sentry/react-native`가 포함되어 있고,
 *   `app.json`에 `@sentry/react-native/expo` 네이티브 플러그인 및 소스맵 업로드 설정이
 *   연결되어 있지 않다.
 * - Expo Go 호환성 및 New Architecture(`newArchEnabled: true`) 네이티브 브리지
 *   실기기 검증 전에는 네이티브 크래시 수집을 임의로 켜지 않는다.
 */

type Severity = "fatal" | "error" | "warning" | "info" | "debug";

export type OperationalFailureDomain = "playback" | "recovery" | "backup" | "storage";

export interface Breadcrumb {
  category?: string;
  message: string;
  level?: Severity;
  data?: Record<string, unknown>;
}

export interface OperationalFailureReport {
  domain: OperationalFailureDomain;
  code: string;
  operation: string;
  error?: unknown;
  recoverable?: boolean;
  level?: Extract<Severity, "warning" | "error" | "fatal">;
  context?: Record<string, unknown>;
}

interface SentryLike {
  captureException: (error: unknown, hint?: { extra?: Record<string, unknown> }) => void;
  addBreadcrumb: (crumb: Breadcrumb) => void;
}

let sentryRef: SentryLike | null = null;
let sentryActive = false;
let testDevOverride: boolean | null = null;

// 동일 실패의 반복 원격 전송 제한 (기본 30초 윈도우당 1회)
const DEFAULT_DEDUPE_WINDOW_MS = 30_000;
const recentReportTimestamps = new Map<string, number>();

const SENSITIVE_KEY_PATTERN =
  /(uri|url|path|file|photo|image|audio|video|label|title|name|user|nick|room|input|query|text|content|json|backup|coord|lat|lng|lon|email|phone|token|secret|password|address|device)/i;

const FILE_PATH_PATTERN =
  /(?:file|content|blob|data|ph|assets-library):\/\/[^\s'"`]+|(?:^|[\s(])(?:\/(?:var|Users|home|tmp|private|storage|data|sdcard|mnt|Volumes)\/[^\s'"`),]+)|(?:[A-Za-z]:\\[^\s'"`),]+)/g;

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

// __DEV__는 React Native 런타임에서 주입되는 전역. node 테스트 환경처럼
// 정의되지 않은 곳에서는 false로 폴백한다.
function isDev(): boolean {
  if (testDevOverride !== null) return testDevOverride;
  try {
    return typeof (globalThis as any).__DEV__ !== "undefined"
      ? Boolean((globalThis as any).__DEV__)
      : process.env.NODE_ENV !== "production";
  } catch {
    return false;
  }
}

export function sanitizeErrorMessage(raw: unknown): string {
  const text =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === "string"
        ? raw
        : raw == null
          ? "unknown_error"
          : String(raw);
  const redacted = text
    .replace(FILE_PATH_PATTERN, " [redacted-path]")
    .replace(EMAIL_PATTERN, "[redacted-email]")
    .replace(/\s+/g, " ")
    .trim();
  return redacted.length > 160 ? `${redacted.slice(0, 157)}...` : redacted;
}

export function sanitizeErrorContext(
  context?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!context) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      out[key] = value;
    } else if (typeof value === "string") {
      out[key] = sanitizeErrorMessage(value);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Returns true when an error represents an expected user/lifecycle cancellation
 * (picker dismissed, AbortError, superseded start) rather than an operational failure.
 */
export function isNormalCancellation(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object") {
    const rec = error as Record<string, unknown>;
    if (rec.canceled === true || rec.cancelled === true) return true;
    const name = typeof rec.name === "string" ? rec.name : "";
    const code = typeof rec.code === "string" ? rec.code : "";
    const msg = typeof rec.message === "string" ? rec.message : "";
    if (name === "AbortError" || code === "ERR_CANCELED" || code === "E_USER_CANCELED") {
      return true;
    }
    if (/^(abort(ed)?|cancel(l)?ed|user[_\s-]?cancel(l)?ed|superseded)$/i.test(msg.trim())) {
      return true;
    }
  }
  if (typeof error === "string") {
    return /^(abort(ed)?|cancel(l)?ed|user[_\s-]?cancel(l)?ed|superseded)$/i.test(error.trim());
  }
  return false;
}

export async function initErrorTracking(): Promise<void> {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) {
    if (isDev()) console.info("[error-tracking] No DSN — console-only mode");
    return;
  }
  // 개발 환경(__DEV__ === true)에서는 DSN이 설정되어 있어도 Sentry를 초기화하지 않는다.
  // 이렇게 하면 개발/프리뷰 트래픽이 Sentry 대시보드에 섞이지 않는다.
  if (isDev()) {
    console.info("[error-tracking] Dev mode — Sentry disabled (console-only)");
    return;
  }
  try {
    const mod: any = await import("@sentry/react-native" as any).catch(() => null);
    if (!mod || typeof mod.init !== "function") {
      if (isDev()) console.info("[error-tracking] @sentry/react-native not installed; console-only mode");
      return;
    }
    mod.init({
      dsn,
      tracesSampleRate: 0.1,
      enableAutoPerformanceTracing: false,
      enableNative: false,
      attachStacktrace: true,
      autoSessionTracking: false,
    });
    sentryRef = mod;
    sentryActive = true;
    if (isDev()) console.info("[error-tracking] Sentry initialized");
  } catch (e) {
    console.warn("[error-tracking] Sentry init failed:", e);
  }
}

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  const safeContext = sanitizeErrorContext(context);
  const safeError =
    error instanceof Error
      ? Object.assign(new Error(sanitizeErrorMessage(error)), { name: error.name })
      : new Error(sanitizeErrorMessage(error));
  if (sentryActive && sentryRef && !isDev()) {
    try {
      sentryRef.captureException(safeError, safeContext ? { extra: safeContext } : undefined);
    } catch {}
  }
  console.error("[error-tracking]", safeError, safeContext ?? "");
}

/**
 * Independently reports real operational failures (playback, recovery, backup, storage)
 * with PII/path scrubbing, normal-cancellation filtering, and per-fingerprint rate limiting.
 * Returns true if the failure was accepted for reporting, false if ignored/suppressed.
 */
export function reportOperationalFailure(
  report: OperationalFailureReport,
  nowMs: number = Date.now(),
  dedupeWindowMs: number = DEFAULT_DEDUPE_WINDOW_MS,
): boolean {
  if (isNormalCancellation(report.error)) {
    return false;
  }

  const fingerprint = `${report.domain}:${report.operation}:${report.code}`;
  const prevMs = recentReportTimestamps.get(fingerprint);
  if (prevMs !== undefined && nowMs - prevMs < dedupeWindowMs) {
    return false;
  }
  recentReportTimestamps.set(fingerprint, nowMs);
  if (recentReportTimestamps.size > 100) {
    const oldestKey = recentReportTimestamps.keys().next().value;
    if (oldestKey !== undefined) recentReportTimestamps.delete(oldestKey);
  }

  const detail = report.error !== undefined ? sanitizeErrorMessage(report.error) : report.code;
  const err = new Error(`[${report.domain}:${report.code}] ${detail}`);
  const safeContext: Record<string, unknown> = {
    ...(sanitizeErrorContext(report.context) ?? {}),
    domain: report.domain,
    code: report.code,
    operation: report.operation,
    recoverable: Boolean(report.recoverable),
    level: report.level ?? "error",
  };
  captureException(err, safeContext);
  return true;
}

/** Shared playback failure reporter for metronome playback hooks. */
export function reportPlaybackFailure(
  message: string,
  error: unknown,
  level: "warning" | "error" = "error",
): void {
  captureBreadcrumb({ category: "metronome", message, level });
  reportOperationalFailure({
    domain: "playback",
    code: level === "warning" ? "playback_warning" : "playback_error",
    operation: "metronome-playback",
    error,
    recoverable: level === "warning",
    level,
  });
}

export function captureBreadcrumb(crumb: Breadcrumb): void {
  const safeData = sanitizeErrorContext(crumb.data);
  const safeMessage = sanitizeErrorMessage(crumb.message);
  if (sentryActive && sentryRef && !isDev()) {
    try {
      sentryRef.addBreadcrumb({
        category: crumb.category,
        message: safeMessage,
        level: crumb.level,
        data: safeData,
      });
    } catch {}
  }
  if (isDev() && crumb.level && (crumb.level === "warning" || crumb.level === "error" || crumb.level === "fatal")) {
    console.warn(`[breadcrumb] ${crumb.category ?? "general"}: ${safeMessage}`, safeData ?? "");
  }
}

export function isErrorTrackingActive(): boolean {
  return sentryActive;
}

/** Test-only helper to inject a mock tracker and control dev-mode behavior. */
export function _setErrorTrackerForTests(
  mock: SentryLike | null,
  options?: { dev?: boolean },
): void {
  sentryRef = mock;
  sentryActive = mock !== null;
  testDevOverride = options?.dev !== undefined ? options.dev : null;
  recentReportTimestamps.clear();
}

/** Test-only reset for module state and deduplication window. */
export function _resetErrorTrackingForTests(): void {
  sentryRef = null;
  sentryActive = false;
  testDevOverride = null;
  recentReportTimestamps.clear();
}
