/**
 * @jest-environment jsdom
 */
import { trackEvent } from "@/lib/analytics";

describe("trackEvent analytics wrapper", () => {
  afterEach(() => {
    delete window.umami;
  });

  it("is a safe no-op when window.umami is not injected", () => {
    expect(() => trackEvent("metronome_play_started", { mode: "beat", bpm: 120 })).not.toThrow();
  });

  it("forwards event name and flat properties to window.umami.track when present", () => {
    const track = jest.fn();
    window.umami = { track };

    trackEvent("sound_set_selected", { sound_set: "classic", is_custom: false });
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("sound_set_selected", {
      sound_set: "classic",
      is_custom: false,
    });
  });

  it("never throws if window.umami.track throws", () => {
    window.umami = {
      track: () => {
        throw new Error("tracker failed");
      },
    };
    expect(() => trackEvent("tool_opened", { tool: "work_up" })).not.toThrow();
  });
});
