// Points per member, the way the original spreadsheet's summary sheet computed them:
//   outstanding = violation points − points of scheduled penalties − points of completed penalties
//
// Points are counted per team: a member in two teams has a row for each (`teamId`), and each row counts only that
// team's records. Without team ids everything counts together.

export type SummaryMember = { id: string; teamId?: string; name: string; position: string | null; group: string | null; active: boolean };
export type SummaryViolation = { memberId: string; teamId?: string; points: number };
export type SummaryPenalty = { memberId: string; teamId?: string; points: number; completed: boolean };

const rowKey = (memberId: string, teamId: string | undefined) => `${teamId ?? ""}:${memberId}`;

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
  const byMember = new Map<string, MemberSummary>(members.map((m) => [rowKey(m.id, m.teamId), {
    ...m,
    violationPoints: 0,
    violationCount: 0,
    scheduledPoints: 0,
    completedPoints: 0,
    outstandingPoints: 0,
  }]));

  for (const v of violations) {
    const row = byMember.get(rowKey(v.memberId, v.teamId));
    if (!row) continue;
    row.violationPoints += v.points;
    row.violationCount += 1;
  }
  for (const p of penalties) {
    const row = byMember.get(rowKey(p.memberId, p.teamId));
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
