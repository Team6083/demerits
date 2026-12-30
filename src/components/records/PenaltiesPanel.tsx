"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge, Button, Field, HStack, Input, Link, NativeSelect, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuCircleCheck, LuListChecks, LuPencil, LuPlus, LuRotateCcw, LuTrash2 } from "react-icons/lu";

import { deletePenaltyAction, setPenaltyCompletedAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { useRunAction } from "@/components/common/feedback";
import { matchesSearch, useDates } from "@/components/common/format";
import { POINT_CATEGORIES } from "@/lib/categories";
import type { ChoiceDTO, MemberDTO, PenaltyDTO } from "@/lib/data/dto";
import { type DueInfo, workOrder } from "@/lib/reminders";
import { toLocalDate } from "@/lib/zoned-time";
import CategoryBadge from "./CategoryBadge";
import { type Owed, PenaltyDialog } from "./dialogs";

export type PenaltyStatus = "" | "scheduled" | "completed" | "overdue" | "upcoming";
type Status = PenaltyStatus;

/** A penalty's status: done, or for one still to do, whether it is overdue or coming up. */
export function DueBadge({ completed, due }: { completed: boolean; due?: DueInfo }) {
  const t = useTranslations("Penalties");
  if (completed) return <Badge colorPalette="green">{t("status.completed")}</Badge>;
  switch (due?.state) {
    case "overdue": return <Badge colorPalette="red">{t("due.overdue", { days: -due.days })}</Badge>;
    case "today": return <Badge colorPalette="orange" variant="solid">{t("due.today")}</Badge>;
    case "soon": return <Badge colorPalette="yellow">{t("due.soon", { days: due.days })}</Badge>;
    default: return <Badge colorPalette="orange">{t("status.scheduled")}</Badge>;
  }
}

export default function PenaltiesPanel(props: {
  rows: PenaltyDTO[];
  members: MemberDTO[];
  tasks: ChoiceDTO[];
  timeZone: string;
  isAdmin: boolean;
  fixedMemberId?: string;
  /** Records added lately, marked as new. */
  newIds?: string[];
  /** Where each penalty stands today, by id. */
  due?: Record<string, DueInfo>;
  initialStatus?: PenaltyStatus;
  /** What members still owe, to fill in a new penalty's points. */
  owed?: Owed;
}) {
  const { rows, members, tasks, timeZone, isAdmin, fixedMemberId, newIds = [], due = {}, initialStatus = "", owed } = props;
  const t = useTranslations("Penalties");
  const tc = useTranslations("Common");
  const tcat = useTranslations("Categories");
  const dates = useDates();
  const run = useRunAction();

  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const nameOf = (id: string | null) => (id ? memberById.get(id)?.name ?? tc("unknownMember") : null);

  const [search, setSearch] = useState("");
  const [memberId, setMemberId] = useState("");
  const [task, setTask] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState<Status>(initialStatus);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // What needs doing first, rather than newest first.
  const [sort, setSort] = useState<DataSort["by"]>({ key: "status", direction: "asc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [editing, setEditing] = useState<PenaltyDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<PenaltyDTO | null>(null);

  const tasksInUse = useMemo(() => [...new Set(rows.map((r) => r.task))].sort(), [rows]);

  const filtered = rows.filter((row) => {
    const day = toLocalDate(new Date(row.scheduledOn), timeZone);
    return matchesSearch(search, nameOf(row.memberId), nameOf(row.supervisorId), row.task, row.note, String(row.number))
      && (!memberId || row.memberId === memberId)
      && (!task || row.task === task)
      && (!category || row.category === category)
      && matchesStatus(status, row, due[row.id])
      && (!from || day >= from)
      && (!to || day <= to);
  });
  const activeCount = [memberId, task, category, status, from, to].filter(Boolean).length;

  const columns: DataColumn<PenaltyDTO>[] = [
    { key: "number", header: t("fields.number"), cell: (r) => r.number, sortValue: (r) => r.number, numeric: true, width: "5rem", priority: "secondary" },
    {
      key: "scheduledOn",
      header: t("fields.scheduledOn"),
      cell: (r) => <HStack gap={2}>{dates.date(r.scheduledOn)}{newIds.includes(r.id) && <Badge colorPalette="blue" size="xs">{tc("new")}</Badge>}</HStack>,
      sortValue: (r) => r.scheduledOn,
    },
    ...(fixedMemberId ? [] : [{
      key: "member",
      header: t("fields.member"),
      priority: "primary" as const,
      cell: (r: PenaltyDTO) => <Link asChild><NextLink href={`/members/${r.memberId}`}>{nameOf(r.memberId)}</NextLink></Link>,
      sortValue: (r: PenaltyDTO) => nameOf(r.memberId),
    }]),
    { key: "task", header: t("fields.task"), cell: (r) => (
      <HStack gap={2}>
        {r.taskId ? <Link asChild><NextLink href={`/tasks/${r.taskId}`}>{r.task}</NextLink></Link> : r.task}
        <CategoryBadge category={r.category} />
      </HStack>
    ), sortValue: (r) => r.task, priority: fixedMemberId ? "primary" : undefined },
    { key: "points", header: t("fields.points"), cell: (r) => r.points, sortValue: (r) => r.points, numeric: true },
    {
      key: "status",
      header: t("fields.status"),
      cell: (r) => <DueBadge completed={r.completed} due={due[r.id]} />,
      sortValue: (r) => workOrder(r, due[r.id]),
    },
    { key: "supervisor", header: t("fields.supervisor"), cell: (r) => nameOf(r.supervisorId), priority: "secondary" },
    { key: "note", header: tc("note"), cell: (r) => r.note, priority: "secondary" },
  ];

  return (
    <Stack gap={4}>
      <FilterBar
        search={{ value: search, onChange: (v) => { setSearch(v); setPage(1); }, placeholder: t("searchPlaceholder") }}
        activeCount={activeCount}
        onClear={() => { setMemberId(""); setTask(""); setCategory(""); setStatus(""); setFrom(""); setTo(""); setPage(1); }}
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
            <Field.Label>{t("fields.status")}</Field.Label>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field value={status} onChange={(e) => { setStatus(e.target.value as Status); setPage(1); }}>
                <option value="">{tc("all")}</option>
                <option value="scheduled">{t("status.scheduled")}</option>
                <option value="overdue">{t("status.overdue")}</option>
                <option value="upcoming">{t("status.upcoming")}</option>
                <option value="completed">{t("status.completed")}</option>
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Field.Root>
          <Field.Root>
            <Field.Label>{t("fields.task")}</Field.Label>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field value={task} onChange={(e) => { setTask(e.target.value); setPage(1); }}>
                <option value="">{tc("all")}</option>
                {tasksInUse.map((v) => <option key={v} value={v}>{v}</option>)}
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

      <Text textStyle="sm" color="fg.muted">
        {t("countLine", {
          count: filtered.length,
          scheduled: filtered.filter((r) => !r.completed).reduce((s, r) => s + r.points, 0),
          completed: filtered.filter((r) => r.completed).reduce((s, r) => s + r.points, 0),
        })}
      </Text>

      <DataTable
        aria-label={t("title")}
        rows={filtered}
        columns={columns}
        getRowId={(r) => r.id}
        sort={{ by: sort, onChange: setSort }}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize, pageSizes: [25, 50, 100] }}
        emptyCell="—"
        empty={<EmptyState icon={<LuListChecks />} title={rows.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
        // A task's penalties are changed from the task's page, which their name links to.
        rowActions={isAdmin ? (r) => (r.taskId ? [] : [
          r.completed
            ? { value: "reopen", label: t("markScheduled"), icon: <LuRotateCcw />,
                onSelect: () => void run(() => setPenaltyCompletedAction(r.id, r.version, false), t("markedScheduled")) }
            : { value: "complete", label: t("markCompleted"), icon: <LuCircleCheck />,
                onSelect: () => void run(() => setPenaltyCompletedAction(r.id, r.version, true), t("markedCompleted")) },
          { value: "edit", label: tc("edit"), icon: <LuPencil />, onSelect: () => setEditing(r) },
          { value: "delete", label: tc("delete"), icon: <LuTrash2 />, danger: true, onSelect: () => setDeleting(r) },
        ]) : undefined}
      />

      {isAdmin && editing && (
        <PenaltyDialog
          open
          onOpenChange={(open) => { if (!open) setEditing(null); }}
          penalty={editing === "new" ? undefined : editing}
          members={members}
          tasks={tasks}
          timeZone={timeZone}
          defaultMemberId={fixedMemberId}
          owed={owed}
        />
      )}
      {isAdmin && deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setDeleting(null); }}
          title={t("deleteTitle")}
          message={t("deleteMessage", { number: deleting.number, name: nameOf(deleting.memberId) ?? "", task: deleting.task })}
          confirmLabel={tc("delete")}
          onConfirm={() => deletePenaltyAction(deleting.id, deleting.version)}
        />
      )}
    </Stack>
  );
}

function matchesStatus(status: Status, row: PenaltyDTO, due: DueInfo | undefined): boolean {
  switch (status) {
    case "": return true;
    case "completed": return row.completed;
    case "scheduled": return !row.completed;
    case "overdue": return !row.completed && due?.state === "overdue";
    case "upcoming": return !row.completed && (due?.state === "today" || due?.state === "soon");
  }
}
