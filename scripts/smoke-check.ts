export function approvedSmokeOrigin(env: Record<string, string | undefined>): string {
  if (env.SMOKE_APPROVED !== "true") throw new Error("smoke_approval_required");
  if (!env.SMOKE_URL || env.SMOKE_URL !== env.SMOKE_APPROVED_URL)
    throw new Error("approved_staging_origin_required");
  const url = new URL(env.SMOKE_URL);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("approved_staging_origin_required");
  return url.origin;
}

// Redirects are observed, not followed; this probe never writes or invokes tracking.
export async function checkSmokePages(
  origin: string,
  transport: typeof fetch = fetch,
): Promise<string[]> {
  const results: string[] = [];
  for (const path of ["/", "/technologies", "/history", "/editions"]) {
    const response = await transport(`${origin}${path}`, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (path === "/editions") {
      const location = response.headers.get("location");
      const next = location ? new URL(location, origin) : null;
      if (
        ![301, 302, 303, 307, 308].includes(response.status) ||
        next?.origin !== origin ||
        next.pathname !== "/history" ||
        next.search ||
        next.hash
      )
        throw new Error("smoke_unexpected_editions_redirect");
    } else {
      if (response.status !== 200 || !response.headers.get("content-type")?.includes("text/html"))
        throw new Error(`smoke_unexpected_response_${path}`);
      const html = await response.text();
      if (!/<title>[^<]*(?:technology radar|tech radar|radari)[^<]*<\/title>/i.test(html))
        throw new Error(`smoke_unexpected_content_${path}`);
    }
    results.push(`OK ${response.status} ${path}`);
  }
  return results;
}
