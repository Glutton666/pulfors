import { translations } from "@/lib/i18n.data";
import { practiceEntrySize } from "@/lib/practice-entry-size";

const size = (mode: string | undefined, language: "ko" | "en") => practiceEntrySize(
  { mode, beatsPerMeasure: 4 } as any,
  (section: string, key: string) => (translations as any)[section][key][language],
);

it("counts bars for bar items and beats for the rest", () => {
  expect(size("bar", "ko")).toBe("바 4개");
  expect(size(undefined, "en")).toBe("4 bars");
  expect(size("beat", "ko")).toBe("4 비트");
});
