import { beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import type { Person } from "../session";
import { hasTestDatabase, resetDatabase } from "./test-database";

const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

describe.skipIf(!hasTestDatabase)("claiming and assigning", () => {
  let prisma: PrismaClient;
  let tasks: typeof import("./tasks");
  let records: typeof import("./records");
  let number = 0;

  beforeEach(async () => {
    prisma = await resetDatabase();
    tasks = await import("./tasks");
    records = await import("./records");
    await prisma.season.create({ data: { name: "2027", startsOn: later(-24 * 60) } });
    number = 0;
  });

  /** A member who owes points, as the person acting. */
  const member = async (name: string, general: number, safety = 0): Promise<Person & { memberId: string }> => {
    const { id } = await prisma.member.create({ data: { name } });
    for (const [points, category] of [[general, "general"], [safety, "safety"]] as const) {
      if (points > 0) await prisma.violation.create({ data: { number: ++number, occurredAt: later(-48), memberId: id, reason: "Late", points, category } });
    }
    return { actor: `${name}@example.test`, accountId: name, name, memberId: id };
  };
  const publish = async (slots = 1, points = 1) => {
    const result = await tasks.publishTask({ title: "Sweep", description: null, standard: "No dust left", points, slots, dueAt: later(48) }, {}, "casey");
    if (!result.ok) throw new Error(result.code);
    return result.data.id;
  };
  const closeClaims = (id: string) => prisma.task.update({ where: { id }, data: { claimsCloseAt: later(-0.01) } });
  const held = async () => (await prisma.taskHold.findMany()).map((h) => h.id).sort();
  const ids = (...people: { memberId: string }[]) => people.map((p) => p.memberId);
  const assign = (id: string, selected: string[], direct: string[] = [], fewerSlots = false) => tasks.assignTask(id, 1, { selected, direct, fewerSlots }, "casey");

  it("refuses members with nothing to clear, or only safety points", async () => {
    const id = await publish();
    expect(await tasks.claimTask(id, await member("alex", 0))).toEqual({ ok: false, code: "claim_refused", reason: "no_points" });
    expect(await tasks.claimTask(id, await member("blair", 0, 5))).toEqual({ ok: false, code: "claim_refused", reason: "safety_only" });
    expect(await tasks.claimTask(id, { ...await member("jamie", 1), memberId: null as never })).toEqual({ ok: false, code: "claim_refused", reason: "not_linked" });
    expect(await prisma.taskClaim.count()).toBe(0);
  });

  it("lets one member claim one task, also when two claims arrive at once", async () => {
    const alex = await member("alex", 3);
    const both = [await publish(), await publish()];
    const results = await Promise.all(both.map((id) => tasks.claimTask(id, alex)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: "claim_refused", reason: "busy" });
    expect(await prisma.taskClaim.count()).toBe(1);
    expect((await prisma.task.findMany()).reduce((sum, t) => sum + t.claimCount, 0)).toBe(1);
  });

  it("takes many claims at the same moment", async () => {
    const id = await publish();
    const people = await Promise.all(Array.from({ length: 6 }, (_, i) => member(`m${i}`, 1)));
    const results = await Promise.all(people.map((p) => tasks.claimTask(id, p)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await tasks.getTask(id))?.claimCount).toBe(6);
  });

  it("can be withdrawn and claimed again, with a new time", async () => {
    const [alex, id] = [await member("alex", 1), await publish()];
    await tasks.claimTask(id, alex);
    const first = await prisma.taskClaim.findFirstOrThrow();
    expect(await tasks.withdrawClaim(id, alex)).toMatchObject({ ok: true });
    expect(await held()).toEqual([]);
    expect(await tasks.claimTask(id, alex)).toMatchObject({ ok: true });
    const again = await prisma.taskClaim.findFirstOrThrow();
    expect(again.id).toBe(first.id);
    expect(again.claimedAt > first.claimedAt).toBe(true);
    await closeClaims(id);
    expect(await tasks.withdrawClaim(id, alex)).toMatchObject({ reason: "closed" });
    expect(await tasks.claimTask(id, await member("blair", 1))).toMatchObject({ reason: "closed" });
  });

  it("leaves nobody holding a task that is cancelled while they claim it", async () => {
    const [alex, id] = [await member("alex", 1), await publish()];
    await Promise.all([tasks.claimTask(id, alex), tasks.cancelTask(id, 1, "Not needed", { actor: "casey", accountId: "casey", name: "casey", memberId: null })]);
    expect((await tasks.getTask(id))?.status).toBe("cancelled");
    expect(await held()).toEqual([]);
  });

  it("chooses by general points only, and frees the others", async () => {
    const alex = await member("alex", 2, 5);
    const blair = await member("blair", 3);
    const id = await publish();
    await tasks.claimTask(id, alex);
    await tasks.claimTask(id, blair);
    expect(await assign(id, ids(blair))).toMatchObject({ code: "version_conflict" });
    await closeClaims(id);
    expect(await assign(id, ids(alex))).toMatchObject({ code: "ranking_changed" });
    expect(await assign(id, ids(blair))).toMatchObject({ ok: true });
    expect(await held()).toEqual(ids(blair));

    const next = await publish();
    expect(await tasks.claimTask(next, blair)).toMatchObject({ reason: "busy" });
    expect(await tasks.claimTask(next, alex)).toMatchObject({ ok: true });
  });

  it("sets aside at most what the member has outstanding, as a penalty only the task can change", async () => {
    const [alex, id] = [await member("alex", 1), await publish(1, 3)];
    await tasks.claimTask(id, alex);
    await closeClaims(id);
    await assign(id, ids(alex));
    const penalty = await prisma.penalty.findFirstOrThrow();
    expect(penalty).toMatchObject({ memberId: alex.memberId, points: 1, category: "general", completed: false, taskId: id, task: "Sweep" });
    expect(await records.setPenaltyCompleted(penalty.id, 1, true, "casey")).toMatchObject({ code: "managed_by_task" });
    expect(await records.deletePenalty(penalty.id, 1, "casey")).toMatchObject({ code: "managed_by_task" });
    expect((await tasks.outstandingPoints(prisma, new Date()))(alex.memberId).general).toBe(0);
  });

  it("fills places left with members the officer picks, or takes fewer people", async () => {
    const [alex, blair, jamie] = [await member("alex", 1), await member("blair", 1), await member("jamie", 0, 5)];
    const id = await publish(2);
    await tasks.claimTask(id, alex);
    await closeClaims(id);
    const problem = async (direct: string[]) => {
      const result = await assign(id, ids(alex), direct);
      return result.ok ? null : result.fields?.[0].code ?? result.code;
    };
    expect(await problem([])).toBe("slots_left");
    expect(await problem(ids(jamie))).toBe("ranking_changed");
    expect(await problem(ids(blair))).toBeNull();
    expect(await held()).toEqual(ids(alex, blair).sort());
    expect((await prisma.taskAssignment.findMany()).map((a) => a.source).sort()).toEqual(["claim", "direct"]);
    expect(await records.deleteMember(blair.memberId, 1, "casey")).toMatchObject({ code: "blocked_by_dependency" });

    const other = await publish(3);
    await closeClaims(other);
    await member("riley", 2);
    const riley = (await tasks.assignableMembers(prisma, new Date())).map((m) => m.memberId);
    expect(riley).toHaveLength(1);
    expect(await assign(other, [], riley, true)).toMatchObject({ ok: true });
    expect((await tasks.getTask(other))?.slots).toBe(1);
  });

  it("keeps a task and its points in one season", async () => {
    const [alex, id] = [await member("alex", 3), await publish()];
    await tasks.claimTask(id, alex);
    await closeClaims(id);
    const splits = { ok: false, code: "invalid_request", fields: [{ field: "startsOn", code: "splits_task" }] };
    const next = (hours: number) => records.createSeason({ name: "2028", startsOn: later(hours) }, "casey");
    expect(await next(24)).toEqual(splits);
    const added = await next(72);
    const moved = () => records.updateSeason(added.ok ? added.data.id : "", 1, { name: "2028", startsOn: later(24) }, "casey");
    expect(await moved()).toEqual(splits);

    // One that got in anyway, at the same moment the task was published.
    const { id: slipped } = await prisma.season.create({ data: { name: "2027b", startsOn: later(12) } });
    expect(await assign(id, ids(alex))).toMatchObject({ code: "task_outside_season" });
    expect(await prisma.penalty.count()).toBe(0);
    await prisma.season.delete({ where: { id: slipped } });

    expect(await assign(id, ids(alex))).toMatchObject({ ok: true });
    expect(await moved()).toEqual(splits);
  });

  it("keeps the violations a task clears in its season when that season is moved", async () => {
    const [alex, id] = [await member("alex", 3), await publish()];
    await prisma.season.create({ data: { name: "2026", startsOn: later(-24 * 365) } });
    const { id: current } = await prisma.season.findUniqueOrThrow({ where: { name: "2027" } });
    await tasks.claimTask(id, alex);
    await closeClaims(id);
    expect(await assign(id, ids(alex))).toMatchObject({ ok: true });
    const move = (hours: number) => records.updateSeason(current, 1, { name: "2027", startsOn: later(hours) }, "casey");
    const splits = { ok: false, code: "invalid_request", fields: [{ field: "startsOn", code: "splits_task" }] };
    expect(await move(24)).toEqual(splits);
    expect(await move(-24)).toEqual(splits);
    expect(await move(-24 * 90)).toMatchObject({ ok: true });
  });

  it("is confirmed once when two officers do it at once", async () => {
    const [alex, id] = [await member("alex", 3), await publish()];
    await tasks.claimTask(id, alex);
    await closeClaims(id);
    const results = await Promise.all([assign(id, ids(alex)), assign(id, ids(alex))]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: "version_conflict" });
    expect(await prisma.penalty.count()).toBe(1);
    expect(await prisma.taskAssignment.count()).toBe(1);
  });
});
