"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState, useTransition } from "react";

import { Alert, Button, ButtonGroup, CloseButton, Dialog, Portal, Stack } from "@chakra-ui/react";
import { useAppOutdated } from "@team6083/ui";

import type { ActionResult, FieldError } from "@/lib/action-result";
import { useActionMessages } from "./feedback";

/**
 * A dialog with a form that submits through a server action. Field errors come back to the form through
 * `renderBody`; any other failure shows above the buttons. Closes on success.
 */
export default function FormDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  submitLabel: ReactNode;
  /** Gets the error message for a field (empty when it has none). */
  renderBody: (fieldError: (field: string) => string | undefined) => ReactNode;
  onSubmit: (form: FormData) => Promise<ActionResult<unknown>>;
  onDone?: () => void;
  danger?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const { open, onOpenChange, title, submitLabel, renderBody, onSubmit, onDone, danger, size = "md" } = props;
  const t = useTranslations("Common");
  const { message, fieldMessage } = useActionMessages();
  const outdated = useAppOutdated();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<FieldError[]>([]);

  const setOpen = (next: boolean) => {
    if (pending) return;
    if (!next) {
      setError(undefined);
      setFields([]);
    }
    onOpenChange(next);
  };

  const submit = (form: FormData) => startTransition(async () => {
    setError(undefined);
    setFields([]);
    const result = await onSubmit(form).catch((): ActionResult<unknown> => ({ ok: false, code: "internal_error" }));
    if (!result.ok) {
      const fieldErrors = result.fields ?? [];
      setFields(fieldErrors);
      // Field errors show beside their fields; say so above the buttons only when none of them is on the form.
      setError(fieldErrors.length > 0 ? t("checkFields") : message(result));
      return;
    }
    onOpenChange(false);
    onDone?.();
  });

  const fieldError = (field: string) => {
    const found = fields.find((f) => f.field === field);
    return found ? fieldMessage(found.code) : undefined;
  };

  return (
    <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} size={size} closeOnInteractOutside={false}>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content asChild>
            {/* onSubmit rather than a form action: React resets a form after its action, which would wipe what was
                typed when the server sends it back with errors. */}
            <form noValidate onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
              <Dialog.Header>
                <Dialog.Title>{title}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap={4}>
                  {renderBody(fieldError)}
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
                  <Button type="submit" colorPalette={danger ? "red" : undefined} loading={pending} disabled={outdated}>
                    {submitLabel}
                  </Button>
                </ButtonGroup>
              </Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" disabled={pending} />
              </Dialog.CloseTrigger>
            </form>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
