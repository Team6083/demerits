import { beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import type { Person } from "../session";
import { DEFAULT_TASK_RULES } from "../tasks";
import { hasTestDatabase, resetDatabase } from "./test-database";

const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
const PHOTOS = "https://example.test/photos";

describe.skipIf(!hasTestDatabase)("handing in and results", () => {
  let prisma: PrismaClient;
  let tasks: typeof import("./tasks");
  let records: typeof import("./records");
  let taskData: typeof import("./task-data");
  let number = 0;
  const officer: Person = { actor: "casey@example.test", accountId: "casey", name: "Casey", memberId: null };

  beforeEach(async () => {
    prisma = await resetDatabase();
    tasks = await import("./tasks");
    records = await import("./records");
    taskData = await import("./task-data");
    await prisma.season.createMany({ data: [{ name: "2026", startsOn: later(-24 * 400) }, { name: "2027", startsOn: later(-24 * 60) }] });
    // Clear of the numbers the app gives out, which start from 1.
    number = 100;
  });

  const member = async (name: string, points = 5): Promise<Person & { memberId: string }> => {
    const { id } = await prisma.member.create({ data: { name } });
    await prisma.violation.create({ data: { number: ++number, occurredAt: later(-48), memberId: id, reason: "Late", points, category: "general" } });
    return { actor: `${name}@example.test`, accountId: name, name, memberId: id };
  };
  /** A task the people are doing; returns its id. */
  const doing = async (...people: { memberId: string }[]) => {
    const published = await tasks.publishTask({ title: "Sweep", description: null, standard: "No dust left", points: 2, slots: people.length, dueAt: later(48) }, {}, "casey");
    if (!published.ok) throw new Error(published.code);
    const { id } = published.data;
    await prisma.task.update({ where: { id }, data: { claimsCloseAt: later(-1) } });
    const assigned = await tasks.assignTask(id, 1, { selected: [], direct: people.map((p) => p.memberId), fewerSlots: false }, "casey");
    if (!assigned.ok) throw new Error(assigned.code);
    return id;
  };
  const part = (taskId: string, { memberId }: { memberId: string }) => prisma.taskAssignment.findFirstOrThrow({ where: { taskId, memberId } });
  /** Moves the due time into the past, as if the days had gone by. */
  const overdue = async (taskId: string) => {
    await prisma.taskAssignment.updateMany({ where: { taskId }, data: { dueAt: later(-1) } });
    await prisma.penalty.updateMany({ where: { taskId }, data: { scheduledOn: later(-1) } });
  };
  const handIn = async (taskId: string, who: Person & { memberId: string }) => {
    const a = await part(taskId, who);
    return tasks.submitWork(a.id, a.version, PHOTOS, who);
  };
  const outstanding = async (who: { memberId: string }) => (await tasks.outstandingPoints(prisma, new Date()))(who.memberId).general;
  const miss = async (taskId: string, who: { memberId: string }) => {
    const a = await part(taskId, who);
    return tasks.markMissed(a.id, a.version, officer);
  };

  it("clears the points once confirmed, closes the task and frees the member", async () => {
    const alex = await member("alex");
    const id = await doing(alex);
    const before = await part(id, alex);
    expect(await tasks.confirmWork(before.id, before.version, officer)).toMatchObject({ code: "version_conflict" });
    expect(await handIn(id, alex)).toMatchObject({ ok: true });
    const a = await part(id, alex);
    expect(await tasks.confirmWork(a.id, a.version, officer)).toMatchObject({ ok: true });
    expect(await part(id, alex)).toMatchObject({ status: "done", evidenceUrl: PHOTOS, resolvedBy: officer.actor });
    expect(await prisma.penalty.findFirstOrThrow()).toMatchObject({ completed: true, points: 2 });
    expect((await tasks.getTask(id))?.status).toBe("closed");
    expect(await prisma.taskHold.count()).toBe(0);
    expect(await outstanding(alex)).toBe(3);
  });

  it("only takes work from the person doing it, and no decision about one's own", async () => {
    const [alex, blair] = [await member("alex"), await member("blair")];
    const id = await doing(alex);
    const a = await part(id, alex);
    expect(await tasks.submitWork(a.id, a.version, PHOTOS, blair)).toMatchObject({ code: "not_found" });
    expect(await tasks.submitWork(a.id, a.version, PHOTOS, officer)).toMatchObject({ code: "not_found" });
    await handIn(id, alex);
    const { version } = await part(id, alex);
    const own = [
      tasks.confirmWork(a.id, version, alex),
      tasks.returnWork(a.id, version, { reason: "Again", dueAt: null }, alex),
      tasks.cancelAssignment(a.id, version, "Busy", alex),
      tasks.markMissed(a.id, version, alex),
      tasks.cancelTask(id, 2, "Busy", alex),
    ];
    for (const result of await Promise.all(own)) expect(result).toMatchObject({ code: "own_task" });
  });

  it("sends work back, with a new due time once the old one has passed", async () => {
    const alex = await member("alex");
    const id = await doing(alex);
    await handIn(id, alex);
    let a = await part(id, alex);
    expect(await tasks.returnWork(a.id, a.version, { reason: "Corners", dueAt: null }, officer)).toMatchObject({ ok: true });
    expect(await part(id, alex)).toMatchObject({ status: "active", returnNote: "Corners", dueAt: a.dueAt });

    await handIn(id, alex);
    await overdue(id);
    a = await part(id, alex);
    const problem = async (dueAt: Date | null) => {
      const result = await tasks.returnWork(a.id, a.version, { reason: "Corners", dueAt }, officer);
      return result.ok ? null : result.fields?.[0];
    };
    expect(await problem(null)).toEqual({ field: "dueAt", code: "required" });
    expect(await problem(later(-0.5))).toEqual({ field: "dueAt", code: "not_in_future" });
    const again = later(24);
    expect(await problem(again)).toBeNull();
    expect((await part(id, alex)).dueAt).toEqual(again);
    expect((await prisma.penalty.findFirstOrThrow()).scheduledOn).toEqual(again);
  });

  it("adds nothing for the first task missed in a season, and a point from the second on", async () => {
    const alex = await member("alex");
    const first = await doing(alex);
    expect(await miss(first, alex)).toMatchObject({ code: "version_conflict" });
    await overdue(first);
    expect(await miss(first, alex)).toMatchObject({ ok: true });
    expect(await outstanding(alex)).toBe(5);
    expect(await prisma.penalty.count()).toBe(0);

    const second = await doing(alex);
    await overdue(second);
    const { dueAt } = await part(second, alex);
    const people = async (canEdit: boolean) => {
      const task = await tasks.getTask(second);
      return taskData.loadTaskPeople(task!, { memberId: null, canEdit }, DEFAULT_TASK_RULES);
    };
    expect((await people(true)).assignments[0].missed).toEqual({ nth: 2, points: 1 });
    expect(await miss(second, alex)).toMatchObject({ ok: true });
    expect(await outstanding(alex)).toBe(6);
    const added = await prisma.violation.findFirstOrThrow({ where: { taskId: second } });
    expect(added).toMatchObject({ points: 1, category: "general", occurredAt: dueAt, reason: "Sweep" });
    expect((await part(second, alex)).violationId).toBe(added.id);
    expect(await records.deleteViolation(added.id, 1, "casey")).toMatchObject({ code: "managed_by_task" });

    // The places missed go out again, linked to the task.
    expect((await people(true)).toRepublish).toBe(1);
    const again = await tasks.publishTask({ title: "Sweep", description: null, standard: "No dust left", points: 2, slots: 1, dueAt: later(48) }, { republishedFrom: second }, "casey");
    expect(again).toMatchObject({ ok: true });
    expect(await people(true)).toMatchObject({ toRepublish: 0, republishedAs: [{ number: 3 }] });
    expect(again.ok && await tasks.claimTask(again.data.id, alex)).toMatchObject({ ok: true });
  });

  it("does not take work handed in on time as missed", async () => {
    const alex = await member("alex");
    const id = await doing(alex);
    await handIn(id, alex);
    const { id: partId } = await part(id, alex);
    const due = (at: Date, submittedAt: Date) => prisma.taskAssignment.update({ where: { id: partId }, data: { dueAt: at, submittedAt } });
    await due(later(-1), later(-24));
    expect(await miss(id, alex)).toMatchObject({ code: "version_conflict" });
    expect((await part(id, alex)).status).toBe("submitted");
    await due(later(-1), later(-0.5));
    expect(await miss(id, alex)).toMatchObject({ ok: true });
  });

  it("undoes a missed part: the violation goes and the part is as before", async () => {
    const alex = await member("alex");
    const first = await doing(alex);
    await overdue(first);
    await miss(first, alex);
    const id = await doing(alex);
    await overdue(id);
    await handIn(id, alex);
    await miss(id, alex);
    expect(await outstanding(alex)).toBe(6);

    let a = await part(id, alex);
    expect(await tasks.undoMissed(a.id, a.version, alex)).toMatchObject({ code: "own_task" });
    expect(await tasks.undoMissed(a.id, a.version, officer)).toMatchObject({ ok: true });
    a = await part(id, alex);
    expect(a).toMatchObject({ status: "submitted", points: 2, violationId: null, resolvedBy: null, resolvedAt: null });
    expect(await prisma.violation.count({ where: { taskId: id } })).toBe(0);
    expect(await outstanding(alex)).toBe(3);
    expect((await tasks.getTask(id))?.status).toBe("assigned");
    expect((await prisma.taskHold.findFirstOrThrow()).taskId).toBe(id);
    expect(await prisma.auditEntry.count({ where: { objectType: "violation", action: "delete" } })).toBe(1);

    expect(await tasks.confirmWork(a.id, a.version, officer)).toMatchObject({ ok: true });
    expect((await tasks.getTask(id))?.status).toBe("closed");
    expect(await outstanding(alex)).toBe(3);
  });

  it("undoes a missed part only while the member has no other task, and never covers more than is owed", async () => {
    const alex = await member("alex", 2);
    const id = await doing(alex);
    await overdue(id);
    await miss(id, alex);
    const undo = async () => {
      const a = await part(id, alex);
      return tasks.undoMissed(a.id, a.version, officer);
    };
    const again = await tasks.publishTask({ title: "Sweep", description: null, standard: "No dust left", points: 1, slots: 1, dueAt: later(48) }, { republishedFrom: id }, "casey");
    if (!again.ok) throw new Error(again.code);
    await tasks.claimTask(again.data.id, alex);
    expect(await undo()).toMatchObject({ code: "member_busy" });
    expect((await part(id, alex)).status).toBe("missed");
    await tasks.withdrawClaim(again.data.id, alex);

    await prisma.penalty.create({ data: { number: 90, memberId: alex.memberId, scheduledOn: later(-2), task: "Course", points: 1, category: "general", completed: true } });
    expect(await undo()).toMatchObject({ ok: true });
    expect(await part(id, alex)).toMatchObject({ status: "active", points: 1 });
    expect(await outstanding(alex)).toBe(0);
  });

  it("cancels a missed part that is undone after the task was cancelled", async () => {
    const [alex, blair] = [await member("alex"), await member("blair")];
    const id = await doing(alex, blair);
    await overdue(id);
    await miss(id, alex);
    await tasks.cancelTask(id, (await tasks.getTask(id))!.version, "Room is closed", officer);
    const a = await part(id, alex);
    expect(await tasks.undoMissed(a.id, a.version, officer)).toMatchObject({ ok: true });
    expect(await part(id, alex)).toMatchObject({ status: "cancelled", resolveNote: "Room is closed", violationId: null });
    expect(await tasks.missedInSeason(prisma, alex.memberId, new Date())).toBe(0);
    expect((await tasks.getTask(id))?.status).toBe("cancelled");
    expect(await prisma.taskHold.count()).toBe(0);
  });

  it("does not count a missed task from another season", async () => {
    const alex = await member("alex");
    const first = await doing(alex);
    await overdue(first);
    await miss(first, alex);
    await prisma.taskAssignment.updateMany({ data: { dueAt: later(-24 * 90) } });
    const second = await doing(alex);
    await overdue(second);
    await miss(second, alex);
    expect(await outstanding(alex)).toBe(5);
  });

  it("does not count a part cancelled for a good reason, and keeps the reason private", async () => {
    const [alex, blair] = [await member("alex"), await member("blair")];
    const id = await doing(alex, blair);
    const a = await part(id, alex);
    expect(await tasks.cancelAssignment(a.id, a.version, "Family matter", officer)).toMatchObject({ ok: true });
    expect(await outstanding(alex)).toBe(5);
    expect(await tasks.missedInSeason(prisma, alex.memberId, new Date())).toBe(0);
    const task = await tasks.getTask(id);
    expect(task?.status).toBe("assigned");
    const noteFor = async (memberId: string | null, canEdit: boolean) =>
      (await taskData.loadTaskPeople(task!, { memberId, canEdit }, DEFAULT_TASK_RULES)).assignments.find((p) => p.memberId === alex.memberId)?.note;
    expect(await noteFor(blair.memberId, false)).toBeNull();
    expect(await noteFor(alex.memberId, false)).toBe("Family matter");
    expect(await noteFor(null, true)).toBe("Family matter");
  });

  it("closes when two officers decide about the last two people at once", async () => {
    const [alex, blair] = [await member("alex"), await member("blair")];
    const id = await doing(alex, blair);
    await handIn(id, alex);
    await handIn(id, blair);
    const parts = [await part(id, alex), await part(id, blair)];
    const results = await Promise.all(parts.map((a) => tasks.confirmWork(a.id, a.version, officer)));
    expect(results.every((r) => r.ok)).toBe(true);
    expect((await tasks.getTask(id))?.status).toBe("closed");
  });

  it("cancels the parts still going with the task, and keeps results already given", async () => {
    const [alex, blair] = [await member("alex"), await member("blair")];
    const id = await doing(alex, blair);
    await handIn(id, alex);
    const a = await part(id, alex);
    await tasks.confirmWork(a.id, a.version, officer);
    const { version } = (await tasks.getTask(id))!;
    expect(await tasks.cancelTask(id, version, "Room is closed", officer)).toMatchObject({ ok: true });
    expect((await part(id, alex)).status).toBe("done");
    expect(await part(id, blair)).toMatchObject({ status: "cancelled", resolveNote: "Room is closed", penaltyId: null });
    expect(await outstanding(alex)).toBe(3);
    expect(await outstanding(blair)).toBe(5);
    expect(await prisma.taskHold.count()).toBe(0);
  });
});
