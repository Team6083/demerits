import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { PageColumn, TitleBar } from "@team6083/ui";

import { pageViewer } from "@/components/common/PageGate";
import ClaimPanel from "@/components/records/ClaimPanel";
import { toMemberDTO } from "@/lib/data/dto";
import { loadAccountLink } from "@/lib/data/page-data";
import { listLinks, listMembers } from "@/lib/data/records";

/** "My points": the viewer's own member page once their account is linked; until then, how to link it. */
export default async function MePage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const link = await loadAccountLink(gate.viewer);
  if (link.status === "approved") redirect(`/members/${link.memberId}`);

  const t = await getTranslations("Claim");
  const [members, links] = await Promise.all([listMembers(), listLinks()]);
  const taken = new Set(links.filter((l) => l.approved).map((l) => l.memberId));

  return (
    <PageColumn>
      <Stack gap={6}>
        <TitleBar title={t("title")} description={t("description")} />
        <ClaimPanel
          pendingName={link.status === "pending" ? link.memberName : null}
          members={members.filter((m) => m.active && !taken.has(m.id)).map(toMemberDTO)}
        />
      </Stack>
    </PageColumn>
  );
}
