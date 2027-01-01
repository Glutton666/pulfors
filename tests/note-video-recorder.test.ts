import { NoteVideoRecorder } from "@/lib/note-video-recorder";

jest.mock("@/lib/logger", () => ({ logger: { warn: jest.fn() } }));

function setup(joinClips = jest.fn(async () => ({ uri: "joined.mp4", durationMs: 1 }))) {
  const open: ((uri: string | null) => void)[] = [];
  let camera = true;
  const deleteFile = jest.fn();
  const recorder = new NoteVideoRecorder({
    video: { joinClips }, deleteFile,
    record: () => (camera ? new Promise((resolve) => open.push(resolve)) : null),
    stopRecording: () => open.at(-1)?.("last.mp4"),
  });
  return { recorder, open, deleteFile, joinClips, setCamera: (on: boolean) => { camera = on; } };
}

it("gives the one file of an uninterrupted recording", async () => {
  const t = setup();
  t.setCamera(false);
  expect(t.recorder.start()).toBe(false);
  t.setCamera(true);
  expect(t.recorder.start()).toBe(true);
  expect(t.recorder.start()).toBe(true);
  expect(t.open).toHaveLength(1);
  await expect(t.recorder.finish()).resolves.toBe("last.mp4");
  expect(t.joinClips).not.toHaveBeenCalled();
});

it("joins the files from before and after the app was in the background", async () => {
  const t = setup();
  t.recorder.start();
  t.open[0]("first.mp4"); // The camera closes it by itself.
  await Promise.resolve(); await Promise.resolve();
  t.recorder.start();
  await expect(t.recorder.finish()).resolves.toBe("joined.mp4");
  expect(t.joinClips).toHaveBeenCalledWith([
    expect.objectContaining({ uri: "first.mp4", startMs: 0 }), expect.objectContaining({ uri: "last.mp4", startMs: 0 })]);
  expect(t.deleteFile.mock.calls).toEqual([["first.mp4"], ["last.mp4"]]);
});

it("keeps a file when joining fails, and deletes everything when discarded", async () => {
  const t = setup(jest.fn(async () => { throw new Error("no"); }));
  t.recorder.start();
  t.open[0]("first.mp4");
  await Promise.resolve(); await Promise.resolve();
  t.recorder.start();
  await expect(t.recorder.finish()).resolves.toBe("first.mp4");
  expect(t.deleteFile).not.toHaveBeenCalled();
  t.recorder.discard();
  await Promise.resolve(); await Promise.resolve();
  expect(t.deleteFile).toHaveBeenCalledTimes(2);
});
