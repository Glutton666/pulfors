import { defineConfig, devices } from "@playwright/test";

const seen = { contentVersion: 2, status: "skipped", completedSteps: [] };

// The long audio soak reads caches that only a development bundle exposes, so it
// runs on its own server (npm run test:e2e:soak).
const soak = process.env.E2E_SOAK === "1";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/helpers/global-setup.ts",
  ...(soak ? { testMatch: /count-audio-soak\.spec\.ts/ } : { testIgnore: /count-audio-soak\.spec\.ts/ }),
  // Expo 웹의 첫 Metro 번들은 CI의 깨끗한 캐시에서 30초를 넘길 수 있다.
  timeout: process.env.CI ? 120000 : 30000,
  expect: { timeout: 8000 },
  // Splits long files such as staff-notebook across CI shards and workers.
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI && !soak ? 2 : 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    // Test language/time are explicit, independent of the developer's OS.
    // A missing control fails here instead of using up the whole test time.
    actionTimeout: 15000,
    locale: "en-US",
    timezoneId: "UTC",
    baseURL: "http://localhost:8081",
    // Mode lessons open on first entry; only e2e/mode-lessons.spec.ts wants them.
    storageState: {
      cookies: [],
      origins: [{
        origin: "http://localhost:8081",
        localStorage: [{ name: "metronome_tutorial_state_v1", value: JSON.stringify({ beat: seen, bar: seen, note: seen, practice: seen }) }],
      }],
    },
    trace: process.env.CI ? "retain-on-failure" : "on-first-retry",
    video: process.env.CI ? "retain-on-failure" : "off",
    screenshot: process.env.CI ? "only-on-failure" : "off",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Pixel 5"] },
    },
  ],
  /**
   * CI에서 Expo 웹 앱을 자동으로 시작한다.
   * 이미 8081 포트에서 실행 중이면 재시작하지 않는다.
   * 로컬 개발 시에는 `expo start --web --port 8081` 을 별도로 실행해도 된다.
   */
  webServer: {
    command: `npx expo start --web --port 8081${soak ? "" : " --no-dev"}`,
    // Lets a test open Premium features with unlockPremium() (e2e/helpers/premium.ts).
    env: { PULFORS_E2E: "1" },
    url: "http://localhost:8081",
    reuseExistingServer: true,
    timeout: 120000,
  },
});
