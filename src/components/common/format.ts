"use client";

import { useTimeZone } from "next-intl";

import { toLocalDate, toLocalDateTime } from "@/lib/zoned-time";

/**
 * Dates in the team's time zone (next-intl's timeZone comes from the server's TZ), as YYYY/MM/DD [HH:mm]. Built from
 * numbers rather than Intl's locale formats, which differ between Node's and the browser's ICU and break hydration.
 */
export function useDates() {
  const timeZone = useTimeZone() ?? "UTC";
  return {
    date: (iso: string) => toLocalDate(new Date(iso), timeZone).replaceAll("-", "/"),
    dateTime: (iso: string) => toLocalDateTime(new Date(iso), timeZone).replace("T", " ").replaceAll("-", "/"),
  };
}

/** Case-insensitive match of a search box against several texts. */
export function matchesSearch(query: string, ...texts: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return texts.some((text) => text?.toLowerCase().includes(q));
}
