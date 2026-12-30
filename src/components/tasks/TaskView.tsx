"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Alert, Button, HStack, Link, Stack, Text } from "@chakra-ui/react";
import { FactList, TitleBar } from "@team6083/ui";
import { LuArrowLeft, LuBan, LuCopy, LuPencil } from "react-icons/lu";

import { cancelTaskAction } from "@/app/task-actions";
import { useDates } from "@/components/common/format";
import type { TaskDTO } from "@/lib/data/dto";
import { taskPhase, type TaskRules } from "@/lib/tasks";
import { PublishDialog, ReasonDialog, TaskTextDialog } from "./dialogs";
import PhaseBadge from "./PhaseBadge";
import { useNow, useTimeLeft } from "./time";

/** A task's page: the announcement, and for officers what they can do with it. */
export default function TaskView(props: { task: TaskDTO; rules: TaskRules; timeZone: string; canEdit: boolean; now: string }) {
  const { task, rules, timeZone, canEdit } = props;
  const t = useTranslations("Tasks");
  const dates = useDates();
  const now = useNow(props.now);
  const left = useTimeLeft();
  const phase = taskPhase(task, now);
  const [open, setOpen] = useState<"edit" | "cancel" | "copy" | null>(null);
  const close = () => setOpen(null);

  /** The exact time, and how long is left while that still matters. */
  const until = (iso: string, counting: boolean) => {
    const remaining = left(iso, now);
    return (
      <Stack gap={0}>
        <Text>{dates.dateTime(iso)}</Text>
        {counting && <Text textStyle="sm" color="fg.muted">{remaining ? t("leftLine", { left: remaining }) : t("passed")}</Text>}
      </Stack>
    );
  };

  return (
    <Stack gap={6}>
      <Stack gap={2}>
        <Link asChild color="fg.muted" textStyle="sm" alignSelf="flex-start"><NextLink href="/tasks"><LuArrowLeft />{t("back")}</NextLink></Link>
        <TitleBar title={task.title} after={<PhaseBadge phase={phase} />} description={t("number", { number: task.number })} />
      </Stack>

      {task.cancelReason && (
        <Alert.Root status="neutral">
          <Alert.Indicator />
          <Alert.Content><Alert.Description whiteSpace="pre-line">{t("cancelReason", { reason: task.cancelReason })}</Alert.Description></Alert.Content>
        </Alert.Root>
      )}

      <FactList items={[
        { label: t("fields.points"), value: t("pointsValue", { points: task.points, minutes: task.points * rules.minutesPerPoint }) },
        { label: t("fields.slots"), value: t("slotsValue", { slots: task.slots }) },
        { label: t("fields.claimsCloseAt"), value: until(task.claimsCloseAt, task.status === "open") },
        { label: t("fields.dueAt"), value: until(task.dueAt, phase === "claimable" || phase === "waiting" || phase === "assigned") },
      ]} />

      <Stack gap={1}>
        <TitleBar level={2} title={t("fields.standard")} />
        <Text whiteSpace="pre-line" overflowWrap="anywhere">{task.standard}</Text>
      </Stack>
      {task.description && (
        <Stack gap={1}>
          <TitleBar level={2} title={t("fields.description")} />
          <Text whiteSpace="pre-line" overflowWrap="anywhere">{task.description}</Text>
        </Stack>
      )}

      {canEdit && (
        <HStack wrap="wrap">
          {(task.status === "open" || task.status === "assigned") && <Button size="sm" variant="outline" onClick={() => setOpen("edit")}><LuPencil />{t("edit")}</Button>}
          {task.status === "open" && <Button size="sm" variant="outline" colorPalette="red" onClick={() => setOpen("cancel")}><LuBan />{t("cancel")}</Button>}
          {(task.status === "closed" || task.status === "cancelled") && <Button size="sm" variant="outline" onClick={() => setOpen("copy")}><LuCopy />{t("copy")}</Button>}
        </HStack>
      )}

      {open === "edit" && <TaskTextDialog task={task} onClose={close} />}
      {open === "cancel" && (
        <ReasonDialog onClose={close} title={t("cancelTitle", { title: task.title })} submitLabel={t("cancel")} label={t("reason")}
          helper={t("cancelReasonHelp")} done={t("cancelled")} onSubmit={(input) => cancelTaskAction(task.id, task.version, input)} />
      )}
      {open === "copy" && <PublishDialog onClose={close} rules={rules} timeZone={timeZone} draft={{ title: task.title, description: task.description, standard: task.standard, points: task.points, slots: task.slots }} />}
    </Stack>
  );
}
