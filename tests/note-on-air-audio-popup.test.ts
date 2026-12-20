import {
  resolveNoteRecordingAudioPolicy,
  sanitizePracticeCameraSettings,
} from "@/lib/practice-camera-state";
import { DEFAULT_PRACTICE_CAMERA_SETTINGS } from "@/lib/practice-camera-types";

describe("Note mode ON AIR independent media & metronome settings", () => {
  it("defaults both media and metronome to enabled and preserves independent boolean flags", () => {
    expect(DEFAULT_PRACTICE_CAMERA_SETTINGS.noteRecordMediaEnabled).toBe(true);
    expect(DEFAULT_PRACTICE_CAMERA_SETTINGS.noteRecordMetronomeEnabled).toBe(true);

    expect(sanitizePracticeCameraSettings({})).toMatchObject({
      noteRecordMediaEnabled: true,
      noteRecordMetronomeEnabled: true,
    });

    expect(
      sanitizePracticeCameraSettings({
        noteRecordMediaEnabled: false,
        noteRecordMetronomeEnabled: true,
      }),
    ).toMatchObject({
      noteRecordMediaEnabled: false,
      noteRecordMetronomeEnabled: true,
    });

    expect(
      sanitizePracticeCameraSettings({
        noteRecordMediaEnabled: true,
        noteRecordMetronomeEnabled: false,
      }),
    ).toMatchObject({
      noteRecordMediaEnabled: true,
      noteRecordMetronomeEnabled: false,
    });

    expect(
      sanitizePracticeCameraSettings({
        noteRecordMediaEnabled: false,
        noteRecordMetronomeEnabled: false,
      }),
    ).toMatchObject({
      noteRecordMediaEnabled: false,
      noteRecordMetronomeEnabled: false,
    });
  });

  it("allows all four independent combinations during Note ON AIR and leaves normal playback unaffected", () => {
    // Outside ON AIR recording, normal Note playback always allows both media and metronome.
    expect(
      resolveNoteRecordingAudioPolicy(false, {
        noteRecordMediaEnabled: false,
        noteRecordMetronomeEnabled: false,
      }),
    ).toEqual({ allowMedia: true, allowMetronome: true });

    // During ON AIR recording, both can stay active simultaneously or be toggled independently.
    expect(
      resolveNoteRecordingAudioPolicy(true, {
        noteRecordMediaEnabled: true,
        noteRecordMetronomeEnabled: true,
      }),
    ).toEqual({ allowMedia: true, allowMetronome: true });

    expect(
      resolveNoteRecordingAudioPolicy(true, {
        noteRecordMediaEnabled: true,
        noteRecordMetronomeEnabled: false,
      }),
    ).toEqual({ allowMedia: true, allowMetronome: false });

    expect(
      resolveNoteRecordingAudioPolicy(true, {
        noteRecordMediaEnabled: false,
        noteRecordMetronomeEnabled: true,
      }),
    ).toEqual({ allowMedia: false, allowMetronome: true });

    expect(
      resolveNoteRecordingAudioPolicy(true, {
        noteRecordMediaEnabled: false,
        noteRecordMetronomeEnabled: false,
      }),
    ).toEqual({ allowMedia: false, allowMetronome: false });
  });
});
