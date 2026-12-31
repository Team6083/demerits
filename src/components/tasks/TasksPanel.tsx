"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Card, HStack, LinkBox, LinkOverlay, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { EmptyState, TitleBar } from "@team6083/ui";
import { LuBrush, LuPlus } from "react-icons/lu";

import { useDates } from "@/components/common/format";
import type { TaskDTO } from "@/lib/data/dto";
import { type TaskPhase, taskPhase, type TaskRules } from "@/lib/tasks";
import { PublishDialog } from "./dialogs";
import PhaseBadge from "./PhaseBadge";
import { useNow, useTimeLeft } from "./time";

export function PublishButton({ rules, timeZone }: { rules: TaskRules; timeZone: string }) {
  const t = useTranslations("Tasks");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><LuPlus />{t("publish")}</Button>
      {open && <PublishDialog onClose={() => setOpen(false)} rules={rules} timeZone={timeZone} />}
    </>
  );
}

const ACTIVE = ["claimable", "waiting", "assigned"] as const;

export default function TasksPanel(props: {
  active: TaskDTO[];
  finished: TaskDTO[];
  /** The task the viewer has claimed or is doing: shown first. */
  mine: string | null;
  now: string;
}) {
  const { active, finished, mine, now: serverNow } = props;
  const t = useTranslations("Tasks");
  const now = useNow(serverNow);
  const phased = active.map((task) => ({ task, phase: taskPhase(task, now) }));
  const held = phased.filter((p) => p.task.id === mine);

  return (
    <Stack gap={8}>
      {active.length === 0 && <EmptyState icon={<LuBrush />} title={t("empty")} description={t("emptyDescription")} />}
      {held.length > 0 && (
        <Stack gap={4}>
          <TitleBar level={2} title={t("sections.mine")} />
          <TaskGrid tasks={held} now={now} />
        </Stack>
      )}
      {ACTIVE.map((phase) => {
        const tasks = phased.filter((p) => p.phase === phase && p.task.id !== mine);
        return tasks.length > 0 && (
          <Stack key={phase} gap={4}>
            <TitleBar level={2} title={t(`sections.${phase}`)} />
            <TaskGrid tasks={tasks} now={now} />
          </Stack>
        );
      })}
      {finished.length > 0 && (
        <Stack gap={4}>
          <TitleBar level={2} title={t("sections.finished")} description={t("finishedNote", { count: finished.length })} />
          <TaskGrid tasks={finished.map((task) => ({ task, phase: taskPhase(task, now) }))} now={now} />
        </Stack>
      )}
    </Stack>
  );
}

function TaskGrid({ tasks, now }: { tasks: { task: TaskDTO; phase: TaskPhase }[]; now: Date }) {
  const t = useTranslations("Tasks");
  const dates = useDates();
  const left = useTimeLeft();
  return (
    <SimpleGrid columns={{ base: 1, md: 2, xl: 3 }} gap={4}>
      {tasks.map(({ task, phase }) => {
        const claimLeft = phase === "claimable" ? left(task.claimsCloseAt, now) : null;
        return (
          <LinkBox key={task.id} asChild>
            <Card.Root size="sm" _hover={{ borderColor: "border.emphasized" }}>
              <Card.Body gap={2}>
                <LinkOverlay asChild fontWeight="semibold" overflowWrap="anywhere">
                  <NextLink href={`/tasks/${task.id}`}>{task.title}</NextLink>
                </LinkOverlay>
                <Text textStyle="sm" color="fg.muted">{t("line", { points: task.points, claims: task.claimCount, slots: task.slots, due: dates.dateTime(task.dueAt) })}</Text>
                <HStack mt="auto" wrap="wrap">
                  <PhaseBadge phase={phase} />
                  {claimLeft && <Text textStyle="sm">{t("claimsLeft", { left: claimLeft })}</Text>}
                </HStack>
              </Card.Body>
            </Card.Root>
          </LinkBox>
        );
      })}
    </SimpleGrid>
  );
}
