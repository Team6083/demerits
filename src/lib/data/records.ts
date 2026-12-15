// Reads and writes of the app's records. Every change goes through a version check (optimistic concurrency) and
// leaves an audit entry. Callers check permissions first (src/lib/session.ts).

import type { Prisma } from "@/generated/prisma";
import { type ActionResult, fail, ok } from "../action-result";
import { diffChanges } from "../audit";
import prisma from "../prisma";
import { DEFAULT_SETTINGS } from "../reminders";
import type { ChoiceKind, MemberInput, NewViolationsInput, PenaltyInput, SeasonInput, SettingsInput, ViolationInput } from "../validation";

const MEMBER_FIELDS = ["name", "position", "group", "note", "active"] as const;
const VIOLATION_FIELDS = ["occurredAt", "memberId", "reason", "points", "note"] as const;
const PENALTY_FIELDS = ["scheduledOn", "memberId", "supervisorId", "task", "points", "completed", "note"] as const;
const SEASON_FIELDS = ["name", "startsOn"] as const;
const LINK_FIELDS = ["memberId", "accountName", "approved"] as const;
const SETTINGS_FIELDS = ["warnPoints", "alertPoints", "dueSoonDays"] as const;
const SETTINGS_ID = "app";
// Created and deleted records also note their number in the audit log, so the entry still says which one it was.
const NUMBERED = ["number"] as const;

export const OBJECT_TYPES = ["violation", "penalty", "member", "choice", "season", "link", "settings"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

async function audit(
  tx: Prisma.TransactionClient,
  entry: { actor: string; action: "create" | "update" | "delete"; objectType: ObjectType; objectId: string; changes: unknown[] },
) {
  await tx.auditEntry.create({ data: { ...entry, changes: entry.changes as Prisma.InputJsonValue } });
}

/** The next `count` human-facing numbers for violations or penalties, atomically and consecutive. */
async function nextNumbers(tx: Prisma.TransactionClient, name: "violation" | "penalty", count: number): Promise<number[]> {
  const counter = await tx.counter.upsert({
    where: { id: name },
    create: { id: name, value: count },
    update: { value: { increment: count } },
  });
  return Array.from({ length: count }, (_, i) => counter.value - count + 1 + i);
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

export function listSeasons() {
  return prisma.season.findMany({ orderBy: { startsOn: "asc" } });
}

/** One page of the audit log, newest first. */
export async function listAudit(options: { page: number; pageSize: number; objectType?: ObjectType }) {
  const where = options.objectType ? { objectType: options.objectType } : {};
  const [entries, total] = await Promise.all([
    prisma.auditEntry.findMany({
      where,
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    prisma.auditEntry.count({ where }),
  ]);
  return { entries, total };
}

/** Penalties not yet marked done, from every season: an overdue one still needs doing after its season ends. */
export function listOpenPenalties(where: Prisma.PenaltyWhereInput = {}) {
  return prisma.penalty.findMany({ where: { ...where, completed: false }, orderBy: [{ scheduledOn: "asc" }, { number: "asc" }] });
}

/**
 * Violations and penalties added since `since`, by id. Read from the audit log, so records brought in by the
 * spreadsheet import (actor `import:…`) do not count as new.
 */
export async function listRecentlyAdded(since: Date): Promise<Set<string>> {
  const entries = await prisma.auditEntry.findMany({
    where: { action: "create", objectType: { in: ["violation", "penalty"] }, at: { gte: since }, NOT: { actor: { startsWith: "import:" } } },
    select: { objectId: true },
  });
  return new Set(entries.map((e) => e.objectId));
}

export function getLinkForAccount(accountId: string) {
  return prisma.accountLink.findUnique({ where: { accountId } });
}

/** Waiting requests first, then the approved links, newest first in each. */
export function listLinks() {
  return prisma.accountLink.findMany({ orderBy: [{ approved: "asc" }, { createdAt: "desc" }] });
}

export function countPendingLinks() {
  return prisma.accountLink.count({ where: { approved: false } });
}

/** The reminder settings, or the defaults (version 0) until an admin saves them. */
export async function getSettings() {
  const saved = await prisma.settings.findUnique({ where: { id: SETTINGS_ID } });
  if (!saved) return { version: 0, ...DEFAULT_SETTINGS };
  const { version, warnPoints, alertPoints, dueSoonDays } = saved;
  return { version, warnPoints, alertPoints, dueSoonDays };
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

  const links = await prisma.accountLink.findMany({ where: { memberId: id } });
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.member.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "member", objectId: id, changes: diffChanges(before, null, MEMBER_FIELDS) });
    // Accounts that said they were this member no longer point anywhere.
    for (const link of links) {
      await tx.accountLink.delete({ where: { id: link.id } });
      await audit(tx, { actor, action: "delete", objectType: "link", objectId: link.id, changes: diffChanges(link, null, LINK_FIELDS) });
    }
    return ok();
  });
}

// ---- Violations ----

/** Adds the same violation for each member named, one record and one audit entry each, all or nothing. */
export async function createViolations(input: NewViolationsInput, actor: string): Promise<ActionResult<{ ids: string[] }>> {
  const { memberIds, ...shared } = input;
  const memberFields = await checkMembers(memberIds, memberIds.map(() => "memberIds"));
  const fields = [
    // One message for the picker is enough, whichever member it is about.
    ...memberFields.slice(0, 1),
    ...await checkChoice("violation_reason", shared.reason, "reason"),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return prisma.$transaction(async (tx) => {
    const numbers = await nextNumbers(tx, "violation", memberIds.length);
    const ids: string[] = [];
    for (const [i, memberId] of memberIds.entries()) {
      const data = { ...shared, memberId, number: numbers[i] };
      const violation = await tx.violation.create({ data });
      await audit(tx, { actor, action: "create", objectType: "violation", objectId: violation.id, changes: diffChanges(null, data, [...NUMBERED, ...VIOLATION_FIELDS]) });
      ids.push(violation.id);
    }
    return ok({ ids });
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
    await audit(tx, { actor, action: "delete", objectType: "violation", objectId: id, changes: diffChanges(before, null, [...NUMBERED, ...VIOLATION_FIELDS]) });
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
    const [number] = await nextNumbers(tx, "penalty", 1);
    const data = { ...input, number };
    const penalty = await tx.penalty.create({ data });
    await audit(tx, { actor, action: "create", objectType: "penalty", objectId: penalty.id, changes: diffChanges(null, data, [...NUMBERED, ...PENALTY_FIELDS]) });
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
    await audit(tx, { actor, action: "delete", objectType: "penalty", objectId: id, changes: diffChanges(before, null, [...NUMBERED, ...PENALTY_FIELDS]) });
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

// ---- Seasons ----

/** Name and start day must each be unique; `except` is the season being edited. */
async function seasonConflicts(input: SeasonInput, except?: string) {
  const [byName, byStart] = await Promise.all([
    prisma.season.findUnique({ where: { name: input.name } }),
    prisma.season.findUnique({ where: { startsOn: input.startsOn } }),
  ]);
  return [
    ...(byName && byName.id !== except ? [{ field: "name", code: "duplicate" }] : []),
    ...(byStart && byStart.id !== except ? [{ field: "startsOn", code: "duplicate" }] : []),
  ];
}

export async function createSeason(input: SeasonInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = await seasonConflicts(input);
  if (fields.length > 0) return fail("invalid_request", { fields });
  return prisma.$transaction(async (tx) => {
    const season = await tx.season.create({ data: input });
    await audit(tx, { actor, action: "create", objectType: "season", objectId: season.id, changes: diffChanges(null, input, SEASON_FIELDS) });
    return ok({ id: season.id });
  });
}

export async function updateSeason(id: string, version: number, input: SeasonInput, actor: string): Promise<ActionResult> {
  const before = await prisma.season.findUnique({ where: { id } });
  const fields = before ? await seasonConflicts(input, id) : [];
  if (fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned("season", before, version, input, SEASON_FIELDS, actor, (tx) =>
    tx.season.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

/**
 * Removes a season. Records are kept: the dates it covered go to the season before it (or, for the first season,
 * to the one after it).
 */
export async function deleteSeason(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.season.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.season.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "season", objectId: id, changes: diffChanges(before, null, SEASON_FIELDS) });
    return ok();
  });
}

// ---- Account links ----

/** A member already taken by another approved account, as a field error. */
async function memberTaken(memberId: string, exceptLinkId?: string) {
  const taken = await prisma.accountLink.findFirst({ where: { memberId, approved: true, ...(exceptLinkId ? { NOT: { id: exceptLinkId } } : {}) } });
  return taken ? [{ field: "memberId", code: "taken" }] : [];
}

/** A signed-in account says which member it is. It waits for an admin to approve it. */
export async function claimMember(
  account: { accountId: string; accountName: string },
  memberId: string,
  actor: string,
): Promise<ActionResult> {
  if (await prisma.accountLink.findUnique({ where: { accountId: account.accountId } })) {
    return fail("invalid_request", { fields: [{ field: "account", code: "duplicate" }] });
  }
  const fields = [...await checkMembers([memberId], ["memberId"])];
  if (fields.length === 0) fields.push(...await memberTaken(memberId));
  if (fields.length > 0) return fail("invalid_request", { fields });

  const data = { ...account, memberId, approved: false };
  return prisma.$transaction(async (tx) => {
    const link = await tx.accountLink.create({ data });
    await audit(tx, { actor, action: "create", objectType: "link", objectId: link.id, changes: diffChanges(null, data, LINK_FIELDS) });
    return ok();
  });
}

/** Withdraws the account's own request while it still waits for approval. */
export async function cancelClaim(accountId: string, actor: string): Promise<ActionResult> {
  const before = await prisma.accountLink.findUnique({ where: { accountId } });
  if (!before || before.approved) return fail("not_found");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.accountLink.deleteMany({ where: { id: before.id, version: before.version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "link", objectId: before.id, changes: diffChanges(before, null, LINK_FIELDS) });
    return ok();
  });
}

export async function approveLink(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.accountLink.findUnique({ where: { id } });
  const fields = before ? await memberTaken(before.memberId, id) : [];
  if (fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned("link", before, version, { ...before, approved: true }, ["approved"], actor, (tx) =>
    tx.accountLink.updateMany({ where: { id, version }, data: { approved: true, version: { increment: 1 } } }));
}

/** Turns down a request, or undoes an approved link. The account can then ask again. */
export async function deleteLink(id: string, version: number, actor: string): Promise<ActionResult> {
  const before = await prisma.accountLink.findUnique({ where: { id } });
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.accountLink.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "link", objectId: id, changes: diffChanges(before, null, LINK_FIELDS) });
    return ok();
  });
}

// ---- Settings ----

/** Saves the reminder settings; version 0 means they were still the defaults. */
export async function updateSettings(version: number, input: SettingsInput, actor: string): Promise<ActionResult> {
  const saved = await prisma.settings.findUnique({ where: { id: SETTINGS_ID } });
  if (saved) {
    return updateVersioned("settings", saved, version, input, SETTINGS_FIELDS, actor, (tx) =>
      tx.settings.updateMany({ where: { id: SETTINGS_ID, version }, data: { ...input, version: { increment: 1 } } }));
  }
  if (version !== 0) return fail("version_conflict");
  const changes = diffChanges(DEFAULT_SETTINGS, input, SETTINGS_FIELDS);
  return prisma.$transaction(async (tx) => {
    await tx.settings.create({ data: { id: SETTINGS_ID, ...input } });
    await audit(tx, { actor, action: "update", objectType: "settings", objectId: SETTINGS_ID, changes });
    return ok();
  });
}
