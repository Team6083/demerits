"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { Alert, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { useAppOutdated } from "@team6083/ui";

import { dropSlackAction, resendSlackAction } from "@/app/task-actions";
import { useRunAction } from "@/components/common/feedback";

/** For officers: Slack messages that did not go out, to send again or skip. */
export default function UnsentSlack({ messages }: { messages: { id: string; kind: string }[] }) {
  const t = useTranslations("SlackUnsent");
  const run = useRunAction();
  const outdated = useAppOutdated();
  const [pending, startTransition] = useTransition();
  if (messages.length === 0) return null;

  const act = (action: typeof resendSlackAction, id: string, done: string) => startTransition(async () => { await run(() => action(id), done); });

  return (
    <Alert.Root status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t("title")}</Alert.Title>
        <Alert.Description>{t("help")}</Alert.Description>
        <Stack gap={2} mt={2}>
          {messages.map((m) => (
            <HStack key={m.id} wrap="wrap" gap={2}>
              <Text>{t(`kinds.${m.kind}`)}</Text>
              <Button size="xs" variant="outline" loading={pending} disabled={outdated} onClick={() => act(resendSlackAction, m.id, t("resent"))}>{t("resend")}</Button>
              <Button size="xs" variant="ghost" disabled={pending || outdated} onClick={() => act(dropSlackAction, m.id, t("dropped"))}>{t("drop")}</Button>
            </HStack>
          ))}
        </Stack>
      </Alert.Content>
    </Alert.Root>
  );
}
