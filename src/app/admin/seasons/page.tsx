import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import SeasonsAdminPanel from "@/components/admin/SeasonsAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import TeamSwitch from "@/components/records/TeamSwitch";
import { getTimeZone } from "@/lib/config";
import { toSeasonDTO } from "@/lib/data/dto";
import { listSeasons } from "@/lib/data/records";
import { getCurrentTeam } from "@/lib/data/teams";
import { currentSeason, seasonRanges } from "@/lib/seasons";

export default async function SeasonsAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Seasons");
  const ranges = seasonRanges(await listSeasons(await getCurrentTeam()));
  const current = currentSeason(ranges, new Date());

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch />} />
        <SeasonsAdminPanel seasons={ranges.map(toSeasonDTO)} currentId={current?.id ?? null} timeZone={getTimeZone()} />
      </Stack>
    </PageColumn>
  );
}
