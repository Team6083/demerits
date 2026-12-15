"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, HStack, Stack } from "@chakra-ui/react";
import { FactList } from "@team6083/ui";
import { LuPencil } from "react-icons/lu";

import { updateSettingsAction } from "@/app/actions";
import { formText, TextField } from "@/components/common/fields";
import FormDialog from "@/components/common/FormDialog";
import type { ReminderSettings } from "@/lib/reminders";

export default function SettingsAdminPanel({ settings, version }: { settings: ReminderSettings; version: number }) {
  const t = useTranslations("Settings");
  const tc = useTranslations("Common");
  const [editing, setEditing] = useState(false);

  const submit = (form: FormData) => updateSettingsAction(version, {
    warnPoints: formText(form, "warnPoints"),
    alertPoints: formText(form, "alertPoints"),
    dueSoonDays: formText(form, "dueSoonDays"),
  });

  return (
    <Stack gap={4}>
      <FactList items={[
        { label: t("fields.warnPoints"), value: t("pointsValue", { points: settings.warnPoints }) },
        { label: t("fields.alertPoints"), value: t("pointsValue", { points: settings.alertPoints }) },
        { label: t("fields.dueSoonDays"), value: t("daysValue", { days: settings.dueSoonDays }) },
      ]} />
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
            </Stack>
          )}
        />
      )}
    </Stack>
  );
}
