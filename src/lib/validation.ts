// Checks what forms send to server actions and reports problems with the team's field error codes
// (required, invalid, too_long, too_many, out_of_range, duplicate, surrounding_whitespace, unknown_field).

import type { FieldError } from "./action-result";
import { isPointCategory, type PointCategory } from "./categories";
import type { ReminderSettings } from "./reminders";
import type { TaskRules } from "./tasks";
import { parseLocalDateTime } from "./zoned-time";

export const NAME_MAX = 50;
export const LABEL_MAX = 100;
export const NOTE_MAX = 500;
export const EMAIL_MAX = 254;
export const POINTS_MAX = 100;
/** Most members one "add violation" can name at once. */
export const MEMBERS_PER_BATCH = 100;
/** Most days ahead a penalty can count as coming up. */
export const DUE_SOON_MAX = 30;

export const URL_MAX = 500;
/** Most people one task can take. */
export const SLOTS_MAX = 20;

const ID = /^[0-9a-f]{24}$/;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  /** A list of names, given as an array or as text separated by commas (, ， 、); empty items are dropped. */
  names(field: string, opts: { max: number; maxItems: number }): string[] {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") return [];
    const items = typeof value === "string" ? value.split(/[,，、]/) : value;
    if (!Array.isArray(items) || items.some((item) => typeof item !== "string")) {
      this.error(field, "invalid");
      return [];
    }
    // Sorted, as the Keycloak team sync stores them, so the order typed makes no change of its own.
    const names = [...new Set((items as string[]).map((item) => item.trim()).filter(Boolean))].sort();
    if (names.length > opts.maxItems || names.some((name) => name.length > opts.max)) this.error(field, "too_long");
    return names;
  }

  /** An optional email address, returned in lower case (sign-in matches emails regardless of case). */
  email(field: string): string | null {
    const value = this.text(field, { max: EMAIL_MAX });
    if (value === null || value.trim() !== value || value.length > EMAIL_MAX) return value;
    if (!EMAIL.test(value)) {
      this.error(field, "invalid");
      return null;
    }
    return value.toLowerCase();
  }

  /** A link the app only shows, never fetches. https only, and no user name or password in it. */
  link(field: string, opts: { required: true }): string;
  link(field: string): string | null;
  link(field: string, opts: { required?: boolean } = {}): string | null {
    const value = opts.required ? this.text(field, { required: true, max: URL_MAX }) : this.text(field, { max: URL_MAX });
    if (value === null || value.trim() !== value || value.length > URL_MAX) return value;
    const url = URL.parse(value);
    if (url?.protocol !== "https:" || url.username || url.password) this.error(field, "invalid_link");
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
    if (typeof value !== "string" || !ID.test(value)) {
      this.error(field, "invalid");
      return null;
    }
    return value;
  }

  /** A non-empty list of distinct ids, at most `max` of them. */
  idList(field: string, max: number): string[] {
    const value = this.input[field];
    if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) {
      this.error(field, "required");
      return [];
    }
    if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && ID.test(v))) {
      this.error(field, "invalid");
      return [];
    }
    if (new Set(value).size !== value.length) {
      this.error(field, "duplicate");
      return [];
    }
    if (value.length > max) {
      this.error(field, "too_many");
      return [];
    }
    return value as string[];
  }

  points(field: string): number {
    return this.int(field, 1, POINTS_MAX);
  }

  /** A whole number from `min` to `max`. */
  int(field: string, min: number, max: number): number {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      this.error(field, "required");
      return 0;
    }
    const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isInteger(n)) this.error(field, "invalid");
    else if (n < min || n > max) this.error(field, "out_of_range");
    return n;
  }

  category(field: string): PointCategory {
    const value = this.input[field];
    if (isPointCategory(value)) return value;
    this.error(field, value === undefined || value === null || value === "" ? "required" : "invalid");
    return "general";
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

  /** A calendar day, "YYYY-MM-DD", as midnight in `timeZone`. */
  day(field: string, timeZone: string): Date {
    const value = this.input[field];
    if (value === undefined || value === null || value === "") {
      this.error(field, "required");
      return new Date(NaN);
    }
    const parsed = typeof value === "string" && LOCAL_DATE.test(value) ? parseLocalDateTime(value, timeZone) : null;
    if (!parsed) this.error(field, "invalid");
    return parsed ?? new Date(NaN);
  }

  result<T>(value: T): Result<T> {
    return this.fields.length > 0 ? { ok: false, fields: this.fields } : { ok: true, value };
  }
}

export type MemberInput = {
  name: string;
  position: string | null;
  group: string | null;
  teams: string[];
  note: string | null;
  active: boolean;
  email: string | null;
};

export function parseMemberInput(input: Input): Result<MemberInput> {
  const c = new Checker(input, ["name", "position", "group", "teams", "note", "active", "email"]);
  return c.result({
    name: c.text("name", { required: true, max: NAME_MAX }),
    position: c.text("position", { max: NAME_MAX }),
    group: c.text("group", { max: NAME_MAX }),
    teams: c.names("teams", { max: NAME_MAX, maxItems: 10 }),
    note: c.text("note", { max: NOTE_MAX }),
    active: input.active === undefined ? true : c.bool("active"),
    email: c.email("email"),
  });
}

export type ViolationInput = {
  occurredAt: Date;
  memberId: string;
  reason: string;
  points: number;
  category: PointCategory;
  note: string | null;
};

export function parseViolationInput(input: Input, timeZone: string): Result<ViolationInput> {
  const c = new Checker(input, ["occurredAt", "memberId", "reason", "points", "category", "note"]);
  return c.result({
    occurredAt: c.instant("occurredAt", timeZone),
    memberId: c.id("memberId", { required: true }),
    reason: c.text("reason", { required: true, max: LABEL_MAX }),
    points: c.points("points"),
    category: c.category("category"),
    note: c.text("note", { max: NOTE_MAX }),
  });
}

export type NewViolationsInput = Omit<ViolationInput, "memberId"> & { memberIds: string[] };

/** Adding violations: the same date, reason and points for one or more members, one record each. */
export function parseNewViolationsInput(input: Input, timeZone: string): Result<NewViolationsInput> {
  const c = new Checker(input, ["occurredAt", "memberIds", "reason", "points", "category", "note"]);
  return c.result({
    occurredAt: c.instant("occurredAt", timeZone),
    memberIds: c.idList("memberIds", MEMBERS_PER_BATCH),
    reason: c.text("reason", { required: true, max: LABEL_MAX }),
    points: c.points("points"),
    category: c.category("category"),
    note: c.text("note", { max: NOTE_MAX }),
  });
}

export type PenaltyInput = {
  scheduledOn: Date;
  memberId: string;
  supervisorId: string | null;
  task: string;
  points: number;
  category: PointCategory;
  completed: boolean;
  note: string | null;
};

export function parsePenaltyInput(input: Input, timeZone: string): Result<PenaltyInput> {
  const c = new Checker(input, ["scheduledOn", "memberId", "supervisorId", "task", "points", "category", "completed", "note"]);
  return c.result({
    scheduledOn: c.instant("scheduledOn", timeZone),
    memberId: c.id("memberId", { required: true }),
    supervisorId: c.id("supervisorId", {}),
    task: c.text("task", { required: true, max: LABEL_MAX }),
    points: c.points("points"),
    category: c.category("category"),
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

export type SeasonInput = { name: string; startsOn: Date };

export function parseSeasonInput(input: Input, timeZone: string): Result<SeasonInput> {
  const c = new Checker(input, ["name", "startsOn"]);
  return c.result({
    name: c.text("name", { required: true, max: NAME_MAX }),
    startsOn: c.day("startsOn", timeZone),
  });
}

export type SettingsInput = ReminderSettings & TaskRules;

/** The allowed range of each rule of tasks. */
export const TASK_RULE_RANGES: Record<keyof TaskRules, [min: number, max: number]> = {
  minutesPerPoint: [1, 240],
  maxTaskPoints: [1, 20],
  shortTaskDays: [0, 30],
  shortClaimHours: [1, 168],
  claimHours: [1, 168],
  reviewHours: [1, 168],
  sameDayReviewDays: [0, 30],
  missedFrom: [1, 20],
  missedPoints: [1, 20],
  unclearedDays: [1, 365],
};
const TASK_RULE_FIELDS = Object.keys(TASK_RULE_RANGES) as (keyof TaskRules)[];

/** The settings: the alert threshold must be above the warning one. */
export function parseSettingsInput(input: Input): Result<SettingsInput> {
  const c = new Checker(input, ["warnPoints", "alertPoints", "dueSoonDays", ...TASK_RULE_FIELDS]);
  const value = {
    warnPoints: c.int("warnPoints", 1, POINTS_MAX),
    alertPoints: c.int("alertPoints", 1, POINTS_MAX),
    dueSoonDays: c.int("dueSoonDays", 0, DUE_SOON_MAX),
    ...Object.fromEntries(TASK_RULE_FIELDS.map((field) => [field, c.int(field, ...TASK_RULE_RANGES[field])])) as TaskRules,
  };
  if (!c.fields.some((f) => f.field === "warnPoints" || f.field === "alertPoints") && value.alertPoints <= value.warnPoints) {
    c.fields.push({ field: "alertPoints", code: "out_of_range" });
  }
  return c.result(value);
}

export type ReportInput = { title: string; description: string | null; photoUrl: string | null; desiredBy: Date };

export function parseReportInput(input: Input, timeZone: string): Result<ReportInput> {
  const c = new Checker(input, ["title", "description", "photoUrl", "desiredBy"]);
  return c.result({
    title: c.text("title", { required: true, max: LABEL_MAX }),
    description: c.text("description", { max: NOTE_MAX }),
    photoUrl: c.link("photoUrl"),
    desiredBy: c.day("desiredBy", timeZone),
  });
}

/** What can still change after a task is published: the rest would be unfair to those who already claimed it. */
export type TaskTextInput = { description: string | null; standard: string };
export type TaskInput = TaskTextInput & { title: string; points: number; slots: number; dueAt: Date };

/** A task to publish. The most points it can clear is a setting, checked when it is saved. */
export function parseTaskInput(input: Input, timeZone: string): Result<TaskInput> {
  const c = new Checker(input, ["title", "description", "standard", "points", "slots", "dueAt"]);
  return c.result({
    title: c.text("title", { required: true, max: LABEL_MAX }),
    description: c.text("description", { max: NOTE_MAX }),
    standard: c.text("standard", { required: true, max: NOTE_MAX }),
    points: c.points("points"),
    slots: c.int("slots", 1, SLOTS_MAX),
    dueAt: c.instant("dueAt", timeZone),
  });
}

export function parseTaskTextInput(input: Input): Result<TaskTextInput> {
  const c = new Checker(input, ["description", "standard"]);
  return c.result({
    description: c.text("description", { max: NOTE_MAX }),
    standard: c.text("standard", { required: true, max: NOTE_MAX }),
  });
}

/** Why something was declined, cancelled or sent back: always required, so the person it concerns can see it. */
export function parseReasonInput(input: Input): Result<{ reason: string }> {
  const c = new Checker(input, ["reason"]);
  return c.result({ reason: c.text("reason", { required: true, max: NOTE_MAX }) });
}

export type AssignInput = {
  /** The claimants the officer was shown as chosen, in order. */
  selected: string[];
  /** Members picked for the places left. */
  direct: string[];
  /** Go ahead with fewer people than the task asked for. */
  fewerSlots: boolean;
};

export function parseAssignInput(input: Input): Result<AssignInput> {
  const c = new Checker(input, ["selected", "direct", "fewerSlots"]);
  const list = (field: string) => (Array.isArray(input[field]) && input[field].length === 0 ? [] : c.idList(field, SLOTS_MAX));
  return c.result({ selected: list("selected"), direct: list("direct"), fewerSlots: c.bool("fewerSlots") });
}

export function parseEvidenceInput(input: Input): Result<{ evidenceUrl: string }> {
  const c = new Checker(input, ["evidenceUrl"]);
  return c.result({ evidenceUrl: c.link("evidenceUrl", { required: true }) });
}

/** Sending work back: why, and a new time to finish it, which is needed once the old one has passed. */
export type ReturnInput = { reason: string; dueAt: Date | null };

export function parseReturnInput(input: Input, timeZone: string): Result<ReturnInput> {
  const c = new Checker(input, ["reason", "dueAt"]);
  return c.result({
    reason: c.text("reason", { required: true, max: NOTE_MAX }),
    dueAt: input.dueAt === undefined || input.dueAt === null || input.dueAt === "" ? null : c.instant("dueAt", timeZone),
  });
}
