"""End-to-end security scenarios: browser auth/authorization flows, API hardening, imports, regressions.

Run only through `src/lib/e2e-security.db.test.ts` (disposable DB + isolated app server).
Artifacts: /tmp/browser/e2e-security/{report.md,report.json,*.png,trace-*.zip}.
"""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import requests
from playwright.async_api import async_playwright

from fixtures import APP, USERS, FakeBackend, Report, SqlError, claims_for, literal, seed_users, sql

OUT = Path("/tmp/browser/e2e-security")
OUT.mkdir(parents=True, exist_ok=True)
rep = Report(OUT)
CONSOLE: list = []
PROTECTED = ["/manage", "/security", "/monitoring", "/requests"]


# ---------------------------------------------------------------- browser helpers
async def new_ctx(browser, backend: FakeBackend, name: str):
    ctx = await browser.new_context(viewport={"width": 1280, "height": 1800})
    ctx.set_default_timeout(20000)
    ctx.on("console", lambda m: CONSOLE.append(f"{name}: {m.type}: {m.text[:300]}") if m.type in ("error", "warning") else None)
    # Vite's own dev socket must stay open (blocking it caused stale-module reloads in U12);
    # every other socket (realtime etc.) is closed.
    async def ws_route(ws):
        if ws.url.startswith(APP.replace("http", "ws")):
            ws.connect_to_server()
        else:
            await ws.close()
    await ctx.route_web_socket("**/*", ws_route)
    await ctx.route("**/*", backend.handle)
    await ctx.tracing.start(name=name, screenshots=True, snapshots=True)
    return ctx


async def close_ctx(ctx, name: str, failed: bool):
    # Traces are kept only for failing scenario groups to keep reports small.
    await ctx.tracing.stop(path=str(OUT / f"trace-{name}.zip") if failed else None)
    await ctx.close()


async def settle(page, path: str):
    await page.goto(APP + path, wait_until="domcontentloaded")
    try:
        await page.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        pass
    await page.wait_for_timeout(500)
    return page.url[len(APP):] or "/"


async def sign_in(page, user):
    await settle(page, "/auth")
    await page.get_by_label("Email").fill(user.email)
    await page.get_by_label("Password", exact=False).first.fill(user.password)
    await page.get_by_role("button", name="Sign in", exact=False).last.click()


def bad(n_before, results):
    return any(not r["ok"] for r in results[n_before:])


async def browser_suite(browser, backend):

    # --- Unauthorized access + protected routes (visitor)
    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "visitor")
    page = await ctx.new_page()
    for path in PROTECTED:
        landed = await settle(page, path)
        try:
            await page.wait_for_url(lambda u: "/auth" in u or "/unavailable" in u, timeout=10000)
        except Exception:
            pass
        landed = page.url[len(APP):]
        # Either the sign-in gate or the service gate (/unavailable) may answer first; both deny.
        rep.record("auth", f"visitor is redirected away from {path}", landed.startswith(("/auth", "/unavailable")), landed)
    landed = await settle(page, "/")
    rep.record("auth", "public radar stays readable for visitors", landed == "/" and await page.locator("main").count() > 0, landed)
    await page.screenshot(path=str(OUT / "visitor-home.png"))
    await close_ctx(ctx, "visitor", bad(n, rep.rows))

    # --- Failed login
    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "failed-login")
    page = await ctx.new_page()
    await settle(page, "/auth")
    await page.get_by_label("Email").fill(USERS["admin"].email)
    await page.get_by_label("Password", exact=False).first.fill("wrong-password")
    await page.get_by_role("button", name="Sign in", exact=False).last.click()
    err = page.get_by_text("Email or password is incorrect", exact=True)
    shown = await err.count() > 0 or await err.first.is_visible()
    try:
        await err.first.wait_for(timeout=8000)
        shown = True
    except Exception:
        shown = False
    stored = await page.evaluate("Object.keys(localStorage).filter(k => k.includes('auth-token')).length")
    rep.record("auth", "failed login shows an error and stores no session", shown and stored == 0, f"shown={shown} stored={stored}")
    landed = await settle(page, "/manage")
    rep.record("auth", "failed login does not open protected pages", landed.startswith("/auth"), landed)
    await page.screenshot(path=str(OUT / "failed-login.png"))
    await close_ctx(ctx, "failed-login", bad(n, rep.rows))

    # --- Successful login, persistence, logout, expiry (admin)
    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "admin-session")
    page = await ctx.new_page()
    await sign_in(page, USERS["admin"])
    try:
        await page.wait_for_url(lambda u: "/manage" in u, timeout=20000)
        ok = True
    except Exception:
        ok = False
    rep.record("auth", "admin login succeeds and opens Manage", ok, page.url)
    try:
        await page.get_by_text("People & access").first.wait_for(timeout=20000)
    except Exception:
        pass
    body = await page.locator("main").inner_text()
    rep.record("authz", "positive control: admin sees admin sections in Manage", "people & access" in body.lower(), body[:160], kind="env")
    await page.screenshot(path=str(OUT / "admin-login.png"))
    landed = await settle(page, "/security")
    rep.record("auth", "session persists across navigation and reload", landed.startswith("/security"), landed)
    # Logout through the client: clears local session and revokes the token server-side.
    await page.evaluate("""async () => {
      const k = Object.keys(localStorage).find(k => k.includes('auth-token'));
      window.__tok = k ? JSON.parse(localStorage.getItem(k)).access_token : null;
    }""")
    tok = await page.evaluate("window.__tok")
    await settle(page, "/")
    await page.get_by_role("button", name="Account and preferences").first.click()
    await page.get_by_role("menuitem", name="Sign out").first.click()
    await page.wait_for_timeout(1500)
    stored = await page.evaluate("Object.keys(localStorage).filter(k => k.includes('auth-token')).length")
    landed = await settle(page, "/manage")
    rep.record("auth", "logout clears the session and re-locks protected pages", stored == 0 and landed.startswith("/auth"), f"stored={stored} landed={landed}")
    rep.record("auth", "logged-out token is revoked by the backend", tok is not None and tok in backend.revoked, "token not revoked" if tok else "no token captured", kind="app" if tok else "env")
    await close_ctx(ctx, "admin-session", bad(n, rep.rows))

    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "expired")
    page = await ctx.new_page()
    await sign_in(page, USERS["admin"])
    await page.wait_for_timeout(3000)
    backend.expire_all()
    landed = await settle(page, "/security")
    try:  # the sign-in redirect happens after the session check, which can outlast network idle
        await page.wait_for_url(lambda u: "/security" not in u, timeout=10000)
        await page.wait_for_timeout(1500)
    except Exception:
        pass
    landed = page.url[len(APP):] or "/"
    rep.record("auth", "expired session (no refresh) cannot open protected pages", landed.startswith("/auth"), landed)
    await page.screenshot(path=str(OUT / "expired.png"))
    await close_ctx(ctx, "expired", bad(n, rep.rows))

    # --- Authorization by role
    for who in ("viewer", "editor"):
        n = len(rep.rows)
        ctx = await new_ctx(browser, backend, f"role-{who}")
        page = await ctx.new_page()
        await sign_in(page, USERS[who])
        await page.wait_for_timeout(3000)
        # /manage is the shared role-holder area (read-only for viewers); admin sections must be absent.
        landed = await settle(page, "/manage")
        body = await page.locator("main").inner_text()
        admin_bits = [t for t in ("People & access", "Radar settings", "Governance", "Data safety") if t in body]
        rep.record("authz", f"{who} sees no admin sections in Manage", not admin_bits, f"landed={landed} visible={admin_bits}")
        await page.screenshot(path=str(OUT / f"{who}-manage.png"))
        for path in ("/security", "/monitoring"):
            landed = await settle(page, path)
            # The role check and lazy page chunk resolve after network idle on a cold dev server;
            # wait for a decisive outcome (redirect away or the refusal notice) instead of reading
            # a still-blank page. A page that never decides is recorded as a failure, not skipped.
            try:
                await page.wait_for_function(
                    """(p) => !location.pathname.startsWith(p) ||
                        /do not have access|no access/i.test(document.querySelector('main')?.innerText || '')""",
                    arg=path, timeout=20000)
            except Exception:
                pass
            landed = page.url[len(APP):] or "/"
            body = (await page.locator("main").inner_text())[:4000].lower()
            denied = (not landed.startswith(path)) or "do not have access" in body or "no access" in body
            rep.record("authz", f"{who} is refused on admin page {path}", denied, f"landed={landed} text={body[:160]!r}")
            await page.screenshot(path=str(OUT / f"{who}{path.replace('/', '-')}.png"))
        await close_ctx(ctx, f"role-{who}", bad(n, rep.rows))

    # --- Excel/CSV import through the real screen (editor); nothing may be written without confirm
    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "import")
    page = await ctx.new_page()
    await sign_in(page, USERS["editor"])
    await page.wait_for_url(lambda u: "/manage" in u, timeout=20000)
    # Imports live in Settings > Content > Import & backup since the Settings rebuild.
    await page.goto(f"{APP}/manage?section=import", wait_until="domcontentloaded")
    upload = page.get_by_role("button", name="Upload Excel")
    try:
        await upload.first.wait_for(timeout=20000)
        writes_before = sum(1 for m, p in backend.log if p.endswith(("/radar_import_batch", "/radar_mutate_item", "/radar_replace_all")))
        files = {
            "oversized.csv": ("name,quadrant,ring\n" + "x" * (6 * 1024 * 1024)).encode(),
            "malformed.xlsx": b"PK\x03\x04 this is not a real workbook" + bytes(range(256)) * 20,
            "empty.csv": b"",
        }
        for fname, data in files.items():
            path = OUT / fname
            path.write_bytes(data)
            await page.locator('input[type=file][aria-label="Upload Excel"]').set_input_files(str(path))
            await page.wait_for_timeout(2500)
            alert = page.locator('p[role="alert"].text-destructive')
            text = (await alert.first.inner_text()) if await alert.count() else ""
            expected = {"oversized.csv": "limit is 5 MB"}.get(fname)
            refused = bool(text) and (expected is None or expected in text)
            rep.record("import", f"import screen refuses {fname} with an error message", refused, text[:200] or "no error shown")
            await page.screenshot(path=str(OUT / f"import-{fname}.png"))
        formula = OUT / "formula.csv"
        formula.write_text('name,quadrant,ring\n"=HYPERLINK(""https://evil.example"",""x"")",tools,adopt\n')
        await page.locator('input[type=file][aria-label="Upload Excel"]').set_input_files(str(formula))
        await page.wait_for_timeout(2500)
        await page.screenshot(path=str(OUT / "import-formula.png"))
        writes_after = sum(1 for m, p in backend.log if p.endswith(("/radar_import_batch", "/radar_mutate_item", "/radar_replace_all")))
        rep.record("import", "rejected or previewed files write nothing until confirmed", writes_after == writes_before, f"writes={writes_after - writes_before}")
        stored = sql("select count(*) from public.radar_items where data::text like '%HYPERLINK%' and data::text not like '%''=HYPERLINK%'")
        rep.record("import", "no live formula reaches stored radar items", stored == 0, f"rows={stored}")
    except Exception as e:
        rep.record("import", "import screen reachable for editor", False, repr(e)[:200], kind="env")
    await close_ctx(ctx, "import", bad(n, rep.rows))

    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "import-viewer")
    page = await ctx.new_page()
    await sign_in(page, USERS["viewer"])
    # Viewers (no edit right) land on the home page after sign-in, not /manage; open the screen directly.
    await page.wait_for_url(lambda u: "/auth" not in u, timeout=20000)
    await settle(page, "/manage?section=import")
    await page.wait_for_timeout(3000)
    rep.record("import", "viewer gets no import control (unauthorized import)", await page.get_by_role("button", name="Upload Excel").count() == 0)
    await close_ctx(ctx, "import-viewer", bad(n, rep.rows))

    # --- Unsafe redirects
    n = len(rep.rows)
    ctx = await new_ctx(browser, backend, "redirect")
    page = await ctx.new_page()
    await settle(page, "/auth?to=https%3A%2F%2Fevil.example%2F")
    await sign_in(page, USERS["admin"])
    await page.wait_for_timeout(4000)
    rep.record("regression", "sign-in ignores an external ?to= redirect", page.url.startswith(APP), page.url)
    await close_ctx(ctx, "redirect", bad(n, rep.rows))

    rep.record("safety", "browser never contacted a host outside the app and fake backend", not backend.foreign, ", ".join(backend.foreign[:5]))


# ---------------------------------------------------------------- API (isolated app server, unreachable real backend)
def api_suite():
    s = requests.Session()

    def call(method, path, **kw):
        kw.setdefault("timeout", 20)
        kw.setdefault("allow_redirects", False)
        return s.request(method, APP + path, **kw)

    def never_ok(name, r, area="api"):
        rep.record(area, name, not (200 <= r.status_code < 300), f"HTTP {r.status_code}")

    # HTTP method restrictions
    for path, method in [("/api/public/track", "GET"), ("/api/public/track", "PUT"), ("/api/public/client-error", "GET"),
                         ("/api/public/csp-report", "DELETE"), ("/api/public/v1/technologies", "POST"),
                         ("/api/public/jobs/health-checks", "GET"), ("/api/public/jobs/weekly-digest", "GET")]:
        r = call(method, path)
        want = (404, 405) if method == "GET" else (405,)
        rep.record("api", f"{method} {path} is refused ({'/'.join(map(str, want))})", r.status_code in want and "<html" not in r.text[:200].lower(), f"HTTP {r.status_code} {r.text[:120]!r}")

    # Missing / invalid authentication on scheduled jobs (cron-auth fails closed)
    for job in ("health-checks", "weekly-digest", "team-webhooks", "ai-monthly-review", "committee-reminders"):
        r = call("POST", f"/api/public/jobs/{job}")
        rep.record("api", f"job {job} without credentials is rejected", r.status_code in (401, 403), f"HTTP {r.status_code}")
        r = call("POST", f"/api/public/jobs/{job}", headers={"authorization": "Bearer not-the-secret"})
        rep.record("api", f"job {job} with an invalid secret is rejected", r.status_code in (401, 403), f"HTTP {r.status_code}")

    # Origin validation / CSRF on browser-write endpoints. The endpoint answers 204 either way (it
    # reveals nothing), so the control is checked by its effect: refused reports store nothing.
    same = {"origin": APP, "content-type": "application/json"}
    stored = lambda: sql("select coalesce(sum(occurrences),0) from public.ops_error_groups") or 0
    valid = json.dumps({"kind": "error", "message": "e2e positive control", "route": "/"})
    base = stored()
    for origin in ("https://evil.example", "null", APP.replace("http://", "https://"), APP + "0"):
        call("POST", "/api/public/client-error", headers={**same, "origin": origin}, data=valid)
    call("POST", "/api/public/client-error", headers={"content-type": "application/json"}, data=valid)
    call("POST", "/api/public/client-error", headers=same, data="{not json")
    call("POST", "/api/public/client-error", headers=same, data=json.dumps({"kind": "error", "message": "x" * 20000, "route": "/"}))
    call("POST", "/api/public/client-error", headers=same, data=json.dumps({"kind": "error", "message": "x", "route": "/", "evil": 1}))
    rep.record("api", "client-error stores nothing for bad Origin, missing Origin, malformed, oversized or unknown-field bodies", stored() == base, f"before={base} after={stored()}")
    r = call("POST", "/api/public/client-error", headers=same, data=valid)
    rep.record("api", "client-error positive control: a valid same-origin report is stored", stored() > base, f"HTTP {r.status_code} stored={stored()}", kind="env")
    r = call("POST", "/api/public/track", headers={**same, "origin": "https://evil.example"}, data=json.dumps({"kind": "view"}))
    never_ok("track never accepts a cross-origin write", r)

    # Invalid payloads and size limits
    r = call("POST", "/api/public/track", headers=same, data="x" * 50000)
    never_ok("track never accepts an oversized body", r)
    r = call("GET", "/api/public/v1/technologies/" + "a" * 500)
    rep.record("api", "over-long technology id is answered 404 before any lookup", r.status_code == 404, f"HTTP {r.status_code}")

    # CORS: public reads allow any origin but never credentials
    r = call("OPTIONS", "/api/public/v1/technologies", headers={"origin": "https://other.example", "access-control-request-method": "GET"})
    creds = r.headers.get("access-control-allow-credentials", "").lower()
    rep.record("api", "public API preflight never allows credentials", creds != "true", f"credentials={creds or 'absent'}")
    r = call("OPTIONS", "/api/public/track", headers={"origin": "https://evil.example", "access-control-request-method": "POST"})
    rep.record("api", "track grants no cross-origin CORS", r.headers.get("access-control-allow-origin") not in ("*", "https://evil.example"), str(r.headers.get("access-control-allow-origin")))

    # Unauthorized server-function calls (no bearer) and secret leakage in responses/bundles
    home = call("GET", "/")
    html = home.text
    leaked = [m for m in ("service_role", "SUPABASE_SERVICE_ROLE_KEY", "sb_secret_", "LOVABLE_API_KEY=", "GROQ_API_KEY=", "OPENROUTER_API_KEY=") if m in html]
    rep.record("regression", "home page HTML exposes no secrets", not leaked, ",".join(leaked))
    rep.record("regression", "HTML responses are no-store with a CSP", "no-store" in home.headers.get("cache-control", "") and "script-src" in home.headers.get("content-security-policy", ""), f"cache={home.headers.get('cache-control')}")
    r = call("GET", "/api/public/does-not-exist")
    rep.record("regression", "unknown API path leaks no stack trace", "at " not in r.text[:2000] or r.status_code == 404, f"HTTP {r.status_code}")


# ---------------------------------------------------------------- database-level regressions (real grants + RLS)
def db_suite():
    admin, editor, viewer, other = (USERS[k] for k in ("admin", "editor", "viewer", "other"))

    def denied(name, body, user, area="authz"):
        """Passes when the statement errors, or (for DML wrapped as a count) affects zero rows."""
        try:
            out = sql(body, claims_for(user) if user else {"role": "anon"}, "authenticated" if user else "anon")
            rep.record(area, name, out == 0, f"statement succeeded (result={out})")
        except SqlError as e:
            rep.record(area, name, True, str(e))

    # Privilege escalation
    denied("viewer cannot promote themselves via user_roles", f"with x as (update public.user_roles set role='admin' where user_id={literal(viewer.id)} returning 1) select count(*) from x", viewer, "regression")
    rows = sql(f"select role from public.user_roles where user_id={literal(viewer.id)}")
    rep.record("regression", "viewer role is unchanged after escalation attempt", rows == "viewer", json.dumps(rows))
    denied("editor cannot insert an admin role row", f"insert into public.user_roles(user_id,role) values ({literal(editor.id)},'admin')", editor, "regression")
    denied("editor cannot grant security viewers", f"select public.security_viewer_grant({literal(other.id)}::uuid)", editor)

    # Admin-only operations and unauthorized RPCs
    denied("viewer cannot write radar items (RPC)", "select public.radar_mutate_item('upsert', '{\"id\":\"x\",\"name\":\"X\",\"quadrant\":\"tools\",\"ring\":\"adopt\"}'::jsonb, null, 'e2e', 'manage')", viewer)
    denied("viewer cannot run an import", "select public.radar_import_batch('append', '[]'::jsonb, 'e2e')", viewer)
    denied("editor cannot run a full replace (admin only)", "select public.radar_replace_all('[]'::jsonb, 'e2e')", editor)
    denied("anon cannot write radar_items directly", "insert into public.radar_items(id) values ('anon-x')", None)
    denied("authenticated cannot write radar_items directly", "insert into public.radar_items(id) values ('auth-x')", editor)
    denied("anon cannot read admin activity", "select count(*) from public.admin_activity", None)
    denied("viewer cannot read the security audit", "select public.security_summary(now()-interval '1 day', now())", viewer)

    # Every function anon may execute must be on the reviewed public allowlist.
    anon_fns = sql("""select coalesce(json_agg(p.proname order by p.proname),'[]') from pg_proc p
      join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and has_function_privilege('anon', p.oid, 'EXECUTE') and p.prokind='f'""") or []
    allowed = set(json.loads((Path(__file__).parent / "anon-functions.json").read_text()))
    extra = sorted(set(anon_fns) - allowed)
    rep.record("regression", "anon can execute only reviewed public functions", not extra, ", ".join(extra[:20]))

    # IDOR / cross-account: owner-only rows stay private
    try:
        sql(f"insert into public.saved_views(owner_id,name,shared) values ({literal(other.id)},'mine',false)", claims_for(other), "authenticated")
        seen = sql("select count(*) from public.saved_views", claims_for(viewer), "authenticated")
        rep.record("regression", "a user cannot read another user's saved views (IDOR)", seen == 0, f"visible={seen}")
        denied("a user cannot change another user's saved view", f"with x as (update public.saved_views set name='x' where owner_id={literal(other.id)} returning 1) select count(*) from x", viewer, "regression")
        changed = sql(f"select count(*) from public.saved_views where name='x'")
        rep.record("regression", "cross-account update changed nothing", changed == 0, f"changed={changed}")
    except SqlError as e:
        rep.record("regression", "saved views fixture", False, str(e), kind="env")
    seen = sql("select count(*) from public.notifications", claims_for(viewer), "authenticated")
    mine = sql(f"select count(*) from public.notifications where user_id={literal(viewer.id)}")
    rep.record("regression", "notifications are readable only by their recipient", seen == mine, f"visible={seen} own={mine}")

    # Import: all-or-nothing rollback + validation + formula payloads rejected server-side
    before = sql("select count(*) from public.radar_items")
    bad_batch = json.dumps([{"id": "ok-1", "name": "Ok", "quadrant": "tools", "ring": "adopt"},
                            {"id": "bad-2", "name": "x" * 500, "quadrant": "tools", "ring": "adopt"}])
    denied("import with one invalid row is refused", f"select public.radar_import_batch('append', {literal(bad_batch)}::jsonb, 'e2e')", admin, "import")
    after = sql("select count(*) from public.radar_items")
    rep.record("import", "refused import rolls back every row", before == after, f"before={before} after={after}")
    evil = json.dumps({"id": "f-1", "name": "Formula", "quadrant": "tools", "ring": "adopt", "links": ["javascript:alert(1)"]})
    denied("server rejects non-https links in item writes", f"select public.radar_mutate_item('upsert', {literal(evil)}::jsonb, null, 'e2e', 'manage')", admin, "import")


async def main():
    seed_users()
    backend = FakeBackend()
    backend.serve()
    db_suite()
    api_suite()
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        try:
            await browser_suite(browser, backend)
        except Exception as e:  # an aborted scenario is a failure, recorded with its cause
            rep.record("env", "browser suite aborted", False, repr(e)[:300], kind="env")
        finally:
            await browser.close()
    ok = rep.write()
    (OUT / "console.log").write_text("\n".join(CONSOLE))
    (OUT / "backend.log").write_text("\n".join(f"{m} {p}" for m, p in backend.log))
    if not ok:
        print("--- console (tail)\n" + "\n".join(CONSOLE[-40:]))
        print("--- backend (tail)\n" + "\n".join(f"{m} {p}" for m, p in backend.log[-60:]))
    print("E2E security suite " + ("passed" if ok else "FAILED") + f" ({sum(r['ok'] for r in rep.rows)}/{len(rep.rows)})")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    asyncio.run(main())
