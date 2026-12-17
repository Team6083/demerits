"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Button, Link, Stack, Text } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuPencil, LuPlus, LuTrash2, LuUnlink, LuUsers } from "react-icons/lu";

import { deleteMemberAction, unlinkMemberAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { matchesSearch } from "@/components/common/format";
import { MemberDialog } from "@/components/records/dialogs";
import type { MemberDTO } from "@/lib/data/dto";

/** A member's sign-in email and the account linked to it, if any. Admin-only, so kept out of MemberDTO. */
export type MemberAccount = { email: string | null; linkedAs: string | null };

/** `canUnlink`: admins only; officers manage members but not their sign-in accounts. */
export default function MembersAdminPanel({ members, accounts, canUnlink }: { members: MemberDTO[]; accounts: Record<string, MemberAccount>; canUnlink: boolean }) {
  const t = useTranslations("Members");
  const tc = useTranslations("Common");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<DataSort["by"]>(null);
  const [editing, setEditing] = useState<MemberDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<MemberDTO | null>(null);
  const [unlinking, setUnlinking] = useState<MemberDTO | null>(null);
  const account = (m: MemberDTO): MemberAccount => accounts[m.id] ?? { email: null, linkedAs: null };

  const rows = members.filter((m) => matchesSearch(search, m.name, m.group, m.position, m.note, account(m).email, ...m.teams));

  const columns: DataColumn<MemberDTO>[] = [
    {
      key: "name",
      header: t("fields.name"),
      priority: "primary",
      cell: (m) => <Link asChild><NextLink href={`/members/${m.id}`}>{m.name}</NextLink></Link>,
      sortValue: (m) => m.name,
    },
    { key: "teams", header: t("fields.teams"), cell: (m) => m.teams.join(tc("listJoin")) || null, sortValue: (m) => m.teams.join(",") },
    { key: "group", header: t("fields.group"), cell: (m) => m.group, sortValue: (m) => m.group },
    { key: "position", header: t("fields.position"), cell: (m) => m.position, sortValue: (m) => m.position },
    {
      key: "active",
      header: t("fields.status"),
      cell: (m) => <>
        {m.active ? <Badge colorPalette="green">{tc("active")}</Badge> : <Badge>{tc("inactive")}</Badge>}
        {m.synced && <Badge ms={1} colorPalette="blue" variant="outline" title={t("syncedHelp")}>{t("synced")}</Badge>}
      </>,
      sortValue: (m) => (m.active ? 0 : 1),
    },
    {
      key: "account",
      header: t("fields.account"),
      cell: (m) => {
        const { email, linkedAs } = account(m);
        if (!email && !linkedAs) return null;
        return (
          <Stack gap={0.5} align="flex-start">
            {email && <Text textStyle="sm">{email}</Text>}
            {linkedAs
              ? <Badge colorPalette="green" size="sm">{t("linked", { name: linkedAs })}</Badge>
              : <Badge size="sm">{t("notSignedIn")}</Badge>}
          </Stack>
        );
      },
      sortValue: (m) => account(m).email,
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
          ...(canUnlink && account(m).linkedAs ? [{ value: "unlink", label: t("unlink"), icon: <LuUnlink />, onSelect: () => setUnlinking(m) }] : []),
          { value: "delete", label: tc("delete"), icon: <LuTrash2 />, danger: true, onSelect: () => setDeleting(m) },
        ]}
      />
      {editing && (
        <MemberDialog open onOpenChange={(open) => { if (!open) setEditing(null); }} member={editing === "new" ? undefined : editing}
          email={editing === "new" ? null : account(editing).email} />
      )}
      {unlinking && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setUnlinking(null); }}
          title={t("unlinkTitle")}
          message={t("unlinkMessage", { name: unlinking.name, account: account(unlinking).linkedAs ?? "" })}
          confirmLabel={t("unlink")}
          onConfirm={() => unlinkMemberAction(unlinking.id)}
        />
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
