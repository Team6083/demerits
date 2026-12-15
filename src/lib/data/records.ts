// Reads and writes of the app's records. Every change goes through a version check (optimistic concurrency) and
// leaves an audit entry. Callers check permissions first (src/lib/session.ts).

import type { Prisma } from "@/generated/prisma";
import { type ActionResult, fail, ok } from "../action-result";
import { diffChanges } from "../audit";
import prisma from "../prisma";
import type { ChoiceKind, MemberInput, PenaltyInput, ViolationInput } from "../validation";

const MEMBER_FIELDS = ["name", "position", "group", "note", "active"] as const;
const VIOLATION_FIELDS = ["occurredAt", "memberId", "reason", "points", "note"] as const;
const PENALTY_FIELDS = ["scheduledOn", "memberId", "supervisorId", "task", "points", "completed", "note"] as const;

type ObjectType = "member" | "violation" | "penalty" | "choice";

async function audit(
  tx: Prisma.TransactionClient,
  entry: { actor: string; action: "create" | "update" | "delete"; objectType: ObjectType; objectId: string; changes: unknown[] },
) {
  await tx.auditEntry.create({ data: { ...entry, changes: entry.changes as Prisma.InputJsonValue } });
}

/** The next human-facing number for violations or penalties, atomically. */
async function nextNumber(tx: Prisma.TransactionClient, name: "violation" | "penalty"): Promise<number> {
  const counter = await tx.counter.upsert({
    where: { id: name },
    create: { id: name, value: 1 },
    update: { value: { increment: 1 } },
  });
  return counter.value;
}

// ---- Reads ----

export function listMembers() {
  return prisma.member.findMany({ orderBy: [{ active: "desc" }, { group: "asc" }, { name: "asc" }] });
}

export function getMember(id: string) {
  return prisma.member.findUnique({ where: { id } });
}

export function listViolations(where: Prisma.ViolationWhereInput = {}) {
  return prisma.violation.findMany({ where, orderBy: [{ occurredAt: "desc" }, { number: "desc" }] });
}

export function listPenalties(where: Prisma.PenaltyWhereInput = {}) {
  return prisma.penalty.findMany({ where, orderBy: [{ scheduledOn: "desc" }, { number: "desc" }] });
}

export async function listChoices() {
  const choices = await prisma.choice.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] });
  return {
    violationReasons: choices.filter((c) => c.kind === "violation_reason"),
    penaltyTasks: choices.filter((c) => c.kind === "penalty_task"),
  };
}

// ---- Shared write helpers ----

/** Members referenced by a record must exist; inactive ones may stay on records that already name them. */
async function checkMembers(ids: (string | null)[], field: string[], keepIds: (string | null)[] = []) {
  const fields: { field: string; code: string }[] = [];
  for (const [i, id] of ids.entries()) {
    if (!id) continue;
    const member = await prisma.member.findUnique({ where: { id }, select: { active: true } });
    if (!member) fields.push({ field: field[i], code: "not_found" });
    else if (!member.active && keepIds[i] !== id) fields.push({ field: field[i], code: "inactive" });
  }
  return fields;
}

async function checkChoice(kind: ChoiceKind, label: string, field: string, keep?: string) {
  if (label === keep) return [];
  const exists = await prisma.choice.findUnique({ where: { kind_label: { kind, label } } });
  return exists ? [] : [{ field, code: "not_found" }];
}

/** Writes `data` only if `version` is still current; tells a missing record from a stale one. */
async function updateVersioned<T extends { id: string; version: number }>(
  objectType: ObjectType,
  before: T | null,
  version: number,
  after: Record<string, unknown>,
  fields: readonly string[],
  actor: string,
  write: (tx: Prisma.TransactionClient) => Promise<{ count: number }>,
): Promise<ActionResult> {
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");

  const changes = diffChanges(before as Record<string, unknown>, after, fields);
  // Nothing changed: no write, no new version, no audit entry.
  if (changes.length === 0) return ok();

  return prisma.$transaction(async (tx) => {
    const { count } = await write(tx);
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "update", objectType, objectId: before.id, changes });
    return ok();
  });
}

// ---- Members ----

export async function createMember(input: MemberInput, actor: string): Promise<ActionResult<{ id: string }>> {
  if (await prisma.member.findUnique({ where: { name: input.name } })) {
    return fail("invalid_request", { fields: [{ field: "name", code: "duplicate" }] });
  }
  return prisma.$transaction(async (tx) => {
    const member = await tx.member.create({ data: input });
    await audit(tx, { actor, action: "create", objectType: "member", objectId: member.id, changes: diffChanges(null, input, MEMBER_FIELDS) });
    return ok({ id: member.id });
  });
}

export async function updateMember(id: string, version: number, input: MemberInput, actor: string): Promise<ActionResult> {
  const before = await prisma.member.findUnique({ where: { id } });
  if (before && before.name !== input.name && await prisma.member.findUnique({ where: { name: input.name } })) {
    return fail("invalid_request", { fields: [{ field: "name", code: "duplicate" }] });
  }
  return updateVersioned("member", before, version, input, MEMBER_FIELDS, actor, (tx) =>
    tx.member.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

export async function deleteMember(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.member.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");

  const [violations, penalties, supervised] = await Promise.all([
    prisma.violation.count({ where: { memberId: id } }),
    prisma.penalty.count({ where: { memberId: id } }),
    prisma.penalty.count({ where: { supervisorId: id } }),
  ]);
  const blockers = [
    { objectType: "violation", count: violations },
    { objectType: "penalty", count: penalties + supervised },
  ].filter((b) => b.count > 0);
  if (blockers.length > 0) return fail("blocked_by_dependency", { blockers });

  return prisma.$transaction(async (tx) => {
    const { count } = await tx.member.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "member", objectId: id, changes: diffChanges(before, null, MEMBER_FIELDS) });
    return ok();
  });
}

// ---- Violations ----

export async function createViolation(input: ViolationInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = [
    ...await checkMembers([input.memberId], ["memberId"]),
    ...await checkChoice("violation_reason", input.reason, "reason"),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return prisma.$transaction(async (tx) => {
    const number = await nextNumber(tx, "violation");
    const violation = await tx.violation.create({ data: { ...input, number } });
    await audit(tx, { actor, action: "create", objectType: "violation", objectId: violation.id, changes: diffChanges(null, input, VIOLATION_FIELDS) });
    return ok({ id: violation.id });
  });
}

export async function updateViolation(id: string, version: number, input: ViolationInput, actor: string): Promise<ActionResult> {
  const before = await prisma.violation.findUnique({ where: { id } });
  const fields = [
    ...await checkMembers([input.memberId], ["memberId"], [before?.memberId ?? null]),
    ...await checkChoice("violation_reason", input.reason, "reason", before?.reason),
  ];
  if (before && fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned("violation", before, version, input, VIOLATION_FIELDS, actor, (tx) =>
    tx.violation.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

export async function deleteViolation(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.violation.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.violation.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "violation", objectId: id, changes: diffChanges(before, null, VIOLATION_FIELDS) });
    return ok();
  });
}

// ---- Penalties ----

export async function createPenalty(input: PenaltyInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = [
    ...await checkMembers([input.memberId, input.supervisorId], ["memberId", "supervisorId"]),
    ...await checkChoice("penalty_task", input.task, "task"),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return prisma.$transaction(async (tx) => {
    const number = await nextNumber(tx, "penalty");
    const penalty = await tx.penalty.create({ data: { ...input, number } });
    await audit(tx, { actor, action: "create", objectType: "penalty", objectId: penalty.id, changes: diffChanges(null, input, PENALTY_FIELDS) });
    return ok({ id: penalty.id });
  });
}

export async function updatePenalty(id: string, version: number, input: PenaltyInput, actor: string): Promise<ActionResult> {
  const before = await prisma.penalty.findUnique({ where: { id } });
  const fields = [
    ...await checkMembers(
      [input.memberId, input.supervisorId],
      ["memberId", "supervisorId"],
      [before?.memberId ?? null, before?.supervisorId ?? null],
    ),
    ...await checkChoice("penalty_task", input.task, "task", before?.task),
  ];
  if (before && fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned("penalty", before, version, input, PENALTY_FIELDS, actor, (tx) =>
    tx.penalty.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

/** Marks a penalty done or not done, keeping every other field. */
export async function setPenaltyCompleted(id: string, version: number, completed: boolean, actor: string): Promise<ActionResult> {
  const before = await prisma.penalty.findUnique({ where: { id } });
  return updateVersioned("penalty", before, version, { ...before, completed }, ["completed"], actor, (tx) =>
    tx.penalty.updateMany({ where: { id, version }, data: { completed, version: { increment: 1 } } }));
}

export async function deletePenalty(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.penalty.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.penalty.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "penalty", objectId: id, changes: diffChanges(before, null, PENALTY_FIELDS) });
    return ok();
  });
}

// ---- Choices ----

export async function createChoice(kind: ChoiceKind, label: string, actor: string): Promise<ActionResult> {
  if (await prisma.choice.findUnique({ where: { kind_label: { kind, label } } })) {
    return fail("invalid_request", { fields: [{ field: "label", code: "duplicate" }] });
  }
  const last = await prisma.choice.findFirst({ where: { kind }, orderBy: { sortOrder: "desc" } });
  return prisma.$transaction(async (tx) => {
    const choice = await tx.choice.create({ data: { kind, label, sortOrder: (last?.sortOrder ?? 0) + 1 } });
    await audit(tx, { actor, action: "create", objectType: "choice", objectId: choice.id, changes: diffChanges(null, { kind, label }, ["kind", "label"]) });
    return ok();
  });
}

/**
 * Removes a value from a picker. Records that already use it keep their text, so nothing blocks this; the value
 * just cannot be picked for new records.
 */
export async function deleteChoice(id: string, actor: string): Promise<ActionResult> {
  const before = await prisma.choice.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  return prisma.$transaction(async (tx) => {
    await tx.choice.delete({ where: { id } });
    await audit(tx, { actor, action: "delete", objectType: "choice", objectId: id, changes: diffChanges(before, null, ["kind", "label"]) });
    return ok();
  });
}
