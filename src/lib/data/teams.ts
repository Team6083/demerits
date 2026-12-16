// Which team the app is showing: the one picked with the team picker (TEAM_COOKIE), else the oldest team, made on
// first use when the database has none (named ORG_NAME, or "Team").

import { cookies } from "next/headers";
import { cache } from "react";

import { getOrgName } from "../config";
import prisma from "../prisma";
import { ruleTeamIds, viewTeamIds } from "../teams";

/** The cookie the team picker sets; it lasts until the browser closes, like the season picker's. */
export const TEAM_COOKIE = "team";

export type TeamScope = {
  id: string;
  name: string;
  /** The team and the teams above it, whose violation reasons and penalty tasks it uses. */
  ruleTeamIds: string[];
  /**
   * The team and every team below it, whose members and records its pages show (the club shows everyone). Records
   * are added and changed only where this is the team alone.
   */
  viewTeamIds: string[];
};

/** Whether the team's pages show teams below it too, and so only read. */
export const showsSubTeams = (team: TeamScope) => team.viewTeamIds.length > 1;

/** The team without the teams below it: what its admin pages manage. */
export const ownTeamOnly = (team: TeamScope): TeamScope => ({ ...team, viewTeamIds: [team.id] });

async function findOrCreateTeam() {
  const oldest = await prisma.team.findFirst({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (oldest) return oldest;
  try {
    return await prisma.team.create({ data: { name: getOrgName() || "Team" } });
  } catch (error) {
    // Two first requests at once: the other one made it.
    if ((error as { code?: string }).code !== "P2002") throw error;
    return prisma.team.findFirstOrThrow({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  }
}

const findTeam = (id: string | undefined) => (id && /^[0-9a-f]{24}$/.test(id) ? prisma.team.findUnique({ where: { id } }) : null);

async function scopeOf(team: { id: string; name: string }): Promise<TeamScope> {
  const all = await prisma.team.findMany({ select: { id: true, parentTeamId: true } });
  return { id: team.id, name: team.name, ruleTeamIds: ruleTeamIds(all, team.id), viewTeamIds: viewTeamIds(all, team.id) };
}

/** The team the app is showing, once per request. */
export const getCurrentTeam = cache(async (): Promise<TeamScope> =>
  scopeOf(await findTeam((await cookies()).get(TEAM_COOKIE)?.value) ?? await findOrCreateTeam()));

/** A team by id, or null when there is none. */
export async function getTeamScope(id: string): Promise<TeamScope | null> {
  const team = await findTeam(id);
  return team ? scopeOf(team) : null;
}

/** Each team's name with the teams above it ("Club / FRC"), by id. */
export async function teamLabels(): Promise<Record<string, string>> {
  const all = await prisma.team.findMany({ select: { id: true, name: true, parentTeamId: true } });
  const byId = new Map(all.map((team) => [team.id, team]));
  return Object.fromEntries(all.map((team) => [team.id, ruleTeamIds(all, team.id).map((id) => byId.get(id)!.name).reverse().join(" / ")]));
}

/** `hasSubTeams`: picking it shows the teams below it too. */
export type TeamOption = { id: string; label: string; hasSubTeams: boolean };

/** Every team, named with the teams above it ("Club / FRC"), in tree order; and the one shown. */
export async function loadTeamOptions(): Promise<{ teams: TeamOption[]; selectedId: string }> {
  const [current, all] = await Promise.all([getCurrentTeam(), prisma.team.findMany({ select: { id: true, name: true, parentTeamId: true } })]);
  const byId = new Map(all.map((team) => [team.id, team]));
  const path = (id: string) => ruleTeamIds(all, id).map((tid) => byId.get(tid)!.name).reverse();
  const teams = all
    .map((team) => ({ id: team.id, path: path(team.id) }))
    .sort((a, b) => a.path.join("\u0000").localeCompare(b.path.join("\u0000")))
    .map(({ id, path: names }) => ({ id, label: names.join(" / "), hasSubTeams: all.some((team) => team.parentTeamId === id) }));
  return { teams, selectedId: current.id };
}
