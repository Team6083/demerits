// What server pages hand to client components: plain JSON, dates as RFC 3339 strings.

import type { AuditEntry, Choice, Penalty, Season, Violation } from "@/generated/prisma";
import type { TeamMember } from "./records";

/** A member of the team the page shows. `version` is the person's, `membershipVersion` their place in the team's. */
export type MemberDTO = Pick<TeamMember, "id" | "teamId" | "version" | "membershipVersion" | "name" | "position" | "group" | "note" | "active" | "synced">;
export type ViolationDTO = Pick<Violation, "id" | "teamId" | "version" | "number" | "memberId" | "reason" | "points" | "note"> & { occurredAt: string };
export type PenaltyDTO = Pick<Penalty, "id" | "teamId" | "version" | "number" | "memberId" | "supervisorId" | "task" | "points" | "completed" | "note"> & {
  scheduledOn: string;
};
export type ChoiceDTO = Pick<Choice, "id" | "label">;

export const toMemberDTO = ({ id, teamId, version, membershipVersion, name, position, group, note, active, synced }: TeamMember): MemberDTO =>
  ({ id, teamId, version, membershipVersion, name, position, group, note, active, synced });

export const toViolationDTO = ({ id, teamId, version, number, memberId, reason, points, note, occurredAt }: Violation): ViolationDTO =>
  ({ id, teamId, version, number, memberId, reason, points, note, occurredAt: occurredAt.toISOString() });

export const toPenaltyDTO = (p: Penalty): PenaltyDTO => ({
  id: p.id,
  teamId: p.teamId,
  version: p.version,
  number: p.number,
  memberId: p.memberId,
  supervisorId: p.supervisorId,
  task: p.task,
  points: p.points,
  completed: p.completed,
  note: p.note,
  scheduledOn: p.scheduledOn.toISOString(),
});

export const toChoiceDTO = ({ id, label }: Choice): ChoiceDTO => ({ id, label });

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
