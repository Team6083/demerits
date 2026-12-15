import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import { Alert, Button, Card, HStack, Stack } from "@chakra-ui/react";
import { LuArrowRight } from "react-icons/lu";

import type { loadAccountLink, loadAdminReminders, PenaltyReminder } from "@/lib/data/page-data";
import type { ReminderSettings } from "@/lib/reminders";
import ReminderList from "./ReminderList";

type Link = Awaited<ReturnType<typeof loadAccountLink>>;

/** The top of the overview: the viewer's own status (or how to set it up), and for admins what needs attention. */
export default async function OverviewReminders(props: {
  link: Link;
  /** The viewer's season points; null when the page shows an earlier season. */
  points: number | null;
  settings: ReminderSettings;
  penalties: PenaltyReminder[];
  newViolations: number;
  newPenalties: number;
  admin: Awaited<ReturnType<typeof loadAdminReminders>> | null;
}) {
  const { link, admin } = props;
  const t = await getTranslations("Reminders");

  const adminItems = admin ? [
    { count: admin.pendingLinks, status: "warning" as const, text: t("admin.pendingLinks", { count: admin.pendingLinks }), href: "/admin/accounts" },
    { count: admin.overdue, status: "error" as const, text: t("admin.overdue", { count: admin.overdue }), href: "/penalties?status=overdue" },
    { count: admin.upcoming, status: "info" as const, text: t("admin.upcoming", { count: admin.upcoming, days: admin.dueSoonDays }), href: "/penalties?status=upcoming" },
  ].filter((item) => item.count > 0) : [];

  return (
    <Stack gap={4}>
      {link.status === "none" && (
        <Alert.Root status="info">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("claim.title")}</Alert.Title>
            <Alert.Description>{t("claim.description")}</Alert.Description>
          </Alert.Content>
          <Button asChild size="sm" alignSelf="center"><NextLink href="/me">{t("claim.button")}</NextLink></Button>
        </Alert.Root>
      )}
      {link.status === "pending" && (
        <Alert.Root status="info">
          <Alert.Indicator />
          <Alert.Content><Alert.Description>{t("claim.pending", { name: link.memberName })}</Alert.Description></Alert.Content>
        </Alert.Root>
      )}
      {link.status === "approved" && (
        <Card.Root size="sm" variant="outline">
          <Card.Header>
            <HStack justify="space-between" wrap="wrap" gap={2}>
              <Card.Title>{t("mine", { name: link.memberName })}</Card.Title>
              <Button asChild size="xs" variant="ghost">
                <NextLink href={`/members/${link.memberId}`}>{t("myRecords")}<LuArrowRight /></NextLink>
              </Button>
            </HStack>
          </Card.Header>
          <Card.Body>
            <ReminderList points={props.points} settings={props.settings} penalties={props.penalties}
              newViolations={props.newViolations} newPenalties={props.newPenalties} />
          </Card.Body>
        </Card.Root>
      )}

      {adminItems.length > 0 && (
        <Stack gap={2}>
          {adminItems.map((item) => (
            <Alert.Root key={item.href} status={item.status} variant="surface">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{item.text}</Alert.Description></Alert.Content>
              <Button asChild size="xs" variant="outline" alignSelf="center"><NextLink href={item.href}>{t("admin.open")}</NextLink></Button>
            </Alert.Root>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
