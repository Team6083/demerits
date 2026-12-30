// The two kinds of points. Tasks clear general points; safety points are only cleared by retaking the safety course, so
// the two are counted apart everywhere and a penalty clears one kind.

export const POINT_CATEGORIES = ["general", "safety"] as const;
export type PointCategory = (typeof POINT_CATEGORIES)[number];

export function isPointCategory(value: unknown): value is PointCategory {
  return (POINT_CATEGORIES as readonly unknown[]).includes(value);
}

/** A stored category; the database keeps it as text. */
export function toPointCategory(value: string): PointCategory {
  return value === "safety" ? "safety" : "general";
}
