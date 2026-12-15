import { describe, expect, it } from "vitest";

import { currentSeason, dateFilter, pickSeason, seasonRanges } from "./seasons";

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
