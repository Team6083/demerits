import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import AccountsAdminPanel from "@/components/admin/AccountsAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import { listLinks, listMembers } from "@/lib/data/records";

export default async function AccountsAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Accounts");
  const tc = await getTranslations("Common");
  const [links, members] = await Promise.all([listLinks(), listMembers()]);
  const names = new Map(members.map((m) => [m.id, m.name]));

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} />
        <AccountsAdminPanel links={links.map((l) => ({
          id: l.id,
          version: l.version,
          accountName: l.accountName,
          memberId: l.memberId,
          memberName: names.get(l.memberId) ?? tc("unknownMember"),
          approved: l.approved,
          createdAt: l.createdAt.toISOString(),
        }))} />
      </Stack>
    </PageColumn>
  );
}
