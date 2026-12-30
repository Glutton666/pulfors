/** @jest-environment jsdom */
import React, { useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { NoteQueuePanels } from "@/components/NoteQueuePanels";
import type { PracticeEntry } from "@/lib/storage";

jest.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name, color }: { name: string; color: string }) =>
    jest.requireActual("react").createElement("i", { "data-testid": `icon-${name}`, "data-color": color }),
}));
jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ colors: new Proxy({}, { get: (_target, key) => (key === "accent" ? "#d4a846" : "#111111") }) }),
}));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ t: (_section: string, key: string) => key }) }));
jest.mock("@/lib/scale", () => ({ useScale: () => ({ ms: (value: number) => value }) }));

const item = (id: string) => ({ id, label: id, bpm: 100 }) as PracticeEntry;

function Harness({ landscape, waiting = ["x", "y"] }: { landscape: boolean; waiting?: string[] }) {
  const [queue, setQueue] = useState(["a", "b", "c"].map(item));
  const [current, setCurrent] = useState(1);
  return <NoteQueuePanels landscape={landscape} width={240} height={390} bottom={64} waiting={waiting.map(item)}
    queue={queue} currentIndex={current} onAdd={(entry) => setQueue((now) => [...now, entry])}
    onReorder={(from, to) => {
      setQueue((now) => { const next = [...now]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
      setCurrent((index) => index === from ? to : from < index && to >= index ? index - 1 : from > index && to <= index ? index + 1 : index);
    }} />;
}
const labels = (container: HTMLElement) => [...container.querySelectorAll("[data-testid^='note-queued-']")]
  .filter((row) => /^note-queued-\d+$/.test(row.getAttribute("data-testid")!)).map((row) => row.textContent!.replace(/^\d+/, "")[0]);

describe("NoteQueuePanels", () => {
  it("starts folded and opens both sides in landscape, one at a time in portrait", () => {
    const wide = render(<Harness landscape />);
    expect(wide.queryByTestId("note-panel-waiting")).toBeNull();
    fireEvent.click(wide.getByTestId("note-panel-open-waiting"));
    fireEvent.click(wide.getByTestId("note-panel-open-queue"));
    expect(wide.queryByTestId("note-panel-waiting")).toBeTruthy();
    expect(wide.queryByTestId("note-panel-queue")).toBeTruthy();
    wide.unmount();
    const tall = render(<Harness landscape={false} />);
    fireEvent.click(tall.getByTestId("note-panel-open-waiting"));
    fireEvent.click(tall.getByTestId("note-panel-open-queue"));
    expect(tall.queryByTestId("note-panel-waiting")).toBeNull();
    expect(tall.queryByTestId("note-panel-queue")).toBeTruthy();
  });

  it("adds a tapped waiting item to the end of the queue", () => {
    const { getByTestId, container } = render(<Harness landscape />);
    fireEvent.click(getByTestId("note-panel-open-waiting"));
    fireEvent.click(getByTestId("note-panel-open-queue"));
    fireEvent.click(getByTestId("note-waiting-1"));
    expect(labels(container)).toEqual(["a", "b", "c", "y"]);
    expect(getByTestId("note-queued-3").textContent).toContain("justAdded");
  });

  it("moves items around the playing one, which stays in place", () => {
    const { getByTestId, queryByTestId, container } = render(<Harness landscape />);
    fireEvent.click(getByTestId("note-panel-open-queue"));
    expect(queryByTestId("note-queued-up-1")).toBeNull();
    fireEvent.click(getByTestId("note-queued-up-2"));
    expect(labels(container)).toEqual(["c", "b", "a"]);
    fireEvent.click(getByTestId("note-queued-down-0"));
    expect(labels(container)).toEqual(["a", "b", "c"]);
    expect(getByTestId("note-queued-1").textContent).toContain("playingLocked");
  });

  it("says so when nothing was loaded before playing", () => {
    const { getByTestId } = render(<Harness landscape waiting={[]} />);
    fireEvent.click(getByTestId("note-panel-open-waiting"));
    expect(getByTestId("note-waiting-empty")).toBeTruthy();
  });
});
