/** Ring moves per calendar month for the last `months` months (oldest first), from created_at. */
export function movesPerMonth(moves: { created_at: string }[], now = new Date(), months = 12) {
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const m of moves) {
    const k = String(m.created_at).slice(0, 7);
    if (counts.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return keys.map((k) => counts.get(k) ?? 0);
}

/** Moves in the last 365 days and in the 365 days before that. */
export function movesYearOverYear(moves: { created_at: string }[], now = new Date()) {
  const day = 86_400_000;
  const yearAgo = new Date(now.getTime() - 365 * day).toISOString();
  const twoYearsAgo = new Date(now.getTime() - 730 * day).toISOString();
  let current = 0;
  let previous = 0;
  for (const m of moves) {
    if (m.created_at >= yearAgo) current += 1;
    else if (m.created_at >= twoYearsAgo) previous += 1;
  }
  return { current, previous, change: current - previous };
}
