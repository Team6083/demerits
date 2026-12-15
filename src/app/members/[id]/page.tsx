import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Badge, Stack } from "@chakra-ui/react";
import { FactList, MemberAvatar, PageColumn, TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import PenaltiesPanel from "@/components/records/PenaltiesPanel";
import ReminderList from "@/components/records/ReminderList";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import { OutstandingBadge, PointsBadge } from "@/components/records/SummaryPanel";
import ViolationsPanel from "@/components/records/ViolationsPanel";
import { loadAccountLink, loadPenaltyReminders, loadRecords } from "@/lib/data/page-data";

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const { id } = await params;
  if (!/^[0-9a-f]{24}$/.test(id)) notFound();

  const [data, reminders, link] = await Promise.all([loadRecords(id), loadPenaltyReminders(id), loadAccountLink(viewer)]);
  const summary = data.summary.find((s) => s.id === id);
  if (!summary) notFound();
  const isMe = link.status === "approved" && link.memberId === id;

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
          points={data.isCurrentSeason ? summary.violationPoints : null}
          settings={data.settings}
          penalties={reminders}
          newViolations={data.violations.filter(isNew).length}
          newPenalties={own.filter(isNew).length}
        />
        <FactList items={[
          { label: t("violationPoints"), value: <PointsBadge points={summary.violationPoints} settings={data.settings} /> },
          { label: t("scheduled"), value: summary.scheduledPoints },
          { label: t("completed"), value: summary.completedPoints },
          { label: t("outstanding"), value: <OutstandingBadge points={summary.outstandingPoints} /> },
        ]} />

        <Stack gap={4}>
          <TitleBar level={2} title={t("violations")} />
          <ViolationsPanel rows={data.violations} members={data.members} reasons={data.reasons} timeZone={data.timeZone}
            isAdmin={viewer.isAdmin} fixedMemberId={id} newIds={data.newIds} />
        </Stack>

        <Stack gap={4}>
          <TitleBar level={2} title={t("penalties")} />
          <PenaltiesPanel rows={own} members={data.members} tasks={data.tasks} timeZone={data.timeZone}
            isAdmin={viewer.isAdmin} fixedMemberId={id} newIds={data.newIds} due={data.due} />
        </Stack>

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
