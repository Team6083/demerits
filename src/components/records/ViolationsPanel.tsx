"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge, Button, Field, HStack, Input, Link, NativeSelect, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuGavel, LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";

import { deleteViolationAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { matchesSearch, useDates } from "@/components/common/format";
import { POINT_CATEGORIES } from "@/lib/categories";
import type { ChoiceDTO, MemberDTO, ViolationDTO } from "@/lib/data/dto";
import { toLocalDate } from "@/lib/zoned-time";
import CategoryBadge from "./CategoryBadge";
import { ViolationDialog } from "./dialogs";

export default function ViolationsPanel(props: {
  rows: ViolationDTO[];
  members: MemberDTO[];
  reasons: ChoiceDTO[];
  timeZone: string;
  isAdmin: boolean;
  /** On a member's page: only their records, no member column or filter. */
  fixedMemberId?: string;
  /** Records added lately, marked as new. */
  newIds?: string[];
}) {
  const { rows, members, reasons, timeZone, isAdmin, fixedMemberId, newIds = [] } = props;
  const t = useTranslations("Violations");
  const tc = useTranslations("Common");
  const tcat = useTranslations("Categories");
  const dates = useDates();

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const nameOf = (id: string) => memberById.get(id)?.name ?? tc("unknownMember");

  const [search, setSearch] = useState("");
  const [memberId, setMemberId] = useState("");
  const [reason, setReason] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<DataSort["by"]>({ key: "occurredAt", direction: "desc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [editing, setEditing] = useState<ViolationDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<ViolationDTO | null>(null);

  const reasonsInUse = useMemo(() => [...new Set(rows.map((r) => r.reason))].sort(), [rows]);

  const filtered = rows.filter((row) => {
    const day = toLocalDate(new Date(row.occurredAt), timeZone);
    return matchesSearch(search, nameOf(row.memberId), row.reason, row.note, String(row.number))
      && (!memberId || row.memberId === memberId)
      && (!reason || row.reason === reason)
      && (!category || row.category === category)
      && (!from || day >= from)
      && (!to || day <= to);
  });
  const activeCount = [memberId, reason, category, from, to].filter(Boolean).length;
  const points = filtered.reduce((sum, row) => sum + row.points, 0);

  const columns: DataColumn<ViolationDTO>[] = [
    { key: "number", header: t("fields.number"), cell: (r) => r.number, sortValue: (r) => r.number, numeric: true, width: "5rem", priority: "secondary" },
    {
      key: "occurredAt",
      header: t("fields.occurredAt"),
      cell: (r) => <HStack gap={2}>{dates.dateTime(r.occurredAt)}{newIds.includes(r.id) && <Badge colorPalette="blue" size="xs">{tc("new")}</Badge>}</HStack>,
      sortValue: (r) => r.occurredAt,
    },
    ...(fixedMemberId ? [] : [{
      key: "member",
      header: t("fields.member"),
      priority: "primary" as const,
      cell: (r: ViolationDTO) => <Link asChild><NextLink href={`/members/${r.memberId}`}>{nameOf(r.memberId)}</NextLink></Link>,
      sortValue: (r: ViolationDTO) => nameOf(r.memberId),
    }]),
    { key: "reason", header: t("fields.reason"), cell: (r) => <HStack gap={2}>{r.taskId ? <Link asChild><NextLink href={`/tasks/${r.taskId}`}>{t("missedTask", { title: r.reason })}</NextLink></Link> : r.reason}<CategoryBadge category={r.category} /></HStack>, sortValue: (r) => r.reason, priority: fixedMemberId ? "primary" : undefined },
    { key: "points", header: t("fields.points"), cell: (r) => r.points, sortValue: (r) => r.points, numeric: true },
    { key: "note", header: tc("note"), cell: (r) => r.note, priority: "secondary" },
  ];

  return (
    <Stack gap={4}>
      <FilterBar
        search={{ value: search, onChange: (v) => { setSearch(v); setPage(1); }, placeholder: t("searchPlaceholder") }}
        activeCount={activeCount}
        onClear={() => { setMemberId(""); setReason(""); setCategory(""); setFrom(""); setTo(""); setPage(1); }}
        actions={isAdmin && <Button size="sm" onClick={() => setEditing("new")}><LuPlus />{t("add")}</Button>}
      >
        <Stack gap={3} minW="16rem">
          {!fixedMemberId && (
            <Field.Root>
              <Field.Label>{t("fields.member")}</Field.Label>
              <NativeSelect.Root size="sm">
                <NativeSelect.Field value={memberId} onChange={(e) => { setMemberId(e.target.value); setPage(1); }}>
                  <option value="">{tc("all")}</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </NativeSelect.Field>
                <NativeSelect.Indicator />
              </NativeSelect.Root>
            </Field.Root>
          )}
          <Field.Root>
            <Field.Label>{t("fields.reason")}</Field.Label>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }}>
                <option value="">{tc("all")}</option>
                {reasonsInUse.map((r) => <option key={r} value={r}>{r}</option>)}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Field.Root>
          <Field.Root>
            <Field.Label>{t("fields.category")}</Field.Label>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
                <option value="">{tc("all")}</option>
                {POINT_CATEGORIES.map((c) => <option key={c} value={c}>{tcat(c)}</option>)}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Field.Root>
          <SimpleGrid columns={2} gap={2}>
            <Field.Root>
              <Field.Label>{tc("from")}</Field.Label>
              <Input size="sm" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
            </Field.Root>
            <Field.Root>
              <Field.Label>{tc("to")}</Field.Label>
              <Input size="sm" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
            </Field.Root>
          </SimpleGrid>
        </Stack>
      </FilterBar>

      <Text textStyle="sm" color="fg.muted">{t("countLine", { count: filtered.length, points })}</Text>

      <DataTable
        aria-label={t("title")}
        rows={filtered}
        columns={columns}
        getRowId={(r) => r.id}
        sort={{ by: sort, onChange: setSort }}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize, pageSizes: [25, 50, 100] }}
        emptyCell="—"
        empty={<EmptyState icon={<LuGavel />} title={rows.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
        rowActions={isAdmin ? (r) => [
          { value: "edit", label: tc("edit"), icon: <LuPencil />, onSelect: () => setEditing(r) },
          { value: "delete", label: tc("delete"), icon: <LuTrash2 />, danger: true, onSelect: () => setDeleting(r) },
        ] : undefined}
      />

      {isAdmin && editing && (
        <ViolationDialog
          open
          onOpenChange={(open) => { if (!open) setEditing(null); }}
          violation={editing === "new" ? undefined : editing}
          members={members}
          reasons={reasons}
          timeZone={timeZone}
          defaultMemberId={fixedMemberId}
        />
      )}
      {isAdmin && deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setDeleting(null); }}
          title={t("deleteTitle")}
          message={t("deleteMessage", { number: deleting.number, name: nameOf(deleting.memberId), reason: deleting.reason })}
          confirmLabel={tc("delete")}
          onConfirm={() => deleteViolationAction(deleting.id, deleting.version)}
        />
      )}
    </Stack>
  );
}
