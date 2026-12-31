"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { Alert, Button, HStack, Text } from "@chakra-ui/react";
import { useAppOutdated } from "@team6083/ui";
import { LuHand } from "react-icons/lu";

import { claimTaskAction, withdrawClaimAction } from "@/app/task-actions";
import { useRunAction } from "@/components/common/feedback";
import type { TaskDTO } from "@/lib/data/dto";
import type { TaskPeople } from "@/lib/data/task-data";
import type { TaskPhase } from "@/lib/tasks";

/** Where the viewer stands with a task: claim it, take the claim back, or how it turned out. */
export default function MyPart({ task, people, phase, myId }: { task: TaskDTO; people: TaskPeople; phase: TaskPhase; myId: string | null }) {
  const t = useTranslations("Tasks");
  const te = useTranslations("Errors");
  const run = useRunAction();
  const router = useRouter();
  const outdated = useAppOutdated();
  const [pending, startTransition] = useTransition();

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
  if (mine?.status === "active") return <Note status="success" title={t("mine.selected")} text={t("mine.selectedHelp")} />;
  if (!mine && phase === "assigned" && people.notSelected.some((m) => m.memberId === myId)) {
    return <Note status="neutral" title={t("mine.notSelected")} text={t("mine.notSelectedHelp")} />;
  }
  return null;
}

function Note({ status, title, text, action }: { status: "success" | "info" | "neutral"; title: string; text: string; action?: React.ReactNode }) {
  return (
    <Alert.Root status={status}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        <Alert.Description>{text}</Alert.Description>
        {action && <HStack mt={2}>{action}</HStack>}
      </Alert.Content>
    </Alert.Root>
  );
}
