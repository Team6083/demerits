// Everything the record pages show. The team is small (tens of members, hundreds of records a season), so pages load
// whole lists for the season and filter in the browser.

import { cookies } from "next/headers";

import type { Penalty } from "@/generated/prisma";
import { getTimeZone } from "../config";
import { type DueInfo, needsReminder, penaltyDue, RECENT_DAYS, type ReminderSettings } from "../reminders";
import { dateFilter, pickSeason, seasonRanges } from "../seasons";
import type { Viewer } from "../session";
import { summarize } from "../summary";
import { type PenaltyDTO, toChoiceDTO, toMemberDTO, toPenaltyDTO, toSeasonDTO, toViolationDTO } from "./dto";
import {
  countPendingLinks, getLinkForAccount, getMember, getSettings, listChoices, listMembers, listOpenPenalties, listPenalties,
  listRecentlyAdded, listSeasons, listViolations,
} from "./records";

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

/** Where each penalty stands today, worked out on the server so the page and the browser agree on "today". */
function dueOf(penalties: Penalty[], settings: ReminderSettings, now: Date): Record<string, DueInfo> {
  const timeZone = getTimeZone();
  return Object.fromEntries(penalties.map((p) => [p.id, penaltyDue(p, now, timeZone, settings.dueSoonDays)]));
}

const recentSince = (now: Date) => new Date(now.getTime() - RECENT_DAYS * 86_400_000);

export async function loadRecords(memberId?: string) {
  const now = new Date();
  const season = await loadSeasons();
  const occurredAt = dateFilter(season.selectedRange);
  const scheduledOn = dateFilter(season.selectedRange);
  const [members, violations, penalties, choices, settings, recent] = await Promise.all([
    listMembers(),
    listViolations({ ...(memberId ? { memberId } : {}), occurredAt }),
    listPenalties({ ...(memberId ? { OR: [{ memberId }, { supervisorId: memberId }] } : {}), scheduledOn }),
    listChoices(),
    getSettings(),
    listRecentlyAdded(recentSince(now)),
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
    settings,
    /** Ids of the records shown that were added in the last RECENT_DAYS days. */
    newIds: [...violations, ...penalties].map((r) => r.id).filter((id) => recent.has(id)),
    due: dueOf(penalties, settings, now),
  };
}

/** Which member the signed-in account is, if it said so, and whether an admin approved it. */
export async function loadAccountLink(viewer: Viewer) {
  const link = viewer.id ? await getLinkForAccount(viewer.id) : null;
  if (!link) return { status: "none" as const };
  const member = await getMember(link.memberId);
  if (!member) return { status: "none" as const };
  return { status: link.approved ? "approved" as const : "pending" as const, memberId: member.id, memberName: member.name };
}

export type PenaltyReminder = { penalty: PenaltyDTO; due: DueInfo };

/** A member's penalties to be reminded of (overdue, today, coming up), from every season, soonest first. */
export async function loadPenaltyReminders(memberId: string): Promise<PenaltyReminder[]> {
  const [open, settings] = await Promise.all([listOpenPenalties({ memberId }), getSettings()]);
  const due = dueOf(open, settings, new Date());
  return open.filter((p) => needsReminder(due[p.id].state)).map((p) => ({ penalty: toPenaltyDTO(p), due: due[p.id] }));
}

/** What needs an admin's attention: accounts waiting for approval, and penalties overdue or coming up. */
export async function loadAdminReminders() {
  const [pendingLinks, open, settings] = await Promise.all([countPendingLinks(), listOpenPenalties(), getSettings()]);
  const due = Object.values(dueOf(open, settings, new Date()));
  return {
    pendingLinks,
    overdue: due.filter((d) => d.state === "overdue").length,
    upcoming: due.filter((d) => d.state === "today" || d.state === "soon").length,
    dueSoonDays: settings.dueSoonDays,
  };
}
