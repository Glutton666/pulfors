import {
  SCHEDULED_PREPARE_LEAD_MS,
  getScheduledPreparationDelay,
} from "@/lib/scheduled-start";

describe("scheduled start preparation timing", () => {
  it("starts preparation a minute before the target, so slow media has time to load", () => {
    expect(getScheduledPreparationDelay(80_000)).toBe(20_000);
    expect(SCHEDULED_PREPARE_LEAD_MS).toBe(60_000);
  });

  it("starts preparation immediately when the target is closer than that", () => {
    expect(getScheduledPreparationDelay(5000)).toBe(0);
  });
});