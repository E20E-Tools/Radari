/** Tech Radar self-hosted: fixed-window rate limits kept in the database (shared by replicas). */
import { db } from "./db";

export async function hit(bucket: string, max: number, windowSeconds: number): Promise<boolean> {
  try {
    const [r] = await db().unsafe(
      `insert into selfhost.rate_limits(bucket, hits, window_start) values ($1, 1, now())
       on conflict (bucket) do update set
         hits = case when selfhost.rate_limits.window_start < now() - make_interval(secs => $2) then 1 else selfhost.rate_limits.hits + 1 end,
         window_start = case when selfhost.rate_limits.window_start < now() - make_interval(secs => $2) then now() else selfhost.rate_limits.window_start end
       returning hits`,
      [bucket.slice(0, 200), windowSeconds],
    );
    return Number((r as unknown as { hits: number }).hits) <= max;
  } catch {
    return false;
  }
}
