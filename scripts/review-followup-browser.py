"""Follow-up review checks on the REAL app (SiteHeader + AssistantChat) against the disposable DB
and the local backend stand-in, with a synthetic local /api/assistant transport.

1) Site name in the header: the hosted branding (read-only: "Tech Radar" / "رادار التقنية" with a
   logo), the disposable DB's own synthetic title and long titles, at 375x812 and 1366x900 in
   EN and AR. The title must never be cut off mid-line: it either fits or ends in an ellipsis, the
   full name stays available (link name + title attribute) and nothing overflows sideways.
2) Assistant Stop notice scoped to its storage record: Stop in one record, switch to the other
   non-empty record (both directions) -> no stale "Stopped" note; switching back does not revive it.
   Short phones keep the question box and Send/Stop reachable with storage help open.
Writes only the disposable DB (restored at the end) and this browser's storage; no hosted traffic."""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/security"))
from fixtures import APP, FakeBackend, USERS, literal, seed_users, sql
from playwright.async_api import async_playwright

OUT = Path("/tmp/browser/review-followup")
OUT.mkdir(parents=True, exist_ok=True)
AUTH_KEY = "sb-e2e-isolated-local-auth-token"
COMBOS = [("en", 375, 812, "phone"), ("en", 1366, 900, "desktop")]
# A wide synthetic PNG logo (3:1), matching the hosted site's logo-plus-title layout.
def _logo():
    import base64, io
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (300, 100), (15, 118, 110))
    ImageDraw.Draw(im).ellipse((20, 20, 80, 80), fill=(153, 246, 228))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


LOGO = _logo()
MATRIX: list[dict] = []
FAILS: list[str] = []

HEADER = r"""()=>{
 const link=document.querySelector('header a[href="/"]'); const t=link&&link.querySelector('.brand-title-motion');
 if(!t) return {missing:true};
 const box=t.parentElement.getBoundingClientRect(), r=t.getBoundingClientRect(), cs=getComputedStyle(t);
 const lh=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.25;
 const lines=Math.round(r.height/lh);
 const ellipsis=cs.textOverflow==='ellipsis'&&t.scrollWidth>t.clientWidth+1;
 // Clamped only if the unclamped text (same width) is really taller; glyph overhang is not a clamp.
 const natural=(()=>{const c=t.cloneNode(true);c.removeAttribute('class');c.style.cssText=`position:absolute;visibility:hidden;display:block;width:${r.width}px;font:${cs.font};line-height:${cs.lineHeight};letter-spacing:${cs.letterSpacing};white-space:${cs.whiteSpace};overflow-wrap:${cs.overflowWrap}`;t.parentElement.appendChild(c);const h=c.getBoundingClientRect().height;c.remove();return h})();
 const clamp=cs.webkitLineClamp&&cs.webkitLineClamp!=='none'&&natural>r.height+2;
 const clippedByBox=r.bottom>box.bottom+1||r.top<box.top-1;
 const cutText=!ellipsis&&!clamp&&(t.scrollWidth>t.clientWidth+1||t.scrollHeight>t.clientHeight+1);
 const lr=link.getBoundingClientRect(); const vw=innerWidth;
 const sib=[...document.querySelectorAll('header button,header input')].filter(e=>{const b=e.getBoundingClientRect();return b.width&&b.height&&b.top<lr.bottom&&b.bottom>lr.top&&!link.contains(e)});
 const overlaps=sib.filter(e=>{const b=e.getBoundingClientRect();return b.left<lr.right-1&&b.right>lr.left+1}).map(e=>e.getAttribute('aria-label')||e.textContent.trim());
 return {text:t.textContent,titleAttr:t.getAttribute('title'),linkName:(link.getAttribute('aria-label')||link.textContent).trim(),
  lines,ellipsis,clamp,clippedByBox,cutText,fontSize:cs.fontSize,titleBox:[Math.round(r.width),Math.round(r.height)],brandBox:[Math.round(box.width),Math.round(box.height)],
  overlaps,overflowX:document.documentElement.scrollWidth>vw+1,dir:document.documentElement.dir,headerH:Math.round(document.querySelector('header').getBoundingClientRect().height),lineHeight:cs.lineHeight,textOverflow:cs.textOverflow,whiteSpace:cs.whiteSpace,scroll:[t.scrollWidth,t.clientWidth,t.scrollHeight,t.clientHeight]}
}"""

HIT = r"""(sel)=>{const el=document.querySelector(sel); if(!el) return {present:false};
 const r=el.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; const top=document.elementFromPoint(x,y);
 return {present:true,inViewport:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth,hittable:!!top&&(top===el||el.contains(top))}}"""


def check(cond, label):
    if not cond:
        FAILS.append(label)
    return bool(cond)


async def main():
    seed_users()
    original = sql("select value::text from public.radar_config where key='settings'")
    original_raw = json.dumps(original) if not isinstance(original, str) else original
    synthetic = (original or {}).get("title") if isinstance(original, dict) else None
    synthetic_ar = (original or {}).get("titleAr") if isinstance(original, dict) else None
    titles = [
        ("hosted", "Tech Radar", "رادار التقنية", LOGO),
        ("synthetic", synthetic or "Technology Radar", synthetic_ar or "", (original or {}).get("logo") if isinstance(original, dict) else ""),
        ("long", "Enterprise Architecture Technology Radar and Governance Portal", "رادار تقنيات البنية المؤسسية وبوابة الحوكمة والمراجعة", LOGO),
        ("long-nologo", "Enterprise Architecture Technology Radar and Governance Portal", "رادار تقنيات البنية المؤسسية وبوابة الحوكمة والمراجعة", ""),
    ]
    backend = FakeBackend()
    server = backend.serve()
    errors: list[str] = []
    transport = {"delay": 0.0, "calls": 0, "fallback": 0}

    async def ws_route(ws):
        if ws.url.startswith(APP.replace("http", "ws")):
            ws.connect_to_server()
        else:
            await ws.close()

    async def assistant_route(route):
        transport["calls"] += 1
        await asyncio.sleep(transport["delay"])
        ev = lambda e: "data: " + json.dumps(e) + "\n\n"
        body = ev({"type": "status", "phase": "generating"}) + ev({"type": "status", "phase": "finalizing"}) + ev(
            {"type": "done", "result": {"ok": True, "reply": "Synthetic settled answer.", "refs": [], "evidence": True, "logId": None, "latencyMs": 10, "remainingToday": -1}}
        )
        try:
            await route.fulfill(status=200, headers={"Content-Type": "text/event-stream"}, body=body)
        except Exception:
            pass  # stopped by the user

    async def serverfn_watch(route):
        if route.request.method == "POST" and "requestId" in (route.request.post_data or "") and "messages" in (route.request.post_data or ""):
            transport["fallback"] += 1
            return await route.abort()
        await backend.handle(route)

    async def open_as(browser, lang, w, h):
        context = await browser.new_context(viewport={"width": w, "height": h})
        context.set_default_timeout(45000)
        await context.route("**/*", backend.handle)
        await context.route("**/_serverFn/**", serverfn_watch)
        await context.route("**/api/assistant", assistant_route)
        await context.route_web_socket("**/*", ws_route)
        page = await context.new_page()
        page.on("pageerror", lambda e: errors.append(f"{lang}/{w}: {e}"))
        await page.goto(APP + "/auth", wait_until="domcontentloaded")
        await page.evaluate(
            "([k,s,l])=>{localStorage.setItem(k,JSON.stringify(s));localStorage.setItem('radar-lang',l);localStorage.setItem('radar-tour-v1','done')}",
            [AUTH_KEY, backend.issue(USERS["admin"]), lang],
        )
        return context, page

    async def tr(page, lang, s):
        if lang == "en":
            return s
        return await page.evaluate("async s=>{const {UI_AR}=await import('/src/lib/i18n-ui-ar.ts');return UI_AR[s]||s}", s)

    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            # ---------------- 1) Header site name ----------------
            only = __import__("os").environ.get("FOLLOWUP_ONLY", "")
            for name, en, ar, logo in titles:
                if only and only != name:
                    continue
                sql("update public.radar_config set value=value||jsonb_build_object('title'," + literal(en) + ",'titleAr'," + literal(ar) + ",'logo'," + literal(logo or "") + ") where key='settings'")
                for lang, w, h, kind in COMBOS:
                    combo = f"{lang}-{kind}-{w}x{h}"
                    context, page = await open_as(browser, lang, w, h)
                    expected = en or ar
                    await page.goto(APP + "/", wait_until="domcontentloaded")
                    await page.locator('header a[href="/"] .brand-title-motion').filter(has_text=expected[:6]).wait_for()
                    await asyncio.sleep(0.8)
                    m = await page.evaluate(HEADER)
                    await page.locator("header").first.screenshot(path=str(OUT / f"header-{name}-{combo}.png"))
                    row = {"title": name, "combo": combo, **m, "screenshot": str(OUT / f"header-{name}-{combo}.png")}
                    # Scrolled (compact) header too.
                    await page.mouse.wheel(0, 900)
                    await asyncio.sleep(0.6)
                    s = await page.evaluate(HEADER)
                    row["scrolled"] = {k: s.get(k) for k in ("lines", "ellipsis", "clamp", "clippedByBox", "cutText", "overlaps", "overflowX")}
                    MATRIX.append(row)
                    if name in ("hosted", "synthetic"):
                        check(not m.get("ellipsis") and not m.get("clamp") and not s.get("ellipsis") and not s.get("clamp"), f"{name} {combo}: short title shown whole")
                    for label, mm in (("top", m), ("scrolled", s)):
                        check(not mm.get("missing"), f"{name} {combo} {label}: title present")
                        check(mm.get("text") == expected, f"{name} {combo} {label}: full title in DOM")
                        check(not mm.get("clippedByBox") and not mm.get("cutText"), f"{name} {combo} {label}: title not cut off mid-line")
                        check(not mm.get("overflowX"), f"{name} {combo} {label}: no horizontal overflow")
                        check(not mm.get("overlaps"), f"{name} {combo} {label}: title does not overlap header controls")
                        check(mm.get("titleAttr") == expected and expected in (mm.get("linkName") or ""), f"{name} {combo} {label}: full title accessible")
                    await context.unroute_all(behavior="ignoreErrors")
                    await context.close()
            sql("update public.radar_config set value=" + literal(original_raw) + "::jsonb where key='settings'")
            check(sql("select value::text from public.radar_config where key='settings'") == original, "settings restored exactly")

            # ---------------- 2) Stop notice scoped to its record ----------------
            for lang, w, h in [] if only else (("en", 375, 812), ("en", 1366, 900), ("en", 375, 540)):
                combo = f"{lang}-{w}x{h}"
                context, page = await open_as(browser, lang, w, h)
                P = f"radar-assistant-v1:{USERS['admin'].id}"
                S = f"radar-assistant-v1:session:{USERS['admin'].id}"
                PREF = f"radar-assistant-storage-v1:{USERS['admin'].id}"
                kept = [{"id": "kept-1", "role": "user", "content": "Saved browser question"}, {"id": "kept-2", "role": "assistant", "content": "Saved browser answer"}]
                sess = [{"id": "sess-1", "role": "user", "content": "Session-only question"}, {"id": "sess-2", "role": "assistant", "content": "Session-only answer"}]
                await page.goto(APP + "/", wait_until="domcontentloaded")
                await page.evaluate("([p,s,pref,a,b])=>{localStorage.setItem(p,JSON.stringify(a));sessionStorage.setItem(s,JSON.stringify(b));localStorage.removeItem(pref)}", [P, S, PREF, kept, sess])
                await page.reload(wait_until="domcontentloaded")
                launcher = page.locator(".archy-body[role=button]")
                await launcher.wait_for()
                await launcher.click()
                panel = page.locator("[data-assistant-panel]")
                await panel.get_by_text("Saved browser question", exact=True).wait_for()
                # Storage choice now lives behind the panel's "Assistant settings" button.
                await panel.get_by_role("button", name=await tr(page, lang, "Assistant settings"), exact=True).click()
                select = panel.get_by_label(await tr(page, lang, "Conversation storage"), exact=True)
                stopped_text = await tr(page, lang, "Stopped. No answer was added for this question.")
                stop_name = await tr(page, lang, "Stop answer and cancel request")
                send_name = await tr(page, lang, "Send")
                note = panel.get_by_text(stopped_text, exact=True)

                async def stop_in_current(question):
                    transport["delay"] = 6
                    await panel.locator("textarea").fill(question)
                    await panel.locator("textarea").press("Enter")
                    await select.and_(panel.locator("select[disabled]")).wait_for()
                    hit = await page.evaluate(HIT, f'[data-assistant-panel] button[aria-label="{stop_name}"]')
                    await panel.get_by_role("button", name=stop_name, exact=True).click()
                    await panel.get_by_role("button", name=send_name, exact=True).wait_for()
                    await note.wait_for()
                    return hit

                # persistent -> stop -> switch to session
                hit1 = await stop_in_current("Persistent question to stop")
                check(hit1.get("inViewport") and hit1.get("hittable"), f"{combo}: Stop reachable (persistent)")
                await page.screenshot(path=str(OUT / f"assistant-{combo}-stopped-persistent.png"))
                await select.select_option("session")
                await panel.get_by_text("Session-only answer", exact=True).wait_for()
                c1 = await note.count()
                check(c1 == 0, f"{combo}: no stale Stop note on session record")
                await page.screenshot(path=str(OUT / f"assistant-{combo}-switched-to-session.png"))
                # back to persistent: the transient note is not revived
                await select.select_option("persistent")
                await panel.get_by_text("Persistent question to stop", exact=True).wait_for()
                c1b = await note.count()
                check(c1b == 0, f"{combo}: Stop note not revived on return")
                # session -> stop -> switch to persistent
                await select.select_option("session")
                await panel.get_by_text("Session-only answer", exact=True).wait_for()
                hit2 = await stop_in_current("Session question to stop")
                check(hit2.get("inViewport") and hit2.get("hittable"), f"{combo}: Stop reachable (session)")
                await select.select_option("persistent")
                await panel.get_by_text("Saved browser answer", exact=True).wait_for()
                c2 = await note.count()
                check(c2 == 0, f"{combo}: no stale Stop note on persistent record")
                await page.screenshot(path=str(OUT / f"assistant-{combo}-switched-to-persistent.png"))
                ta = await page.evaluate(HIT, "[data-assistant-panel] textarea")
                check(ta.get("inViewport") and ta.get("hittable"), f"{combo}: input reachable with storage help open")
                # Histories intact and separate; nothing session-only copied into the kept record.
                p_raw = await page.evaluate("k=>localStorage.getItem(k)", P) or ""
                s_raw = await page.evaluate("k=>sessionStorage.getItem(k)", S) or ""
                check("Saved browser answer" in p_raw and "Persistent question to stop" in p_raw and "Session" not in p_raw, f"{combo}: persistent history intact, no session copy")
                check("Session-only answer" in s_raw and "Session question to stop" in s_raw and "Persistent" not in s_raw, f"{combo}: session history intact, no persistent copy")
                MATRIX.append({"assistant": combo, "stopHitPersistent": hit1, "stopHitSession": hit2, "notesAfterSwitch": [c1, c1b, c2], "textarea": ta})
                await context.unroute_all(behavior="ignoreErrors")
                await context.close()
            await browser.close()
    finally:
        try:
            sql("update public.radar_config set value=" + literal(original_raw) + "::jsonb where key='settings'")
        except Exception as e:  # noqa: BLE001
            FAILS.append(f"restore failed: {e}")
        server.shutdown()
        (OUT / "matrix.json").write_text(json.dumps({"matrix": MATRIX, "fails": FAILS, "errors": errors, "transport": transport, "foreign": backend.foreign}, indent=1, ensure_ascii=False))
    print(json.dumps({"fails": FAILS, "errors": errors[:5], "fallback": transport["fallback"], "foreign": backend.foreign[:5]}, ensure_ascii=False))
    assert not errors, errors
    assert transport["fallback"] == 0
    assert not backend.foreign, backend.foreign
    assert not FAILS, FAILS
    print("review follow-up checks complete: disposable DB, synthetic assistant transport only")


asyncio.run(main())
