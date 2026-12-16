// Points per member, the way the original spreadsheet's summary sheet computed them:
//   outstanding = violation points − points of scheduled penalties − points of completed penalties

export type SummaryMember = { id: string; name: string; position: string | null; group: string | null; teams: string[]; active: boolean };
export type SummaryViolation = { memberId: string; points: number };
export type SummaryPenalty = { memberId: string; points: number; completed: boolean };

export type MemberSummary = SummaryMember & {
  violationPoints: number;
  violationCount: number;
  scheduledPoints: number;
  completedPoints: number;
  /** Points not yet covered by a penalty. Negative when more penalties were set than points were owed. */
  outstandingPoints: number;
};

export type Totals = Pick<MemberSummary, "violationPoints" | "violationCount" | "scheduledPoints" | "completedPoints" | "outstandingPoints">;

export function summarize(
  members: SummaryMember[],
  violations: SummaryViolation[],
  penalties: SummaryPenalty[],
): MemberSummary[] {
  const byMember = new Map<string, MemberSummary>(members.map((m) => [m.id, {
    ...m,
    violationPoints: 0,
    violationCount: 0,
    scheduledPoints: 0,
    completedPoints: 0,
    outstandingPoints: 0,
  }]));

  for (const v of violations) {
    const row = byMember.get(v.memberId);
    if (!row) continue;
    row.violationPoints += v.points;
    row.violationCount += 1;
  }
  for (const p of penalties) {
    const row = byMember.get(p.memberId);
    if (!row) continue;
    if (p.completed) row.completedPoints += p.points;
    else row.scheduledPoints += p.points;
  }
  for (const row of byMember.values()) {
    row.outstandingPoints = row.violationPoints - row.scheduledPoints - row.completedPoints;
  }
  return [...byMember.values()];
}

export function totalsOf(rows: MemberSummary[]): Totals {
  return rows.reduce<Totals>((sum, row) => ({
    violationPoints: sum.violationPoints + row.violationPoints,
    violationCount: sum.violationCount + row.violationCount,
    scheduledPoints: sum.scheduledPoints + row.scheduledPoints,
    completedPoints: sum.completedPoints + row.completedPoints,
    outstandingPoints: sum.outstandingPoints + row.outstandingPoints,
  }), { violationPoints: 0, violationCount: 0, scheduledPoints: 0, completedPoints: 0, outstandingPoints: 0 });
}
