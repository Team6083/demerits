// Reports of work to do and the tasks published from them. The same rules as records.ts: every change checks the
// version and leaves an audit entry, and callers check permissions first (src/lib/server-action.ts).

import type { Prisma, Task, TaskAssignment } from "@/generated/prisma";
import { type ActionResult, fail, ok } from "../action-result";
import { diffChanges } from "../audit";
import { toPointCategory } from "../categories";
import { getTimeZone } from "../config";
import prisma from "../prisma";
import { currentSeason, dateFilter, seasonRanges } from "../seasons";
import type { Person } from "../session";
import { pointsOf } from "../summary";
import { type ClaimBlock, claimBlock, claimsCloseAt, isLongUncleared, oldestUncovered, pointsForMissing, pointsToClear, rankClaims, type RankedClaim, reviewBy, taskPhase, type TaskStatus } from "../tasks";
import type { AssignInput, ReportInput, ReturnInput, TaskInput, TaskTextInput } from "../validation";
import { toLocalDate } from "../zoned-time";
import { audit, getSettings, listSeasons, nextNumbers, NUMBERED, PENALTY_FIELDS, pointsInSeason, updateVersioned, VIOLATION_FIELDS } from "./records";
import { queueSlack } from "./slack-messages";
import { transact } from "./transaction";

const REPORT_FIELDS = ["title", "description", "photoUrl", "desiredBy", "reviewBy", "reporterName", "reporterMemberId", "status"] as const;
const REVIEW_FIELDS = ["status", "declineReason"] as const;
const TASK_FIELDS = ["title", "description", "standard", "points", "slots", "claimsCloseAt", "dueAt", "status"] as const;

/** Most reports one account can have waiting for review. */
export const REPORTS_WAITING_MAX = 10;
/** How many handled reports and finished tasks the lists show. */
export const HISTORY_SIZE = 50;

// ---- Reads ----

/** The account's own reports, newest first. */
export function listOwnReports(accountId: string) {
  return prisma.taskReport.findMany({ where: { reporterAccountId: accountId }, orderBy: { number: "desc" }, take: HISTORY_SIZE });
}

/** For officers: the reports waiting for review, the most urgent first, and the ones handled lately. */
export async function listReportsToReview() {
  const [pending, handled] = await Promise.all([
    prisma.taskReport.findMany({ where: { status: "pending" }, orderBy: [{ reviewBy: "asc" }, { number: "asc" }] }),
    prisma.taskReport.findMany({ where: { status: { in: ["accepted", "declined"] } }, orderBy: { reviewedAt: "desc" }, take: HISTORY_SIZE }),
  ]);
  return { pending, handled };
}

/** The tasks published from these reports. */
export function listTasksOfReports(reportIds: string[]) {
  return prisma.task.findMany({ where: { reportId: { in: reportIds } }, orderBy: { number: "asc" } });
}

/** Tasks still going on, the first due on top, and the latest finished or cancelled ones. */
export async function listTasks() {
  const [active, finished] = await Promise.all([
    prisma.task.findMany({ where: { status: { in: ["open", "assigned"] } }, orderBy: [{ dueAt: "asc" }, { number: "asc" }] }),
    prisma.task.findMany({ where: { status: { in: ["closed", "cancelled"] } }, orderBy: { number: "desc" }, take: HISTORY_SIZE }),
  ]);
  return { active, finished };
}

export function getTask(id: string) {
  return prisma.task.findUnique({ where: { id } });
}

// ---- Reports ----

export async function createReport(input: ReportInput, person: Person, timeZone: string): Promise<ActionResult<{ id: string }>> {
  const now = new Date();
  if (toLocalDate(input.desiredBy, timeZone) < toLocalDate(now, timeZone)) {
    return fail("invalid_request", { fields: [{ field: "desiredBy", code: "in_the_past" }] });
  }
  const settings = await getSettings();
  return transact(async (tx) => {
    // Taking the number makes two reports sent at once collide, so the second one is counted against the first.
    const waiting = await tx.taskReport.count({ where: { reporterAccountId: person.accountId, status: "pending" } });
    if (waiting >= REPORTS_WAITING_MAX) return fail("too_many_reports");
    const [number] = await nextNumbers(tx, "report", 1);
    const data = {
      ...input,
      number,
      reviewBy: reviewBy(now, input.desiredBy, timeZone, settings),
      reporterAccountId: person.accountId,
      reporterName: person.name,
      reporterMemberId: person.memberId,
      status: "pending",
    };
    const report = await tx.taskReport.create({ data });
    await audit(tx, { actor: person.actor, action: "create", objectType: "report", objectId: report.id, changes: diffChanges(null, data, [...NUMBERED, ...REPORT_FIELDS]) });
    await queueSlack(tx, "report_added", { reportId: report.id });
    return ok({ id: report.id });
  });
}

/** Takes back one's own report before it is reviewed. */
export async function withdrawReport(id: string, version: number, person: Person): Promise<ActionResult> {
  const before = await prisma.taskReport.findUnique({ where: { id } });
  if (!before || before.reporterAccountId !== person.accountId) return fail("not_found");
  if (before.status !== "pending") return fail("version_conflict");
  return updateVersioned("report", before, version, { ...before, status: "withdrawn" }, REVIEW_FIELDS, person.actor, (tx) =>
    tx.taskReport.updateMany({ where: { id, version, status: "pending" }, data: { status: "withdrawn", version: { increment: 1 } } }));
}

export async function declineReport(id: string, version: number, reason: string, actor: string): Promise<ActionResult> {
  const before = await prisma.taskReport.findUnique({ where: { id } });
  if (before && before.status !== "pending") return fail("version_conflict");
  const after = { status: "declined", declineReason: reason };
  return updateVersioned("report", before, version, { ...before, ...after }, REVIEW_FIELDS, actor, (tx) =>
    tx.taskReport.updateMany({
      where: { id, version, status: "pending" },
      data: { ...after, reviewedBy: actor, reviewedAt: new Date(), version: { increment: 1 } },
    }));
}

// ---- Tasks ----

export type TaskSource = {
  /** The report it comes from, as the officer saw it. */
  report?: { id: string; version: number };
  /** The task it repeats because people did not do theirs in time. */
  republishedFrom?: string;
};

/**
 * Marks the report a task comes from as accepted. An accepted one can be split into more tasks. Returns its
 * number, or null when it changed since the officer opened it.
 */
async function acceptReport(tx: Prisma.TransactionClient, source: { id: string; version: number }, now: Date, actor: string): Promise<number | null> {
  const before = await tx.taskReport.findUnique({ where: { id: source.id } });
  if (!before || before.version !== source.version || !["pending", "accepted"].includes(before.status)) return null;
  await tx.taskReport.update({
    where: { id: before.id },
    data: { version: { increment: 1 }, ...(before.status === "pending" ? { status: "accepted", reviewedBy: actor, reviewedAt: now } : {}) },
  });
  if (before.status === "pending") {
    await audit(tx, { actor, action: "update", objectType: "report", objectId: before.id, changes: diffChanges(before, { ...before, status: "accepted" }, REVIEW_FIELDS) });
  }
  return before.number;
}

export async function publishTask(input: TaskInput, source: TaskSource, actor: string): Promise<ActionResult<{ id: string }>> {
  const [settings, seasons] = await Promise.all([getSettings(), listSeasons()]);
  const publishedAt = new Date();
  const closeAt = claimsCloseAt(publishedAt, input.dueAt, settings);
  // Points are counted per season: a task due in the next one would clear points there.
  const until = currentSeason(seasonRanges(seasons), publishedAt)?.until;
  const fields = [
    ...(input.points > settings.maxTaskPoints ? [{ field: "points", code: "out_of_range" }] : []),
    ...(input.dueAt <= closeAt ? [{ field: "dueAt", code: "before_claims_close" }] : until && input.dueAt >= until ? [{ field: "dueAt", code: "outside_season" }] : []),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return transact(async (tx) => {
    const original = source.republishedFrom ? await tx.task.findUnique({ where: { id: source.republishedFrom } }) : null;
    if (source.republishedFrom && !original) return fail("not_found");
    const reportNumber = source.report ? await acceptReport(tx, source.report, publishedAt, actor) : undefined;
    if (reportNumber === null) return fail("version_conflict");
    const [number] = await nextNumbers(tx, "task", 1);
    const data = { ...input, number, publishedAt, claimsCloseAt: closeAt, status: "open", createdBy: actor, reportId: source.report?.id ?? null, republishedFromId: original?.id ?? null };
    const task = await tx.task.create({ data });
    await audit(tx, { actor, action: "create", objectType: "task", objectId: task.id, changes: diffChanges(null, { ...data, reportNumber, republishedFrom: original?.number }, [...NUMBERED, ...TASK_FIELDS, "reportNumber", "republishedFrom"]) });
    await queueSlack(tx, "task_published", { taskId: task.id });
    return ok({ id: task.id });
  });
}

/** Rewords a task that is still going on. */
export async function updateTaskText(id: string, version: number, input: TaskTextInput, actor: string): Promise<ActionResult> {
  const before = await prisma.task.findUnique({ where: { id } });
  if (before && !["open", "assigned"].includes(before.status)) return fail("version_conflict");
  return updateVersioned("task", before, version, { ...before, ...input }, ["description", "standard"], actor, (tx) =>
    tx.task.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

/**
 * Cancels a task: everyone who claimed it is free, and the parts not decided yet are cancelled for the same reason,
 * which does not count as missing them. Parts already decided stay as they are.
 */
export async function cancelTask(id: string, version: number, reason: string, officer: Person): Promise<ActionResult> {
  const { actor } = officer;
  return transact(async (tx) => {
    const before = await tx.task.findUnique({ where: { id } });
    if (!before) return fail("not_found");
    if (before.version !== version || !["open", "assigned"].includes(before.status)) return fail("version_conflict");
    const going = await tx.taskAssignment.findMany({ where: { taskId: id, status: { in: GOING } } });
    if (going.some((a) => a.memberId === officer.memberId)) return fail("own_task");
    const after = { status: "cancelled", cancelReason: reason };
    await tx.task.update({ where: { id }, data: { ...after, version: { increment: 1 } } });
    await tx.taskClaim.updateMany({ where: { taskId: id, status: "pending" }, data: { status: "not_selected" } });
    for (const assignment of going) await settle(tx, assignment, { status: "cancelled", resolveNote: reason }, actor);
    await tx.taskHold.deleteMany({ where: { taskId: id } });
    await audit(tx, { actor, action: "update", objectType: "task", objectId: id, changes: diffChanges(before, { ...before, ...after }, ["status", "cancelReason"]) });
    await queueSlack(tx, "task_cancelled", { taskId: id });
    return ok();
  });
}

// ---- Work and results ----

/** Assignment statuses still waiting for a result. */
const GOING = ["active", "submitted"];
const ASSIGNMENT_FIELDS = ["status", "dueAt", "evidenceUrl", "returnNote", "resolveNote"] as const;

/** Writes a change to someone's part of a task, with its audit entry. */
async function changeAssignment(tx: Db, before: TaskAssignment, data: Partial<TaskAssignment>, actor: string) {
  await tx.taskAssignment.update({ where: { id: before.id }, data: { ...data, version: { increment: 1 } } });
  await audit(tx, { actor, action: "update", objectType: "assignment", objectId: before.id, changes: diffChanges(before, { ...before, ...data }, ASSIGNMENT_FIELDS) });
}

/** Adds the penalty, not done yet, that keeps the points of someone's part from being cleared twice. Returns its id. */
async function setPointsAside(tx: Db, part: { number: number; task: Task; memberId: string; points: number; dueAt: Date }, actor: string): Promise<string> {
  const { number, task, memberId, points, dueAt } = part;
  const data = { number, scheduledOn: dueAt, memberId, supervisorId: null, task: task.title, points, category: "general", completed: false, note: null, taskId: task.id };
  const penalty = await tx.penalty.create({ data });
  await audit(tx, { actor, action: "create", objectType: "penalty", objectId: penalty.id, changes: diffChanges(null, { ...data, taskNumber: task.number }, [...NUMBERED, ...PENALTY_FIELDS, "taskNumber"]) });
  return penalty.id;
}

/**
 * Gives someone's part of a task its result and frees them for another task. The points set aside are cleared when it
 * is done; otherwise the penalty goes, and the points are outstanding again.
 */
async function settle(tx: Db, before: TaskAssignment, result: { status: "done" | "missed" | "cancelled" } & Partial<TaskAssignment>, actor: string) {
  const penalty = before.penaltyId ? await tx.penalty.findUnique({ where: { id: before.penaltyId } }) : null;
  if (penalty && result.status === "done") {
    await tx.penalty.update({ where: { id: penalty.id }, data: { completed: true, version: { increment: 1 } } });
    await audit(tx, { actor, action: "update", objectType: "penalty", objectId: penalty.id, changes: diffChanges(penalty, { ...penalty, completed: true }, ["completed"]) });
  } else if (penalty) {
    await tx.penalty.delete({ where: { id: penalty.id } });
    await audit(tx, { actor, action: "delete", objectType: "penalty", objectId: penalty.id, changes: diffChanges(penalty, null, [...NUMBERED, ...PENALTY_FIELDS]) });
  }
  await tx.taskHold.deleteMany({ where: { id: before.memberId, taskId: before.taskId } });
  await changeAssignment(tx, before, { ...result, resolvedBy: actor, resolvedAt: new Date(), ...(result.status === "done" ? {} : { penaltyId: null }) }, actor);
}

/**
 * Closes the task once everyone's part has a result. It always writes the task: two officers deciding about the last
 * two people at once must collide, or each would still see the other one going.
 */
async function closeIfSettled(tx: Db, task: Task, actor: string) {
  const going = await tx.taskAssignment.count({ where: { taskId: task.id, status: { in: GOING } } });
  const status = going === 0 ? "closed" : task.status;
  await tx.task.update({ where: { id: task.id }, data: { status, version: { increment: 1 } } });
  if (status !== task.status) {
    await audit(tx, { actor, action: "update", objectType: "task", objectId: task.id, changes: diffChanges(task, { ...task, status }, ["status"]) });
  }
}

/** Hands in one's own work: the link to the photos. Late is allowed; the officer decides what it counts as. */
export async function submitWork(id: string, version: number, evidenceUrl: string, person: Person): Promise<ActionResult> {
  return transact(async (tx) => {
    const before = await tx.taskAssignment.findUnique({ where: { id } });
    if (!before || before.memberId !== person.memberId) return fail("not_found");
    if (before.version !== version || before.status !== "active") return fail("version_conflict");
    await changeAssignment(tx, before, { status: "submitted", evidenceUrl, submittedAt: new Date() }, person.actor);
    return ok();
  });
}

/** Runs an officer's decision about someone's part, once it is certain they may take it and saw its current state. */
function decide(
  id: string,
  version: number,
  from: string[],
  officer: Person,
  run: (tx: Db, assignment: TaskAssignment, task: Task) => Promise<ActionResult>,
): Promise<ActionResult> {
  return transact(async (tx) => {
    const assignment = await tx.taskAssignment.findUnique({ where: { id } });
    const task = assignment && await tx.task.findUnique({ where: { id: assignment.taskId } });
    if (!assignment || !task) return fail("not_found");
    if (assignment.memberId === officer.memberId) return fail("own_task");
    if (assignment.version !== version || !from.includes(assignment.status)) return fail("version_conflict");
    return run(tx, assignment, task);
  });
}

/** Confirms the work meets the standard, which clears the points. */
export function confirmWork(id: string, version: number, officer: Person): Promise<ActionResult> {
  return decide(id, version, ["submitted"], officer, async (tx, assignment, task) => {
    await settle(tx, assignment, { status: "done" }, officer.actor);
    await closeIfSettled(tx, task, officer.actor);
    await queueSlack(tx, "work_done", { taskId: task.id, assignmentId: assignment.id });
    return ok();
  });
}

/** Sends the work back to be done again. Once the due time has passed, that takes a new one. */
export async function returnWork(id: string, version: number, input: ReturnInput, officer: Person): Promise<ActionResult> {
  const seasons = seasonRanges(await listSeasons());
  return decide(id, version, ["submitted"], officer, async (tx, assignment) => {
    const now = new Date();
    const until = currentSeason(seasons, assignment.dueAt)?.until;
    const problem = !input.dueAt ? (now > assignment.dueAt ? "required" : null)
      : input.dueAt <= now ? "not_in_future" : until && input.dueAt >= until ? "outside_season" : null;
    if (problem) return fail("invalid_request", { fields: [{ field: "dueAt", code: problem }] });

    const dueAt = input.dueAt ?? assignment.dueAt;
    const penalty = assignment.penaltyId ? await tx.penalty.findUnique({ where: { id: assignment.penaltyId } }) : null;
    if (penalty && dueAt.getTime() !== penalty.scheduledOn.getTime()) {
      await tx.penalty.update({ where: { id: penalty.id }, data: { scheduledOn: dueAt, version: { increment: 1 } } });
      await audit(tx, {
        actor: officer.actor, action: "update", objectType: "penalty", objectId: penalty.id,
        changes: diffChanges(penalty, { ...penalty, scheduledOn: dueAt }, ["scheduledOn"]),
      });
    }
    await changeAssignment(tx, assignment, { status: "active", returnNote: input.reason, dueAt, submittedAt: null }, officer.actor);
    await queueSlack(tx, "work_returned", { taskId: assignment.taskId, assignmentId: assignment.id });
    return ok();
  });
}

/** How many tasks a member has missed in the season `date` falls in. */
export async function missedInSeason(db: Db, memberId: string, date: Date): Promise<number> {
  const range = dateFilter(currentSeason(seasonRanges(await db.season.findMany()), date));
  return db.taskAssignment.count({ where: { memberId, status: "missed", dueAt: range } });
}

/** Work that was handed in on time is not missed, however late an officer looks at it. */
const handedInOnTime = (a: TaskAssignment) => a.status === "submitted" && a.submittedAt !== null && a.submittedAt <= a.dueAt;

/**
 * Records that someone did not do their part in time. Their points are outstanding again; from the second time in a
 * season on (a setting), a violation adds points, dated when the work was due.
 */
export async function markMissed(id: string, version: number, officer: Person): Promise<ActionResult> {
  const { actor } = officer;
  const settings = await getSettings();
  return decide(id, version, GOING, officer, async (tx, assignment, task) => {
    if (new Date() <= assignment.dueAt || handedInOnTime(assignment)) return fail("version_conflict");
    const { memberId, dueAt } = assignment;
    const points = pointsForMissing(await missedInSeason(tx, memberId, dueAt) + 1, settings);
    let violationId: string | null = null;
    if (points > 0) {
      const [number] = await nextNumbers(tx, "violation", 1);
      const data = { number, occurredAt: dueAt, memberId, reason: task.title, points, category: "general", note: null, taskId: task.id };
      violationId = (await tx.violation.create({ data })).id;
      await audit(tx, {
        actor, action: "create", objectType: "violation", objectId: violationId,
        changes: diffChanges(null, { ...data, missedTask: task.number }, [...NUMBERED, ...VIOLATION_FIELDS, "missedTask"]),
      });
    }
    await settle(tx, assignment, { status: "missed", violationId }, actor);
    await closeIfSettled(tx, task, actor);
    return ok();
  });
}

/**
 * Takes back that someone missed their part: the violation it added goes, their points are set aside again, and the
 * part is as it was before. They must have no other task on hand by now. In a task cancelled since, the part becomes
 * cancelled too, as it would have been. Later missed parts keep the points they added.
 */
export async function undoMissed(id: string, version: number, officer: Person): Promise<ActionResult> {
  const { actor } = officer;
  try {
    return await decide(id, version, ["missed"], officer, async (tx, assignment, task) => {
      const { memberId, dueAt } = assignment;
      const cancelled = task.status === "cancelled";
      if (!cancelled && await tx.taskHold.findUnique({ where: { id: memberId } })) return fail("member_busy");

      const violation = assignment.violationId ? await tx.violation.findUnique({ where: { id: assignment.violationId } }) : null;
      if (violation) {
        await tx.violation.delete({ where: { id: violation.id } });
        await audit(tx, { actor, action: "delete", objectType: "violation", objectId: violation.id, changes: diffChanges(violation, null, [...NUMBERED, ...VIOLATION_FIELDS]) });
      }
      if (cancelled) {
        await changeAssignment(tx, assignment, { status: "cancelled", resolveNote: task.cancelReason, violationId: null, resolvedBy: actor, resolvedAt: new Date() }, actor);
        return ok();
      }
      await tx.taskHold.create({ data: { id: memberId, taskId: task.id } });
      // Penalties added since may have covered some of the points already.
      const [number] = await nextNumbers(tx, "penalty", 1);
      const { general } = await pointsInSeason(tx, memberId, dueAt);
      const points = pointsToClear(assignment.points, Math.max(general.outstandingPoints, 0));
      const penaltyId = await setPointsAside(tx, { number, task, memberId, points, dueAt }, actor);
      await changeAssignment(tx, assignment, {
        status: assignment.submittedAt ? "submitted" : "active", points, penaltyId, violationId: null, resolvedBy: null, resolvedAt: null,
      }, actor);
      await tx.task.update({ where: { id: task.id }, data: { status: "assigned", version: { increment: 1 } } });
      if (task.status !== "assigned") {
        await audit(tx, { actor, action: "update", objectType: "task", objectId: task.id, changes: diffChanges(task, { ...task, status: "assigned" }, ["status"]) });
      }
      return ok();
    });
  } catch (error) {
    // They claimed another task at the same moment.
    if ((error as { code?: string }).code === "P2002") return fail("member_busy");
    throw error;
  }
}

/** Takes someone off a task for a good reason: it does not count as missed. */
export function cancelAssignment(id: string, version: number, reason: string, officer: Person): Promise<ActionResult> {
  return decide(id, version, GOING, officer, async (tx, assignment, task) => {
    await settle(tx, assignment, { status: "cancelled", resolveNote: reason }, officer.actor);
    await closeIfSettled(tx, task, officer.actor);
    return ok();
  });
}

// ---- Claims ----

type Db = Prisma.TransactionClient;
export type OutstandingPoints = {
  general: number;
  safety: number;
  /** When the oldest violation was whose general points no penalty covers yet. */
  oldest: Date | null;
};

/** Each member's outstanding points in the current season; pass `memberIds` to look at only some of them. */
export async function outstandingPoints(db: Db, now: Date, memberIds?: string[]): Promise<(memberId: string) => OutstandingPoints> {
  const range = dateFilter(currentSeason(seasonRanges(await db.season.findMany()), now));
  const who = memberIds ? { memberId: { in: memberIds } } : {};
  const violations = await db.violation.findMany({ where: { ...who, occurredAt: range }, select: { memberId: true, points: true, category: true, occurredAt: true } });
  const penalties = await db.penalty.findMany({ where: { ...who, scheduledOn: range }, select: { memberId: true, points: true, category: true, completed: true } });
  return (memberId) => {
    const mine = (r: { memberId: string }) => r.memberId === memberId;
    const { general, safety } = pointsOf(violations.filter(mine), penalties.filter(mine));
    const oldest = oldestUncovered(violations.filter((v) => mine(v) && toPointCategory(v.category) === "general"), general.scheduledPoints + general.completedPoints);
    return { general: general.outstandingPoints, safety: safety.outstandingPoints, oldest };
  };
}

/** Why the member may not claim the task now, or null when they may. */
export async function claimBlockFor(db: Db, task: Task, memberId: string | null, now: Date): Promise<ClaimBlock | null> {
  const member = memberId ? await db.member.findUnique({ where: { id: memberId } }) : null;
  const hold = member ? await db.taskHold.findUnique({ where: { id: member.id } }) : null;
  const points = member && (await outstandingPoints(db, now, [member.id]))(member.id);
  return claimBlock({
    member: member && points && { active: member.active, ...points },
    phase: taskPhase({ status: task.status as TaskStatus, claimsCloseAt: task.claimsCloseAt }, now),
    holding: hold ? (hold.taskId === task.id ? "this" : "other") : null,
  });
}

/** Counts a claim or withdrawal on the task, only while it takes claims. False when it no longer does. */
async function countClaim(tx: Db, taskId: string, by: 1 | -1, now: Date): Promise<boolean> {
  const { count } = await tx.task.updateMany({ where: { id: taskId, status: "open", claimsCloseAt: { gt: now } }, data: { claimCount: { increment: by } } });
  return count > 0;
}

const claimRefused = (reason: ClaimBlock) => fail("claim_refused", { reason });

export async function claimTask(taskId: string, person: Person): Promise<ActionResult> {
  const { memberId } = person;
  if (!memberId) return claimRefused("not_linked");
  try {
    return await transact(async (tx) => {
      // The server's clock decides the time of the claim, and whether it is in time.
      const now = new Date();
      const task = await tx.task.findUnique({ where: { id: taskId } });
      if (!task) return fail("not_found");
      const block = await claimBlockFor(tx, task, memberId, now);
      if (block) return claimRefused(block);
      if (!await countClaim(tx, taskId, 1, now)) return claimRefused("closed");
      await tx.taskHold.create({ data: { id: memberId, taskId } });
      await tx.taskClaim.upsert({
        where: { taskId_memberId: { taskId, memberId } },
        create: { taskId, memberId, claimedAt: now },
        update: { claimedAt: now, status: "pending" },
      });
      await audit(tx, { actor: person.actor, action: "update", objectType: "task", objectId: taskId, changes: [{ field: "claimedBy", from: null, to: memberId }] });
      return ok();
    });
  } catch (error) {
    // Two claims at once by the same member: the other one took their hold.
    if ((error as { code?: string }).code === "P2002") return claimRefused("busy");
    throw error;
  }
}

export async function withdrawClaim(taskId: string, person: Person): Promise<ActionResult> {
  const { memberId } = person;
  if (!memberId) return claimRefused("not_linked");
  return transact(async (tx) => {
    const claim = await tx.taskClaim.findUnique({ where: { taskId_memberId: { taskId, memberId } } });
    if (claim?.status !== "pending") return fail("not_found");
    if (!await countClaim(tx, taskId, -1, new Date())) return claimRefused("closed");
    await tx.taskClaim.update({ where: { id: claim.id }, data: { status: "withdrawn" } });
    await tx.taskHold.deleteMany({ where: { id: memberId, taskId } });
    await audit(tx, { actor: person.actor, action: "update", objectType: "task", objectId: taskId, changes: [{ field: "claimedBy", from: memberId, to: null }] });
    return ok();
  });
}

// ---- Assigning ----

/** The claims on a task in the order people are chosen, by their points now. */
export async function rankedClaims(db: Db, task: Task, now: Date): Promise<RankedClaim[]> {
  const claims = await db.taskClaim.findMany({ where: { taskId: task.id, status: "pending" } });
  const ids = claims.map((c) => c.memberId);
  const members = await db.member.findMany({ where: { id: { in: ids } }, select: { id: true, active: true } });
  const active = new Set(members.filter((m) => m.active).map((m) => m.id));
  const points = await outstandingPoints(db, now, ids);
  return rankClaims(claims.map((c) => ({ memberId: c.memberId, claimedAt: c.claimedAt, points: points(c.memberId).general, active: active.has(c.memberId) })), task.slots);
}

/** Active members with general points outstanding: those left for too long first, then the most points. */
export async function membersOwing(db: Db, now: Date): Promise<{ memberId: string; name: string; points: number; longUncleared: boolean }[]> {
  const members = await db.member.findMany({ where: { active: true }, select: { id: true, name: true } });
  const [points, rules] = [await outstandingPoints(db, now), await getSettings()];
  return members
    .map((m) => ({ memberId: m.id, name: m.name, points: points(m.id).general, longUncleared: isLongUncleared(points(m.id).oldest, now, getTimeZone(), rules) }))
    .filter((m) => m.points > 0)
    .sort((a, b) => Number(b.longUncleared) - Number(a.longUncleared) || b.points - a.points || a.name.localeCompare(b.name));
}

/** The members of membersOwing an officer can assign directly: those with no task on hand. */
export async function assignableMembers(db: Db, now: Date) {
  const holding = new Set((await db.taskHold.findMany({ select: { id: true } })).map((h) => h.id));
  return (await membersOwing(db, now)).filter((m) => !holding.has(m.memberId));
}

/**
 * Confirms who does a task once claims have closed: the claimants the ranking chose, then the members the officer
 * picked for the places left. `selected` is the ranking as the officer saw it; if points or claims have changed it
 * since, nothing is written and the officer looks again. Each person gets a penalty not done yet, which sets their
 * points aside so no second task can clear them.
 */
export async function assignTask(id: string, version: number, input: AssignInput, actor: string): Promise<ActionResult> {
  try {
    return await transact(async (tx) => {
      const now = new Date();
      const task = await tx.task.findUnique({ where: { id } });
      if (!task) return fail("not_found");
      if (task.version !== version || taskPhase({ status: task.status as TaskStatus, claimsCloseAt: task.claimsCloseAt }, now) !== "waiting") return fail("version_conflict");
      if (now >= task.dueAt) return fail("task_overdue");
      // A season may have been added since it was published: the points would be cleared there, not in this one.
      const until = currentSeason(seasonRanges(await tx.season.findMany()), now)?.until;
      if (until && task.dueAt >= until) return fail("task_outside_season");

      const ranked = await rankedClaims(tx, task, now);
      const selected = ranked.filter((c) => c.selected);
      if (selected.map((c) => c.memberId).join() !== input.selected.join()) return fail("ranking_changed");
      const assignable = input.direct.length > 0 ? await assignableMembers(tx, now) : [];
      const direct = assignable.filter((m) => input.direct.includes(m.memberId));
      if (direct.length !== input.direct.length) return fail("ranking_changed");

      const people = [
        ...selected.map((c) => ({ memberId: c.memberId, points: c.points, source: "claim" })),
        ...direct.map((m) => ({ memberId: m.memberId, points: m.points, source: "direct" })),
      ];
      const field = people.length === 0 ? "required" : people.length > task.slots ? "too_many_people" : people.length < task.slots && !input.fewerSlots ? "slots_left" : null;
      if (field) return fail("invalid_request", { fields: [{ field: "direct", code: field }] });

      // Everything is checked: write. Taking the numbers also keeps a penalty added by hand from slipping in between.
      const numbers = await nextNumbers(tx, "penalty", people.length);
      const after = { status: "assigned", slots: people.length, assignedAt: now };
      await tx.task.update({ where: { id }, data: { ...after, version: { increment: 1 } } });
      for (const [i, { memberId, points: outstanding, source }] of people.entries()) {
        const points = pointsToClear(task.points, outstanding);
        const penaltyId = await setPointsAside(tx, { number: numbers[i], task, memberId, points, dueAt: task.dueAt }, actor);
        await tx.taskAssignment.create({ data: { taskId: id, memberId, source, points, outstandingAtAssign: outstanding, dueAt: task.dueAt, penaltyId } });
      }
      const chosen = selected.map((c) => c.memberId);
      await tx.taskClaim.updateMany({ where: { taskId: id, status: "pending", memberId: { in: chosen } }, data: { status: "selected" } });
      await tx.taskClaim.updateMany({ where: { taskId: id, status: "pending" }, data: { status: "not_selected" } });
      await tx.taskHold.deleteMany({ where: { taskId: id, id: { notIn: chosen } } });
      for (const m of direct) await tx.taskHold.create({ data: { id: m.memberId, taskId: id } });
      const assignedTo = people.map((p) => p.memberId);
      await audit(tx, {
        actor, action: "update", objectType: "task", objectId: id,
        changes: [...diffChanges(task, { ...task, ...after }, ["status", "slots"]), { field: "assignedTo", from: null, to: assignedTo }],
      });
      await queueSlack(tx, "task_assigned", { taskId: id });
      return ok();
    });
  } catch (error) {
    // Someone picked directly claimed another task at the same moment.
    if ((error as { code?: string }).code === "P2002") return fail("ranking_changed");
    throw error;
  }
}
