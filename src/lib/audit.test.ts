import { describe, expect, it } from "vitest";

import { diffChanges } from "./audit";

const FIELDS = ["name", "points", "at", "note"] as const;

describe("diffChanges", () => {
  it("lists only changed fields", () => {
    expect(diffChanges({ name: "A", points: 1, note: null }, { name: "A", points: 2, note: null }, FIELDS)).toEqual([
      { field: "points", from: 1, to: 2 },
    ]);
  });

  it("records a create with from null", () => {
    expect(diffChanges(null, { name: "A", points: 1 }, ["name", "points"])).toEqual([
      { field: "name", from: null, to: "A" },
      { field: "points", from: null, to: 1 },
    ]);
  });

  it("records a delete with to null", () => {
    expect(diffChanges({ name: "A" }, null, ["name"])).toEqual([{ field: "name", from: "A", to: null }]);
  });

  it("compares dates by instant and treats undefined as null", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    expect(diffChanges({ at, note: undefined }, { at: new Date(at), note: null }, FIELDS)).toEqual([]);
  });
});
