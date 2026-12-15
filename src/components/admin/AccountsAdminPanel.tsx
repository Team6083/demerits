"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Link } from "@chakra-ui/react";
import { type DataColumn, DataTable, EmptyState } from "@team6083/ui";
import { LuCheck, LuLink, LuUnlink, LuX } from "react-icons/lu";

import { approveLinkAction, deleteLinkAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { useRunAction } from "@/components/common/feedback";
import { useDates } from "@/components/common/format";

export type LinkRow = { id: string; version: number; accountName: string; memberId: string; memberName: string; approved: boolean; createdAt: string };

export default function AccountsAdminPanel({ links }: { links: LinkRow[] }) {
  const t = useTranslations("Accounts");
  const dates = useDates();
  const run = useRunAction();
  const [removing, setRemoving] = useState<LinkRow | null>(null);

  const columns: DataColumn<LinkRow>[] = [
    { key: "account", header: t("columns.account"), cell: (l) => l.accountName, priority: "primary" },
    { key: "member", header: t("columns.member"), cell: (l) => <Link asChild><NextLink href={`/members/${l.memberId}`}>{l.memberName}</NextLink></Link> },
    {
      key: "status",
      header: t("columns.status"),
      cell: (l) => (l.approved ? <Badge colorPalette="green">{t("approved")}</Badge> : <Badge colorPalette="orange">{t("pending")}</Badge>),
    },
    { key: "createdAt", header: t("columns.createdAt"), cell: (l) => dates.dateTime(l.createdAt), priority: "secondary" },
  ];

  return (
    <>
      <DataTable
        aria-label={t("title")}
        rows={links}
        columns={columns}
        getRowId={(l) => l.id}
        emptyCell="—"
        empty={<EmptyState icon={<LuLink />} title={t("emptyTitle")} description={t("emptyDescription")} />}
        rowActions={(l) => l.approved
          ? [{ value: "unlink", label: t("unlink"), icon: <LuUnlink />, danger: true, onSelect: () => setRemoving(l) }]
          : [
              { value: "approve", label: t("approve"), icon: <LuCheck />,
                onSelect: () => void run(() => approveLinkAction(l.id, l.version), t("approvedToast", { name: l.memberName })) },
              { value: "reject", label: t("reject"), icon: <LuX />, danger: true, onSelect: () => setRemoving(l) },
            ]}
      />
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setRemoving(null); }}
          title={removing.approved ? t("unlinkTitle") : t("rejectTitle")}
          message={t(removing.approved ? "unlinkMessage" : "rejectMessage", { account: removing.accountName, name: removing.memberName })}
          confirmLabel={removing.approved ? t("unlink") : t("reject")}
          onConfirm={() => deleteLinkAction(removing.id, removing.version)}
        />
      )}
    </>
  );
}
