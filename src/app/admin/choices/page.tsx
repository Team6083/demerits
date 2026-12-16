import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import ChoicesAdminPanel from "@/components/admin/ChoicesAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import TeamSwitch from "@/components/records/TeamSwitch";
import { toChoiceDTO } from "@/lib/data/dto";
import { listChoices } from "@/lib/data/records";
import { getCurrentTeam } from "@/lib/data/teams";

export default async function ChoicesAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Choices");
  const { violationReasons, penaltyTasks } = await listChoices(await getCurrentTeam());

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch />} />
        <ChoicesAdminPanel reasons={violationReasons.map(toChoiceDTO)} tasks={penaltyTasks.map(toChoiceDTO)} />
      </Stack>
    </PageColumn>
  );
}
