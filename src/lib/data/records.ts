// Reads and writes of the app's records. Every change goes through a version check (optimistic concurrency) and
// leaves an audit entry. Callers check permissions first (src/lib/session.ts).
//
// Records belong to a team (src/lib/data/teams.ts): reads and writes take the team they are about, and a record of
// another team counts as not found.

import type { Prisma } from "@/generated/prisma";
import { type ActionResult, fail, ok } from "../action-result";
import { diffChanges } from "../audit";
import prisma from "../prisma";
import { DEFAULT_SETTINGS } from "../reminders";
import { counterId } from "../teams";
import type { ChoiceKind, MemberInput, NewViolationsInput, PenaltyInput, SeasonInput, SettingsInput, ViolationInput } from "../validation";
import type { TeamScope } from "./teams";

const MEMBER_FIELDS = ["name", "position", "group", "note", "active", "email"] as const;
const VIOLATION_FIELDS = ["occurredAt", "memberId", "reason", "points", "note"] as const;
const PENALTY_FIELDS = ["scheduledOn", "memberId", "supervisorId", "task", "points", "completed", "note"] as const;
const SEASON_FIELDS = ["name", "startsOn"] as const;
export const LINK_FIELDS = ["memberId", "accountName", "email"] as const;
const SETTINGS_FIELDS = ["warnPoints", "alertPoints", "dueSoonDays"] as const;
// Created and deleted records also note their number in the audit log, so the entry still says which one it was.
const NUMBERED = ["number"] as const;

export const OBJECT_TYPES = ["violation", "penalty", "member", "choice", "season", "link", "settings"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export async function audit(
  tx: Prisma.TransactionClient,
  entry: {
    actor: string;
    action: "create" | "update" | "delete";
    objectType: ObjectType;
    objectId: string;
    teamId?: string | null;
    changes: unknown[];
  },
) {
  await tx.auditEntry.create({ data: { ...entry, changes: entry.changes as Prisma.InputJsonValue } });
}

/** The team's next `count` human-facing numbers for violations or penalties, atomically and consecutive. */
async function nextNumbers(tx: Prisma.TransactionClient, team: TeamScope, kind: "violation" | "penalty", count: number): Promise<number[]> {
  const id = counterId(kind, team.id);
  const counter = await tx.counter.upsert({
    where: { id },
    create: { id, value: count },
    update: { value: { increment: count } },
  });
  return Array.from({ length: count }, (_, i) => counter.value - count + 1 + i);
}

// ---- Reads ----

/** A member as a team sees them: the person, with their place in the team. */
export type TeamMember = {
  id: string;
  teamId: string;
  version: number;
  name: string;
  note: string | null;
  email: string | null;
  membershipId: string;
  membershipVersion: number;
  position: string | null;
  group: string | null;
  active: boolean;
  /** In the team through their Keycloak groups or roles (TEAM_SYNC_RULES), so only Keycloak takes them out. */
  synced: boolean;
};

type MembershipWithMember = Prisma.MembershipGetPayload<{ include: { member: true } }>;

function toTeamMember({ member, ...m }: MembershipWithMember): TeamMember {
  return {
    id: member.id,
    teamId: m.teamId,
    version: member.version,
    name: member.name,
    note: member.note,
    email: member.email,
    membershipId: m.id,
    membershipVersion: m.version,
    position: m.position,
    group: m.group,
    active: m.active,
    synced: m.synced,
  };
}

const byActiveGroupName = (a: TeamMember, b: TeamMember) =>
  Number(b.active) - Number(a.active) || (a.group ?? "").localeCompare(b.group ?? "") || a.name.localeCompare(b.name);

/** The members of the team and of the teams below it (one row per team they are in), active first, by group and name. */
export async function listMembers(team: TeamScope): Promise<TeamMember[]> {
  const memberships = await prisma.membership.findMany({ where: { teamId: { in: team.viewTeamIds } }, include: { member: true } });
  return memberships.map(toTeamMember).sort(byActiveGroupName);
}

/** Everyone in the club by id and name, whatever their team, e.g. to name who a log entry is about. */
export function listAllMemberNames() {
  return prisma.member.findMany({ select: { id: true, name: true } });
}

export function getMember(id: string) {
  return prisma.member.findUnique({ where: { id } });
}

/** A member of the team, or null when they are not in it. */
export async function getTeamMember(team: TeamScope, id: string): Promise<TeamMember | null> {
  const membership = await prisma.membership.findUnique({
    where: { teamId_memberId: { teamId: team.id, memberId: id } },
    include: { member: true },
  });
  return membership ? toTeamMember(membership) : null;
}

/** The teams a person is in, the one they joined first first. */
export async function listMemberTeamIds(memberId: string): Promise<string[]> {
  const memberships = await prisma.membership.findMany({ where: { memberId }, select: { teamId: true }, orderBy: { createdAt: "asc" } });
  return memberships.map((m) => m.teamId);
}

/** Violations of the team and of the teams below it. */
export function listViolations(team: TeamScope, where: Prisma.ViolationWhereInput = {}) {
  return prisma.violation.findMany({ where: { ...where, teamId: { in: team.viewTeamIds } }, orderBy: [{ occurredAt: "desc" }, { number: "desc" }] });
}

/** Penalties of the team and of the teams below it. */
export function listPenalties(team: TeamScope, where: Prisma.PenaltyWhereInput = {}) {
  return prisma.penalty.findMany({ where: { ...where, teamId: { in: team.viewTeamIds } }, orderBy: [{ scheduledOn: "desc" }, { number: "desc" }] });
}

/** The team's own seasons. */
export function listSeasons(team: TeamScope) {
  return prisma.season.findMany({ where: { teamId: team.id }, orderBy: { startsOn: "asc" } });
}

/** The seasons of each team named, by team. */
export async function listSeasonsByTeam(teamIds: string[]) {
  const seasons = await prisma.season.findMany({ where: { teamId: { in: teamIds } }, orderBy: { startsOn: "asc" } });
  return Object.fromEntries(teamIds.map((id) => [id, seasons.filter((s) => s.teamId === id)]));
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
export function listOpenPenalties(team: TeamScope, where: Prisma.PenaltyWhereInput = {}) {
  return prisma.penalty.findMany({
    where: { ...where, teamId: { in: team.viewTeamIds }, completed: false },
    orderBy: [{ scheduledOn: "asc" }, { number: "asc" }],
  });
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

export function listLinks() {
  return prisma.accountLink.findMany({ orderBy: { createdAt: "desc" } });
}

/** Active members of the team and the teams below it that no account can link to yet, because they have no email. */
export async function countMembersWithoutEmail(team: TeamScope) {
  const memberships = await prisma.membership.findMany({
    select: { memberId: true },
    where: { teamId: { in: team.viewTeamIds }, active: true, member: { OR: [{ email: null }, { email: { isSet: false } }] } },
  });
  // A person in two of the teams is one person to give an email.
  return new Set(memberships.map((m) => m.memberId)).size;
}

/** The team's reminder settings, or the defaults (version 0) until an admin saves them. */
export async function getSettings(team: TeamScope) {
  return (await getSettingsByTeam([team.id]))[team.id];
}

/** The reminder settings of each team named, by team; the defaults (version 0) for a team that saved none. */
export async function getSettingsByTeam(teamIds: string[]) {
  const saved = await prisma.settings.findMany({ where: { teamId: { in: teamIds } } });
  return Object.fromEntries(teamIds.map((id) => {
    const found = saved.find((s) => s.teamId === id);
    if (!found) return [id, { version: 0, ...DEFAULT_SETTINGS }];
    const { version, warnPoints, alertPoints, dueSoonDays } = found;
    return [id, { version, warnPoints, alertPoints, dueSoonDays }];
  }));
}

/**
 * The violation reasons and penalty tasks the team's records may use: its own, then those of the teams above it.
 * A label a nearer team also has is offered once.
 */
export async function listChoices(team: TeamScope) {
  const found = await prisma.choice.findMany({ where: { teamId: { in: team.ruleTeamIds } }, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] });
  const distance = (c: { teamId: string }) => team.ruleTeamIds.indexOf(c.teamId);
  const seen = new Set<string>();
  const choices = [...found].sort((a, b) => distance(a) - distance(b)).filter((c) => {
    const key = `${c.kind}\u0000${c.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    violationReasons: choices.filter((c) => c.kind === "violation_reason"),
    penaltyTasks: choices.filter((c) => c.kind === "penalty_task"),
  };
}

// ---- Shared write helpers ----

/**
 * Members referenced by a record must be in the record's team; ones who left it may stay on records that already
 * name them.
 */
async function checkMembers(team: TeamScope, ids: (string | null)[], field: string[], keepIds: (string | null)[] = []) {
  const fields: { field: string; code: string }[] = [];
  for (const [i, id] of ids.entries()) {
    if (!id) continue;
    const membership = await prisma.membership.findUnique({
      where: { teamId_memberId: { teamId: team.id, memberId: id } },
      select: { active: true },
    });
    if (!membership) fields.push({ field: field[i], code: "not_found" });
    else if (!membership.active && keepIds[i] !== id) fields.push({ field: field[i], code: "inactive" });
  }
  return fields;
}

/** The label must be one the team's records may use (its own or a team's above it). */
async function checkChoice(team: TeamScope, kind: ChoiceKind, label: string, field: string, keep?: string) {
  if (label === keep) return [];
  const exists = await prisma.choice.findFirst({ where: { teamId: { in: team.ruleTeamIds }, kind, label } });
  return exists ? [] : [{ field, code: "not_found" }];
}

/** Writes `data` only if `version` is still current; tells a missing record from a stale one. */
async function updateVersioned<T extends { id: string; version: number }>(
  team: TeamScope | null,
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
    await audit(tx, { actor, action: "update", objectType, objectId: before.id, teamId: team?.id ?? null, changes });
    return ok();
  });
}

/** The record if it belongs to the team; one of another team is treated as missing. */
function inTeam<T extends { teamId: string }>(team: TeamScope, record: T | null): T | null {
  return record && record.teamId === team.id ? record : null;
}

/** Undoes a transaction whose second write found a stale version. */
class StaleVersion extends Error {}

// ---- Members ----

/** The name must be unique within the team and the email across the club; `except` is the member being edited. */
async function memberConflicts(team: TeamScope, input: MemberInput, except?: string) {
  const [byName, byEmail] = await Promise.all([
    prisma.membership.findFirst({ where: { teamId: team.id, member: { name: input.name }, NOT: except ? { memberId: except } : undefined } }),
    input.email ? prisma.member.findFirst({ where: { email: input.email } }) : null,
  ]);
  return [
    ...(byName ? [{ field: "name", code: "duplicate" }] : []),
    ...(byEmail && byEmail.id !== except ? [{ field: "email", code: "duplicate" }] : []),
  ];
}

const personOf = ({ name, note, email }: MemberInput) => ({ name, note, email });
const placeOf = ({ position, group, active }: MemberInput) => ({ position, group, active });

/** Adds a person to the club and to the team. */
export async function createMember(team: TeamScope, input: MemberInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = await memberConflicts(team, input);
  if (fields.length > 0) return fail("invalid_request", { fields });
  return prisma.$transaction(async (tx) => {
    const member = await tx.member.create({ data: personOf(input) });
    await tx.membership.create({ data: { ...placeOf(input), teamId: team.id, memberId: member.id } });
    await audit(tx, { actor, action: "create", objectType: "member", objectId: member.id, teamId: team.id, changes: diffChanges(null, input, MEMBER_FIELDS) });
    return ok({ id: member.id });
  });
}

/** Changes a member of the team: the person (`version`) and their place in the team (`membershipVersion`). */
export async function updateMember(
  team: TeamScope,
  id: string,
  versions: { version: number; membershipVersion: number },
  input: MemberInput,
  actor: string,
): Promise<ActionResult> {
  const before = await getTeamMember(team, id);
  if (!before) return fail("not_found");
  if (before.version !== versions.version || before.membershipVersion !== versions.membershipVersion) return fail("version_conflict");
  const fields = await memberConflicts(team, input, id);
  if (fields.length > 0) return fail("invalid_request", { fields });

  const changes = diffChanges(before, input, MEMBER_FIELDS);
  if (changes.length === 0) return ok();
  try {
    return await prisma.$transaction(async (tx) => {
      const person = await tx.member.updateMany({ where: { id, version: before.version }, data: { ...personOf(input), version: { increment: 1 } } });
      const place = await tx.membership.updateMany({
        where: { id: before.membershipId, version: before.membershipVersion },
        data: { ...placeOf(input), version: { increment: 1 } },
      });
      if (person.count === 0 || place.count === 0) throw new StaleVersion();
      await audit(tx, { actor, action: "update", objectType: "member", objectId: id, teamId: team.id, changes });
      return ok();
    });
  } catch (error) {
    if (error instanceof StaleVersion) return fail("version_conflict");
    throw error;
  }
}

/** The team's records that name a member, by kind; empty when there are none. */
export async function teamRecordsNaming(teamId: string, memberId: string) {
  const [violations, penalties, supervised] = await Promise.all([
    prisma.violation.count({ where: { teamId, memberId } }),
    prisma.penalty.count({ where: { teamId, memberId } }),
    prisma.penalty.count({ where: { teamId, supervisorId: memberId } }),
  ]);
  return [
    { objectType: "violation", count: violations },
    { objectType: "penalty", count: penalties + supervised },
  ].filter((b) => b.count > 0);
}

/**
 * Takes a member out of the team, unless the team still has records naming them (mark them inactive instead) or
 * Keycloak put them in it. A person left in no team is deleted, with any account linked to them.
 */
export async function deleteMember(team: TeamScope, id: string, membershipVersion: number, actor: string): Promise<ActionResult> {
  const before = await getTeamMember(team, id);
  if (!before) return fail("not_found");
  if (before.membershipVersion !== membershipVersion) return fail("version_conflict");
  if (before.synced) return fail("managed_by_sync");

  const blockers = await teamRecordsNaming(team.id, id);
  if (blockers.length > 0) return fail("blocked_by_dependency", { blockers });

  const [otherTeams, otherRecords, links] = await Promise.all([
    prisma.membership.count({ where: { memberId: id, NOT: { teamId: team.id } } }),
    Promise.all([
      prisma.violation.count({ where: { memberId: id } }),
      prisma.penalty.count({ where: { OR: [{ memberId: id }, { supervisorId: id }] } }),
    ]).then(([v, p]) => v + p),
    prisma.accountLink.findMany({ where: { memberId: id } }),
  ]);
  const deletePerson = otherTeams === 0 && otherRecords === 0;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.membership.deleteMany({ where: { id: before.membershipId, version: membershipVersion } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "member", objectId: id, teamId: team.id, changes: diffChanges(before, null, MEMBER_FIELDS) });
    if (!deletePerson) return ok();
    await tx.member.delete({ where: { id } });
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
export async function createViolations(team: TeamScope, input: NewViolationsInput, actor: string): Promise<ActionResult<{ ids: string[] }>> {
  const { memberIds, ...shared } = input;
  const memberFields = await checkMembers(team, memberIds, memberIds.map(() => "memberIds"));
  const fields = [
    // One message for the picker is enough, whichever member it is about.
    ...memberFields.slice(0, 1),
    ...await checkChoice(team, "violation_reason", shared.reason, "reason"),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return prisma.$transaction(async (tx) => {
    const numbers = await nextNumbers(tx, team, "violation", memberIds.length);
    const ids: string[] = [];
    for (const [i, memberId] of memberIds.entries()) {
      const data = { ...shared, memberId, number: numbers[i] };
      const violation = await tx.violation.create({ data: { ...data, teamId: team.id } });
      await audit(tx, { actor, action: "create", objectType: "violation", objectId: violation.id, teamId: team.id, changes: diffChanges(null, data, [...NUMBERED, ...VIOLATION_FIELDS]) });
      ids.push(violation.id);
    }
    return ok({ ids });
  });
}

export async function updateViolation(team: TeamScope, id: string, version: number, input: ViolationInput, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.violation.findUnique({ where: { id } }));
  const fields = [
    ...await checkMembers(team, [input.memberId], ["memberId"], [before?.memberId ?? null]),
    ...await checkChoice(team, "violation_reason", input.reason, "reason", before?.reason),
  ];
  if (before && fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned(team, "violation", before, version, input, VIOLATION_FIELDS, actor, (tx) =>
    tx.violation.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

export async function deleteViolation(team: TeamScope, id: string, version: number, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.violation.findUnique({ where: { id } }));
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.violation.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "violation", objectId: id, teamId: team.id, changes: diffChanges(before, null, [...NUMBERED, ...VIOLATION_FIELDS]) });
    return ok();
  });
}

// ---- Penalties ----

export async function createPenalty(team: TeamScope, input: PenaltyInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = [
    ...await checkMembers(team, [input.memberId, input.supervisorId], ["memberId", "supervisorId"]),
    ...await checkChoice(team, "penalty_task", input.task, "task"),
  ];
  if (fields.length > 0) return fail("invalid_request", { fields });

  return prisma.$transaction(async (tx) => {
    const [number] = await nextNumbers(tx, team, "penalty", 1);
    const data = { ...input, number };
    const penalty = await tx.penalty.create({ data: { ...data, teamId: team.id } });
    await audit(tx, { actor, action: "create", objectType: "penalty", objectId: penalty.id, teamId: team.id, changes: diffChanges(null, data, [...NUMBERED, ...PENALTY_FIELDS]) });
    return ok({ id: penalty.id });
  });
}

export async function updatePenalty(team: TeamScope, id: string, version: number, input: PenaltyInput, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.penalty.findUnique({ where: { id } }));
  const fields = [
    ...await checkMembers(
      team,
      [input.memberId, input.supervisorId],
      ["memberId", "supervisorId"],
      [before?.memberId ?? null, before?.supervisorId ?? null],
    ),
    ...await checkChoice(team, "penalty_task", input.task, "task", before?.task),
  ];
  if (before && fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned(team, "penalty", before, version, input, PENALTY_FIELDS, actor, (tx) =>
    tx.penalty.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

/** Marks a penalty done or not done, keeping every other field. */
export async function setPenaltyCompleted(team: TeamScope, id: string, version: number, completed: boolean, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.penalty.findUnique({ where: { id } }));
  return updateVersioned(team, "penalty", before, version, { ...before, completed }, ["completed"], actor, (tx) =>
    tx.penalty.updateMany({ where: { id, version }, data: { completed, version: { increment: 1 } } }));
}

export async function deletePenalty(team: TeamScope, id: string, version: number, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.penalty.findUnique({ where: { id } }));
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.penalty.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "penalty", objectId: id, teamId: team.id, changes: diffChanges(before, null, [...NUMBERED, ...PENALTY_FIELDS]) });
    return ok();
  });
}

// ---- Choices ----

export async function createChoice(team: TeamScope, kind: ChoiceKind, label: string, actor: string): Promise<ActionResult> {
  if (await prisma.choice.findUnique({ where: { teamId_kind_label: { teamId: team.id, kind, label } } })) {
    return fail("invalid_request", { fields: [{ field: "label", code: "duplicate" }] });
  }
  const last = await prisma.choice.findFirst({ where: { teamId: team.id, kind }, orderBy: { sortOrder: "desc" } });
  return prisma.$transaction(async (tx) => {
    const choice = await tx.choice.create({ data: { teamId: team.id, kind, label, sortOrder: (last?.sortOrder ?? 0) + 1 } });
    await audit(tx, { actor, action: "create", objectType: "choice", objectId: choice.id, teamId: team.id, changes: diffChanges(null, { kind, label }, ["kind", "label"]) });
    return ok();
  });
}

/**
 * Removes a value from a picker. Records that already use it keep their text, so nothing blocks this; the value
 * just cannot be picked for new records.
 */
export async function deleteChoice(team: TeamScope, id: string, actor: string): Promise<ActionResult> {
  // Only the team's own: those of the teams above it are theirs to remove.
  const before = inTeam(team, await prisma.choice.findUnique({ where: { id } }));
  if (!before) return fail("not_found");
  return prisma.$transaction(async (tx) => {
    await tx.choice.delete({ where: { id } });
    await audit(tx, { actor, action: "delete", objectType: "choice", objectId: id, teamId: team.id, changes: diffChanges(before, null, ["kind", "label"]) });
    return ok();
  });
}

// ---- Seasons ----

/** Name and start day must each be unique within the team; `except` is the season being edited. */
async function seasonConflicts(team: TeamScope, input: SeasonInput, except?: string) {
  const [byName, byStart] = await Promise.all([
    prisma.season.findUnique({ where: { teamId_name: { teamId: team.id, name: input.name } } }),
    prisma.season.findUnique({ where: { teamId_startsOn: { teamId: team.id, startsOn: input.startsOn } } }),
  ]);
  return [
    ...(byName && byName.id !== except ? [{ field: "name", code: "duplicate" }] : []),
    ...(byStart && byStart.id !== except ? [{ field: "startsOn", code: "duplicate" }] : []),
  ];
}

export async function createSeason(team: TeamScope, input: SeasonInput, actor: string): Promise<ActionResult<{ id: string }>> {
  const fields = await seasonConflicts(team, input);
  if (fields.length > 0) return fail("invalid_request", { fields });
  return prisma.$transaction(async (tx) => {
    const season = await tx.season.create({ data: { ...input, teamId: team.id } });
    await audit(tx, { actor, action: "create", objectType: "season", objectId: season.id, teamId: team.id, changes: diffChanges(null, input, SEASON_FIELDS) });
    return ok({ id: season.id });
  });
}

export async function updateSeason(team: TeamScope, id: string, version: number, input: SeasonInput, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.season.findUnique({ where: { id } }));
  const fields = before ? await seasonConflicts(team, input, id) : [];
  if (fields.length > 0) return fail("invalid_request", { fields });
  return updateVersioned(team, "season", before, version, input, SEASON_FIELDS, actor, (tx) =>
    tx.season.updateMany({ where: { id, version }, data: { ...input, version: { increment: 1 } } }));
}

/**
 * Removes a season. Records are kept: the dates it covered go to the season before it (or, for the first season,
 * to the one after it).
 */
export async function deleteSeason(team: TeamScope, id: string, version: number, actor: string): Promise<ActionResult> {
  const before = inTeam(team, await prisma.season.findUnique({ where: { id } }));
  if (!before) return fail("not_found");
  if (before.version !== version) return fail("version_conflict");
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.season.deleteMany({ where: { id, version } });
    if (count === 0) return fail("version_conflict");
    await audit(tx, { actor, action: "delete", objectType: "season", objectId: id, teamId: team.id, changes: diffChanges(before, null, SEASON_FIELDS) });
    return ok();
  });
}

// ---- Account links ----

export type AccountIdentity = { accountId: string; accountName: string; email: string | null };

/** Why a signed-in account is not linked to a member. */
export type LinkMiss = "no_email" | "not_listed" | "taken";

/**
 * The member a signed-in account is, linking it on its first visit the way the team's other apps do: an account
 * already linked is that member whatever its email now is; otherwise the member whose email equals the account's
 * verified email is linked to it, unless another account already has that member.
 */
export async function resolveAccountLink(account: AccountIdentity): Promise<{ memberId: string } | { miss: LinkMiss }> {
  const existing = await prisma.accountLink.findUnique({ where: { accountId: account.accountId } });
  if (existing) return { memberId: existing.memberId };
  if (!account.email) return { miss: "no_email" };

  const member = await prisma.member.findFirst({ where: { email: account.email.toLowerCase() } });
  if (!member) return { miss: "not_listed" };
  if (await prisma.accountLink.findFirst({ where: { memberId: member.id } })) return { miss: "taken" };

  const data = { accountId: account.accountId, accountName: account.accountName, email: account.email.toLowerCase(), memberId: member.id };
  try {
    await prisma.$transaction(async (tx) => {
      const link = await tx.accountLink.create({ data });
      await audit(tx, { actor: data.email, action: "create", objectType: "link", objectId: link.id, changes: diffChanges(null, data, LINK_FIELDS) });
    });
  } catch (error) {
    // Two first visits at once: the other one linked it.
    if ((error as { code?: string }).code !== "P2002") throw error;
  }
  const linked = await prisma.accountLink.findUnique({ where: { accountId: account.accountId } });
  return linked ? { memberId: linked.memberId } : { miss: "taken" };
}

/**
 * Unlinks the account from a member, e.g. after they moved to a new account. The member's email links again at
 * the next sign-in with it.
 */
export async function unlinkMember(memberId: string, actor: string): Promise<ActionResult> {
  const links = await prisma.accountLink.findMany({ where: { memberId } });
  if (links.length === 0) return fail("not_found");
  return prisma.$transaction(async (tx) => {
    for (const link of links) {
      await tx.accountLink.delete({ where: { id: link.id } });
      await audit(tx, { actor, action: "delete", objectType: "link", objectId: link.id, changes: diffChanges(link, null, LINK_FIELDS) });
    }
    return ok();
  });
}

// ---- Settings ----

/** Saves the team's reminder settings; version 0 means they were still the defaults. */
export async function updateSettings(team: TeamScope, version: number, input: SettingsInput, actor: string): Promise<ActionResult> {
  const saved = await prisma.settings.findUnique({ where: { teamId: team.id } });
  if (saved) {
    return updateVersioned(team, "settings", saved, version, input, SETTINGS_FIELDS, actor, (tx) =>
      tx.settings.updateMany({ where: { id: saved.id, version }, data: { ...input, version: { increment: 1 } } }));
  }
  if (version !== 0) return fail("version_conflict");
  const changes = diffChanges(DEFAULT_SETTINGS, input, SETTINGS_FIELDS);
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.settings.create({ data: { teamId: team.id, ...input } });
      await audit(tx, { actor, action: "update", objectType: "settings", objectId: created.id, teamId: team.id, changes });
      return ok();
    });
  } catch (error) {
    // Another admin saved the defaults away first.
    if ((error as { code?: string }).code === "P2002") return fail("version_conflict");
    throw error;
  }
}
