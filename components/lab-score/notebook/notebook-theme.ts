type NotebookThemeColors = {
  background: string;
  surface: string;
  surfaceLight: string;
  accent: string;
  accentDim: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  border: string;
  danger: string;
  white: string;
};

// Notation previews, like the document, use black ink on a small white surface.
// Their surrounding controls still follow the current app theme.
const paperPreviews = new Set([
  "categoryIconFrame", "staffPositionPicker", "noteheadOption", "preview",
  "glyph", "accessibleChoice", "drawerGlyphButton", "markButton", "restButton",
  "glyphButton",
]);
const primarySurfaces = new Set([
  "playButton", "stopButton", "randomButtonActive", "saveButton", "saveChip", "placeNoteButton",
  "checkboxChecked", "switchOn", "primary", "apply", "applyButton", "zoomFill",
]);
const primaryText = new Set([
  "playText", "randomTextActive", "saveText", "placeNoteText", "primaryText", "applyLabel", "applyText",
]);
const headings = new Set([
  "title", "sectionTitle", "sourceName", "rowLabel", "drawerTitle", "categoryLabel",
  "meterValue", "bpmInput", "ratioInput", "numberInput", "titleInput", "beatsInput",
  "zoomInput", "currentText", "countValue", "selectionCount",
]);
const panels = new Set([
  "dock", "card", "panel", "menu", "meterMenu", "categoryDrawer",
  "accessibleChooser", "verticalDurationOverlay", "moreActionsMenu", "resizeMenu",
]);

export function notebookAccentContrast(colors: NotebookThemeColors) {
  // The app's theme backgrounds are neutral; select the opposite text token.
  const channel = parseInt(colors.background.slice(1, 3), 16);
  return channel < 128 ? colors.background : colors.text;
}

/** Theme the UI only. The score paper, ink colors and notation renderers never pass through this. */
export function themeNotebookStyles<T extends Record<string, unknown>>(styles: T, colors: NotebookThemeColors): T {
  const result: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(styles)) {
    const style = { ...(value as Record<string, unknown>) };
    const active = /active|selected|checked|dragging/i.test(name);
    const danger = /delete|error|invalid|cancelActive/i.test(name);
    for (const property of Object.keys(style)) {
      const original = style[property];
      if (typeof original !== "string" || original === "transparent") continue;
      if (property === "backgroundColor") {
        if (/overlay|backdrop/i.test(name)) continue; // Preserve translucent modal scrims.
        style[property] = paperPreviews.has(name) || /drawerGlyphSelected|glyphButtonActive/.test(name) ? colors.white
          : /switchDot|switchKnob/i.test(name) ? colors.white
          : primarySurfaces.has(name) ? colors.accent
          : active ? colors.accentDim
          : panels.has(name) ? colors.surface : colors.surfaceLight;
      } else if (/^border.*Color$/.test(property)) {
        style[property] = danger ? colors.danger : active ? colors.accent : colors.border;
      } else if (property === "color") {
        style[property] = name === "noteheadOptionText" ? "#302b25"
          : primaryText.has(name) ? notebookAccentContrast(colors)
          : danger ? colors.danger
          : active ? colors.accent
          : headings.has(name) ? colors.text : colors.textSecondary;
      } else if (property === "shadowColor") {
        style[property] = "#000000";
      }
    }
    // Some preview frames previously inherited their parent's paper background.
    if (paperPreviews.has(name)) style.backgroundColor = colors.white;
    result[name] = style;
  }
  return result as T;
}
