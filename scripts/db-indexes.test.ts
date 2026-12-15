import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { INDEXES, indexesInSchema } from "./db-indexes";

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

describe("database indexes", () => {
  it("match the ones prisma/schema.prisma declares", () => {
    const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
    expect([...INDEXES].sort(byName)).toEqual(indexesInSchema(schema).sort(byName));
  });
});
