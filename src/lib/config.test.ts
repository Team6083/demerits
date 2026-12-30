import { describe, expect, it } from "vitest";

import { getSlackConfig, maskConnectionString, parseCommaList, validateConfig } from "./config";

const valid = {
  DATABASE_URL: "mongodb://user:secret@db:27017/demerits?replicaSet=rs0",
  AUTH_KEYCLOAK_ISSUER: "https://sso.example.test/realms/team",
  AUTH_KEYCLOAK_ID: "demerits-web",
  AUTH_KEYCLOAK_SECRET: "client-secret",
  AUTH_SECRET: "session-secret",
  ADMIN_ROLES: "officer",
  ALLOWED_ROLES: "member",
  NODE_ENV: "production",
};

describe("validateConfig", () => {
  it("accepts a complete configuration and masks secrets in the summary", () => {
    const { errors, warnings, summary } = validateConfig(valid);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(summary).not.toContain("secret@");
    expect(summary).not.toContain("client-secret");
    expect(summary).not.toContain("session-secret");
    expect(summary).toContain("AUTH_KEYCLOAK_SECRET=set");
  });

  it("lists every problem at once", () => {
    const { errors } = validateConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://db",
      AUTH_KEYCLOAK_ISSUER: "http://sso.example.test/realms/team",
      LOG_LEVEL: "loud",
      TZ: "Mars/Olympus",
      AUTH_KEYCLOAK_ALGORITHMS: "HS256",
      AUTH_URL: "http://demerits.example.test",
    });
    expect(errors).toHaveLength(9);
    expect(errors.join("\n")).toMatch(/AUTH_KEYCLOAK_ID is required/);
    expect(errors.join("\n")).toMatch(/AUTH_SECRET is required in production/);
    expect(errors.join("\n")).toMatch(/HS256/);
  });

  it("warns when nobody can change records or everyone can read them", () => {
    const { warnings } = validateConfig({ ...valid, ADMIN_ROLES: " ", ALLOWED_ROLES: "" });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/nobody can add or change records/);
    expect(validateConfig({ ...valid, ADMIN_ROLES: "", OFFICER_ROLES: "captain" }).warnings[0]).toMatch(/nobody can change the rules/);
  });

  it("checks and shows the team sync rules and officer roles", () => {
    const good = validateConfig({ ...valid, TEAM_SYNC_RULES: "/teams/*=$1, ftc-member=FTC", OFFICER_ROLES: "captain, lead" });
    expect(good.errors).toEqual([]);
    expect(good.summary).toContain("TEAM_SYNC_RULES=/teams/*=$1,ftc-member=FTC");
    expect(good.summary).toContain("OIDC_GROUPS_CLAIM=groups");
    expect(good.summary).toContain("OFFICER_ROLES=captain,lead");
    expect(validateConfig({ ...valid, TEAM_SYNC_RULES: "/teams/*" }).errors).toHaveLength(1);
    expect(validateConfig(valid).summary).toContain("TEAM_SYNC_RULES=(unset");
  });

  it("does not require AUTH_SECRET outside production", () => {
    const { errors } = validateConfig({ ...valid, NODE_ENV: "development", AUTH_SECRET: undefined });
    expect(errors).toEqual([]);
  });
});

describe("helpers", () => {
  it("splits comma lists and drops blanks", () => {
    expect(parseCommaList(" a, b ,,c ")).toEqual(["a", "b", "c"]);
    expect(parseCommaList(undefined)).toEqual([]);
  });

  it("masks only the password of a connection string", () => {
    expect(maskConnectionString("mongodb://u:p@h:1/db")).toBe("mongodb://u:***@h:1/db");
    expect(maskConnectionString("not a url")).toBe("(unparseable)");
  });
});

describe("Slack settings", () => {
  const slack = {
    SLACK_WEBHOOK_URL: "https://bot.example.test/services/W1/very-private",
    SLACK_REPORTS_CHANNEL_ID: "C0000REPORTS",
    SLACK_CLAIMS_CHANNEL_ID: "C00000CLAIMS",
    SLACK_ASSIGNMENTS_CHANNEL_ID: "G000000TASKS",
    PUBLIC_BASE_URL: "https://demerits.example.test",
  };

  it("are off when none is set, and the log says so", () => {
    const { errors, summary } = validateConfig(valid);
    expect(errors).toEqual([]);
    expect(summary).toContain("Slack messages are off");
    expect(getSlackConfig(valid)).toBeNull();
  });

  it("are used when all are set, without the webhook's address in the log", () => {
    const { errors, summary } = validateConfig({ ...valid, ...slack });
    expect(errors).toEqual([]);
    expect(summary).toContain("SLACK_WEBHOOK_URL=set");
    expect(summary).not.toContain("very-private");
    expect(getSlackConfig({ ...slack, SLACK_LOCALE: "zh-TW" })).toMatchObject({ claimsChannel: "C00000CLAIMS", locale: "zh-TW" });
  });

  it("must be complete and well-formed", () => {
    expect(validateConfig({ ...valid, SLACK_WEBHOOK_URL: slack.SLACK_WEBHOOK_URL }).errors).toHaveLength(4);
    const { errors } = validateConfig({ ...valid, ...slack, SLACK_WEBHOOK_URL: "http://bot.example.test/very-private", SLACK_CLAIMS_CHANNEL_ID: "#claims", SLACK_LOCALE: "fr" });
    expect(errors).toHaveLength(3);
    expect(errors.join()).not.toContain("very-private");
  });
});
