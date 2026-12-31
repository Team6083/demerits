import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Badge, Stack } from "@chakra-ui/react";
import { MemberAvatar, PageColumn, TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import PenaltiesPanel from "@/components/records/PenaltiesPanel";
import PointStats, { outstandingPalette } from "@/components/records/PointStats";
import ReminderList from "@/components/records/ReminderList";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import ViolationsPanel from "@/components/records/ViolationsPanel";
import MemberTasks from "@/components/tasks/MemberTasks";
import { loadAccountLink, loadPenaltyReminders, loadRecords } from "@/lib/data/page-data";
import { loadMemberTaskReminders, loadMemberTasks } from "@/lib/data/task-reminders";
import { owedPoints } from "@/lib/summary";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const { id } = await params;
  if (!/^[0-9a-f]{24}$/.test(id)) notFound();

  const [data, reminders, link] = await Promise.all([loadRecords(id), loadPenaltyReminders(id), loadAccountLink(viewer)]);
  const summary = data.summary.find((s) => s.id === id);
  if (!summary) notFound();
  const isMe = link.status === "linked" && link.memberId === id;

  const [history, taskReminders] = await Promise.all([loadMemberTasks(id, data.seasonRange), isMe ? loadMemberTaskReminders(id) : null]);

  const t = await getTranslations("Member");
  const tc = await getTranslations("Common");
  const own = data.penalties.filter((p) => p.memberId === id);
  const supervised = data.penalties.filter((p) => p.supervisorId === id && p.memberId !== id);
  const isNew = (r: { id: string }) => data.newIds.includes(r.id);

  return (
    <PageColumn>
      <Stack gap={8}>
        <TitleBar
          title={summary.name}
          start={<MemberAvatar name={summary.name} />}
          after={<>
            {isMe && <Badge colorPalette="blue">{t("you")}</Badge>}
            {!summary.active && <Badge>{tc("inactive")}</Badge>}
          </>}
          description={[summary.position, summary.group].filter(Boolean).join(" · ") || undefined}
          end={<SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} />}
        />
        <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
        <ReminderList
          points={data.isCurrentSeason ? owedPoints(summary) : null}
          safetyPoints={data.isCurrentSeason ? summary.safety.outstandingPoints : 0}
          settings={data.settings}
          penalties={reminders}
          newViolations={data.violations.filter(isNew).length}
          newPenalties={own.filter(isNew).length}
          tasks={taskReminders}
        />
        <PointStats
          palette={outstandingPalette(owedPoints(summary), data.settings)}
          first={{
            label: t("outstanding"),
            value: summary.outstandingPoints,
            help: t("byCategory", { general: summary.general.outstandingPoints, safety: summary.safety.outstandingPoints }),
          }}
          rest={[
            { label: t("uncleared"), value: summary.unclearedPoints, help: t("scheduled", { points: summary.scheduledPoints }) },
            { label: t("violationPoints"), value: summary.violationPoints },
            { label: t("completed"), value: summary.completedPoints },
          ]}
        />

        <Stack gap={4}>
          <TitleBar level={2} title={t("violations")} />
          <ViolationsPanel rows={data.violations} members={data.members} reasons={data.reasons} timeZone={data.timeZone}
            isAdmin={viewer.canEdit} fixedMemberId={id} newIds={data.newIds} />
        </Stack>

        <Stack gap={4}>
          <TitleBar level={2} title={t("penalties")} />
          <PenaltiesPanel rows={own} members={data.members} tasks={data.tasks} timeZone={data.timeZone}
            isAdmin={viewer.canEdit} fixedMemberId={id} newIds={data.newIds} due={data.due} owed={data.owed} />
        </Stack>

        <MemberTasks tasks={history} />

        {supervised.length > 0 && (
          <Stack gap={4}>
            <TitleBar level={2} title={t("supervised")} />
            <PenaltiesPanel rows={supervised} members={data.members} tasks={data.tasks} timeZone={data.timeZone} isAdmin={false} due={data.due} />
          </Stack>
        )}
      </Stack>
    </PageColumn>
  );
}
