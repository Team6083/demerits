// The rules of tasks members do to clear points: how long a task can be claimed, and how soon a report is reviewed.
// Pure functions; the callers pass in the settings, the time and the team's time zone.

import { daysBetween } from "./reminders";
import { parseLocalDateTime, toLocalDate } from "./zoned-time";

export type TaskRules = {
  /** Estimated work per person that one point stands for. */
  minutesPerPoint: number;
  /** Most points one person can clear with one task. Longer work needs more people or several tasks. */
  maxTaskPoints: number;
  /** A task due within this many days (24 hours each) of being published is a short one. */
  shortTaskDays: number;
  /** Hours a short task can be claimed. */
  shortClaimHours: number;
  /** Hours any other task can be claimed. */
  claimHours: number;
  /** Hours officers have to review a report. */
  reviewHours: number;
  /** Reports wanted within this many calendar days are reviewed the same day. */
  sameDayReviewDays: number;
};

export const DEFAULT_TASK_RULES: TaskRules = {
  minutesPerPoint: 20,
  maxTaskPoints: 3,
  shortTaskDays: 3,
  shortClaimHours: 1,
  claimHours: 24,
  reviewHours: 24,
  sameDayReviewDays: 2,
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** When a task published at `publishedAt` stops taking claims. Officers cannot choose it. */
export function claimsCloseAt(publishedAt: Date, dueAt: Date, rules: TaskRules): Date {
  const short = dueAt.getTime() - publishedAt.getTime() <= rules.shortTaskDays * DAY;
  return new Date(publishedAt.getTime() + (short ? rules.shortClaimHours : rules.claimHours) * HOUR);
}

/** The last minute of the instant's calendar day in `timeZone`. */
export function endOfDay(instant: Date, timeZone: string): Date {
  return parseLocalDateTime(`${toLocalDate(instant, timeZone)}T23:59`, timeZone)!;
}

/** When a report must have been reviewed: within `reviewHours`, and the same day when it is wanted soon. */
export function reviewBy(reportedAt: Date, desiredBy: Date, timeZone: string, rules: TaskRules): Date {
  const usual = new Date(reportedAt.getTime() + rules.reviewHours * HOUR);
  if (daysBetween(reportedAt, desiredBy, timeZone) > rules.sameDayReviewDays) return usual;
  const today = endOfDay(reportedAt, timeZone);
  return today < usual ? today : usual;
}

export const TASK_STATUSES = ["open", "assigned", "closed", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const REPORT_STATUSES = ["pending", "accepted", "declined", "withdrawn"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Where a task stands. An open one stops taking claims by the clock; nothing is written when it does. */
export type TaskPhase = "claimable" | "waiting" | "assigned" | "closed" | "cancelled";

export function taskPhase(task: { status: TaskStatus; claimsCloseAt: string | Date }, now: Date): TaskPhase {
  if (task.status !== "open") return task.status;
  return now < new Date(task.claimsCloseAt) ? "claimable" : "waiting";
}

/** Whole days, hours and minutes until `until`, rounded up to the minute; null once it has passed. */
export function timeLeft(until: string | Date, now: Date): { days: number; hours: number; minutes: number } | null {
  const ms = new Date(until).getTime() - now.getTime();
  if (ms <= 0) return null;
  const total = Math.ceil(ms / 60_000);
  return { days: Math.floor(total / 1440), hours: Math.floor((total % 1440) / 60), minutes: total % 60 };
}
