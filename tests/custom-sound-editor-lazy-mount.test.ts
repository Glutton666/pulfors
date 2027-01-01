import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(
  join(process.cwd(), "components/CustomSoundSetEditor.tsx"),
  "utf8",
);
const settingsSoundSource = readFileSync(
  join(process.cwd(), "components/settings/SettingsSoundTab.tsx"),
  "utf8",
);

// Regression (2026-10-10): the editor is permanently mounted inside the Bar
// editor panel, and its body once created a preview player per built-in sound.
// Mounting them at app/mode start exhausted Android AudioTrack slots
// (createTrack_l -12) and silenced the metronome. The body must only mount
// while the editor is visible.
test("CustomSoundSetEditor mounts its preview-player body only while visible", () => {
  assert.match(source, /export function CustomSoundSetEditor\(props: CustomSoundSetEditorProps\)/);
  assert.match(source, /if \(!mounted && !props\.visible\) return null;/);
  assert.match(source, /<CustomSoundSetEditorBody \{\.\.\.props\} \/>/);
});

// Regression (2027-01-02): 48 preview players at once passed the 40 tracks Android
// gives one app. Players are made when a sound is asked for, a few at a time.
test("no preview player is made just by opening the editor", () => {
  assert.equal(source.includes("useAudioPlayer("), false);
  assert.match(source, /createPreviewPlayerCache\(\)/);
});

test("the setup wizard owns the staged inputs and keeps save out of the form body", () => {
  const setupStart = source.indexOf("<SetupWizard", source.indexOf("function CustomSoundSetEditorBody("));
  const setupEnd = source.indexOf("</SetupWizard>", setupStart);
  assert.ok(setupStart >= 0 && setupEnd > setupStart);
  const wizard = source.slice(setupStart, setupEnd);
  assert.ok(wizard.includes("value={customName}"));
  assert.ok(wizard.includes("items.filter"));
  assert.ok(wizard.includes("wizardStep === 4"));
  assert.ok(wizard.includes("Preview BPM"));
  assert.ok(wizard.includes("custom-sound-delete-existing"));
  assert.equal(source.includes("<ScrollView"), false);
  assert.equal(source.includes("styles.saveBtn"), false);
});

test("SettingsSoundTab routes custom sound add and edit actions to the shared lazy editor", () => {
  const settingsModalSource = readFileSync(join(process.cwd(), "components/SettingsModal.tsx"), "utf8");
  assert.match(settingsModalSource, /import \{ CustomSoundSetEditor \} from "@\/components\/CustomSoundSetEditor";/);
  assert.match(settingsSoundSource, /onPress=\{\(\) => openCustomEditor\(opt\.key\)\}/);
  assert.match(settingsSoundSource, /getNextCustomSlot\(\).*openCustomEditor\(slot\)/s);
  assert.match(settingsModalSource, /<CustomSoundSetEditor[\s\S]*?visible=\{visible && editingCustomSlot !== null\}/);
  assert.match(settingsModalSource, /onEditCustomSoundSet=\{setEditingCustomSlot\}/);
  assert.equal(settingsSoundSource.includes("make_csStyles"), false);
  assert.equal(settingsSoundSource.includes("saveCustomSet"), false);
  assert.equal(settingsSoundSource.includes("csStyles.editorContainer"), false);
});

test("the shared editor is a safe-area-bounded, keyboard-aware modal card", () => {
  assert.match(source, /useSafeAreaInsets/);
  assert.match(source, /<KeyboardAvoidingView/);
  assert.match(source, /maxHeight: 900/);
  assert.match(source, /backgroundColor: C\.surface/);
});
