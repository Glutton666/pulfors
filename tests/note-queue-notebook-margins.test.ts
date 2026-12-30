import { notebookQueueMargins } from "@/lib/note-queue-notebook";
import { ROW_HEIGHT } from "@/lib/staff-notebook-layout";

it("leaves room above the first row and below the last for notes far outside the staff", () => {
  const tall = ROW_HEIGHT * 5;
  expect(notebookQueueMargins(0, 2, 6, tall)).toEqual({ above: ROW_HEIGHT / 2, below: 0 });
  expect(notebookQueueMargins(2, 2, 6, tall)).toEqual({ above: 0, below: 0 });
  expect(notebookQueueMargins(4, 2, 6, tall)).toEqual({ above: 0, below: ROW_HEIGHT / 2 });
});

it("never makes the paper taller than the screen", () => {
  expect(notebookQueueMargins(0, 2, 2, ROW_HEIGHT * 2 + 30)).toEqual({ above: 15, below: 15 });
  expect(notebookQueueMargins(0, 2, 2, ROW_HEIGHT * 2)).toEqual({ above: 0, below: 0 });
  expect(notebookQueueMargins(0, 2, 2, 0)).toEqual({ above: 0, below: 0 });
});
