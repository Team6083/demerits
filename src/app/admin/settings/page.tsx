import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import SettingsAdminPanel from "@/components/admin/SettingsAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import { getSettings } from "@/lib/data/records";

export default async function SettingsAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Settings");
  const { version, ...settings } = await getSettings();

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} />
        <SettingsAdminPanel settings={settings} version={version} />
      </Stack>
    </PageColumn>
  );
}
