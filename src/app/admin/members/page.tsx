import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import MembersAdminPanel from "@/components/admin/MembersAdminPanel";
import { pageViewer } from "@/components/common/PageGate";
import { toMemberDTO } from "@/lib/data/dto";
import { listMembers } from "@/lib/data/records";

export default async function MembersAdminPage() {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const t = await getTranslations("Members");
  const members = (await listMembers()).map(toMemberDTO);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} />
      <MembersAdminPanel members={members} />
    </Stack>
  );
}
