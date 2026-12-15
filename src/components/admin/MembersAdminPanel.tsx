"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Button, Link, Stack } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuPencil, LuPlus, LuTrash2, LuUsers } from "react-icons/lu";

import { deleteMemberAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { matchesSearch } from "@/components/common/format";
import { MemberDialog } from "@/components/records/dialogs";
import type { MemberDTO } from "@/lib/data/dto";

export default function MembersAdminPanel({ members }: { members: MemberDTO[] }) {
  const t = useTranslations("Members");
  const tc = useTranslations("Common");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<DataSort["by"]>(null);
  const [editing, setEditing] = useState<MemberDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<MemberDTO | null>(null);

  const rows = members.filter((m) => matchesSearch(search, m.name, m.group, m.position, m.note));

  const columns: DataColumn<MemberDTO>[] = [
    {
      key: "name",
      header: t("fields.name"),
      priority: "primary",
      cell: (m) => <Link asChild><NextLink href={`/members/${m.id}`}>{m.name}</NextLink></Link>,
      sortValue: (m) => m.name,
    },
    { key: "group", header: t("fields.group"), cell: (m) => m.group, sortValue: (m) => m.group },
    { key: "position", header: t("fields.position"), cell: (m) => m.position, sortValue: (m) => m.position },
    {
      key: "active",
      header: t("fields.status"),
      cell: (m) => (m.active ? <Badge colorPalette="green">{tc("active")}</Badge> : <Badge>{tc("inactive")}</Badge>),
      sortValue: (m) => (m.active ? 0 : 1),
    },
    { key: "note", header: tc("note"), cell: (m) => m.note, priority: "secondary" },
  ];

  return (
    <Stack gap={4}>
      <FilterBar
        search={{ value: search, onChange: setSearch, placeholder: t("searchPlaceholder") }}
        actions={<Button size="sm" onClick={() => setEditing("new")}><LuPlus />{t("add")}</Button>}
      />
      <DataTable
        aria-label={t("title")}
        rows={rows}
        columns={columns}
        getRowId={(m) => m.id}
        sort={{ by: sort, onChange: setSort }}
        emptyCell="—"
        empty={<EmptyState icon={<LuUsers />} title={members.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
        rowActions={(m) => [
          { value: "edit", label: tc("edit"), icon: <LuPencil />, onSelect: () => setEditing(m) },
          { value: "delete", label: tc("delete"), icon: <LuTrash2 />, danger: true, onSelect: () => setDeleting(m) },
        ]}
      />
      {editing && (
        <MemberDialog open onOpenChange={(open) => { if (!open) setEditing(null); }} member={editing === "new" ? undefined : editing} />
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setDeleting(null); }}
          title={t("deleteTitle")}
          message={t("deleteMessage", { name: deleting.name })}
          confirmLabel={tc("delete")}
          onConfirm={() => deleteMemberAction(deleting.id, deleting.version)}
        />
      )}
    </Stack>
  );
}
