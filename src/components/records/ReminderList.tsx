"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Card, Text } from "@chakra-ui/react";

import { useDates } from "@/components/common/format";
import type { PenaltyReminder } from "@/lib/data/page-data";
import type { MemberTaskReminders } from "@/lib/data/task-reminders";
import { nextThreshold, pointLevel, RECENT_DAYS, type ReminderSettings } from "@/lib/reminders";
import ReminderRows, { type ReminderRow, topStatus } from "./ReminderRows";

const STATUS = { overdue: "error", today: "warning", soon: "info" } as const;

/**
 * A member's reminders in one card, the most serious first: where their outstanding points (not yet covered by a
 * penalty) stand against the thresholds, penalties overdue or coming up, and records added lately. `points` is null
 * when the page shows an earlier season, where thresholds do not apply. The card's border takes the most serious
 * reminder's color; `header` goes above the list.
 */
export default function ReminderList(props: {
  points: number | null;
  /** How many of them are safety points. */
  safetyPoints: number;
  settings: ReminderSettings;
  penalties: PenaltyReminder[];
  newViolations: number;
  newPenalties: number;
  /** The task on hand and those they can claim; only on their own pages. */
  tasks?: MemberTaskReminders | null;
  header?: ReactNode;
}) {
  const { points, safetyPoints, settings, penalties, newViolations, newPenalties } = props;
  const t = useTranslations("Reminders");
  const dates = useDates();

  // More penalties than points owed leaves nothing outstanding.
  const owed = points === null ? null : Math.max(points, 0);
  const level = owed === null ? null : pointLevel(owed, settings);
  const next = owed === null ? null : nextThreshold(owed, settings);

  const rows: ReminderRow[] = [];
  if (level === "alert") {
    rows.push({ key: "points", status: "error", title: t("alertTitle", { points: owed ?? 0 }), text: t("alertDescription", { threshold: settings.alertPoints }) });
  } else if (level === "warn" && next) {
    rows.push({
      key: "points",
      status: "warning",
      title: t("warnTitle", { points: owed ?? 0 }),
      text: t("warnDescription", { threshold: settings.warnPoints, remaining: next.remaining, next: next.at }),
    });
  }
  if (safetyPoints > 0) rows.push({ key: "safety", status: "warning", text: t("safety", { points: safetyPoints }) });
  const task = props.tasks?.mine;
  if (task) {
    const doing = task.state === "selected" || task.state === "returned";
    rows.push({
      key: "task",
      status: doing && task.overdue ? "error" : task.state === "returned" || (doing && task.days <= settings.dueSoonDays) ? "warning" : "info",
      text: `${t(`task.${task.state}`, { title: task.title })}${doing ? t("task.due", { due: dates.dateTime(task.dueAt), days: task.days, overdue: String(task.overdue) }) : ""}`,
      links: [{ href: `/tasks/${task.id}`, label: t("task.open") }],
    });
  } else if (props.tasks?.claimable) {
    rows.push({ key: "claimable", status: "info", text: t("task.claimable", { count: props.tasks.claimable }), links: [{ href: "/tasks", label: t("task.openAll") }] });
  }
  for (const { penalty, due } of penalties) {
    const state = due.state as keyof typeof STATUS;
    if (!(state in STATUS)) continue;
    const args = { number: penalty.number, task: penalty.task, date: dates.date(penalty.scheduledOn), days: Math.abs(due.days) };
    rows.push({ key: penalty.id, status: STATUS[state], text: t(`penalty.${state}`, args) });
  }
  if (newViolations + newPenalties > 0) {
    rows.push({ key: "recent", status: "info", text: t("recent", { days: RECENT_DAYS, violations: newViolations, penalties: newPenalties }) });
  }
  const okLine = level === "ok" && next ? t("okLine", { points: owed ?? 0, remaining: next.remaining, next: next.at }) : null;

  if (rows.length === 0 && !okLine && !props.header) return null;
  const status = topStatus(rows);

  return (
    <Card.Root size="sm" variant="outline" borderWidth={status === "info" || !status ? "1px" : "2px"}
      borderColor={status === "error" ? "border.error" : status === "warning" ? "border.warning" : undefined}>
      {props.header && <Card.Header>{props.header}</Card.Header>}
      {(rows.length > 0 || okLine) && (
        <Card.Body gap={3}>
          {rows.length > 0 && <ReminderRows rows={rows} />}
          {okLine && <Text textStyle="sm" color="fg.muted">{okLine}</Text>}
        </Card.Body>
      )}
    </Card.Root>
  );
}
