// Reads people's groups and roles from Keycloak's admin API, for the scheduled team sync (scripts/sync-teams.ts):
// people who no longer sign in still leave the teams their groups no longer put them in. Uses its own client with a
// service account (TEAM_SYNC_CLIENT_ID / TEAM_SYNC_CLIENT_SECRET) that may view users (realm-management view-users,
// and view-clients when a rule names a client role).

import type { SyncRule } from "./team-sync-rules";

export type KeycloakAdminSettings = { issuer: string; clientId: string; clientSecret: string };

/** What a person's token would say: their group paths and roles; null when the account is gone or disabled. */
export type KeycloakClaims = { groups: string[]; roles: string[] } | null;

/** The clients whose roles the rules name (`<client>:<role>`), which the admin API is asked about one by one. */
export function clientsInRules(rules: SyncRule[]): { clients: string[]; unsupported: string[] } {
  const clients = new Set<string>();
  const unsupported: string[] = [];
  for (const rule of rules) {
    if (rule.source !== "role" || !rule.match.includes(":")) continue;
    const client = rule.match.slice(0, rule.match.indexOf(":"));
    if (client.includes("*")) unsupported.push(rule.match);
    else clients.add(client);
  }
  return { clients: [...clients], unsupported };
}

/** How long one call to Keycloak may take, so a stalled answer cannot hang the scheduled job. */
const TIMEOUT_MS = 15_000;

export function createKeycloakAdmin(settings: KeycloakAdminSettings, fetchImpl: typeof fetch = fetch) {
  // A wrong address would make every user look deleted (404), so anything but a realm URL is refused up front.
  const issuer = settings.issuer.replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+(\/.*)?\/realms\/[^/]+$/.test(issuer)) {
    throw new Error("AUTH_KEYCLOAK_ISSUER does not look like a Keycloak realm URL (https://<host>/realms/<realm>)");
  }
  const adminBase = issuer.replace(/\/realms\/([^/]+)$/, "/admin/realms/$1");
  let token: { value: string; expiresAt: number } | null = null;
  const clientUuids = new Map<string, string | null>();

  async function accessToken() {
    if (token && Date.now() < token.expiresAt - 10_000) return token.value;
    const response = await fetchImpl(`${issuer}/protocol/openid-connect/token`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: settings.clientId, client_secret: settings.clientSecret }),
    });
    if (!response.ok) throw new Error(`Keycloak refused the sync client's credentials (${response.status})`);
    const body = await response.json() as { access_token: string; expires_in: number };
    token = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return token.value;
  }

  async function get<T>(path: string): Promise<T | null> {
    const response = await fetchImpl(`${adminBase}${path}`, {
      headers: { authorization: `Bearer ${await accessToken()}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Keycloak admin API ${response.status} for ${path.split("?")[0].replace(/[0-9a-f-]{36}/g, ":id")}`);
    return response.json() as Promise<T>;
  }

  async function clientUuid(clientId: string) {
    if (!clientUuids.has(clientId)) {
      const found = await get<{ id: string }[]>(`/clients?clientId=${encodeURIComponent(clientId)}`);
      clientUuids.set(clientId, found?.[0]?.id ?? null);
    }
    return clientUuids.get(clientId)!;
  }

  /**
   * Checks the admin API answers for this realm with the sync client's rights before any user is read, so a wrong
   * address or missing rights stop the job instead of making every user look deleted.
   */
  async function check() {
    const count = await get<number>("/users/count");
    if (typeof count !== "number") throw new Error("Keycloak admin API not found for this realm: check AUTH_KEYCLOAK_ISSUER");
  }

  /** A user's group paths and (with `clients`) roles, including those from composite roles and groups. */
  async function claimsOf(userId: string, rules: SyncRule[], clients: string[]): Promise<KeycloakClaims> {
    const id = encodeURIComponent(userId);
    const user = await get<{ enabled?: boolean }>(`/users/${id}`);
    if (!user || user.enabled === false) return null;
    const groups = rules.some((r) => r.source === "group")
      ? (await get<{ path: string }[]>(`/users/${id}/groups?first=0&max=1000`) ?? []).map((g) => g.path)
      : [];
    const roles: string[] = [];
    if (rules.some((r) => r.source === "role")) {
      roles.push(...(await get<{ name: string }[]>(`/users/${id}/role-mappings/realm/composite`) ?? []).map((r) => r.name));
      for (const client of clients) {
        const uuid = await clientUuid(client);
        if (!uuid) continue;
        const found = await get<{ name: string }[]>(`/users/${id}/role-mappings/clients/${uuid}/composite`) ?? [];
        roles.push(...found.map((r) => `${client}:${r.name}`));
      }
    }
    return { groups, roles };
  }

  return { check, claimsOf };
}
