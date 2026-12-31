"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { toaster } from "@team6083/ui";

import { createReportAction, publishTaskAction, updateTaskTextAction } from "@/app/task-actions";
import { formText, NoteField, SelectField, TextField } from "@/components/common/fields";
import { useDates } from "@/components/common/format";
import FormDialog from "@/components/common/FormDialog";
import type { ActionResult } from "@/lib/action-result";
import type { TaskDTO } from "@/lib/data/dto";
import type { TaskSource } from "@/lib/data/tasks";
import { claimsCloseAt, type TaskRules } from "@/lib/tasks";
import { parseLocalDateTime } from "@/lib/zoned-time";

const succeeded = (description: string) => toaster.create({ type: "success", description });

/** What the publish form starts from: a report, or a task to copy. */
export type TaskDraft = Partial<Pick<TaskDTO, "title" | "description" | "standard" | "points" | "slots">> & {
  /** "YYYY-MM-DDTHH:mm" in the team's time zone. */
  dueAt?: string;
};

export function PublishDialog(props: {
  onClose: () => void;
  rules: TaskRules;
  timeZone: string;
  draft?: TaskDraft;
  /** The report it comes from, or the task it repeats. */
  source?: TaskSource;
}) {
  const { onClose, rules, timeZone, draft = {}, source } = props;
  const t = useTranslations("Tasks");
  const dates = useDates();
  const router = useRouter();

  const windowHelp = (dueAt: string) => {
    const due = parseLocalDateTime(dueAt, timeZone);
    return due ? t("claimWindow", { time: dates.dateTime(claimsCloseAt(new Date(), due, rules).toISOString()) }) : t("claimWindowHelp");
  };
  const [claimHelp, setClaimHelp] = useState(() => windowHelp(draft.dueAt ?? ""));

  const submit = async (form: FormData) => {
    const result = await publishTaskAction({
      title: formText(form, "title"),
      description: formText(form, "description"),
      standard: formText(form, "standard"),
      points: formText(form, "points"),
      slots: formText(form, "slots"),
      dueAt: formText(form, "dueAt"),
    }, source);
    if (result.ok) {
      succeeded(t("published"));
      // From a report, stay: it may be split into more tasks.
      if (!source?.report) router.push(`/tasks/${result.data.id}`);
    }
    return result;
  };

  const points = Array.from({ length: rules.maxTaskPoints }, (_, i) => i + 1);

  return (
    <FormDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("publishTitle")}
      submitLabel={t("publish")}
      onSubmit={submit}
      renderBody={(fieldError) => (
        <Stack gap={4}>
          <TextField name="title" required label={t("fields.title")} error={fieldError("title")} defaultValue={draft.title} maxLength={100} />
          <NoteField name="description" label={t("fields.description")} error={fieldError("description")} defaultValue={draft.description} />
          <NoteField name="standard" required label={t("fields.standard")} error={fieldError("standard")} defaultValue={draft.standard} helper={t("standardHelp")} />
          <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
            <SelectField name="points" required label={t("fields.points")}
              error={fieldError("points") && t("pointsError", { max: rules.maxTaskPoints })}
              defaultValue={String(Math.min(draft.points ?? 1, rules.maxTaskPoints))}
              options={points.map((n) => ({ value: String(n), label: t("pointsValue", { points: n, minutes: n * rules.minutesPerPoint }) }))} />
            <TextField name="slots" type="number" inputMode="numeric" required label={t("fields.slots")}
              error={fieldError("slots") && t("slotsError")} defaultValue={String(draft.slots ?? 1)} />
          </SimpleGrid>
          <TextField name="dueAt" type="datetime-local" required label={t("fields.dueAt")} error={fieldError("dueAt")} defaultValue={draft.dueAt}
            helper={claimHelp} onChange={(value) => setClaimHelp(windowHelp(value))} />
          <Text textStyle="sm" color="fg.muted">{t("fixedHelp")}</Text>
        </Stack>
      )}
    />
  );
}

export function TaskTextDialog({ task, onClose }: { task: TaskDTO; onClose: () => void }) {
  const t = useTranslations("Tasks");
  const tc = useTranslations("Common");
  return (
    <FormDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("editTitle")}
      submitLabel={tc("save")}
      onSubmit={(form) => updateTaskTextAction(task.id, task.version, { description: formText(form, "description"), standard: formText(form, "standard") })}
      onDone={() => succeeded(t("edited"))}
      renderBody={(fieldError) => (
        <Stack gap={4}>
          <NoteField name="description" label={t("fields.description")} error={fieldError("description")} defaultValue={task.description} />
          <NoteField name="standard" required label={t("fields.standard")} error={fieldError("standard")} defaultValue={task.standard} helper={t("standardHelp")} />
          <Text textStyle="sm" color="fg.muted">{t("fixedHelp")}</Text>
        </Stack>
      )}
    />
  );
}

export function ReportDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("Reports");
  return (
    <FormDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("addTitle")}
      submitLabel={t("submit")}
      onSubmit={(form) => createReportAction({
        title: formText(form, "title"),
        description: formText(form, "description"),
        photoUrl: formText(form, "photoUrl"),
        desiredBy: formText(form, "desiredBy"),
      })}
      onDone={() => succeeded(t("added"))}
      renderBody={(fieldError) => (
        <Stack gap={4}>
          <TextField name="title" required label={t("fields.title")} error={fieldError("title")} maxLength={100} helper={t("titleHelp")} />
          <NoteField name="description" label={t("fields.description")} error={fieldError("description")} />
          <TextField name="photoUrl" inputMode="url" label={t("fields.photoUrl")} error={fieldError("photoUrl")} maxLength={500} helper={t("photoHelp")} />
          <TextField name="desiredBy" type="date" required label={t("fields.desiredBy")} error={fieldError("desiredBy")} />
        </Stack>
      )}
    />
  );
}

/** Asks for the reason of something that needs one: declining a report, cancelling a task. */
export function ReasonDialog(props: {
  onClose: () => void;
  title: string;
  submitLabel: string;
  label: string;
  helper: string;
  done?: string;
  onSubmit: (input: { reason?: string }) => Promise<ActionResult<unknown>>;
}) {
  return (
    <FormDialog
      open
      danger
      onOpenChange={(open) => { if (!open) props.onClose(); }}
      title={props.title}
      submitLabel={props.submitLabel}
      onSubmit={(form) => props.onSubmit({ reason: formText(form, "reason") })}
      onDone={() => { if (props.done) succeeded(props.done); }}
      renderBody={(fieldError) => <NoteField name="reason" required label={props.label} error={fieldError("reason")} helper={props.helper} />}
    />
  );
}
