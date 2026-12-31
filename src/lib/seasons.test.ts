import { describe, expect, it } from "vitest";

import { currentSeason, dateFilter, pickSeason, seasonRanges, splitsSeason } from "./seasons";

const s2027 = { id: "a", name: "2027", startsOn: new Date("2026-08-01T00:00:00Z") };
const s2028 = { id: "b", name: "2028", startsOn: new Date("2027-08-01T00:00:00Z") };
const s2029 = { id: "c", name: "2029", startsOn: new Date("2028-08-01T00:00:00Z") };

describe("seasonRanges", () => {
  it("orders seasons by start and gives each the dates up to the next one", () => {
    const ranges = seasonRanges([s2029, s2027, s2028]);
    expect(ranges.map((r) => r.name)).toEqual(["2027", "2028", "2029"]);
    expect(ranges[0]).toMatchObject({ from: null, until: s2028.startsOn });
    expect(ranges[1]).toMatchObject({ from: s2028.startsOn, until: s2029.startsOn });
    expect(ranges[2]).toMatchObject({ from: s2029.startsOn, until: null });
  });

  it("is empty without seasons", () => {
    expect(seasonRanges([])).toEqual([]);
  });
});

describe("currentSeason and pickSeason", () => {
  const ranges = seasonRanges([s2027, s2028]);

  it("is the latest season that has started", () => {
    expect(currentSeason(ranges, new Date("2027-12-01T00:00:00Z"))?.name).toBe("2028");
    expect(currentSeason(ranges, new Date("2027-08-01T00:00:00Z"))?.name).toBe("2028");
    expect(currentSeason(ranges, new Date("2027-07-31T23:59:59Z"))?.name).toBe("2027");
  });

  it("falls back to the first season before any has started, and to none without seasons", () => {
    expect(currentSeason(ranges, new Date("2020-01-01T00:00:00Z"))?.name).toBe("2027");
    expect(currentSeason([], new Date())).toBeNull();
  });

  it("takes the season asked for, or the current one when it is unknown", () => {
    const now = new Date("2027-12-01T00:00:00Z");
    expect(pickSeason(ranges, "a", now)?.name).toBe("2027");
    expect(pickSeason(ranges, "gone", now)?.name).toBe("2028");
    expect(pickSeason(ranges, undefined, now)?.name).toBe("2028");
  });
});

describe("dateFilter", () => {
  it("covers the season's dates, open-ended at either end", () => {
    const [first, second] = seasonRanges([s2027, s2028]);
    expect(dateFilter(first)).toEqual({ lt: s2028.startsOn });
    expect(dateFilter(second)).toEqual({ gte: s2028.startsOn });
    expect(dateFilter(null)).toEqual({});
  });
});

describe("splitsSeason", () => {
  const due = [new Date("2027-01-10T00:00:00Z")];
  const moves = (startsOn: string, except?: string) => splitsSeason([s2027, s2028], new Date(startsOn), except, due);

  it("tells when a date falls into a season that is added or moved", () => {
    expect(moves("2027-01-01T00:00:00Z")).toBe(true);
    expect(moves("2027-01-01T00:00:00Z", s2028.id)).toBe(true);
    expect(moves("2027-02-01T00:00:00Z")).toBe(false);
    expect(moves("2027-02-01T00:00:00Z", s2028.id)).toBe(false);
  });

  it("tells when the date's own season starts later, leaving earlier records behind", () => {
    const later = [new Date("2028-01-10T00:00:00Z")];
    const start = (startsOn: string, except?: string) => splitsSeason([s2027, s2028], new Date(startsOn), except, later);
    expect(start("2028-01-05T00:00:00Z", s2028.id)).toBe(true);
    expect(start("2027-09-01T00:00:00Z", s2028.id)).toBe(true);
    expect(start("2027-07-01T00:00:00Z", s2028.id)).toBe(false);
    expect(start("2028-02-01T00:00:00Z")).toBe(false);
  });

  it("allows the first season, which takes everything, and changes elsewhere", () => {
    expect(splitsSeason([], new Date("2027-01-01T00:00:00Z"), undefined, due)).toBe(false);
    expect(moves("2026-09-01T00:00:00Z", s2027.id)).toBe(false);
    expect(splitsSeason([s2027], new Date("2027-01-01T00:00:00Z"), undefined, [])).toBe(false);
  });
});
