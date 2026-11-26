import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(join(process.cwd(), "components/DrumKitModal.tsx"), "utf8");
const wizardSource = readFileSync(join(process.cwd(), "components/setup/SetupWizard.tsx"), "utf8");

test("pad source selection and preview are real SetupWizard step content", () => {
  assert.match(source, /<SetupWizard[\s\S]*?testID="drum-pad-assignment-wizard"[\s\S]*?testID="assign-file"[\s\S]*?<\/SetupWizard>/);
  assert.match(source, /testID="assign-builtin"/);
  assert.match(source, /testID="assign-record"/);
  assert.match(source, /id: "source"[\s\S]*?id: "preview"/);
  assert.match(source, /<DraftPreview[\s\S]*?onFailure=\{onPreviewFailure\}/);
  assert.match(source, /testID="drum-kit-preview"/);
  assert.match(source, /onComplete=\{applyPendingAssignment\}/);
  assert.doesNotMatch(source, /drum-kit-draft-wizard|drum-kit-source-help/);
});

test("assignment wizard and kit actions preserve constrained small-screen layout", () => {
  assert.match(source, /const cancelAssignment[\s\S]*?padAssignmentDraft\.clear\(\{ resume: true \}\)/);
  assert.match(source, /height: "82%"[\s\S]*?maxHeight: "90%"[\s\S]*?minHeight: 0/);
  assert.match(source, /<View style=\{\{ flex: 1, minHeight: 0 \}\}>/);
  assert.match(wizardSource, /style=\{\{ flex: 1, minHeight: 0, gap: 10 \}\}/);
  assert.match(source, /testID="drum-kit-save"/);
  assert.match(source, /testID="drum-kit-discard"/);
});
