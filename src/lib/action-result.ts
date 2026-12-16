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
  // The member's place in the team comes from their Keycloak groups or roles (TEAM_SYNC_RULES).
  | "managed_by_sync"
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
