import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import MembersAdminPanel from "@/components/admin/MembersAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import { toMemberDTO } from "@/lib/data/dto";
import { listLinks, listMembers } from "@/lib/data/records";

export default async function MembersAdminPage() {
  const gate = await pageViewer({ edit: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Members");
  const [list, links] = await Promise.all([listMembers(), listLinks()]);
  const linkedAs = new Map(links.map((l) => [l.memberId, l.accountName]));
  const accounts = Object.fromEntries(list.map((m) => [m.id, { email: m.email ?? null, linkedAs: linkedAs.get(m.id) ?? null }]));
  const members = list.map(toMemberDTO);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} />
      <MembersAdminPanel members={members} accounts={accounts} canUnlink={gate.viewer.isAdmin} />
    </Stack>
  );
}
