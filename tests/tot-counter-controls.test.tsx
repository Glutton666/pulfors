/** @jest-environment jsdom */
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

jest.mock("react-native", () => {
  const actual = jest.requireActual("react-native");
  const ReactMod = require("react");
  const TextInput = ReactMod.forwardRef(
    ({ testID, value, onChangeText, onFocus, onBlur }: any, ref: any) =>
      ReactMod.createElement("input", {
        "data-testid": testID,
        ref,
        value: value ?? "",
        onChange: (e: any) => onChangeText?.(e.target.value),
        onFocus,
        onBlur,
      }),
  );
  return { ...actual, TextInput };
});

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => ({ language: "ko", setLanguage: jest.fn(), t: jest.fn() }),
}));

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      background: "#111111",
      surface: "#1E1E1E",
      border: "#333333",
      text: "#FFFFFF",
      textSecondary: "#CCCCCC",
      textTertiary: "#888888",
      accent: "#E5B94E",
      danger: "#E5484D",
    },
  }),
}));

jest.mock("@/lib/scale", () => ({
  useScale: () => ({
    ms: (v: number) => v,
    isTablet: false,
    isLandscape: false,
    screenWidth: 390,
    screenHeight: 844,
  }),
}));

import type { StartGate } from "@/lib/sync/start-gate";
import { TotCounterControls } from "@/components/TotCounterControls";
import Storage from "@/lib/profile-storage";
import { noteMeasuredStartLag } from "@/lib/tot-sound-offset";

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe("TotCounterControls", () => {
  it("starts OFF, toggles ON to show target time controls, and schedules metronome start", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));

    const onScheduledStart = jest.fn();
    const onCancelScheduled = jest.fn();
    const view = render(
      <TotCounterControls
        onScheduledStart={onScheduledStart}
        onCancelScheduled={onCancelScheduled}
      />,
    );

    // OFF by default
    expect(view.queryByTestId("tot-counter-start")).toBeNull();

    // Toggle ON
    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    expect(view.getByTestId("tot-counter-start")).toBeTruthy();

    // Set target 5 seconds ahead (within 8s prepare lead -> schedules immediately)
    const now = new Date();
    const target = new Date(now.getTime() + 5000);
    fireEvent.change(view.getByTestId("tot-input-hour"), {
      target: { value: String(target.getHours()).padStart(2, "0") },
    });
    fireEvent.change(view.getByTestId("tot-input-min"), {
      target: { value: String(target.getMinutes()).padStart(2, "0") },
    });
    fireEvent.change(view.getByTestId("tot-input-sec"), {
      target: { value: String(target.getSeconds()).padStart(2, "0") },
    });

    fireEvent.click(view.getByTestId("tot-counter-start"));
    expect(view.getByTestId("tot-counter-countdown")).toBeTruthy();
    expect(onScheduledStart).toHaveBeenCalledTimes(1);

    // Turning OFF while counting cancels the scheduled start
    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    expect(onCancelScheduled).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("tot-counter-countdown")).toBeNull();
  });

  it("cancels scheduled start when Cancel button is tapped", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));

    const onScheduledStart = jest.fn();
    const onCancelScheduled = jest.fn();
    const view = render(
      <TotCounterControls
        onScheduledStart={onScheduledStart}
        onCancelScheduled={onCancelScheduled}
      />,
    );

    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    fireEvent.click(view.getByTestId("tot-counter-start"));
    expect(view.getByTestId("tot-counter-cancel")).toBeTruthy();

    act(() => {
      fireEvent.click(view.getByTestId("tot-counter-cancel"));
    });
    expect(onCancelScheduled).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("tot-counter-start")).toBeTruthy();
  });

  it("adjusts only the selected hour/minute/second field with +/- buttons while keeping direct typing", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));

    const view = render(<TotCounterControls onScheduledStart={jest.fn()} />);
    fireEvent.click(view.getByTestId("tot-counter-toggle"));

    const hourInput = view.getByTestId("tot-input-hour") as HTMLInputElement;
    const minInput = view.getByTestId("tot-input-min") as HTMLInputElement;
    const secInput = view.getByTestId("tot-input-sec") as HTMLInputElement;

    // Default selected field is minute -> + increments minute only
    const initialMin = Number(minInput.value);
    fireEvent.click(view.getByTestId("tot-step-plus"));
    expect(Number(minInput.value)).toBe((initialMin + 1) % 60);
    expect(secInput.value).toBe("00");

    // Select second -> - wraps 00 to 59 without changing minute
    fireEvent.focus(secInput);
    fireEvent.click(view.getByTestId("tot-step-minus"));
    expect(secInput.value).toBe("59");

    // Select hour -> + increments hour only
    const initialHour = Number(hourInput.value);
    fireEvent.focus(hourInput);
    fireEvent.click(view.getByTestId("tot-step-plus"));
    expect(Number(hourInput.value)).toBe((initialHour + 1) % 24);
  });

  it("invokes onTotFired when the target clock time arrives", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));

    const onScheduledStart = jest.fn((start: StartGate) => start.ready());
    const onTotFired = jest.fn();
    const view = render(
      <TotCounterControls
        onScheduledStart={onScheduledStart}
        onTotFired={onTotFired}
      />,
    );

    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    const target = new Date(Date.now() + 3000);
    fireEvent.change(view.getByTestId("tot-input-hour"), {
      target: { value: String(target.getHours()).padStart(2, "0") },
    });
    fireEvent.change(view.getByTestId("tot-input-min"), {
      target: { value: String(target.getMinutes()).padStart(2, "0") },
    });
    fireEvent.change(view.getByTestId("tot-input-sec"), {
      target: { value: String(target.getSeconds()).padStart(2, "0") },
    });

    fireEvent.click(view.getByTestId("tot-counter-start"));
    expect(onTotFired).not.toHaveBeenCalled();
    expect(view.getByTestId("tot-counter-loading").textContent).toMatch(/로딩 완료|Loaded/);

    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(onTotFired).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("tot-counter-countdown")).toBeNull();
  });

  it("calls the start off instead of starting late when loading is not over in time", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));
    const starts: StartGate[] = [];
    const onCancelScheduled = jest.fn();
    const view = render(<TotCounterControls onScheduledStart={(start) => { starts.push(start); }} onCancelScheduled={onCancelScheduled} />);
    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    fireEvent.click(view.getByTestId("tot-counter-start"));
    expect(view.getByTestId("tot-counter-loading").textContent).toMatch(/로딩 중|Loading/);
    act(() => { jest.advanceTimersByTime(59_400); });
    expect(onCancelScheduled).toHaveBeenCalledTimes(1);
    expect(view.getByText(/시각을 다시 정해|Set a new time/)).toBeTruthy();
    starts[0].ready();
    await expect(starts[0].at).resolves.toBeNull();
  });

  it("keeps an untouched default ahead of the clock instead of reserving tomorrow", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:50.000Z"));
    const onScheduledStart = jest.fn();
    const view = render(<TotCounterControls onScheduledStart={onScheduledStart} />);
    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    act(() => { jest.advanceTimersByTime(30_000); });
    fireEvent.click(view.getByTestId("tot-counter-start"));
    expect(view.getByTestId("tot-counter-countdown").textContent).toBe("T-00:40");
  });

  it("does not replace a time the user is choosing", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));
    const view = render(<TotCounterControls onScheduledStart={jest.fn()} />);
    fireEvent.click(view.getByTestId("tot-counter-toggle"));
    fireEvent.click(view.getByTestId("tot-step-plus"));
    const chosen = (view.getByTestId("tot-input-min") as HTMLInputElement).value;
    act(() => { jest.advanceTimersByTime(90_000); });
    expect((view.getByTestId("tot-input-min") as HTMLInputElement).value).toBe(chosen);
  });

  describe("sound offset", () => {
    let getItem: jest.SpyInstance;
    let setItem: jest.SpyInstance;
    beforeEach(() => {
      getItem = jest.spyOn(Storage, "getItem").mockResolvedValue(null);
      setItem = jest.spyOn(Storage, "setItem").mockResolvedValue(undefined);
    });
    afterEach(() => { getItem.mockRestore(); setItem.mockRestore(); });

    it("shows the saved value and starts the sound that much earlier", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-11T10:00:00.000Z"));
      getItem.mockResolvedValue("-120");
      const onScheduledStart = jest.fn();
      const view = render(<TotCounterControls onScheduledStart={onScheduledStart} />);
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(view.getByTestId("tot-counter-toggle"));
      expect(view.getByTestId("tot-offset-value").textContent).toBe("-120 ms");
      const now = performance.now();
      fireEvent.click(view.getByTestId("tot-counter-start"));
      expect(view.getByTestId("tot-offset-active").textContent).toContain("-120 ms");
      act(() => { jest.advanceTimersByTime(60_000); });
      expect(onScheduledStart).toHaveBeenCalledTimes(1);
      expect(onScheduledStart.mock.calls[0][0].expected).toBeCloseTo(now + 60_000 - 120, 0);
    });

    it("changes, saves, limits and resets the value", async () => {
      getItem.mockResolvedValue("495");
      const view = render(<TotCounterControls onScheduledStart={jest.fn()} />);
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(view.getByTestId("tot-counter-toggle"));
      const value = () => view.getByTestId("tot-offset-value").textContent;
      fireEvent.click(view.getByTestId("tot-offset-10"));
      expect(value()).toBe("+500 ms");
      expect((view.getByTestId("tot-offset-1") as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(view.getByTestId("tot-offset--1"));
      expect(value()).toBe("+499 ms");
      expect(setItem).toHaveBeenLastCalledWith("tot_sound_offset_v1", "499");
      fireEvent.click(view.getByTestId("tot-offset-0"));
      expect(value()).toBe("0 ms");
    });

    it("treats a damaged saved value as no offset", async () => {
      getItem.mockResolvedValue("oops");
      const view = render(<TotCounterControls onScheduledStart={jest.fn()} />);
      await act(async () => { await Promise.resolve(); });
      fireEvent.click(view.getByTestId("tot-counter-toggle"));
      expect(view.getByTestId("tot-offset-value").textContent).toBe("0 ms");
    });

    it("shows the delay the app measured once there is one", () => {
      const view = render(<TotCounterControls onScheduledStart={jest.fn()} />);
      fireEvent.click(view.getByTestId("tot-counter-toggle"));
      expect(view.queryByTestId("tot-offset-measured")).toBeNull();
      noteMeasuredStartLag(0.1837);
      fireEvent.click(view.getByTestId("tot-step-plus"));
      expect(view.getByTestId("tot-offset-measured").textContent).toContain("184 ms");
    });
  });
});
