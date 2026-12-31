"use server";

import { type ActionResult, fail } from "@/lib/action-result";
import { getTimeZone } from "@/lib/config";
import { dropSlack, resendSlack, sendQueuedSlack } from "@/lib/data/slack-messages";
import * as tasks from "@/lib/data/tasks";
import { adminAction, badVersion, isId, isVersion, officerAction, personAction } from "@/lib/server-action";
import { parseAssignInput, parseEvidenceInput, parseReasonInput, parseReportInput, parseReturnInput, parseTaskInput, parseTaskTextInput } from "@/lib/validation";

type Input = Record<string, unknown>;

// ---- Reports ----

export async function createReportAction(input: Input) {
  return personAction("createReport", async (person) => {
    const parsed = parseReportInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return withSlack(tasks.createReport(parsed.value, person, getTimeZone()));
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

/** Publishes a task; `source` says which report it comes from, or which task it repeats. */
export async function publishTaskAction(input: Input, source: tasks.TaskSource = {}) {
  return adminAction("publishTask", async (actor) => {
    const { report, republishedFrom } = source;
    if (republishedFrom !== undefined && !isId(republishedFrom)) return fail("not_found");
    if (report && !isId(report.id)) return fail("not_found");
    if (report && !isVersion(report.version)) return badVersion();
    const parsed = parseTaskInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return withSlack(tasks.publishTask(parsed.value, { ...(report ? { report: { id: report.id, version: report.version } } : {}), republishedFrom }, actor));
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
  return officerAction("cancelTask", async (officer) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseReasonInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return withSlack(tasks.cancelTask(id, version, parsed.value.reason, officer));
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
    return withSlack(tasks.assignTask(id, version, parsed.value, actor));
  });
}

// ---- Work and results ----

/** Hands in the caller's own work. */
export async function submitWorkAction(id: string, version: number, input: Input) {
  return personAction("submitWork", async (person) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseEvidenceInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.submitWork(id, version, parsed.value.evidenceUrl, person);
  });
}

export async function confirmWorkAction(id: string, version: number) {
  return officerAction("confirmWork", async (officer) => (!isId(id) ? fail("not_found") : isVersion(version) ? withSlack(tasks.confirmWork(id, version, officer)) : badVersion()));
}

export async function returnWorkAction(id: string, version: number, input: Input) {
  return officerAction("returnWork", async (officer) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseReturnInput(input, getTimeZone());
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return withSlack(tasks.returnWork(id, version, parsed.value, officer));
  });
}

export async function markMissedAction(id: string, version: number) {
  return officerAction("markMissed", async (officer) => (!isId(id) ? fail("not_found") : isVersion(version) ? tasks.markMissed(id, version, officer) : badVersion()));
}

export async function undoMissedAction(id: string, version: number) {
  return officerAction("undoMissed", async (officer) => (!isId(id) ? fail("not_found") : isVersion(version) ? tasks.undoMissed(id, version, officer) : badVersion()));
}

export async function cancelAssignmentAction(id: string, version: number, input: Input) {
  return officerAction("cancelAssignment", async (officer) => {
    if (!isId(id)) return fail("not_found");
    if (!isVersion(version)) return badVersion();
    const parsed = parseReasonInput(input);
    if (!parsed.ok) return fail("invalid_request", { fields: parsed.fields });
    return tasks.cancelAssignment(id, version, parsed.value.reason, officer);
  });
}

// ---- Slack ----

/** Sends the message a change queued, once it is saved. The change stands whether or not that works. */
async function withSlack<T>(change: Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const result = await change;
  if (result.ok) await sendQueuedSlack();
  return result;
}

export async function resendSlackAction(id: string) {
  return adminAction("resendSlack", async () => (isId(id) ? resendSlack(id) : fail("not_found")));
}

export async function dropSlackAction(id: string) {
  return adminAction("dropSlack", async () => (isId(id) ? dropSlack(id) : fail("not_found")));
}
