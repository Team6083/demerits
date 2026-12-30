import { beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import type { Person } from "../session";
import type { ReportInput, TaskInput } from "../validation";
import { hasTestDatabase, resetDatabase } from "./test-database";

const TZ = "Asia/Taipei";
const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
const person = (id: string): Person => ({ actor: `${id}@example.test`, accountId: id, name: id, memberId: null });

const report: ReportInput = { title: "Sort the screws", description: null, photoUrl: null, desiredBy: later(72) };
const task = (over: Partial<TaskInput> = {}): TaskInput => ({ title: "Sweep", description: null, standard: "No dust left", points: 1, slots: 1, dueAt: later(48), ...over });

describe.skipIf(!hasTestDatabase)("reports and tasks", () => {
  let prisma: PrismaClient;
  let tasks: typeof import("./tasks");

  beforeEach(async () => {
    prisma = await resetDatabase();
    tasks = await import("./tasks");
  });

  const send = async (by = "alex") => {
    const result = await tasks.createReport(report, person(by), TZ);
    if (!result.ok) throw new Error(result.code);
    return result.data.id;
  };

  it("lets one account have ten reports waiting, also when sent at once", async () => {
    for (let i = 0; i < 8; i++) await send();
    const results = await Promise.all(Array.from({ length: 4 }, () => tasks.createReport(report, person("alex"), TZ)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: "too_many_reports" });
    expect(await tasks.createReport(report, person("blair"), TZ)).toMatchObject({ ok: true });
  });

  it("refuses a day that has passed", async () => {
    expect(await tasks.createReport({ ...report, desiredBy: later(-48) }, person("alex"), TZ))
      .toEqual({ ok: false, code: "invalid_request", fields: [{ field: "desiredBy", code: "in_the_past" }] });
  });

  it("is only withdrawn by whoever sent it, while it waits", async () => {
    const id = await send();
    expect(await tasks.withdrawReport(id, 1, person("blair"))).toMatchObject({ code: "not_found" });
    expect(await tasks.withdrawReport(id, 1, person("alex"))).toMatchObject({ ok: true });
    expect(await tasks.withdrawReport(id, 2, person("alex"))).toMatchObject({ code: "version_conflict" });
    expect(await tasks.publishTask(task(), { report: { id, version: 2 } }, "casey")).toMatchObject({ code: "version_conflict" });
    expect(await prisma.task.count()).toBe(0);
  });

  it("is published once when two officers do it at once, and can then be split into more tasks", async () => {
    const id = await send();
    const results = await Promise.all(["casey", "drew"].map((actor) => tasks.publishTask(task(), { report: { id, version: 1 } }, actor)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ code: "version_conflict" });
    expect(await tasks.declineReport(id, 2, "No", "drew")).toMatchObject({ code: "version_conflict" });
    expect(await tasks.publishTask(task({ title: "Mop" }), { report: { id, version: 2 } }, "drew")).toMatchObject({ ok: true });
    expect(await tasks.listTasksOfReports([id])).toHaveLength(2);
  });

  it("must be due after claims close, in this season, for at most the points allowed", async () => {
    await prisma.season.createMany({ data: [{ name: "2027", startsOn: later(-1000) }, { name: "2028", startsOn: later(100) }] });
    const code = async (over: Partial<TaskInput>) => {
      const result = await tasks.publishTask(task(over), {}, "casey");
      return result.ok ? null : result.fields;
    };
    expect(await code({ dueAt: later(0.5) })).toEqual([{ field: "dueAt", code: "before_claims_close" }]);
    expect(await code({ dueAt: later(101) })).toEqual([{ field: "dueAt", code: "outside_season" }]);
    expect(await code({ points: 4 })).toEqual([{ field: "points", code: "out_of_range" }]);
    expect(await code({ dueAt: later(99) })).toBeNull();
  });

  it("cannot be changed once cancelled", async () => {
    const result = await tasks.publishTask(task(), {}, "casey");
    if (!result.ok) throw new Error(result.code);
    expect(await tasks.updateTaskText(result.data.id, 1, { description: "Behind the lathe", standard: "No dust left" }, "casey")).toMatchObject({ ok: true });
    expect(await tasks.cancelTask(result.data.id, 2, "Not needed", person("casey"))).toMatchObject({ ok: true });
    expect(await tasks.updateTaskText(result.data.id, 3, { description: null, standard: "Any" }, "casey")).toMatchObject({ code: "version_conflict" });
    expect(await tasks.cancelTask(result.data.id, 3, "Again", person("casey"))).toMatchObject({ code: "version_conflict" });
  });
});
