"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { toaster } from "@team6083/ui";

import type { ActionFailure, ActionResult } from "@/lib/action-result";

/** Turns an action's failure into one translated sentence, and a field's error code into a translated hint. */
export function useActionMessages() {
  const t = useTranslations("Errors");

  const fieldMessage = useCallback((code: string) => (t.has(`fields.${code}`) ? t(`fields.${code}`) : t("fields.invalid")), [t]);

  const message = useCallback((failure: ActionFailure) => {
    // Without a form to show field errors on, the field's own hint says more than "some values are wrong".
    const field = failure.code === "invalid_request" ? failure.fields?.[0] : undefined;
    if (field && t.has(`fields.${field.code}`)) return fieldMessage(field.code);
    if (failure.code === "blocked_by_dependency" && failure.blockers) {
      const list = failure.blockers.map((b) => t(`blockers.${b.objectType}`, { count: b.count })).join(t("listSeparator"));
      return t("blocked_by_dependency", { list });
    }
    if (failure.code === "claim_refused" && failure.reason) return t(`claim.${failure.reason}`);
    return t.has(`codes.${failure.code}`) ? t(`codes.${failure.code}`) : t("codes.internal_error");
  }, [t, fieldMessage]);

  return { message, fieldMessage };
}

/** Runs an action and shows a toast when it fails. Returns whether it succeeded. */
export function useRunAction() {
  const { message } = useActionMessages();
  return useCallback(async <T,>(run: () => Promise<ActionResult<T>>, success?: string) => {
    const result = await run().catch((): ActionResult<T> => ({ ok: false, code: "internal_error" }));
    if (!result.ok) {
      toaster.create({ type: "error", description: message(result) });
      return false;
    }
    if (success) toaster.create({ type: "success", description: success });
    return true;
  }, [message]);
}
