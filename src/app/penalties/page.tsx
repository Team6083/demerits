import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import PenaltiesPanel from "@/components/records/PenaltiesPanel";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import { loadRecords } from "@/lib/data/page-data";

export default async function PenaltiesPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Penalties");
  const data = await loadRecords();

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<SeasonPicker seasons={data.seasons} selectedId={data.season?.id ?? null} />} />
      <SeasonNotice season={data.season} isCurrent={data.isCurrentSeason} />
      <PenaltiesPanel rows={data.penalties} members={data.members} tasks={data.tasks} timeZone={data.timeZone} isAdmin={viewer.isAdmin} />
    </Stack>
  );
}
