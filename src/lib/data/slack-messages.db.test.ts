import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma";
import type { Person } from "../session";
import { hasTestDatabase, resetDatabase } from "./test-database";

const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);
type Received = { channel: string; thread_ts?: string; text: string; blocks: unknown[] };

describe.skipIf(!hasTestDatabase)("Slack messages", () => {
  let prisma: PrismaClient;
  let tasks: typeof import("./tasks");
  let slack: typeof import("./slack-messages");
  let server: Server;
  let received: Received[] = [];
  let status = 200;
  let tellsTs = true;
  const officer: Person = { actor: "casey@example.test", accountId: "casey", name: "Casey", memberId: null };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        if (status === 200) received.push(JSON.parse(body));
        res.writeHead(status, status === 200 && tellsTs ? { "X-Slack-Message-Ts": `${received.length}.5` } : {}).end(status === 200 ? "ok" : "internal_error");
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterAll(() => { server.close(); });

  beforeEach(async () => {
    prisma = await resetDatabase();
    tasks = await import("./tasks");
    slack = await import("./slack-messages");
    [received, status, tellsTs] = [[], 200, true];
    vi.stubEnv("SLACK_WEBHOOK_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/services/W1/private`);
    vi.stubEnv("SLACK_REPORTS_CHANNEL_ID", "C0000REPORTS");
    vi.stubEnv("SLACK_CLAIMS_CHANNEL_ID", "C00000CLAIMS");
    vi.stubEnv("SLACK_ASSIGNMENTS_CHANNEL_ID", "C000000TASKS");
    vi.stubEnv("PUBLIC_BASE_URL", "https://demerits.example.test");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  const publish = async () => {
    const result = await tasks.publishTask({ title: "Sweep <!channel>", description: null, standard: "No dust left", points: 2, slots: 1, dueAt: later(48) }, {}, "casey");
    if (!result.ok) throw new Error(result.code);
    return result.data.id;
  };
  /** Someone with points, doing the task. */
  const assign = async (taskId: string) => {
    const member = await prisma.member.create({ data: { name: "Alex", email: "alex@example.test" } });
    await prisma.violation.create({ data: { number: 100, occurredAt: later(-48), memberId: member.id, reason: "Late", points: 7, category: "general" } });
    await prisma.task.update({ where: { id: taskId }, data: { claimsCloseAt: later(-1) } });
    expect(await tasks.assignTask(taskId, 1, { selected: [], direct: [member.id], fewerSlots: false }, "casey")).toMatchObject({ ok: true });
    return { actor: "alex@example.test", accountId: "alex", name: "Alex", memberId: member.id };
  };
  const handIn = async (taskId: string, who: Person) => {
    const before = await prisma.taskAssignment.findFirstOrThrow({ where: { taskId } });
    await tasks.submitWork(before.id, before.version, "https://example.test/photos", who);
    return prisma.taskAssignment.findFirstOrThrow({ where: { taskId } });
  };

  it("announces a task, who does it, and the results in its thread", async () => {
    const id = await publish();
    await slack.sendQueuedSlack();
    const alex = await assign(id);
    await slack.sendQueuedSlack();
    let work = await handIn(id, alex);
    await tasks.returnWork(work.id, work.version, { reason: "Corners are dirty", dueAt: null }, officer);
    await slack.sendQueuedSlack();
    work = await handIn(id, alex);
    await tasks.confirmWork(work.id, work.version, officer);
    await slack.sendQueuedSlack();

    expect(received.map((m) => [m.channel, m.thread_ts])).toEqual([
      ["C00000CLAIMS", undefined], ["C000000TASKS", undefined], ["C000000TASKS", "2.5"], ["C000000TASKS", "2.5"],
    ]);
    const [published, assigned, returned, done] = received.map((m) => JSON.stringify(m));
    expect(published).toContain(`https://demerits.example.test/tasks/${id}`);
    expect(assigned).toContain('{"type":"user","user_id":"alex@example.test"}');
    // Neither the reason nor what someone still owes is for everyone.
    expect(returned).not.toContain("Corners");
    expect(done).toContain("cleared 2 points");
    expect(received.map((m) => JSON.stringify(m)).join()).not.toMatch(/\b7\b/);
    expect(await slack.listUnsentSlack()).toEqual([]);
  });

  it("posts results as ordinary messages when the webhook does not say which message it posted", async () => {
    tellsTs = false;
    const id = await publish();
    const { version } = (await tasks.getTask(id))!;
    await slack.sendQueuedSlack();
    await tasks.cancelTask(id, version, "Not needed", officer);
    await slack.sendQueuedSlack();
    expect(received).toHaveLength(2);
    expect(received[1]).toMatchObject({ channel: "C00000CLAIMS" });
    expect(received[1]).not.toHaveProperty("thread_ts");
    expect(received[1].text).toContain("Sweep");
  });

  it("keeps the change when Slack is down, and sends the message again later", async () => {
    status = 500;
    const id = await publish();
    await slack.sendQueuedSlack();
    expect((await tasks.getTask(id))?.status).toBe("open");
    const [unsent] = await slack.listUnsentSlack({ taskId: id });
    expect(unsent.kind).toBe("task_published");
    expect(await slack.resendSlack(unsent.id)).toMatchObject({ code: "slack_failed" });

    status = 200;
    const results = await Promise.all([slack.resendSlack(unsent.id), slack.resendSlack(unsent.id)]);
    expect(results.some((r) => r.ok)).toBe(true);
    expect(received).toHaveLength(1);
    expect(await slack.listUnsentSlack()).toEqual([]);
  });

  it("does not announce what is over, nor its cancellation", async () => {
    status = 500;
    const id = await publish();
    await slack.sendQueuedSlack();
    status = 200;
    await tasks.cancelTask(id, 1, "Not needed", officer);
    await slack.sendQueuedSlack();
    const [unsent] = await slack.listUnsentSlack();
    expect(await slack.resendSlack(unsent.id)).toMatchObject({ ok: true });
    expect(received).toEqual([]);
    expect(await slack.listUnsentSlack()).toEqual([]);
  });

  it("queues nothing while it is off", async () => {
    vi.stubEnv("SLACK_WEBHOOK_URL", "");
    await publish();
    expect(await prisma.slackMessage.count()).toBe(0);
  });
});
