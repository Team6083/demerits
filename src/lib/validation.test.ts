import { describe, expect, it } from "vitest";

import { parseChoiceInput, parseMemberInput, parsePenaltyInput, parseViolationInput } from "./validation";

const ID = "64b7f0c2a1b2c3d4e5f60718";
const TZ = "Asia/Taipei";

describe("parseMemberInput", () => {
  it("accepts a minimal member and defaults to active", () => {
    expect(parseMemberInput({ name: "Alex" })).toEqual({
      ok: true,
      value: { name: "Alex", position: null, group: null, note: null, active: true },
    });
  });

  it("rejects surrounding whitespace instead of trimming", () => {
    expect(parseMemberInput({ name: " Alex" })).toEqual({ ok: false, fields: [{ field: "name", code: "surrounding_whitespace" }] });
  });

  it("reports every problem at once, unknown fields included", () => {
    const result = parseMemberInput({ name: "", group: "x".repeat(51), role: "admin" });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.fields).toEqual(expect.arrayContaining([
      { field: "role", code: "unknown_field" },
      { field: "name", code: "required" },
      { field: "group", code: "too_long" },
    ]));
  });
});

describe("parseViolationInput", () => {
  it("reads the time in the team's zone", () => {
    const result = parseViolationInput({ occurredAt: "2026-09-02T17:07", memberId: ID, reason: "Late", points: "2" }, TZ);
    expect(result).toEqual({
      ok: true,
      value: { occurredAt: new Date("2026-09-02T09:07:00Z"), memberId: ID, reason: "Late", points: 2, note: null },
    });
  });

  it.each([[0, "out_of_range"], [101, "out_of_range"], [1.5, "invalid"], ["abc", "invalid"], ["", "required"]])(
    "rejects %j points",
    (points, code) => {
      const result = parseViolationInput({ occurredAt: "2026-09-02", memberId: ID, reason: "Late", points }, TZ);
      expect(!result.ok && result.fields).toEqual([{ field: "points", code }]);
    },
  );

  it("rejects malformed ids and dates", () => {
    const result = parseViolationInput({ occurredAt: "2026-02-30", memberId: "nope", reason: "Late", points: 1 }, TZ);
    expect(!result.ok && result.fields).toEqual([
      { field: "occurredAt", code: "invalid" },
      { field: "memberId", code: "invalid" },
    ]);
  });
});

describe("parsePenaltyInput", () => {
  it("allows no supervisor and reads completed as a boolean", () => {
    const result = parsePenaltyInput({ scheduledOn: "2026-11-05", memberId: ID, task: "Sweep", points: 1, completed: true }, TZ);
    expect(result).toMatchObject({ ok: true, value: { supervisorId: null, completed: true } });
  });

  it("rejects a non-boolean completed", () => {
    const result = parsePenaltyInput({ scheduledOn: "2026-11-05", memberId: ID, task: "Sweep", points: 1, completed: "yes" }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "completed", code: "invalid" }]);
  });
});

describe("parseChoiceInput", () => {
  it("accepts known kinds only", () => {
    expect(parseChoiceInput({ kind: "penalty_task", label: "Sweep" })).toEqual({ ok: true, value: { kind: "penalty_task", label: "Sweep" } });
    expect(parseChoiceInput({ kind: "other", label: "Sweep" })).toEqual({ ok: false, fields: [{ field: "kind", code: "invalid" }] });
  });
});
