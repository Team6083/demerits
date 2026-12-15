"use client";

import { useTranslations } from "next-intl";

import { Alert, Stack, Text } from "@chakra-ui/react";

import { useDates } from "@/components/common/format";
import type { PenaltyReminder } from "@/lib/data/page-data";
import { nextThreshold, pointLevel, RECENT_DAYS, type ReminderSettings } from "@/lib/reminders";

const STATUS = { overdue: "error", today: "warning", soon: "info" } as const;

/**
 * A member's reminders: where their outstanding points (not yet covered by a penalty) stand against the
 * thresholds, penalties overdue or coming up, and records added lately. `points` is null when the page shows an
 * earlier season, where thresholds do not apply.
 */
export default function ReminderList(props: {
  points: number | null;
  settings: ReminderSettings;
  penalties: PenaltyReminder[];
  newViolations: number;
  newPenalties: number;
}) {
  const { points, settings, penalties, newViolations, newPenalties } = props;
  const t = useTranslations("Reminders");
  const dates = useDates();

  // More penalties than points owed leaves nothing outstanding.
  const owed = points === null ? null : Math.max(points, 0);
  const level = owed === null ? null : pointLevel(owed, settings);
  const next = owed === null ? null : nextThreshold(owed, settings);

  return (
    <Stack gap={2}>
      {level === "alert" && (
        <Alert.Root status="error">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("alertTitle", { points: points ?? 0 })}</Alert.Title>
            <Alert.Description>{t("alertDescription", { threshold: settings.alertPoints })}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      {level === "warn" && next && (
        <Alert.Root status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("warnTitle", { points: points ?? 0 })}</Alert.Title>
            <Alert.Description>{t("warnDescription", { threshold: settings.warnPoints, remaining: next.remaining, next: next.at })}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      {level === "ok" && next && (
        <Text textStyle="sm" color="fg.muted">{t("okLine", { points: owed ?? 0, remaining: next.remaining, next: next.at })}</Text>
      )}

      {penalties.map(({ penalty, due }) => {
        const state = due.state as keyof typeof STATUS;
        if (!(state in STATUS)) return null;
        const args = { number: penalty.number, task: penalty.task, date: dates.date(penalty.scheduledOn), days: Math.abs(due.days) };
        return (
          <Alert.Root key={penalty.id} status={STATUS[state]}>
            <Alert.Indicator />
            <Alert.Content><Alert.Description>{t(`penalty.${state}`, args)}</Alert.Description></Alert.Content>
          </Alert.Root>
        );
      })}

      {newViolations + newPenalties > 0 && (
        <Alert.Root status="info" variant="surface">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("recent", { days: RECENT_DAYS, violations: newViolations, penalties: newPenalties })}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
    </Stack>
  );
}
