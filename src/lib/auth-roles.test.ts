import { describe, expect, it } from "vitest";

import { evaluateAccess } from "./auth-roles";

describe("evaluateAccess", () => {
  const check = (roles: string[]) => evaluateAccess(roles, ["mentor"], ["member"], ["officer", "app:lead"]);

  it("lets admins change everything", () => {
    expect(check(["mentor"])).toEqual({ isAdmin: true, canEdit: true, allowed: true });
  });

  it("lets officers change records, without an allowed role of their own", () => {
    expect(check(["officer"])).toEqual({ isAdmin: false, canEdit: true, allowed: true });
    expect(check(["app:lead"])).toEqual({ isAdmin: false, canEdit: true, allowed: true });
  });

  it("lets members read only, and keeps out everyone else", () => {
    expect(check(["member"])).toEqual({ isAdmin: false, canEdit: false, allowed: true });
    expect(check(["guest"])).toEqual({ isAdmin: false, canEdit: false, allowed: false });
  });

  it("has no officers when OFFICER_ROLES is unset", () => {
    expect(evaluateAccess(["officer"], ["mentor"], [])).toEqual({ isAdmin: false, canEdit: false, allowed: true });
  });
});
