"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { type ActionFailure, type ActionResult, fail } from "@/lib/action-result";
import { getTimeZone } from "@/lib/config";
import * as records from "@/lib/data/records";
import { logger } from "@/lib/logger";
import { requireAccountActor, requireAdminActor } from "@/lib/session";
import {
  parseChoiceInput, parseMemberInput, parseNewViolationsInput, parsePenaltyInput, parseSeasonInput, parseSettingsInput,
  parseViolationInput,
} from "@/lib/validation";

type Input = Record<string, unknown>;

type Account = { accountId: string; accountName: string; actor: string };

/** Runs a change after `check` allows it, refreshes every page, and never leaks internal errors. */
async function guarded<T, A extends { actor: string }>(
  name: string,
  check: () => Promise<A | ActionFailure>,
  run: (caller: A) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const caller = await check();
    if ("ok" in caller) return caller;
    const result = await run(caller);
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

/** For changes only admins may make. */
function adminAction<T>(name: string, run: (actor: string) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  return guarded(name, requireAdminActor, (caller) => run(caller.actor));
}

/** For what any team member may do about their own account. */
function accountAction<T>(name: string, run: (account: Account) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  return guarded(name, requireAccountActor, run);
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
  return adminAction("createMember", async (actor) => {
    const parsed = parseMemberInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createMember(parsed.value, actor);
  });
}

export async function updateMemberAction(id: string, version: number, input: Input) {
  return adminAction("updateMember", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseMemberInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateMember(id, version, parsed.value, actor);
  });
}

export async function deleteMemberAction(id: string, version: number) {
  return adminAction("deleteMember", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteMember(id, version, actor) : badVersion()));
}

// ---- Violations ----

/** Adds the same violation for one or more members (`memberIds`), one record each. */
export async function createViolationsAction(input: Input) {
  return adminAction("createViolations", async (actor) => {
    const parsed = parseNewViolationsInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createViolations(parsed.value, actor);
  });
}

export async function updateViolationAction(id: string, version: number, input: Input) {
  return adminAction("updateViolation", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseViolationInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateViolation(id, version, parsed.value, actor);
  });
}

export async function deleteViolationAction(id: string, version: number) {
  return adminAction("deleteViolation", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteViolation(id, version, actor) : badVersion()));
}

// ---- Penalties ----

export async function createPenaltyAction(input: Input) {
  return adminAction("createPenalty", async (actor) => {
    const parsed = parsePenaltyInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createPenalty(parsed.value, actor);
  });
}

export async function updatePenaltyAction(id: string, version: number, input: Input) {
  return adminAction("updatePenalty", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parsePenaltyInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updatePenalty(id, version, parsed.value, actor);
  });
}

export async function setPenaltyCompletedAction(id: string, version: number, completed: boolean) {
  return adminAction("setPenaltyCompleted", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    if (typeof completed !== "boolean") return fail("invalid_request", { fields: [{ field: "completed", code: "invalid" }] });
    return records.setPenaltyCompleted(id, version, completed, actor);
  });
}

export async function deletePenaltyAction(id: string, version: number) {
  return adminAction("deletePenalty", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deletePenalty(id, version, actor) : badVersion()));
}

// ---- Choices ----

export async function createChoiceAction(input: Input) {
  return adminAction("createChoice", async (actor) => {
    const parsed = parseChoiceInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createChoice(parsed.value.kind, parsed.value.label, actor);
  });
}

export async function deleteChoiceAction(id: string) {
  return adminAction("deleteChoice", async (actor) => (isId(id) ? records.deleteChoice(id, actor) : fail("not_found")));
}

// ---- Seasons ----

export async function createSeasonAction(input: Input) {
  return adminAction("createSeason", async (actor) => {
    const parsed = parseSeasonInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.createSeason(parsed.value, actor);
  });
}

export async function updateSeasonAction(id: string, version: number, input: Input) {
  return adminAction("updateSeason", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseSeasonInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateSeason(id, version, parsed.value, actor);
  });
}

export async function deleteSeasonAction(id: string, version: number) {
  return adminAction("deleteSeason", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteSeason(id, version, actor) : badVersion()));
}

// ---- Account links ----

/** The signed-in member says which member on the list they are; an admin approves it. */
export async function claimMemberAction(memberId: string) {
  return accountAction("claimMember", async ({ accountId, accountName, actor }) => {
    if (!isId(memberId)) return fail("invalid_request", { fields: [{ field: "memberId", code: memberId ? "invalid" : "required" }] });
    return records.claimMember({ accountId, accountName }, memberId, actor);
  });
}

export async function cancelClaimAction() {
  return accountAction("cancelClaim", async ({ accountId, actor }) => records.cancelClaim(accountId, actor));
}

export async function approveLinkAction(id: string, version: number) {
  return adminAction("approveLink", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.approveLink(id, version, actor) : badVersion()));
}

export async function deleteLinkAction(id: string, version: number) {
  return adminAction("deleteLink", async (actor) => (!isId(id) ? fail("not_found") : isVersion(version) ? records.deleteLink(id, version, actor) : badVersion()));
}

// ---- Settings ----

export async function updateSettingsAction(version: number, input: Input) {
  return adminAction("updateSettings", async (actor) => {
    // 0 means the settings were still the defaults.
    if (!Number.isInteger(version) || version < 0) return badVersion();
    const parsed = parseSettingsInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return records.updateSettings(version, parsed.value, actor);
  });
}
