// TEAM_SYNC_RULES: which Keycloak groups and roles put a person in which team, read at sign-in and at every token
// refresh. Kept free of Auth.js, env access and the database so it is easy to test.
//
// A comma-separated list of `<match>=<team key>`:
//   /teams/*=$1               a group path (starts with "/"); each * is one path segment, $1 the first one
//   /teams/frc6083/*=frc6083  every subgroup of a group
//   frc-member=frc6083        a realm role; `<client>:<role>` for a client role; * matches within the name
// The team key is the team's `key`, fixed when the team is set up, so renaming a team keeps the rules working.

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
      errors.push(`TEAM_SYNC_RULES: "${entry}" is not <group or role>=<team key>`);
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
 * The keys of the teams a person's groups and roles put them in. Null when a rule reads groups but the token has no
 * groups claim at all (a missing mapper, not "in no group"): the sync must then change nothing rather than take
 * everyone out of their teams.
 */
export function teamKeysFor(rules: SyncRule[], claims: { groups: string[] | null; roles: string[] }): Set<string> | null {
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

export type PlaceState = { id: string; teamId: string; manual: boolean; synced: boolean; active: boolean };

/**
 * What the sync changes in a person's places in teams, given the teams their groups and roles now put them in:
 * places to make (added by the sync only), to change, and to take away. A place the sync made comes back active; one
 * an admin also added stays when the sync lets go of it. `leave` lists places neither keeps: the caller deletes them,
 * or marks them inactive while the team still has records naming the person.
 */
export function planPlaces(places: PlaceState[], teamIds: Set<string>) {
  const create = [...teamIds].filter((teamId) => !places.some((p) => p.teamId === teamId));
  const update: { id: string; data: { synced: boolean; active?: boolean } }[] = [];
  const leave: PlaceState[] = [];
  for (const place of places) {
    if (teamIds.has(place.teamId)) {
      // Only a place the sync itself let go of (inactive, kept for its records); one an admin marked inactive stays so.
      const reactivate = !place.synced && !place.manual && !place.active;
      if (!place.synced || reactivate) update.push({ id: place.id, data: { synced: true, ...(reactivate ? { active: true } : {}) } });
    } else if (place.synced) {
      if (place.manual) update.push({ id: place.id, data: { synced: false } });
      else leave.push(place);
    }
  }
  return { create, update, leave };
}
