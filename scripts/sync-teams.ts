// The scheduled side of the team sync (TEAM_SYNC_RULES). Sign-ins keep the people who use the app in step with
// their Keycloak groups; this job does the same for every linked account, so people who stopped signing in are also
// marked as left once their groups put them on no team (and deleted or disabled accounts are). Run it on a
// schedule, e.g. nightly as a Kubernetes CronJob, with the app's settings plus TEAM_SYNC_CLIENT_ID and
// TEAM_SYNC_CLIENT_SECRET (see docs/keycloak.md):
//
//   node dist/sync-teams.cjs          (in the image)
//   npm run sync:teams                (from a checkout)
//
// It stops before changing anything if Keycloak's admin API does not answer for the realm. An account that cannot be
// synced (Keycloak or the database failing for it) is skipped and left as it is; the job then exits with status 1.

import { getTeamSyncRules } from "../src/lib/config";
import { syncTeams } from "../src/lib/data/team-sync";
import { clientsInRules, createKeycloakAdmin } from "../src/lib/keycloak-admin";
import prisma from "../src/lib/prisma";
import { parseSyncRules } from "../src/lib/team-sync-rules";

async function main() {
  const { errors } = parseSyncRules(process.env.TEAM_SYNC_RULES);
  const missing = ["AUTH_KEYCLOAK_ISSUER", "TEAM_SYNC_CLIENT_ID", "TEAM_SYNC_CLIENT_SECRET"].filter((name) => !process.env[name]?.trim());
  for (const problem of [...errors, ...missing.map((name) => `${name} is required`)]) console.error(`Invalid configuration: ${problem}`);
  if (errors.length + missing.length > 0) process.exit(1);

  const rules = getTeamSyncRules();
  if (rules.length === 0) {
    console.log("TEAM_SYNC_RULES is not set: nothing to sync.");
    return;
  }
  const { clients, unsupported } = clientsInRules(rules);
  if (unsupported.length > 0) console.warn(`Rules with a * in the client name only apply at sign-in: ${unsupported.join(", ")}`);

  const admin = createKeycloakAdmin({
    issuer: process.env.AUTH_KEYCLOAK_ISSUER!.trim(),
    clientId: process.env.TEAM_SYNC_CLIENT_ID!.trim(),
    clientSecret: process.env.TEAM_SYNC_CLIENT_SECRET!.trim(),
  });

  await admin.check();

  const links = await prisma.accountLink.findMany({ orderBy: { createdAt: "asc" } });
  let synced = 0;
  let gone = 0;
  let failed = 0;
  // One account failing (Keycloak or the database) skips only that account.
  for (const link of links) {
    try {
      const claims = await admin.claimsOf(link.accountId, rules, clients);
      await syncTeams({ accountId: link.accountId, accountName: link.accountName, email: null, groups: claims?.groups ?? [], roles: claims?.roles ?? [] }, rules);
      if (!claims) gone++;
      synced++;
    } catch (error) {
      failed++;
      console.error(`Skipped an account: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  console.log(`Team sync: ${synced} accounts checked (${gone} deleted or disabled in Keycloak), ${failed} skipped.`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
