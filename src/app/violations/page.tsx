import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import ViolationsPanel from "@/components/records/ViolationsPanel";
import { loadRecords } from "@/lib/data/page-data";

export default async function ViolationsPage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;
  const { viewer } = gate;

  const t = await getTranslations("Violations");
  const data = await loadRecords();

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} />
      <ViolationsPanel rows={data.violations} members={data.members} reasons={data.reasons} timeZone={data.timeZone} isAdmin={viewer.isAdmin} />
    </Stack>
  );
}
