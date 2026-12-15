import { describe, expect, it } from "vitest";

import { parseWorkbook, wallClock } from "./xlsx-parse";

const TZ = "Asia/Taipei";
// Spreadsheet readers return zone-less dates as if they were UTC.
const sheetDate = (local: string) => new Date(`${local}Z`);

const sheets = () => ({
  summary: [
    ["Role/Group", "Name", "Owed", "Scheduled", "Done", "Note"],
    ["Captain/Programming", "Alex", 1, 0, 2, null],
    ["Mechanical", "Blair", 0, 0, 0, "transfer student"],
    [null, null, null, null, null, null],
  ],
  violations: [
    ["No.", "Date", "Member", "Reason", "Points", "Note"],
    [1, sheetDate("2026-09-02T17:07:25"), "Alex", "Missed sign-out", 1, null],
    [2, sheetDate("2026-09-09T17:15:15"), "Blair", "Late", 2, "bus"],
    [3, null, null, null, null, null],
  ],
  penalties: [
    ["No.", "Date", "Member", "Supervisor", "Task", "Points", "Done", "Note"],
    [1, sheetDate("2026-11-05T00:00:00"), "Alex", "Blair", "Sweep", 1, true, null],
    [2, null, null, null, null, null, false, null],
  ],
  choices: [
    ["Reason", "Task"],
    ["Missed sign-out", "Sweep"],
    ["Late", null],
  ],
});

describe("wallClock", () => {
  it("reads a sheet date as wall-clock time in the team's zone", () => {
    expect(wallClock(sheetDate("2026-09-02T17:07:25"), TZ)?.toISOString()).toBe("2026-09-02T09:07:25.000Z");
  });

  it("reads text dates too", () => {
    expect(wallClock("2026/11/05", TZ)?.toISOString()).toBe("2026-11-04T16:00:00.000Z");
  });
});

describe("parseWorkbook", () => {
  it("reads members, records and choices and skips empty numbered rows", () => {
    const parsed = parseWorkbook(sheets(), TZ);
    expect(parsed.errors).toEqual([]);
    expect(parsed.members).toEqual([
      { name: "Alex", position: "Captain", group: "Programming", note: null },
      { name: "Blair", position: null, group: "Mechanical", note: "transfer student" },
    ]);
    expect(parsed.violations).toHaveLength(2);
    expect(parsed.violations[1]).toMatchObject({ number: 2, member: "Blair", reason: "Late", points: 2, note: "bus" });
    expect(parsed.penalties).toEqual([{
      number: 1,
      scheduledOn: new Date("2026-11-04T16:00:00.000Z"),
      member: "Alex",
      supervisor: "Blair",
      task: "Sweep",
      points: 1,
      completed: true,
      note: null,
    }]);
    expect(parsed.reasons).toEqual(["Missed sign-out", "Late"]);
    expect(parsed.tasks).toEqual(["Sweep"]);
  });

  it("adds values used in records but missing from the choices sheet", () => {
    const input = sheets();
    input.violations[1][3] = "Unlisted reason";
    const parsed = parseWorkbook(input, TZ);
    expect(parsed.reasons).toContain("Unlisted reason");
    expect(parsed.notes).toHaveLength(1);
  });

  it("reports half-filled rows, unknown names and duplicates with their row numbers", () => {
    const input = sheets();
    input.violations[3] = [3, sheetDate("2026-09-10T10:00:00"), "Casey", null, 1.5, null];
    input.violations.push([2, sheetDate("2026-09-11T10:00:00"), "Alex", "Late", 1, null]);
    input.summary.push(["Electrical", "Alex", 0, 0, 0, null]);
    const parsed = parseWorkbook(input, TZ);
    expect(parsed.errors).toEqual([
      "summary row 5: Alex is listed twice",
      'violations row 4: missing or invalid member "Casey" (not in the summary sheet), reason, points (a whole number from 1 to 100)',
      "violation number 2 is used twice",
    ]);
  });
});
