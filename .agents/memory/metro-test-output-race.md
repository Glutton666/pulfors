---
name: Metro and browser test output
description: Avoid browser test cleanup racing Metro's initial directory scan.
---

Metro can crash with ENOENT while watching a browser-test result directory that Playwright removes during startup.

**Why:** Restarting the frontend immediately before a browser run exposed this race, leaving tests waiting on a preview whose server had exited. It was not a note-input failure.

**How to apply:** Keep disposable browser runner output outside the project with Playwright's `--output` option when testing alongside Metro. Keep useful captures under the project's ignored generated-artifacts directory. Check the frontend logs before diagnosing a navigation timeout as an application bug.
