"""Customer UX review capture: the REAL app (ManageShell, SiteHeader, Archy launcher, AssistantChat)
on the disposable DB + local backend stand-in, with a synthetic local /api/assistant transport.
x phone (375x812) / desktop (1366x900), plus a short phone (375x600). Records a matrix of
measured outcomes (overflow, small targets, clipping, contrast, reachability) and screenshots.
Writes only the disposable DB and this browser's storage; no hosted traffic, no paid AI."""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/security"))
from fixtures import APP, FakeBackend, USERS, seed_users, sql
from playwright.async_api import async_playwright

OUT = Path("/tmp/browser/customer-ux-review")
OUT.mkdir(parents=True, exist_ok=True)
AUTH_KEY = "sb-e2e-isolated-local-auth-token"
FAV = "settings-favorite-sections-v1:"
COMBOS = [("en", 375, 812, "phone"), ("en", 1366, 900, "desktop")]
MATRIX: list[dict] = []
FAILS: list[str] = []

AUDIT = r"""(sel)=>{
 const root=sel?document.querySelector(sel):document.body; if(!root) return {missing:true};
 const vw=innerWidth,vh=innerHeight; const cv=document.createElement('canvas').getContext('2d');
 const rgb=c=>{cv.clearRect(0,0,1,1);cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
 const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const bgOf=el=>{for(let e=el;e;e=e.parentElement){const c=rgb(getComputedStyle(e).backgroundColor);if(c[3]>0.5)return c}return rgb(getComputedStyle(document.body).backgroundColor)};
 const ratio=el=>{const fg=rgb(getComputedStyle(el).color),bg=bgOf(el);const a=lum(fg),b=lum(bg);return +((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2)};
 const name=el=>(el.getAttribute('aria-label')||el.textContent||el.getAttribute('title')||'').trim().replace(/\s+/g,' ').slice(0,48);
 const small=[],off=[],trunc=[],lowContrast=[];
 for(const el of root.querySelectorAll('button,a[href],select,textarea,input,summary,[role=button]')){
  const r=el.getBoundingClientRect(); if(!r.width||!r.height) continue; if(getComputedStyle(el).visibility==='hidden') continue;
  if(r.bottom<0||r.top>vh) continue;
  if(r.width<24||r.height<24) small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  if(r.right>vw+1||r.left<-1) off.push(name(el));
 }
 for(const el of root.querySelectorAll('.truncate,[class*=line-clamp]')){ if(el.scrollWidth>el.clientWidth+1) trunc.push(`${name(el)}${el.title||el.closest('[title],[aria-label]')?' (named)':''}`) }
 for(const el of root.querySelectorAll('p,span,label,summary,h1,h2,h3,li,button,a')){
  if(!el.childNodes.length||![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())) continue;
  const r=el.getBoundingClientRect(); if(!r.width||r.bottom<0||r.top>vh) continue; const cs=getComputedStyle(el); if(cs.visibility==='hidden'||+cs.opacity<0.6) continue;
  if(el.closest('[disabled],[aria-disabled=true]')) continue;
  const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&+cs.fontWeight>=700); const k=ratio(el);
  if(k<(big?3:4.5)) lowContrast.push(`${name(el)} ${k}`);
 }
 return {overflowX:document.documentElement.scrollWidth>vw+1,dir:document.documentElement.dir,lang:document.documentElement.lang,small:[...new Set(small)].slice(0,12),offscreen:off.slice(0,8),truncated:trunc.slice(0,8),lowContrast:[...new Set(lowContrast)].slice(0,10)};
}"""

HIT = r"""(sel)=>{const el=document.querySelector(sel); if(!el) return {present:false};
 const r=el.getBoundingClientRect(); const x=r.left+r.width/2,y=r.top+r.height/2; const top=document.elementFromPoint(x,y);
 return {present:true,inViewport:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth,hittable:!!top&&(top===el||el.contains(top)),w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),bottom:Math.round(r.bottom)}}"""


def check(cond, label):
    if not cond:
        FAILS.append(label)
    return bool(cond)


async def snap(page, name, combo, notes=None, sel=None):
    path = OUT / f"{combo}-{name}.png"
    await page.screenshot(path=str(path))
    audit = await page.evaluate(AUDIT, sel)
    row = {"combo": combo, "state": name, "screenshot": str(path), **audit, **(notes or {})}
    MATRIX.append(row)
    check(not audit.get("overflowX"), f"{combo} {name}: horizontal overflow")
    return row


async def settled(page):
    for _ in range(160):
        busy = await page.locator('[aria-busy="true"]').count()
        text = await page.locator("main").inner_text()
        if text.strip() and not busy and "Loading your settings" not in text and "Checking access" not in text:
            return
        await asyncio.sleep(0.25)
    raise AssertionError("Settings did not settle")


async def main():
    seed_users()
    # A second synthetic admin lets the review demote the first one (the last admin is protected).
    sql(f"update public.user_roles set role='admin' where user_id='{USERS['other'].id}'")
    backend = FakeBackend()
    server = backend.serve()
    errors: list[str] = []
    transport = {"delay": 0.0, "kind": "ok", "calls": 0, "fallback": 0}

    async def ws_route(ws):
        if ws.url.startswith(APP.replace("http", "ws")):
            ws.connect_to_server()
        else:
            await ws.close()

    async def assistant_route(route):
        transport["calls"] += 1
        await asyncio.sleep(transport["delay"])
        ev = lambda e: "data: " + json.dumps(e) + "\n\n"
        if transport["kind"] == "error":
            body = ev({"type": "status", "phase": "generating"})  # ends early: surfaced error, no fallback
        else:
            body = ev({"type": "status", "phase": "generating"}) + ev({"type": "status", "phase": "finalizing"}) + ev(
                {"type": "done", "result": {"ok": True, "reply": "Synthetic settled answer about Kubernetes.", "refs": [], "evidence": True, "logId": None, "latencyMs": 10, "remainingToday": -1}}
            )
        try:
            await route.fulfill(status=200, headers={"Content-Type": "text/event-stream"}, body=body)
        except Exception:
            pass  # request was stopped by the user

    async def serverfn_watch(route):
        if route.request.method == "POST" and "requestId" in (route.request.post_data or "") and "messages" in (route.request.post_data or ""):
            transport["fallback"] += 1
            return await route.abort()
        await backend.handle(route)

    async def open_as(browser, account, lang, w, h):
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
            [AUTH_KEY, backend.issue(USERS[account]), lang],
        )
        return context, page

    async def ar(page, s):
        return await page.evaluate("async s=>{const {UI_AR}=await import('/src/lib/i18n-ui-ar.ts');return UI_AR[s]||s}", s)

    async def T(page, lang, s):
        return s if lang == "en" else await ar(page, s)

    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            for lang, w, h, kind in COMBOS:
                combo = f"{lang}-{kind}-{w}x{h}"
                # ---------------- Settings favorites ----------------
                sql(f"update public.user_roles set role='admin' where user_id='{USERS['admin'].id}'")
                context, page = await open_as(browser, "admin", lang, w, h)
                await page.evaluate("k=>localStorage.removeItem(k)", FAV + USERS["admin"].id)
                await page.goto(APP + "/manage", wait_until="domcontentloaded")
                await page.locator("[data-settings-style]").wait_for()
                await settled(page)
                empty = await T(page, lang, "No pinned sections yet. Open a section and choose Pin section.")
                pinned = page.locator("[data-pinned-shortcuts]")
                check(empty in await pinned.inner_text(), f"{combo}: empty state text")
                await pinned.scroll_into_view_if_needed()
                await snap(page, "settings-landing-empty", combo)

                await page.goto(APP + "/manage?section=branding", wait_until="domcontentloaded")
                await page.locator("#site-title").wait_for()
                await settled(page)
                pin_label = await T(page, lang, "Pin section")
                unpin_label = await T(page, lang, "Unpin section")
                pin = page.locator("main header").get_by_role("button", name=pin_label, exact=True)
                # Keyboard discovery: Tab from the search box until the Pin button has focus.
                await page.locator("input[type=search], [role=combobox]").first.focus()
                tabs = 0
                for tabs in range(1, 60):
                    await page.keyboard.press("Tab")
                    if await pin.evaluate("e=>e===document.activeElement"):
                        break
                focus_style = await pin.evaluate("e=>{const s=getComputedStyle(e);return {outline:s.outlineStyle+' '+s.outlineWidth,shadow:s.boxShadow!=='none'}}")
                hit = await page.evaluate(HIT, "main header button[aria-pressed]")
                check(await pin.evaluate("e=>e===document.activeElement"), f"{combo}: Pin reachable by Tab")
                check(focus_style["shadow"] or "none" not in focus_style["outline"], f"{combo}: Pin focus visible")
                await snap(page, "settings-section-pin-focused", combo, {"tabsToPin": tabs, "focus": focus_style, "pinButton": hit})
                await page.keyboard.press("Enter")
                await page.locator("main header").get_by_role("button", name=unpin_label, exact=True).wait_for()
                if kind == "desktop":
                    star = page.locator("aside li").filter(has=page.locator("a[href*='section=appearance']")).get_by_role("button")
                    star_box = await star.bounding_box()
                    await star.click()
                    check(await star.get_attribute("aria-pressed") == "true", f"{combo}: sidebar star pins")
                    clipped = await page.evaluate("()=>[...document.querySelectorAll('aside .truncate')].map(e=>[e.textContent,e.title===e.textContent,e.scrollWidth>e.clientWidth])")
                    check(clipped and all(t for _, t, _ in clipped), f"{combo}: every sidebar name keeps its full text as a tooltip")
                    clipped = [[n, cut] for n, _, cut in clipped if cut]
                    MATRIX.append({"combo": combo, "state": "sidebar-star", "size": star_box, "label": await star.get_attribute("aria-label"), "truncatedNames": clipped})
                    await page.locator("aside").screenshot(path=str(OUT / f"{combo}-settings-sidebar-stars.png"))
                await page.goto(APP + "/manage", wait_until="domcontentloaded")
                await settled(page)
                await pinned.get_by_role("link").first.wait_for()
                await pinned.scroll_into_view_if_needed()
                await snap(page, "settings-landing-pinned", combo, {"shortcuts": await pinned.get_by_role("link").all_inner_texts()})
                await pinned.get_by_role("link").first.click()
                await page.wait_for_url("**section=**")

                # Eight-pin limit feedback.
                visible_ids = await page.evaluate(
                    "()=>[...document.querySelectorAll('aside a[href*=\"section=\"]')].map(o=>new URL(o.href).searchParams.get('section')).filter(Boolean)"
                )
                visible_ids = [i for i in dict.fromkeys(visible_ids) if i != "branding"][:8]
                await page.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))", [FAV + USERS["admin"].id, visible_ids])
                await page.goto(APP + "/manage?section=branding", wait_until="domcontentloaded")
                await page.locator("#site-title").wait_for()
                await settled(page)
                await page.locator("main header").get_by_role("button", name=pin_label, exact=True).click()
                await page.locator("[data-pin-limit]").wait_for()
                lim = await page.evaluate(HIT, "[data-pin-limit]")
                await snap(page, "settings-pin-limit", combo, {"limitNotice": lim, "limitText": await page.locator("[data-pin-limit]").inner_text()})

                # Dirty draft + leave guard via the navigation this viewport offers.
                title = page.locator("#site-title")
                original = await title.input_value()
                await title.fill(original + " review draft")
                await page.locator("div[role=region].fixed").wait_for()
                bar_buttons = await page.evaluate(
                    "()=>[...document.querySelectorAll('div[role=region].fixed button')].map(b=>{const r=b.getBoundingClientRect();const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {name:b.textContent.trim(),hittable:!!t&&(t===b||b.contains(t))}})"
                )
                toasts = await page.evaluate("()=>[...document.querySelectorAll('[data-sonner-toast]')].map(t=>Math.round(t.getBoundingClientRect().top))")
                await snap(page, "settings-dirty-bar", combo, {"saveBarButtons": bar_buttons, "toastTops": toasts})
                check(bar_buttons and all(b["hittable"] for b in bar_buttons), f"{combo}: Save/Discard not covered while the pin-limit notice shows")
                if kind == "desktop":
                    await page.locator("aside a[href*='section=appearance']").click()
                else:
                    await page.locator("main select").first.select_option("appearance")
                dialog = page.get_by_role("alertdialog")
                await dialog.wait_for()
                await snap(page, "settings-leave-guard", combo, {"dialog": await page.evaluate(HIT, "[role=alertdialog]")})
                await dialog.get_by_role("button", name=await T(page, lang, "Cancel"), exact=True).click()
                check("section=branding" in page.url and await title.input_value() == original + " review draft", f"{combo}: Cancel keeps draft")
                await page.locator("div[role=region].fixed").get_by_role("button", name=await T(page, lang, "Discard"), exact=True).click()
                check(await title.input_value() == original, f"{combo}: Discard restores")

                # Hidden pins: stored admin-only pins after a role change count toward the limit.
                editor_known = await page.evaluate(
                    "async()=>{const m=await import('/src/lib/manage-sections.ts');return m.visibleSections({signedIn:true,isAdmin:false,canEdit:true,allowed:()=>true}).map(s=>s.id)}"
                )
                all_admin = await page.evaluate(
                    "()=>[...new Set([...document.querySelectorAll('aside a[href*=section]')].map(o=>new URL(o.href).searchParams.get('section')))]"
                )
                admin_only = [i for i in all_admin if i not in editor_known][:8]
                check(len(admin_only) == 8, f"{combo}: eight admin-only sections available for the hidden-pin review")
                await page.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))", [FAV + USERS["admin"].id, admin_only])
                sql(f"update public.user_roles set role='editor' where user_id='{USERS['admin'].id}'")
                await page.goto(APP + "/manage", wait_until="domcontentloaded")
                await page.locator("[data-settings-style]").wait_for()
                await settled(page)
                editor_ids = await page.evaluate(
                    "()=>[...document.querySelectorAll('aside a[href*=\"section=\"]')].map(o=>new URL(o.href).searchParams.get('section')).filter(Boolean)"
                )
                editor_ids = list(dict.fromkeys(editor_ids))
                hidden_visible = [i for i in admin_only if i in editor_ids]
                target = next((i for i in editor_ids if i not in admin_only), None)
                landing_text = await pinned.inner_text()
                await pinned.scroll_into_view_if_needed()
                await snap(page, "settings-editor-hidden-pins-landing", combo, {"editorSections": editor_ids, "storedPinsVisibleToEditor": hidden_visible, "pinnedText": landing_text})
                if target:
                    await page.goto(APP + f"/manage?section={target}", wait_until="domcontentloaded")
                    await page.locator("[data-settings-style]").wait_for()
                    await settled(page)
                    await page.locator("main header").get_by_role("button", name=pin_label, exact=True).click()
                    await asyncio.sleep(0.4)
                    notice = await page.locator("[data-pin-limit]").all_inner_texts()
                    pressed = await page.locator("main header button[aria-pressed]").get_attribute("aria-pressed")
                    links = " ".join(await page.evaluate("()=>[...document.querySelectorAll('a[href]')].map(a=>a.href)"))
                    check(pressed == "true" and not notice, f"{combo}: hidden pins do not block a visible pin")
                    await snap(page, "settings-editor-hidden-pins-section", combo, {"target": target, "notice": notice, "pinned": pressed,
                               "hiddenLinks": [i for i in admin_only if i not in editor_ids and f"section={i}" in links]})
                stored = await page.evaluate("k=>JSON.parse(localStorage.getItem(k))", FAV + USERS["admin"].id)
                check(all(i in stored for i in admin_only), f"{combo}: hidden pins kept in storage")
                await page.goto(APP + "/manage", wait_until="domcontentloaded")
                await settled(page)
                note = await page.locator("[data-hidden-pins]").all_inner_texts()
                check(len(note) == 1 and "8" in note[0], f"{combo}: hidden pin count explained on landing")
                check(not [i for i in admin_only if await page.locator(f"a[href*='section={i}']").count()], f"{combo}: no link to hidden sections")
                await pinned.scroll_into_view_if_needed()
                await snap(page, "settings-editor-hidden-pins-after", combo, {"stored": stored, "note": note, "shortcuts": await pinned.get_by_role("link").all_inner_texts()})
                sql(f"update public.user_roles set role='admin' where user_id='{USERS['admin'].id}'")
                await page.goto(APP + "/manage", wait_until="domcontentloaded")
                await settled(page)
                restored = await pinned.get_by_role("link").count()
                check(restored == len(stored) and await page.locator("[data-hidden-pins]").count() == 0, f"{combo}: restored access shows all kept pins")
                MATRIX.append({"combo": combo, "state": "hidden-pins-restored", "shortcutCount": restored})
                await page.evaluate("k=>localStorage.removeItem(k)", FAV + USERS["admin"].id)

                # ---------------- Assistant ----------------
                P = f"radar-assistant-v1:{USERS['admin'].id}"
                S = f"radar-assistant-v1:session:{USERS['admin'].id}"
                PREF = f"radar-assistant-storage-v1:{USERS['admin'].id}"
                kept = [{"id": "kept-1", "role": "user", "content": "Saved browser question"}]
                sess = [{"id": "sess-1", "role": "user", "content": "Session-only question"}]
                await page.goto(APP + "/", wait_until="domcontentloaded")
                await page.evaluate(
                    "([p,s,pref,a,b])=>{localStorage.setItem(p,JSON.stringify(a));sessionStorage.setItem(s,JSON.stringify(b));localStorage.removeItem(pref)}",
                    [P, S, PREF, kept, sess],
                )
                await page.reload(wait_until="domcontentloaded")
                launcher = page.locator(".archy-body[role=button]")
                await launcher.wait_for()
                await asyncio.sleep(1.5)
                lb = await launcher.bounding_box()
                await snap(page, "assistant-launcher", combo, {"launcher": lb, "label": await launcher.get_attribute("aria-label")})
                await launcher.click()
                panel = page.locator("[data-assistant-panel]")
                await panel.wait_for()
                await panel.get_by_text("Saved browser question", exact=True).wait_for()
                await snap(page, "assistant-panel-idle", combo, {"panel": await page.evaluate(HIT, "[data-assistant-panel]")}, "[data-assistant-panel]")
                summary = panel.locator("details summary")
                await summary.click()
                select = panel.locator("details select")
                await select.wait_for()
                sel_text = await select.evaluate("s=>s.options[s.selectedIndex].text")
                send_hit = await page.evaluate(HIT, "[data-assistant-panel] textarea")
                await snap(page, "assistant-storage-open", combo, {"selected": sel_text, "textarea": send_hit}, "[data-assistant-panel]")
                before = (await page.evaluate("k=>localStorage.getItem(k)", P), await page.evaluate("k=>sessionStorage.getItem(k)", S))
                await select.select_option("session")
                await panel.get_by_text("Session-only question", exact=True).wait_for()
                check(await panel.get_by_text("Saved browser question", exact=True).count() == 0, f"{combo}: session view excludes kept")
                await select.select_option("persistent")
                await panel.get_by_text("Saved browser question", exact=True).wait_for()
                after = (await page.evaluate("k=>localStorage.getItem(k)", P), await page.evaluate("k=>sessionStorage.getItem(k)", S))
                check(before == after, f"{combo}: switching writes nothing")

                # Busy (session mode) with storage details open.
                await select.select_option("session")
                transport["delay"], transport["kind"] = 3.5, "ok"
                await panel.locator("textarea").fill("Review question in session mode")
                await panel.locator("textarea").press("Enter")
                await panel.locator("details select[disabled]").wait_for()
                stop_hit = await page.evaluate(HIT, "[data-assistant-panel] .border-t.p-2 button")
                busy_hint = await panel.locator("p[role=status]").first.inner_text()
                await snap(page, "assistant-busy-storage-open", combo, {"stop": stop_hit, "busyHint": busy_hint,
                           "selectDisabled": await select.is_disabled(), "newConversationDisabled": await panel.locator("button").nth(0).is_disabled()}, "[data-assistant-panel]")
                await panel.get_by_role("button", name=await T(page, lang, "Close assistant panel"), exact=True).click()
                await asyncio.sleep(0.5)
                await launcher.click()
                await panel.locator("[role=status][aria-live=polite]").wait_for()
                await snap(page, "assistant-reopened-busy", combo, None, "[data-assistant-panel]")
                await panel.get_by_text("Synthetic settled answer about Kubernetes.").wait_for(timeout=15000)
                await snap(page, "assistant-completed", combo, None, "[data-assistant-panel]")
                s_raw = await page.evaluate("k=>sessionStorage.getItem(k)", S)
                p_raw = await page.evaluate("k=>localStorage.getItem(k)", P)
                check("Review question in session mode" in s_raw and "Review question" not in (p_raw or ""), f"{combo}: session answer not copied to persistent")

                # Stop.
                transport["delay"] = 5
                await panel.locator("textarea").fill("Question to stop")
                await panel.locator("textarea").press("Enter")
                stop = panel.get_by_role("button", name=await T(page, lang, "Stop answer and cancel request"), exact=True)
                await stop.click()
                await panel.get_by_role("button", name=await T(page, lang, "Send"), exact=True).wait_for()
                await panel.get_by_text(await T(page, lang, "Stopped. No answer was added for this question."), exact=True).wait_for()
                await snap(page, "assistant-after-stop", combo, None, "[data-assistant-panel]")

                # Error.
                transport["delay"], transport["kind"] = 0.3, "error"
                await panel.locator("textarea").fill("Question that fails")
                await panel.locator("textarea").press("Enter")
                await panel.locator("p.text-destructive").wait_for()
                await snap(page, "assistant-error", combo, {"error": await panel.locator("p.text-destructive").inner_text()}, "[data-assistant-panel]")
                transport["kind"] = "ok"

                # Reload: preference and both histories survive.
                await page.reload(wait_until="domcontentloaded")
                await launcher.click()
                await panel.locator("details summary").click()
                check(await panel.locator("details select").input_value() == "session", f"{combo}: preference survives reload")
                await panel.get_by_text("Review question in session mode", exact=True).wait_for()
                await panel.locator("details select").select_option("persistent")
                await panel.get_by_text("Saved browser question", exact=True).wait_for()
                check(await panel.get_by_text("Review question in session mode", exact=True).count() == 0, f"{combo}: persistent excludes session after reload")

                # Storage warning (damaged session record) with details open.
                await page.evaluate("s=>sessionStorage.setItem(s,'{damaged')", S)
                await panel.locator("details select").select_option("session")
                warn = panel.locator("p[role=status]").filter(has_text=await T(page, lang, "Browser storage is unavailable. New messages will remain only while this page stays open."))
                await warn.wait_for()
                warn_ta = await page.evaluate(HIT, "[data-assistant-panel] textarea")
                check(warn_ta.get("hittable"), f"{combo}: input reachable with storage warning and details open")
                await snap(page, "assistant-storage-warning", combo, {"textarea": warn_ta}, "[data-assistant-panel]")
                check(await page.evaluate("s=>sessionStorage.getItem(s)", S) == "{damaged", f"{combo}: damaged record untouched")
                await page.evaluate("s=>sessionStorage.removeItem(s)", S)
                await context.unroute_all(behavior="ignoreErrors")
                await context.close()

            # Short phone viewports: storage help expanded while busy; input and Stop must stay reachable.
            for lang in ("en",):
                for h in (600, 540):
                    combo = f"{lang}-short-375x{h}"
                    context, page = await open_as(browser, "admin", lang, 375, h)
                    await page.goto(APP + "/", wait_until="domcontentloaded")
                    launcher = page.locator(".archy-body[role=button]")
                    await launcher.wait_for()
                    await launcher.click()
                    panel = page.locator("[data-assistant-panel]")
                    await panel.wait_for()
                    await panel.locator("details summary").click()
                    idle = await page.evaluate(HIT, "[data-assistant-panel] textarea")
                    check(idle.get("hittable"), f"{combo}: input reachable with storage help open")
                    await snap(page, "assistant-short-storage-open", combo, {"textarea": idle, "panel": await page.evaluate(HIT, "[data-assistant-panel]")}, "[data-assistant-panel]")
                    transport["delay"], transport["kind"] = 4, "ok"
                    await panel.locator("textarea").fill("Short viewport question")
                    await panel.locator("textarea").press("Enter")
                    await panel.locator("details select[disabled]").wait_for()
                    stop_hit = await page.evaluate(HIT, "[data-assistant-panel] .border-t.p-2 button")
                    ta = await page.evaluate(HIT, "[data-assistant-panel] textarea")
                    await snap(page, "assistant-short-busy-storage-open", combo, {"stop": stop_hit, "textarea": ta}, "[data-assistant-panel]")
                    check(stop_hit.get("inViewport") and stop_hit.get("hittable"), f"{combo}: Stop reachable while busy with storage help open")
                    check(ta.get("inViewport") and ta.get("hittable"), f"{combo}: input visible while busy with storage help open")
                    help_box = await page.evaluate("()=>{const d=document.querySelector('[data-assistant-panel] details');return {scrollable:d.scrollHeight>d.clientHeight,h:d.clientHeight}}")
                    MATRIX.append({"combo": combo, "state": "short-details-box", **help_box})
                    await panel.get_by_text("Synthetic settled answer about Kubernetes.").wait_for(timeout=15000)
                    await context.unroute_all(behavior="ignoreErrors")
                    await context.close()
            await browser.close()
    finally:
        server.shutdown()
        (OUT / "matrix.json").write_text(json.dumps({"matrix": MATRIX, "fails": FAILS, "errors": errors, "transport": transport, "foreign": backend.foreign}, indent=1, ensure_ascii=False))
    print(json.dumps({"fails": FAILS, "errors": errors[:5], "fallback": transport["fallback"], "foreign": backend.foreign[:5]}, ensure_ascii=False))
    assert not errors, errors
    assert transport["fallback"] == 0
    assert not backend.foreign, backend.foreign
    assert not FAILS, FAILS
    print("customer UX review capture complete: disposable DB, synthetic assistant transport only")


asyncio.run(main())
