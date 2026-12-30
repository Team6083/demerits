// Reports of work to do and the tasks published from them. The same rules as records.ts: every change checks the
// version and leaves an audit entry, and callers check permissions first (src/lib/server-action.ts).

import type { Prisma } from "@/generated/prisma";
import { type ActionResult, fail, ok } from "../action-result";
import { diffChanges } from "../audit";
import prisma from "../prisma";
import { currentSeason, seasonRanges } from "../seasons";
import type { Person } from "../session";
import { claimsCloseAt, reviewBy } from "../tasks";
import type { ReportInput, TaskInput, TaskTextInput } from "../validation";
import { toLocalDate } from "../zoned-time";
import { audit, getSettings, listSeasons, nextNumbers, NUMBERED, updateVersioned } from "./records";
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

export type TaskSource = { report?: { id: string; version: number } };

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
    const reportNumber = source.report ? await acceptReport(tx, source.report, publishedAt, actor) : undefined;
    if (reportNumber === null) return fail("version_conflict");
    const [number] = await nextNumbers(tx, "task", 1);
    const data = { ...input, number, publishedAt, claimsCloseAt: closeAt, status: "open", createdBy: actor, reportId: source.report?.id ?? null };
    const task = await tx.task.create({ data });
    await audit(tx, { actor, action: "create", objectType: "task", objectId: task.id, changes: diffChanges(null, { ...data, reportNumber }, [...NUMBERED, ...TASK_FIELDS, "reportNumber"]) });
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

export async function cancelTask(id: string, version: number, reason: string, actor: string): Promise<ActionResult> {
  const before = await prisma.task.findUnique({ where: { id } });
  if (before && before.status !== "open") return fail("version_conflict");
  const after = { status: "cancelled", cancelReason: reason };
  return updateVersioned("task", before, version, { ...before, ...after }, ["status", "cancelReason"], actor, (tx) =>
    tx.task.updateMany({ where: { id, version, status: "open" }, data: { ...after, version: { increment: 1 } } }));
}
