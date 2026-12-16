// Puts people in teams from their Keycloak groups and roles (TEAM_SYNC_RULES), at sign-in and at every token refresh.
// The rules and the plan are in ../team-sync-rules.ts; this file reads and writes the database.

import { diffChanges } from "../audit";
import { getTeamSyncRules } from "../config";
import { logger } from "../logger";
import prisma from "../prisma";
import { planPlaces, type SyncRule, teamKeysFor } from "../team-sync-rules";
import { audit, LINK_FIELDS, resolveAccountLink, teamRecordsNaming } from "./records";

/** Who the audit log says made the sync's changes. */
export const SYNC_ACTOR = "sync:keycloak";

const PLACE_FIELDS = ["active", "synced"] as const;
const PERSON_FIELDS = ["name", "email"] as const;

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

class StalePlace extends Error {}

const isRetryable = (error: unknown) =>
  error instanceof StalePlace || ["P2002", "P2034"].includes((error as { code?: string }).code ?? "");

/** Brings the account's places in teams in line with its groups and roles. */
export async function syncTeams(identity: SyncIdentity, rules: SyncRule[] = getTeamSyncRules()): Promise<SyncOutcome> {
  if (rules.length === 0) return "off";
  const keys = teamKeysFor(rules, identity);
  if (!keys) return "no_groups_claim";

  const teams = keys.size > 0 ? await prisma.team.findMany({ where: { key: { in: [...keys] } }, select: { id: true, key: true } }) : [];
  const unknown = [...keys].filter((key) => !teams.some((team) => team.key === key));
  if (unknown.length > 0) logger.debug({ keys: unknown }, "team sync: no team has these keys");

  const memberId = await memberFor(identity, teams.length > 0);
  if (!memberId) return "not_a_member";

  // Two refreshes of one account at once can both plan from the same state; the loser starts again from the new one.
  for (let attempt = 1; ; attempt++) {
    try {
      await applyPlaces(memberId, new Set(teams.map((team) => team.id)));
      return "done";
    } catch (error) {
      if (attempt >= 3 || !isRetryable(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt + Math.random() * 50));
    }
  }
}

/**
 * The member the account is (see resolveAccountLink). When it is none yet and its groups put it in a team, a person
 * is added for it and linked, if Keycloak verified its email; without one, an admin adds them by hand.
 */
async function memberFor(identity: SyncIdentity, inSomeTeam: boolean): Promise<string | null> {
  const found = await resolveAccountLink(identity);
  if ("memberId" in found) return found.memberId;
  if (!inSomeTeam) return null;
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
      const person = { name: identity.accountName, email };
      const member = await tx.member.create({ data: person });
      await audit(tx, { actor: SYNC_ACTOR, action: "create", objectType: "member", objectId: member.id, changes: diffChanges(null, person, PERSON_FIELDS) });
      const data = { accountId: identity.accountId, accountName: identity.accountName, email, memberId: member.id };
      const link = await tx.accountLink.create({ data });
      await audit(tx, { actor: SYNC_ACTOR, action: "create", objectType: "link", objectId: link.id, changes: diffChanges(null, data, LINK_FIELDS) });
      return member.id;
    });
  } catch (error) {
    // Two first sign-ins at once: the other one added the person.
    if ((error as { code?: string }).code !== "P2002") throw error;
    const link = await prisma.accountLink.findUnique({ where: { accountId: identity.accountId } });
    return link?.memberId ?? null;
  }
}

async function applyPlaces(memberId: string, teamIds: Set<string>) {
  const places = await prisma.membership.findMany({ where: { memberId } });
  const plan = planPlaces(places, teamIds);
  if (plan.create.length + plan.update.length + plan.leave.length === 0) return;

  // A place the team still has records naming the person for stays, inactive, like a member who left.
  const leaving = await Promise.all(plan.leave.map(async (place) => ({ place, keep: (await teamRecordsNaming(place.teamId, memberId)).length > 0 })));
  const versionOf = (id: string) => places.find((p) => p.id === id)!.version;

  await prisma.$transaction(async (tx) => {
    for (const teamId of plan.create) {
      const data = { teamId, memberId, manual: false, synced: true, active: true };
      await tx.membership.create({ data });
      await audit(tx, { actor: SYNC_ACTOR, action: "create", objectType: "member", objectId: memberId, teamId, changes: diffChanges(null, data, PLACE_FIELDS) });
    }
    for (const { id, data } of plan.update) {
      const before = places.find((p) => p.id === id)!;
      const { count } = await tx.membership.updateMany({ where: { id, version: before.version }, data: { ...data, version: { increment: 1 } } });
      if (count === 0) throw new StalePlace();
      await audit(tx, { actor: SYNC_ACTOR, action: "update", objectType: "member", objectId: memberId, teamId: before.teamId, changes: diffChanges(before, { ...before, ...data }, PLACE_FIELDS) });
    }
    for (const { place, keep } of leaving) {
      const where = { id: place.id, version: versionOf(place.id) };
      const { count } = keep
        ? await tx.membership.updateMany({ where, data: { synced: false, active: false, version: { increment: 1 } } })
        : await tx.membership.deleteMany({ where });
      if (count === 0) throw new StalePlace();
      await audit(tx, keep
        ? { actor: SYNC_ACTOR, action: "update", objectType: "member", objectId: memberId, teamId: place.teamId, changes: diffChanges(place, { ...place, synced: false, active: false }, PLACE_FIELDS) }
        : { actor: SYNC_ACTOR, action: "delete", objectType: "member", objectId: memberId, teamId: place.teamId, changes: diffChanges(place, null, PLACE_FIELDS) });
    }
  });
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
