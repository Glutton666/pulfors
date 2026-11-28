/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { AttachedNotebookPaper, type NotebookAudioClock } from "@/components/AttachedNotebookPaper";
import { NotebookSettingsPanel } from "@/components/lab-score/notebook/NotebookSettingsPanel";
import { PrimaryInstrumentInput } from "@/components/PrimaryInstrumentInput";
import { DEFAULT_NOTEBOOK_SETTINGS } from "@/lib/staff-notebook";
import type { NoteQueueNotebook } from "@/lib/note-queue-notebook";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  TextInput: ({ value, onChangeText, testID, accessibilityLabel, editable = true }: any) =>
    <input data-testid={testID} aria-label={accessibilityLabel} value={value} disabled={!editable}
      onChange={(event) => onChangeText(event.target.value)} />,
}));
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "ko" }) }));
jest.mock("@/components/NoteVideoControls", () => ({ useVideoText: () => (ko: string) => ko }));
jest.mock("@/components/NoteQueueNotebook", () => ({
  NoteQueueNotebookPaper: ({ row, measure, item }: any) =>
    <div data-testid="paper-position" data-row={row} data-measure={measure} data-barlines={String(item.showBarlines)} />,
}));
jest.mock("@/components/lab-score/notebook/NotebookGlyph", () => ({ NotebookGlyphPreview: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookLibraryContent", () => ({
  NotebookLibraryContent: () => <div data-testid="notebook-library-content" />,
}));

function attachment(): NoteQueueNotebook {
  return { rows: 1, measures: 2, showBarlines: false, document: {
    id: "written", title: "Practice sheet", updatedAt: 1,
    settings: { ...DEFAULT_NOTEBOOK_SETTINGS, bpm: 120, notationMeter: { beats: 2, unit: 4 }, measuresPerRow: 2 },
    pages: [0, 1].map((i) => ({ id: `page-${i}`, staffCount: 2, strokes: [], stamps: [] })),
  } };
}

test("an attached notebook follows the existing audio clock across rows without owning or restarting audio", () => {
  jest.useFakeTimers();
  try {
    const item = attachment(), snapshot = JSON.stringify(item);
    let clock: NotebookAudioClock | null = null;
    const view = render(<AttachedNotebookPaper item={item} bpm={120} readClock={() => clock} />);
    expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("0");
    clock = { startMs: 100, elapsedMs: 0 };
    act(() => jest.advanceTimersByTime(30));
    clock = { startMs: 2100, elapsedMs: 0 };
    act(() => jest.advanceTimersByTime(30));
    expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("1");
    clock = { startMs: 4100, elapsedMs: 1000 };
    act(() => jest.advanceTimersByTime(30));
    expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("2");
    expect(view.getByTestId("paper-position").getAttribute("data-measure")).toBe("1");
    expect(JSON.stringify(item)).toBe(snapshot);
    view.unmount();
    expect(jest.getTimerCount()).toBe(0);
  } finally { jest.useRealTimers(); }
});

test("media seeking and rotation do not reset the attached score's source position", () => {
  const item = attachment();
  const view = render(<AttachedNotebookPaper item={item} bpm={120} mediaTimeMs={1000} />);
  expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("0");
  view.rerender(<AttachedNotebookPaper item={{ ...item, rows: 3, measures: 4 }} bpm={120} mediaTimeMs={5000} />);
  expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("2");
  view.rerender(<AttachedNotebookPaper item={item} bpm={120} mediaTimeMs={0} />);
  expect(view.getByTestId("paper-position").getAttribute("data-row")).toBe("0");
});

test("notebook settings put existing controls in four non-collapsing tabs", () => {
  const item = attachment();
  const view = render(<NotebookSettingsPanel ko t={{}} note={item.document}
    settings={item.document.settings!} patterns={[]} patternLoading={false} patternError=""
    notebooks={[]} error="" pageIndex={0} scale={1}
    onSettings={jest.fn()} onPattern={jest.fn()} onRefresh={jest.fn()} onNew={jest.fn()}
    onSave={jest.fn()} onLoad={jest.fn()} onDelete={jest.fn()} onTitle={jest.fn()}
    onPage={jest.fn()} onAddPage={jest.fn()} onRows={jest.fn()} onZoom={jest.fn()}
    onKeyboardGuide={jest.fn()} onKeyboardEdit={jest.fn()} />);
  expect(view.getByTestId("notebook-settings-notation")).toBeTruthy();
  expect(view.queryByTestId("notebook-settings-source")).toBeNull();
  fireEvent.click(view.getByTestId("notebook-settings-tab-sound"));
  expect(view.getByTestId("notebook-settings-source")).toBeTruthy();
  expect(view.getByTestId("notebook-settings-bpm")).toBeTruthy();
  expect(view.queryByTestId("notebook-settings-paper")).toBeNull();
  fireEvent.click(view.getByTestId("notebook-settings-tab-practice"));
  expect(view.getByTestId("notebook-library-content")).toBeTruthy();
  fireEvent.click(view.getByTestId("notebook-settings-tab-keyboard"));
  expect(view.getByTestId("notebook-keyboard-edit")).toBeTruthy();
  expect(view.queryByTestId("notebook-settings-library")).toBeNull();
});

test("instrument input displays a legacy name and emits custom text or a cleared value", () => {
  const change = jest.fn();
  const view = render(<PrimaryInstrumentInput value="guitar6" onChange={change} />);
  const input = view.getByTestId("primary-instrument-input");
  expect((input as HTMLInputElement).value).toBe("기타 (6현)");
  fireEvent.change(input, { target: { value: "전자 바이올린" } });
  expect(change).toHaveBeenLastCalledWith("전자 바이올린");
  fireEvent.change(input, { target: { value: "" } });
  expect(change).toHaveBeenLastCalledWith(null);
});
