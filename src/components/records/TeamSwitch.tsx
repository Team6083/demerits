import type { ReactNode } from "react";

import { HStack } from "@chakra-ui/react";

import { loadTeamOptions } from "@/lib/data/teams";
import TeamPicker from "./TeamPicker";

/** The team picker with the teams loaded, for a page's title bar; `children` (e.g. the season picker) go after it. */
export default async function TeamSwitch({ children }: { children?: ReactNode }) {
  const { teams, selectedId } = await loadTeamOptions();
  return (
    <HStack gap={2} wrap="wrap">
      <TeamPicker teams={teams} selectedId={selectedId} />
      {children}
    </HStack>
  );
}
