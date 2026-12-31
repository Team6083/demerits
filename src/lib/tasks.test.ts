import { describe, expect, it } from "vitest";

import { claimsCloseAt, DEFAULT_TASK_RULES, reviewBy, taskPhase, timeLeft } from "./tasks";
import { parseLocalDateTime } from "./zoned-time";

const TZ = "Asia/Taipei";
const at = (local: string) => parseLocalDateTime(local, TZ)!;

describe("claimsCloseAt", () => {
  const published = at("2027-01-04T10:00");

  it("gives one hour when the task is due within 72 hours", () => {
    expect(claimsCloseAt(published, at("2027-01-07T10:00"), DEFAULT_TASK_RULES)).toEqual(at("2027-01-04T11:00"));
  });

  it("gives 24 hours when it is due any later", () => {
    expect(claimsCloseAt(published, at("2027-01-07T10:01"), DEFAULT_TASK_RULES)).toEqual(at("2027-01-05T10:00"));
  });

  it("follows the settings", () => {
    const rules = { ...DEFAULT_TASK_RULES, shortTaskDays: 1, claimHours: 12 };
    expect(claimsCloseAt(published, at("2027-01-07T10:00"), rules)).toEqual(at("2027-01-04T22:00"));
  });
});

describe("reviewBy", () => {
  it("is the same day when the report is wanted within two days", () => {
    expect(reviewBy(at("2027-01-04T09:00"), at("2027-01-06"), TZ, DEFAULT_TASK_RULES)).toEqual(at("2027-01-04T23:59"));
  });

  it("is 24 hours later otherwise", () => {
    expect(reviewBy(at("2027-01-04T09:00"), at("2027-01-07"), TZ, DEFAULT_TASK_RULES)).toEqual(at("2027-01-05T09:00"));
  });

  it("counts calendar days in the team's time zone", () => {
    // 00:30 on the 5th in Taipei is still the 4th in UTC.
    expect(reviewBy(at("2027-01-05T00:30"), at("2027-01-07"), TZ, DEFAULT_TASK_RULES)).toEqual(at("2027-01-05T23:59"));
  });

  it("takes the earlier of the two", () => {
    expect(reviewBy(at("2027-01-04T09:00"), at("2027-01-04"), TZ, { ...DEFAULT_TASK_RULES, reviewHours: 2 })).toEqual(at("2027-01-04T11:00"));
  });
});

describe("taskPhase", () => {
  const task = { status: "open" as const, claimsCloseAt: at("2027-01-04T11:00") };

  it("stops taking claims at the closing time", () => {
    expect(taskPhase(task, at("2027-01-04T10:59"))).toBe("claimable");
    expect(taskPhase(task, at("2027-01-04T11:00"))).toBe("waiting");
  });

  it("is the status once the task is no longer open", () => {
    expect(taskPhase({ ...task, status: "cancelled" }, at("2027-01-04T10:00"))).toBe("cancelled");
  });
});

describe("timeLeft", () => {
  it("rounds up to the minute, and is null once passed", () => {
    const now = at("2027-01-04T10:00");
    expect(timeLeft(at("2027-01-05T11:30"), now)).toEqual({ days: 1, hours: 1, minutes: 30 });
    expect(timeLeft(new Date(now.getTime() + 1), now)).toEqual({ days: 0, hours: 0, minutes: 1 });
    expect(timeLeft(now, now)).toBeNull();
  });
});
