import { describe, expect, it } from "vitest";

import { parseLocalDateTime, toLocalDate, toLocalDateTime } from "./zoned-time";

describe("parseLocalDateTime", () => {
  it("reads wall-clock time in the given zone", () => {
    expect(parseLocalDateTime("2026-09-02T17:07", "Asia/Taipei")?.toISOString()).toBe("2026-09-02T09:07:00.000Z");
  });

  it("reads a bare date as midnight in the zone", () => {
    expect(parseLocalDateTime("2026-11-05", "Asia/Taipei")?.toISOString()).toBe("2026-11-04T16:00:00.000Z");
  });

  it("handles zones with daylight saving time", () => {
    expect(parseLocalDateTime("2026-07-01T12:00", "America/New_York")?.toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(parseLocalDateTime("2026-01-01T12:00", "America/New_York")?.toISOString()).toBe("2026-01-01T17:00:00.000Z");
  });

  it.each(["", "2026-9-2", "2026-02-30", "2026-13-01", "2026-01-01T24:00", "2026-01-01 10:00", "yesterday"])(
    "rejects %j",
    (value) => {
      expect(parseLocalDateTime(value, "Asia/Taipei")).toBeNull();
    },
  );
});

describe("toLocalDate / toLocalDateTime", () => {
  it("round-trips through the zone", () => {
    const instant = new Date("2026-11-04T16:00:00.000Z");
    expect(toLocalDate(instant, "Asia/Taipei")).toBe("2026-11-05");
    expect(toLocalDateTime(instant, "Asia/Taipei")).toBe("2026-11-05T00:00");
    expect(parseLocalDateTime(toLocalDateTime(instant, "Asia/Taipei"), "Asia/Taipei")).toEqual(instant);
  });
});
