"use server";

import { fail } from "@/lib/action-result";
import { getTimeZone } from "@/lib/config";
import * as tasks from "@/lib/data/tasks";
import { adminAction, badVersion, isId, isVersion, personAction } from "@/lib/server-action";
import { parseAssignInput, parseReasonInput, parseReportInput, parseTaskInput, parseTaskTextInput } from "@/lib/validation";

type Input = Record<string, unknown>;

// ---- Reports ----

export async function createReportAction(input: Input) {
  return personAction("createReport", async (person) => {
    const parsed = parseReportInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.createReport(parsed.value, person, getTimeZone());
  });
}

export async function withdrawReportAction(id: string, version: number) {
  return personAction("withdrawReport", async (person) => (!isId(id) ? fail("not_found") : isVersion(version) ? tasks.withdrawReport(id, version, person) : badVersion()));
}

export async function declineReportAction(id: string, version: number, input: Input) {
  return adminAction("declineReport", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseReasonInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.declineReport(id, version, parsed.value.reason, actor);
  });
}

// ---- Tasks ----

/** Publishes a task; `report` is the report it comes from, as the officer saw it. */
export async function publishTaskAction(input: Input, report?: { id: string; version: number }) {
  return adminAction("publishTask", async (actor) => {
    if (report && !isId(report.id)) return fail("not_found");
    if (report && !isVersion(report.version)) return badVersion();
    const parsed = parseTaskInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.publishTask(parsed.value, report ? { report: { id: report.id, version: report.version } } : {}, actor);
  });
}

export async function updateTaskTextAction(id: string, version: number, input: Input) {
  return adminAction("updateTaskText", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseTaskTextInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.updateTaskText(id, version, parsed.value, actor);
  });
}

export async function cancelTaskAction(id: string, version: number, input: Input) {
  return adminAction("cancelTask", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseReasonInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.cancelTask(id, version, parsed.value.reason, actor);
  });
}

// ---- Claims ----

/** Claims a task for the member the caller's account is linked to. */
export async function claimTaskAction(id: string) {
  return personAction("claimTask", async (person) => (isId(id) ? tasks.claimTask(id, person) : fail("not_found")));
}

export async function withdrawClaimAction(id: string) {
  return personAction("withdrawClaim", async (person) => (isId(id) ? tasks.withdrawClaim(id, person) : fail("not_found")));
}

/** Confirms who does the task. */
export async function assignTaskAction(id: string, version: number, input: Input) {
  return adminAction("assignTask", async (actor) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseAssignInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.assignTask(id, version, parsed.value, actor);
  });
}
