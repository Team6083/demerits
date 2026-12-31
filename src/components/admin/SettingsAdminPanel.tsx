"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, HStack, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { FactList, TitleBar } from "@team6083/ui";
import { LuPencil } from "react-icons/lu";

import { updateSettingsAction } from "@/app/actions";
import { formText, TextField } from "@/components/common/fields";
import FormDialog from "@/components/common/FormDialog";
import type { TaskRules } from "@/lib/tasks";
import { type SettingsInput, TASK_RULE_RANGES } from "@/lib/validation";

const TASK_RULES = Object.keys(TASK_RULE_RANGES) as (keyof TaskRules)[];

export default function SettingsAdminPanel({ settings, version }: { settings: SettingsInput; version: number }) {
  const t = useTranslations("Settings");
  const tc = useTranslations("Common");
  const [editing, setEditing] = useState(false);

  const submit = (form: FormData) => updateSettingsAction(version, {
    warnPoints: formText(form, "warnPoints"),
    alertPoints: formText(form, "alertPoints"),
    dueSoonDays: formText(form, "dueSoonDays"),
    ...Object.fromEntries(TASK_RULES.map((rule) => [rule, formText(form, rule)])),
  });

  return (
    <Stack gap={4}>
      <TitleBar level={2} title={t("reminders")} />
      <FactList items={[
        { label: t("fields.warnPoints"), value: t("pointsValue", { points: settings.warnPoints }) },
        { label: t("fields.alertPoints"), value: t("pointsValue", { points: settings.alertPoints }) },
        { label: t("fields.dueSoonDays"), value: t("daysValue", { days: settings.dueSoonDays }) },
      ]} />
      <TitleBar level={2} title={t("tasks")} description={t("tasksDescription")} mt={4} />
      <FactList minChildWidth="16rem" items={TASK_RULES.map((rule) => ({ label: t(`fields.${rule}`), value: t(`values.${rule}`, { value: settings[rule] }) }))} />
      <HStack>
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}><LuPencil />{tc("edit")}</Button>
      </HStack>
      {editing && (
        <FormDialog
          open
          onOpenChange={setEditing}
          title={t("editTitle")}
          submitLabel={tc("save")}
          onSubmit={submit}
          renderBody={(fieldError) => (
            <Stack gap={4}>
              <TextField name="warnPoints" type="number" inputMode="numeric" required label={t("fields.warnPoints")}
                defaultValue={String(settings.warnPoints)} error={fieldError("warnPoints")} helper={t("warnHelp")} />
              <TextField name="alertPoints" type="number" inputMode="numeric" required label={t("fields.alertPoints")}
                defaultValue={String(settings.alertPoints)} helper={t("alertHelp")}
                error={fieldError("alertPoints") && t("alertError")} />
              <TextField name="dueSoonDays" type="number" inputMode="numeric" required label={t("fields.dueSoonDays")}
                defaultValue={String(settings.dueSoonDays)} helper={t("dueSoonHelp")}
                error={fieldError("dueSoonDays") && t("dueSoonError")} />
              <Text fontWeight="semibold" mt={2}>{t("tasks")}</Text>
              <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4} alignItems="end">
                {TASK_RULES.map((rule) => (
                  <TextField key={rule} name={rule} type="number" inputMode="numeric" required label={t(`fields.${rule}`)}
                    defaultValue={String(settings[rule])}
                    error={fieldError(rule) && t("rangeError", { min: TASK_RULE_RANGES[rule][0], max: TASK_RULE_RANGES[rule][1] })} />
                ))}
              </SimpleGrid>
            </Stack>
          )}
        />
      )}
    </Stack>
  );
}
