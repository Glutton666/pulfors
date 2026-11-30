import { validateExtractionInput } from "../lib/sample-extraction-input";

test("audio files are accepted on all platforms, video is only accepted on web", () => {
  for (const platform of ["ios", "android", "web"]) {
    expect(() => validateExtractionInput({ size: 1000, name: "tap.m4a", mimeType: "audio/mp4" }, platform)).not.toThrow();
  }
  expect(() => validateExtractionInput({ size: 1000, name: "movie.mp4" }, "android")).toThrow("nativeVideo");
  expect(() => validateExtractionInput({ size: 1000, mimeType: "video/quicktime" }, "ios")).toThrow("nativeVideo");
  expect(() => validateExtractionInput({ size: 1000, name: "movie.mp4" }, "web")).not.toThrow();
});
test.each([undefined, NaN, Infinity, 0, -1, 30 * 1024 * 1024])("rejects missing/oversized input %s", size => {
  expect(() => validateExtractionInput({ size }, "web")).toThrow("inputLimit");
});
