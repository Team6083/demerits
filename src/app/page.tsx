import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import MultiTeamNotice from "@/components/records/MultiTeamNotice";
import OverviewReminders from "@/components/records/OverviewReminders";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import SummaryPanel from "@/components/records/SummaryPanel";
import TeamSwitch from "@/components/records/TeamSwitch";
import { loadAccountLink, loadAdminReminders, loadPenaltyReminders, loadRecords } from "@/lib/data/page-data";

export default async function OverviewPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Overview");
  const [data, link, admin] = await Promise.all([
    loadRecords(),
    loadAccountLink(viewer),
    viewer.isAdmin ? loadAdminReminders() : null,
  ]);
  const myId = link.status === "linked" ? link.memberId : null;
  // On a page of several teams, the viewer may be in more than one: their status in the one that needs it most.
  const mine = myId
    ? data.summary.filter((s) => s.id === myId).sort((a, b) => b.outstandingPoints - a.outstandingPoints)[0]
    : undefined;
  const mySettings = (mine?.teamId && data.settingsByTeam[mine.teamId]) || data.settings;
  const seasonPicker = !data.multiTeam && <SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} />;
  const isMyNew = (r: { id: string; memberId: string }) => r.memberId === myId && data.newIds.includes(r.id);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch>{seasonPicker}</TeamSwitch>} />
      <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
      <MultiTeamNotice />
      <OverviewReminders
        link={link}
        inTeam={mine !== undefined}
        showUnlinked={!viewer.isAdmin}
        points={mine && data.isCurrentSeason ? mine.outstandingPoints : null}
        settings={mySettings}
        team={data.teamLabels && mine?.teamId ? { id: mine.teamId, label: data.teamLabels[mine.teamId] } : undefined}
        penalties={myId ? await loadPenaltyReminders(myId) : []}
        newViolations={data.violations.filter(isMyNew).length}
        newPenalties={data.penalties.filter(isMyNew).length}
        admin={admin}
      />
      <SummaryPanel rows={data.summary} settings={data.settings} teamLabels={data.teamLabels} settingsByTeam={data.settingsByTeam}
        schedule={viewer.isAdmin && !data.multiTeam ? { members: data.members, tasks: data.tasks, timeZone: data.timeZone } : undefined} />
    </Stack>
  );
}
