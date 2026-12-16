import { getTranslations } from "next-intl/server";

import { Stack } from "@chakra-ui/react";
import { TitleBar } from "@team6083/ui";

import AuditPanel from "@/components/admin/AuditPanel";
import { pageViewer } from "@/components/common/PageGate";
import { toAuditDTOs } from "@/lib/data/audit-view";
import { listAllMemberNames, listAudit, OBJECT_TYPES, type ObjectType } from "@/lib/data/records";

const PAGE_SIZE = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string; type?: string }> }) {
  const gate = await pageViewer({ admin: true });
  if ("page" in gate) return gate.page;

  const params = await searchParams;
  const objectType = (OBJECT_TYPES as readonly string[]).includes(params.type ?? "") ? (params.type as ObjectType) : undefined;
  const requested = Number(params.page);
  const page = Number.isInteger(requested) && requested > 0 ? requested : 1;

  const t = await getTranslations("Audit");
  const [{ entries, total }, members] = await Promise.all([
    listAudit({ page, pageSize: PAGE_SIZE, objectType }),
    listAllMemberNames(),
  ]);

  return (
    <Stack gap={6}>
      <TitleBar title={t("title")} description={t("description")} />
      <AuditPanel
        entries={await toAuditDTOs(entries)}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        objectType={objectType ?? ""}
        memberNames={Object.fromEntries(members.map((m) => [m.id, m.name]))}
      />
    </Stack>
  );
}
