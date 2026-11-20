import { featureForPath, isFeatureAllowed, type FeatureFlags, type FeatureRole } from "./features";

/** Shared request decision; caller supplies reads so outages can be tested without hosted state. */
export async function checkFeatureRequest(
  path: string,
  read: () => Promise<FeatureFlags>,
  readRole: () => Promise<FeatureRole>,
): Promise<Response | null> {
  const feature = featureForPath(path);
  if (!feature || feature.core || feature.jobs.includes(path)) return null;
  const api = path.startsWith("/api/") || path.startsWith("/downloads/");
  let flags: FeatureFlags;
  try {
    flags = await read();
  } catch {
    return api
      ? Response.json(
          { error: "feature_state_unavailable" },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        )
      : new Response(null, {
          status: 302,
          headers: {
            location: `/unavailable?f=${encodeURIComponent(feature.key)}`,
            "Cache-Control": "no-store",
          },
        });
  }
  let role: FeatureRole = "admin";
  if (api) {
    try {
      role = await readRole();
    } catch {
      role = "guest";
    }
  }
  const neutral = api
    ? flags
    : Object.fromEntries(
        Object.entries(flags).map(([key, value]) => [
          key,
          { ...value, audience: "everyone" as const },
        ]),
      );
  if (isFeatureAllowed(feature.key, neutral, role)) return null;
  return api
    ? Response.json(
        { error: "feature_disabled" },
        {
          status: 404,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Cache-Control": "no-store",
          },
        },
      )
    : new Response(null, {
        status: 302,
        headers: {
          location: `/unavailable?f=${encodeURIComponent(feature.key)}`,
          "Cache-Control": "no-store",
        },
      });
}
