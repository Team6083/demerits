import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from "jose";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import NextAuth, { type DefaultSession } from "next-auth";
import { getToken } from "next-auth/jwt";
import Keycloak from "next-auth/providers/keycloak";

import { evaluateAccess, extractRoles, parseTokenAlgorithms } from "./lib/auth-roles";
import { getAdminRoles, getAllowedRoles, getGroupsClaim, getOfficerRoles } from "./lib/config";
import { syncTeamsQuietly } from "./lib/data/team-sync";
import { logger } from "./lib/logger";
import { shareRecent } from "./lib/share-recent";
import { readGroups } from "./lib/team-sync-rules";

declare module "next-auth" {
  interface Session {
    user: {
      isAdmin: boolean;
      /** Admins and officers: may change records and members. */
      canEdit: boolean;
      allowed: boolean;
      roles: string[];
      /** `email` when the identity provider verified it; only a verified email links the account to a member. */
      verifiedEmail: string | null;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    sub?: string;
    // Roles from the last signature-verified access token.
    roles?: string[];
    // The ID token's email_verified at sign-in.
    emailVerified?: boolean;
    accessToken?: string;
    accessTokenExpiresAt?: number;
    refreshToken?: string;
    idToken?: string;
  }
}

const TOKEN_ALGORITHMS = parseTokenAlgorithms(process.env.AUTH_KEYCLOAK_ALGORITHMS);
const CLOCK_TOLERANCE_SEC = 60;

const keycloakIssuer = () => process.env.AUTH_KEYCLOAK_ISSUER!;
const clientId = () => process.env.AUTH_KEYCLOAK_ID!;

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Thrown when the token itself is bad (as opposed to Keycloak being unreachable). */
class InvalidTokenError extends Error {}

/**
 * Verifies an access token obtained over the back channel (signature from the issuer's JWKS, `iss`, `exp`, `azp`
 * equal to our client id, and `sub`) and returns its subject, roles and groups (null when it has no groups claim).
 */
async function verifyAccessToken(accessToken: string): Promise<{ sub: string; roles: string[]; groups: string[] | null }> {
  // Refetches on an unknown kid at most once a minute, process-wide.
  jwks ??= createRemoteJWKSet(new URL(`${keycloakIssuer()}/protocol/openid-connect/certs`), {
    cooldownDuration: 60_000,
  });

  try {
    const { payload } = await jwtVerify(accessToken, jwks, {
      issuer: keycloakIssuer(),
      algorithms: TOKEN_ALGORITHMS,
      clockTolerance: CLOCK_TOLERANCE_SEC,
    });
    if (payload.azp !== clientId()) throw new InvalidTokenError("azp does not match the client id");
    if (typeof payload.sub !== "string" || !payload.sub) throw new InvalidTokenError("missing sub");
    return { sub: payload.sub, roles: extractRoles(payload), groups: readGroups(payload, getGroupsClaim()) };
  } catch (error) {
    if (error instanceof InvalidTokenError || error instanceof joseErrors.JOSEError && !(error instanceof joseErrors.JWKSTimeout)) {
      throw error instanceof InvalidTokenError ? error : new InvalidTokenError(error.code);
    }
    throw error;
  }
}

function accessFor(roles: string[]) {
  return evaluateAccess(roles, getAdminRoles(), getAllowedRoles(), getOfficerRoles());
}

type RefreshedTokens = { access_token: string; expires_in: number; refresh_token?: string; id_token?: string };

// One refresh per refresh token, shared for a minute: see src/lib/share-recent.ts for why. Kept on globalThis because
// the proxy and the pages are bundled separately, each with its own copy of this module, in one server process.
const globalForRefresh = globalThis as { demeritsShareRefresh?: ReturnType<typeof shareRecent<RefreshedTokens>> };
const shareRefresh = globalForRefresh.demeritsShareRefresh ??= shareRecent<RefreshedTokens>(60_000);

// The proxy and the page both see the same refresh (see above): sync the person's teams once for it, not per caller.
const globalForSync = globalThis as { demeritsShareSync?: ReturnType<typeof shareRecent<void>> };
const shareSync = globalForSync.demeritsShareSync ??= shareRecent<void>(60_000);

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Buffer.from(digest).toString("base64url");
}

async function refreshTokensOnce(refreshToken: string) {
  return shareRefresh(await sha256(refreshToken), () => refreshTokens(refreshToken));
}

async function refreshTokens(refreshToken: string): Promise<RefreshedTokens> {
  const response = await fetch(`${keycloakIssuer()}/protocol/openid-connect/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId(),
      client_secret: process.env.AUTH_KEYCLOAK_SECRET!,
      refresh_token: refreshToken,
    }),
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error("refresh failed"), { oauthError: body?.error as string | undefined });
  return body as RefreshedTokens;
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [Keycloak({ checks: ["pkce", "state", "nonce"] })],
  session: { strategy: "jwt" },
  pages: { error: "/auth/error" },
  callbacks: {
    async signIn({ account }) {
      if (account?.provider !== "keycloak" || !account.access_token) return "/auth/error?error=Configuration";
      try {
        const { roles } = await verifyAccessToken(account.access_token);
        if (!accessFor(roles).allowed) return "/auth/error?error=MissingRole";
        return true;
      } catch (error) {
        if (error instanceof InvalidTokenError) {
          logger.warn({ reason: error.message }, "access token rejected at sign-in");
          return "/auth/error?error=AccessDenied";
        }
        logger.error({ err: error instanceof Error ? error.name : "unknown" }, "could not verify access token at sign-in");
        return "/auth/error?error=VerificationUnavailable";
      }
    },

    async jwt({ token, account, trigger, profile }) {
      if (trigger === "signIn" && account) {
        const { sub, roles, groups } = await verifyAccessToken(account.access_token!);
        const emailVerified = profile?.email_verified === true;
        await syncTeamsQuietly({ accountId: sub, accountName: token.name || token.email || sub,
          email: emailVerified ? token.email ?? null : null, groups, roles });
        return {
          ...token,
          sub,
          roles,
          emailVerified,
          accessToken: account.access_token,
          accessTokenExpiresAt: account.expires_at,
          refreshToken: account.refresh_token,
          idToken: account.id_token,
        };
      }

      // Refresh shortly before the access token expires, so roles follow Keycloak within minutes.
      if (!token.accessTokenExpiresAt || Date.now() / 1000 < token.accessTokenExpiresAt - 10) return token;
      if (!token.refreshToken) return null;

      try {
        const tokens = await refreshTokensOnce(token.refreshToken);
        const { sub, roles, groups } = await verifyAccessToken(tokens.access_token);
        if (sub !== token.sub) {
          logger.warn("ending session: refreshed token belongs to another subject");
          return null;
        }
        if (!accessFor(roles).allowed) {
          logger.info("ending session: user no longer has a role in ALLOWED_ROLES");
          return null;
        }
        // Teams follow Keycloak groups within one access token lifetime, like roles.
        await shareSync(await sha256(tokens.access_token), () => syncTeamsQuietly({ accountId: sub, accountName: token.name || token.email || sub,
          email: token.emailVerified === true ? token.email ?? null : null, groups, roles }));
        return {
          ...token,
          roles,
          accessToken: tokens.access_token,
          accessTokenExpiresAt: Math.floor(Date.now() / 1000) + tokens.expires_in,
          // Rotation: Keycloak returns a new refresh token and revokes the old one.
          refreshToken: tokens.refresh_token ?? token.refreshToken,
          idToken: tokens.id_token ?? token.idToken,
        };
      } catch (error) {
        const oauthError = (error as { oauthError?: string }).oauthError;
        if (oauthError === "invalid_grant" || error instanceof InvalidTokenError) {
          logger.info({ reason: oauthError ?? (error as Error).message }, "ending session: refresh rejected");
          return null;
        }
        // Keycloak unreachable: keep the session and its last verified roles, try again on the next request.
        logger.warn({ err: error instanceof Error ? error.name : "unknown" }, "could not refresh access token");
        return token;
      }
    },

    session({ session, token }) {
      // Roles are re-evaluated against the current settings on every request.
      const roles = token.roles ?? [];
      const { isAdmin, canEdit, allowed } = accessFor(roles);
      session.user = { ...session.user, id: token.sub ?? "", roles, isAdmin, canEdit, allowed,
        verifiedEmail: token.emailVerified === true ? token.email ?? null : null };
      return session;
    },
  },
});

/**
 * Signs out of Auth.js and then ends the Keycloak SSO session through its end_session endpoint, which sends the
 * browser back to the app. Only call it from a server action (a POST), so a link cannot log people out.
 */
export async function signOutAndEndKeycloakSession(): Promise<never> {
  const requestHeaders = await headers();
  const forwardedProto = requestHeaders.get("x-forwarded-proto")?.split(",")[0];
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const origin = process.env.AUTH_URL ? new URL(process.env.AUTH_URL).origin : `${forwardedProto ?? "http"}://${host}`;

  const secureCookie = origin.startsWith("https:");
  const token = await getToken({
    req: { headers: requestHeaders },
    secret: process.env.AUTH_SECRET,
    secureCookie,
    salt: secureCookie ? "__Secure-authjs.session-token" : "authjs.session-token",
  });

  await signOut({ redirect: false });

  const logoutUrl = new URL(`${keycloakIssuer()}/protocol/openid-connect/logout`);
  logoutUrl.searchParams.set("post_logout_redirect_uri", origin);
  if (typeof token?.idToken === "string") {
    logoutUrl.searchParams.set("id_token_hint", token.idToken);
  } else {
    logoutUrl.searchParams.set("client_id", clientId());
  }
  redirect(logoutUrl.toString());
}
