import { followHubMediaPlayback, toggleHubMediaWithMetronome } from "@/lib/hub-media-playback";

test("sync starts media with the metronome and pauses it when the metronome stops", () => {
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  followHubMediaPlayback(true, true, driver);
  expect(driver.play).toHaveBeenCalledTimes(1);
  followHubMediaPlayback(true, false, driver);
  expect(driver.pause).toHaveBeenCalledTimes(1);
});

test("sync disabled leaves independent media playback alone", () => {
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  followHubMediaPlayback(false, true, driver);
  toggleHubMediaWithMetronome(false, false, driver);
  expect(driver.play).not.toHaveBeenCalled();
  expect(driver.pause).not.toHaveBeenCalled();
});

test("metronome button starts or pauses media synchronously with the user action", () => {
  const driver = { play: jest.fn(), pause: jest.fn(), seek: jest.fn() };
  toggleHubMediaWithMetronome(true, false, driver);
  toggleHubMediaWithMetronome(true, true, driver);
  expect(driver.play).toHaveBeenCalledTimes(1);
  expect(driver.pause).toHaveBeenCalledTimes(1);
});

test("missing media player does not interfere with metronome playback", () => {
  expect(() => followHubMediaPlayback(true, true, null)).not.toThrow();
  expect(() => toggleHubMediaWithMetronome(true, false, null)).not.toThrow();
});
