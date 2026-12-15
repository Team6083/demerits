"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Badge, Button, HStack, SimpleGrid, Stack } from "@chakra-ui/react";
import { type DataColumn, DataTable, EmptyState } from "@team6083/ui";
import { LuCalendarRange, LuPencil, LuPlus, LuTrash2 } from "react-icons/lu";

import { createSeasonAction, deleteSeasonAction, updateSeasonAction } from "@/app/actions";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import { formText, TextField } from "@/components/common/fields";
import { useDates } from "@/components/common/format";
import FormDialog from "@/components/common/FormDialog";
import type { SeasonDTO } from "@/lib/data/dto";
import { toLocalDate } from "@/lib/zoned-time";

function SeasonDialog({ season, timeZone, onClose }: { season?: SeasonDTO; timeZone: string; onClose: () => void }) {
  const t = useTranslations("Seasons");
  const tc = useTranslations("Common");

  const submit = (form: FormData) => {
    const input = { name: formText(form, "name"), startsOn: formText(form, "startsOn") };
    return season ? updateSeasonAction(season.id, season.version, input) : createSeasonAction(input);
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title={season ? t("editTitle", { name: season.name }) : t("addTitle")}
      submitLabel={season ? tc("save") : t("add")}
      onSubmit={submit}
      renderBody={(fieldError) => (
        <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
          <TextField name="name" required label={t("fields.name")} error={fieldError("name")} defaultValue={season?.name} maxLength={50}
            helper={t("nameHelp")} />
          <TextField name="startsOn" type="date" required label={t("fields.startsOn")} error={fieldError("startsOn")}
            defaultValue={toLocalDate(season ? new Date(season.startsOn) : new Date(), timeZone)} helper={t("startsOnHelp")} />
        </SimpleGrid>
      )}
    />
  );
}

export default function SeasonsAdminPanel({ seasons, currentId, timeZone }: { seasons: SeasonDTO[]; currentId: string | null; timeZone: string }) {
  const t = useTranslations("Seasons");
  const tc = useTranslations("Common");
  const dates = useDates();
  const [editing, setEditing] = useState<SeasonDTO | "new" | null>(null);
  const [deleting, setDeleting] = useState<SeasonDTO | null>(null);

  // The day before the next season starts, which is the last day of this one.
  const lastDay = (s: SeasonDTO) => (s.until ? dates.date(new Date(new Date(s.until).getTime() - 1).toISOString()) : null);
  const rows = [...seasons].reverse();
  const first = seasons[0];

  const columns: DataColumn<SeasonDTO>[] = [
    {
      key: "name",
      header: t("fields.name"),
      priority: "primary",
      cell: (s) => <HStack gap={2}>{s.name}{s.id === currentId && <Badge colorPalette="green" size="sm">{t("current")}</Badge>}</HStack>,
    },
    { key: "startsOn", header: t("fields.startsOn"), cell: (s) => (s.id === first?.id ? t("firstStart", { date: dates.date(s.startsOn) }) : dates.date(s.startsOn)) },
    { key: "until", header: t("fields.lastDay"), cell: (s) => lastDay(s) ?? t("ongoing") },
  ];

  return (
    <Stack gap={4}>
      <HStack justify="flex-end">
        <Button size="sm" onClick={() => setEditing("new")}><LuPlus />{t("add")}</Button>
      </HStack>
      <DataTable
        aria-label={t("title")}
        rows={rows}
        columns={columns}
        getRowId={(s) => s.id}
        emptyCell="—"
        empty={<EmptyState icon={<LuCalendarRange />} title={t("emptyTitle")} description={t("emptyDescription")} />}
        rowActions={(s) => [
          { value: "edit", label: tc("edit"), icon: <LuPencil />, onSelect: () => setEditing(s) },
          { value: "delete", label: tc("delete"), icon: <LuTrash2 />, danger: true, onSelect: () => setDeleting(s) },
        ]}
      />
      {editing && <SeasonDialog season={editing === "new" ? undefined : editing} timeZone={timeZone} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setDeleting(null); }}
          title={t("deleteTitle")}
          message={t(deleting.id === first?.id ? "deleteFirstMessage" : "deleteMessage", { name: deleting.name })}
          confirmLabel={tc("delete")}
          onConfirm={() => deleteSeasonAction(deleting.id, deleting.version)}
        />
      )}
    </Stack>
  );
}
