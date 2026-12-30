/**
 * Runtime, server-side configuration.
 *
 * Values are read from `process.env` on each call (not NEXT_PUBLIC_* build-time inlining) so a single
 * container image can be configured per environment. Use this module on the server only.
 */

import { SUPPORTED_LOCALES } from "@/i18n/locales";
import { parseTokenAlgorithms } from "./auth-roles";
import { parseSyncRules, type SyncRule } from "./team-sync-rules";

type Env = Record<string, string | undefined>;

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** An empty string counts as unset. */
function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** Display name of the organisation running this instance (`ORG_NAME`). Empty when unset. */
export function getOrgName(env: Env = process.env): string {
  return read(env, "ORG_NAME") ?? "";
}

/** IANA time zone used to show and enter dates: the process's own zone, set with the standard `TZ` variable. */
export function getTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function getLogLevel(env: Env = process.env): LogLevel {
  const value = read(env, "LOG_LEVEL")?.toLowerCase();
  return (LOG_LEVELS as readonly string[]).includes(value ?? "") ? (value as LogLevel) : "info";
}

/** Splits a comma-separated setting into trimmed entries. Blank entries are dropped. */
export function parseCommaList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function getAdminRoles(env: Env = process.env): string[] {
  return parseCommaList(env.ADMIN_ROLES);
}

/** Roles of the team officers, who change records and members but not the rules. */
export function getOfficerRoles(env: Env = process.env): string[] {
  return parseCommaList(env.OFFICER_ROLES);
}

export function getAllowedRoles(env: Env = process.env): string[] {
  return parseCommaList(env.ALLOWED_ROLES);
}

/** TEAM_SYNC_RULES (see src/lib/team-sync-rules.ts); empty when unset, which turns the team sync off. */
export function getTeamSyncRules(env: Env = process.env): SyncRule[] {
  return parseSyncRules(env.TEAM_SYNC_RULES).rules;
}

/** The access token claim that lists the person's groups (`OIDC_GROUPS_CLAIM`, a dot path; default `groups`). */
export function getGroupsClaim(env: Env = process.env): string {
  return read(env, "OIDC_GROUPS_CLAIM") ?? "groups";
}

/** The settings the Slack messages need: all of them, or none to leave Slack off. */
const SLACK_SETTINGS = ["SLACK_WEBHOOK_URL", "SLACK_REPORTS_CHANNEL_ID", "SLACK_CLAIMS_CHANNEL_ID", "SLACK_ASSIGNMENTS_CHANNEL_ID", "PUBLIC_BASE_URL"] as const;

export type SlackConfig = {
  /** A secret: whoever has it can post. Never log it. */
  webhookUrl: string;
  reportsChannel: string;
  claimsChannel: string;
  assignmentsChannel: string;
  /** The address people open the app at, for links. */
  baseUrl: string;
  locale: string;
};

/** Where to post to Slack, or null when it is not set up. */
export function getSlackConfig(env: Env = process.env): SlackConfig | null {
  const [webhookUrl, reportsChannel, claimsChannel, assignmentsChannel, baseUrl] = SLACK_SETTINGS.map((name) => read(env, name));
  if (!webhookUrl || !reportsChannel || !claimsChannel || !assignmentsChannel || !baseUrl) return null;
  return { webhookUrl, reportsChannel, claimsChannel, assignmentsChannel, baseUrl, locale: read(env, "SLACK_LOCALE") ?? "en" };
}

function slackErrors(env: Env): string[] {
  const missing = SLACK_SETTINGS.filter((name) => !read(env, name));
  if (missing.length === SLACK_SETTINGS.length) return [];
  const errors = missing.map((name) => `${name} is required for Slack messages: set all of ${SLACK_SETTINGS.join(", ")}, or none`);
  for (const name of ["SLACK_WEBHOOK_URL", "PUBLIC_BASE_URL"] as const) {
    const value = read(env, name);
    // Without the value: the webhook's address is a secret.
    if (value && !isHttpsOrigin(value)) errors.push(`${name} must be an https URL`);
  }
  for (const name of SLACK_SETTINGS.filter((setting) => setting.endsWith("_CHANNEL_ID"))) {
    const value = read(env, name);
    if (value && !/^[CG][A-Z0-9]{6,}$/.test(value)) errors.push(`${name} must be a channel ID (such as C0123456789), not a name`);
  }
  const locale = read(env, "SLACK_LOCALE");
  if (locale && !SUPPORTED_LOCALES.includes(locale)) errors.push(`SLACK_LOCALE "${locale}" is not one of ${SUPPORTED_LOCALES.join(", ")}`);
  return errors;
}

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Hides the password of a connection string, keeping the rest readable. */
export function maskConnectionString(value: string): string {
  try {
    const url = new URL(value);
    if (url.password) url.password = "***";
    return url.toString();
  } catch {
    return "(unparseable)";
  }
}

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.hostname === "localhost";
  } catch {
    return false;
  }
}

/**
 * Checks every setting at once. Returns all problems (empty when valid), warnings about settings that start but
 * likely do not work as intended, and a one-line summary of the effective values with secrets masked.
 * Called at startup, which exits on errors.
 */
export function validateConfig(env: Env = process.env): { errors: string[]; warnings: string[]; summary: string } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === "production";

  for (const name of ["DATABASE_URL", "AUTH_KEYCLOAK_ISSUER", "AUTH_KEYCLOAK_ID", "AUTH_KEYCLOAK_SECRET"]) {
    if (!read(env, name)) errors.push(`${name} is required`);
  }
  if (production && !read(env, "AUTH_SECRET")) errors.push("AUTH_SECRET is required in production");

  const databaseUrl = read(env, "DATABASE_URL");
  if (databaseUrl && !/^mongodb(\+srv)?:\/\//.test(databaseUrl)) {
    errors.push("DATABASE_URL must be a MongoDB connection string (mongodb:// or mongodb+srv://)");
  }

  const issuer = read(env, "AUTH_KEYCLOAK_ISSUER");
  if (issuer && !isHttpsOrigin(issuer)) {
    errors.push("AUTH_KEYCLOAK_ISSUER must be an https URL (e.g. https://sso.example.org/realms/team)");
  }

  try {
    parseTokenAlgorithms(env.AUTH_KEYCLOAK_ALGORITHMS);
  } catch (error) {
    errors.push((error as Error).message);
  }

  const authUrl = read(env, "AUTH_URL");
  if (authUrl && !isHttpsOrigin(authUrl)) errors.push("AUTH_URL must be the https address people open (e.g. https://demerits.example.org)");

  const logLevel = read(env, "LOG_LEVEL");
  if (logLevel && !(LOG_LEVELS as readonly string[]).includes(logLevel.toLowerCase())) {
    errors.push(`LOG_LEVEL "${logLevel}" is not one of ${LOG_LEVELS.join(", ")}`);
  }

  const tz = read(env, "TZ");
  if (tz && !isValidTimeZone(tz)) errors.push(`TZ "${tz}" is not a valid IANA time zone (e.g. Asia/Taipei)`);

  const adminRoles = getAdminRoles(env);
  if (adminRoles.length === 0) {
    warnings.push(getOfficerRoles(env).length > 0
      ? "ADMIN_ROLES is not set: nobody can change the rules (choices, seasons, reminder settings) or unlink accounts"
      : "ADMIN_ROLES is not set: nobody can add or change records");
  }

  const allowedRoles = getAllowedRoles(env);
  if (allowedRoles.length === 0) {
    warnings.push("ALLOWED_ROLES is not set: everyone who can sign in to the realm can read every record");
  }
  const syncRules = parseSyncRules(env.TEAM_SYNC_RULES);
  errors.push(...syncRules.errors, ...slackErrors(env));
  const slack = getSlackConfig(env);

  const set = (name: string) => (read(env, name) ? "set" : "unset");
  const summary = [
    "config:",
    `DATABASE_URL=${databaseUrl ? maskConnectionString(databaseUrl) : "unset"}`,
    `AUTH_KEYCLOAK_ISSUER=${issuer ?? "unset"}`,
    `AUTH_KEYCLOAK_ID=${read(env, "AUTH_KEYCLOAK_ID") ?? "unset"}`,
    `AUTH_KEYCLOAK_SECRET=${set("AUTH_KEYCLOAK_SECRET")}`,
    `AUTH_SECRET=${set("AUTH_SECRET")}`,
    `AUTH_URL=${authUrl ?? "unset"}`,
    `ADMIN_ROLES=${adminRoles.join(",") || "unset"}`,
    `OFFICER_ROLES=${getOfficerRoles(env).join(",") || "unset"}`,
    `ALLOWED_ROLES=${allowedRoles.join(",") || "(no restriction: everyone who can sign in)"}`,
    `TEAM_SYNC_RULES=${syncRules.rules.map((r) => `${r.match}=${r.team}`).join(",") || "(unset: teams are kept by hand only)"}`,
    ...(syncRules.rules.some((r) => r.source === "group") ? [`OIDC_GROUPS_CLAIM=${getGroupsClaim(env)}`] : []),
    ...(slack
      ? [
        "SLACK_WEBHOOK_URL=set",
        `SLACK_REPORTS_CHANNEL_ID=${slack.reportsChannel}`,
        `SLACK_CLAIMS_CHANNEL_ID=${slack.claimsChannel}`,
        `SLACK_ASSIGNMENTS_CHANNEL_ID=${slack.assignmentsChannel}`,
        `SLACK_LOCALE=${slack.locale}`,
        `PUBLIC_BASE_URL=${slack.baseUrl}`,
      ]
      : ["SLACK_WEBHOOK_URL=(unset: Slack messages are off)"]),
    `ORG_NAME=${getOrgName(env) || "unset"}`,
    `TZ=${tz ?? `${getTimeZone()} (unset)`}`,
    `LOG_LEVEL=${getLogLevel(env)}`,
  ].join(" ");

  return { errors, warnings, summary };
}
