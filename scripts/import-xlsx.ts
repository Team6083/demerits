// One-time import of a team's original spreadsheet into the team.
//
//   DATABASE_URL=... TZ=Asia/Taipei npm run import:xlsx -- <file.xlsx> --team <name> [--dry-run] [--replace]
//
// --team      the team the records belong to; made (at the top of the team tree) if there is none by that name
// --dry-run   reads and checks the file, prints what would be imported, writes nothing
// --replace   deletes the team's members, records, choices and counters first (audit entries are kept); people
//             left in no team and named by no record are deleted too
//
// Without --replace it refuses to run when the team already has members or records.

import ExcelJS from "exceljs";
import { basename } from "node:path";


import { type Cell, parseWorkbook, type Row } from "./xlsx-parse";
import { PrismaClient } from "../src/generated/prisma";
import { diffChanges } from "../src/lib/audit";
import { counterId } from "../src/lib/teams";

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
  const teamAt = args.indexOf("--team");
  const teamName = teamAt >= 0 ? args[teamAt + 1]?.trim() : undefined;
  const file = args.find((a, i) => !a.startsWith("--") && i !== teamAt + 1);
  const dryRun = args.includes("--dry-run");
  const replace = args.includes("--replace");
  if (!file || (teamAt >= 0 && !teamName) || (!teamName && !dryRun)) {
    console.error("Usage: npm run import:xlsx -- <file.xlsx> --team <name> [--dry-run] [--replace]");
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
    const team = await prisma.team.findUnique({ where: { name: teamName! } }) ?? await prisma.team.create({ data: { name: teamName! } });
    const teamId = team.id;
    const existing = await prisma.membership.count({ where: { teamId } })
      + await prisma.violation.count({ where: { teamId } }) + await prisma.penalty.count({ where: { teamId } });
    if (existing > 0 && !replace) {
      console.error(`The team "${team.name}" already has members or records. Run with --replace to delete them first.`);
      process.exit(1);
    }

    const actor = `import:${basename(file)}`;
    await prisma.$transaction(async (tx) => {
      if (replace) {
        const formerIds = (await tx.membership.findMany({ where: { teamId }, select: { memberId: true } })).map((m) => m.memberId);
        await tx.penalty.deleteMany({ where: { teamId } });
        await tx.violation.deleteMany({ where: { teamId } });
        await tx.membership.deleteMany({ where: { teamId } });
        await tx.choice.deleteMany({ where: { teamId } });
        await tx.counter.deleteMany({ where: { id: { in: [counterId("violation", teamId), counterId("penalty", teamId)] } } });
        for (const id of formerIds) {
          const left = await tx.membership.count({ where: { memberId: id } })
            + await tx.violation.count({ where: { memberId: id } })
            + await tx.penalty.count({ where: { OR: [{ memberId: id }, { supervisorId: id }] } });
          if (left > 0) continue;
          await tx.accountLink.deleteMany({ where: { memberId: id } });
          await tx.member.delete({ where: { id } });
        }
      }

      const ids = new Map<string, string>();
      for (const m of parsed.members) {
        const created = await tx.member.create({ data: { name: m.name, note: m.note } });
        await tx.membership.create({ data: { teamId, memberId: created.id, position: m.position, group: m.group } });
        ids.set(m.name, created.id);
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "member", objectId: created.id, teamId, changes: diffChanges(null, m, Object.keys(m)) as object[] } });
      }

      await tx.choice.createMany({ data: [
        ...parsed.reasons.map((label, i) => ({ teamId, kind: "violation_reason", label, sortOrder: i + 1 })),
        ...parsed.tasks.map((label, i) => ({ teamId, kind: "penalty_task", label, sortOrder: i + 1 })),
      ] });

      for (const v of parsed.violations) {
        const data = { number: v.number, occurredAt: v.occurredAt, memberId: ids.get(v.member)!, reason: v.reason, points: v.points, note: v.note };
        const created = await tx.violation.create({ data: { ...data, teamId } });
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "violation", objectId: created.id, teamId, changes: diffChanges(null, data, Object.keys(data)) as object[] } });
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
        const created = await tx.penalty.create({ data: { ...data, teamId } });
        await tx.auditEntry.create({ data: { actor, action: "create", objectType: "penalty", objectId: created.id, teamId, changes: diffChanges(null, data, Object.keys(data)) as object[] } });
      }

      // New records continue after the spreadsheet's numbers.
      const maxOf = (list: { number: number }[]) => list.reduce((max, r) => Math.max(max, r.number), 0);
      await tx.counter.create({ data: { id: counterId("violation", teamId), value: maxOf(parsed.violations) } });
      await tx.counter.create({ data: { id: counterId("penalty", teamId), value: maxOf(parsed.penalties) } });
    }, { timeout: 120_000 });

    console.log(`Imported into the team "${team.name}".`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
