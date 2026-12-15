import { getTranslations } from "next-intl/server";

import { Alert } from "@chakra-ui/react";

import type { SeasonDTO } from "@/lib/data/dto";

/** Says so when the page shows an earlier season than the current one, so nobody mistakes old points for today's. */
export default async function SeasonNotice({ season, isCurrent }: { season: SeasonDTO | null; isCurrent: boolean }) {
  if (!season || isCurrent) return null;
  const t = await getTranslations("Seasons");
  return (
    <Alert.Root status="info">
      <Alert.Indicator />
      <Alert.Content><Alert.Description>{t("pastNotice", { name: season.name })}</Alert.Description></Alert.Content>
    </Alert.Root>
  );
}
