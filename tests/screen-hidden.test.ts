/** @jest-environment node */
import { AppState, Platform } from "react-native";
import { commitVisualFrame } from "@/lib/commit-visual-frame";

jest.mock("react-native", () => ({
  AppState: { currentState: "active" },
  Platform: { OS: "android" },
  unstable_batchedUpdates: (commit: () => void) => commit(),
}));

const drawn = (state: string, os = "android") => {
  (AppState as { currentState: string }).currentState = state;
  (Platform as { OS: string }).OS = os;
  const commit = jest.fn();
  commitVisualFrame(commit);
  return commit.mock.calls.length;
};

it("sends no beat to the screen while the phone's screen is off", () => {
  expect(drawn("background")).toBe(0);
  expect(drawn("active")).toBe(1);
  // Still visible under the notification shade or a dialog.
  expect(drawn("inactive")).toBe(1);
});

it("leaves the web to the browser", () => {
  expect(drawn("background", "web")).toBe(1);
});
