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
  /** From which missed task in a season on points are added. */
  missedFrom: number;
  /** Points added for each of those. */
  missedPoints: number;
  /** After how many days general points not covered by a penalty mean an officer assigns the member a task. */
  unclearedDays: number;
};

export const DEFAULT_TASK_RULES: TaskRules = {
  minutesPerPoint: 20,
  maxTaskPoints: 3,
  shortTaskDays: 3,
  shortClaimHours: 1,
  claimHours: 24,
  reviewHours: 24,
  sameDayReviewDays: 2,
  missedFrom: 2,
  missedPoints: 1,
  unclearedDays: 28,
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

// ---- Claiming ----

export type AssignmentStatus = "active" | "submitted" | "done" | "missed" | "cancelled";

/** Why someone cannot claim a task. */
export type ClaimBlock = "not_linked" | "inactive" | "closed" | "claimed" | "busy" | "safety_only" | "no_points";

/** Whether someone may claim a task: null when they may, or the reason to show them. */
export function claimBlock(input: {
  /** The member their account is linked to, if any, with their outstanding points. */
  member: { active: boolean; general: number; safety: number } | null;
  phase: TaskPhase;
  /** The task they already claimed or are doing: "this" one or an "other". */
  holding: "this" | "other" | null;
}): ClaimBlock | null {
  const { member, phase, holding } = input;
  if (phase !== "claimable") return "closed";
  if (!member) return "not_linked";
  if (!member.active) return "inactive";
  if (holding) return holding === "this" ? "claimed" : "busy";
  // Tasks only clear general points; safety points need the safety course.
  if (member.general <= 0) return member.safety > 0 ? "safety_only" : "no_points";
  return null;
}

export type Claimant = {
  memberId: string;
  claimedAt: Date;
  /** Outstanding general points now. */
  points: number;
  active: boolean;
};

export type RankedClaim = Claimant & {
  /** From 1; null when they are passed over. */
  rank: number | null;
  selected: boolean;
  skipped: "inactive" | "no_points" | null;
};

/** The order claimants are chosen in: most outstanding points first, then whoever claimed first. */
export function rankClaims(claims: Claimant[], slots: number): RankedClaim[] {
  const skip = (c: Claimant) => (!c.active ? "inactive" as const : c.points <= 0 ? "no_points" as const : null);
  const byRank = (a: Claimant, b: Claimant) => b.points - a.points || a.claimedAt.getTime() - b.claimedAt.getTime() || a.memberId.localeCompare(b.memberId);
  const eligible = claims.filter((c) => !skip(c)).sort(byRank);
  const passedOver = claims.filter((c) => skip(c)).sort(byRank);
  return [
    ...eligible.map((c, i) => ({ ...c, rank: i + 1, selected: i < slots, skipped: null })),
    ...passedOver.map((c) => ({ ...c, rank: null, selected: false, skipped: skip(c) })),
  ];
}

/** Points a task clears for someone: never more than they have outstanding. */
export function pointsToClear(taskPoints: number, outstanding: number): number {
  return Math.min(taskPoints, outstanding);
}

/** Points added for missing a task, when it is the member's `nth` this season. */
export function pointsForMissing(nth: number, rules: Pick<TaskRules, "missedFrom" | "missedPoints">): number {
  return nth >= rules.missedFrom ? rules.missedPoints : 0;
}

// ---- Points left for too long ----

/**
 * When the oldest violation was that penalties do not cover in full yet, or null when all are covered. Penalties cover
 * violations from the oldest on, whether or not they are done.
 */
export function oldestUncovered(violations: { occurredAt: Date; points: number }[], penaltyPoints: number): Date | null {
  let covered = penaltyPoints;
  for (const violation of [...violations].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    covered -= violation.points;
    if (covered < 0) return violation.occurredAt;
  }
  return null;
}

/** Whether a member has had points for more than `unclearedDays` days without a penalty for them. */
export function isLongUncleared(oldest: Date | null, now: Date, timeZone: string, { unclearedDays }: Pick<TaskRules, "unclearedDays">): boolean {
  return oldest !== null && daysBetween(oldest, now, timeZone) > unclearedDays;
}
