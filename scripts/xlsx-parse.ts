// Turns the rows of the team's original spreadsheet into records to import. Pure, so it is tested without a file or a
// database. Sheet layouts (header row first):
//   summary:   position/group | name | (formulas…) | note
//   violations: number | date | member | reason | points | note
//   penalties:  number | date | member | supervisor | task | points | completed | note
//   choices:    violation reason | penalty task

import { parseLocalDateTime } from "../src/lib/zoned-time";

export type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

export type ParsedMember = { name: string; position: string | null; group: string | null; note: string | null };
export type ParsedViolation = { number: number; occurredAt: Date; member: string; reason: string; points: number; note: string | null };
export type ParsedPenalty = {
  number: number;
  scheduledOn: Date;
  member: string;
  supervisor: string | null;
  task: string;
  points: number;
  completed: boolean;
  note: string | null;
};

export type Parsed = {
  members: ParsedMember[];
  violations: ParsedViolation[];
  penalties: ParsedPenalty[];
  reasons: string[];
  tasks: string[];
  /** Problems that stop the import, each naming its sheet and row (1-based, as the spreadsheet shows it). */
  errors: string[];
  /** Things the import fixed on its own, e.g. a reason used in a record but missing from the choices sheet. */
  notes: string[];
};

function text(cell: Cell): string | null {
  if (cell === null || cell === undefined) return null;
  const value = String(cell).trim();
  return value === "" ? null : value;
}

function isBlank(row: Row, from: number): boolean {
  return row.slice(from).every((cell) => text(cell) === null || cell === false);
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Spreadsheet dates carry no zone: the reader hands them over as if they were UTC. Read their wall-clock value in the
 * team's time zone instead.
 */
export function wallClock(cell: Cell, timeZone: string): Date | null {
  if (cell instanceof Date) {
    const local = `${cell.getUTCFullYear()}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())}T${pad(cell.getUTCHours())}:${pad(cell.getUTCMinutes())}:${pad(cell.getUTCSeconds())}`;
    return parseLocalDateTime(local, timeZone);
  }
  const value = text(cell);
  return value ? parseLocalDateTime(value.replace(" ", "T").replaceAll("/", "-"), timeZone) : null;
}

function points(cell: Cell): number | null {
  const n = typeof cell === "number" ? cell : Number(text(cell));
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null;
}

export function parseWorkbook(
  sheets: { summary: Row[]; violations: Row[]; penalties: Row[]; choices: Row[] },
  timeZone: string,
): Parsed {
  const errors: string[] = [];
  const notes: string[] = [];

  const members: ParsedMember[] = [];
  sheets.summary.slice(1).forEach((row, i) => {
    const name = text(row[1]);
    if (!name) return;
    const roleCell = text(row[0]);
    // "Captain/Programming" → position and group; a single value is the group.
    const [position, group] = roleCell?.includes("/") ? roleCell.split("/").map((s) => s.trim() || null) : [null, roleCell];
    if (members.some((m) => m.name === name)) errors.push(`summary row ${i + 2}: ${name} is listed twice`);
    else members.push({ name, position, group, note: text(row[5]) });
  });
  const known = new Set(members.map((m) => m.name));

  const reasons = sheets.choices.slice(1).map((row) => text(row[0])).filter((v): v is string => !!v);
  const tasks = sheets.choices.slice(1).map((row) => text(row[1])).filter((v): v is string => !!v);

  const violations: ParsedViolation[] = [];
  sheets.violations.slice(1).forEach((row, i) => {
    const where = `violations row ${i + 2}`;
    // The sheet comes pre-numbered: a row with only a number is an empty slot.
    if (isBlank(row, 1)) return;
    const number = Number(row[0]);
    const occurredAt = wallClock(row[1], timeZone);
    const member = text(row[2]);
    const reason = text(row[3]);
    const p = points(row[4]);
    const problems = [
      !Number.isInteger(number) || number < 1 ? "number" : null,
      !occurredAt ? "date" : null,
      !member ? "member" : member && !known.has(member) ? `member "${member}" (not in the summary sheet)` : null,
      !reason ? "reason" : null,
      p === null ? "points (a whole number from 1 to 100)" : null,
    ].filter(Boolean);
    if (problems.length > 0) {
      errors.push(`${where}: missing or invalid ${problems.join(", ")}`);
      return;
    }
    if (!reasons.includes(reason!)) {
      reasons.push(reason!);
      notes.push(`${where}: reason "${reason}" is not on the choices sheet; added to the list`);
    }
    violations.push({ number, occurredAt: occurredAt!, member: member!, reason: reason!, points: p!, note: text(row[5]) });
  });

  const penalties: ParsedPenalty[] = [];
  sheets.penalties.slice(1).forEach((row, i) => {
    const where = `penalties row ${i + 2}`;
    if (isBlank(row, 1)) return;
    const number = Number(row[0]);
    const scheduledOn = wallClock(row[1], timeZone);
    const member = text(row[2]);
    const supervisor = text(row[3]);
    const task = text(row[4]);
    const p = points(row[5]);
    const completed = row[6] === true || text(row[6])?.toUpperCase() === "TRUE";
    const problems = [
      !Number.isInteger(number) || number < 1 ? "number" : null,
      !scheduledOn ? "date" : null,
      !member ? "member" : !known.has(member) ? `member "${member}" (not in the summary sheet)` : null,
      supervisor && !known.has(supervisor) ? `supervisor "${supervisor}" (not in the summary sheet)` : null,
      !task ? "task" : null,
      p === null ? "points (a whole number from 1 to 100)" : null,
    ].filter(Boolean);
    if (problems.length > 0) {
      errors.push(`${where}: missing or invalid ${problems.join(", ")}`);
      return;
    }
    if (!tasks.includes(task!)) {
      tasks.push(task!);
      notes.push(`${where}: task "${task}" is not on the choices sheet; added to the list`);
    }
    penalties.push({ number, scheduledOn: scheduledOn!, member: member!, supervisor, task: task!, points: p!, completed, note: text(row[7]) });
  });

  for (const [label, list] of [["violation", violations], ["penalty", penalties]] as const) {
    const seen = new Set<number>();
    for (const record of list) {
      if (seen.has(record.number)) errors.push(`${label} number ${record.number} is used twice`);
      seen.add(record.number);
    }
  }

  return { members, violations, penalties, reasons: [...new Set(reasons)], tasks: [...new Set(tasks)], errors, notes };
}
