// Checks what forms send to server actions and reports problems with the team's field error codes
// (required, invalid, too_long, out_of_range, surrounding_whitespace, unknown_field).

import type { FieldError } from "./action-result";
import { parseLocalDateTime } from "./zoned-time";

export const NAME_MAX = 50;
export const LABEL_MAX = 100;
export const NOTE_MAX = 500;
export const POINTS_MAX = 100;

type Input = Record<string, unknown>;
type Result<T> = { ok: true; value: T } | { ok: false; fields: FieldError[] };

class Checker {
  readonly fields: FieldError[] = [];
  constructor(private readonly input: Input, allowed: readonly string[]) {
    for (const key of Object.keys(input)) {
      if (!allowed.includes(key)) this.fields.push({ field: key, code: "unknown_field" });
    }
  }

  private error(field: string, code: string) {
    this.fields.push({ field, code });
  }

  /** A name-like text: no surrounding whitespace (the server never trims it silently). */
  text(field: string, opts: { required: true; max: number }): string;
  text(field: string, opts: { required?: false; max: number }): string | null;
  text(field: string, opts: { required?: boolean; max: number }): string | null {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      if (opts.required) this.error(field, "required");
      return null;
    }
    if (typeof value !== "string") {
      this.error(field, "invalid");
      return null;
    }
    if (value.trim() !== value) this.error(field, "surrounding_whitespace");
    else if (value.length > opts.max) this.error(field, "too_long");
    return value;
  }

  id(field: string, opts: { required: true }): string;
  id(field: string, opts: { required?: false }): string | null;
  id(field: string, opts: { required?: boolean }): string | null {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      if (opts.required) this.error(field, "required");
      return null;
    }
    if (typeof value !== "string" || !/^[0-9a-f]{24}$/.test(value)) {
      this.error(field, "invalid");
      return null;
    }
    return value;
  }

  points(field: string): number {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      this.error(field, "required");
      return 0;
    }
    const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isInteger(n)) this.error(field, "invalid");
    else if (n < 1 || n > POINTS_MAX) this.error(field, "out_of_range");
    return n;
  }

  bool(field: string): boolean {
    const value = this.input[field];
    if (value === undefined) return false;
    if (typeof value !== "boolean") this.error(field, "invalid");
    return value === true;
  }

  instant(field: string, timeZone: string): Date {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      this.error(field, "required");
      return new Date(NaN);
    }
    const parsed = typeof value === "string" ? parseLocalDateTime(value, timeZone) : null;
    if (!parsed) this.error(field, "invalid");
    return parsed ?? new Date(NaN);
  }

  result<T>(value: T): Result<T> {
    return this.fields.length > 0 ? { ok: false, fields: this.fields } : { ok: true, value };
  }
}

export type MemberInput = { name: string; position: string | null; group: string | null; note: string | null; active: boolean };

export function parseMemberInput(input: Input): Result<MemberInput> {
  const c = new Checker(input, ["name", "position", "group", "note", "active"]);
  return c.result({
    name: c.text("name", { required: true, max: NAME_MAX }),
    position: c.text("position", { max: NAME_MAX }),
    group: c.text("group", { max: NAME_MAX }),
    note: c.text("note", { max: NOTE_MAX }),
    active: input.active === undefined ? true : c.bool("active"),
  });
}

export type ViolationInput = { occurredAt: Date; memberId: string; reason: string; points: number; note: string | null };

export function parseViolationInput(input: Input, timeZone: string): Result<ViolationInput> {
  const c = new Checker(input, ["occurredAt", "memberId", "reason", "points", "note"]);
  return c.result({
    occurredAt: c.instant("occurredAt", timeZone),
    memberId: c.id("memberId", { required: true }),
    reason: c.text("reason", { required: true, max: LABEL_MAX }),
    points: c.points("points"),
    note: c.text("note", { max: NOTE_MAX }),
  });
}

export type PenaltyInput = {
  scheduledOn: Date;
  memberId: string;
  supervisorId: string | null;
  task: string;
  points: number;
  completed: boolean;
  note: string | null;
};

export function parsePenaltyInput(input: Input, timeZone: string): Result<PenaltyInput> {
  const c = new Checker(input, ["scheduledOn", "memberId", "supervisorId", "task", "points", "completed", "note"]);
  return c.result({
    scheduledOn: c.instant("scheduledOn", timeZone),
    memberId: c.id("memberId", { required: true }),
    supervisorId: c.id("supervisorId", {}),
    task: c.text("task", { required: true, max: LABEL_MAX }),
    points: c.points("points"),
    completed: c.bool("completed"),
    note: c.text("note", { max: NOTE_MAX }),
  });
}

export const CHOICE_KINDS = ["violation_reason", "penalty_task"] as const;
export type ChoiceKind = (typeof CHOICE_KINDS)[number];

export function parseChoiceInput(input: Input): Result<{ kind: ChoiceKind; label: string }> {
  const c = new Checker(input, ["kind", "label"]);
  const kind = input.kind;
  if (!(CHOICE_KINDS as readonly unknown[]).includes(kind)) c.fields.push({ field: "kind", code: "invalid" });
  return c.result({ kind: kind as ChoiceKind, label: c.text("label", { required: true, max: LABEL_MAX }) });
}
