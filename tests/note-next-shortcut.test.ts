import { createNoteNextShortcut } from "../lib/note-next-shortcut";

test("one press reserves the boundary and a second within 300ms upgrades it once", () => {
  const press = createNoteNextShortcut();
  const entry = { epoch: 1, playing: true };
  expect(press(entry, 1000)).toBe("schedule");
  expect(press(entry, 1300)).toBe("immediate");
  expect(press(entry, 1300)).toBe("ignore");
});

test("a boundary crossed after the first press cannot skip a second entry", () => {
  const press = createNoteNextShortcut();
  expect(press({ epoch: 1, playing: true }, 0)).toBe("schedule");
  expect(press({ epoch: 2, playing: true }, 100)).toBe("ignore");
  expect(press({ epoch: 2, playing: true }, 301)).toBe("schedule");
});

test("stopped selection advances only once, even if it becomes playing asynchronously", () => {
  const press = createNoteNextShortcut();
  expect(press({ epoch: 1, playing: false }, 0)).toBe("select");
  expect(press({ epoch: 2, playing: true }, 100)).toBe("ignore");
});

test("a late second press only reserves and stopping cancels the double-press action", () => {
  const press = createNoteNextShortcut();
  expect(press({ epoch: 1, playing: true }, 0)).toBe("schedule");
  expect(press({ epoch: 1, playing: true }, 301)).toBe("schedule");
  expect(press({ epoch: 1, playing: false }, 350)).toBe("ignore");
});
