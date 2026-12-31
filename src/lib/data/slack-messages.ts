// The Slack messages about reports and tasks: written with the change they tell about, sent after it is saved. A
// message that does not go out never undoes the change; officers see it and can send it again.

import { createTranslator } from "next-intl";

import type { Prisma, SlackMessage } from "@/generated/prisma";
import en from "../../../messages/en.json";
import zhTW from "../../../messages/zh-TW.json";
import { type ActionResult, fail, ok } from "../action-result";
import { getSlackConfig, getTimeZone, type SlackConfig } from "../config";
import { logger } from "../logger";
import prisma from "../prisma";
import { postToSlack, type SlackContent, SlackError, type SlackPart } from "../slack";
import { toLocalDate, toLocalDateTime } from "../zoned-time";

export const SLACK_KINDS = ["report_added", "task_published", "task_assigned", "work_done", "work_returned", "task_cancelled"] as const;
export type SlackKind = (typeof SLACK_KINDS)[number];

/** How long sending can take at most; after that whoever was sending has died, and it may be sent again. */
const SENDING_MS = 60_000;
/** Messages sent after one action: its own, and any left over from before a restart. */
const BATCH = 5;

/** Queues a message in the transaction of the change it tells about. Does nothing while Slack is not set up. */
export async function queueSlack(tx: Prisma.TransactionClient, kind: SlackKind, about: { reportId?: string; taskId?: string; assignmentId?: string }) {
  if (getSlackConfig()) await tx.slackMessage.create({ data: { kind, ...about } });
}

/** Sends the messages nobody has tried to send yet. Never fails: what does not go out stays for an officer. */
export async function sendQueuedSlack(): Promise<void> {
  const config = getSlackConfig();
  if (!config) return;
  try {
    const queued = await prisma.slackMessage.findMany({ where: { status: "waiting" }, orderBy: { createdAt: "asc" }, take: BATCH });
    for (const message of queued) {
      // Slack being down for one means it is down for the rest too, and someone is waiting for the page.
      if (await send(message, config) === "failed") break;
    }
  } catch (error) {
    logger.error({ err: (error as Error).name }, "slack messages not sent");
  }
}

function unsent(now = new Date()): Prisma.SlackMessageWhereInput {
  return { OR: [{ status: { in: ["waiting", "failed"] } }, { status: "sending", triedAt: { lt: new Date(now.getTime() - SENDING_MS) } }] };
}

/** Messages that did not go out, oldest first. */
export async function listUnsentSlack(about: { taskId?: string; reports?: boolean } = {}): Promise<{ id: string; kind: SlackKind; taskId: string | null }[]> {
  if (!getSlackConfig()) return [];
  const rows = await prisma.slackMessage.findMany({
    where: { ...unsent(), ...(about.taskId ? { taskId: about.taskId } : {}), ...(about.reports ? { kind: "report_added" } : {}) },
    orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, taskId: true },
  });
  return rows.map((r) => ({ ...r, kind: r.kind as SlackKind }));
}

export async function resendSlack(id: string): Promise<ActionResult> {
  const config = getSlackConfig();
  const message = await prisma.slackMessage.findFirst({ where: { id, ...unsent() } });
  if (!config || !message) return fail("not_found");
  return await send(message, config) === "failed" ? fail("slack_failed") : ok();
}

/** Gives up on a message, e.g. because an officer posted it by hand. */
export async function dropSlack(id: string): Promise<ActionResult> {
  const { count } = await prisma.slackMessage.updateMany({ where: { id, ...unsent() }, data: { status: "dropped" } });
  return count > 0 ? ok() : fail("not_found");
}

async function send(message: SlackMessage, config: SlackConfig): Promise<"sent" | "failed" | "skipped"> {
  // Only one sender gets it, so two at once do not post it twice. A first try has no time to compare: MongoDB leaves
  // the field out, which null does not match.
  const { count } = await prisma.slackMessage.updateMany({
    where: { id: message.id, status: message.status, triedAt: message.triedAt ?? undefined },
    data: { status: "sending", triedAt: new Date() },
  });
  if (count === 0) return "skipped";
  const finish = (data: Prisma.SlackMessageUpdateInput) => prisma.slackMessage.update({ where: { id: message.id }, data });
  try {
    const post = await compose(message, config);
    if (!post) {
      await finish({ status: "dropped" });
      return "skipped";
    }
    const ts = await postToSlack(config, post);
    await finish({ status: "sent", channel: post.channel, ts });
    return "sent";
  } catch (error) {
    logger.warn({ slackMessage: message.id, kind: message.kind, err: error instanceof SlackError ? error.message : (error as Error).name }, "slack message not sent");
    await finish({ status: "failed" });
    return "failed";
  }
}

/** What a message says now, and where it goes; null when there is nothing left to tell. */
async function compose(message: SlackMessage, config: SlackConfig): Promise<(SlackContent & { channel: string; threadTs?: string | null }) | null> {
  const t = createTranslator({ locale: config.locale, messages: config.locale === "zh-TW" ? zhTW : en, namespace: "Slack" });
  const zone = getTimeZone();
  const day = (date: Date) => toLocalDate(date, zone).replaceAll("-", "/");
  const time = (date: Date) => toLocalDateTime(date, zone).replace("T", " ").replaceAll("-", "/");
  const field = (label: Parameters<typeof t>[0], ...value: SlackPart[]): SlackPart[] => [{ bold: t("label", { label: t(label) }) }, ...value];
  const link = (label: Parameters<typeof t>[0], path: string): SlackPart[] => [{ link: t(label), url: new URL(path, config.baseUrl).toString() }];
  const { kind, taskId, assignmentId, reportId } = message;

  if (kind === "report_added") {
    const report = reportId ? await prisma.taskReport.findUnique({ where: { id: reportId } }) : null;
    if (report?.status !== "pending") return null;
    return {
      channel: config.reportsChannel,
      title: t("report", { title: report.title }),
      lines: [field("desiredBy", day(report.desiredBy)), field("reporter", report.reporterName), link("openReports", "/reports")],
    };
  }

  const task = taskId ? await prisma.task.findUnique({ where: { id: taskId } }) : null;
  if (!task) return null;
  const { title } = task;
  const open = link("openTask", `/tasks/${task.id}`);

  if (kind === "task_published") {
    // Once claims have closed there is nothing to invite people to.
    if (task.status !== "open" || task.claimsCloseAt <= new Date()) return null;
    return {
      channel: config.claimsChannel,
      title: t("published", { title }),
      lines: [
        ...(task.description ? [[task.description]] : []),
        field("standard", task.standard),
        field("points", t("pointsValue", { points: task.points })),
        field("slots", t("slotsValue", { slots: task.slots })),
        field("claimsCloseAt", time(task.claimsCloseAt)),
        field("dueAt", time(task.dueAt)),
        link("claim", `/tasks/${task.id}`),
      ],
    };
  }

  // Replies go under the message people know the task by: who does it, or else its announcement.
  const sent = await prisma.slackMessage.findMany({ where: { taskId: task.id, kind: { in: ["task_assigned", "task_published"] }, status: "sent" } });
  const assignedPost = sent.find((m) => m.kind === "task_assigned");
  const claimsPost = sent.find((m) => m.kind === "task_published");
  const under = (post: SlackMessage | undefined, channel: string) => ({ channel: post?.channel ?? channel, threadTs: post?.ts });

  if (kind === "task_cancelled") {
    const post = assignedPost ?? claimsPost;
    // Nobody on Slack has heard of it.
    if (!post) return null;
    return { ...under(post, config.claimsChannel), title: t("cancelled", { title }), lines: [open] };
  }

  if (kind === "task_assigned") {
    const assignments = await prisma.taskAssignment.findMany({ where: { taskId: task.id, status: { not: "cancelled" } }, orderBy: { createdAt: "asc" } });
    if (task.status !== "assigned" || assignments.length === 0) return null;
    const members = await prisma.member.findMany({ where: { id: { in: assignments.map((a) => a.memberId) } }, select: { id: true, name: true, email: true } });
    const people = assignments.flatMap((a, i): SlackPart[] => {
      const member = members.find((m) => m.id === a.memberId);
      // The name as well: the relay shows only the start of an email it cannot find on Slack.
      return member ? [`${i > 0 ? t("listSeparator") : ""}${member.name}`, ...(member.email ? [" ", { mention: member.email }] : [])] : [];
    });
    return {
      channel: config.assignmentsChannel,
      title: t("assigned", { title }),
      lines: [field("people", ...people), field("dueAt", time(task.dueAt)), field("standard", task.standard), [t("assignedHelp")], open],
    };
  }

  const assignment = assignmentId ? await prisma.taskAssignment.findUnique({ where: { id: assignmentId } }) : null;
  const member = assignment && await prisma.member.findUnique({ where: { id: assignment.memberId }, select: { name: true } });
  if (!assignment || !member) return null;
  const where = under(assignedPost, config.assignmentsChannel);
  if (kind === "work_done" && assignment.status === "done") {
    return { ...where, title: t("done", { name: member.name, title, points: assignment.points }), lines: [open] };
  }
  if (kind === "work_returned" && assignment.status === "active") {
    return { ...where, title: t("returned", { name: member.name, title }), lines: [field("dueAt", time(assignment.dueAt)), [t("returnedHelp")], open] };
  }
  return null;
}
