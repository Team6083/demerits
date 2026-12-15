// What server pages hand to client components: plain JSON, dates as RFC 3339 strings.

import type { Choice, Member, Penalty, Violation } from "@/generated/prisma";

export type MemberDTO = Pick<Member, "id" | "version" | "name" | "position" | "group" | "note" | "active">;
export type ViolationDTO = Pick<Violation, "id" | "version" | "number" | "memberId" | "reason" | "points" | "note"> & { occurredAt: string };
export type PenaltyDTO = Pick<Penalty, "id" | "version" | "number" | "memberId" | "supervisorId" | "task" | "points" | "completed" | "note"> & {
  scheduledOn: string;
};
export type ChoiceDTO = Pick<Choice, "id" | "label">;

export const toMemberDTO = ({ id, version, name, position, group, note, active }: Member): MemberDTO =>
  ({ id, version, name, position, group, note, active });

export const toViolationDTO = ({ id, version, number, memberId, reason, points, note, occurredAt }: Violation): ViolationDTO =>
  ({ id, version, number, memberId, reason, points, note, occurredAt: occurredAt.toISOString() });

export const toPenaltyDTO = (p: Penalty): PenaltyDTO => ({
  id: p.id,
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
