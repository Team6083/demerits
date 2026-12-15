"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge, Checkbox, Field, Link, NativeSelect, SimpleGrid, Stack, Stat } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuUsers } from "react-icons/lu";

import { matchesSearch } from "@/components/common/format";
import { pointLevel, type ReminderSettings } from "@/lib/reminders";
import type { MemberSummary } from "@/lib/summary";
import { totalsOf } from "@/lib/summary";

/** Outstanding points: what still needs a penalty. Highlighted so people who owe one stand out. */
export function OutstandingBadge({ points }: { points: number }) {
  if (points === 0) return <>0</>;
  return <Badge colorPalette={points > 0 ? "red" : "gray"} variant="subtle">{points}</Badge>;
}

/** Season violation points, yellow from the warning threshold and red from the alert threshold. */
export function PointsBadge({ points, settings }: { points: number; settings: ReminderSettings }) {
  const level = pointLevel(points, settings);
  if (level === "ok") return <>{points}</>;
  return <Badge colorPalette={level === "alert" ? "red" : "yellow"} variant={level === "alert" ? "solid" : "subtle"}>{points}</Badge>;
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
    && (!warnedOnly || r.violationPoints >= settings.warnPoints));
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
    { key: "group", header: t("columns.group"), cell: (r) => r.group, sortValue: (r) => r.group },
    { key: "position", header: t("columns.position"), cell: (r) => r.position, sortValue: (r) => r.position, priority: "secondary" },
    { key: "violations", header: t("columns.violationPoints"), cell: (r) => <PointsBadge points={r.violationPoints} settings={settings} />, sortValue: (r) => r.violationPoints, numeric: true },
    { key: "scheduled", header: t("columns.scheduled"), cell: (r) => r.scheduledPoints, sortValue: (r) => r.scheduledPoints, numeric: true },
    { key: "completed", header: t("columns.completed"), cell: (r) => r.completedPoints, sortValue: (r) => r.completedPoints, numeric: true },
    {
      key: "outstanding",
      header: t("columns.outstanding"),
      cell: (r) => <OutstandingBadge points={r.outstandingPoints} />,
      sortValue: (r) => r.outstandingPoints,
      numeric: true,
    },
  ];

  return (
    <Stack gap={5}>
      <SimpleGrid columns={{ base: 2, md: 4 }} gap={4}>
        <Stat.Root borderWidth="1px" rounded="l2" p={4}>
          <Stat.Label>{t("stats.violationPoints")}</Stat.Label>
          <Stat.ValueText>{totals.violationPoints}</Stat.ValueText>
          <Stat.HelpText>{t("stats.violationCount", { count: totals.violationCount })}</Stat.HelpText>
        </Stat.Root>
        <Stat.Root borderWidth="1px" rounded="l2" p={4}>
          <Stat.Label>{t("stats.outstanding")}</Stat.Label>
          <Stat.ValueText color={totals.outstandingPoints > 0 ? "fg.error" : undefined}>{totals.outstandingPoints}</Stat.ValueText>
          <Stat.HelpText>{t("stats.owing", { count: filtered.filter((r) => r.outstandingPoints > 0).length })}</Stat.HelpText>
        </Stat.Root>
        <Stat.Root borderWidth="1px" rounded="l2" p={4}>
          <Stat.Label>{t("stats.scheduled")}</Stat.Label>
          <Stat.ValueText>{totals.scheduledPoints}</Stat.ValueText>
        </Stat.Root>
        <Stat.Root borderWidth="1px" rounded="l2" p={4}>
          <Stat.Label>{t("stats.completed")}</Stat.Label>
          <Stat.ValueText>{totals.completedPoints}</Stat.ValueText>
        </Stat.Root>
      </SimpleGrid>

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
