// One-time import of the team's original spreadsheet into an empty database.
//
//   DATABASE_URL=... TZ=Asia/Taipei npm run import:xlsx -- <file.xlsx> [--dry-run] [--replace]
//
// --dry-run   reads and checks the file, prints what would be imported, writes nothing
// --replace   deletes all members, records, choices and counters first (audit entries are kept)
//
// Without --replace it refuses to run against a database that already has members or records.

import ExcelJS from "exceljs";
import { basename } from "node:path";


import { type Cell, parseWorkbook, type Row } from "./xlsx-parse";
import { PrismaClient } from "../src/generated/prisma";
import { diffChanges } from "../src/lib/audit";

// Sheet names in the original spreadsheet, in order: summary, violations, penalties, choices.
const SHEETS = { summary: 0, violations: 1, penalties: 2, choices: 3 } as const;

function cellValue(value: ExcelJS.CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date || typeof value !== "object") return value as Cell;
  // Formula cells carry their last computed result; rich text carries runs.
  if ("result" in value) return cellValue(value.result as ExcelJS.CellValue);
  if ("richText" in value) return value.richText.map((r) => r.text).join("");
  if ("text" in value) return String(value.text);
  return null;
}

function rowsOf(sheet: ExcelJS.Worksheet | undefined): Row[] {
  const rows: Row[] = [];
  sheet?.eachRow({ includeEmpty: true }, (row, number) => {
    const values = row.values as ExcelJS.CellValue[];
    rows[number - 1] = values.slice(1).map(cellValue);
  });
  return Array.from(rows, (row) => row ?? []);
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  const dryRun = args.includes("--dry-run");
  const replace = args.includes("--replace");
  if (!file) {
    console.error("Usage: npm run import:xlsx -- <file.xlsx> [--dry-run] [--replace]");
    process.exit(2);
  }
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!process.env.TZ) console.warn(`TZ is not set; reading spreadsheet dates in ${timeZone}`);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = (i: number) => workbook.worksheets[i];
  const parsed = parseWorkbook({
    summary: rowsOf(sheet(SHEETS.summary)),
    violations: rowsOf(sheet(SHEETS.violations)),
    penalties: rowsOf(sheet(SHEETS.penalties)),
    choices: rowsOf(sheet(SHEETS.choices)),
  }, timeZone);

  console.log(`Read ${parsed.members.length} members, ${parsed.violations.length} violations, ${parsed.penalties.length} penalties, `
    + `${parsed.reasons.length} violation reasons, ${parsed.tasks.length} penalty tasks (dates in ${timeZone}).`);
  for (const note of parsed.notes) console.log(`Note: ${note}`);
  if (parsed.errors.length > 0) {
    for (const error of parsed.errors) console.error(`Error: ${error}`);
    console.error("Nothing was imported. Fix the spreadsheet and run again.");
    process.exit(1);
  }
  if (dryRun) {
    console.log("Dry run: nothing was written.");
    return;
  }

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.member.count() + await prisma.violation.count() + await prisma.penalty.count();
    // Tasks name members and penalties by id, which importing again would replace.
    if (await prisma.task.count() + await prisma.taskReport.count() > 0) {
      console.error("The database already has task reports or tasks, so the spreadsheet can no longer be imported into it.");
      process.exitCode = 1;
      return;
    }
    if (existing > 0 && !replace) {
      console.error("The database already has members or records. Run with --replace to delete them first.");
      process.exit(1);
    }

    const actor = `import:${basename(file)}`;
    await prisma.$transaction(async (tx) => {
      if (replace) {
        await tx.penalty.deleteMany();
        await tx.violation.deleteMany();
        await tx.member.deleteMany();
        await tx.choice.deleteMany();
        await tx.counter.deleteMany();
      }

      const ids = new Map<string, string>();
      for (const m of parsed.members) {
        const created = await tx.member.create({ data: m });
        ids.set(m.name, created.id);
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "member", objectId: created.id, changes: diffChanges(null, m, Object.keys(m)) as object[] } });
      }

      await tx.choice.createMany({ data: [
        ...parsed.reasons.map((label, i) => ({ kind: "violation_reason", label, sortOrder: i + 1 })),
        ...parsed.tasks.map((label, i) => ({ kind: "penalty_task", label, sortOrder: i + 1 })),
      ] });

      for (const v of parsed.violations) {
        const data = { number: v.number, occurredAt: v.occurredAt, memberId: ids.get(v.member)!, reason: v.reason, points: v.points, note: v.note };
        const created = await tx.violation.create({ data });
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "violation", objectId: created.id, changes: diffChanges(null, data, Object.keys(data)) as object[] } });
      }

      for (const p of parsed.penalties) {
        const data = {
          number: p.number,
          scheduledOn: p.scheduledOn,
          memberId: ids.get(p.member)!,
          supervisorId: p.supervisor ? ids.get(p.supervisor)! : null,
          task: p.task,
          points: p.points,
          completed: p.completed,
          note: p.note,
        };
        const created = await tx.penalty.create({ data });
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "penalty", objectId: created.id, changes: diffChanges(null, data, Object.keys(data)) as object[] } });
      }

      // New records continue after the spreadsheet's numbers.
      const maxOf = (list: { number: number }[]) => list.reduce((max, r) => Math.max(max, r.number), 0);
      await tx.counter.create({ data: { id: "violation", value: maxOf(parsed.violations) } });
      await tx.counter.create({ data: { id: "penalty", value: maxOf(parsed.penalties) } });
    }, { timeout: 120_000 });

    console.log("Imported.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
