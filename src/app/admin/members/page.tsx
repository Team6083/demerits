import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import MembersAdminPanel from "@/components/admin/MembersAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import TeamSwitch from "@/components/records/TeamSwitch";
import { toMemberDTO } from "@/lib/data/dto";
import { listLinks, listMembers } from "@/lib/data/records";
import { getCurrentTeam, ownTeamOnly } from "@/lib/data/teams";

export default async function MembersAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Members");
  const [list, links] = await Promise.all([listMembers(ownTeamOnly(await getCurrentTeam())), listLinks()]);
  const linkedAs = new Map(links.map((l) => [l.memberId, l.accountName]));
  const accounts = Object.fromEntries(list.map((m) => [m.id, { email: m.email ?? null, linkedAs: linkedAs.get(m.id) ?? null }]));
  const members = list.map(toMemberDTO);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} end={<TeamSwitch />} />
      <MembersAdminPanel members={members} accounts={accounts} />
    </Stack>
  );
}
