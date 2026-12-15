"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge, Checkbox, Field, Link, NativeSelect, Stack } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuUsers } from "react-icons/lu";

import { matchesSearch } from "@/components/common/format";
import PointStats, { outstandingPalette } from "@/components/records/PointStats";
import { pointLevel, type ReminderSettings } from "@/lib/reminders";
import type { MemberSummary } from "@/lib/summary";
import { totalsOf } from "@/lib/summary";

/**
 * Outstanding points, what a member still owes a penalty for: the number the thresholds apply to. Yellow from the
 * warning threshold, red from the alert threshold, and a plain badge below them so anyone who owes points stands out.
 */
export function OutstandingBadge({ points, settings, size }: { points: number; settings: ReminderSettings; size?: "sm" | "lg" }) {
  if (points === 0) return <>0</>;
  if (points < 0) return <Badge size={size} colorPalette="gray" variant="subtle">{points}</Badge>;
  const level = pointLevel(points, settings);
  const palette = level === "alert" ? "red" : level === "warn" ? "yellow" : "gray";
  return <Badge size={size} colorPalette={palette} variant={level === "ok" ? "subtle" : "solid"} fontWeight="bold">{points}</Badge>;
}

export default function SummaryPanel({ rows, settings }: { rows: MemberSummary[]; settings: ReminderSettings }) {
  const t = useTranslations("Overview");
  const tc = useTranslations("Common");

  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [owingOnly, setOwingOnly] = useState(false);
  const [warnedOnly, setWarnedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [sort, setSort] = useState<DataSort["by"]>({ key: "outstanding", direction: "desc" });

  const groups = useMemo(() => [...new Set(rows.map((r) => r.group).filter((g): g is string => !!g))].sort(), [rows]);

  const filtered = rows.filter((r) =>
    (showInactive || r.active)
    && matchesSearch(search, r.name, r.group, r.position)
    && (!group || r.group === group)
    && (!owingOnly || r.outstandingPoints > 0)
    && (!warnedOnly || r.outstandingPoints >= settings.warnPoints));
  const totals = totalsOf(filtered);
  const activeCount = [group, owingOnly, warnedOnly, showInactive].filter(Boolean).length;

  const columns: DataColumn<MemberSummary>[] = [
    {
      key: "name",
      header: t("columns.name"),
      priority: "primary",
      cell: (r) => <>
        <Link asChild><NextLink href={`/members/${r.id}`}>{r.name}</NextLink></Link>
        {!r.active && <Badge ms={2} size="xs">{tc("inactive")}</Badge>}
      </>,
      sortValue: (r) => r.name,
    },
    {
      key: "outstanding",
      header: t("columns.outstanding"),
      cell: (r) => <OutstandingBadge points={r.outstandingPoints} settings={settings} />,
      sortValue: (r) => r.outstandingPoints,
      numeric: true,
    },
    { key: "group", header: t("columns.group"), cell: (r) => r.group, sortValue: (r) => r.group },
    { key: "position", header: t("columns.position"), cell: (r) => r.position, sortValue: (r) => r.position, priority: "secondary" },
    { key: "violations", header: t("columns.violationPoints"), cell: (r) => r.violationPoints, sortValue: (r) => r.violationPoints, numeric: true },
    { key: "scheduled", header: t("columns.scheduled"), cell: (r) => r.scheduledPoints, sortValue: (r) => r.scheduledPoints, numeric: true },
    { key: "completed", header: t("columns.completed"), cell: (r) => r.completedPoints, sortValue: (r) => r.completedPoints, numeric: true },
  ];

  return (
    <Stack gap={5}>
      <PointStats
        palette={outstandingPalette(totals.outstandingPoints)}
        first={{
          label: t("stats.outstanding"),
          value: totals.outstandingPoints,
          help: t("stats.owing", { count: filtered.filter((r) => r.outstandingPoints > 0).length }),
        }}
        rest={[
          { label: t("stats.violationPoints"), value: totals.violationPoints, help: t("stats.violationCount", { count: totals.violationCount }) },
          { label: t("stats.scheduled"), value: totals.scheduledPoints },
          { label: t("stats.completed"), value: totals.completedPoints },
        ]}
      />

      <FilterBar
        search={{ value: search, onChange: setSearch, placeholder: t("searchPlaceholder") }}
        activeCount={activeCount}
        onClear={() => { setGroup(""); setOwingOnly(false); setWarnedOnly(false); setShowInactive(false); }}
      >
        <Stack gap={3} minW="14rem">
          <Field.Root>
            <Field.Label>{t("columns.group")}</Field.Label>
            <NativeSelect.Root size="sm">
              <NativeSelect.Field value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">{tc("all")}</option>
                {groups.map((g) => <option key={g} value={g}>{g}</option>)}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Field.Root>
          <Checkbox.Root checked={owingOnly} onCheckedChange={(e) => setOwingOnly(e.checked === true)}>
            <Checkbox.HiddenInput /><Checkbox.Control /><Checkbox.Label>{t("owingOnly")}</Checkbox.Label>
          </Checkbox.Root>
          <Checkbox.Root checked={warnedOnly} onCheckedChange={(e) => setWarnedOnly(e.checked === true)}>
            <Checkbox.HiddenInput /><Checkbox.Control /><Checkbox.Label>{t("warnedOnly", { points: settings.warnPoints })}</Checkbox.Label>
          </Checkbox.Root>
          <Checkbox.Root checked={showInactive} onCheckedChange={(e) => setShowInactive(e.checked === true)}>
            <Checkbox.HiddenInput /><Checkbox.Control /><Checkbox.Label>{t("showInactive")}</Checkbox.Label>
          </Checkbox.Root>
        </Stack>
      </FilterBar>

      <DataTable
        aria-label={t("title")}
        rows={filtered}
        columns={columns}
        getRowId={(r) => r.id}
        sort={{ by: sort, onChange: setSort }}
        emptyCell="—"
        empty={<EmptyState icon={<LuUsers />} title={rows.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
      />
    </Stack>
  );
}
