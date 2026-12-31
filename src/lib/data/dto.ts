// What server pages hand to client components: plain JSON, dates as RFC 3339 strings.

import type { AuditEntry, Choice, Member, Penalty, Season, Task, TaskReport, Violation } from "@/generated/prisma";
import { type PointCategory, toPointCategory } from "../categories";
import type { ReportStatus, TaskStatus } from "../tasks";

export type MemberDTO = Pick<Member, "id" | "version" | "name" | "position" | "group" | "teams" | "note" | "active" | "synced">;
export type ViolationDTO = Pick<Violation, "id" | "version" | "number" | "memberId" | "reason" | "points" | "note" | "taskId"> & {
  category: PointCategory;
  occurredAt: string;
};
export type PenaltyDTO = Pick<Penalty, "id" | "version" | "number" | "memberId" | "supervisorId" | "task" | "points" | "completed" | "note" | "taskId"> & {
  category: PointCategory;
  scheduledOn: string;
};
export type ChoiceDTO = Pick<Choice, "id" | "label"> & { category: PointCategory };

export const toMemberDTO = ({ id, version, name, position, group, teams, note, active, synced }: Member): MemberDTO =>
  ({ id, version, name, position, group, teams, note, active, synced });

export const toViolationDTO = ({ id, version, number, memberId, reason, points, category, note, taskId, occurredAt }: Violation): ViolationDTO =>
  ({ id, version, number, memberId, reason, points, category: toPointCategory(category), note, taskId, occurredAt: occurredAt.toISOString() });

export const toPenaltyDTO = (p: Penalty): PenaltyDTO => ({
  id: p.id,
  version: p.version,
  number: p.number,
  memberId: p.memberId,
  supervisorId: p.supervisorId,
  task: p.task,
  points: p.points,
  category: toPointCategory(p.category),
  completed: p.completed,
  note: p.note,
  taskId: p.taskId,
  scheduledOn: p.scheduledOn.toISOString(),
});

export const toChoiceDTO = ({ id, label, category }: Choice): ChoiceDTO => ({ id, label, category: toPointCategory(category) });

export type SeasonDTO = Pick<Season, "id" | "version" | "name"> & {
  startsOn: string;
  /** End of the season (exclusive): the next season's start, or null for the latest. */
  until: string | null;
};

export const toSeasonDTO = (s: Season & { until: Date | null }): SeasonDTO =>
  ({ id: s.id, version: s.version, name: s.name, startsOn: s.startsOn.toISOString(), until: s.until?.toISOString() ?? null });

export type AuditChange = { field: string; from: unknown; to: unknown };

export type AuditDTO = Pick<AuditEntry, "id" | "actor" | "action" | "objectType" | "objectId"> & {
  at: string;
  changes: AuditChange[];
  /** Says which record the entry is about, even after the record is gone. */
  subject: { number?: number; name?: string; gone: boolean };
};

export type TaskDTO = Pick<Task, "id" | "version" | "number" | "title" | "description" | "standard" | "points" | "slots" | "claimCount" | "cancelReason"> & {
  publishedAt: string;
  claimsCloseAt: string;
  dueAt: string;
  status: TaskStatus;
};

export const toTaskDTO = (t: Task): TaskDTO => ({
  id: t.id,
  version: t.version,
  number: t.number,
  title: t.title,
  description: t.description,
  standard: t.standard,
  points: t.points,
  slots: t.slots,
  claimCount: t.claimCount,
  cancelReason: t.cancelReason,
  publishedAt: t.publishedAt.toISOString(),
  claimsCloseAt: t.claimsCloseAt.toISOString(),
  dueAt: t.dueAt.toISOString(),
  status: t.status as TaskStatus,
});

export type ReportDTO = Pick<TaskReport, "id" | "version" | "number" | "title" | "description" | "photoUrl" | "reporterName" | "declineReason"> & {
  createdAt: string;
  desiredBy: string;
  reviewBy: string;
  status: ReportStatus;
  /** The tasks it was published as. */
  tasks: Pick<TaskDTO, "id" | "number" | "title">[];
};

export const toReportDTO = (r: TaskReport, tasks: Task[]): ReportDTO => ({
  id: r.id,
  version: r.version,
  number: r.number,
  title: r.title,
  description: r.description,
  photoUrl: r.photoUrl,
  reporterName: r.reporterName,
  declineReason: r.declineReason,
  createdAt: r.createdAt.toISOString(),
  desiredBy: r.desiredBy.toISOString(),
  reviewBy: r.reviewBy.toISOString(),
  status: r.status as ReportStatus,
  tasks: tasks.filter((t) => t.reportId === r.id).map(({ id, number, title }) => ({ id, number, title })),
});
