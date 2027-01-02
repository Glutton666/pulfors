/** @jest-environment jsdom */
import React from "react";
import { act, render, cleanup, fireEvent, screen } from "@testing-library/react";
import { StaffNotebookWorkspace } from "../components/lab-score/StaffNotebookWorkspace";
import AsyncStorage from "@react-native-async-storage/async-storage";

let mockBar: any, mockPaper: any, mockMenu: any, mockInitialNote: any = null;
const mockSave = jest.fn();
jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ colors: require("@/constants/colors").getColors("gold", "#D4A846", "night") }),
}));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "ko" }) }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/hooks/useLabScoreNotebook", () => ({
  useLabScoreNotebook: () => ({ notebooks: [], create: () => mockInitialNote ?? require("../lib/staff-notebook").createStaffNotebook(), save: (...args: unknown[]) => mockSave(...args), remove: jest.fn(), refresh: jest.fn() }),
}));
jest.mock("@/hooks/useNotebookPlayback", () => {
  const stop = jest.fn();
  return { useNotebookPlayback: () => ({ running: false, preparing: false, stop, rows: [] }) };
});
const mockAlert = jest.fn();
jest.mock("@/lib/alert", () => ({ Alert: { alert: (...args: unknown[]) => mockAlert(...args) }, getWebAlert: () => null }));
jest.mock("@/lib/storage", () => ({ loadPracticeBook: () => Promise.resolve([]) }));
jest.mock("@/components/lab-score/notebook/NotebookPaper", () => ({ NotebookPaper: (props: any) => { mockPaper = props; return null; } }));
jest.mock("@/components/lab-score/notebook/NotebookBottomTools", () => ({ NotebookBottomTools: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookObjectEditor", () => ({ NotebookObjectEditor: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookNoteHoldOverlay", () => ({ NotebookNoteHoldOverlay: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookPlaybackBar", () => ({ NotebookPlaybackBar: (props: any) => { mockBar = props; return null; } }));
jest.mock("@/components/lab-score/notebook/NotebookSettingsPanel", () => ({ NotebookSettingsPanel: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookModeMenu", () => ({ NotebookModeMenu: (props: any) => { mockMenu = props; return null; } }));
afterEach(() => { cleanup(); mockInitialNote = null; });
const originalMeasure = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "measureInWindow");
beforeAll(() => Object.defineProperty(HTMLElement.prototype, "measureInWindow", {
  configurable: true,
  value(callback: (x: number, y: number, width: number, height: number) => void) { callback(0, 0, 0, 0); },
}));
afterAll(() => {
  if (originalMeasure) Object.defineProperty(HTMLElement.prototype, "measureInWindow", originalMeasure);
  else delete (HTMLElement.prototype as any).measureInWindow;
});
(require("react-native") as any).BackHandler ??= { addEventListener: () => ({ remove: () => {} }) };
// The shared stub has no typing; give this test a text box that reports it.
(require("react-native") as any).TextInput = function TextInput({ testID, value, onChangeText, onFocus }: any) {
  return <input data-testid={testID} value={value} onFocus={onFocus} onChange={(event) => onChangeText(event.target.value)} />;
};
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
beforeEach(async () => { mockAlert.mockClear(); await AsyncStorage.clear(); });
const click = (id: string) => act(async () => { fireEvent.click(screen.getByTestId(id)); });
async function openLibrary() {
  await click("notebook-right-toggle");
  await act(async () => { mockMenu.onLibrary(); });
}
async function typeWord() {
  await openLibrary();
  const input = screen.getByTestId("notebook-title-input");
  await act(async () => { fireEvent.focus(input); });
  for (const value of ["", "paradidddddd", "paradiddddddle"]) await act(async () => { fireEvent.change(screen.getByTestId("notebook-title-input"), { target: { value } }); });
}

test("the word opens the exercise window, keeps the old title and makes the chosen exercise", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook("My notes");
  await act(async () => { render(<StaffNotebookWorkspace />); }); await settle();
  await typeWord();
  expect(screen.queryByTestId("notebook-library-panel")).toBeNull();
  await click("rudiment-cancel");
  expect(screen.queryByTestId("notebook-rudiment-dialog")).toBeNull();
  await openLibrary();
  expect((screen.getByTestId("notebook-title-input") as HTMLInputElement).value).toBe("My notes");
  expect(screen.queryByTestId("notebook-rudiment-again")).toBeNull();
  await click("notebook-library-close");

  await typeWord();
  await click("rudiment-level-hard"); await click("rudiment-meter-6-8"); await click("rudiment-measures-4"); await click("rudiment-bpm+10");
  await act(async () => { fireEvent.change(screen.getByTestId("rudiment-seed"), { target: { value: "0" } }); });
  await click("rudiment-create");
  expect(screen.queryByTestId("notebook-rudiment-dialog")).not.toBeNull();
  await act(async () => { fireEvent.change(screen.getByTestId("rudiment-seed"), { target: { value: "37" } }); });
  await click("rudiment-create");
  const glyphs = (page: any) => page.stamps.map((s: any) => [s.glyph, s.sticking?.lines[0]]);
  const expected = require("../lib/rudiment-generator").rudimentNotebook({ seed: 37, level: "hard", meter: "6/8", measures: 4, bpm: 90 }, "x");
  expect(mockAlert).not.toHaveBeenCalled();
  expect(glyphs(mockPaper.page)).toEqual(glyphs(expected.pages[0]));
  // The button on the playback bar leads straight back to the window, with the last choices.
  await act(async () => { mockBar.onNewExercise(); });
  await click("rudiment-count-in");
  await act(async () => { fireEvent.change(screen.getByTestId("rudiment-measures"), { target: { value: "0" } }); });
  expect((screen.getByTestId("rudiment-create") as HTMLButtonElement).disabled).toBe(true);
  await act(async () => { fireEvent.change(screen.getByTestId("rudiment-measures"), { target: { value: "5" } }); });
  await act(async () => { fireEvent.change(screen.getByTestId("rudiment-seed"), { target: { value: "38" } }); });
  await click("rudiment-create");
  expect(mockAlert).not.toHaveBeenCalled();
  const again = require("../lib/rudiment-generator").rudimentNotebook({ seed: 38, level: "hard", meter: "6/8", measures: 5, bpm: 90 }, "x");
  expect(glyphs(mockPaper.page)).toEqual(glyphs(again.pages[0]));
  expect(mockPaper.settings).toMatchObject({ countIn: false, exerciseSound: true, follow: true });
  await openLibrary(); await click("notebook-rudiment-again");
  expect(screen.queryByTestId("notebook-rudiment-dialog")).not.toBeNull();
});

test("an unsaved notebook is not replaced without asking", async () => {
  await act(async () => { render(<StaffNotebookWorkspace />); }); await settle();
  for (const [x, phase] of [[100, "start"], [200, "move"], [300, "end"]] as const) act(() => mockPaper.onTouch({ x, y: 110 }, phase));
  const written = mockPaper.page.strokes;
  expect(written).toHaveLength(1);
  await typeWord(); await click("rudiment-create");
  expect(mockAlert).toHaveBeenCalledTimes(1);
  expect(mockPaper.page.strokes).toEqual(written);
  await act(async () => { mockAlert.mock.calls[0][2][1].onPress(); });
  expect(mockPaper.page.strokes).toHaveLength(0);
});

test("measures taken from the open notebook become the custom level", async () => {
  mockInitialNote = require("../lib/rudiment-generator").rudimentNotebook({ seed: 5, level: "basic", meter: "2/4", measures: 8, bpm: 80 }, "My beats");
  await act(async () => { render(<StaffNotebookWorkspace />); }); await settle();
  await typeWord(); await settle();
  await click("rudiment-level-custom");
  expect((screen.getByTestId("rudiment-create") as HTMLButtonElement).disabled).toBe(true);
  await click("rudiment-sources"); await click("source-from-notebook"); await click("source-notebook-0");
  await click("source-measures-more");
  expect(screen.queryByTestId("source-cut-4")).toBeNull();
  await click("source-cut-3");
  await click("source-save"); await settle();
  expect(screen.getAllByTestId(/^source-item-/)).toHaveLength(3);
  const remove = screen.getAllByTestId(/^source-delete-/)[0].getAttribute("data-testid")!;
  await click(remove); await click(remove); await settle();
  expect(screen.getAllByTestId(/^source-item-/)).toHaveLength(2);
  await click("source-back");
  await click("rudiment-create");
  expect(mockPaper.page.id).toMatch(/^rudiment-custom-/);
  expect(mockPaper.page.stamps.filter((s: any) => s.sticking).length).toBeGreaterThan(20);
});

test("the chord quiz word opens the quiz and keeps the old title", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook("My notes");
  const onChordQuiz = jest.fn();
  await act(async () => { render(<StaffNotebookWorkspace onChordQuiz={onChordQuiz} />); }); await settle();
  await openLibrary();
  await act(async () => { fireEvent.focus(screen.getByTestId("notebook-title-input")); });
  for (const value of ["", "chooooor", "choooooor"]) await act(async () => { fireEvent.change(screen.getByTestId("notebook-title-input"), { target: { value } }); });
  expect(onChordQuiz).not.toHaveBeenCalled();
  await act(async () => { fireEvent.change(screen.getByTestId("notebook-title-input"), { target: { value: "Choooooord" } }); });
  expect(onChordQuiz).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("notebook-library-panel")).toBeNull();
  expect(screen.queryByTestId("notebook-rudiment-dialog")).toBeNull();
  await openLibrary();
  expect((screen.getByTestId("notebook-title-input") as HTMLInputElement).value).toBe("My notes");
});
