/** @jest-environment jsdom */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useExtractionInput } from "../hooks/useExtractionInput";
import { useExtractionPreview } from "../hooks/useExtractionPreview";
import * as Audio from "expo-audio";
import * as Picker from "expo-document-picker";
import { ensurePermission } from "../lib/permissions";
import { acquireAudioSession, releaseAudioSession } from "../lib/audio-session";
import { loadAssetPCM, releaseRenderedWav, saveRenderedWav } from "../lib/audio-renderer";
import { startNotePreview } from "../lib/note-preview-playback";

jest.mock("../contexts/LanguageContext", () => ({ useLanguage: () => ({ t: () => "copy" }) }));
jest.mock("../lib/permissions", () => ({ ensurePermission: jest.fn(async () => true) }));
jest.mock("../lib/audio-session", () => ({
  acquireAudioSession: jest.fn(async () => {}), releaseAudioSession: jest.fn(async () => {}),
}));
jest.mock("../lib/audio-renderer", () => ({
  loadAssetPCM: jest.fn(), saveRenderedWav: jest.fn(), releaseRenderedWav: jest.fn(),
}));
jest.mock("../lib/note-preview-playback", () => ({ startNotePreview: jest.fn(async () => true) }));
jest.mock("expo-document-picker", () => ({ __esModule: true, getDocumentAsync: jest.fn() }));
jest.mock("expo-audio", () => {
  const recorder = { prepareToRecordAsync: jest.fn(async () => {}), record: jest.fn(), stop: jest.fn(async () => {}), uri: "file:///cache/record.m4a" };
  const player = { pause: jest.fn(), loop: false };
  return {
    RecordingPresets: { HIGH_QUALITY: {} }, useAudioRecorder: () => recorder, useAudioPlayer: () => player,
    createAudioPlayer: jest.fn(() => ({ isLoaded: true, duration: 1, remove: jest.fn() })),
  };
});
beforeEach(() => {
  jest.clearAllMocks();
  (ensurePermission as jest.Mock).mockResolvedValue(true);
  (loadAssetPCM as jest.Mock).mockResolvedValue(new Float32Array(44100));
  (Picker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///input.wav", size: 1000, name: "input.wav" }] });
  (Audio.createAudioPlayer as jest.Mock).mockImplementation(() => ({ isLoaded: true, duration: 1, remove: jest.fn() }));
});
test("cancelled decode cannot install audio or publish an error afterwards", async () => {
  let finish!: (pcm: Float32Array) => void;
  (loadAssetPCM as jest.Mock).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const adopt = jest.fn();
  const hook = renderHook(() => useExtractionInput(adopt));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.pick(); });
  await waitFor(() => expect(loadAssetPCM).toHaveBeenCalled());
  act(() => hook.result.current.cancel());
  await act(async () => { finish(new Float32Array(44100)); await pending; });
  expect(adopt).not.toHaveBeenCalled();
  expect(hook.result.current.busy).toBe(false);
  expect(hook.result.current.error).toBe("");
});
test("denied microphone permission never acquires a recording session", async () => {
  (ensurePermission as jest.Mock).mockResolvedValue(false);
  const hook = renderHook(() => useExtractionInput(jest.fn()));
  await act(async () => hook.result.current.record());
  expect(acquireAudioSession).not.toHaveBeenCalled();
  expect(hook.result.current.error).toBe("micDenied");
});
test("rejects overly long compressed files before allocating decoded PCM", async () => {
  const remove = jest.fn();
  (Audio.createAudioPlayer as jest.Mock).mockReturnValue({ isLoaded: true, duration: 10000, remove });
  const hook = renderHook(() => useExtractionInput(jest.fn()));
  await act(async () => hook.result.current.pick());
  expect(loadAssetPCM).not.toHaveBeenCalled();
  expect(hook.result.current.error).toBe("inputLimit");
  expect(remove).toHaveBeenCalledTimes(1);
});
test("closing while microphone prepares prevents recording and releases the session", async () => {
  const recorder = Audio.useAudioRecorder(Audio.RecordingPresets.HIGH_QUALITY);
  let ready!: () => void;
  (recorder.prepareToRecordAsync as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => { ready = resolve; }));
  const hook = renderHook(() => useExtractionInput(jest.fn()));
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.record(); });
  await waitFor(() => expect(recorder.prepareToRecordAsync).toHaveBeenCalled());
  hook.unmount();
  await act(async () => { ready(); await pending; });
  expect(recorder.record).not.toHaveBeenCalled();
  expect(releaseAudioSession).toHaveBeenCalledTimes(1);
});
test("unmounting an active recording stops it and releases its audio ownership", async () => {
  const recorder = Audio.useAudioRecorder(Audio.RecordingPresets.HIGH_QUALITY);
  const hook = renderHook(() => useExtractionInput(jest.fn()));
  await act(async () => hook.result.current.record());
  expect(hook.result.current.recording).toBe(true);
  hook.unmount();
  await waitFor(() => expect(releaseAudioSession).toHaveBeenCalled());
  expect(recorder.stop).toHaveBeenCalledTimes(1);
});
test("late preview renders are disposed after stop, never started", async () => {
  let finish!: (uri: string) => void;
  (saveRenderedWav as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const hook = renderHook(() => useExtractionPreview());
  let pending!: Promise<void>;
  act(() => { pending = hook.result.current.play(new Float32Array(1000)); });
  act(() => hook.result.current.stop());
  await act(async () => { finish("blob:late-render"); await pending; });
  expect(startNotePreview).not.toHaveBeenCalled();
  expect(releaseRenderedWav).toHaveBeenCalledWith("blob:late-render");
});
