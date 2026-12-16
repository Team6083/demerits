"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { NativeSelect } from "@chakra-ui/react";

import type { TeamOption } from "@/lib/data/teams";

/** Switches every page to another team's records and rules. Hidden while there is only one team. */
export default function TeamPicker({ teams, selectedId }: { teams: TeamOption[]; selectedId: string }) {
  const t = useTranslations("Teams");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (teams.length < 2) return null;

  const choose = (id: string) => {
    // Lasts until the browser closes (see TEAM_COOKIE), like the season picker.
    document.cookie = `team=${encodeURIComponent(id)}; path=/; samesite=lax`;
    startTransition(() => router.refresh());
  };

  return (
    <NativeSelect.Root size="sm" width="auto" disabled={pending}>
      <NativeSelect.Field aria-label={t("picker")} value={selectedId} onChange={(e) => choose(e.target.value)}>
        {teams.map((team) => (
          <option key={team.id} value={team.id}>{team.hasSubTeams ? t("withSubTeams", { name: team.label }) : team.label}</option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  );
}
