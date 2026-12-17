import { describe, expect, it } from "vitest";

import { clientsInRules, createKeycloakAdmin } from "./keycloak-admin";
import { parseSyncRules } from "./team-sync-rules";

const rules = (value: string) => parseSyncRules(value).rules;

describe("clientsInRules", () => {
  it("lists the clients whose roles rules name", () => {
    expect(clientsInRules(rules("/teams/*=$1, officer=club, app:frc=frc, app:*-lead=$1, *:x=y"))).toEqual({ clients: ["app"], unsupported: ["*:x"] });
  });
});

describe("createKeycloakAdmin", () => {
  const settings = { issuer: "https://sso.example.test/realms/team", clientId: "sync", clientSecret: "s" };

  function fakeKeycloak(users: Record<string, { enabled: boolean; groups: string[]; realm: string[]; app: string[] }>) {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.endsWith("/protocol/openid-connect/token")) return json({ access_token: "t", expires_in: 60 });
      const path = url.replace("https://sso.example.test/admin/realms/team", "");
      if (path.startsWith("/clients?")) return json([{ id: "app-uuid" }]);
      if (path === "/users/count") return json(Object.keys(users).length);
      const [, , id, ...rest] = path.split("?")[0].split("/");
      const user = users[id];
      if (!user) return json({ error: "not found" }, 404);
      const tail = rest.join("/");
      if (tail === "") return json({ enabled: user.enabled });
      if (tail === "groups") return json(user.groups.map((path) => ({ path })));
      if (tail === "role-mappings/realm/composite") return json(user.realm.map((name) => ({ name })));
      if (tail === "role-mappings/clients/app-uuid/composite") return json(user.app.map((name) => ({ name })));
      return json({}, 500);
    }) as typeof fetch;
    return { fetchImpl, calls };
  }

  it("reads groups and roles the way a token carries them", async () => {
    const { fetchImpl } = fakeKeycloak({ u1: { enabled: true, groups: ["/teams/frc"], realm: ["member"], app: ["lead"] } });
    const admin = createKeycloakAdmin(settings, fetchImpl);
    const r = rules("/teams/*=$1, app:lead=frc");
    expect(await admin.claimsOf("u1", r, ["app"])).toEqual({ groups: ["/teams/frc"], roles: ["member", "app:lead"] });
  });

  it("treats a deleted or disabled account as having nothing", async () => {
    const { fetchImpl } = fakeKeycloak({ off: { enabled: false, groups: ["/teams/frc"], realm: [], app: [] } });
    const admin = createKeycloakAdmin(settings, fetchImpl);
    expect(await admin.claimsOf("gone", rules("/teams/*=$1"), [])).toBeNull();
    expect(await admin.claimsOf("off", rules("/teams/*=$1"), [])).toBeNull();
  });

  it("refuses an issuer that is not a realm URL, and copes with a trailing slash", async () => {
    expect(() => createKeycloakAdmin({ ...settings, issuer: "https://sso.example.test/team" })).toThrow(/realm URL/);
    const { fetchImpl, calls } = fakeKeycloak({ u1: { enabled: true, groups: [], realm: [], app: [] } });
    const admin = createKeycloakAdmin({ ...settings, issuer: "https://sso.example.test/realms/team/" }, fetchImpl);
    await admin.check();
    expect(calls.filter((c) => c.includes("//users") || c.includes("team//"))).toEqual([]);
  });

  it("stops when the admin API does not answer for the realm, instead of reading everyone as deleted", async () => {
    const fetchImpl = (async (url: string) => url.endsWith("/token")
      ? new Response(JSON.stringify({ access_token: "t", expires_in: 60 }))
      : new Response("{}", { status: 404 })) as typeof fetch;
    await expect(createKeycloakAdmin(settings, fetchImpl).check()).rejects.toThrow(/not found/);
  });

  it("asks only what the rules need, with one token", async () => {
    const { fetchImpl, calls } = fakeKeycloak({ u1: { enabled: true, groups: ["/teams/frc"], realm: ["member"], app: [] } });
    const admin = createKeycloakAdmin(settings, fetchImpl);
    await admin.claimsOf("u1", rules("/teams/*=$1"), []);
    await admin.claimsOf("u1", rules("/teams/*=$1"), []);
    expect(calls.filter((c) => c.includes("token"))).toHaveLength(1);
    expect(calls.some((c) => c.includes("role-mappings"))).toBe(false);
  });
});
