"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Badge, Card, HStack, Link, Separator, Stack, Text } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";
import { LuExternalLink } from "react-icons/lu";

import { useDates } from "@/components/common/format";
import type { AssignmentRow, TaskPeople } from "@/lib/data/task-data";
import type { AssignmentStatus } from "@/lib/tasks";

const COLORS: Record<AssignmentStatus, string> = { active: "blue", submitted: "orange", done: "green", missed: "red", cancelled: "gray" };

/** Who claimed a task, and in which order they are chosen once claims close; or who is doing it. Everyone sees this. */
export default function PeopleSection({ people, myId, taskDueAt, now, actions }: {
  people: TaskPeople;
  myId: string | null;
  taskDueAt: string;
  now: Date;
  /** What the viewer can do about one person's part. */
  actions?: (assignment: AssignmentRow) => ReactNode;
}) {
  const t = useTranslations("Tasks");
  const dates = useDates();
  const { claims, assignments, notSelected } = people;

  const person = (id: string, name: string) => (
    <HStack gap={2}>
      <Link asChild><NextLink href={`/members/${id}`}>{name}</NextLink></Link>
      {id === myId && <Badge colorPalette="blue" size="xs">{t("me")}</Badge>}
    </HStack>
  );

  if (assignments.length > 0) {
    return (
      <Stack gap={3}>
        <TitleBar level={2} title={t("people")} />
        <Card.Root size="sm">
          <Card.Body gap={3}>
            {assignments.map((a, i) => (
              <Stack key={a.id} gap={3}>
                {i > 0 && <Separator />}
                <HStack justify="space-between" align="flex-start" wrap="wrap" gap={2}>
                  <Stack gap={0}>
                    {person(a.memberId, a.name)}
                    <Text textStyle="sm" color="fg.muted">{t("personLine", { points: a.points, source: a.source, status: a.status })}</Text>
                    {a.dueAt !== taskDueAt && <Text textStyle="sm" color="fg.muted">{t("redoBy", { due: dates.dateTime(a.dueAt) })}</Text>}
                    {a.evidenceUrl && <Link href={a.evidenceUrl} target="_blank" rel="noopener noreferrer" textStyle="sm">{t("evidence")}<LuExternalLink /></Link>}
                  </Stack>
                  <HStack gap={2}>
                    {(a.late || (a.status === "active" && now > new Date(a.dueAt))) && <Badge colorPalette="red">{t("late")}</Badge>}
                    <Badge colorPalette={COLORS[a.status]}>{t(`assignment.${a.status}`)}</Badge>
                  </HStack>
                </HStack>
                {a.note && a.memberId !== myId && <Text textStyle="sm" whiteSpace="pre-line" overflowWrap="anywhere">{t("noteLine", { status: a.status, note: a.note })}</Text>}
                {actions?.(a)}
              </Stack>
            ))}
          </Card.Body>
        </Card.Root>
        {notSelected.length > 0 && <Text textStyle="sm" color="fg.muted">{t("notSelected", { names: notSelected.map((m) => m.name).join(t("nameJoin")) })}</Text>}
      </Stack>
    );
  }

  return (
    <Stack gap={3}>
      <TitleBar level={2} title={t("claims")} after={<Badge>{claims.length}</Badge>} description={t(people.ranked ? "rankedHelp" : "claimsHelp")} />
      {claims.length === 0 && <Text color="fg.muted">{t("claimsEmpty")}</Text>}
      {claims.length > 0 && (
        <Card.Root size="sm">
          <Card.Body gap={3}>
            {[...claims].sort((a, b) => (people.ranked ? 0 : a.claimedAt.localeCompare(b.claimedAt))).map((c, i) => (
              <Stack key={c.memberId} gap={3}>
                {i > 0 && <Separator />}
                <HStack justify="space-between" align="flex-start" wrap="wrap" gap={2}>
                  <Stack gap={0}>
                    <HStack gap={2}>{people.ranked && c.rank !== null && <Text>{c.rank}.</Text>}{person(c.memberId, c.name)}</HStack>
                    <Text textStyle="sm" color="fg.muted">{t("claimLine", { time: dates.dateTime(c.claimedAt), points: c.points })}</Text>
                  </Stack>
                  {people.ranked && (c.selected
                    ? <Badge colorPalette="green">{t("willDo")}</Badge>
                    : c.skipped && <Badge>{t(`skipped.${c.skipped}`)}</Badge>)}
                </HStack>
              </Stack>
            ))}
          </Card.Body>
        </Card.Root>
      )}
    </Stack>
  );
}
