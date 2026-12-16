import { describe, expect, it } from "vitest";

import { parseSyncRules, planPlaces, readGroups, teamKeysFor } from "./team-sync-rules";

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

describe("teamKeysFor", () => {
  it("takes team keys from group path segments", () => {
    const keys = teamKeysFor(rules("/teams/*=$1, /clubs/*/members/*=$2"), {
      groups: ["/teams/frc", "/teams/ftc", "/teams/frc/build", "/clubs/a/members/vex", "/other"],
      roles: [],
    });
    expect([...keys!].sort()).toEqual(["frc", "ftc", "vex"]);
  });

  it("matches roles, client roles and wildcards within a role", () => {
    const keys = teamKeysFor(rules("officer=club, app:frc=frc, *-member=$1"), {
      groups: null,
      roles: ["officer", "app:frc", "other:frc", "ftc-member", "x:ftc-member"],
    });
    expect([...keys!].sort()).toEqual(["club", "frc", "ftc"]);
  });

  it("treats special characters in a match literally", () => {
    expect([...teamKeysFor(rules("/teams/a.b=t"), { groups: ["/teams/axb"], roles: [] })!]).toEqual([]);
  });

  it("refuses to decide without a groups claim when a rule reads groups", () => {
    expect(teamKeysFor(rules("/teams/*=$1"), { groups: null, roles: [] })).toBeNull();
    expect(teamKeysFor(rules("/teams/*=$1"), { groups: [], roles: [] })).toEqual(new Set());
  });
});

describe("readGroups", () => {
  it("reads a top-level or nested claim", () => {
    expect(readGroups({ groups: ["/a", 1] }, "groups")).toEqual(["/a"]);
    expect(readGroups({ ext: { groups: ["/b"] } }, "ext.groups")).toEqual(["/b"]);
    expect(readGroups({}, "groups")).toBeNull();
  });
});

describe("planPlaces", () => {
  const place = (teamId: string, flags: Partial<{ manual: boolean; synced: boolean; active: boolean }>) =>
    ({ id: `p-${teamId}`, teamId, manual: false, synced: false, active: true, ...flags });

  it("adds teams the person is not in yet", () => {
    expect(planPlaces([], new Set(["a"]))).toEqual({ create: ["a"], update: [], leave: [] });
  });

  it("marks a place an admin made as synced too, and leaves it to them when the group goes", () => {
    expect(planPlaces([place("a", { manual: true })], new Set(["a"])).update).toEqual([{ id: "p-a", data: { synced: true } }]);
    expect(planPlaces([place("a", { manual: true, synced: true })], new Set())).toEqual({
      create: [], update: [{ id: "p-a", data: { synced: false } }], leave: [],
    });
  });

  it("lets go of a place only the sync kept", () => {
    const synced = place("a", { synced: true });
    expect(planPlaces([synced], new Set()).leave).toEqual([synced]);
  });

  it("never touches places only an admin made", () => {
    expect(planPlaces([place("a", { manual: true, active: false })], new Set())).toEqual({ create: [], update: [], leave: [] });
  });

  it("brings back a place the sync had let go of, but not one an admin marked inactive", () => {
    expect(planPlaces([place("a", { active: false })], new Set(["a"])).update).toEqual([{ id: "p-a", data: { synced: true, active: true } }]);
    expect(planPlaces([place("a", { manual: true, synced: true, active: false })], new Set(["a"])).update).toEqual([]);
    expect(planPlaces([place("a", { synced: true, active: false })], new Set(["a"])).update).toEqual([]);
  });
});
