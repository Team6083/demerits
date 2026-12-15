// Converts between instants and the wall-clock date/time people type in the team's time zone (`TZ`).
// <input type="datetime-local"> and <input type="date"> carry no zone, so the server reads them in `TZ`.

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function partsInZone(instant: Date, timeZone: string): Parts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const get = (type: string) => Number(formatter.formatToParts(instant).find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

/** The zone's offset from UTC at that instant, in milliseconds. */
function offsetAt(instant: Date, timeZone: string): number {
  const p = partsInZone(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Reads "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]" as wall-clock time in `timeZone`. Returns null for anything else,
 * including dates that do not exist (2026-02-30).
 */
export function parseLocalDateTime(value: string, timeZone: string): Date | null {
  const match = LOCAL_DATE_TIME.exec(value);
  if (!match) return null;
  const [year, month, day, hour = 0, minute = 0, second = 0] = match.slice(1).map((v) => (v === undefined ? 0 : Number(v)));
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(wallAsUtc);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;

  // Two passes settle the offset across a DST change.
  let instant = wallAsUtc - offsetAt(new Date(wallAsUtc), timeZone);
  instant = wallAsUtc - offsetAt(new Date(instant), timeZone);
  return new Date(instant);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" in `timeZone`, for <input type="date">. */
export function toLocalDate(instant: Date, timeZone: string): string {
  const p = partsInZone(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYY-MM-DDTHH:mm" in `timeZone`, for <input type="datetime-local">. */
export function toLocalDateTime(instant: Date, timeZone: string): string {
  const p = partsInZone(instant, timeZone);
  return `${toLocalDate(instant, timeZone)}T${pad(p.hour)}:${pad(p.minute)}`;
}
