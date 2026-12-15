import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import SeasonNotice from "@/components/records/SeasonNotice";
import SeasonPicker from "@/components/records/SeasonPicker";
import SummaryPanel from "@/components/records/SummaryPanel";
import { loadRecords } from "@/lib/data/page-data";

export default async function OverviewPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Overview");
  const { summary, seasons, season, isCurrentSeason } = await loadRecords();

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<SeasonPicker seasons={seasons} selectedId={season?.id ?? null} />} />
      <SeasonNotice season={season} isCurrent={isCurrentSeason} />
      <SummaryPanel rows={summary} />
    </Stack>
  );
}
