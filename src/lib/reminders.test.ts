import { describe, expect, it } from "vitest";

import { daysBetween, DEFAULT_SETTINGS, needsReminder, nextThreshold, penaltyDue, pointLevel, workOrder } from "./reminders";

const TZ = "Asia/Taipei";
const settings = { warnPoints: 3, alertPoints: 5, dueSoonDays: 3 };

describe("pointLevel", () => {
  it("rises at each threshold", () => {
    expect(pointLevel(0, settings)).toBe("ok");
    expect(pointLevel(2, settings)).toBe("ok");
    expect(pointLevel(3, settings)).toBe("warn");
    expect(pointLevel(4, settings)).toBe("warn");
    expect(pointLevel(5, settings)).toBe("alert");
    expect(pointLevel(9, settings)).toBe("alert");
  });

  it("has defaults of 3 and 5 points", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ warnPoints: 3, alertPoints: 5 });
  });
});

describe("nextThreshold", () => {
  it("names the next threshold and the points left", () => {
    expect(nextThreshold(1, settings)).toEqual({ level: "warn", at: 3, remaining: 2 });
    expect(nextThreshold(3, settings)).toEqual({ level: "alert", at: 5, remaining: 2 });
    expect(nextThreshold(5, settings)).toBeNull();
  });
});

describe("daysBetween", () => {
  it("counts calendar days in the time zone, not 24-hour spans", () => {
    // 23:30 and 00:30 the next day in Taipei are one day apart.
    expect(daysBetween(new Date("2026-12-15T15:30:00Z"), new Date("2026-12-15T16:30:00Z"), TZ)).toBe(1);
    expect(daysBetween(new Date("2026-12-15T01:00:00Z"), new Date("2026-12-15T15:00:00Z"), TZ)).toBe(0);
    expect(daysBetween(new Date("2026-12-15T01:00:00Z"), new Date("2026-12-10T01:00:00Z"), TZ)).toBe(-5);
  });
});

describe("penaltyDue", () => {
  const now = new Date("2026-12-15T04:00:00Z"); // noon in Taipei
  const on = (iso: string, completed = false) => penaltyDue({ scheduledOn: new Date(iso), completed }, now, TZ, 3);

  it("tells overdue, today, soon and later apart", () => {
    expect(on("2026-12-14T08:00:00Z")).toEqual({ state: "overdue", days: -1 });
    expect(on("2026-12-14T17:00:00Z")).toEqual({ state: "today", days: 0 }); // 01:00 on the 15th in Taipei
    expect(on("2026-12-18T08:00:00Z")).toEqual({ state: "soon", days: 3 });
    expect(on("2026-12-19T08:00:00Z")).toEqual({ state: "later", days: 4 });
  });

  it("never reminds of a penalty marked done", () => {
    expect(on("2026-12-10T08:00:00Z", true).state).toBe("done");
    expect(needsReminder("done")).toBe(false);
    expect(needsReminder("overdue")).toBe(true);
    expect(needsReminder("later")).toBe(false);
  });
});

describe("workOrder", () => {
  const on = (date: string, completed = false) => ({ completed, scheduledOn: `${date}T00:00:00+08:00` });
  const sorted = (list: { name: string; p: { completed: boolean; scheduledOn: string }; due?: { state: "overdue" | "today" | "soon" | "later" | "done"; days: number } }[]) =>
    [...list].sort((a, b) => workOrder(a.p, a.due) - workOrder(b.p, b.due)).map((x) => x.name);

  it("puts overdue first, then today, coming up and later, then completed", () => {
    expect(sorted([
      { name: "done-old", p: on("2026-11-01", true), due: { state: "done", days: 0 } },
      { name: "later", p: on("2026-12-30"), due: { state: "later", days: 15 } },
      { name: "soon", p: on("2026-12-17"), due: { state: "soon", days: 2 } },
      { name: "done-new", p: on("2026-12-01", true), due: { state: "done", days: 0 } },
      { name: "overdue-recent", p: on("2026-12-12"), due: { state: "overdue", days: -3 } },
      { name: "today", p: on("2026-12-15"), due: { state: "today", days: 0 } },
      { name: "overdue-old", p: on("2026-11-29"), due: { state: "overdue", days: -16 } },
    ])).toEqual(["overdue-old", "overdue-recent", "today", "soon", "later", "done-new", "done-old"]);
  });

  it("treats an open penalty without due information as later", () => {
    expect(sorted([
      { name: "unknown", p: on("2026-12-20") },
      { name: "soon", p: on("2026-12-30"), due: { state: "soon", days: 1 } },
    ])).toEqual(["soon", "unknown"]);
  });
});
