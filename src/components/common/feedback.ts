"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { toaster } from "@team6083/ui";

import type { ActionFailure, ActionResult } from "@/lib/action-result";

/** Turns an action's failure into one translated sentence, and a field's error code into a translated hint. */
export function useActionMessages() {
  const t = useTranslations("Errors");

  const message = useCallback((failure: ActionFailure) => {
    if (failure.code === "blocked_by_dependency" && failure.blockers) {
      const list = failure.blockers.map((b) => t(`blockers.${b.objectType}`, { count: b.count })).join(t("listSeparator"));
      return t("blocked_by_dependency", { list });
    }
    return t.has(`codes.${failure.code}`) ? t(`codes.${failure.code}`) : t("codes.internal_error");
  }, [t]);

  const fieldMessage = useCallback((code: string) => (t.has(`fields.${code}`) ? t(`fields.${code}`) : t("fields.invalid")), [t]);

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
