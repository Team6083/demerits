// Seasons split records by date. A season runs from its start until the next season's start; the first season also
// takes everything dated before its start, so no record is ever outside a season. Points are counted per season, which
// is how a new season starts everyone from zero while older records stay as they were.

export type SeasonRange<T> = T & {
  /** Inclusive; null for the first season, which reaches back to the earliest record. */
  from: Date | null;
  /** Exclusive; null for the latest season. */
  until: Date | null;
};

/** The seasons in date order, each with the range of dates it covers. */
export function seasonRanges<T extends { startsOn: Date }>(seasons: T[]): SeasonRange<T>[] {
  const sorted = [...seasons].sort((a, b) => a.startsOn.getTime() - b.startsOn.getTime());
  return sorted.map((season, i) => ({
    ...season,
    from: i === 0 ? null : season.startsOn,
    until: sorted[i + 1]?.startsOn ?? null,
  }));
}

/** The season `now` falls in: the latest one that has started, or the first if none has started yet. */
export function currentSeason<T extends { startsOn: Date }>(ranges: SeasonRange<T>[], now: Date): SeasonRange<T> | null {
  const started = ranges.filter((s) => s.startsOn.getTime() <= now.getTime());
  return started.at(-1) ?? ranges[0] ?? null;
}

/**
 * Whether adding a season, or moving `except` to a new start, would separate any of the dates from records now in the
 * same season: by putting the date into another season, or by starting its season later, which leaves the records from
 * before the new start behind.
 */
export function splitsSeason<T extends { id: string; startsOn: Date }>(seasons: T[], startsOn: Date, except: string | undefined, dates: Date[]): boolean {
  if (seasons.length === 0) return false;
  const before = seasonRanges<{ id: string; startsOn: Date }>(seasons);
  const after = seasonRanges([...seasons.filter((s) => s.id !== except), { id: except ?? "new", startsOn }]);
  return dates.some((date) => {
    const [was, is] = [currentSeason(before, date), currentSeason(after, date)];
    return was?.id !== is?.id || (is?.from?.getTime() ?? -Infinity) > (was?.from?.getTime() ?? -Infinity);
  });
}

/** The season someone asked for, or the current one when they asked for none or for one that no longer exists. */
export function pickSeason<T extends { id: string; startsOn: Date }>(
  ranges: SeasonRange<T>[],
  requestedId: string | undefined,
  now: Date,
): SeasonRange<T> | null {
  return ranges.find((s) => s.id === requestedId) ?? currentSeason(ranges, now);
}

/** A date filter for records in the season; empty (everything) when there are no seasons. */
export function dateFilter(season: { from: Date | null; until: Date | null } | null): { gte?: Date; lt?: Date } {
  if (!season) return {};
  return { ...(season.from ? { gte: season.from } : {}), ...(season.until ? { lt: season.until } : {}) };
}
