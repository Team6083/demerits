import { beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import type { PenaltyInput } from "../validation";
import { hasTestDatabase, resetDatabase } from "./test-database";

describe.skipIf(!hasTestDatabase)("penalty limit", () => {
  let prisma: PrismaClient;
  let records: typeof import("./records");
  let memberId: string;

  beforeEach(async () => {
    prisma = await resetDatabase();
    records = await import("./records");
    memberId = (await prisma.member.create({ data: { name: "Alex" } })).id;
    await prisma.choice.createMany({ data: [{ kind: "penalty_task", label: "Sweep", sortOrder: 1 }, { kind: "violation_reason", label: "Late", sortOrder: 1 }] });
    await prisma.season.createMany({ data: [
      { name: "2026", startsOn: new Date("2026-01-01T00:00:00Z") },
      { name: "2027", startsOn: new Date("2026-09-01T00:00:00Z") },
    ] });
    await violation(4, "2026-05-01T00:00:00Z");
    await violation(2, "2026-10-01T00:00:00Z");
    await violation(5, "2026-10-02T00:00:00Z", "safety");
  });

  let number = 0;
  const violation = (points: number, at: string, category = "general") =>
    prisma.violation.create({ data: { number: ++number, occurredAt: new Date(at), memberId, reason: "Late", points, category } });
  const penalty = (over: Partial<PenaltyInput> = {}): PenaltyInput => ({
    scheduledOn: new Date("2026-11-01T00:00:00Z"), memberId, supervisorId: null, task: "Sweep", points: 1, category: "general", completed: false, note: null, ...over,
  });
  const refused = { ok: false, code: "invalid_request", fields: [{ field: "points", code: "exceeds_outstanding" }] };

  it("covers at most the outstanding points of its category, in the season of its date", async () => {
    expect(await records.createPenalty(penalty({ points: 3 }), "test")).toEqual(refused);
    expect(await records.createPenalty(penalty({ points: 2 }), "test")).toMatchObject({ ok: true });
    expect(await records.createPenalty(penalty({ points: 1 }), "test")).toEqual(refused);
    expect(await records.createPenalty(penalty({ points: 5, category: "safety" }), "test")).toMatchObject({ ok: true });
    expect(await records.createPenalty(penalty({ points: 4, scheduledOn: new Date("2026-06-01T00:00:00Z") }), "test")).toMatchObject({ ok: true });
  });

  it("holds when several are added at once", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => records.createPenalty(penalty({ points: 1 }), "test")));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(await prisma.penalty.count()).toBe(2);
  });

  it("holds when one is raised while another is added", async () => {
    for (let round = 0; round < 5; round++) {
      await prisma.penalty.deleteMany();
      const { id } = await prisma.penalty.create({ data: { ...penalty(), number: 99 } });
      const results = await Promise.all([records.updatePenalty(id, 1, penalty({ points: 2 }), "test"), records.createPenalty(penalty(), "test")]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
    }
  });

  it("leaves penalties already above it editable, but not to cover more", async () => {
    const old = await prisma.penalty.create({ data: { ...penalty({ points: 6 }), number: 99 } });
    expect(await records.updatePenalty(old.id, 1, penalty({ points: 7 }), "test")).toEqual(refused);
    expect(await records.updatePenalty(old.id, 1, penalty({ points: 6, note: "Friday" }), "test")).toEqual({ ok: true, data: undefined });
    expect(await records.updatePenalty(old.id, 2, penalty({ points: 5, note: "Friday" }), "test")).toEqual({ ok: true, data: undefined });
  });

  it("changes a reason's category without touching recorded violations", async () => {
    const reason = await prisma.choice.findFirstOrThrow({ where: { kind: "violation_reason" } });
    expect(await records.setChoiceCategory(reason.id, "safety", "test")).toEqual({ ok: true, data: undefined });
    expect(await records.setChoiceCategory(reason.id, "safety", "test")).toMatchObject({ ok: false, code: "version_conflict" });
    expect(await prisma.violation.count({ where: { category: "general" } })).toBe(2);
  });
});
