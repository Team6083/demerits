"use client";

import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Badge, Box, Button, Checkbox, Field, HStack, Link, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { type DataColumn, type DataSort, DataTable, EmptyState, FilterBar } from "@team6083/ui";
import { LuCalendarPlus, LuUsers } from "react-icons/lu";

import { matchesSearch } from "@/components/common/format";
import PointStats, { outstandingPalette } from "@/components/records/PointStats";
import type { ChoiceDTO, MemberDTO } from "@/lib/data/dto";
import { pointLevel, type ReminderSettings } from "@/lib/reminders";
import type { MemberSummary } from "@/lib/summary";
import { totalsOf } from "@/lib/summary";
import { type Owed, PenaltyDialog } from "./dialogs";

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

/** What an admin needs to schedule a penalty from the overview. */
export type ScheduleData = { members: MemberDTO[]; tasks: ChoiceDTO[]; timeZone: string; owed?: Owed };

/**
 * Every member's points. Members who owe nothing are folded away below the list until asked for (unless nobody owes
 * anything or a search is typed). Admins get a button on each member who owes points that opens a new penalty for
 * them, filled in with what they owe. On a phone, each member is a compact two-line row instead of a card.
 */
export default function SummaryPanel({ rows, settings, schedule }: { rows: MemberSummary[]; settings: ReminderSettings; schedule?: ScheduleData }) {
  const t = useTranslations("Overview");
  const tc = useTranslations("Common");

  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [team, setTeam] = useState("");
  const [warnedOnly, setWarnedOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState<DataSort["by"]>({ key: "outstanding", direction: "desc" });
  const [scheduling, setScheduling] = useState<MemberSummary | null>(null);

  const groups = useMemo(() => [...new Set(rows.map((r) => r.group).filter((g): g is string => !!g))].sort(), [rows]);
  const teams = useMemo(() => [...new Set(rows.flatMap((r) => r.teams))].sort(), [rows]);

  const filtered = rows.filter((r) =>
    (showInactive || r.active)
    && matchesSearch(search, r.name, r.group, r.position, ...r.teams)
    && (!group || r.group === group)
    && (!team || r.teams.includes(team))
    && (!warnedOnly || r.outstandingPoints >= settings.warnPoints));
  const totals = totalsOf(filtered);
  const activeCount = [group, team, warnedOnly, showInactive].filter(Boolean).length;

  const owing = filtered.filter((r) => r.outstandingPoints > 0);
  const canFold = owing.length > 0 && owing.length < filtered.length && !search.trim();
  const folded = canFold && !showAll;
  const shown = folded ? owing : filtered;

  const scheduleButton = (r: MemberSummary) => schedule && r.outstandingPoints > 0 && (
    <Button size="xs" variant="outline" onClick={() => setScheduling(r)}><LuCalendarPlus />{t("schedule")}</Button>
  );

  // Safety points need the safety course rather than a task, so whoever schedules sees how many are among them.
  const safetyBadge = (r: MemberSummary) => r.safety.outstandingPoints > 0
    && <Badge size="xs" colorPalette="purple">{t("safetyPoints", { points: r.safety.outstandingPoints })}</Badge>;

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
      cell: (r) => <HStack gap={2} justify="flex-end">{safetyBadge(r)}<OutstandingBadge points={r.outstandingPoints} settings={settings} /></HStack>,
      sortValue: (r) => r.outstandingPoints,
      numeric: true,
    },
    { key: "uncleared", header: t("columns.uncleared"), cell: (r) => r.unclearedPoints, sortValue: (r) => r.unclearedPoints, numeric: true },
    // Teams, group and position are not shown: they do not change the points. The filter and search still use them.
    { key: "violations", header: t("columns.violationPoints"), cell: (r) => r.violationPoints, sortValue: (r) => r.violationPoints, numeric: true },
    { key: "scheduled", header: t("columns.scheduled"), cell: (r) => r.scheduledPoints, sortValue: (r) => r.scheduledPoints, numeric: true },
    { key: "completed", header: t("columns.completed"), cell: (r) => r.completedPoints, sortValue: (r) => r.completedPoints, numeric: true },
    ...(schedule ? [{ key: "schedule", header: "", cell: (r: MemberSummary) => scheduleButton(r) || null, width: "8rem" }] : []),
  ];

  // The phone list sorts like the table: by the same column's sortValue, empty values last.
  const sortColumn = columns.find((c) => c.key === sort?.key && c.sortValue);
  const phoneRows = !sort || !sortColumn ? shown : [...shown].sort((a, b) => {
    const x = sortColumn.sortValue!(a), y = sortColumn.sortValue!(b);
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    const order = typeof x === "string" ? x.localeCompare(String(y), "zh-Hant") : Number(x) - Number(y);
    return sort.direction === "asc" ? order : -order;
  });
  const phoneSorts = [
    { value: "outstanding:desc", label: t("phoneSort.outstanding") },
    { value: "violations:desc", label: t("phoneSort.violations") },
    { value: "name:asc", label: t("phoneSort.name") },
  ];

  return (
    <Stack gap={5}>
      <PointStats
        palette={outstandingPalette(totals.outstandingPoints)}
        first={{
          label: t("stats.outstanding"),
          value: totals.outstandingPoints,
          help: t("stats.owing", { count: owing.length }),
        }}
        rest={[
          { label: t("stats.uncleared"), value: totals.unclearedPoints, help: t("stats.scheduled", { points: totals.scheduledPoints }) },
          { label: t("stats.violationPoints"), value: totals.violationPoints, help: t("stats.violationCount", { count: totals.violationCount }) },
          { label: t("stats.completed"), value: totals.completedPoints },
        ]}
      />

      <FilterBar
        search={{ value: search, onChange: setSearch, placeholder: t("searchPlaceholder") }}
        activeCount={activeCount}
        onClear={() => { setGroup(""); setTeam(""); setWarnedOnly(false); setShowInactive(false); }}
      >
        <Stack gap={3} minW="14rem">
          {teams.length > 0 && (
            <Field.Root>
              <Field.Label>{t("columns.teams")}</Field.Label>
              <NativeSelect.Root size="sm">
                <NativeSelect.Field value={team} onChange={(e) => setTeam(e.target.value)}>
                  <option value="">{tc("all")}</option>
                  {teams.map((name) => <option key={name} value={name}>{name}</option>)}
                </NativeSelect.Field>
                <NativeSelect.Indicator />
              </NativeSelect.Root>
            </Field.Root>
          )}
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
          <Checkbox.Root checked={warnedOnly} onCheckedChange={(e) => setWarnedOnly(e.checked === true)}>
            <Checkbox.HiddenInput /><Checkbox.Control /><Checkbox.Label>{t("warnedOnly", { points: settings.warnPoints })}</Checkbox.Label>
          </Checkbox.Root>
          <Checkbox.Root checked={showInactive} onCheckedChange={(e) => setShowInactive(e.checked === true)}>
            <Checkbox.HiddenInput /><Checkbox.Control /><Checkbox.Label>{t("showInactive")}</Checkbox.Label>
          </Checkbox.Root>
        </Stack>
      </FilterBar>

      <Box hideBelow="md">
        <DataTable
          aria-label={t("title")}
          rows={shown}
          columns={columns}
          getRowId={(r) => r.id}
          sort={{ by: sort, onChange: setSort }}
          emptyCell="—"
          empty={<EmptyState icon={<LuUsers />} title={rows.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
        />
      </Box>

      <Stack hideFrom="md" gap={2}>
        <NativeSelect.Root size="sm">
          <NativeSelect.Field aria-label={t("phoneSort.label")} value={sort ? `${sort.key}:${sort.direction}` : "outstanding:desc"}
            onChange={(e) => { const [key, direction] = e.target.value.split(":"); setSort({ key, direction: direction as "asc" | "desc" }); }}>
            {phoneSorts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        {phoneRows.length === 0 && <EmptyState icon={<LuUsers />} title={rows.length === 0 ? t("emptyTitle") : tc("noMatches")} />}
        {phoneRows.map((r) => (
          <Box key={r.id} borderWidth="1px" rounded="l2" px={3} py={2.5}>
            <HStack justify="space-between" gap={2}>
              <HStack gap={2} minW={0}>
                <Link asChild fontWeight="medium"><NextLink href={`/members/${r.id}`}>{r.name}</NextLink></Link>
                {!r.active && <Badge size="xs">{tc("inactive")}</Badge>}
              </HStack>
              <HStack gap={2} flexShrink={0}>
                {scheduleButton(r)}
                {safetyBadge(r)}
                <OutstandingBadge points={r.outstandingPoints} settings={settings} size="lg" />
              </HStack>
            </HStack>
            <Text textStyle="xs" color="fg.muted" mt={1}>
              {t("phoneLine", { uncleared: r.unclearedPoints, violations: r.violationPoints, scheduled: r.scheduledPoints, completed: r.completedPoints })}
            </Text>
          </Box>
        ))}
      </Stack>

      {canFold && (
        <Button variant="ghost" size="sm" alignSelf="center" onClick={() => setShowAll(!showAll)}>
          {folded ? t("showOthers", { count: filtered.length - owing.length }) : t("showOwingOnly")}
        </Button>
      )}

      {scheduling && schedule && (
        <PenaltyDialog open onOpenChange={(open) => { if (!open) setScheduling(null); }}
          members={schedule.members} tasks={schedule.tasks} timeZone={schedule.timeZone}
          defaultMemberId={scheduling.id} owed={schedule.owed} />
      )}
    </Stack>
  );
}
