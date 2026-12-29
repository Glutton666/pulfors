/** @jest-environment jsdom */
import { act, render } from "@testing-library/react";
import { BeatLandscapeCameraView } from "@/components/BeatLandscapeCameraView";

const mockResponders: any[] = [];

jest.mock("react-native", () => {
  const React = jest.requireActual("react");
  const box = ({ children }: any) => React.createElement("div", null, children);
  return {
    View: box, Text: box, Platform: { OS: "android" },
    StyleSheet: { create: (styles: any) => styles, absoluteFillObject: {} },
    PanResponder: { create: (config: any) => { mockResponders.push(config); return { panHandlers: {} }; } },
  };
});
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ t: (_: string, key: string) => key }) }));
jest.mock("@/lib/practice-camera-native", () => ({ NativeCameraPreviewView: () => null }));
jest.mock("@/components/PracticeCameraModals", () => ({ WebStreamVideo: () => null }));

it("ends the recording when the screen redraws during the 4 second hold", () => {
  jest.useFakeTimers();
  const onTap = jest.fn();
  const onFinish = jest.fn();
  const view = (elapsedSec: number) => (
    <BeatLandscapeCameraView
      {...({ stream: null, facing: "front", frameCount: 0, isMetronomePlaying: true } as any)}
      status="recording"
      elapsedSec={elapsedSec}
      onStartFromPreview={() => {}}
      onEnterReplay={() => {}}
      onTapPauseResume={() => onTap()}
      onFinishTimelapse={() => onFinish(elapsedSec)}
    />
  );
  const { rerender } = render(view(0));
  const responder = mockResponders[0];
  act(() => { responder.onPanResponderGrant(); responder.onPanResponderMove({}, { dx: 60, dy: 0 }); });
  for (let second = 1; second <= 4; second++) {
    act(() => { jest.advanceTimersByTime(1050); });
    rerender(view(second));
  }
  // A second responder would start again from zero distance.
  expect(mockResponders).toHaveLength(1);
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(onFinish).toHaveBeenCalledWith(3);
  expect(onTap).not.toHaveBeenCalled();
  jest.useRealTimers();
});
