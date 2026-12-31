"use client";

import { useTranslations } from "next-intl";
import { useCallback, useSyncExternalStore } from "react";

import { timeLeft } from "@/lib/tasks";

const REFRESH = 10_000;

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, REFRESH);
  return () => clearInterval(id);
}

/**
 * The current time, moving on by itself. Rendering on the server and the first render in the browser use the server's
 * time, so they agree. Only for showing: the server decides by its own clock whether something is still allowed.
 */
export function useNow(serverNow: string): Date {
  return new Date(useSyncExternalStore(
    subscribe,
    // To the second: a snapshot must not change while React compares two of them.
    () => Math.floor(Date.now() / 1000) * 1000,
    () => new Date(serverNow).getTime(),
  ));
}

/** Says how long is left until an instant ("1 day 3 hours"), or null once it has passed. */
export function useTimeLeft() {
  const t = useTranslations("Tasks.left");
  return useCallback((until: string, now: Date): string | null => {
    const left = timeLeft(until, now);
    return left && t(left.days > 0 ? "days" : left.hours > 0 ? "hours" : "minutes", left);
  }, [t]);
}
