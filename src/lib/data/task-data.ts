// What a task's page shows besides the task itself: who claimed it and in which order they would be chosen, who is
// doing it, and what the viewer can do. Points are worked out now, so the page and a confirmation right after agree.

import type { Task } from "@/generated/prisma";
import prisma from "../prisma";
import { type AssignmentStatus, type ClaimBlock, type RankedClaim, taskPhase, type TaskStatus } from "../tasks";
import { assignableMembers, claimBlockFor, rankedClaims } from "./tasks";

export type ClaimRow = Pick<RankedClaim, "memberId" | "points" | "rank" | "selected" | "skipped"> & { name: string; claimedAt: string };
export type AssignmentRow = {
  id: string;
  version: number;
  memberId: string;
  name: string;
  source: "claim" | "direct";
  points: number;
  status: AssignmentStatus;
};
export type Candidate = { memberId: string; name: string; points: number };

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
};

export async function loadTaskPeople(task: Task, viewer: { memberId: string | null; canEdit: boolean }): Promise<TaskPeople> {
  const now = new Date();
  const phase = taskPhase({ status: task.status as TaskStatus, claimsCloseAt: task.claimsCloseAt }, now);
  const [ranked, assignments, passed, block, candidates] = await Promise.all([
    task.status === "open" ? rankedClaims(prisma, task, now) : [],
    prisma.taskAssignment.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "asc" } }),
    prisma.taskClaim.findMany({ where: { taskId: task.id, status: "not_selected" }, orderBy: { claimedAt: "asc" } }),
    claimBlockFor(prisma, task, viewer.memberId, now),
    phase === "waiting" && viewer.canEdit ? assignableMembers(prisma, now) : [],
  ]);
  const ids = [...ranked, ...assignments, ...passed].map((r) => r.memberId);
  const names = new Map((await prisma.member.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]));
  const nameOf = (id: string) => names.get(id) ?? "?";

  return {
    claims: ranked.map(({ memberId, points, rank, selected, skipped, claimedAt }) =>
      ({ memberId, points, rank, selected, skipped, name: nameOf(memberId), claimedAt: claimedAt.toISOString() })),
    ranked: phase === "waiting",
    assignments: assignments.map((a) => ({
      id: a.id,
      version: a.version,
      memberId: a.memberId,
      name: nameOf(a.memberId),
      source: a.source as AssignmentRow["source"],
      points: a.points,
      status: a.status as AssignmentStatus,
    })),
    notSelected: passed.map((c) => ({ memberId: c.memberId, name: nameOf(c.memberId) })),
    candidates,
    block,
  };
}

/** The task a member has claimed or is doing, if any. */
export async function heldTaskId(memberId: string | null): Promise<string | null> {
  if (!memberId) return null;
  return (await prisma.taskHold.findUnique({ where: { id: memberId } }))?.taskId ?? null;
}
