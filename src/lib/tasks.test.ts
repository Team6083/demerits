import { describe, expect, it } from "vitest";

import { claimBlock, claimsCloseAt, DEFAULT_TASK_RULES, isLongUncleared, oldestUncovered, pointsForMissing, pointsToClear, rankClaims, reviewBy, taskPhase, timeLeft } from "./tasks";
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

describe("claimBlock", () => {
  const member = { active: true, general: 2, safety: 0 };
  const may = { member, phase: "claimable" as const, holding: null };

  it("lets a member with outstanding general points claim", () => {
    expect(claimBlock(may)).toBeNull();
  });

  it.each([
    ["no points", { member: { ...member, general: 0 } }, "no_points"],
    ["only safety points", { member: { ...member, general: 0, safety: 5 } }, "safety_only"],
    ["another task on hand", { holding: "other" as const }, "busy"],
    ["claimed it already", { holding: "this" as const }, "claimed"],
    ["claims have closed", { phase: "waiting" as const }, "closed"],
    ["left the team", { member: { ...member, active: false } }, "inactive"],
    ["no linked member", { member: null }, "not_linked"],
  ])("refuses with the reason: %s", (_, over, reason) => {
    expect(claimBlock({ ...may, ...over })).toBe(reason);
  });
});

describe("rankClaims", () => {
  const claim = (memberId: string, points: number, time: string, active = true) => ({ memberId, points, claimedAt: at(`2027-01-04T${time}`), active });
  const chosen = (claims: Parameters<typeof rankClaims>[0], slots: number) => rankClaims(claims, slots).filter((c) => c.selected).map((c) => c.memberId);

  it("puts the most outstanding points first", () => {
    expect(chosen([claim("a", 2, "10:01"), claim("b", 3, "10:30")], 1)).toEqual(["b"]);
  });

  it("breaks a tie by who claimed first", () => {
    expect(chosen([claim("a", 3, "10:05"), claim("b", 3, "10:04")], 1)).toEqual(["b"]);
  });

  it("passes over people who left or no longer owe points, and says why", () => {
    const ranked = rankClaims([claim("a", 0, "10:01"), claim("b", 9, "10:02", false), claim("c", 1, "10:03")], 2);
    expect(ranked.map((c) => [c.memberId, c.rank, c.selected, c.skipped])).toEqual([
      ["c", 1, true, null],
      ["b", null, false, "inactive"],
      ["a", null, false, "no_points"],
    ]);
  });
});

describe("pointsToClear", () => {
  it("never clears more than is outstanding", () => {
    expect(pointsToClear(3, 1)).toBe(1);
    expect(pointsToClear(2, 5)).toBe(2);
  });
});

describe("pointsForMissing", () => {
  it("adds nothing the first time in a season, and a point each time after", () => {
    expect([1, 2, 3].map((nth) => pointsForMissing(nth, DEFAULT_TASK_RULES))).toEqual([0, 1, 1]);
  });
});

describe("points left for too long", () => {
  const now = at("2027-02-10T12:00");
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const violations = [{ occurredAt: daysAgo(10), points: 1 }, { occurredAt: daysAgo(40), points: 1 }];
  const long = (penaltyPoints: number, from = violations) => isLongUncleared(oldestUncovered(from, penaltyPoints), now, "Asia/Taipei", DEFAULT_TASK_RULES);

  it("covers the oldest violation first", () => {
    expect(long(1)).toBe(false);
    expect(long(0)).toBe(true);
    expect(oldestUncovered(violations, 2)).toBeNull();
  });

  it("does not count a violation as covered until all its points are", () => {
    expect(long(1, [{ occurredAt: daysAgo(40), points: 2 }])).toBe(true);
  });

  it("starts after four weeks, not on the day itself", () => {
    expect(long(0, [{ occurredAt: daysAgo(28), points: 1 }])).toBe(false);
    expect(long(0, [{ occurredAt: daysAgo(29), points: 1 }])).toBe(true);
  });
});
