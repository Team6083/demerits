// Pure helpers for turning Keycloak token claims into a flat role list and checking it against the
// ADMIN_ROLES / ALLOWED_ROLES settings. Kept free of Auth.js and env access so it is easy to test.
//
// Role syntax: realm roles are written as-is ("officer"), client roles as "<client-id>:<role>".

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/**
 * Union of realm roles (`realm_access.roles`) and client roles (`resource_access.<client>.roles`, returned as
 * `client:role`).
 */
export function extractRoles(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const claims = payload as { realm_access?: { roles?: unknown }; resource_access?: unknown };

  const roles = new Set<string>(toStringArray(claims.realm_access?.roles));
  const resourceAccess = claims.resource_access;
  if (resourceAccess && typeof resourceAccess === "object") {
    for (const [client, access] of Object.entries(resourceAccess)) {
      for (const role of toStringArray((access as { roles?: unknown } | null)?.roles)) {
        roles.add(`${client}:${role}`);
      }
    }
  }
  return [...roles];
}

export function evaluateAccess(
  userRoles: string[],
  adminRoles: string[],
  allowedRoles: string[],
): { isAdmin: boolean; allowed: boolean } {
  const isAdmin = userRoles.some((role) => adminRoles.includes(role));
  // Admins are always allowed; an empty ALLOWED_ROLES means no restriction.
  const allowed = isAdmin || allowedRoles.length === 0 || userRoles.some((role) => allowedRoles.includes(role));
  return { isAdmin, allowed };
}

// Access token signature algorithms we accept. Asymmetric only: never none or HS*.
const ASYMMETRIC_ALGORITHM = /^(RS|PS|ES)(256|384|512)$|^EdDSA$/;

/** AUTH_KEYCLOAK_ALGORITHMS, defaulting to RS256. Throws on anything that isn't an asymmetric algorithm. */
export function parseTokenAlgorithms(value: string | undefined): string[] {
  const algorithms = (value ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  const invalid = algorithms.filter((alg) => !ASYMMETRIC_ALGORITHM.test(alg));
  if (invalid.length > 0) {
    throw new Error(`AUTH_KEYCLOAK_ALGORITHMS contains unsupported algorithm(s): ${invalid.join(", ")}`);
  }
  return algorithms.length > 0 ? algorithms : ["RS256"];
}
