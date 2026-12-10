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

import { TotCounterControls } from "@/components/TotCounterControls";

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

    const onScheduledStart = jest.fn();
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

    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(onTotFired).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("tot-counter-countdown")).toBeNull();
  });
});
