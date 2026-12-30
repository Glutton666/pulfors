/** @jest-environment jsdom */
import React from "react";
import { act, render, cleanup } from "@testing-library/react";
import { StaffNotebookWorkspace } from "../components/lab-score/StaffNotebookWorkspace";
import AsyncStorage from "@react-native-async-storage/async-storage";

let mockPaper: any, mockInitialNote: any = null;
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
jest.mock("@/components/lab-score/notebook/NotebookPlaybackBar", () => ({ NotebookPlaybackBar: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookSettingsPanel", () => ({ NotebookSettingsPanel: () => null }));
jest.mock("@/components/lab-score/notebook/NotebookModeMenu", () => ({ NotebookModeMenu: () => null }));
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
const touch = (x: number, y: number, phase: string) => act(() => mockPaper.onTouch({ x, y }, phase));
const draw = () => { touch(100, 110, "start"); touch(200, 110, "move"); touch(300, 110, "end"); };
async function mount() { await act(async () => { render(<StaffNotebookWorkspace />); }); }


const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
beforeEach(async () => { mockAlert.mockClear(); mockSave.mockReset(); mockSave.mockResolvedValue(true); await AsyncStorage.clear(); });

test("writing that was never saved can be picked up after the app closes", async () => {
  await mount(); await settle();
  draw();
  const written = mockPaper.page.strokes;
  expect(written).toHaveLength(1);
  cleanup(); // the app or tab goes away without the exit question
  await settle();

  await mount(); await settle();
  expect(mockAlert).toHaveBeenCalledTimes(1);
  const [, , buttons] = mockAlert.mock.calls[0];
  await act(async () => { buttons[buttons.length - 1].onPress(); });
  expect(mockPaper.page.strokes).toEqual(written);
});

const DRAFT = "setup_draft_v1:staff-notebook";
const press = (call: any[], text: string) => act(async () => { call[2].find((button: any) => button.text === text).onPress(); });

test("discarding the found writing forgets it and keeps the opened notebook", async () => {
  await mount(); await settle(); draw(); cleanup(); await settle();
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook("Opened");
  await mount(); await settle();
  await press(mockAlert.mock.calls[0], "버리기"); await settle();
  expect(mockPaper.page.strokes).toHaveLength(0);
  expect(await AsyncStorage.getItem(DRAFT)).toBeNull();
});

test("until the question is answered, new writing does not replace the found one", async () => {
  await mount(); await settle(); draw(); cleanup(); await settle();
  const stored = await AsyncStorage.getItem(DRAFT);
  await mount(); await settle(); draw(); draw(); cleanup(); await settle();
  expect(await AsyncStorage.getItem(DRAFT)).toBe(stored);
});

test("leaving on purpose, saved or discarded, does not bring the question back", async () => {
  for (const choice of ["버리기", "저장"]) {
    mockAlert.mockClear();
    let exit!: (next: () => void) => void;
    await act(async () => { render(<StaffNotebookWorkspace onRegisterExit={(handler) => { if (handler) exit = handler; }} />); });
    await settle(); draw();
    const left = jest.fn();
    act(() => exit(left));
    await press(mockAlert.mock.calls[0], choice); await settle();
    expect(left).toHaveBeenCalledTimes(1);
    cleanup(); await settle();
    expect(await AsyncStorage.getItem(DRAFT)).toBeNull();
  }
});

test("opening without writing leaves no copy", async () => {
  await mount(); await settle(); cleanup(); await settle();
  expect(await AsyncStorage.getItem(DRAFT)).toBeNull();
});

test("a failed save is retried without the copy, and the copy returns if it fails again", async () => {
  let exit!: (next: () => void) => void;
  await act(async () => { render(<StaffNotebookWorkspace onRegisterExit={(handler) => { if (handler) exit = handler; }} />); });
  await settle(); draw();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
  const kept = await AsyncStorage.getItem(DRAFT);
  expect(kept).not.toBeNull();
  const copies: (string | null)[] = [];
  mockSave.mockImplementation(async () => { copies.push(await AsyncStorage.getItem(DRAFT)); return false; });
  const left = jest.fn();
  act(() => exit(left));
  await press(mockAlert.mock.calls[0], "저장"); await settle();
  expect(left).not.toHaveBeenCalled();
  expect(copies).toEqual([kept, null]);
  expect(await AsyncStorage.getItem(DRAFT)).toBe(kept);
});
