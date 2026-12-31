import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import OverviewReminders from "@/components/records/OverviewReminders";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import SummaryPanel from "@/components/records/SummaryPanel";
import { loadAccountLink, loadAdminReminders, loadPenaltyReminders, loadRecords } from "@/lib/data/page-data";
import { loadMemberTaskReminders, loadOfficerTaskReminders } from "@/lib/data/task-reminders";
import { owedPoints } from "@/lib/summary";

export default async function OverviewPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Overview");
  const [data, link, admin] = await Promise.all([
    loadRecords(),
    loadAccountLink(viewer),
    viewer.canEdit ? loadAdminReminders() : null,
  ]);
  const myId = link.status === "linked" ? link.memberId : null;
  const [tasks, officer] = await Promise.all([
    myId ? loadMemberTaskReminders(myId) : null,
    viewer.canEdit ? loadOfficerTaskReminders(myId) : null,
  ]);
  const mine = myId ? data.summary.find((s) => s.id === myId) : undefined;
  const isMyNew = (r: { id: string; memberId: string }) => r.memberId === myId && data.newIds.includes(r.id);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} />} />
      <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
      <OverviewReminders
        link={link}
        showUnlinked={!viewer.canEdit}
        points={mine && data.isCurrentSeason ? owedPoints(mine) : null}
        safetyPoints={mine && data.isCurrentSeason ? mine.safety.outstandingPoints : 0}
        settings={data.settings}
        penalties={myId ? await loadPenaltyReminders(myId) : []}
        newViolations={data.violations.filter(isMyNew).length}
        newPenalties={data.penalties.filter(isMyNew).length}
        tasks={tasks}
        admin={admin}
        officer={officer}
      />
      <SummaryPanel rows={data.summary} settings={data.settings}
        schedule={viewer.canEdit ? { members: data.members, tasks: data.tasks, timeZone: data.timeZone, owed: data.owed } : undefined} />
    </Stack>
  );
}
