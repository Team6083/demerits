"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { Badge, HStack, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { type DataColumn, DataTable, EmptyState } from "@team6083/ui";
import { LuHistory } from "react-icons/lu";

import { useDates } from "@/components/common/format";
import type { AuditChange, AuditDTO } from "@/lib/data/dto";

const OBJECT_TYPES = ["violation", "penalty", "member", "choice", "season", "link", "settings", "report", "task", "assignment"] as const;
const DATE_TIME_FIELDS = new Set(["occurredAt", "reviewBy", "claimsCloseAt", "dueAt"]);
const DATE_FIELDS = new Set(["scheduledOn", "startsOn", "desiredBy"]);
const MEMBER_FIELDS = new Set(["memberId", "supervisorId", "reporterMemberId"]);
const MEMBER_LIST_FIELDS = new Set(["claimedBy", "assignedTo"]);
const BOOLEAN_FIELDS = new Set(["completed", "active", "approved", "synced"]);
const ACTION_COLORS: Record<string, string> = { create: "green", update: "blue", delete: "red" };

export default function AuditPanel(props: {
  entries: AuditDTO[];
  total: number;
  page: number;
  pageSize: number;
  objectType: string;
  memberNames: Record<string, string>;
}) {
  const { entries, total, page, pageSize, objectType, memberNames } = props;
  const t = useTranslations("Audit");
  const tc = useTranslations("Common");
  const tcat = useTranslations("Categories");
  const dates = useDates();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const go = (next: { page?: number; type?: string }) => {
    const params = new URLSearchParams();
    const type = next.type ?? objectType;
    if (type) params.set("type", type);
    if ((next.page ?? 1) > 1) params.set("page", String(next.page));
    startTransition(() => router.push(params.size ? `${pathname}?${params}` : pathname));
  };

  const value = (field: string, raw: unknown): string => {
    if (raw === null || raw === undefined || raw === "") return t("empty");
    if (MEMBER_FIELDS.has(field)) return memberNames[String(raw)] ?? t("unknownMember");
    if (MEMBER_LIST_FIELDS.has(field)) return [raw].flat().map((id) => memberNames[String(id)] ?? t("unknownMember")).join(tc("listJoin"));
    if (BOOLEAN_FIELDS.has(field)) return raw ? t("yes") : t("no");
    if (DATE_TIME_FIELDS.has(field)) return dates.dateTime(String(raw));
    if (DATE_FIELDS.has(field)) return dates.date(String(raw));
    if (Array.isArray(raw)) return raw.length > 0 ? raw.join(tc("listJoin")) : t("empty");
    if (field === "kind" && t.has(`kinds.${String(raw)}`)) return t(`kinds.${String(raw)}`);
    if (field === "status" && t.has(`statuses.${String(raw)}`)) return t(`statuses.${String(raw)}`);
    if (field === "category" && tcat.has(String(raw))) return tcat(String(raw));
    return String(raw);
  };
  const label = (field: string) => (t.has(`fields.${field}`) ? t(`fields.${field}`) : field);

  const describeChange = (action: string, c: AuditChange) => {
    if (action === "create") return `${label(c.field)}：${value(c.field, c.to)}`;
    if (action === "delete") return `${label(c.field)}：${value(c.field, c.from)}`;
    return `${label(c.field)}：${value(c.field, c.from)} → ${value(c.field, c.to)}`;
  };

  const subject = (e: AuditDTO) => {
    const { number, name, gone } = e.subject;
    const type = (OBJECT_TYPES as readonly string[]).includes(e.objectType) ? e.objectType : "other";
    const text = t(`subjects.${type}`, { number: number ?? "?", name: name ?? "?", hasNumber: number === undefined ? "no" : "yes", hasName: name === undefined ? "no" : "yes" });
    return gone && e.action !== "delete" ? `${text}${t("gone")}` : text;
  };

  const actor = (a: string) => {
    if (a.startsWith("import:")) return t("importActor", { file: a.slice("import:".length) });
    return a === "sync:keycloak" ? t("syncActor") : a;
  };

  const columns: DataColumn<AuditDTO>[] = [
    { key: "at", header: t("columns.at"), cell: (e) => dates.dateTime(e.at), width: "10rem" },
    {
      key: "subject",
      header: t("columns.subject"),
      priority: "primary",
      cell: (e) => (
        <HStack gap={2} align="baseline">
          <Badge colorPalette={ACTION_COLORS[e.action] ?? "gray"} variant="subtle" flexShrink={0}>
            {t.has(`actions.${e.action}`) ? t(`actions.${e.action}`) : e.action}
          </Badge>
          <Text>{subject(e)}</Text>
        </HStack>
      ),
    },
    {
      key: "changes",
      header: t("columns.changes"),
      cell: (e) => (e.changes.length === 0 ? null : (
        <Stack gap={0} textStyle="sm">
          {e.changes.map((c) => <Text key={c.field}>{describeChange(e.action, c)}</Text>)}
        </Stack>
      )),
    },
    { key: "actor", header: t("columns.actor"), cell: (e) => actor(e.actor), priority: "secondary" },
  ];

  return (
    <Stack gap={4} opacity={pending ? 0.6 : 1}>
      <HStack justify="space-between" wrap="wrap" gap={3}>
        <NativeSelect.Root size="sm" width="auto">
          <NativeSelect.Field aria-label={t("filter")} value={objectType} onChange={(e) => go({ type: e.target.value, page: 1 })}>
            <option value="">{t("allTypes")}</option>
            {OBJECT_TYPES.map((type) => <option key={type} value={type}>{t(`types.${type}`)}</option>)}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <Text textStyle="sm" color="fg.muted">{t("count", { count: total })}</Text>
      </HStack>
      <DataTable
        aria-label={t("title")}
        rows={entries}
        columns={columns}
        getRowId={(e) => e.id}
        pagination={{ page, pageSize, count: total, onPageChange: (next) => go({ page: next }) }}
        emptyCell="—"
        empty={<EmptyState icon={<LuHistory />} title={t("emptyTitle")} />}
      />
    </Stack>
  );
}
