/** @jest-environment jsdom */
import React from "react";
import * as ReactNative from "react-native";
import { act, fireEvent, render } from "@testing-library/react";
import { ExtractionEditor } from "@/components/sample-extraction/ExtractionEditor";
import { computeInitialWaveformView } from "@/components/sample-extraction/ExtractionWaveform";
import { DEFAULT_EXTRACTION_EFFECTS, EXTRACTION_RATE } from "@/lib/sample-extraction-pure";

jest.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    colors: {
      text: "#fff",
      textSecondary: "#aaa",
      accent: "#e2b749",
      accentDim: "#332a14",
      border: "#333",
      surface: "#18181b",
      surfaceLight: "#222",
      danger: "#ef4444",
    },
  }),
}));

jest.mock("@/contexts/LanguageContext", () => ({
  useLanguage: () => {
    const { translations } = require("@/lib/i18n.data");
    return {
      language: "ko",
      t: (ns: string, key: string) =>
        (translations as Record<string, Record<string, { ko: string }>>)[ns]?.[key]?.ko ?? key,
    };
  },
}));

jest.mock("react-native-svg", () => {
  const React = require("react");
  const { View } = require("react-native");
  const Stub = ({ children, ...props }: { children?: React.ReactNode }) => React.createElement(View, props, children);
  return { __esModule: true, default: Stub, Svg: Stub, Line: Stub, Rect: Stub, Path: Stub, Circle: Stub };
});

function makePcmWithHits(seconds: number, hitTimes: number[]): Float32Array {
  const pcm = new Float32Array(Math.round(seconds * EXTRACTION_RATE));
  for (const hit of hitTimes) {
    const startIdx = Math.round(hit * EXTRACTION_RATE);
    for (let i = 0; i < Math.round(0.03 * EXTRACTION_RATE) && startIdx + i < pcm.length; i++) {
      pcm[startIdx + i] = Math.sin(i * 0.2) * (1 - i / (0.03 * EXTRACTION_RATE));
    }
  }
  return pcm;
}

describe("ExtractionEditor & ExtractionWaveform UI improvements", () => {
  it("computes short-margin initial zoom for Step 2 while keeping full duration reachable", () => {
    const view = computeInitialWaveformView(6.3, 3.0, 3.3, 0.15);
    expect(view.zoom).toBeCloseTo(10.5, 5);
    expect(view.viewCenter).toBeCloseTo(3.15, 5);
    expect(computeInitialWaveformView(12, 0, 12)).toEqual({
      zoom: 1,
      viewCenter: 6,
    });
  });

  it("places hit finder and candidate legend below the waveform and switches findHits to Back", () => {
    const pcm = makePcmWithHits(6, [1.5, 4.0]);
    const play = jest.fn(async () => {});
    const stop = jest.fn();
    let current = { start: 0.5, end: 5.5 };
    const onChange = jest.fn((a: number, b: number) => {
      current = { start: a, end: b };
    });

    const utils = render(
      <ExtractionEditor
        pcm={pcm}
        start={current.start}
        end={current.end}
        onChange={onChange}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        previewController={{ play, stop, error: "", playing: false }}
      />,
    );

    const belowViewport = utils.getByTestId("extraction-below-viewport");
    const findHits = utils.getByTestId("extraction-findHits");
    expect(belowViewport.contains(findHits)).toBe(true);
    expect(utils.queryByTestId("extraction-restoreRegion")).toBeNull();

    fireEvent.click(findHits);
    expect(utils.queryByTestId("extraction-findHits")).toBeNull();
    const backBtn = utils.getByTestId("extraction-candidates-back");
    expect(backBtn.textContent).toContain("이전");
    expect(utils.getByTestId("extraction-candidate-legend")).toBeTruthy();

    fireEvent.click(utils.getByTestId("extraction-candidate-0"));
    expect(onChange).toHaveBeenCalledTimes(1);
    utils.rerender(
      <ExtractionEditor
        pcm={pcm}
        start={current.start}
        end={current.end}
        onChange={onChange}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        previewController={{ play, stop, error: "", playing: false }}
      />,
    );

    // Clicking "이전" restores the pre-search range and closes candidates
    fireEvent.click(utils.getByTestId("extraction-candidates-back"));
    expect(onChange).toHaveBeenLastCalledWith(0.5, 5.5);
    expect(utils.queryByTestId("extraction-candidate-legend")).toBeNull();
    expect(utils.getByTestId("extraction-findHits")).toBeTruthy();
  });

  it("opens Step 2 zoomed to short margins and allows collapsing fine-tune controls with a summary", () => {
    const pcm = makePcmWithHits(6.3, [3.05]);
    const play = jest.fn(async () => {});
    const stop = jest.fn();

    const utils = render(
      <ExtractionEditor
        pcm={pcm}
        start={3.0}
        end={3.3}
        onChange={jest.fn()}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        effectsOnly
        previewController={{ play, stop, error: "", playing: false }}
      />,
    );

    // Zoomed in around 3.0–3.3s + 0.15s margin on each side -> 6.3 / 0.6 = 10.5x
    expect(utils.getByTestId("extraction-zoom-label").textContent).toContain("10.5×");

    // Can zoom all the way out to inspect the full 3s retained padding
    fireEvent.click(utils.getByTestId("extraction-show-all"));
    expect(utils.getByTestId("extraction-zoom-label").textContent).toContain("1.0×");

    // Collapse fine-edit section -> waveform hidden, summary shown
    const toggle = utils.getByTestId("extraction-fine-edit-toggle");
    expect(toggle.textContent).toContain("접기");
    fireEvent.click(toggle);
    expect(utils.queryByTestId("extraction-waveform")).toBeNull();
    expect(toggle.textContent).toContain("펼치기");
    expect(utils.getByTestId("extraction-fine-edit-summary").textContent).toContain("3.000 – 3.300 초 (0.300 초)");

    // Expand again -> waveform returns
    fireEvent.click(toggle);
    expect(utils.getByTestId("extraction-waveform")).toBeTruthy();
  });

  it("does not jump selection on single tap inside selection and toggles play/stop on double-tap", () => {
    const pcm = makePcmWithHits(10, [3.0]);
    const play = jest.fn(async () => {});
    const stop = jest.fn();
    const onChange = jest.fn();

    const utils = render(
      <ExtractionEditor
        pcm={pcm}
        start={2.0}
        end={4.0}
        onChange={onChange}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        previewController={{ play, stop, error: "", playing: false }}
      />,
    );

    const viewport = utils.getByTestId("extraction-waveform-viewport");
    const fiberKey = Object.keys(viewport).find((k) => k.startsWith("__reactFiber$"));
    const findProp = (node: Element, propName: string) => {
      let fiber = fiberKey ? (node as unknown as Record<string, any>)[fiberKey] : null;
      while (fiber) {
        if (fiber.memoizedProps?.[propName]) return fiber.memoizedProps[propName];
        fiber = fiber.return;
      }
      return undefined;
    };
    const onLayout = findProp(viewport, "onLayout");
    expect(typeof onLayout).toBe("function");
    act(() => {
      onLayout({ nativeEvent: { layout: { width: 1000, height: 106 } } });
    });

    const getLastPanResponderConfig = (
      ReactNative as unknown as { __getLastPanResponderConfig: () => any }
    ).__getLastPanResponderConfig;
    const bodyPan = getLastPanResponderConfig();

    const tapAt = (locationX: number) => {
      const event = { nativeEvent: { locationX, locationY: 50, pageX: locationX, pageY: 50 } };
      bodyPan.onPanResponderGrant(event, { dx: 0, dy: 0 });
      bodyPan.onPanResponderRelease(event, { dx: 0, dy: 0 });
    };

    // Single tap inside selection (3.0s = x:300) does not move selection or start playback
    act(() => { tapAt(300); });
    expect(onChange).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();

    // Second tap within 350ms inside selection toggles play
    act(() => { tapAt(300); });
    expect(onChange).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledTimes(1);

    // Dragging inside selection slides it without toggling playback
    act(() => {
      const event = { nativeEvent: { locationX: 300, locationY: 50, pageX: 300, pageY: 50 } };
      bodyPan.onPanResponderGrant(event, { dx: 0, dy: 0 });
      bodyPan.onPanResponderMove(event, { dx: 100, dy: 0 });
      bodyPan.onPanResponderRelease(event, { dx: 100, dy: 0 });
    });
    expect(onChange).toHaveBeenLastCalledWith(3, 5);
    expect(play).toHaveBeenCalledTimes(1);

    // When playing, double-tap inside selection stops playback
    utils.rerender(
      <ExtractionEditor
        pcm={pcm}
        start={2.0}
        end={4.0}
        onChange={onChange}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        previewController={{ play, stop, error: "", playing: true }}
      />,
    );
    stop.mockClear();
    act(() => { tapAt(300); tapAt(300); });
    expect(stop).toHaveBeenCalledTimes(1);
    // Auxiliary play/stop controls remain available
    expect(utils.getByTestId("extraction-original")).toBeTruthy();
    expect(utils.getByTestId("extraction-stop")).toBeTruthy();
  });

  it("styles Show all as a padded text button and keeps zoom and pan button pairs grouped at high zoom", () => {
    const pcm = makePcmWithHits(12, [3.0]);
    const utils = render(
      <ExtractionEditor
        pcm={pcm}
        start={2.5}
        end={3.5}
        onChange={jest.fn()}
        effects={DEFAULT_EXTRACTION_EFFECTS}
        onEffectsChange={jest.fn()}
        previewController={{ play: jest.fn(async () => {}), stop: jest.fn(), error: "", playing: false }}
      />,
    );

    const zoomGroup = utils.getByTestId("extraction-zoom-group");
    const zoomOut = utils.getByTestId("extraction-zoom-out");
    const zoomIn = utils.getByTestId("extraction-zoom-in");
    const showAll = utils.getByTestId("extraction-show-all");
    expect(zoomGroup.contains(zoomOut)).toBe(true);
    expect(zoomGroup.contains(zoomIn)).toBe(true);
    expect(zoomGroup.contains(showAll)).toBe(true);
    expect(utils.queryByTestId("extraction-pan-group")).toBeNull();

    // Text button uses compact typography and horizontal padding while preserving 44px touch target
    const getStyleProp = (node: Element) => {
      const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$"));
      let fiber = key ? (node as unknown as Record<string, any>)[key] : null;
      while (fiber) {
        if (fiber.memoizedProps?.style && typeof fiber.memoizedProps.style === "object") {
          return fiber.memoizedProps.style;
        }
        fiber = fiber.return;
      }
      return {};
    };
    const showAllStyle = getStyleProp(showAll);
    expect(showAllStyle.paddingHorizontal).toBeGreaterThanOrEqual(12);
    expect(showAllStyle.minHeight).toBeGreaterThanOrEqual(44);
    const showAllText = showAll.querySelector("span") ?? showAll.firstElementChild as HTMLElement | null;
    expect(showAllText).toBeTruthy();
    expect(getStyleProp(showAllText!).fontSize).toBeLessThanOrEqual(14);

    // Zoom in repeatedly past 175.9x (1.6^11 ≈ 175.9x)
    for (let i = 0; i < 11; i++) {
      fireEvent.click(zoomIn);
    }
    expect(utils.getByTestId("extraction-zoom-label").textContent).toContain("175.9×");
    const panGroup = utils.getByTestId("extraction-pan-group");
    const panEarlier = utils.getByTestId("extraction-pan-earlier");
    const panLater = utils.getByTestId("extraction-pan-later");
    expect(panGroup.contains(panEarlier)).toBe(true);
    expect(panGroup.contains(panLater)).toBe(true);
    const panEarlierStyle = getStyleProp(panEarlier);
    expect(panEarlierStyle.minWidth).toBeGreaterThanOrEqual(44);
    expect(panEarlierStyle.minHeight).toBeGreaterThanOrEqual(44);

    // Panning and resetting to show all still work cleanly
    fireEvent.click(panEarlier);
    fireEvent.click(panLater);
    fireEvent.click(showAll);
    expect(utils.getByTestId("extraction-zoom-label").textContent).toContain("1.0×");
    expect(utils.queryByTestId("extraction-pan-group")).toBeNull();
  });

  it("shows processed waveform preview and effector tab rack when fine-edit is collapsed", () => {
    const pcm = makePcmWithHits(6.3, [3.05]);
    const play = jest.fn(async () => {});
    const stop = jest.fn();
    let currentEffects = { ...DEFAULT_EXTRACTION_EFFECTS };

    const utils = render(
      <ExtractionEditor
        pcm={pcm}
        start={3.0}
        end={3.3}
        onChange={jest.fn()}
        effects={currentEffects}
        onEffectsChange={(next) => {
          currentEffects = next;
          utils.rerender(
            <ExtractionEditor
              pcm={pcm}
              start={3.0}
              end={3.3}
              onChange={jest.fn()}
              effects={currentEffects}
              onEffectsChange={(updated) => {
                currentEffects = updated;
              }}
              effectsOnly
              previewController={{ play, stop, error: "", playing: false }}
            />,
          );
        }}
        effectsOnly
        previewController={{ play, stop, error: "", playing: false }}
      />,
    );

    const rerenderWith = () =>
      utils.rerender(
        <ExtractionEditor
          pcm={pcm}
          start={3.0}
          end={3.3}
          onChange={jest.fn()}
          effects={currentEffects}
          onEffectsChange={(next) => {
            currentEffects = next;
            rerenderWith();
          }}
          effectsOnly
          previewController={{ play, stop, error: "", playing: false }}
        />,
      );
    rerenderWith();

    // Legacy trimSilence/fade/normalize toggles are removed; loop toggle remains
    expect(utils.queryByTestId("extraction-trimSilence")).toBeNull();
    expect(utils.queryByTestId("extraction-fade")).toBeNull();
    expect(utils.queryByTestId("extraction-normalize")).toBeNull();
    expect(utils.getByText("선택 구간 반복 재생")).toBeTruthy();

    // Collapse fine-edit -> processed waveform preview and effector rack appear
    fireEvent.click(utils.getByTestId("extraction-fine-edit-toggle"));
    expect(utils.getByTestId("extraction-processed-waveform")).toBeTruthy();
    expect(utils.getByTestId("extraction-effect-rack")).toBeTruthy();
    expect(utils.getByTestId("extraction-effect-empty")).toBeTruthy();

    // Add 3-Band EQ via + picker -> tab 0 and EQ controller render
    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    expect(utils.getByTestId("extraction-effect-picker")).toBeTruthy();
    fireEvent.click(utils.getByTestId("extraction-effect-pick-eq"));
    expect(utils.getByTestId("extraction-effect-tab-0")).toBeTruthy();
    expect(utils.getByTestId("effect-controller-eq")).toBeTruthy();

    // Adjust EQ low band
    fireEvent.click(utils.getByTestId("effect-eq-low-inc"));
    expect(currentEffects.chain?.[0].type).toBe("eq");
    if (currentEffects.chain?.[0].type === "eq") {
      expect(currentEffects.chain[0].lowDb).toBe(1);
    }

    // Add Compressor -> tab 1 and Compressor controller with GR meter render
    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    fireEvent.click(utils.getByTestId("extraction-effect-pick-compressor"));
    expect(utils.getByTestId("extraction-effect-tab-1")).toBeTruthy();
    expect(utils.getByTestId("effect-controller-compressor")).toBeTruthy();
    expect(utils.getByTestId("effect-gr-meter")).toBeTruthy();

    // Move Compressor earlier -> becomes index 0
    fireEvent.click(utils.getByTestId("extraction-effect-move-earlier"));
    expect(currentEffects.chain?.[0].type).toBe("compressor");

    // Bypass toggle and remove work cleanly
    fireEvent.click(utils.getByTestId("extraction-effect-bypass"));
    expect(currentEffects.chain?.[0].enabled).toBe(false);
    fireEvent.click(utils.getByTestId("extraction-effect-remove"));
    expect(currentEffects.chain).toHaveLength(1);
    expect(currentEffects.chain?.[0].type).toBe("eq");

    // Add Reverb -> processed waveform duration grows beyond 0.300s and gated toggle reveals gate cutoff control
    const beforeDur = parseFloat(utils.getByTestId("extraction-processed-duration").textContent || "0");
    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    fireEvent.click(utils.getByTestId("extraction-effect-pick-reverb"));
    expect(utils.getByTestId("effect-controller-reverb")).toBeTruthy();
    const afterDur = parseFloat(utils.getByTestId("extraction-processed-duration").textContent || "0");
    expect(afterDur).toBeGreaterThan(beforeDur);

    fireEvent.click(utils.getByTestId("effect-reverb-gated-toggle"));
    expect(utils.getByTestId("effect-rev-gate-value")).toBeTruthy();

    // Add Delay, Reverse, Pitch Shifter -> dedicated controllers render
    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    fireEvent.click(utils.getByTestId("extraction-effect-pick-delay"));
    expect(utils.getByTestId("effect-controller-delay")).toBeTruthy();

    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    fireEvent.click(utils.getByTestId("extraction-effect-pick-reverse"));
    expect(utils.getByTestId("effect-controller-reverse")).toBeTruthy();

    fireEvent.click(utils.getByTestId("extraction-effect-add"));
    fireEvent.click(utils.getByTestId("extraction-effect-pick-pitch"));
    expect(utils.getByTestId("effect-controller-pitch")).toBeTruthy();

    // Add all 7 modulation, filter, vintage & glitch controllers and verify dedicated UIs render
    for (const [type, extraTestId] of [
      ["modulation", "effect-mod-xypad"],
      ["autoFilter", "effect-af-xypad"],
      ["comb", "effect-comb-freq-value"],
      ["ringMod", "effect-ring-freq-value"],
      ["bitcrusher", "effect-bit-bits-value"],
      ["stutter", "effect-stut-rep-value"],
      ["tape", "effect-tape-wow-value"],
    ] as const) {
      fireEvent.click(utils.getByTestId("extraction-effect-add"));
      fireEvent.click(utils.getByTestId(`extraction-effect-pick-${type}`));
      expect(utils.getByTestId(`effect-controller-${type}`)).toBeTruthy();
      expect(utils.getByTestId(extraTestId)).toBeTruthy();
    }
  });
});
