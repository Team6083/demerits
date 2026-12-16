import { getTranslations } from "next-intl/server";

import { Alert } from "@chakra-ui/react";

import { getCurrentTeam, showsSubTeams } from "@/lib/data/teams";

/**
 * On a team shown with the teams below it (the club): says the page is an overview to read, each member counted by
 * their own team's rules, and that records are added and changed on the team itself.
 */
export default async function MultiTeamNotice() {
  const team = await getCurrentTeam();
  if (!showsSubTeams(team)) return null;
  const t = await getTranslations("Teams");
  return (
    <Alert.Root status="info">
      <Alert.Indicator />
      <Alert.Content><Alert.Description>{t("readOnly", { name: team.name })}</Alert.Description></Alert.Content>
    </Alert.Root>
  );
}
