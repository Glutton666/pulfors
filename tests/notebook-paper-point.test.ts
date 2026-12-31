import { createPaperPointReader } from "@/lib/notebook-paper-gesture";

// The hold menu opens under a finger that rests on a note, then the finger moves 90 right.
const start = { pageX: 160, pageY: 303, locationX: 160, locationY: 200 };
const overMenu = { pageX: 250, pageY: 313, locationX: 37, locationY: 15 };

it("keeps following the finger on the paper when a menu opens under it on Android", () => {
  const read = createPaperPointReader(true);
  expect(read(start, "start")).toEqual({ x: 160, y: 200 });
  expect(read(overMenu, "move")).toEqual({ x: 250, y: 210 });
  expect(read(overMenu, "end")).toEqual({ x: 250, y: 210 });
});

it("uses the paper's own coordinates elsewhere", () => {
  const read = createPaperPointReader(false);
  read(start, "start");
  expect(read({ ...overMenu, locationX: 250, locationY: 210 }, "move")).toEqual({ x: 250, y: 210 });
});
