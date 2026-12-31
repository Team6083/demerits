import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import { Badge, Card, HStack, Link, Stack, Text } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { getTimeZone } from "@/lib/config";
import type { loadMemberTasks } from "@/lib/data/task-reminders";
import { toLocalDate } from "@/lib/zoned-time";

const COLORS: Record<string, string> = { active: "blue", submitted: "orange", done: "green", missed: "red", pending: "blue" };

/** On a member's page: the tasks they claimed or were assigned in the season, and how many they missed. */
export default async function MemberTasks({ tasks: { rows, missed } }: { tasks: Awaited<ReturnType<typeof loadMemberTasks>> }) {
  const t = await getTranslations("MemberTasks");
  if (rows.length === 0) return null;
  return (
    <Stack gap={4}>
      <TitleBar level={2} title={t("title")} description={missed > 0 ? t("missed", { count: missed }) : undefined} />
      <Card.Root size="sm">
        <Card.Body gap={3}>
          {rows.map((r) => (
            <HStack key={r.id} justify="space-between" gap={3}>
              <Stack gap={0} minW={0}>
                <Link asChild><NextLink href={`/tasks/${r.id}`}>{r.title}</NextLink></Link>
                <Text textStyle="sm" color="fg.muted">{t("line", { number: r.number, date: toLocalDate(new Date(r.at), getTimeZone()).replaceAll("-", "/") })}</Text>
              </Stack>
              <Badge flexShrink={0} colorPalette={COLORS[r.status] ?? "gray"}>{t(`status.${r.status}`)}</Badge>
            </HStack>
          ))}
        </Card.Body>
      </Card.Root>
    </Stack>
  );
}
