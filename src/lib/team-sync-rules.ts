// TEAM_SYNC_RULES: which Keycloak groups and roles put a person in which team, read at sign-in, at every token
// refresh and by the scheduled sync job. Kept free of Auth.js, env access and the database so it is easy to test.
//
// A comma-separated list of `<match>=<team>`:
//   /teams/*=$1                a group path (starts with "/"); each * is one path segment, $1 the first one
//   /teams/frc6083/*=FRC 6083  every subgroup of a group
//   frc-member=FRC 6083        a realm role; `<client>:<role>` for a client role; * matches within the name
// The team is the label shown on the member (their "teams"); it does not change their points or rules.

export type SyncRule = { source: "group" | "role"; match: string; team: string; regex: RegExp };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Reads TEAM_SYNC_RULES; every problem is listed, for the start-up check. */
export function parseSyncRules(value: string | undefined): { rules: SyncRule[]; errors: string[] } {
  const rules: SyncRule[] = [];
  const errors: string[] = [];
  for (const entry of (value ?? "").split(",").map((e) => e.trim()).filter(Boolean)) {
    const at = entry.lastIndexOf("=");
    const match = at > 0 ? entry.slice(0, at).trim() : "";
    const team = at > 0 ? entry.slice(at + 1).trim() : "";
    if (!match || !team) {
      errors.push(`TEAM_SYNC_RULES: "${entry}" is not <group or role>=<team>`);
      continue;
    }
    const source = match.startsWith("/") ? "group" : "role";
    const wildcards = match.split("*").length - 1;
    const used = [...team.matchAll(/\$(\d)/g)].map((m) => Number(m[1]));
    if (used.some((n) => n < 1 || n > wildcards)) {
      errors.push(`TEAM_SYNC_RULES: "${entry}" uses a $ number its match has no * for`);
      continue;
    }
    // A * never spans a "/" of a group path, nor the ":" between a client and its role.
    const any = source === "group" ? "([^/]+)" : "([^:]+)";
    rules.push({ source, match, team, regex: new RegExp(`^${match.split("*").map(escape).join(any)}$`) });
  }
  return { rules, errors };
}

/** The groups claim (`OIDC_GROUPS_CLAIM`, a dot path) of a token, or null when the token has none. */
export function readGroups(payload: unknown, claim: string): string[] | null {
  let value: unknown = payload;
  for (const key of claim.split(".")) {
    value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  }
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
}

/**
 * The teams a person's groups and roles put them in. Null when a rule reads groups but the token has no
 * groups claim at all (a missing mapper, not "in no group"): the sync must then change nothing rather than take
 * everyone out of their teams.
 */
export function teamsFor(rules: SyncRule[], claims: { groups: string[] | null; roles: string[] }): Set<string> | null {
  if (claims.groups === null && rules.some((rule) => rule.source === "group")) return null;
  const keys = new Set<string>();
  for (const rule of rules) {
    for (const value of rule.source === "group" ? claims.groups ?? [] : claims.roles) {
      const found = rule.regex.exec(value);
      if (found) keys.add(rule.team.replace(/\$(\d)/g, (_, n: string) => found[Number(n)]));
    }
  }
  return keys;
}

export type SyncedState = { teams: string[]; active: boolean; synced: boolean };

/**
 * What the sync changes on a member, given the teams their groups and roles now put them in. In a team: their teams
 * follow Keycloak, and someone who joins (or comes back) is made active; one an admin marked inactive while in a team
 * stays so. In none: only a member who was in one through Keycloak leaves, marked inactive (their records stay).
 * Members never in a Keycloak team (mentors, people kept by hand) are left as they are.
 */
export function planMember(member: SyncedState, teams: Set<string>): Partial<SyncedState> {
  const next: SyncedState = teams.size > 0
    ? { teams: [...teams].sort(), synced: true, active: member.synced ? member.active : true }
    : member.synced ? { teams: [], synced: false, active: false } : member;
  return Object.fromEntries(Object.entries(next).filter(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify(member[key as keyof SyncedState]))) as Partial<SyncedState>;
}
