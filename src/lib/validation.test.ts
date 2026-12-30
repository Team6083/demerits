import { describe, expect, it } from "vitest";

import { DEFAULT_TASK_RULES } from "./tasks";
import {
  MEMBERS_PER_BATCH, parseChoiceInput, parseMemberInput, parseNewViolationsInput, parsePenaltyInput,
  parseReasonInput, parseReportInput, parseSeasonInput, parseSettingsInput, parseTaskInput, parseTaskTextInput, parseViolationInput,
} from "./validation";

const ID = "64b7f0c2a1b2c3d4e5f60718";
const TZ = "Asia/Taipei";

describe("parseMemberInput", () => {
  it("accepts a minimal member and defaults to active", () => {
    expect(parseMemberInput({ name: "Alex" })).toEqual({
      ok: true,
      value: { name: "Alex", position: null, group: null, teams: [], note: null, active: true, email: null },
    });
  });

  it("reads teams from a list or from text separated by commas", () => {
    const teams = (value: unknown) => {
      const result = parseMemberInput({ name: "Alex", teams: value });
      return result.ok ? result.value.teams : result.fields;
    };
    expect(teams("FTC, FRC 6083、FRC 6083 ,")).toEqual(["FRC 6083", "FTC"]);
    expect(teams(["FRC 6083", " "])).toEqual(["FRC 6083"]);
    expect(teams([1])).toEqual([{ field: "teams", code: "invalid" }]);
    expect(teams("x".repeat(51))).toEqual([{ field: "teams", code: "too_long" }]);
  });

  it("keeps an email in lower case and refuses one that is not an address", () => {
    expect(parseMemberInput({ name: "Alex", email: "Alex@Example.TEST" }))
      .toMatchObject({ ok: true, value: { email: "alex@example.test" } });
    expect(parseMemberInput({ name: "Alex", email: "alex" })).toEqual({ ok: false, fields: [{ field: "email", code: "invalid" }] });
    expect(parseMemberInput({ name: "Alex", email: " a@b.test" })).toEqual({ ok: false, fields: [{ field: "email", code: "surrounding_whitespace" }] });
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

describe("point category", () => {
  it("must be general or safety", () => {
    const category = (value: unknown) => {
      const result = parseViolationInput({ occurredAt: "2026-09-02T17:07", memberId: ID, reason: "Late", points: 1, category: value }, TZ);
      return result.ok ? result.value.category : result.fields;
    };
    expect(category("safety")).toBe("safety");
    expect(category(undefined)).toEqual([{ field: "category", code: "required" }]);
    expect(category("other")).toEqual([{ field: "category", code: "invalid" }]);
  });
});

describe("parseViolationInput", () => {
  it("reads the time in the team's zone", () => {
    const result = parseViolationInput({ occurredAt: "2026-09-02T17:07", memberId: ID, reason: "Late", points: "2", category: "general" }, TZ);
    expect(result).toEqual({
      ok: true,
      value: { occurredAt: new Date("2026-09-02T09:07:00Z"), memberId: ID, reason: "Late", points: 2, category: "general", note: null },
    });
  });

  it.each([[0, "out_of_range"], [101, "out_of_range"], [1.5, "invalid"], ["abc", "invalid"], ["", "required"]])(
    "rejects %j points",
    (points, code) => {
      const result = parseViolationInput({ occurredAt: "2026-09-02", memberId: ID, reason: "Late", points, category: "general" }, TZ);
      expect(!result.ok && result.fields).toEqual([{ field: "points", code }]);
    },
  );

  it("rejects malformed ids and dates", () => {
    const result = parseViolationInput({ occurredAt: "2026-02-30", memberId: "nope", reason: "Late", points: 1, category: "general" }, TZ);
    expect(!result.ok && result.fields).toEqual([
      { field: "occurredAt", code: "invalid" },
      { field: "memberId", code: "invalid" },
    ]);
  });
});

describe("parsePenaltyInput", () => {
  it("allows no supervisor and reads completed as a boolean", () => {
    const result = parsePenaltyInput({ scheduledOn: "2026-11-05", memberId: ID, task: "Sweep", points: 1, category: "general", completed: true }, TZ);
    expect(result).toMatchObject({ ok: true, value: { supervisorId: null, completed: true } });
  });

  it("rejects a non-boolean completed", () => {
    const result = parsePenaltyInput({ scheduledOn: "2026-11-05", memberId: ID, task: "Sweep", points: 1, category: "general", completed: "yes" }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "completed", code: "invalid" }]);
  });
});

describe("parseChoiceInput", () => {
  it("accepts known kinds only", () => {
    expect(parseChoiceInput({ kind: "penalty_task", label: "Sweep" })).toEqual({ ok: true, value: { kind: "penalty_task", label: "Sweep" } });
    expect(parseChoiceInput({ kind: "other", label: "Sweep" })).toEqual({ ok: false, fields: [{ field: "kind", code: "invalid" }] });
  });
});

describe("parseNewViolationsInput", () => {
  const id = (n: number) => n.toString(16).padStart(24, "0");
  const base = { occurredAt: "2026-11-29T19:00", reason: "Late", points: "1", category: "general" };

  it("accepts several members at once", () => {
    const result = parseNewViolationsInput({ ...base, memberIds: [id(1), id(2), id(3)] }, TZ);
    expect(result.ok && result.value.memberIds).toEqual([id(1), id(2), id(3)]);
  });

  it("needs at least one member", () => {
    for (const memberIds of [undefined, []]) {
      const result = parseNewViolationsInput({ ...base, memberIds }, TZ);
      expect(!result.ok && result.fields).toEqual([{ field: "memberIds", code: "required" }]);
    }
  });

  it("rejects a bad id, a repeated member and too many members", () => {
    const cases: [unknown, string][] = [
      [[id(1), "nope"], "invalid"],
      [id(1), "invalid"],
      [[id(1), id(1)], "duplicate"],
      [Array.from({ length: MEMBERS_PER_BATCH + 1 }, (_, i) => id(i + 1)), "too_many"],
    ];
    for (const [memberIds, code] of cases) {
      const result = parseNewViolationsInput({ ...base, memberIds }, TZ);
      expect(!result.ok && result.fields).toEqual([{ field: "memberIds", code }]);
    }
  });

  it("does not take a single memberId", () => {
    const result = parseNewViolationsInput({ ...base, memberIds: [id(1)], memberId: id(1) }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "memberId", code: "unknown_field" }]);
  });
});

describe("parseSeasonInput", () => {
  it("reads the start day as midnight in the team's time zone", () => {
    const result = parseSeasonInput({ name: "2028", startsOn: "2027-08-01" }, TZ);
    expect(result.ok && result.value.startsOn.toISOString()).toBe("2027-07-31T16:00:00.000Z");
  });

  it("wants a plain day, not a time", () => {
    const result = parseSeasonInput({ name: "2028", startsOn: "2027-08-01T10:00" }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "startsOn", code: "invalid" }]);
  });

  it("requires both fields", () => {
    const result = parseSeasonInput({}, TZ);
    expect(!result.ok && result.fields.map((f) => f.field)).toEqual(["name", "startsOn"]);
  });
});

describe("parseSettingsInput", () => {
  it("accepts thresholds with the alert above the warning", () => {
    expect(parseSettingsInput({ ...DEFAULT_TASK_RULES, warnPoints: "3", alertPoints: "5", dueSoonDays: "0" }))
      .toEqual({ ok: true, value: { ...DEFAULT_TASK_RULES, warnPoints: 3, alertPoints: 5, dueSoonDays: 0 } });
  });

  it("refuses an alert threshold at or below the warning one", () => {
    expect(parseSettingsInput({ ...DEFAULT_TASK_RULES, warnPoints: 5, alertPoints: 5, dueSoonDays: 3 }))
      .toEqual({ ok: false, fields: [{ field: "alertPoints", code: "out_of_range" }] });
  });

  it("checks each number's range", () => {
    const result = parseSettingsInput({ ...DEFAULT_TASK_RULES, warnPoints: 0, alertPoints: 5, dueSoonDays: 31, claimHours: 0 });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.fields).toEqual([
      { field: "warnPoints", code: "out_of_range" },
      { field: "dueSoonDays", code: "out_of_range" },
      { field: "claimHours", code: "out_of_range" },
    ]);
  });
});

describe("parseReportInput", () => {
  const base = { title: "Sort the screws", desiredBy: "2027-01-06" };

  it("reads the day in the team's time zone", () => {
    expect(parseReportInput(base, TZ)).toEqual({
      ok: true,
      value: { title: "Sort the screws", description: null, photoUrl: null, desiredBy: new Date("2027-01-05T16:00:00Z") },
    });
  });

  it.each(["http://example.test/a", "javascript:alert(1)", "example.test/a", "https://user:secret@example.test/a"])("refuses %s as a photo link", (photoUrl) => {
    const result = parseReportInput({ ...base, photoUrl }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "photoUrl", code: "invalid_link" }]);
  });

  it("does not accept who reported it from the form", () => {
    const result = parseReportInput({ ...base, reporterMemberId: ID }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "reporterMemberId", code: "unknown_field" }]);
  });
});

describe("parseTaskInput", () => {
  const base = { title: "Sweep", standard: "No dust left", points: "2", slots: "3", dueAt: "2027-01-07T10:00" };

  it("accepts a task", () => {
    expect(parseTaskInput(base, TZ)).toEqual({
      ok: true,
      value: { title: "Sweep", description: null, standard: "No dust left", points: 2, slots: 3, dueAt: new Date("2027-01-07T02:00:00Z") },
    });
  });

  it("needs a standard, and takes 1 to 20 people", () => {
    const result = parseTaskInput({ ...base, standard: "", slots: 21 }, TZ);
    expect(!result.ok && result.fields).toEqual([{ field: "standard", code: "required" }, { field: "slots", code: "out_of_range" }]);
  });

  it("only takes the wording once published", () => {
    expect(parseTaskTextInput({ standard: "Tidy" })).toEqual({ ok: true, value: { description: null, standard: "Tidy" } });
    expect(parseTaskTextInput({ standard: "Tidy", points: 3 }).ok).toBe(false);
  });
});

describe("parseReasonInput", () => {
  it("needs a reason", () => {
    expect(parseReasonInput({ reason: "" })).toEqual({ ok: false, fields: [{ field: "reason", code: "required" }] });
  });
});
