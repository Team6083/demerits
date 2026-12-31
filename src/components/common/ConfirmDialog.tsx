"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";

import { Alert, Button, ButtonGroup, CloseButton, Dialog, Portal, Stack, Text } from "@chakra-ui/react";
import { useAppOutdated } from "@team6083/ui";

import type { ActionResult } from "@/lib/action-result";
import { useActionMessages } from "./feedback";

/** Asks before something that cannot be undone, e.g. deleting a record or confirming someone's work. */
export default function ConfirmDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  message: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => Promise<ActionResult<unknown>>;
  onDone?: () => void;
  /** False for a confirmation that takes nothing away. */
  danger?: boolean;
}) {
  const { open, onOpenChange, title, message: body, confirmLabel, onConfirm, onDone, danger = true } = props;
  const t = useTranslations("Common");
  const { message } = useActionMessages();
  const outdated = useAppOutdated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  const setOpen = (next: boolean) => {
    if (pending) return;
    if (!next) setError(undefined);
    onOpenChange(next);
  };

  const confirm = () => startTransition(async () => {
    setError(undefined);
    const result = await onConfirm().catch((): ActionResult<unknown> => ({ ok: false, code: "internal_error" }));
    if (!result.ok) {
      setError(message(result));
      return;
    }
    onOpenChange(false);
    onDone?.();
  });

  return (
    <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} role="alertdialog">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header><Dialog.Title>{title}</Dialog.Title></Dialog.Header>
            <Dialog.Body>
              <Stack gap={4}>
                <Text>{body}</Text>
                {error && (
                  <Alert.Root status="error">
                    <Alert.Indicator />
                    <Alert.Content><Alert.Description>{error}</Alert.Description></Alert.Content>
                  </Alert.Root>
                )}
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <ButtonGroup size="sm">
                <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>{t("cancel")}</Button>
                <Button colorPalette={danger ? "red" : undefined} loading={pending} disabled={outdated} onClick={confirm}>{confirmLabel}</Button>
              </ButtonGroup>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild><CloseButton size="sm" disabled={pending} /></Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
