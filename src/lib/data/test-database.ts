// For the tests that need MongoDB (*.db.test.ts): transactions, unique keys and two requests at once cannot be shown
// without one. They run when TEST_DATABASE_URL points at a replica set, and are skipped otherwise. Everything in that
// database is deleted, so its name must end in "_test". Test files run at the same time, so each worker adds its number
// to the name: demerits_test becomes demerits_1_test, demerits_2_test and so on.

const url = process.env.TEST_DATABASE_URL;

if (url && !/\/[\w-]+_test(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL must name a database ending in "_test": the tests delete everything in it');
if (url) process.env.DATABASE_URL = url.replace(/_test(?=\?|$)/, `_${process.env.VITEST_POOL_ID ?? 1}_test`);

export const hasTestDatabase = !!url;

/** Empties the database and creates its indexes, which the rules enforced by unique keys rely on. */
export async function resetDatabase() {
  const { default: prisma } = await import("../prisma");
  const { INDEXES } = await import("../../../scripts/db-indexes");
  await prisma.$runCommandRaw({ dropDatabase: 1 });
  for (const { collection, name, key, unique } of INDEXES) {
    await prisma.$runCommandRaw({ createIndexes: collection, indexes: [unique ? { name, key, unique } : { name, key }] });
  }
  return prisma;
}
