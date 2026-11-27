import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { AUTH_FETCH_TIMEOUT_MS, authCallSignal } from "@/integrations/supabase/auth-fetch";
import { AdrMarkdown } from "@/components/AdrMarkdown";
import { DEFAULT_SITE_URL, passwordResetRedirect } from "./site-url";
import { riyadhToday } from "./riyadh-date";
import { riyadhDate } from "./evaluation-reminder";
import { actionState } from "./gov";

// Review 2026-11-27 low findings L1, L2, L6 and L8.
afterEach(() => {
  delete process.env["SITE_URL"];
});

describe("L1: password-reset link uses the configured site, never the request host", () => {
  test("follows SITE_URL", () => {
    process.env["SITE_URL"] = "https://radar.example.org/";
    expect(passwordResetRedirect()).toBe("https://radar.example.org/reset-password");
  });
  test("falls back to the production address when SITE_URL is unusable", () => {
    process.env["SITE_URL"] = "javascript:alert(1)";
    expect(passwordResetRedirect()).toBe(`${DEFAULT_SITE_URL}/reset-password`);
  });
});

describe("L2: only Supabase Auth calls get a client deadline", () => {
  const base = "https://project.supabase.co";
  test("Auth claims and JWKS calls get a timeout signal", () => {
    for (const path of ["/auth/v1/user", "/auth/v1/.well-known/jwks.json"]) {
      const s = authCallSignal(`${base}${path}`, undefined);
      expect(s).toBeInstanceOf(AbortSignal);
      expect(s!.aborted).toBe(false);
    }
    expect(authCallSignal(new URL(`${base}/auth/v1/user`), null)).toBeInstanceOf(AbortSignal);
  });
  test("the deadline fires", async () => {
    const s = authCallSignal(`${base}/auth/v1/user`, undefined, 5)!;
    await new Promise((r) => setTimeout(r, 30));
    expect(s.aborted).toBe(true);
    expect(AUTH_FETCH_TIMEOUT_MS).toBe(10_000);
  });
  test("database calls keep no client deadline (a long write must not be cut off)", () => {
    expect(authCallSignal(`${base}/rest/v1/radar_items?select=id`, undefined)).toBeUndefined();
    expect(authCallSignal(`${base}/rest/v1/rpc/radar_import_batch`, undefined)).toBeUndefined();
    expect(authCallSignal("not a url", undefined)).toBeUndefined();
  });
  test("a caller's own signal is kept as is", () => {
    const own = new AbortController().signal;
    expect(authCallSignal(`${base}/auth/v1/user`, own)).toBe(own);
  });
});

describe("L6: business 'today' is the Riyadh calendar day", () => {
  test("late evening UTC is already the next day in Riyadh", () => {
    expect(riyadhToday(new Date("2026-11-27T20:59:59Z"))).toBe("2026-11-27");
    expect(riyadhToday(new Date("2026-11-27T21:00:00Z"))).toBe("2026-11-28");
    expect(riyadhToday(new Date("2026-12-31T22:30:00Z"))).toBe("2027-01-01");
  });
  test("the reminder helper keeps its result", () => {
    const at = new Date("2026-03-01T21:30:00Z");
    expect(riyadhDate(at)).toBe(riyadhToday(at));
  });
  test("committee actions compare due dates with the given day", () => {
    expect(actionState({ status: "open", due_on: "2026-11-27" }, "2026-11-28")).toBe("late");
  });
});

describe("L8: ADR images are links, never loaded", () => {
  const html = (md: string) => renderToStaticMarkup(createElement(AdrMarkdown, { markdown: md }));
  test("an https image becomes a link and no <img> is rendered", () => {
    const out = html("Diagram: ![Context view](https://tracker.example/pixel.png?u=1)");
    expect(out).not.toContain("<img");
    expect(out).toContain('href="https://tracker.example/pixel.png?u=1"');
    expect(out).toContain("Image: Context view");
    expect(out).toContain('rel="noopener noreferrer"');
  });
  test("other image sources render as text only", () => {
    const out = html("![](http://insecure.example/a.png) ![x](data:image/png;base64,AAAA)");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("href=");
    expect(out).toContain("Image: untitled");
  });
  test("ordinary links and text are unchanged", () => {
    const out = html("See [the ADR](https://github.com/org/repo/adr/1.md) **now**.");
    expect(out).toContain('<a href="https://github.com/org/repo/adr/1.md">the ADR</a>');
    expect(out).toContain("<strong>now</strong>");
  });
});
