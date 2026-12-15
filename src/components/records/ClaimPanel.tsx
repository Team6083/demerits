"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Alert, Button, Card, Field, HStack, NativeSelect, Stack, Text } from "@chakra-ui/react";

import { cancelClaimAction, claimMemberAction } from "@/app/actions";
import { useActionMessages, useRunAction } from "@/components/common/feedback";
import type { MemberDTO } from "@/lib/data/dto";

/** Lets a signed-in member say which member on the list they are, or withdraw that while it waits for approval. */
export default function ClaimPanel(props: { pendingName: string | null; members: MemberDTO[] }) {
  const { pendingName, members } = props;
  const t = useTranslations("Claim");
  const tc = useTranslations("Common");
  const { message, fieldMessage } = useActionMessages();
  const run = useRunAction();
  const [memberId, setMemberId] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  if (pendingName) {
    return (
      <Card.Root variant="outline">
        <Card.Body>
          <Stack gap={4}>
            <Text>{t("pending", { name: pendingName })}</Text>
            <HStack>
              <Button size="sm" variant="outline" loading={pending}
                onClick={() => startTransition(async () => { await run(() => cancelClaimAction(), t("cancelled")); })}>
                {t("cancel")}
              </Button>
            </HStack>
          </Stack>
        </Card.Body>
      </Card.Root>
    );
  }

  const submit = () => startTransition(async () => {
    setError(undefined);
    const result = await claimMemberAction(memberId).catch(() => ({ ok: false as const, code: "internal_error" as const }));
    if (result.ok) return;
    const field = "fields" in result ? result.fields?.[0] : undefined;
    setError(field ? fieldMessage(field.code) : message(result));
  });

  // Grouped like the member list, so people find their name under their team group.
  const groups = new Map<string, MemberDTO[]>();
  for (const m of members) groups.set(m.group ?? "", [...(groups.get(m.group ?? "") ?? []), m]);

  return (
    <Card.Root variant="outline">
      <Card.Body>
        <Stack gap={4} as="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <Text>{t("intro")}</Text>
          <Field.Root required invalid={!!error}>
            <Field.Label>{t("label")}<Field.RequiredIndicator /></Field.Label>
            <NativeSelect.Root>
              <NativeSelect.Field value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                <option value="">{tc("choose")}</option>
                {[...groups.entries()].map(([group, list]) => (
                  <optgroup key={group} label={group || t("noGroup")}>
                    {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </optgroup>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
            <Field.HelperText>{t("help")}</Field.HelperText>
          </Field.Root>
          {error && (
            <Alert.Root status="error">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{error}</Alert.Description></Alert.Content>
            </Alert.Root>
          )}
          <HStack>
            <Button type="submit" size="sm" loading={pending} disabled={!memberId}>{t("submit")}</Button>
          </HStack>
        </Stack>
      </Card.Body>
    </Card.Root>
  );
}
