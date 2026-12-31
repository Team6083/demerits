"use client";

import { useTranslations } from "next-intl";

import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { toaster } from "@team6083/ui";

import { cancelAssignmentAction, confirmWorkAction, markMissedAction, returnWorkAction, submitWorkAction, undoMissedAction } from "@/app/task-actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { formText, NoteField, TextField } from "@/components/common/fields";
import FormDialog from "@/components/common/FormDialog";
import type { AssignmentRow } from "@/lib/data/task-data";
import { ReasonDialog } from "./dialogs";

export type Decision = "confirm" | "return" | "missed" | "cancel" | "undo";

/** What an officer can decide about one person's part. Their own part takes another officer. */
export function ResultActions({ assignment: a, mine, now, onPick }: {
  assignment: AssignmentRow;
  mine: boolean;
  now: Date;
  onPick: (decision: Decision) => void;
}) {
  const t = useTranslations("Tasks.result");
  if (a.status === "missed" && !mine) return <HStack><Button size="sm" variant="outline" onClick={() => onPick("undo")}>{t("undo")}</Button></HStack>;
  if (a.status !== "active" && a.status !== "submitted") return null;
  // Work handed in on time is not missed, also when it is checked after the due time.
  const canMiss = now > new Date(a.dueAt) && (a.status === "active" || a.late);
  if (mine) return <Text textStyle="sm" color="fg.muted">{t("own")}</Text>;
  return (
    <HStack wrap="wrap">
      {a.status === "submitted" && <Button size="sm" onClick={() => onPick("confirm")}>{t("confirm")}</Button>}
      {a.status === "submitted" && <Button size="sm" variant="outline" onClick={() => onPick("return")}>{t("return")}</Button>}
      {canMiss && <Button size="sm" variant="outline" colorPalette="red" onClick={() => onPick("missed")}>{t("missed")}</Button>}
      <Button size="sm" variant="ghost" onClick={() => onPick("cancel")}>{t("cancel")}</Button>
    </HStack>
  );
}

export function ResultDialog({ decision, assignment: a, republishedAs, now, onClose, onMissed }: {
  decision: Decision;
  assignment: AssignmentRow;
  /** Numbers of the tasks that repeat this one. */
  republishedAs: number[];
  now: Date;
  onClose: () => void;
  /** After marking someone's part missed, in place of closing: the task goes out again. */
  onMissed: () => void;
}) {
  const t = useTranslations("Tasks.result");
  const tasks = useTranslations("Tasks");
  const { name, points } = a;
  const close = (open: boolean) => { if (!open) onClose(); };
  const succeeded = (description: string) => () => { toaster.create({ type: "success", description }); };

  switch (decision) {
    case "confirm":
      return (
        <ConfirmDialog open danger={false} onOpenChange={close} title={t("confirmTitle", { name })} message={t("confirmMessage", { points })}
          confirmLabel={t("confirm")} onConfirm={() => confirmWorkAction(a.id, a.version)} onDone={succeeded(t("confirmed"))} />
      );
    case "missed":
      return (
        <ConfirmDialog open onOpenChange={close} title={t("missedTitle", { name })}
          message={t("missedMessage", { points, nth: a.missed?.nth ?? 1, added: a.missed?.points ?? 0 })}
          confirmLabel={t("missed")} onConfirm={() => markMissedAction(a.id, a.version)} onDone={onMissed} />
      );
    case "undo":
      return (
        <ConfirmDialog open danger={false} onOpenChange={close} title={t("undoTitle", { name })}
          message={t("undoMessage") + (republishedAs.length > 0 ? t("undoRepublished", { numbers: republishedAs.join(tasks("nameJoin")) }) : "")}
          confirmLabel={t("undo")} onConfirm={() => undoMissedAction(a.id, a.version)} onDone={succeeded(t("undone"))} />
      );
    case "cancel":
      return (
        <ReasonDialog onClose={onClose} title={t("cancelTitle", { name })} submitLabel={t("cancel")} label={tasks("reason")} helper={t("cancelHelp")}
          done={t("cancelled")} onSubmit={(input) => cancelAssignmentAction(a.id, a.version, input)} />
      );
    case "return": {
      const overdue = now > new Date(a.dueAt);
      return (
        <FormDialog
          open
          onOpenChange={close}
          title={t("returnTitle", { name })}
          submitLabel={t("return")}
          onSubmit={(form) => returnWorkAction(a.id, a.version, { reason: formText(form, "reason"), dueAt: formText(form, "dueAt") })}
          onDone={succeeded(t("returned"))}
          renderBody={(fieldError) => (
            <Stack gap={4}>
              <NoteField name="reason" required label={tasks("reason")} error={fieldError("reason")} helper={t("returnHelp")} />
              <TextField name="dueAt" type="datetime-local" required={overdue} label={t("newDueAt")} error={fieldError("dueAt")}
                helper={t(overdue ? "newDueAtNeeded" : "newDueAtHelp")} />
            </Stack>
          )}
        />
      );
    }
  }
}

/** Hands in one's own work. */
export function SubmitWorkDialog({ assignment: a, late, onClose }: { assignment: AssignmentRow; late: boolean; onClose: () => void }) {
  const t = useTranslations("Tasks.submitWork");
  return (
    <FormDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={t("title")}
      submitLabel={t("submit")}
      onSubmit={(form) => submitWorkAction(a.id, a.version, { evidenceUrl: formText(form, "evidenceUrl") })}
      onDone={() => { toaster.create({ type: "success", description: t("done") }); }}
      renderBody={(fieldError) => (
        <Stack gap={4}>
          <TextField name="evidenceUrl" inputMode="url" required label={t("evidenceUrl")} error={fieldError("evidenceUrl")} maxLength={500}
            defaultValue={a.evidenceUrl} helper={t("help")} />
          {late && <Text textStyle="sm" color="fg.warning">{t("late")}</Text>}
        </Stack>
      )}
    />
  );
}
