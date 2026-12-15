"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { NativeSelect } from "@chakra-ui/react";

import type { SeasonDTO } from "@/lib/data/dto";

/** Switches every record page to another season. Hidden until there is more than one season to choose from. */
export default function SeasonPicker({ seasons, selectedId }: { seasons: SeasonDTO[]; selectedId: string | null }) {
  const t = useTranslations("Seasons");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (seasons.length < 2 || !selectedId) return null;

  const choose = (id: string) => {
    // Lasts until the browser closes (see SEASON_COOKIE), then everyone is back on the current season.
    document.cookie = `season=${encodeURIComponent(id)}; path=/; samesite=lax`;
    startTransition(() => router.refresh());
  };

  return (
    <NativeSelect.Root size="sm" width="auto" disabled={pending}>
      <NativeSelect.Field aria-label={t("picker")} value={selectedId} onChange={(e) => choose(e.target.value)}>
        {[...seasons].reverse().map((s) => <option key={s.id} value={s.id}>{t("option", { name: s.name })}</option>)}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  );
}
