/** Puts rows in the order of `rankedIds` (best search match first). */
export function byRank<T>(rows: T[], rankedIds: string[], idOf: (row: T) => string): T[] {
  const rank = new Map(rankedIds.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (rank.get(idOf(a)) ?? Infinity) - (rank.get(idOf(b)) ?? Infinity));
}
