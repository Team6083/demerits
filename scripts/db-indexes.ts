// The indexes `prisma db push` creates from prisma/schema.prisma, under the same names, so the image can create them
// without the prisma CLI (scripts/setup-db.ts). db-indexes.test.ts fails when the schema and this list drift apart.

export type IndexSpec = {
  collection: string;
  name: string;
  key: Record<string, 1>;
  unique: boolean;
  /** Only documents matching it are indexed, e.g. a unique field that may be missing. */
  partialFilterExpression?: Record<string, Record<string, string>>;
};

function spec(collection: string, fields: string[], unique: boolean): IndexSpec {
  return {
    collection,
    name: `${collection}_${fields.join("_")}_${unique ? "key" : "idx"}`,
    key: Object.fromEntries(fields.map((field) => [field, 1 as const])),
    unique,
  };
}

export const INDEXES: IndexSpec[] = [
  spec("Team", ["name"], true),
  spec("Member", ["email"], false),
  spec("Membership", ["teamId", "memberId"], true),
  spec("Membership", ["memberId"], false),
  spec("Violation", ["teamId", "number"], true),
  spec("Violation", ["memberId"], false),
  spec("Violation", ["occurredAt"], false),
  spec("Penalty", ["teamId", "number"], true),
  spec("Penalty", ["memberId"], false),
  spec("Penalty", ["scheduledOn"], false),
  spec("Choice", ["teamId", "kind", "label"], true),
  spec("Season", ["teamId", "name"], true),
  spec("Season", ["teamId", "startsOn"], true),
  spec("AccountLink", ["accountId"], true),
  spec("AccountLink", ["memberId"], false),
  spec("Settings", ["teamId"], true),
  spec("AuditEntry", ["at"], false),
  spec("AuditEntry", ["objectType", "objectId"], false),
];

/**
 * Indexes Prisma's schema cannot declare for MongoDB, made by setup-db only: a team's key is unique among the teams
 * that have one (a plain unique index would allow only one team without a key).
 */
export const EXTRA_INDEXES: IndexSpec[] = [
  { ...spec("Team", ["key"], true), partialFilterExpression: { key: { $type: "string" } } },
];

/** Whether an index has the name this file gives indexes, so setup-db may drop it once the schema no longer has it. */
export function isOwnIndexName(collection: string, name: string): boolean {
  return name.startsWith(`${collection}_`) && /_(key|idx)$/.test(name);
}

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
