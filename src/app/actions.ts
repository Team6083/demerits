"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { type ActionResult, fail } from "@/lib/action-result";
import { getTimeZone } from "@/lib/config";
import * as records from "@/lib/data/records";
import { getCurrentTeam, type TeamScope } from "@/lib/data/teams";
import { logger } from "@/lib/logger";
import { requireAdminActor } from "@/lib/session";
import {
  parseChoiceInput, parseMemberInput, parseNewViolationsInput, parsePenaltyInput, parseSeasonInput, parseSettingsInput,
  parseViolationInput,
} from "@/lib/validation";

type Input = Record<string, unknown>;

/**
 * Checks the caller is an admin, runs the change on the team the app shows, refreshes every page, and never leaks
 * internal errors.
 */
async function adminAction<T>(name: string, run: (actor: string, team: TeamScope) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    const actor = await requireAdminActor();
    if ("ok" in actor) return actor;
    const result = await run(actor.actor, await getCurrentTeam());
    if (result.ok) revalidatePath("/", "layout");
    else logger.info({ action: name, code: result.code }, "action refused");
    return result;
  } catch (error) {
    unstable_rethrow(error);
    const code = (error as { code?: unknown })?.code;
    logger.error({ action: name, err: error instanceof Error ? error.name : "unknown", code: typeof code === "string" ? code : undefined }, "action failed");
    return fail("internal_error");
  }
}

function isVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{24}$/.test(value);
}

function badVersion() {
  return fail("invalid_request", { fields: [{ field: "version", code: "invalid" }] });
}

// ---- Members ----

export async function createMemberAction(input: Input) {
  return adminAction("createMember", async (actor, team) => {
    const parsed = parseMemberInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createMember(team, parsed.value, actor);
  });
}

/** `version` is the person's, `membershipVersion` their place in the team's, as the page read them. */
export async function updateMemberAction(id: string, versions: { version: number; membershipVersion: number }, input: Input) {
  return adminAction("updateMember", async (actor, team) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(versions?.version) || !isVersion(versions?.membershipVersion)) return badVersion();
    const parsed = parseMemberInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    const { version, membershipVersion } = versions;
    return records.updateMember(team, id, { version, membershipVersion }, parsed.value, actor);
  });
}

/** Takes the member out of the team; `membershipVersion` is their place in the team's version. */
export async function deleteMemberAction(id: string, membershipVersion: number) {
  return adminAction("deleteMember", async (actor, team) => (!isId(id) ? fail("not_found") : isVersion(membershipVersion) ? records.deleteMember(team, id, membershipVersion, actor) : badVersion()));
}

// ---- Violations ----

/** Adds the same violation for one or more members (`memberIds`), one record each. */
export async function createViolationsAction(input: Input) {
  return adminAction("createViolations", async (actor, team) => {
    const parsed = parseNewViolationsInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createViolations(team, parsed.value, actor);
  });
}

export async function updateViolationAction(id: string, version: number, input: Input) {
  return adminAction("updateViolation", async (actor, team) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseViolationInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateViolation(team, id, version, parsed.value, actor);
  });
}

export async function deleteViolationAction(id: string, version: number) {
  return adminAction("deleteViolation", async (actor, team) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteViolation(team, id, version, actor) : badVersion()));
}

// ---- Penalties ----

export async function createPenaltyAction(input: Input) {
  return adminAction("createPenalty", async (actor, team) => {
    const parsed = parsePenaltyInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createPenalty(team, parsed.value, actor);
  });
}

export async function updatePenaltyAction(id: string, version: number, input: Input) {
  return adminAction("updatePenalty", async (actor, team) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parsePenaltyInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updatePenalty(team, id, version, parsed.value, actor);
  });
}

export async function setPenaltyCompletedAction(id: string, version: number, completed: boolean) {
  return adminAction("setPenaltyCompleted", async (actor, team) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    if (typeof completed !== "boolean") return fail("invalid_request", { fields: [{ field: "completed", code: "invalid" }] });
    return records.setPenaltyCompleted(team, id, version, completed, actor);
  });
}

export async function deletePenaltyAction(id: string, version: number) {
  return adminAction("deletePenalty", async (actor, team) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deletePenalty(team, id, version, actor) : badVersion()));
}

// ---- Choices ----

export async function createChoiceAction(input: Input) {
  return adminAction("createChoice", async (actor, team) => {
    const parsed = parseChoiceInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createChoice(team, parsed.value.kind, parsed.value.label, actor);
  });
}

export async function deleteChoiceAction(id: string) {
  return adminAction("deleteChoice", async (actor, team) => (isId(id) ? records.deleteChoice(team, id, actor) : fail("not_found")));
}

// ---- Seasons ----

export async function createSeasonAction(input: Input) {
  return adminAction("createSeason", async (actor, team) => {
    const parsed = parseSeasonInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createSeason(team, parsed.value, actor);
  });
}

export async function updateSeasonAction(id: string, version: number, input: Input) {
  return adminAction("updateSeason", async (actor, team) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseSeasonInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateSeason(team, id, version, parsed.value, actor);
  });
}

export async function deleteSeasonAction(id: string, version: number) {
  return adminAction("deleteSeason", async (actor, team) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteSeason(team, id, version, actor) : badVersion()));
}

// ---- Account links ----

/** Unlinks a member's sign-in account; their email links again at the next sign-in with it. */
export async function unlinkMemberAction(memberId: string) {
  return adminAction("unlinkMember", async (actor) => (isId(memberId) ? records.unlinkMember(memberId, actor) : fail("not_found")));
}

// ---- Settings ----

export async function updateSettingsAction(version: number, input: Input) {
  return adminAction("updateSettings", async (actor, team) => {
    // 0 means the settings were still the defaults.
    if (!Number.isInteger(version) || version < 0) return badVersion();
    const parsed = parseSettingsInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateSettings(team, version, parsed.value, actor);
  });
}
