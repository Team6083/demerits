// What the app reminds people of: how close a member's outstanding points (violation points not yet covered by a
// scheduled or completed penalty) are to the thresholds, and penalties that are
// coming up or overdue. Pure functions; the pages pass in the settings, the time and the team's time zone.

import { toLocalDate } from "./zoned-time";

export type ReminderSettings = { warnPoints: number; alertPoints: number; dueSoonDays: number };

export const DEFAULT_SETTINGS: ReminderSettings = { warnPoints: 3, alertPoints: 5, dueSoonDays: 3 };

/** Records added within this many days are marked as new. */
export const RECENT_DAYS = 7;

export type PointLevel = "ok" | "warn" | "alert";

export function pointLevel(points: number, settings: ReminderSettings): PointLevel {
  if (points >= settings.alertPoints) return "alert";
  if (points >= settings.warnPoints) return "warn";
  return "ok";
}

/** The next threshold above `points` and how many points remain until it; null once past the last one. */
export function nextThreshold(points: number, settings: ReminderSettings): { level: "warn" | "alert"; at: number; remaining: number } | null {
  if (points < settings.warnPoints) return { level: "warn", at: settings.warnPoints, remaining: settings.warnPoints - points };
  if (points < settings.alertPoints) return { level: "alert", at: settings.alertPoints, remaining: settings.alertPoints - points };
  return null;
}

export type DueState = "done" | "overdue" | "today" | "soon" | "later";
export type DueInfo = { state: DueState; days: number };

/** Whole calendar days from `from` to `to`, counted in `timeZone`. */
export function daysBetween(from: Date, to: Date, timeZone: string): number {
  const day = (d: Date) => {
    const [y, m, dd] = toLocalDate(d, timeZone).split("-").map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/**
 * Where a penalty stands on `now`'s calendar day: overdue once its day has passed without being marked done, "soon"
 * within `dueSoonDays` days. `days` is how many days from today (negative when overdue).
 */
export function penaltyDue(
  penalty: { scheduledOn: Date; completed: boolean },
  now: Date,
  timeZone: string,
  dueSoonDays: number,
): DueInfo {
  const days = daysBetween(now, penalty.scheduledOn, timeZone);
  if (penalty.completed) return { state: "done", days };
  if (days < 0) return { state: "overdue", days };
  if (days === 0) return { state: "today", days };
  if (days <= dueSoonDays) return { state: "soon", days };
  return { state: "later", days };
}

/** True for the states people should be reminded of. */
export const needsReminder = (state: DueState) => state === "overdue" || state === "today" || state === "soon";

const DUE_RANK: Partial<Record<DueState, number>> = { overdue: 0, today: 1, soon: 2 };

/**
 * Sort key that orders penalties by what needs doing: overdue first (longest overdue on top), then today, coming up
 * and later ones (soonest on top), and completed ones last (latest on top).
 */
export function workOrder(penalty: { completed: boolean; scheduledOn: string | Date }, due?: DueInfo): number {
  const time = new Date(penalty.scheduledOn).getTime();
  if (penalty.completed) return 4e13 + (1e13 - time);
  return (DUE_RANK[due?.state ?? "later"] ?? 3) * 1e13 + time;
}
