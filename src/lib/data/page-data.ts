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
  countMembersWithoutEmail, getMember, getSettings, listChoices, listMembers, listOpenPenalties, listPenalties,
  listRecentlyAdded, listSeasons, listViolations, resolveAccountLink,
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
  const summary = summarize(memberDTOs, violations, penalties.filter((p) => !memberId || p.memberId === memberId));
  return {
    timeZone: getTimeZone(),
    seasons: season.seasons,
    season: season.selected,
    seasonRange: season.selectedRange,
    isCurrentSeason: season.isCurrent,
    members: memberDTOs,
    violations: violations.map(toViolationDTO),
    penalties: penalties.map(toPenaltyDTO),
    reasons: choices.violationReasons.map(toChoiceDTO),
    tasks: choices.penaltyTasks.map(toChoiceDTO),
    summary,
    /**
     * What each member still owes by category, for filling in a new penalty. Only for the current season, which new
     * penalties count in, and only for the members whose records were loaded.
     */
    owed: season.isCurrent ? Object.fromEntries(summary.filter((s) => !memberId || s.id === memberId)
      .map((s) => [s.id, { general: s.general.outstandingPoints, safety: s.safety.outstandingPoints }])) : {},
    settings,
    /** Ids of the records shown that were added in the last RECENT_DAYS days. */
    newIds: [...violations, ...penalties].map((r) => r.id).filter((id) => recent.has(id)),
    due: dueOf(penalties, settings, now),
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

/** A member's penalties to be reminded of (overdue, today, coming up), from every season, soonest first. */
export async function loadPenaltyReminders(memberId: string): Promise<PenaltyReminder[]> {
  const [open, settings] = await Promise.all([listOpenPenalties({ memberId }), getSettings()]);
  const due = dueOf(open, settings, new Date());
  // A task's penalty is reminded of as the task (task-reminders.ts).
  return open.filter((p) => !p.taskId && needsReminder(due[p.id].state)).map((p) => ({ penalty: toPenaltyDTO(p), due: due[p.id] }));
}

/** What needs an admin's attention: members no account can link to yet, and penalties overdue or coming up. */
export async function loadAdminReminders() {
  const [withoutEmail, open, settings] = await Promise.all([countMembersWithoutEmail(), listOpenPenalties(), getSettings()]);
  const due = Object.values(dueOf(open.filter((p) => !p.taskId), settings, new Date()));
  return {
    withoutEmail,
    overdue: due.filter((d) => d.state === "overdue").length,
    upcoming: due.filter((d) => d.state === "today" || d.state === "soon").length,
    dueSoonDays: settings.dueSoonDays,
  };
}
