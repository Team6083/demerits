import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import MultiTeamNotice from "@/components/records/MultiTeamNotice";
import PenaltiesPanel, { type PenaltyStatus } from "@/components/records/PenaltiesPanel";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import TeamSwitch from "@/components/records/TeamSwitch";
import { loadRecords } from "@/lib/data/page-data";

const STATUSES: readonly PenaltyStatus[] = ["scheduled", "completed", "overdue", "upcoming"];

export default async function PenaltiesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Penalties");
  const data = await loadRecords();
  // Links from the reminders open the list already filtered (?status=overdue).
  const requested = (await searchParams).status as PenaltyStatus;
  const initialStatus = STATUSES.includes(requested) ? requested : "";

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch>{!data.multiTeam && <SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} />}</TeamSwitch>} />
      <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
      <MultiTeamNotice />
      <PenaltiesPanel rows={data.penalties} members={data.members} tasks={data.tasks} timeZone={data.timeZone} isAdmin={viewer.isAdmin && !data.multiTeam}
        teamLabels={data.teamLabels} newIds={data.newIds} due={data.due} initialStatus={initialStatus} />
    </Stack>
  );
}
