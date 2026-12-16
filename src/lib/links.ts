// Links shared by server and client components.
/** A member's page, for their place in a team when known (a member in two teams has a page for each). */
export function memberHref(memberId: string, teamId?: string): string {
  return teamId ? `/members/${memberId}?team=${teamId}` : `/members/${memberId}`;
}
