// Creates the database's indexes, the same ones `npx prisma db push` would, from the app image (no prisma CLI there),
// and fills in fields added since the data was written:
//
//   node dist/setup-db.cjs          (in the image)
//   npm run setup:db                (from a checkout; `npx prisma db push` works too)
//
// Safe to run again: existing indexes with the same definition are left as they are, and fields already there are
// not touched. Run it once per database before first use, and for every release before the new version starts: the
// new version cannot read records without the fields filled in here, and the old one ignores them. Run it once more
// after the old version has stopped: records it added in between do not have the fields yet.

import { INDEXES } from "./db-indexes";
import { PrismaClient } from "../src/generated/prisma";
import { DEFAULT_TASK_RULES } from "../src/lib/tasks";

async function main() {
  const prisma = new PrismaClient();
  try {
    const collections = [...new Set(INDEXES.map((index) => index.collection))];
    for (const collection of collections) {
      const indexes = INDEXES.filter((index) => index.collection === collection).map(({ name, key, unique }) =>
        unique ? { name, key, unique } : { name, key },
      );
      await prisma.$runCommandRaw({ createIndexes: collection, indexes });
      console.log(`${collection}: ${indexes.map((index) => index.name).join(", ")}`);
    }
    console.log("Indexes are in place.");

    // Members written before the team labels and the Keycloak team sync.
    await prisma.$runCommandRaw({
      update: "Member",
      updates: [
        { q: { teams: { $exists: false } }, u: { $set: { teams: [] } }, multi: true },
        { q: { synced: { $exists: false } }, u: { $set: { synced: false } }, multi: true },
      ],
    });
    // Records and choices written before points had a category all become general, so no total changes.
    // A violation that was about safety is changed by hand afterwards.
    for (const collection of ["Violation", "Penalty", "Choice"]) {
      await prisma.$runCommandRaw({
        update: collection,
        updates: [{ q: { category: { $exists: false } }, u: { $set: { category: "general" } }, multi: true }],
      });
    }
    // Settings saved before they held the rules of tasks.
    await prisma.$runCommandRaw({
      update: "Settings",
      updates: Object.entries(DEFAULT_TASK_RULES).map(([field, value]) => ({ q: { [field]: { $exists: false } }, u: { $set: { [field]: value } }, multi: true })),
    });
    console.log("Fields are filled in.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
