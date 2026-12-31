import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import { Alert, Button, Card, HStack, Stack } from "@chakra-ui/react";
import { LuArrowRight } from "react-icons/lu";

import type { loadAccountLink, loadAdminReminders, PenaltyReminder } from "@/lib/data/page-data";
import type { loadOfficerTaskReminders, MemberTaskReminders, TaskLink } from "@/lib/data/task-reminders";
import type { ReminderSettings } from "@/lib/reminders";
import ReminderList from "./ReminderList";
import ReminderRows, { type ReminderRow, topStatus } from "./ReminderRows";

type Link = Awaited<ReturnType<typeof loadAccountLink>>;

/** The top of the overview: the viewer's own status (or why it is missing), and for admins what needs attention. */
export default async function OverviewReminders(props: {
  link: Link;
  /** Say why the viewer's account is not linked to a member (not for admins, who are often not on the list). */
  showUnlinked: boolean;
  /** The viewer's outstanding points; null when the page shows an earlier season. */
  points: number | null;
  safetyPoints: number;
  settings: ReminderSettings;
  penalties: PenaltyReminder[];
  newViolations: number;
  newPenalties: number;
  tasks: MemberTaskReminders | null;
  admin: Awaited<ReturnType<typeof loadAdminReminders>> | null;
  officer: Awaited<ReturnType<typeof loadOfficerTaskReminders>> | null;
}) {
  const { link, admin, officer } = props;
  const t = await getTranslations("Reminders");

  const adminRows: ReminderRow[] = (admin ? [
    { count: admin.withoutEmail, status: "warning" as const, text: t("admin.withoutEmail", { count: admin.withoutEmail }), href: "/admin/members" },
    { count: admin.overdue, status: "error" as const, text: t("admin.overdue", { count: admin.overdue }), href: "/penalties?status=overdue" },
    { count: admin.upcoming, status: "info" as const, text: t("admin.upcoming", { count: admin.upcoming, days: admin.dueSoonDays }), href: "/penalties?status=upcoming" },
  ] : []).filter((item) => item.count > 0).map((item) => ({
    key: item.href,
    status: item.status,
    text: item.text,
    action: <Button asChild size="xs" variant="outline"><NextLink href={item.href}>{t("admin.open")}</NextLink></Button>,
  }));
  if (officer) {
    const toTasks = (tasks: TaskLink[]) => tasks.map((task) => ({ href: `/tasks/${task.id}`, label: task.title }));
    const { reports, waiting, expired, submitted, overdue, left, unsent, longUncleared } = officer;
    const rows: (ReminderRow & { count: number })[] = [
      {
        key: "reports", count: reports.count, status: reports.late > 0 ? "error" : "warning", text: t("officer.reports", { count: reports.count, late: reports.late }),
        action: <Button asChild size="xs" variant="outline"><NextLink href="/reports">{t("admin.open")}</NextLink></Button>,
      },
      { key: "waiting", count: waiting.length, status: "warning", text: t("officer.waiting", { count: waiting.length }), links: toTasks(waiting) },
      { key: "expired", count: expired.length, status: "error", text: t("officer.expired", { count: expired.length }), links: toTasks(expired) },
      { key: "submitted", count: submitted.count, status: "warning", text: t("officer.submitted", { count: submitted.count }), links: toTasks(submitted.tasks) },
      { key: "overdueWork", count: overdue.count, status: "error", text: t("officer.overdue", { count: overdue.count }), links: toTasks(overdue.tasks) },
      { key: "left", count: left.count, status: "warning", text: t("officer.left", { count: left.count }), links: toTasks(left.tasks) },
      {
        key: "unsent", count: unsent.count, status: "warning", text: t("officer.unsent", { count: unsent.count }),
        links: [...toTasks(unsent.tasks), ...(unsent.reports ? [{ href: "/reports", label: t("officer.reportsPage") }] : [])],
      },
      {
        key: "longUncleared", count: longUncleared.members.length, status: "warning", text: t("officer.longUncleared", { count: longUncleared.members.length, days: longUncleared.days }),
        links: longUncleared.members.map((m) => ({ href: `/members/${m.id}`, label: m.name })),
      },
    ];
    adminRows.unshift(...rows.filter((row) => row.count > 0));
  }
  const adminStatus = topStatus(adminRows);

  return (
    <Stack gap={4}>
      {link.status === "unlinked" && props.showUnlinked && (
        <Alert.Root status="info">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("unlinked.title")}</Alert.Title>
            <Alert.Description>{t(`unlinked.${link.reason}`, { email: link.email ?? "" })}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      {link.status === "linked" && (
        <ReminderList points={props.points} safetyPoints={props.safetyPoints} settings={props.settings} penalties={props.penalties}
          newViolations={props.newViolations} newPenalties={props.newPenalties} tasks={props.tasks}
          header={(
            <HStack justify="space-between" wrap="wrap" gap={2}>
              <Card.Title>{t("mine", { name: link.memberName })}</Card.Title>
              <Button asChild size="xs" variant="ghost">
                <NextLink href={`/members/${link.memberId}`}>{t("myRecords")}<LuArrowRight /></NextLink>
              </Button>
            </HStack>
          )} />
      )}

      {adminRows.length > 0 && (
        <Card.Root size="sm" variant="outline" borderWidth={adminStatus === "info" ? "1px" : "2px"}
          borderColor={adminStatus === "error" ? "border.error" : adminStatus === "warning" ? "border.warning" : undefined}>
          <Card.Header><Card.Title>{t("admin.title")}</Card.Title></Card.Header>
          <Card.Body><ReminderRows rows={adminRows} /></Card.Body>
        </Card.Root>
      )}
    </Stack>
  );
}
