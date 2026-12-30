// The indexes `prisma db push` creates from prisma/schema.prisma, under the same names, so the image can create them
// without the prisma CLI (scripts/setup-db.ts). db-indexes.test.ts fails when the schema and this list drift apart.

export type IndexSpec = { collection: string; name: string; key: Record<string, 1>; unique: boolean };

function spec(collection: string, fields: string[], unique: boolean): IndexSpec {
  return {
    collection,
    name: `${collection}_${fields.join("_")}_${unique ? "key" : "idx"}`,
    key: Object.fromEntries(fields.map((field) => [field, 1 as const])),
    unique,
  };
}

export const INDEXES: IndexSpec[] = [
  spec("Member", ["name"], true),
  spec("Member", ["email"], false),
  spec("Violation", ["number"], true),
  spec("Violation", ["memberId"], false),
  spec("Violation", ["occurredAt"], false),
  spec("Penalty", ["number"], true),
  spec("Penalty", ["memberId"], false),
  spec("Penalty", ["scheduledOn"], false),
  spec("Choice", ["kind", "label"], true),
  spec("Season", ["name"], true),
  spec("Season", ["startsOn"], true),
  spec("AccountLink", ["accountId"], true),
  spec("AccountLink", ["memberId"], false),
  spec("TaskReport", ["number"], true),
  spec("TaskReport", ["status"], false),
  spec("TaskReport", ["reporterAccountId"], false),
  spec("TaskReport", ["reporterMemberId"], false),
  spec("Task", ["number"], true),
  spec("Task", ["status"], false),
  spec("Task", ["reportId"], false),
  spec("Task", ["republishedFromId"], false),
  spec("TaskClaim", ["taskId", "memberId"], true),
  spec("TaskClaim", ["memberId"], false),
  spec("TaskAssignment", ["taskId"], false),
  spec("TaskAssignment", ["memberId"], false),
  spec("TaskHold", ["taskId"], false),
  spec("SlackMessage", ["status"], false),
  spec("SlackMessage", ["taskId"], false),
  spec("AuditEntry", ["at"], false),
  spec("AuditEntry", ["objectType", "objectId"], false),
];

/** Reads the indexes a Prisma schema declares (@unique, @@unique, @@index), for the drift test. */
export function indexesInSchema(schema: string): IndexSpec[] {
  const found: IndexSpec[] = [];
  for (const [, model, body] of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    for (const line of body.split("\n")) {
      const field = /^\s*(\w+)\s+\S+.*@unique\b/.exec(line);
      if (field) found.push(spec(model, [field[1]], true));
      const block = /^\s*@@(unique|index)\(\[([^\]]+)\]/.exec(line);
      if (block) found.push(spec(model, block[2].split(",").map((f) => f.trim()), block[1] === "unique"));
    }
  }
  return found;
}
