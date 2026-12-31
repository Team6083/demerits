import { beforeEach, describe, expect, it } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import { hasTestDatabase, resetDatabase } from "./test-database";

const HOUR = 3_600_000;
const DAY = 24;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

describe.skipIf(!hasTestDatabase)("task reminders", () => {
  let prisma: PrismaClient;
  let tasks: typeof import("./tasks");
  let reminders: typeof import("./task-reminders");
  let number = 0;

  beforeEach(async () => {
    prisma = await resetDatabase();
    tasks = await import("./tasks");
    reminders = await import("./task-reminders");
    await prisma.season.createMany({ data: [{ name: "2026", startsOn: later(-400 * DAY) }, { name: "2027", startsOn: later(-60 * DAY) }] });
    // Clear of the numbers the app gives out, which start from 1.
    number = 100;
  });

  const member = async (name: string, ...violations: [daysAgo: number, points: number, category?: string][]) => {
    const { id } = await prisma.member.create({ data: { name } });
    for (const [daysAgo, points, category = "general"] of violations) {
      await prisma.violation.create({ data: { number: ++number, occurredAt: later(-daysAgo * DAY), memberId: id, reason: "Late", points, category } });
    }
    return { actor: `${name}@example.test`, accountId: name, name, memberId: id };
  };
  const publish = async () => {
    const result = await tasks.publishTask({ title: "Sweep", description: null, standard: "No dust left", points: 1, slots: 1, dueAt: later(48) }, {}, "casey");
    if (!result.ok) throw new Error(result.code);
    return result.data.id;
  };

  it("puts members with points left for too long first, counting this season's general points only", async () => {
    const recent = await member("recent", [10, 9]);
    const old = await member("old", [40, 1], [10, 1]);
    const covered = await member("covered", [40, 1], [10, 1]);
    await prisma.penalty.create({ data: { number: 100, memberId: covered.memberId, scheduledOn: later(-DAY), task: "Sweep", points: 1, category: "general", completed: false } });
    const lastSeason = await member("last-season", [70, 5], [10, 1]);
    await member("safety", [40, 5, "safety"]);

    const order = await tasks.assignableMembers(prisma, new Date());
    expect(order[0]).toMatchObject({ memberId: old.memberId, longUncleared: true });
    expect(order[1]).toMatchObject({ memberId: recent.memberId, longUncleared: false });
    expect(order.slice(2).map((m) => m.memberId).sort()).toEqual([covered.memberId, lastSeason.memberId].sort());
    const { longUncleared } = await reminders.loadOfficerTaskReminders(null);
    expect(longUncleared).toEqual({ days: 28, members: [{ id: old.memberId, name: "old" }] });

    // Someone with a task on hand cannot be assigned another one, so officers are not asked to.
    await tasks.claimTask(await publish(), old);
    expect((await reminders.loadOfficerTaskReminders(null)).longUncleared.members).toEqual([]);
  });

  it("follows a member's task from claiming to handing in", async () => {
    const [alex, blair] = [await member("alex", [5, 2]), await member("blair")];
    const id = await publish();
    const state = async () => (await reminders.loadMemberTaskReminders(alex.memberId)).mine?.state;
    expect(await reminders.loadMemberTaskReminders(alex.memberId)).toEqual({ mine: null, claimable: 1 });
    expect(await reminders.loadMemberTaskReminders(blair.memberId)).toEqual({ mine: null, claimable: 0 });

    await tasks.claimTask(id, alex);
    expect(await state()).toBe("claimed");
    await prisma.task.update({ where: { id }, data: { claimsCloseAt: later(-1) } });
    expect(await state()).toBe("waiting");
    expect(await reminders.loadOfficerTaskReminders(null)).toMatchObject({ waiting: [{ id, title: "Sweep" }], expired: [] });

    await tasks.assignTask(id, 1, { selected: [alex.memberId], direct: [], fewerSlots: false }, "casey");
    expect(await state()).toBe("selected");
    const work = await prisma.taskAssignment.findFirstOrThrow();
    await prisma.taskAssignment.update({ where: { id: work.id }, data: { dueAt: later(-1) } });
    expect((await reminders.loadOfficerTaskReminders(null)).overdue).toEqual({ count: 1, tasks: [{ id, title: "Sweep" }] });

    await tasks.submitWork(work.id, work.version, "https://example.test/photos", alex);
    expect(await state()).toBe("submitted");
    expect((await reminders.loadOfficerTaskReminders(null)).submitted.count).toBe(1);
    // Someone's own work waits for another officer, not for them.
    expect((await reminders.loadOfficerTaskReminders(alex.memberId)).submitted.count).toBe(0);
  });

  it("asks for a task nobody was confirmed for in time to be published again, not assigned", async () => {
    const [alex, id] = [await member("alex", [5, 2]), await publish()];
    await tasks.claimTask(id, alex);
    await prisma.task.update({ where: { id }, data: { claimsCloseAt: later(-2), dueAt: later(-1) } });
    expect(await tasks.assignTask(id, 1, { selected: [alex.memberId], direct: [], fewerSlots: false }, "casey")).toMatchObject({ code: "task_overdue" });
    expect(await reminders.loadOfficerTaskReminders(null)).toMatchObject({ waiting: [], expired: [{ id, title: "Sweep" }] });
  });

  it("lists a member's tasks of the season", async () => {
    const alex = await member("alex", [5, 2]);
    const [withdrawn, claimed] = [await publish(), await publish()];
    await tasks.claimTask(withdrawn, alex);
    await tasks.withdrawClaim(withdrawn, alex);
    await tasks.claimTask(claimed, alex);
    const { rows, missed } = await reminders.loadMemberTasks(alex.memberId, { from: later(-60 * DAY), until: null });
    expect(rows.map((r) => [r.id, r.status])).toEqual([[claimed, "pending"], [withdrawn, "withdrawn"]]);
    expect(missed).toBe(0);
    expect((await reminders.loadMemberTasks(alex.memberId, { from: null, until: later(-60 * DAY) })).rows).toEqual([]);
  });
});
