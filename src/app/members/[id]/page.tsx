import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Alert, Badge, Stack } from "@chakra-ui/react";
import { MemberAvatar, PageColumn, TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import PenaltiesPanel from "@/components/records/PenaltiesPanel";
import PointStats, { outstandingPalette } from "@/components/records/PointStats";
import ReminderList from "@/components/records/ReminderList";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import TeamSwitch from "@/components/records/TeamSwitch";
import ViolationsPanel from "@/components/records/ViolationsPanel";
import { loadAccountLink, loadMemberTeam, loadPenaltyReminders, loadRecords } from "@/lib/data/page-data";

/**
 * A member's records in one of their teams (?team=, else one the app is showing). Admins change them here only when
 * it is the team the app is showing.
 */
export default async function MemberPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ team?: string }> }) {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const { id } = await props.params;
  if (!/^[0-9a-f]{24}$/.test(id)) notFound();
  const memberTeam = await loadMemberTeam(id, (await props.searchParams).team);
  if (!memberTeam) notFound();
  const { team, editable } = memberTeam;
  const canEdit = viewer.isAdmin && editable;

  const [data, reminders, link] = await Promise.all([loadRecords(id, team), loadPenaltyReminders(id, team), loadAccountLink(viewer)]);
  const summary = data.summary.find((s) => s.id === id);
  if (!summary) notFound();
  const isMe = link.status === "linked" && link.memberId === id;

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
          description={[memberTeam.label, summary.position, summary.group].filter(Boolean).join(" · ")}
          end={<TeamSwitch><SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} /></TeamSwitch>}
        />
        <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
        {viewer.isAdmin && !editable && (
          <Alert.Root status="info">
            <Alert.Indicator />
            <Alert.Content><Alert.Description>{t("otherTeam", { team: memberTeam.label })}</Alert.Description></Alert.Content>
          </Alert.Root>
        )}
        <ReminderList
          points={data.isCurrentSeason ? summary.outstandingPoints : null}
          settings={data.settings}
          penalties={reminders}
          newViolations={data.violations.filter(isNew).length}
          newPenalties={own.filter(isNew).length}
        />
        <PointStats
          palette={outstandingPalette(summary.outstandingPoints, data.settings)}
          first={{ label: t("outstanding"), value: summary.outstandingPoints }}
          rest={[
            { label: t("violationPoints"), value: summary.violationPoints },
            { label: t("scheduled"), value: summary.scheduledPoints },
            { label: t("completed"), value: summary.completedPoints },
          ]}
        />

        <Stack gap={4}>
          <TitleBar level={2} title={t("violations")} />
          <ViolationsPanel rows={data.violations} members={data.members} reasons={data.reasons} timeZone={data.timeZone}
            isAdmin={canEdit} fixedMemberId={id} newIds={data.newIds} />
        </Stack>

        <Stack gap={4}>
          <TitleBar level={2} title={t("penalties")} />
          <PenaltiesPanel rows={own} members={data.members} tasks={data.tasks} timeZone={data.timeZone}
            isAdmin={canEdit} fixedMemberId={id} newIds={data.newIds} due={data.due} />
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
