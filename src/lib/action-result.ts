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
  | "internal_error";

export type Blocker = { objectType: string; count: number };

export type ActionFailure = { ok: false; code: ActionErrorCode; fields?: FieldError[]; blockers?: Blocker[] };
export type ActionResult<T = undefined> = { ok: true; data: T } | ActionFailure;

export function ok(): ActionResult;
export function ok<T>(data: T): ActionResult<T>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}

export function fail(code: ActionErrorCode, extra: Omit<ActionFailure, "ok" | "code"> = {}): ActionFailure {
  return { ok: false, code, ...extra };
}
