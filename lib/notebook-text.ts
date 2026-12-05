import type { StaffStamp } from "./staff-notebook";

export const NOTEBOOK_TEXT_LIMIT = 300;

/** Shared wrapping and bounds keep drawing, selection and dragging consistent. */
export function notebookTextLayout(stamp: Pick<StaffStamp, "x" | "y" | "size" | "text">) {
  const lines: string[] = [];
  const units = (character: string) => /[^\u0000-\u00ff]/.test(character) ? 1 : 0.65;
  for (const paragraph of (stamp.text ?? "").split("\n")) {
    let line = "", width = 0;
    for (const character of paragraph) {
      const next = units(character);
      if (width + next > 20 && line) { lines.push(line); line = ""; width = 0; }
      line += character; width += next;
    }
    lines.push(line);
  }
  const width = Math.max(stamp.size, ...lines.map((line) => [...line].reduce((sum, ch) => sum + units(ch), 0) * stamp.size));
  const lineHeight = stamp.size * 1.3;
  const height = lines.length * lineHeight;
  return { lines, lineHeight, x: stamp.x - width / 2, y: stamp.y - height / 2, width, height };
}
