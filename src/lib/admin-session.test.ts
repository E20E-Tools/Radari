import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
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

  // Review 2026-12-04 S-5: an admin-only server action must use admin-guard (live session + audited
  // denial). The remaining direct calls answer "is this person also an admin?" for a wider check or a
  // UI flag, and are listed here on purpose so a new bare admin gate fails this test.
  test("bare is_active_admin calls stay limited to the reviewed places", () => {
    const allowed: Record<string, number> = {
      "src/lib/admin-guard.ts": 1,
      "src/lib/ai-architecture.functions.ts": 1, // committee member or admin
      "src/lib/features.server.ts": 2, // feature audience
      "src/lib/gov.functions.ts": 1, // committee access summary
      "src/lib/monitoring.functions.ts": 1, // UI flag; writes are checked in the database
      "src/lib/quarterly-report.functions.ts": 1, // admin or editor
      "src/lib/security-audit.functions.ts": 1, // UI flag; writes are checked in the database
    };
    const found: Record<string, number> = {};
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
          const n = (readFileSync(p, "utf8").match(/\(\s*[\w.]*,?\s*"is_active_admin"/g) ?? [])
            .length;
          if (n) found[p] = n;
        }
      }
    };
    walk("src/lib");
    walk("src/routes");
    expect(found).toEqual(allowed);
  });

  test("every scheduled job route is POST-only (server.ts turns Vercel Cron's GET into POST)", () => {
    const dir = "src/routes/api/public/jobs";
    for (const f of readdirSync(dir)) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      expect(src, f).toContain("POST: async");
      expect(src, f).not.toMatch(/\bGET:/);
    }
  });

  test("password-reset links never come from request headers", () => {
    const src = readFileSync("src/lib/credentials.server.ts", "utf8");
    expect(src).not.toContain("getRequestHeaders");
    expect(src).toContain("passwordResetRedirect()");
  });
});
