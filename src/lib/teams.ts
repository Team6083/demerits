// Pure helpers for the team tree. Kept free of Prisma so they are easy to test.

export type TeamNode = { id: string; parentTeamId: string | null };

/**
 * The team and the teams above it, nearest first: the teams whose rules (violation reasons, penalty tasks) apply to
 * the team's records. Stops at a missing parent or a cycle.
 */
export function ruleTeamIds(teams: TeamNode[], id: string): string[] {
  const byId = new Map(teams.map((team) => [team.id, team]));
  const ids = [id];
  let parentId = byId.get(id)?.parentTeamId ?? null;
  while (parentId && !ids.includes(parentId) && byId.has(parentId)) {
    ids.push(parentId);
    parentId = byId.get(parentId)?.parentTeamId ?? null;
  }
  return ids;
}

/**
 * The team and every team below it, the team first: what a team's pages show. The club at the root shows everyone.
 * Safe against cycles.
 */
export function viewTeamIds(teams: TeamNode[], id: string): string[] {
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const team of teams) if (team.parentTeamId === ids[i] && !ids.includes(team.id)) ids.push(team.id);
  }
  return ids;
}

/** The counter that numbers a team's violations or penalties. */
export function counterId(kind: "violation" | "penalty", teamId: string): string {
  return `${kind}:${teamId}`;
}
