// Points per member, the way the original spreadsheet's summary sheet computed them, in total and for each category:
//   outstanding = violation points − points of scheduled penalties − points of completed penalties
//   uncleared   = violation points − points of completed penalties
// Outstanding points still need a penalty (thresholds, task claims and limits use them); uncleared points are what a
// member still owes, because a penalty only clears points once it is done.

import { POINT_CATEGORIES, type PointCategory, toPointCategory } from "./categories";

export type SummaryMember = { id: string; name: string; position: string | null; group: string | null; teams: string[]; active: boolean };
export type SummaryViolation = { memberId: string; points: number; category: string };
export type SummaryPenalty = { memberId: string; points: number; category: string; completed: boolean };

export type Points = {
  violationPoints: number;
  scheduledPoints: number;
  completedPoints: number;
  /** Points not yet covered by a penalty. Negative when more penalties were set than points were owed. */
  outstandingPoints: number;
  /** Points not yet cleared: covered by no penalty, or by one that is not done. */
  unclearedPoints: number;
};

export type MemberSummary = SummaryMember & Points & { violationCount: number } & Record<PointCategory, Points>;

export type Totals = Points & { violationCount: number };

const noPoints = (): Points => ({ violationPoints: 0, scheduledPoints: 0, completedPoints: 0, outstandingPoints: 0, unclearedPoints: 0 });

/** Fills in the numbers worked out from the others. */
function settle(points: Points) {
  points.unclearedPoints = points.violationPoints - points.completedPoints;
  points.outstandingPoints = points.unclearedPoints - points.scheduledPoints;
}

export function summarize(
  members: SummaryMember[],
  violations: SummaryViolation[],
  penalties: SummaryPenalty[],
): MemberSummary[] {
  const byMember = new Map<string, MemberSummary>(members.map((m) => [m.id, {
    ...m,
    ...noPoints(),
    violationCount: 0,
    general: noPoints(),
    safety: noPoints(),
  }]));

  for (const v of violations) {
    const row = byMember.get(v.memberId);
    if (!row) continue;
    row.violationCount += 1;
    for (const points of [row, row[toPointCategory(v.category)]]) points.violationPoints += v.points;
  }
  for (const p of penalties) {
    const row = byMember.get(p.memberId);
    if (!row) continue;
    for (const points of [row, row[toPointCategory(p.category)]]) points[p.completed ? "completedPoints" : "scheduledPoints"] += p.points;
  }
  for (const row of byMember.values()) {
    for (const points of [row, ...POINT_CATEGORIES.map((c) => row[c])]) settle(points);
  }
  return [...byMember.values()];
}

/** One member's points by category, from their records of a season. */
export function pointsOf(violations: Omit<SummaryViolation, "memberId">[], penalties: Omit<SummaryPenalty, "memberId">[]): Record<PointCategory, Points> {
  const member = { id: "", name: "", position: null, group: null, teams: [], active: true };
  const [{ general, safety }] = summarize([member], violations.map((v) => ({ ...v, memberId: "" })), penalties.map((p) => ({ ...p, memberId: "" })));
  return { general, safety };
}

/**
 * Points a member still needs a penalty for. One category having more penalties than points (a violation moved to the
 * other one afterwards, say) does not make up for what is owed in the other, as it does in the total.
 */
export function owedPoints(member: Record<PointCategory, Points>): number {
  return POINT_CATEGORIES.reduce((sum, c) => sum + Math.max(member[c].outstandingPoints, 0), 0);
}

export function totalsOf(rows: MemberSummary[]): Totals {
  const sum = (key: keyof Totals) => rows.reduce((total, row) => total + row[key], 0);
  return {
    violationPoints: sum("violationPoints"),
    violationCount: sum("violationCount"),
    scheduledPoints: sum("scheduledPoints"),
    completedPoints: sum("completedPoints"),
    outstandingPoints: sum("outstandingPoints"),
    unclearedPoints: sum("unclearedPoints"),
  };
}
