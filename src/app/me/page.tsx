import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { StatusPage } from "@team6083/ui";
import { LuUserRoundX } from "react-icons/lu";

import { pageViewer } from "@/components/common/PageGate";
import { loadAccountLink } from "@/lib/data/page-data";

/** "My points": the viewer's own member page, or why their account is not linked to a member. */
export default async function MePage() {
  const gate = await pageViewer();
  if ("page" in gate) return gate.page;

  const link = await loadAccountLink(gate.viewer);
  if (link.status === "linked") redirect(`/members/${link.memberId}`);

  const t = await getTranslations("Reminders");
  return <StatusPage icon={<LuUserRoundX />} title={t("unlinked.title")} description={t(`unlinked.${link.reason}`, { email: link.email ?? "" })} />;
}
