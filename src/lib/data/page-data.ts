// Everything the record pages show. The team is small (tens of members, hundreds of records a season), so pages load
// whole lists for the season and filter in the browser.

import { cookies } from "next/headers";

import { getTimeZone } from "../config";
import { dateFilter, pickSeason, seasonRanges } from "../seasons";
import { summarize } from "../summary";
import { toChoiceDTO, toMemberDTO, toPenaltyDTO, toSeasonDTO, toViolationDTO } from "./dto";
import { listChoices, listMembers, listPenalties, listSeasons, listViolations } from "./records";

/** The cookie the season picker sets; it lasts until the browser closes, so people come back to the current season. */
export const SEASON_COOKIE = "season";

/** All seasons with their date ranges, and the one the viewer is looking at (null when there are none). */
export async function loadSeasons() {
  const ranges = seasonRanges(await listSeasons());
  const selected = pickSeason(ranges, (await cookies()).get(SEASON_COOKIE)?.value, new Date());
  const current = pickSeason(ranges, undefined, new Date());
  return {
    seasons: ranges.map(toSeasonDTO),
    selected: selected ? toSeasonDTO(selected) : null,
    selectedRange: selected,
    isCurrent: selected?.id === current?.id,
  };
}

export async function loadRecords(memberId?: string) {
  const season = await loadSeasons();
  const occurredAt = dateFilter(season.selectedRange);
  const scheduledOn = dateFilter(season.selectedRange);
  const [members, violations, penalties, choices] = await Promise.all([
    listMembers(),
    listViolations({ ...(memberId ? { memberId } : {}), occurredAt }),
    listPenalties({ ...(memberId ? { OR: [{ memberId }, { supervisorId: memberId }] } : {}), scheduledOn }),
    listChoices(),
  ]);

  const memberDTOs = members.map(toMemberDTO);
  return {
    timeZone: getTimeZone(),
    seasons: season.seasons,
    season: season.selected,
    isCurrentSeason: season.isCurrent,
    members: memberDTOs,
    violations: violations.map(toViolationDTO),
    penalties: penalties.map(toPenaltyDTO),
    reasons: choices.violationReasons.map(toChoiceDTO),
    tasks: choices.penaltyTasks.map(toChoiceDTO),
    summary: summarize(memberDTOs, violations, penalties.filter((p) => !memberId || p.memberId === memberId)),
  };
}
