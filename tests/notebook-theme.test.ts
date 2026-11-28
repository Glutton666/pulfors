import { getColors } from "../constants/colors";
import { notebookAccentContrast, themeNotebookStyles } from "../components/lab-score/notebook/notebook-theme";

const sourceStyles = {
  dock: { backgroundColor: "#fffdf8", borderColor: "#ded4c3", width: 424, shadowColor: "#54442f" },
  title: { color: "#302b25", fontWeight: "700" },
  hint: { color: "#897e6d" },
  playButton: { backgroundColor: "#806546" },
  stopButton: { backgroundColor: "#635b50" },
  playText: { color: "#fffaf1" },
  applyButton: { backgroundColor: "#765d3e" },
  applyText: { color: "#fffaf2" },
  optionActive: { backgroundColor: "#eee5d7" },
  error: { color: "#a5523e" },
  overlay: { backgroundColor: "rgba(0,0,0,0.18)" },
  categoryIconFrame: { height: 36 },
  drawerGlyphSelected: { backgroundColor: "#f1eadd", borderColor: "#b79d78" },
};

test.each(["night", "day"] as const)("notebook controls use the %s palette without changing layout or source styles", (mode) => {
  const colors = getColors("blue", undefined, mode);
  const themed = themeNotebookStyles(sourceStyles, colors);
  expect(themed.dock.backgroundColor).toBe(colors.surface);
  expect(themed.dock.borderColor).toBe(colors.border);
  expect(themed.dock.width).toBe(424);
  expect(themed.title.color).toBe(colors.text);
  expect(themed.hint.color).toBe(colors.textSecondary);
  expect(themed.playButton.backgroundColor).toBe(colors.accent);
  expect(themed.stopButton.backgroundColor).toBe(colors.accent);
  expect(themed.playText.color).toBe(notebookAccentContrast(colors));
  expect(themed.applyButton.backgroundColor).toBe(colors.accent);
  expect(themed.applyText.color).toBe(notebookAccentContrast(colors));
  expect(themed.optionActive.backgroundColor).toBe(colors.accentDim);
  expect(themed.error.color).toBe(colors.danger);
  expect(themed.overlay).toEqual(sourceStyles.overlay);
  expect((themed.categoryIconFrame as { backgroundColor?: string }).backgroundColor).toBe(colors.white);
  expect(themed.drawerGlyphSelected.backgroundColor).toBe(colors.white);
  expect(themed.drawerGlyphSelected.borderColor).toBe(colors.accent);
  expect(sourceStyles.dock.backgroundColor).toBe("#fffdf8");
});
