/**
 * Records an anonymous radar view or search. Fails silently so blocked tracking never affects browsing.
 * Searches may include how many technologies matched; zero feeds the admin unmet-search report.
 */
export function trackRadar(kind: "view" | "search" | "tech", query?: string, results?: number) {
  try {
    const q = query?.trim().slice(0, 200);
    if (kind !== "view" && !q) return;
    const body =
      kind === "view" || !q
        ? { kind: "view" }
        : kind === "search" && Number.isInteger(results) && (results ?? -1) >= 0
          ? { kind, query: q, results: Math.min(results!, 100000) }
          : { kind, query: q };
    void fetch("/api/public/track", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  } catch {
    /* tracking blocked */
  }
}
