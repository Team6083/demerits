// Creates the database's indexes, the same ones `npx prisma db push` would, from the app image (no prisma CLI there):
//
//   node dist/setup-db.cjs          (in the image)
//   npm run setup:db                (from a checkout; `npx prisma db push` works too)
//
// Safe to run again: existing indexes with the same definition are left as they are, and indexes it made earlier
// that the schema no longer has are dropped (for example a unique number from before records belonged to teams). It
// also fills in fields added in later releases on documents written before them. Run it once per database before
// first use, and again after every release.

import { EXTRA_INDEXES, INDEXES, isOwnIndexName } from "./db-indexes";
import { PrismaClient } from "../src/generated/prisma";

async function main() {
  const prisma = new PrismaClient();
  try {
    // Fields added later, with the values the earlier documents meant: places in a team so far were all added by hand.
    await prisma.$runCommandRaw({
      update: "Membership",
      updates: [{ q: { synced: { $exists: false } }, u: { $set: { manual: true, synced: false } }, multi: true }],
    });

    const all = [...INDEXES, ...EXTRA_INDEXES];
    const collections = [...new Set(all.map((index) => index.collection))];
    for (const collection of collections) {
      const wanted = new Set(all.filter((index) => index.collection === collection).map((index) => index.name));
      const existing = await prisma.$runCommandRaw({ listIndexes: collection }).catch(() => null) as
        { cursor?: { firstBatch?: { name: string }[] } } | null;
      for (const { name } of existing?.cursor?.firstBatch ?? []) {
        if (!isOwnIndexName(collection, name) || wanted.has(name)) continue;
        await prisma.$runCommandRaw({ dropIndexes: collection, index: name });
        console.log(`${collection}: dropped ${name}`);
      }
      const indexes = all.filter((index) => index.collection === collection).map(({ name, key, unique, partialFilterExpression }) => ({
        name, key, ...(unique ? { unique } : {}), ...(partialFilterExpression ? { partialFilterExpression } : {}),
      }));
      await prisma.$runCommandRaw({ createIndexes: collection, indexes });
      console.log(`${collection}: ${indexes.map((index) => index.name).join(", ")}`);
    }
    console.log("Indexes are in place.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
