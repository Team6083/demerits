// Everything the record pages show. The team is small (tens of members, hundreds of records a season), so pages load
// whole lists for the season and filter in the browser.

import { cookies } from "next/headers";

import type { Penalty } from "@/generated/prisma";
import { getTimeZone } from "../config";
import { type DueInfo, needsReminder, penaltyDue, RECENT_DAYS, type ReminderSettings } from "../reminders";
import { currentSeason, dateFilter, pickSeason, seasonRanges } from "../seasons";
import type { Viewer } from "../session";
import { summarize } from "../summary";
import { type PenaltyDTO, toChoiceDTO, toMemberDTO, toPenaltyDTO, toSeasonDTO, toViolationDTO } from "./dto";
import {
  countMembersWithoutEmail, getMember, getSettingsByTeam, listChoices, listMembers, listMemberTeamIds, listOpenPenalties, listPenalties,
  listRecentlyAdded, listSeasons, listSeasonsByTeam, listViolations, resolveAccountLink,
} from "./records";
import { getCurrentTeam, getTeamScope, ownTeamOnly, showsSubTeams, teamLabels, type TeamScope } from "./teams";

/** The cookie the season picker sets; it lasts until the browser closes, so people come back to the current season. */
export const SEASON_COOKIE = "season";

/** The team's seasons with their date ranges, and the one the viewer is looking at (null when there are none). */
export async function loadSeasons(team: TeamScope) {
  const ranges = seasonRanges(await listSeasons(team));
  const selected = pickSeason(ranges, (await cookies()).get(SEASON_COOKIE)?.value, new Date());
  const current = pickSeason(ranges, undefined, new Date());
  return {
    seasons: ranges.map(toSeasonDTO),
    selected: selected ? toSeasonDTO(selected) : null,
    selectedRange: selected,
    isCurrent: selected?.id === current?.id,
  };
}

/**
 * Where each penalty stands today, by its team's settings, worked out on the server so the page and the browser
 * agree on "today".
 */
function dueOf(penalties: Penalty[], settingsByTeam: Record<string, ReminderSettings>, now: Date): Record<string, DueInfo> {
  const timeZone = getTimeZone();
  return Object.fromEntries(penalties.map((p) => [p.id, penaltyDue(p, now, timeZone, settingsByTeam[p.teamId].dueSoonDays)]));
}

/**
 * Which records of the view count: the season the viewer picked for a single team; for a team shown with the teams
 * below it, each team's own current season (there is no season picker there).
 */
async function seasonFilters(team: TeamScope) {
  if (!showsSubTeams(team)) {
    const season = await loadSeasons(team);
    const range = dateFilter(season.selectedRange);
    return { season, violations: { occurredAt: range }, penalties: { scheduledOn: range } };
  }
  const now = new Date();
  const byTeam = await listSeasonsByTeam(team.viewTeamIds);
  const ranges = team.viewTeamIds.map((teamId) => ({ teamId, range: dateFilter(currentSeason(seasonRanges(byTeam[teamId]), now)) }));
  return {
    season: { seasons: [], selected: null, selectedRange: null, isCurrent: true },
    violations: { OR: ranges.map(({ teamId, range }) => ({ teamId, occurredAt: range })) },
    penalties: { OR: ranges.map(({ teamId, range }) => ({ teamId, scheduledOn: range })) },
  };
}

const recentSince = (now: Date) => new Date(now.getTime() - RECENT_DAYS * 86_400_000);

/**
 * Which of a member's teams their page is for: `requested` (?team=) if they are in it, else the first of the teams
 * the app is showing that they are in, else the first team they are in. Only that team's records are shown, and they
 * can be changed only when it is the team the app is showing. Null when the member is in no team.
 */
export async function loadMemberTeam(memberId: string, requested: string | undefined) {
  const [ids, current] = await Promise.all([listMemberTeamIds(memberId), getCurrentTeam()]);
  const teamId = (requested && ids.includes(requested) ? requested : null)
    ?? current.viewTeamIds.find((id) => ids.includes(id))
    ?? ids[0];
  const team = teamId ? await getTeamScope(teamId) : null;
  if (!team) return null;
  const labels = await teamLabels();
  return { team: { ...team, viewTeamIds: [team.id] }, label: labels[team.id], editable: team.id === current.id };
}

/**
 * The records the team's pages show (the team's, and the teams' below it) in the season the viewer is looking at;
 * with `memberId`, only that member's. `team` defaults to the one the app is showing.
 */
export async function loadRecords(memberId?: string, teamArg?: TeamScope) {
  const now = new Date();
  const team = teamArg ?? await getCurrentTeam();
  const filters = await seasonFilters(team);
  const season = filters.season;
  const [members, violations, penalties, choices, settingsByTeam, recent, labels] = await Promise.all([
    listMembers(team),
    listViolations(team, { AND: [memberId ? { memberId } : {}, filters.violations] }),
    listPenalties(team, { AND: [memberId ? { OR: [{ memberId }, { supervisorId: memberId }] } : {}, filters.penalties] }),
    listChoices(team),
    getSettingsByTeam(team.viewTeamIds),
    listRecentlyAdded(recentSince(now)),
    showsSubTeams(team) ? teamLabels() : null,
  ]);
  // Teams named from the one shown down ("FRC 6083", not "Club / FRC 6083").
  const below = labels && Object.fromEntries(team.viewTeamIds.map((id) => [id, id === team.id ? team.name : labels[id].slice(labels[team.id].length + 3)]));
  const settings = settingsByTeam[team.id];

  const memberDTOs = members.map(toMemberDTO);
  return {
    /** Whether the page shows the teams below this one too; records are then only read, not added or changed. */
    multiTeam: showsSubTeams(team),
    teamId: team.id,
    /** When the page shows several teams: each one's name, with the teams between it and the one shown. */
    teamLabels: below,
    /** Each team's reminder settings: a record follows its own team's. */
    settingsByTeam,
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
    settings,
    /** Ids of the records shown that were added in the last RECENT_DAYS days. */
    newIds: [...violations, ...penalties].map((r) => r.id).filter((id) => recent.has(id)),
    due: dueOf(penalties, settingsByTeam, now),
  };
}

/**
 * Which member the signed-in account is. Its first visit with a verified email that an admin put on a member links
 * it (src/lib/data/records.ts); otherwise says why it is not linked.
 */
export async function loadAccountLink(viewer: Viewer) {
  const found = viewer.id
    ? await resolveAccountLink({ accountId: viewer.id, accountName: viewer.name, email: viewer.verifiedEmail })
    : { miss: "no_email" as const };
  const member = "memberId" in found ? await getMember(found.memberId) : null;
  if (!member) return { status: "unlinked" as const, reason: "miss" in found ? found.miss : "not_listed" as const, email: viewer.email };
  return { status: "linked" as const, memberId: member.id, memberName: member.name };
}

export type PenaltyReminder = { penalty: PenaltyDTO; due: DueInfo };

/**
 * A member's penalties to be reminded of (overdue, today, coming up) in the team and the teams below it, from every
 * season, soonest first.
 */
export async function loadPenaltyReminders(memberId: string, teamArg?: TeamScope): Promise<PenaltyReminder[]> {
  const team = teamArg ?? await getCurrentTeam();
  const [open, settingsByTeam] = await Promise.all([listOpenPenalties(team, { memberId }), getSettingsByTeam(team.viewTeamIds)]);
  const due = dueOf(open, settingsByTeam, new Date());
  return open.filter((p) => needsReminder(due[p.id].state)).map((p) => ({ penalty: toPenaltyDTO(p), due: due[p.id] }));
}

/** What needs an admin's attention: members no account can link to yet, and penalties overdue or coming up. */
export async function loadAdminReminders() {
  const team = await getCurrentTeam();
  const [withoutEmail, open, settingsByTeam] = await Promise.all([
    // The members page it links to lists the team's own members only.
    countMembersWithoutEmail(ownTeamOnly(team)), listOpenPenalties(team), getSettingsByTeam(team.viewTeamIds),
  ]);
  const settings = settingsByTeam[team.id];
  const due = Object.values(dueOf(open, settingsByTeam, new Date()));
  return {
    withoutEmail,
    overdue: due.filter((d) => d.state === "overdue").length,
    upcoming: due.filter((d) => d.state === "today" || d.state === "soon").length,
    dueSoonDays: settings.dueSoonDays,
  };
}
