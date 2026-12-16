import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import { Alert, Button, Card, HStack, Stack } from "@chakra-ui/react";
import { LuArrowRight } from "react-icons/lu";

import type { loadAccountLink, loadAdminReminders, PenaltyReminder } from "@/lib/data/page-data";
import { memberHref } from "@/lib/links";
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
  settings: ReminderSettings;
  penalties: PenaltyReminder[];
  newViolations: number;
  newPenalties: number;
  /** Whether the linked member is in the team shown; their status there is shown only if so. */
  inTeam: boolean;
  /** On a page of several teams: the team the status is for, named in the title and opened by the link. */
  team?: { id: string; label: string };
  admin: Awaited<ReturnType<typeof loadAdminReminders>> | null;
}) {
  const { link, admin } = props;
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
      {link.status === "linked" && props.inTeam && (
        <ReminderList points={props.points} settings={props.settings} penalties={props.penalties}
          newViolations={props.newViolations} newPenalties={props.newPenalties}
          header={(
            <HStack justify="space-between" wrap="wrap" gap={2}>
              <Card.Title>
                {props.team ? t("mineInTeam", { name: link.memberName, team: props.team.label }) : t("mine", { name: link.memberName })}
              </Card.Title>
              <Button asChild size="xs" variant="ghost">
                <NextLink href={memberHref(link.memberId, props.team?.id)}>{t("myRecords")}<LuArrowRight /></NextLink>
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
