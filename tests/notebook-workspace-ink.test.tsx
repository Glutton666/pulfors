/** @jest-environment jsdom */
import React from "react";
import { act, render, cleanup } from "@testing-library/react";
import { StaffNotebookWorkspace } from "../components/lab-score/StaffNotebookWorkspace";
import { erasedAt } from "../lib/notebook-ink";
import { rowAt } from "../lib/staff-notebook-layout";

let mockPaper: any, mockTools: any, mockInitialNote: any = null;
jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ colors: require("@/constants/colors").getColors("gold", "#D4A846", "night") }),
}));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "ko" }) }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/hooks/useLabScoreNotebook", () => ({
  useLabScoreNotebook: () => ({ notebooks: [], create: () => mockInitialNote ?? require("../lib/staff-notebook").createStaffNotebook(), save: jest.fn(), remove: jest.fn(), refresh: jest.fn() }),
}));
jest.mock("@/hooks/useNotebookPlayback", () => {
  const stop = jest.fn();
  return { useNotebookPlayback: () => ({ running: false, preparing: false, stop, rows: [] }) };
});
jest.mock("@/lib/storage", () => ({ loadPracticeBook: () => Promise.resolve([]) }));
jest.mock("@/components/lab-score/notebook/NotebookPaper", () => ({ NotebookPaper: (props: any) => { mockPaper = props; return null; } }));
jest.mock("@/components/lab-score/notebook/NotebookBottomTools", () => ({ NotebookBottomTools: (props: any) => { mockTools = props; return null; } }));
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

test("photo handle resizing previews continuously and is one undo; cancel preserves the original", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook();
  const photo = { id: "photo", glyph: "photo", x: 300, y: 200, size: 120,
    imageUri: "data:image/jpeg;base64,ZmFrZQ==", imageAspectRatio: 2 };
  mockInitialNote.pages[0].stamps = [photo];
  await mount();
  const originalPage = mockPaper.page;
  act(() => mockTools.onTool("select"));
  touch(300, 200, "start"); touch(300, 200, "end");
  expect(mockPaper.selection.stampIds).toEqual(["photo"]);
  touch(360, 230, "start");
  touch(390, 245, "move");
  expect(mockPaper.page.stamps[0].size).toBeCloseTo(150);
  touch(480, 290, "end");
  expect(mockPaper.page.stamps[0].size).toBeCloseTo(240);
  act(() => mockTools.onUndo());
  expect(mockPaper.page).toEqual(originalPage);
  expect(mockTools.canUndo).toBe(false);
  act(() => mockTools.onRedo());
  expect(mockPaper.page.stamps[0].size).toBeCloseTo(240);
  // Undo restores the original; a cancelled drag must not make a new entry.
  act(() => mockTools.onUndo());
  touch(300, 200, "start"); touch(300, 200, "end");
  touch(300, 170, "start"); touch(300, 140, "move");
  expect(mockPaper.page.stamps[0].size).toBeCloseTo(180);
  touch(0, 0, "cancel");
  expect(mockPaper.page).toEqual(originalPage);
  expect(mockTools.canUndo).toBe(false);
});

test("one writing/erasing gesture is one undo; redo exactly restores style and partial masks", async () => {
  await mount();
  act(() => { mockTools.onColor("#d13b35"); mockTools.onWidth(6); });
  draw();
  const written = mockPaper.page;
  expect(written.strokes[0]).toMatchObject({ color: "#d13b35", width: 6 });
  act(() => { mockTools.onTool("erase"); mockTools.onEraserMode("partial"); });
  touch(200, 80, "start"); touch(200, 100, "move"); touch(200, 140, "end");
  const erased = mockPaper.page;
  expect(erasedAt(erased.strokes[0], { x: 200, y: 110 })).toBe(true);
  expect(erased.strokes[0].erasures).toHaveLength(1);
  act(() => mockTools.onUndo());
  expect(mockPaper.page).toEqual(written);
  act(() => mockTools.onUndo());
  expect(mockPaper.page.strokes).toHaveLength(0);
  act(() => mockTools.onRedo());
  expect(mockPaper.page).toEqual(written);
  act(() => mockTools.onRedo());
  expect(mockPaper.page).toEqual(erased);
});

test("cancelling an erase or pen before two-finger navigation leaves document and history untouched", async () => {
  await mount(); draw();
  const written = mockPaper.page;
  act(() => mockTools.onTool("erase"));
  touch(200, 110, "start");
  expect(mockPaper.page.strokes).toHaveLength(0); // live draft only
  touch(0, 0, "cancel");
  expect(mockPaper.page).toEqual(written);
  act(() => mockTools.onTool("pen"));
  touch(300, 220, "start"); touch(400, 220, "move"); touch(0, 0, "cancel");
  expect(mockPaper.drawing).toEqual([]);
  expect(mockPaper.page).toEqual(written);
  act(() => mockTools.onUndo());
  expect(mockPaper.page.strokes).toHaveLength(0);
  expect(mockTools.canUndo).toBe(false);
});

test("popup blocks paper callbacks and its changes do not create document history", async () => {
  await mount();
  act(() => mockTools.onToolPopup("pen"));
  expect(mockPaper.onTouch).toBeUndefined();
  act(() => { mockTools.onColor("#854ab0"); mockTools.onWidth(4); mockTools.onToolPopup(null); });
  expect(mockTools.canUndo).toBe(false);
  draw();
  expect(mockPaper.page.strokes[0]).toMatchObject({ color: "#854ab0", width: 4 });
});

test("spacing joins the preceding input in undo/redo; repeat and empty spacing add no history", async () => {
  await mount();
  act(() => mockTools.onAutoSpace());
  expect(mockTools.canUndo).toBe(false);
  for (const glyph of ["quarter", "rest-eighth"]) {
    act(() => mockTools.onChoose({ glyph, role: "normal", dotted: false }));
  }
  const before = mockPaper.page;
  act(() => mockTools.onChoose({ glyph: "sixteenth", role: "normal", dotted: false }));
  act(() => mockTools.onAutoSpace());
  const corrected = mockPaper.page;
  expect(corrected.stamps[1].x - corrected.stamps[0].x).toBeGreaterThan(corrected.stamps[2].x - corrected.stamps[1].x);
  act(() => mockTools.onAutoSpace());
  expect(mockPaper.page).toBe(corrected);
  act(() => mockTools.onUndo());
  expect(mockPaper.page).toEqual(before);
  act(() => mockTools.onRedo());
  expect(mockPaper.page).toEqual(corrected);
  act(() => mockTools.onUndo());
  act(() => mockTools.onUndo());
  expect(mockPaper.page.stamps).toHaveLength(1);
});

test("selecting a note in another staff row continues input after that note on its row", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook();
  mockInitialNote.pages[0] = { ...mockInitialNote.pages[0], staffCount: 2, stamps: [
    { id: "first-row", glyph: "quarter", x: 100, y: 102, size: 26 },
    { id: "second-row", glyph: "quarter", x: 100, y: 257, size: 26 },
  ] };
  await mount();
  act(() => mockTools.onTool("select"));
  touch(100, 257, "start");
  touch(100, 257, "end");
  expect(mockPaper.selection.stampIds).toContain("second-row");
  act(() => mockTools.onChoose({ glyph: "quarter", role: "normal", dotted: false }));

  const continued = mockPaper.page.stamps.find((stamp: any) => !["first-row", "second-row"].includes(stamp.id));
  expect(rowAt(continued.y, mockPaper.page.staffCount)).toBe(1);
  expect(continued.x).toBeGreaterThan(100);
});

test("handwriting is written and erased on its own layer; each eraser leaves the other layer alone", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook();
  mockInitialNote.settings = { ...require("../lib/staff-notebook").DEFAULT_NOTEBOOK_SETTINGS, autoSpacing: true };
  mockInitialNote.pages[0].stamps = [{ id: "n", glyph: "quarter", x: 200, y: 110, size: 26 }];
  mockInitialNote.pages[0].strokes = [{ id: "memo", points: [{ x: 100, y: 110 }, { x: 300, y: 110 }], width: 3 }];
  await mount();
  const { stamps, anchor, completedRows } = mockPaper.page;
  const layers = () => mockPaper.page.strokes.map((s: any) => s.layer ?? "score");
  act(() => mockTools.onHandwriting(true));
  draw();
  expect(layers()).toEqual(["score", "handwriting"]);
  expect(mockPaper.page).toMatchObject({ stamps });
  expect([mockPaper.page.anchor, mockPaper.page.completedRows]).toEqual([anchor, completedRows]);
  act(() => { mockTools.onTool("erase"); mockTools.onEraserMode("object"); });
  touch(200, 110, "start"); touch(200, 110, "end");
  expect(layers()).toEqual(["score"]);
  expect(mockPaper.page.stamps).toEqual(stamps);
  act(() => mockTools.onUndo());
  act(() => mockTools.onHandwriting(false));
  touch(200, 110, "start"); touch(200, 110, "end");
  expect(layers()).toEqual(["handwriting"]);
  expect(mockPaper.page.stamps).toEqual([]);
});

test("clearing takes only handwriting in handwriting mode, otherwise the whole page, each as one undo", async () => {
  mockInitialNote = require("../lib/staff-notebook").createStaffNotebook();
  mockInitialNote.pages[0].stamps = [{ id: "n", glyph: "quarter", x: 400, y: 110, size: 26 }];
  mockInitialNote.pages.push({ id: "next", staffCount: 7, stamps: [{ id: "later", glyph: "quarter", x: 80, y: 110, size: 26 }],
    strokes: [{ id: "later-ink", points: [{ x: 1, y: 1 }], width: 2, layer: "handwriting" }] });
  await mount();
  act(() => mockTools.onHandwriting(true));
  act(() => mockTools.onClearPage());
  expect(mockTools.canUndo).toBe(false); // nothing to clear
  act(() => mockTools.onHandwriting(false)); draw();
  act(() => mockTools.onHandwriting(true)); draw(); draw();
  const full = mockPaper.page;
  act(() => mockTools.onClearPage());
  expect(mockPaper.page.strokes).toEqual([full.strokes[0]]);
  expect(mockPaper.page.stamps).toEqual(full.stamps);
  act(() => mockTools.onUndo());
  expect(mockPaper.page).toEqual(full);
  act(() => mockTools.onHandwriting(false));
  act(() => mockTools.onClearPage());
  expect(mockPaper.page).toMatchObject({ strokes: [], stamps: [], staffCount: full.staffCount });
  act(() => mockTools.onUndo());
  expect(mockPaper.page).toEqual(full);
});
