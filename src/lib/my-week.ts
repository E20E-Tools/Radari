/** "Your week": the few things that are the signed-in person's to do, from data they can already read. */
export interface OwnedReview {
  item_id: string;
  next_review: string | null;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Reviews the person owns that are overdue or due within `days`, soonest first. */
export function reviewsDue(rows: OwnedReview[], today: string, days = 14) {
  const until = addDays(today, days);
  return rows
    .filter((r): r is OwnedReview & { next_review: string } => Boolean(r.next_review))
    .filter((r) => r.next_review <= until)
    .map((r) => ({ itemId: r.item_id, date: r.next_review, overdue: r.next_review < today }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
