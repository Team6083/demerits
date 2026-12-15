// Creates the database's indexes, the same ones `npx prisma db push` would, from the app image (no prisma CLI there):
//
//   node dist/setup-db.cjs          (in the image)
//   npm run setup:db                (from a checkout; `npx prisma db push` works too)
//
// Safe to run again: existing indexes with the same definition are left as they are. Run it once per database
// before first use, and again after a release that changes the indexes.

import { INDEXES } from "./db-indexes";
import { PrismaClient } from "../src/generated/prisma";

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
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
