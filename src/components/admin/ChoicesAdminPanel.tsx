"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Button, Card, Field, HStack, IconButton, Input, List, NativeSelect, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { TitleBar, useAppOutdated } from "@team6083/ui";
import { LuPlus, LuTrash2 } from "react-icons/lu";

import { createChoiceAction, deleteChoiceAction, setChoiceCategoryAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { useActionMessages, useRunAction } from "@/components/common/feedback";
import { POINT_CATEGORIES } from "@/lib/categories";
import type { ChoiceDTO } from "@/lib/data/dto";
import type { ChoiceKind } from "@/lib/validation";

function ChoiceList({ kind, title, description, choices }: { kind: ChoiceKind; title: string; description: string; choices: ChoiceDTO[] }) {
  const t = useTranslations("Choices");
  const tc = useTranslations("Common");
  const tcat = useTranslations("Categories");
  const run = useRunAction();
  const { message, fieldMessage } = useActionMessages();
  const outdated = useAppOutdated();
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [deleting, setDeleting] = useState<ChoiceDTO | null>(null);

  const add = () => startTransition(async () => {
    setError(undefined);
    const result = await createChoiceAction({ kind, label });
    if (!result.ok) {
      const field = result.fields?.find((f) => f.field === "label");
      setError(field ? fieldMessage(field.code) : message(result));
      return;
    }
    setLabel("");
  });

  return (
    <Card.Root>
      <Card.Body>
        <Stack gap={4}>
          <TitleBar level={2} size="md" title={title} description={description} />
          {choices.length === 0
            ? <Text color="fg.muted">{t("empty")}</Text>
            : (
              <List.Root variant="plain" gap={1}>
                {choices.map((c) => (
                  <List.Item key={c.id} justifyContent="space-between" alignItems="center" borderBottomWidth="1px" py={1}>
                    <Text flex="1">{c.label}</Text>
                    {kind === "violation_reason" && (
                      <NativeSelect.Root size="xs" width="auto" me={2} disabled={outdated}>
                        <NativeSelect.Field aria-label={t("categoryOf", { label: c.label })} value={c.category}
                          onChange={(e) => void run(() => setChoiceCategoryAction(c.id, e.target.value), t("categorySaved"))}>
                          {POINT_CATEGORIES.map((value) => <option key={value} value={value}>{tcat(value)}</option>)}
                        </NativeSelect.Field>
                        <NativeSelect.Indicator />
                      </NativeSelect.Root>
                    )}
                    <IconButton size="xs" variant="ghost" colorPalette="red" aria-label={tc("delete")} onClick={() => setDeleting(c)}>
                      <LuTrash2 />
                    </IconButton>
                  </List.Item>
                ))}
              </List.Root>
            )}
          <form onSubmit={(e) => { e.preventDefault(); add(); }}>
            <Field.Root invalid={!!error}>
              <HStack w="full">
                <Input size="sm" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("newPlaceholder")} maxLength={100} />
                <Button size="sm" type="submit" loading={pending} disabled={outdated || label === ""}><LuPlus />{tc("add")}</Button>
              </HStack>
              <Field.ErrorText>{error}</Field.ErrorText>
            </Field.Root>
          </form>
        </Stack>
      </Card.Body>
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setDeleting(null); }}
          title={t("deleteTitle")}
          message={t("deleteMessage", { label: deleting.label })}
          confirmLabel={tc("delete")}
          onConfirm={() => deleteChoiceAction(deleting.id)}
        />
      )}
    </Card.Root>
  );
}

export default function ChoicesAdminPanel({ reasons, tasks }: { reasons: ChoiceDTO[]; tasks: ChoiceDTO[] }) {
  const t = useTranslations("Choices");
  return (
    <SimpleGrid columns={{ base: 1, md: 2 }} gap={6}>
      <ChoiceList kind="violation_reason" title={t("reasonsTitle")} description={t("reasonsDescription")} choices={reasons} />
      <ChoiceList kind="penalty_task" title={t("tasksTitle")} description={t("tasksDescription")} choices={tasks} />
    </SimpleGrid>
  );
}
