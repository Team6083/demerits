// What the overview reminds people of about tasks: members of the one they have on hand and those they can claim,
// officers of what waits for them. And a member's own history of tasks.

import { getTimeZone } from "../config";
import prisma from "../prisma";
import { daysBetween } from "../reminders";
import { dateFilter } from "../seasons";
import type { AssignmentStatus } from "../tasks";
import { getSettings } from "./records";
import { listUnsentSlack, type SlackKind } from "./slack-messages";
import { assignableMembers, outstandingPoints } from "./tasks";

export type MyTaskReminder = {
  id: string;
  title: string;
  /** claimed: claims are still open; waiting: an officer has yet to confirm; returned: there is more to do. */
  state: "claimed" | "waiting" | "selected" | "returned" | "submitted";
  dueAt: string;
  /** Calendar days until it is due; negative once that has passed. */
  days: number;
  overdue: boolean;
};

export type MemberTaskReminders = {
  mine: MyTaskReminder | null;
  /** Tasks they could claim now; 0 when they may not claim any. */
  claimable: number;
};

/** What to remind a member of. */
export async function loadMemberTaskReminders(memberId: string): Promise<MemberTaskReminders> {
  const now = new Date();
  const hold = await prisma.taskHold.findUnique({ where: { id: memberId } });
  if (!hold) {
    const [member, points] = await Promise.all([prisma.member.findUnique({ where: { id: memberId } }), outstandingPoints(prisma, now, [memberId])]);
    const may = member?.active && points(memberId).general > 0;
    return { mine: null, claimable: may ? await prisma.task.count({ where: { status: "open", claimsCloseAt: { gt: now } } }) : 0 };
  }
  const [task, assignment] = await Promise.all([
    prisma.task.findUnique({ where: { id: hold.taskId } }),
    prisma.taskAssignment.findFirst({ where: { taskId: hold.taskId, memberId, status: { in: ["active", "submitted"] } } }),
  ]);
  if (!task) return { mine: null, claimable: 0 };
  const dueAt = assignment?.dueAt ?? task.dueAt;
  const state = !assignment ? (task.claimsCloseAt > now ? "claimed" : "waiting")
    : assignment.status === "submitted" ? "submitted" : assignment.returnNote ? "returned" : "selected";
  return {
    mine: { id: task.id, title: task.title, state, dueAt: dueAt.toISOString(), days: daysBetween(now, dueAt, getTimeZone()), overdue: dueAt < now },
    claimable: 0,
  };
}

export type TaskLink = { id: string; title: string };

/** What waits for an officer. Leaves out their own work, which another officer has to decide about. */
export async function loadOfficerTaskReminders(memberId: string | null) {
  const now = new Date();
  const [reports, unassigned, going, unsent, assignable, settings] = await Promise.all([
    prisma.taskReport.findMany({ where: { status: "pending" }, select: { reviewBy: true } }),
    prisma.task.findMany({ where: { status: "open", claimsCloseAt: { lte: now } }, orderBy: { dueAt: "asc" }, select: { id: true, title: true, dueAt: true } }),
    prisma.taskAssignment.findMany({ where: { status: { in: ["active", "submitted"] } }, orderBy: { dueAt: "asc" } }),
    listUnsentSlack(),
    assignableMembers(prisma, now),
    getSettings(),
  ]);
  const links = (expired: boolean): TaskLink[] => unassigned.filter((t) => (t.dueAt <= now) === expired).map(({ id, title }) => ({ id, title }));
  const theirs = going.filter((a) => a.memberId !== memberId);
  const submitted = theirs.filter((a) => a.status === "submitted");
  const overdue = theirs.filter((a) => a.status === "active" && a.dueAt < now);
  const members = await prisma.member.findMany({ where: { id: { in: theirs.map((a) => a.memberId) } }, select: { id: true, active: true } });
  const left = theirs.filter((a) => members.find((m) => m.id === a.memberId)?.active === false);
  const ids = [...theirs, ...unsent].flatMap((r) => r.taskId ?? []);
  const titles = new Map((await prisma.task.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } })).map((t) => [t.id, t.title]));
  const tasksOf = (rows: { taskId: string | null }[]): TaskLink[] =>
    [...new Set(rows.flatMap((r) => r.taskId ?? []))].map((id) => ({ id, title: titles.get(id) ?? "?" }));

  return {
    reports: { count: reports.length, late: reports.filter((r) => r.reviewBy < now).length },
    waiting: links(false),
    /** Past their due time before anyone was confirmed: nobody can be assigned any more. */
    expired: links(true),
    submitted: { count: submitted.length, tasks: tasksOf(submitted) },
    overdue: { count: overdue.length, tasks: tasksOf(overdue) },
    /** People marked as inactive with a task in progress, which only an officer can cancel. */
    left: { count: left.length, tasks: tasksOf(left) },
    unsent: { count: unsent.length, tasks: tasksOf(unsent), reports: unsent.some((m) => m.kind === ("report_added" satisfies SlackKind)) },
    /** Members with general points older than the settings allow, whom an officer should and can assign directly. */
    longUncleared: { days: settings.unclearedDays, members: assignable.filter((m) => m.longUncleared).map((m) => ({ id: m.memberId, name: m.name })) },
  };
}

export type MemberTaskRow = {
  id: string;
  title: string;
  number: number;
  /** When they claimed it, or were assigned. */
  at: string;
  status: AssignmentStatus | "pending" | "not_selected" | "withdrawn";
};

/** The tasks a member claimed or was assigned in a season, newest first, and how many of them they missed. */
export async function loadMemberTasks(memberId: string, season: { from: Date | null; until: Date | null } | null): Promise<{ rows: MemberTaskRow[]; missed: number }> {
  const range = dateFilter(season);
  const [claims, assignments] = await Promise.all([
    prisma.taskClaim.findMany({ where: { memberId, claimedAt: range } }),
    prisma.taskAssignment.findMany({ where: { memberId, dueAt: range } }),
  ]);
  const tasks = await prisma.task.findMany({ where: { id: { in: [...claims, ...assignments].map((r) => r.taskId) } }, select: { id: true, title: true, number: true } });
  const rows = tasks.flatMap((task): MemberTaskRow[] => {
    const claim = claims.find((c) => c.taskId === task.id);
    const assignment = assignments.find((a) => a.taskId === task.id);
    const at = claim?.claimedAt ?? assignment?.createdAt;
    const status = assignment?.status ?? claim?.status;
    return at && status && status !== "selected" ? [{ ...task, at: at.toISOString(), status: status as MemberTaskRow["status"] }] : [];
  });
  return { rows: rows.sort((a, b) => b.at.localeCompare(a.at)), missed: assignments.filter((a) => a.status === "missed").length };
}
