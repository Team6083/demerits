import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import SummaryPanel from "@/components/records/SummaryPanel";
import { loadRecords } from "@/lib/data/page-data";

export default async function OverviewPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Overview");
  const { summary } = await loadRecords();

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} />
      <SummaryPanel rows={summary} />
    </Stack>
  );
}
