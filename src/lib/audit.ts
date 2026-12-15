// Audit entries use the team's standard fields: actor, action, objectType, objectId, at, and
// changes: [{ field, from, to }] (from is null on create, to is null on delete).

export type Change = { field: string; from: unknown; to: unknown };

function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value === undefined ? null : value;
}

/** The fields whose value differs between `before` and `after`. Pass null for a create or a delete. */
export function diffChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  fields: readonly string[],
): Change[] {
  const changes: Change[] = [];
  for (const field of fields) {
    const from = before ? normalize(before[field]) : null;
    const to = after ? normalize(after[field]) : null;
    if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ field, from, to });
  }
  return changes;
}
