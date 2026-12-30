// What a task's page shows besides the task itself: who claimed it and in which order they would be chosen, who is
// doing it, and what the viewer can do. Points are worked out now, so the page and a confirmation right after agree.

import type { Task } from "@/generated/prisma";
import prisma from "../prisma";
import { type AssignmentStatus, type ClaimBlock, pointsForMissing, type RankedClaim, taskPhase, type TaskRules, type TaskStatus } from "../tasks";
import { assignableMembers, claimBlockFor, missedInSeason, rankedClaims } from "./tasks";

export type ClaimRow = Pick<RankedClaim, "memberId" | "points" | "rank" | "selected" | "skipped"> & { name: string; claimedAt: string };
export type AssignmentRow = {
  id: string;
  version: number;
  memberId: string;
  name: string;
  source: "claim" | "direct";
  points: number;
  status: AssignmentStatus;
  dueAt: string;
  evidenceUrl: string | null;
  /** Handed in after it was due. */
  late: boolean;
  /** Why it was sent back or cancelled. Only for officers and the person themselves, null for anyone else. */
  note: string | null;
  /** For officers, while it is going: which missed task of the season it would be, and the points that adds. */
  missed: { nth: number; points: number } | null;
};
export type LinkedTask = { id: string; number: number };
export type Candidate = { memberId: string; name: string; points: number; longUncleared: boolean };

export type TaskPeople = {
  /** Claims waiting for a decision, in the order people are chosen. Empty once people are assigned. */
  claims: ClaimRow[];
  /** True once claims have closed, by the server's clock: the order is the one an officer confirms. */
  ranked: boolean;
  assignments: AssignmentRow[];
  /** Members who claimed it and were not chosen. */
  notSelected: { memberId: string; name: string }[];
  /** Members an officer can assign directly; only loaded for officers, when it is time to assign. */
  candidates: Candidate[];
  /** Why the viewer cannot claim it, or null when they can. */
  block: ClaimBlock | null;
  /** The task it repeats, and the ones that repeat it. */
  republishedFrom: LinkedTask | null;
  republishedAs: LinkedTask[];
  /** Places missed and not published again yet. */
  toRepublish: number;
};

export async function loadTaskPeople(task: Task, viewer: { memberId: string | null; canEdit: boolean }, rules: TaskRules): Promise<TaskPeople> {
  const now = new Date();
  const phase = taskPhase({ status: task.status as TaskStatus, claimsCloseAt: task.claimsCloseAt }, now);
  const [ranked, assignments, passed, block, candidates, original, again] = await Promise.all([
    task.status === "open" ? rankedClaims(prisma, task, now) : [],
    prisma.taskAssignment.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "asc" } }),
    prisma.taskClaim.findMany({ where: { taskId: task.id, status: "not_selected" }, orderBy: { claimedAt: "asc" } }),
    claimBlockFor(prisma, task, viewer.memberId, now),
    phase === "waiting" && viewer.canEdit ? assignableMembers(prisma, now) : [],
    task.republishedFromId ? prisma.task.findUnique({ where: { id: task.republishedFromId } }) : null,
    prisma.task.findMany({ where: { republishedFromId: task.id }, orderBy: { number: "asc" } }),
  ]);
  const missed = await Promise.all(assignments.map(async (a) => {
    if (!viewer.canEdit || !["active", "submitted"].includes(a.status)) return null;
    const nth = await missedInSeason(prisma, a.memberId, a.dueAt) + 1;
    return { nth, points: pointsForMissing(nth, rules) };
  }));
  const linked = (t: Task): LinkedTask => ({ id: t.id, number: t.number });
  const ids = [...ranked, ...assignments, ...passed].map((r) => r.memberId);
  const names = new Map((await prisma.member.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(id) ?? "?";

  return {
    claims: ranked.map(({ memberId, points, rank, selected, skipped, claimedAt }) =>
      ({ memberId, points, rank, selected, skipped, name: nameOf(memberId), claimedAt: claimedAt.toISOString() })),
    ranked: phase === "waiting",
    assignments: assignments.map((a, i) => ({
      id: a.id,
      version: a.version,
      memberId: a.memberId,
      name: nameOf(a.memberId),
      source: a.source as AssignmentRow["source"],
      points: a.points,
      status: a.status as AssignmentStatus,
      dueAt: a.dueAt.toISOString(),
      evidenceUrl: a.evidenceUrl,
      late: a.status !== "active" && a.submittedAt !== null && a.submittedAt > a.dueAt,
      note: !viewer.canEdit && a.memberId !== viewer.memberId ? null
        : a.status === "cancelled" ? a.resolveNote : a.status === "active" ? a.returnNote : null,
      missed: missed[i],
    })),
    notSelected: passed.map((c) => ({ memberId: c.memberId, name: nameOf(c.memberId) })),
    candidates,
    block,
    republishedFrom: original && linked(original),
    republishedAs: again.map(linked),
    toRepublish: Math.max(0, assignments.filter((a) => a.status === "missed").length
      - again.filter((t) => t.status !== "cancelled").reduce((sum, t) => sum + t.slots, 0)),
  };
}

/** The task a member has claimed or is doing, if any. */
export async function heldTaskId(memberId: string | null): Promise<string | null> {
  if (!memberId) return null;
  return (await prisma.taskHold.findUnique({ where: { id: memberId } }))?.taskId ?? null;
}
