// Keeps members' teams and in-team status in step with their Keycloak groups and roles (TEAM_SYNC_RULES), at sign-in,
// at every token refresh and from the scheduled job (scripts/sync-teams.ts). The rules and the plan are in
// ../team-sync-rules.ts; this file reads and writes the database.

import { diffChanges } from "../audit";
import { getTeamSyncRules } from "../config";
import { logger } from "../logger";
import prisma from "../prisma";
import { planMember, type SyncRule, teamsFor } from "../team-sync-rules";
import { NAME_MAX } from "../validation";
import { audit, LINK_FIELDS, resolveAccountLink } from "./records";

/** Who the audit log says made the sync's changes. */
export const SYNC_ACTOR = "sync:keycloak";

const PERSON_FIELDS = ["name", "email", "teams", "active", "synced"] as const;
const SYNCED_FIELDS = ["teams", "active", "synced"] as const;

export type SyncIdentity = {
  /** The account's `sub`. */
  accountId: string;
  /** The account's display name, the name of a person the sync adds. */
  accountName: string;
  /** The account's email, only when Keycloak verified it. */
  email: string | null;
  /** The token's groups claim; null when the token has none. */
  groups: string[] | null;
  roles: string[];
};

export type SyncOutcome =
  /** TEAM_SYNC_RULES is unset. */
  | "off"
  /** A rule reads groups but the token has no groups claim (a missing mapper): nothing was changed. */
  | "no_groups_claim"
  /** The account is no member and its groups put it in no team, or it cannot be made one (no verified email). */
  | "not_a_member"
  | "done";

/** Brings the account's member in line with its groups and roles. */
export async function syncTeams(identity: SyncIdentity, rules: SyncRule[] = getTeamSyncRules()): Promise<SyncOutcome> {
  if (rules.length === 0) return "off";
  const teams = teamsFor(rules, identity);
  if (!teams) return "no_groups_claim";

  const memberId = await memberFor(identity, teams);
  if (!memberId) return "not_a_member";

  // Another change to the member in between (an officer's edit, a second refresh): read again and plan again.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const before = await prisma.member.findUnique({ where: { id: memberId } });
    if (!before) return "not_a_member";
    const data = planMember(before, teams);
    if (Object.keys(data).length === 0) return "done";
    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.member.updateMany({ where: { id: memberId, version: before.version }, data: { ...data, version: { increment: 1 } } });
      if (count === 0) return false;
      await audit(tx, { actor: SYNC_ACTOR, action: "update", objectType: "member", objectId: memberId,
        changes: diffChanges(before, { ...before, ...data }, SYNCED_FIELDS) });
      return true;
    });
    if (updated) return "done";
  }
  throw new Error("team sync: the member kept changing");
}

/**
 * The member the account is (see resolveAccountLink). When it is none yet and its groups put it in a team, a person
 * is added for it and linked, if Keycloak verified its email; without one, an officer adds them by hand.
 */
async function memberFor(identity: SyncIdentity, teams: Set<string>): Promise<string | null> {
  const found = await resolveAccountLink(identity);
  if ("memberId" in found) return found.memberId;
  if (teams.size === 0) return null;
  if (found.miss === "taken") {
    logger.info("team sync: another account is already linked to the member with this account's email");
    return null;
  }
  if (!identity.email) {
    logger.info("team sync: not adding an account without a verified email");
    return null;
  }

  const email = identity.email.toLowerCase();
  try {
    return await prisma.$transaction(async (tx) => {
      // A name officers can save again later: no surrounding spaces, not empty, not too long.
      const name = (identity.accountName.trim() || email).slice(0, NAME_MAX).trim();
      const person = { name, email, teams: [...teams].sort(), active: true, synced: true };
      const member = await tx.member.create({ data: person });
      await audit(tx, { actor: SYNC_ACTOR, action: "create", objectType: "member", objectId: member.id, changes: diffChanges(null, person, PERSON_FIELDS) });
      const data = { accountId: identity.accountId, accountName: identity.accountName, email, memberId: member.id };
      const link = await tx.accountLink.create({ data });
      await audit(tx, { actor: SYNC_ACTOR, action: "create", objectType: "link", objectId: link.id, changes: diffChanges(null, data, LINK_FIELDS) });
      return member.id;
    });
  } catch (error) {
    // Two first sign-ins at once (the other one added the person), or a member already has the account's name.
    if ((error as { code?: string }).code !== "P2002") throw error;
    const link = await prisma.accountLink.findUnique({ where: { accountId: identity.accountId } });
    if (!link) logger.info("team sync: not adding an account whose name another member already has");
    return link?.memberId ?? null;
  }
}

/** syncTeams for the sign-in flow: never fails it, only logs. */
export async function syncTeamsQuietly(identity: SyncIdentity): Promise<void> {
  try {
    const outcome = await syncTeams(identity);
    if (outcome === "no_groups_claim") {
      logger.warn("team sync skipped: the access token has no groups claim (check the Keycloak group mapper and OIDC_GROUPS_CLAIM)");
    }
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.name : "unknown" }, "team sync failed");
  }
}
