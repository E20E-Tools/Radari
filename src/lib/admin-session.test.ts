import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { confirmLiveSession } from "./admin-session";

// Review 2026-11-27 L3: an admin whose session was revoked loses admin access at once.
const USER = "8f000000-0000-4000-8000-000000000001";
const client = (
  answer: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>,
) => {
  const seen: string[] = [];
  return {
    seen,
    db: {
      auth: {
        getUser: (jwt: string) => {
          seen.push(jwt);
          return answer();
        },
      },
    },
  };
};

describe("confirmLiveSession", () => {
  test("a live session for the same user passes, using the caller's own token", async () => {
    const c = client(async () => ({ data: { user: { id: USER } }, error: null }));
    expect(await confirmLiveSession(c.db, { userId: USER, accessToken: "tok" })).toEqual({
      ok: true,
    });
    expect(c.seen).toEqual(["tok"]);
  });
  test("a revoked session (Auth error such as session_not_found) is refused", async () => {
    const c = client(async () => ({
      data: { user: null },
      error: { code: "session_not_found", status: 403 },
    }));
    expect(await confirmLiveSession(c.db, { userId: USER, accessToken: "tok" })).toEqual({
      ok: false,
      reason: "revoked",
    });
  });
  test("an Auth outage fails closed", async () => {
    const c = client(async () => {
      throw new Error("timeout");
    });
    expect((await confirmLiveSession(c.db, { userId: USER, accessToken: "tok" })).ok).toBe(false);
  });
  test("a token for another user is refused", async () => {
    const c = client(async () => ({ data: { user: { id: "someone-else" } }, error: null }));
    expect(await confirmLiveSession(c.db, { userId: USER, accessToken: "tok" })).toEqual({
      ok: false,
      reason: "mismatch",
    });
  });
  test("no token means no proof: refused without calling Auth", async () => {
    const c = client(async () => ({ data: { user: { id: USER } }, error: null }));
    expect(await confirmLiveSession(c.db, { userId: USER })).toEqual({
      ok: false,
      reason: "no_token",
    });
    expect(c.seen).toEqual([]);
  });
});

describe("wiring", () => {
  test("the server-function middleware passes the access token to handlers", () => {
    const src = readFileSync("src/integrations/supabase/auth-middleware.ts", "utf8");
    expect(src).toMatch(/accessToken: token/);
  });
  test("the shared admin guard confirms the session after the active-admin check", () => {
    const src = readFileSync("src/lib/admin-guard.ts", "utf8");
    const dbCheck = src.indexOf('"is_active_admin"');
    const live = src.indexOf("confirmLiveSession(db, ctx)");
    expect(dbCheck).toBeGreaterThan(0);
    expect(live).toBeGreaterThan(dbCheck);
  });
});
