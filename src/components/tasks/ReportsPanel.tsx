"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Button, Card, HStack, Link, Stack, Text } from "@chakra-ui/react";
import { EmptyState, TitleBar } from "@team6083/ui";
import { LuExternalLink, LuMegaphone, LuPlus } from "react-icons/lu";

import { declineReportAction, withdrawReportAction } from "@/app/task-actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { useDates } from "@/components/common/format";
import type { ReportDTO } from "@/lib/data/dto";
import type { ReportStatus, TaskRules } from "@/lib/tasks";
import { toLocalDate } from "@/lib/zoned-time";
import { PublishDialog, ReasonDialog, ReportDialog } from "./dialogs";
import { useNow, useTimeLeft } from "./time";

const COLORS: Record<ReportStatus, string> = { pending: "orange", accepted: "green", declined: "red", withdrawn: "gray" };

export type ReviewData = { pending: ReportDTO[]; handled: ReportDTO[]; rules: TaskRules; timeZone: string };

export function NewReportButton() {
  const t = useTranslations("Reports");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><LuPlus />{t("add")}</Button>
      {open && <ReportDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** The viewer's own reports and, for officers, the ones to review above them. */
export default function ReportsPanel({ mine, review, now }: { mine: ReportDTO[]; review?: ReviewData; now: string }) {
  const t = useTranslations("Reports");
  const [withdrawing, setWithdrawing] = useState<ReportDTO | null>(null);
  const [declining, setDeclining] = useState<ReportDTO | null>(null);
  const [publishing, setPublishing] = useState<ReportDTO | null>(null);

  return (
    <Stack gap={8}>
      {review && (
        <Stack gap={4}>
          <TitleBar level={2} title={t("review")} after={review.pending.length > 0 && <Badge colorPalette="orange">{review.pending.length}</Badge>} />
          {review.pending.length === 0 && <Text color="fg.muted">{t("reviewEmpty")}</Text>}
          {review.pending.map((r) => (
            <ReportCard key={r.id} report={r} now={now} forOfficer actions={<>
              <Button size="sm" onClick={() => setPublishing(r)}>{t("publish")}</Button>
              <Button size="sm" variant="outline" onClick={() => setDeclining(r)}>{t("decline")}</Button>
            </>} />
          ))}
        </Stack>
      )}

      <Stack gap={4}>
        <TitleBar level={2} title={t("mine")} />
        {mine.length === 0 && <EmptyState icon={<LuMegaphone />} title={t("mineEmpty")} />}
        {mine.map((r) => (
          <ReportCard key={r.id} report={r} now={now}
            actions={r.status === "pending" && <Button size="sm" variant="outline" onClick={() => setWithdrawing(r)}>{t("withdraw")}</Button>} />
        ))}
      </Stack>

      {review && review.handled.length > 0 && (
        <Stack gap={4}>
          <TitleBar level={2} title={t("handled")} description={t("handledDescription", { count: review.handled.length })} />
          {review.handled.map((r) => (
            <ReportCard key={r.id} report={r} now={now} forOfficer
              actions={r.status === "accepted" && <Button size="sm" variant="outline" onClick={() => setPublishing(r)}>{t("publishAnother")}</Button>} />
          ))}
        </Stack>
      )}

      {withdrawing && (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setWithdrawing(null); }} title={t("withdrawTitle")}
          message={t("withdrawMessage", { title: withdrawing.title })} confirmLabel={t("withdraw")}
          onConfirm={() => withdrawReportAction(withdrawing.id, withdrawing.version)} />
      )}
      {declining && (
        <ReasonDialog onClose={() => setDeclining(null)} title={t("declineTitle", { title: declining.title })} submitLabel={t("decline")}
          label={t("reason")} helper={t("reasonHelp")} onSubmit={(input) => declineReportAction(declining.id, declining.version, input)} />
      )}
      {review && publishing && (
        <PublishDialog onClose={() => setPublishing(null)} rules={review.rules} timeZone={review.timeZone}
          source={{ report: { id: publishing.id, version: publishing.version } }}
          draft={{
            title: publishing.title,
            description: publishing.description,
            dueAt: `${toLocalDate(new Date(publishing.desiredBy), review.timeZone)}T23:59`,
          }} />
      )}
    </Stack>
  );
}

function ReportCard({ report: r, now: serverNow, forOfficer, actions }: { report: ReportDTO; now: string; forOfficer?: boolean; actions?: React.ReactNode }) {
  const t = useTranslations("Reports");
  const dates = useDates();
  const now = useNow(serverNow);
  const left = useTimeLeft()(r.reviewBy, now);
  const date = dates.date(r.desiredBy);
  const time = dates.dateTime(r.reviewBy);

  return (
    <Card.Root size="sm">
      <Card.Body gap={2}>
        <TitleBar level={3} title={r.title} after={<Badge colorPalette={COLORS[r.status]}>{t(`status.${r.status}`)}</Badge>}
          description={forOfficer ? t("metaWithName", { number: r.number, name: r.reporterName, date }) : t("meta", { number: r.number, date })} />
        {r.description && <Text whiteSpace="pre-line" overflowWrap="anywhere">{r.description}</Text>}
        {r.photoUrl && <Link href={r.photoUrl} target="_blank" rel="noopener noreferrer" alignSelf="flex-start">{t("photo")}<LuExternalLink /></Link>}
        {r.declineReason && <Text whiteSpace="pre-line" overflowWrap="anywhere">{t("declineReason", { reason: r.declineReason })}</Text>}
        {r.tasks.length > 0 && (
          <HStack wrap="wrap" gapX={3} gapY={1}>
            <Text color="fg.muted">{t("publishedAs")}</Text>
            {r.tasks.map((task) => <Link asChild key={task.id}><NextLink href={`/tasks/${task.id}`}>#{task.number} {task.title}</NextLink></Link>)}
          </HStack>
        )}
        {r.status === "pending" && (
          <Text textStyle="sm" color={left ? "fg.muted" : "fg.error"}>{left ? t("reviewBy", { time, left }) : t("reviewLate", { time })}</Text>
        )}
        {actions && <HStack mt={1}>{actions}</HStack>}
      </Card.Body>
    </Card.Root>
  );
}
