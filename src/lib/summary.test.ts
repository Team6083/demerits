import { describe, expect, it } from "vitest";

import { owedPoints, pointsOf, summarize, totalsOf } from "./summary";

const members = [
  { id: "a", name: "Alex", position: "Captain", group: "Programming", teams: ["FRC"], active: true },
  { id: "b", name: "Blair", position: null, group: "Mechanical", teams: [], active: true },
  { id: "c", name: "Casey", position: null, group: "Electrical", teams: ["FRC", "FTC"], active: false },
];

describe("summarize", () => {
  it("subtracts scheduled and completed penalties from violation points", () => {
    const rows = summarize(
      members,
      [{ memberId: "a", points: 1, category: "general" }, { memberId: "a", points: 2, category: "general" }, { memberId: "b", points: 1, category: "general" }],
      [{ memberId: "a", points: 1, category: "general", completed: true }, { memberId: "a", points: 1, category: "general", completed: false }],
    );

    expect(rows.find((r) => r.id === "a")).toMatchObject({
      violationPoints: 3,
      violationCount: 2,
      scheduledPoints: 1,
      completedPoints: 1,
      outstandingPoints: 1,
      unclearedPoints: 2,
    });
    expect(rows.find((r) => r.id === "b")).toMatchObject({ violationPoints: 1, outstandingPoints: 1 });
    expect(rows.find((r) => r.id === "c")).toMatchObject({ violationPoints: 0, outstandingPoints: 0 });
  });

  it("counts general and safety points apart, adding up to the total", () => {
    const [row] = summarize([members[0]], [
      { memberId: "a", points: 3, category: "general" },
      { memberId: "a", points: 5, category: "safety" },
    ], [
      { memberId: "a", points: 1, category: "general", completed: false },
      { memberId: "a", points: 5, category: "safety", completed: true },
    ]);
    expect(row).toMatchObject({ violationPoints: 8, scheduledPoints: 1, completedPoints: 5, outstandingPoints: 2, unclearedPoints: 3 });
    expect(row.general).toMatchObject({ violationPoints: 3, outstandingPoints: 2, unclearedPoints: 3 });
    expect(row.safety).toMatchObject({ violationPoints: 5, outstandingPoints: 0, unclearedPoints: 0 });
  });

  it("goes negative when more penalties were set than points were owed", () => {
    const [row] = summarize([members[0]], [], [{ memberId: "a", points: 2, category: "general", completed: true }]);
    expect(row.outstandingPoints).toBe(-2);
  });

  it("does not let one category's extra penalties hide what is owed in the other", () => {
    const [row] = summarize([members[0]], [{ memberId: members[0].id, points: 3, category: "safety" }], [{ memberId: members[0].id, points: 3, category: "general", completed: false }]);
    expect(row.outstandingPoints).toBe(0);
    expect(owedPoints(row)).toBe(3);
  });

  it("ignores records of members it was not given", () => {
    const rows = summarize([members[0]], [{ memberId: "zzz", points: 5, category: "general" }], [{ memberId: "zzz", points: 1, category: "general", completed: false }]);
    expect(rows[0].violationPoints).toBe(0);
  });
});

describe("totalsOf", () => {
  it("adds every column", () => {
    const rows = summarize(members, [{ memberId: "a", points: 2, category: "general" }, { memberId: "b", points: 1, category: "general" }], [
      { memberId: "a", points: 1, category: "general", completed: true },
    ]);
    expect(totalsOf(rows)).toEqual({
      violationPoints: 3,
      violationCount: 2,
      scheduledPoints: 0,
      completedPoints: 1,
      outstandingPoints: 2,
      unclearedPoints: 2,
    });
  });
});

describe("pointsOf", () => {
  it("gives one member's points by category", () => {
    const points = pointsOf([{ points: 2, category: "general" }], [{ points: 1, category: "general", completed: false }]);
    expect(points.general.outstandingPoints).toBe(1);
    expect(points.safety.outstandingPoints).toBe(0);
  });
});
