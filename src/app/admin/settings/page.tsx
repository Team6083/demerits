import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import SettingsAdminPanel from "@/components/admin/SettingsAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import TeamSwitch from "@/components/records/TeamSwitch";
import { getSettings } from "@/lib/data/records";
import { getCurrentTeam } from "@/lib/data/teams";

export default async function SettingsAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Settings");
  const { version, ...settings } = await getSettings(await getCurrentTeam());

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch />} />
        <SettingsAdminPanel settings={settings} version={version} />
      </Stack>
    </PageColumn>
  );
}
