import { validateProfileBackupData } from "@/lib/backup/profile-validation";

// Regression: a user who switched the practice book to grid view stored the raw
// string "grid". Profile backup import then failed with "Please check the backup
// file" because the validator tried to JSON.parse it.
describe("profile backup validation of raw-string keys", () => {
  it.each(["grid", "list"])("accepts the practice book view mode %s", (mode) => {
    expect(() => validateProfileBackupData({
      metronome_settings: JSON.stringify({ bpm: 120 }),
      "@practice_book_view_mode": mode,
    })).not.toThrow();
  });

  it("still rejects malformed JSON in structured keys", () => {
    expect(() => validateProfileBackupData({ practice_book: "grid" })).toThrow();
  });
});
