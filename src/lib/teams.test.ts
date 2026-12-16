import { describe, expect, it } from "vitest";

import { counterId, ruleTeamIds, viewTeamIds } from "./teams";

describe("ruleTeamIds", () => {
  const teams = [
    { id: "club", parentTeamId: null },
    { id: "frc", parentTeamId: "club" },
    { id: "frc-build", parentTeamId: "frc" },
    { id: "other", parentTeamId: "club" },
  ];

  it("lists the team, then the teams above it", () => {
    expect(ruleTeamIds(teams, "frc-build")).toEqual(["frc-build", "frc", "club"]);
    expect(ruleTeamIds(teams, "club")).toEqual(["club"]);
  });

  it("stops at a missing parent or a cycle", () => {
    expect(ruleTeamIds([{ id: "a", parentTeamId: "gone" }], "a")).toEqual(["a"]);
    expect(ruleTeamIds([{ id: "a", parentTeamId: "b" }, { id: "b", parentTeamId: "a" }], "a")).toEqual(["a", "b"]);
  });
});

describe("viewTeamIds", () => {
  const teams = [
    { id: "club", parentTeamId: null },
    { id: "frc", parentTeamId: "club" },
    { id: "frc-build", parentTeamId: "frc" },
    { id: "other", parentTeamId: "club" },
  ];

  it("lists the team, then every team below it", () => {
    expect(viewTeamIds(teams, "club").sort()).toEqual(["club", "frc", "frc-build", "other"]);
    expect(viewTeamIds(teams, "club")[0]).toBe("club");
    expect(viewTeamIds(teams, "frc")).toEqual(["frc", "frc-build"]);
    expect(viewTeamIds(teams, "other")).toEqual(["other"]);
  });

  it("stops at a cycle", () => {
    expect(viewTeamIds([{ id: "a", parentTeamId: "b" }, { id: "b", parentTeamId: "a" }], "a")).toEqual(["a", "b"]);
  });
});

describe("counterId", () => {
  it("numbers each team's records apart", () => {
    expect(counterId("violation", "t1")).toBe("violation:t1");
    expect(counterId("penalty", "t1")).not.toBe(counterId("penalty", "t2"));
  });
});
