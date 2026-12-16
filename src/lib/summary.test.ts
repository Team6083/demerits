import { describe, expect, it } from "vitest";

import { summarize, totalsOf } from "./summary";

const members = [
  { id: "a", name: "Alex", position: "Captain", group: "Programming", active: true },
  { id: "b", name: "Blair", position: null, group: "Mechanical", active: true },
  { id: "c", name: "Casey", position: null, group: "Electrical", active: false },
];

describe("summarize", () => {
  it("subtracts scheduled and completed penalties from violation points", () => {
    const rows = summarize(
      members,
      [{ memberId: "a", points: 1 }, { memberId: "a", points: 2 }, { memberId: "b", points: 1 }],
      [{ memberId: "a", points: 1, completed: true }, { memberId: "a", points: 1, completed: false }],
    );

    expect(rows.find((r) => r.id === "a")).toMatchObject({
      violationPoints: 3,
      violationCount: 2,
      scheduledPoints: 1,
      completedPoints: 1,
      outstandingPoints: 1,
    });
    expect(rows.find((r) => r.id === "b")).toMatchObject({ violationPoints: 1, outstandingPoints: 1 });
    expect(rows.find((r) => r.id === "c")).toMatchObject({ violationPoints: 0, outstandingPoints: 0 });
  });

  it("counts each team's records on the member's row for that team", () => {
    const rows = summarize(
      [{ ...members[0], teamId: "t1" }, { ...members[0], teamId: "t2" }],
      [{ memberId: "a", teamId: "t1", points: 2 }, { memberId: "a", teamId: "t2", points: 5 }],
      [{ memberId: "a", teamId: "t2", points: 1, completed: false }],
    );
    expect(rows.find((r) => r.teamId === "t1")).toMatchObject({ violationPoints: 2, outstandingPoints: 2 });
    expect(rows.find((r) => r.teamId === "t2")).toMatchObject({ violationPoints: 5, scheduledPoints: 1, outstandingPoints: 4 });
  });

  it("goes negative when more penalties were set than points were owed", () => {
    const [row] = summarize([members[0]], [], [{ memberId: "a", points: 2, completed: true }]);
    expect(row.outstandingPoints).toBe(-2);
  });

  it("ignores records of members it was not given", () => {
    const rows = summarize([members[0]], [{ memberId: "zzz", points: 5 }], [{ memberId: "zzz", points: 1, completed: false }]);
    expect(rows[0].violationPoints).toBe(0);
  });
});

describe("totalsOf", () => {
  it("adds every column", () => {
    const rows = summarize(members, [{ memberId: "a", points: 2 }, { memberId: "b", points: 1 }], [
      { memberId: "a", points: 1, completed: true },
    ]);
    expect(totalsOf(rows)).toEqual({
      violationPoints: 3,
      violationCount: 2,
      scheduledPoints: 0,
      completedPoints: 1,
      outstandingPoints: 2,
    });
  });
});
