import { describe, expect, it } from "vitest";

import { parseSyncRules, planMember, readGroups, teamsFor } from "./team-sync-rules";

const rules = (value: string) => {
  const parsed = parseSyncRules(value);
  expect(parsed.errors).toEqual([]);
  return parsed.rules;
};

describe("parseSyncRules", () => {
  it("reads group and role rules", () => {
    expect(rules("/teams/*=$1, frc-member=frc").map(({ source, match, team }) => ({ source, match, team }))).toEqual([
      { source: "group", match: "/teams/*", team: "$1" },
      { source: "role", match: "frc-member", team: "frc" },
    ]);
  });

  it("is empty when unset", () => {
    expect(parseSyncRules(undefined)).toEqual({ rules: [], errors: [] });
    expect(parseSyncRules(" ")).toEqual({ rules: [], errors: [] });
  });

  it("lists every bad entry", () => {
    expect(parseSyncRules("nothing, =frc, /teams/*=, /teams/x=$1").errors).toHaveLength(4);
  });
});

describe("teamsFor", () => {
  it("takes team keys from group path segments", () => {
    const keys = teamsFor(rules("/teams/*=$1, /clubs/*/members/*=$2"), {
      groups: ["/teams/frc", "/teams/ftc", "/teams/frc/build", "/clubs/a/members/vex", "/other"],
      roles: [],
    });
    expect([...keys!].sort()).toEqual(["frc", "ftc", "vex"]);
  });

  it("matches roles, client roles and wildcards within a role", () => {
    const keys = teamsFor(rules("officer=club, app:frc=frc, *-member=$1"), {
      groups: null,
      roles: ["officer", "app:frc", "other:frc", "ftc-member", "x:ftc-member"],
    });
    expect([...keys!].sort()).toEqual(["club", "frc", "ftc"]);
  });

  it("treats special characters in a match literally", () => {
    expect([...teamsFor(rules("/teams/a.b=t"), { groups: ["/teams/axb"], roles: [] })!]).toEqual([]);
  });

  it("refuses to decide without a groups claim when a rule reads groups", () => {
    expect(teamsFor(rules("/teams/*=$1"), { groups: null, roles: [] })).toBeNull();
    expect(teamsFor(rules("/teams/*=$1"), { groups: [], roles: [] })).toEqual(new Set());
  });
});

describe("readGroups", () => {
  it("reads a top-level or nested claim", () => {
    expect(readGroups({ groups: ["/a", 1] }, "groups")).toEqual(["/a"]);
    expect(readGroups({ ext: { groups: ["/b"] } }, "ext.groups")).toEqual(["/b"]);
    expect(readGroups({}, "groups")).toBeNull();
  });
});

describe("planMember", () => {
  const member = (teams: string[], active: boolean, synced: boolean) => ({ teams, active, synced });

  it("adds a manual member to their Keycloak teams", () => {
    expect(planMember(member([], true, false), new Set(["FRC", "FTC"]))).toEqual({ teams: ["FRC", "FTC"].sort(), synced: true });
  });

  it("brings back someone who left and joins again", () => {
    expect(planMember(member([], false, false), new Set(["FRC"]))).toEqual({ teams: ["FRC"], synced: true, active: true });
  });

  it("keeps someone an admin marked inactive while still in a team", () => {
    expect(planMember(member(["FRC"], false, true), new Set(["FRC"]))).toEqual({});
  });

  it("follows a move between teams", () => {
    expect(planMember(member(["FRC"], true, true), new Set(["FTC"]))).toEqual({ teams: ["FTC"] });
  });

  it("makes someone who left every team inactive, and leaves people never in one alone", () => {
    expect(planMember(member(["FRC"], true, true), new Set())).toEqual({ teams: [], synced: false, active: false });
    expect(planMember(member(["Mentors"], true, false), new Set())).toEqual({});
  });
});
