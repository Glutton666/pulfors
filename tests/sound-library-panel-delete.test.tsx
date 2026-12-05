/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { SoundLibraryPanel } from "../components/sample-extraction/SoundLibraryPanel";
import { deleteSoundLibraryGroup, deleteSoundLibrarySample } from "../lib/sound-library-management";
import { loadSoundLibraryGroups } from "../lib/sound-library-groups";
import type { ExtractedSample, SoundLibraryGroup } from "../lib/extracted-sample-types";

const mockConfirm = jest.fn();
const mockStop = jest.fn();
const mockMessages: Record<string, string> = {
  deleteSampleConfirm: "Delete “{name}” from the library? Sets containing it: {groups}. Copies already applied to drum pads or metronome sets will remain.",
  deleteGroupConfirm: "Delete the “{name}” set? Its sounds ({members}) will remain in the library.",
  emptySetAlsoRemoved: "last sound; set also removed",
  noSetMembership: "none",
};
jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ colors: { text: "#fff", textSecondary: "#aaa", border: "#555", accent: "#fc0", danger: "#f00" } }),
}));
jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({ t: (_namespace: string, key: string) => mockMessages[key] ?? key }),
}));
jest.mock("@/hooks/useExtractionPreview", () => ({
  useExtractionPreview: () => ({ stop: mockStop, play: jest.fn(async () => {}), error: "" }),
}));
jest.mock("@/lib/confirm", () => ({ confirmDestructive: (...args: unknown[]) => mockConfirm(...args) }));
jest.mock("@/lib/sound-library-management", () => ({
  deleteSoundLibraryGroup: jest.fn(),
  deleteSoundLibrarySample: jest.fn(),
}));
jest.mock("@/lib/sound-library-groups", () => ({
  loadSoundLibraryGroups: jest.fn(),
  saveSoundLibraryGroup: jest.fn(),
}));
jest.mock("@/lib/audio-renderer", () => ({ loadAssetPCM: jest.fn(async () => new Float32Array(4)) }));

const entry: ExtractedSample = {
  id: "sound-a", revision: "rev-a", name: "Bell",
  sourceUri: "file:///committed/a-source.wav", sampleUri: "file:///committed/a-processed.wav",
  sourceDuration: 3, start: 1, end: 1.2, duration: 0.2,
  effects: { trimSilence: false, fade: false, normalize: false },
};
const set: SoundLibraryGroup = { id: "set-a", name: "Bell set", sampleIds: [entry.id] };
const renderPanel = (onEntriesChange = jest.fn()) => render(<SoundLibraryPanel
  entries={[entry]} onEntriesChange={onEntriesChange} onEdit={jest.fn()} onNew={jest.fn()}
  onUse={jest.fn(async () => {})} onBusyChange={jest.fn()} busy={false}
/>);

beforeEach(() => {
  jest.clearAllMocks();
  (loadSoundLibraryGroups as jest.Mock).mockResolvedValue([set]);
  (deleteSoundLibrarySample as jest.Mock).mockResolvedValue({ samples: [], groups: [], cleanupPending: false });
  (deleteSoundLibraryGroup as jest.Mock).mockResolvedValue([]);
});

test("sample deletion explains affected sets and keeps already-applied copies", async () => {
  const onEntriesChange = jest.fn();
  const view = renderPanel(onEntriesChange);
  await waitFor(() => expect(view.getByTestId("library-group-set-a")).toBeTruthy());
  fireEvent.click(view.getByTestId("library-delete-sound-sound-a"));

  expect(mockStop).toHaveBeenCalled();
  const [message, options] = mockConfirm.mock.calls[0] as [string, { onConfirm: () => void }];
  expect(message).toContain("Bell");
  expect(message).toContain("Bell set");
  expect(message).toContain("last sound; set also removed");
  expect(message).toContain("drum pads or metronome sets");

  await act(async () => { options.onConfirm(); await Promise.resolve(); });
  expect(deleteSoundLibrarySample).toHaveBeenCalledWith(entry);
  expect(onEntriesChange).toHaveBeenCalledWith([]);
});

test("set deletion confirms member sounds stay in the library", async () => {
  const view = renderPanel();
  await waitFor(() => expect(view.getByTestId("library-delete-group-set-a")).toBeTruthy());
  fireEvent.click(view.getByTestId("library-delete-group-set-a"));
  const [message, options] = mockConfirm.mock.calls[0] as [string, { onConfirm: () => void }];
  expect(message).toContain("Bell set");
  expect(message).toContain("Bell");
  expect(message).toContain("remain in the library");

  await act(async () => { options.onConfirm(); await Promise.resolve(); });
  expect(deleteSoundLibraryGroup).toHaveBeenCalledWith(set);
});
