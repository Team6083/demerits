// What every server action returns. Codes follow the team's API error codes (lower snake_case); the UI turns
// them into translated messages.

export type FieldError = { field: string; code: string };

export type ActionErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "missing_role"
  | "invalid_request"
  | "not_found"
  | "version_conflict"
  | "blocked_by_dependency"
  /** Kept by the Keycloak team sync (TEAM_SYNC_RULES): change it in Keycloak. */
  | "managed_by_sync"
  /** Someone has as many reports waiting for review as they may (REPORTS_WAITING_MAX). */
  | "too_many_reports"
  /** Someone may not claim a task; `reason` says why (ClaimBlock). */
  | "claim_refused"
  /** The people to assign are not the ones the officer was shown. */
  | "ranking_changed"
  /** The task's due time has passed, so nobody can be assigned to it any more. */
  | "task_overdue"
  /** Slack did not take a message; it can be sent again. */
  | "slack_failed"
  /** Officers cannot decide about their own part of a task. */
  | "own_task"
  /** A missed part cannot be reopened while its member has another task on hand. */
  | "member_busy"
  /** A season added since the task was published starts before it is due. */
  | "task_outside_season"
  /** A penalty or violation made by a task: changed from the task's page only. */
  | "managed_by_task"
  | "internal_error";

export type Blocker = { objectType: string; count: number };

export type ActionFailure = { ok: false; code: ActionErrorCode; fields?: FieldError[]; blockers?: Blocker[]; reason?: string };
export type ActionResult<T = undefined> = { ok: true; data: T } | ActionFailure;

export function ok(): ActionResult;
export function ok<T>(data: T): ActionResult<T>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}

export function fail(code: ActionErrorCode, extra: Omit<ActionFailure, "ok" | "code"> = {}): ActionFailure {
  return { ok: false, code, ...extra };
}
