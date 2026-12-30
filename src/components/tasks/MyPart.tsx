"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Alert, Button, HStack, Text } from "@chakra-ui/react";
import { useAppOutdated } from "@team6083/ui";
import { LuHand, LuSend } from "react-icons/lu";

import { claimTaskAction, withdrawClaimAction } from "@/app/task-actions";
import { useRunAction } from "@/components/common/feedback";
import type { TaskDTO } from "@/lib/data/dto";
import type { TaskPeople } from "@/lib/data/task-data";
import type { TaskPhase } from "@/lib/tasks";
import { SubmitWorkDialog } from "./results";

/** Where the viewer stands with a task: claim it, take the claim back, hand in the work, or how it turned out. */
export default function MyPart({ task, people, phase, myId, now }: { task: TaskDTO; people: TaskPeople; phase: TaskPhase; myId: string | null; now: Date }) {
  const t = useTranslations("Tasks");
  const te = useTranslations("Errors");
  const run = useRunAction();
  const router = useRouter();
  const outdated = useAppOutdated();
  const [pending, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);

  const act = (action: typeof claimTaskAction, done: string) => startTransition(async () => {
    // A refusal means the page is behind, e.g. claims just closed.
    if (!await run(() => action(task.id), done)) router.refresh();
  });

  const claimed = people.claims.some((c) => c.memberId === myId);
  const mine = people.assignments.find((a) => a.memberId === myId);

  if (phase === "claimable" && claimed) {
    return (
      <Note status="success" title={t("mine.claimed")} text={t("mine.claimedHelp")}
        action={<Button size="sm" variant="outline" loading={pending} disabled={outdated} onClick={() => act(withdrawClaimAction, t("withdrawn"))}>{t("withdraw")}</Button>} />
    );
  }
  if (phase === "claimable") {
    return (
      <HStack wrap="wrap" gap={3}>
        <Button loading={pending} disabled={outdated || people.block !== null} onClick={() => act(claimTaskAction, t("claimed"))}><LuHand />{t("claim")}</Button>
        {people.block && <Text textStyle="sm" color="fg.muted">{te(`claim.${people.block}`)}</Text>}
      </HStack>
    );
  }
  if (phase === "waiting" && claimed) return <Note status="info" title={t("mine.waiting")} text={t("mine.waitingHelp")} />;
  if (mine?.status === "active") {
    const late = now > new Date(mine.dueAt);
    return (
      <>
        <Note status={late || mine.note ? "warning" : "success"} title={t(late ? "mine.late" : mine.note ? "mine.returned" : "mine.selected")}
          text={mine.note ? t("noteLine", { status: mine.status, note: mine.note }) : t(late ? "mine.lateHelp" : "mine.selectedHelp")}
          action={<Button size="sm" disabled={outdated} onClick={() => setSubmitting(true)}><LuSend />{t("submitWork.submit")}</Button>} />
        {submitting && <SubmitWorkDialog assignment={mine} late={late} onClose={() => setSubmitting(false)} />}
      </>
    );
  }
  if (mine?.status === "submitted") return <Note status="info" title={t("mine.submitted")} text={t("mine.submittedHelp")} />;
  if (mine?.status === "done") return <Note status="success" title={t("mine.done")} text={t("mine.doneHelp", { points: mine.points })} />;
  if (mine?.status === "missed") return <Note status="error" title={t("mine.missed")} text={t("mine.missedHelp")} />;
  if (mine?.status === "cancelled") return <Note status="neutral" title={t("mine.cancelled")} text={t("mine.cancelledHelp", { note: mine.note ?? "" })} />;
  if (!mine && phase === "assigned" && people.notSelected.some((m) => m.memberId === myId)) {
    return <Note status="neutral" title={t("mine.notSelected")} text={t("mine.notSelectedHelp")} />;
  }
  return null;
}

function Note({ status, title, text, action }: { status: "success" | "info" | "neutral" | "warning" | "error"; title: string; text: string; action?: React.ReactNode }) {
  return (
    <Alert.Root status={status}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        <Alert.Description whiteSpace="pre-line" overflowWrap="anywhere">{text}</Alert.Description>
        {action && <HStack mt={2}>{action}</HStack>}
      </Alert.Content>
    </Alert.Root>
  );
}
