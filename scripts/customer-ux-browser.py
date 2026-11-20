"""Customer UX acceptance: real ManageShell on a disposable DB plus real AssistantChat with
synthetic account/public data and a delayed local transport. No hosted writes or paid AI."""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e2e/security"))
from fixtures import APP, FakeBackend, USERS, seed_users, sql
from playwright.async_api import async_playwright

OUT = Path("/tmp/browser/customer-ux")
OUT.mkdir(parents=True, exist_ok=True)
AUTH_KEY = "sb-e2e-isolated-local-auth-token"

ASSISTANT_HTML = """<html><body><div id="app"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
</script><script type="module">
import '/src/styles.css';
import React from '/node_modules/.vite/deps/react.js';
import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import {AssistantChat} from '/src/components/AssistantChat.tsx';
document.documentElement.lang='en';document.documentElement.dir='ltr';
window.accountId=new URLSearchParams(location.search).get('account')||'synthetic-viewer';window.stops=0;window.fallbacks=0;window.requests=0;window.settled=false;window.earlyAnswer=false;
const realFetch=window.fetch.bind(window);
window.fetch=async(url,options)=>{
 if(url!='/api/assistant')return realFetch(url,options);
 window.requests++;window.settled=false;
 const chunks=[];
 const body=new ReadableStream({start(c){
  const emit=e=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(e)+'\\n\\n'));
  const timers=[];
  options.signal.addEventListener('abort',()=>{timers.forEach(clearTimeout);window.stops++;c.error(new DOMException('Stopped','AbortError'));},{once:true});
  timers.push(setTimeout(()=>emit({type:'text',text:'Kubernetes [Kubernetes] is recommended.'}),100));
  timers.push(setTimeout(()=>emit({type:'status',phase:'generating'}),250));
  timers.push(setTimeout(()=>{window.settled=true;emit({type:'done',result:{ok:true,reply:'Kubernetes [Kubernetes] is recommended.',refs:[{id:'k',name:'Kubernetes',href:'/tech/k',ring:'adopt'}],evidence:true,logId:null,latencyMs:1500,remainingToday:3}});c.close();},1800));
 }});
 return new Response(body,{headers:{'Content-Type':'text/event-stream'}});
};
new MutationObserver(()=>{if(document.querySelector('[data-assistant-panel]')?.textContent.includes('Kubernetes [Kubernetes]')&&!window.settled)window.earlyAnswer=true;}).observe(document.body,{subtree:true,childList:true,characterData:true});
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(AssistantChat));
</script></body></html>"""


async def settled(page):
    for _ in range(160):
        busy = await page.locator('[aria-busy="true"]').count()
        text = await page.locator("main").inner_text()
        if text.strip() and not busy and "Loading your settings" not in text and "Checking access" not in text:
            return
        await asyncio.sleep(0.25)
    raise AssertionError("Settings did not settle")


async def settings_suite(browser):
    seed_users()
    sql(f"update public.user_roles set role='admin' where user_id='{USERS['other'].id}'")
    backend = FakeBackend()
    server = backend.serve()
    errors = []

    async def ws_route(ws):
        if ws.url.startswith(APP.replace("http", "ws")):
            ws.connect_to_server()
        else:
            await ws.close()

    async def open_as(account, lang="en", width=1280):
        context = await browser.new_context(viewport={"width": width, "height": 1000})
        context.set_default_timeout(45000)
        await context.route("**/*", backend.handle)
        await context.route_web_socket("**/*", ws_route)
        page = await context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        await page.goto(APP + "/auth", wait_until="domcontentloaded")
        await page.evaluate(
            "([key,session,lang])=>{localStorage.setItem(key,JSON.stringify(session));localStorage.setItem('radar-lang',lang)}",
            [AUTH_KEY, backend.issue(USERS[account]), lang],
        )
        return context, page

    async def switch_account(page, account):
        await page.evaluate(
            "([key,session])=>localStorage.setItem(key,JSON.stringify(session))",
            [AUTH_KEY, backend.issue(USERS[account])],
        )
        await page.goto(APP + "/manage", wait_until="domcontentloaded")
        await page.locator("[data-settings-style]").wait_for()
        await settled(page)

    async def open_branding(page):
        await page.goto(APP + "/manage?section=branding", wait_until="domcontentloaded")
        await page.locator("#site-title").wait_for()
        await settled(page)

    async def pin_with_keyboard(page, label):
        button = page.get_by_role("button", name=label, exact=True)
        await button.focus()
        await button.press("Enter")
        pressed = page.locator("#manage-section").locator("xpath=preceding-sibling::header[1]").locator("button[aria-pressed='true']")
        await pressed.wait_for()
        assert await pressed.count() == 1
        assert await page.locator("div[role=region].fixed").count() == 0

    try:
        # Persistence, reload, toggle, dirty-draft isolation and keyboard operation.
        context, page = await open_as("admin")
        await open_branding(page)
        await pin_with_keyboard(page, "Pin section")
        await page.goto(APP + "/manage", wait_until="domcontentloaded")
        await settled(page)
        pinned = page.locator("[data-pinned-shortcuts]")
        await pinned.get_by_role("link", name="Branding & About", exact=True).wait_for()
        await page.reload(wait_until="domcontentloaded")
        await settled(page)
        await pinned.get_by_role("link", name="Branding & About", exact=True).wait_for()
        await pinned.get_by_role("link", name="Branding & About", exact=True).click()
        await page.locator("#site-title").wait_for()
        unpin = page.get_by_role("button", name="Unpin section", exact=True)
        await unpin.focus()
        await unpin.press("Space")
        assert await page.get_by_role("button", name="Pin section", exact=True).get_attribute("aria-pressed") == "false"
        await pin_with_keyboard(page, "Pin section")
        title = page.locator("#site-title")
        original = await title.input_value()
        await title.fill(original + " synthetic draft")
        bar = page.locator("div[role=region].fixed")
        await bar.wait_for()
        await page.get_by_role("button", name="Unpin section", exact=True).click()
        await page.get_by_role("button", name="Pin section", exact=True).click()
        assert await title.input_value() == original + " synthetic draft"
        assert await bar.count() == 1
        assert await page.get_by_role("alertdialog").count() == 0
        await bar.get_by_role("button", name="Discard", exact=True).click()
        assert await title.input_value() == original
        print("PASS Settings pin reload/toggle/keyboard and no interference with dirty drafts")

        # Dirty-navigation guard: pinning never navigates, while leaving a dirty section through the
        # shared section links still asks first. Cancel keeps the draft; Leave discards it.
        await title.fill(original + " guarded draft")
        await bar.wait_for()
        await page.get_by_role("button", name="Unpin section", exact=True).click()
        await page.get_by_role("button", name="Pin section", exact=True).click()
        assert await page.get_by_role("alertdialog").count() == 0
        assert "section=branding" in page.url
        side = page.locator("aside").get_by_role("link", name="Appearance", exact=True)
        await side.click()
        dialog = page.get_by_role("alertdialog")
        await dialog.wait_for()
        assert "Leave without saving them?" in await dialog.inner_text()
        await page.screenshot(path=str(OUT / "settings-en-1280-dirty-guard.png"))
        await dialog.get_by_role("button", name="Cancel", exact=True).click()
        await dialog.wait_for(state="detached")
        assert "section=branding" in page.url
        assert await title.input_value() == original + " guarded draft"
        assert await bar.count() == 1
        await side.click()
        await dialog.wait_for()
        await dialog.get_by_role("button", name="Leave without saving", exact=True).click()
        await page.wait_for_url("**section=appearance**")
        await open_branding(page)
        assert await page.locator("#site-title").input_value() == original
        assert await page.locator("div[role=region].fixed").count() == 0
        print("PASS Settings dirty-navigation guard: pin toggle stays put, Cancel keeps draft, Leave discards")

        # Limit: a ninth pin is refused with feedback and none of the eight stored pins is evicted.
        eight = await page.evaluate(
            "async()=>{const {MANAGE_SECTIONS}=await import('/src/lib/manage-sections.ts');return MANAGE_SECTIONS.map(s=>s.id).filter(id=>id!=='branding')}"
        )
        candidates = []
        for sid in eight:
            if await page.locator(f"aside a[href*='section={sid}']").count():
                candidates.append(sid)
        assert len(candidates) >= 8, candidates
        eight = candidates[:8]
        await page.evaluate(
            "([key,ids])=>localStorage.setItem(key,JSON.stringify(ids))",
            ["settings-favorite-sections-v1:" + USERS["admin"].id, eight],
        )
        await open_branding(page)
        await page.get_by_role("button", name="Pin section", exact=True).click()
        limit = page.locator("[data-pin-limit]")
        await limit.wait_for()
        assert "You can pin up to 8 sections" in await limit.inner_text()
        assert await page.get_by_role("button", name="Pin section", exact=True).get_attribute("aria-pressed") == "false"
        stored = await page.evaluate(
            "key=>JSON.parse(localStorage.getItem(key))", "settings-favorite-sections-v1:" + USERS["admin"].id
        )
        assert stored == eight, stored
        assert await page.locator("div[role=region].fixed").count() == 0
        await page.screenshot(path=str(OUT / "settings-en-1280-pin-limit.png"))
        await page.evaluate(
            "key=>localStorage.setItem(key,JSON.stringify(['branding']))", "settings-favorite-sections-v1:" + USERS["admin"].id
        )
        print("PASS Settings ninth pin refused with feedback; all eight existing pins preserved")

        # Account isolation: two synthetic admins see only their own pins.
        await switch_account(page, "other")
        assert "Branding & About" not in await pinned.inner_text()
        await page.goto(APP + "/manage?section=appearance", wait_until="domcontentloaded")
        await page.get_by_role("button", name="Pin section", exact=True).wait_for()
        await settled(page)
        await pin_with_keyboard(page, "Pin section")
        await page.goto(APP + "/manage", wait_until="domcontentloaded")
        await settled(page)
        assert "Appearance" in await pinned.inner_text()
        assert "Branding & About" not in await pinned.inner_text()
        await switch_account(page, "admin")
        assert "Branding & About" in await pinned.inner_text()
        assert "Appearance" not in await pinned.inner_text()
        keys = await page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('settings-favorite-sections-v1:')).sort()")
        assert len(keys) == 2, keys
        print("PASS Settings pins are isolated between signed-in accounts")

        # Permission loss hides the stored pin immediately without deleting it or granting access.
        sql(f"update public.user_roles set role='viewer' where user_id='{USERS['admin'].id}'")
        await page.goto(APP + "/manage?section=branding", wait_until="domcontentloaded")
        await page.locator("[data-settings-style]").wait_for()
        await settled(page)
        assert await page.locator("#site-title").count() == 0
        assert "Branding & About" not in await pinned.inner_text()
        assert await page.locator("a[href*='section=branding']").count() == 0
        sql(f"update public.user_roles set role='admin' where user_id='{USERS['admin'].id}'")
        await page.goto(APP + "/manage", wait_until="domcontentloaded")
        await settled(page)
        await pinned.get_by_role("link", name="Branding & About", exact=True).wait_for()
        print("PASS Permission loss filters stored pins; restoring access restores the shortcut")
        await context.unroute_all(behavior="ignoreErrors")
        await context.close()

        # Narrow layout, labels, empty state and keyboard toggling.
        for lang in ("en",):
            context, page = await open_as("admin", lang, 375)
            await page.goto(APP + "/manage", wait_until="domcontentloaded")
            await page.locator("[data-settings-style]").wait_for()
            await settled(page)
            empty = "No pinned sections yet. Open a section and choose Pin section."
            pin_label = "Pin section"
            unpin_label = "Unpin section"
            pinned = page.locator("[data-pinned-shortcuts]")
            assert empty in await pinned.inner_text()
            await open_branding(page)
            await pin_with_keyboard(page, pin_label)
            await page.get_by_role("button", name=unpin_label, exact=True).focus()
            await page.keyboard.press("Space")
            await page.get_by_role("button", name=pin_label, exact=True).focus()
            await page.keyboard.press("Enter")
            # Limit feedback at 375px; the eight stored pins are kept.
            fav_key = "settings-favorite-sections-v1:" + USERS["admin"].id
            await page.evaluate("([key,ids])=>localStorage.setItem(key,JSON.stringify(ids))", [fav_key, eight])
            await open_branding(page)
            await page.get_by_role("button", name=pin_label, exact=True).click()
            limit_text = "You can pin up to 8 sections"
            assert limit_text in await page.locator("[data-pin-limit]").inner_text()
            assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))", fav_key) == eight
            assert not await page.evaluate("document.documentElement.scrollWidth>innerWidth+1")
            await page.screenshot(path=str(OUT / f"settings-{lang}-375-pin-limit.png"))
            await page.evaluate("key=>localStorage.setItem(key,JSON.stringify(['branding']))", fav_key)
            await page.goto(APP + "/manage", wait_until="domcontentloaded")
            await page.locator("[data-settings-style]").wait_for()
            await settled(page)
            await pinned.get_by_role("link").first.wait_for()
            assert await page.evaluate("document.documentElement.dir") == "ltr"
            assert not await page.evaluate("document.documentElement.scrollWidth>innerWidth+1")
            await page.screenshot(path=str(OUT / f"settings-{lang}-375-pins.png"))
            print(f"PASS Settings {lang} 375px pins, empty state and keyboard")
            await context.unroute_all(behavior="ignoreErrors")
            await context.close()

        # Storage denial stays nonfatal, leaves the in-memory pin usable and creates no site draft.
        context, page = await open_as("admin", "en", 375)
        await open_branding(page)
        await page.evaluate(
            "()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('settings-favorite-sections-v1:'))throw new DOMException('denied','QuotaExceededError');return original.call(this,k,v)}}"
        )
        await page.get_by_role("button", name="Pin section", exact=True).click()
        await page.get_by_text("Browser storage is unavailable. Pins will last only while this page stays open.", exact=True).wait_for()
        assert await page.get_by_role("button", name="Unpin section", exact=True).get_attribute("aria-pressed") == "true"
        assert await page.locator("div[role=region].fixed").count() == 0
        print("PASS Settings storage failure is announced and does not create a dirty draft")
        await context.unroute_all(behavior="ignoreErrors")
        await context.close()
        assert not errors, errors
    finally:
        server.shutdown()


async def assistant_context(browser, lang="en", width=1280):
    context = await browser.new_context(viewport={"width": width, "height": 1000})
    context.set_default_timeout(20000)
    blocked = []

    async def handle(route):
        url = route.request.url
        if not url.startswith("http://localhost:8080"):
            blocked.append(url)
            return await route.abort()
        path = url.split("?")[0]
        modules = {
            "/src/lib/auth.tsx": "export const useAuth=()=>({user:{id:window.accountId},loading:false});",
            "/src/lib/i18n.tsx": "const fill=(s,v)=>s.replace(/\\{(\\w+)\\}/g,(_,k)=>v&&k in v?String(v[k]):'{'+k+'}');export const useI18n=()=>({tx:(s,v)=>fill(s,v),tl:(s)=>s,fmtDate:()=>'synthetic date'});",
            "/src/lib/radar-store.tsx": "export const useRadarStore=()=>({items:[{id:'k',name:'Kubernetes',quadrant:'tools',ring:'adopt',history:[{date:'2026-11-14'}]}],categories:[{id:'tools',name:'Tools & DevOps'}]});",
            "/src/integrations/supabase/client.ts": "export const supabase={auth:{getSession:async()=>({data:{session:{access_token:'synthetic-test-only',user:{id:window.accountId}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};",
            "/src/lib/assistant.functions.ts": "export const askAssistant=async()=>{window.fallbacks++;return {ok:false,error:'synthetic fallback'}};export const rateAnswer=async()=>({ok:true});",
            "/src/components/AiUsagePolicy.tsx": "export const AiUsagePolicy=()=>null;",
            "/src/components/archy/ArchyGuide.tsx": "import React from '/node_modules/.vite/deps/react.js';export const ArchyGuide=({onToggle})=>React.createElement('button',{onClick:onToggle,'aria-label':'Archy'},'Archy');",
        }
        if path.endswith("/customer-ux-assistant"):
            return await route.fulfill(content_type="text/html", body=ASSISTANT_HTML)
        for suffix, body in modules.items():
            if path.endswith(suffix):
                return await route.fulfill(content_type="application/javascript", body=body)
        if "/node_modules/@tanstack/react-start/dist/esm/index.js" in path:
            return await route.fulfill(content_type="application/javascript", body="export const useServerFn=(fn)=>fn;")
        if "/node_modules/@tanstack/react-router/dist/esm/index.dev.js" in path:
            return await route.fulfill(content_type="application/javascript", body="export const useLocation=()=>({pathname:'/'});")
        await route.continue_()

    await context.route("**/*", handle)
    page = await context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    await page.goto("http://localhost:8080/customer-ux-assistant?lang=" + lang, wait_until="domcontentloaded")
    return context, page, errors, blocked


async def assistant_suite(browser):
    # Close hides only; reopening shows both ongoing and completed requests. Stop aborts without retry.
    context, page, errors, blocked = await assistant_context(browser)
    await page.get_by_role("button", name="Archy", exact=True).click()
    panel = page.locator("[data-assistant-panel]")
    await panel.get_by_role("button", name="Which technologies are overdue for review on the radar?", exact=True).click()
    await page.get_by_text("Writing the answer…", exact=True).wait_for()
    assert await page.get_by_role("button", name="New conversation", exact=True).is_disabled()
    await page.get_by_text("Close keeps this request running. Stop cancels it.", exact=True).wait_for()
    close = page.get_by_role("button", name="Close assistant panel", exact=True)
    await close.focus()
    await close.press("Enter")
    assert await panel.count() == 0
    await asyncio.sleep(0.4)
    await page.get_by_role("button", name="Archy", exact=True).click()
    await page.get_by_text("Writing the answer…", exact=True).wait_for()
    await page.get_by_role("button", name="Close assistant panel", exact=True).click()
    await asyncio.sleep(2)
    await page.get_by_role("button", name="Archy", exact=True).click()
    await page.get_by_text("Kubernetes [Kubernetes] is recommended.", exact=True).wait_for()
    assert await page.evaluate("window.requests") == 1
    assert not await page.evaluate("window.earlyAnswer")
    await page.get_by_role("button", name="New conversation", exact=True).click()
    await panel.get_by_role("button", name="Which technologies are overdue for review on the radar?", exact=True).click()
    await page.get_by_text("Writing the answer…", exact=True).wait_for()
    await page.get_by_role("button", name="Stop answer and cancel request", exact=True).click()
    await page.get_by_role("button", name="Send", exact=True).wait_for()
    assert await page.evaluate("window.stops") == 1
    assert await page.evaluate("window.fallbacks") == 0
    assert await page.get_by_text("Kubernetes [Kubernetes] is recommended.", exact=True).count() == 0
    print("PASS Assistant Close/reopen ongoing+completed, busy guard, Stop without retry, settled answers only")
    await context.unroute_all(behavior="ignoreErrors")
    await context.close()
    assert not errors and not blocked, (errors, blocked)

    # Storage switching keeps two distinct histories: nothing is copied, removed or overwritten.
    context, page, errors, blocked = await assistant_context(browser, "en", 375)
    P = "radar-assistant-v1:synthetic-viewer"
    S = "radar-assistant-v1:session:synthetic-viewer"
    PREF = "radar-assistant-storage-v1:synthetic-viewer"
    kept = [{"id": "old-saved", "role": "user", "content": "Previously saved question"}]
    sess = [{"id": "sess-saved", "role": "user", "content": "Earlier session-only question"}]
    await page.evaluate(
        "([p,s,a,b])=>{localStorage.setItem(p,JSON.stringify(a));sessionStorage.setItem(s,JSON.stringify(b))}",
        [P, S, kept, sess],
    )
    get_local = lambda key: page.evaluate("k=>localStorage.getItem(k)", key)
    get_session = lambda key: page.evaluate("k=>sessionStorage.getItem(k)", key)
    panel = page.locator("[data-assistant-panel]")

    async def open_panel():
        await page.get_by_role("button", name="Archy", exact=True).click()
        await panel.wait_for()
        await page.get_by_text("Conversation storage", exact=True).click()
        return page.get_by_label("Future storage for this account", exact=True)

    async def ask(text):
        await page.get_by_label("Assistant question", exact=True).fill(text)
        await page.get_by_role("button", name="Send", exact=True).click()
        await page.get_by_text("Writing the answer…", exact=True).wait_for()
        assert await storage.is_disabled()
        await panel.get_by_text("Finish or stop the current answer before changing storage.").wait_for()
        await panel.get_by_role("button", name="Send", exact=True).wait_for(timeout=10000)

    await page.reload(wait_until="domcontentloaded")
    storage = await open_panel()
    await panel.get_by_text("Previously saved question", exact=True).wait_for()
    assert await panel.get_by_text("Earlier session-only question", exact=True).count() == 0
    before_local, before_session = await get_local(P), await get_session(S)

    # persistent -> session: shows the session record; switching writes to neither record.
    await storage.select_option("session")
    await panel.get_by_text("Earlier session-only question", exact=True).wait_for()
    assert await panel.get_by_text("Previously saved question", exact=True).count() == 0
    await asyncio.sleep(0.3)
    assert await get_local(P) == before_local and await get_session(S) == before_session

    # Busy request in session mode: storage choice is locked; the answer lands in the session record.
    await ask("Tell me about Kubernetes")
    session_raw = await get_session(S)
    assert "sess-saved" in session_raw and "Tell me about Kubernetes" in session_raw
    assert "old-saved" not in session_raw
    assert await get_local(P) == before_local
    assert not await page.evaluate("window.earlyAnswer")

    # session -> persistent: shows the kept record; session-only messages are never copied over.
    await storage.select_option("persistent")
    await panel.get_by_text("Previously saved question", exact=True).wait_for()
    assert await panel.get_by_text("Tell me about Kubernetes", exact=True).count() == 0
    await asyncio.sleep(0.3)
    assert await get_local(P) == before_local
    assert "Tell me about Kubernetes" in await get_session(S)

    # Subsequent writes go only to the selected record.
    await ask("Persistent follow-up")
    local_raw = await get_local(P)
    assert "old-saved" in local_raw and "Persistent follow-up" in local_raw
    assert "Tell me about Kubernetes" not in local_raw and "Earlier session-only" not in local_raw
    assert "Persistent follow-up" not in await get_session(S)

    # Reload: each mode reopens its own record and the chosen preference is restored.
    await page.reload(wait_until="domcontentloaded")
    storage = await open_panel()
    assert await storage.input_value() == "persistent"
    await panel.get_by_text("Persistent follow-up", exact=True).wait_for()
    await storage.select_option("session")
    await panel.get_by_text("Tell me about Kubernetes", exact=True).wait_for()
    await page.reload(wait_until="domcontentloaded")
    storage = await open_panel()
    assert await storage.input_value() == "session"
    await panel.get_by_text("Tell me about Kubernetes", exact=True).wait_for()
    assert await panel.get_by_text("Persistent follow-up", exact=True).count() == 0
    print("PASS Assistant persistent<->session switching keeps distinct histories across busy requests, writes and reloads")

    # Account change: another account sees none of these records and has its own default preference.
    viewer_local, viewer_session = await get_local(P), await get_session(S)
    await page.goto("http://localhost:8080/customer-ux-assistant?lang=en&account=synthetic-other", wait_until="domcontentloaded")
    storage = await open_panel()
    assert await storage.input_value() == "persistent"
    assert await panel.get_by_text("Previously saved question", exact=True).count() == 0
    assert await panel.get_by_text("Tell me about Kubernetes", exact=True).count() == 0
    await storage.select_option("session")
    assert await panel.get_by_text("Tell me about Kubernetes", exact=True).count() == 0
    assert await get_local(P) == viewer_local and await get_session(S) == viewer_session
    assert await get_local(PREF) == "session"
    await storage.select_option("persistent")
    print("PASS Assistant account change keeps each account's histories and storage preference separate")

    # Failed or damaged reads never lead to an empty or replacement write.
    await page.goto("http://localhost:8080/customer-ux-assistant?lang=en", wait_until="domcontentloaded")
    await page.evaluate("s=>sessionStorage.setItem(s,'{damaged')", S)
    await page.reload(wait_until="domcontentloaded")
    storage = await open_panel()
    notice = "Browser storage is unavailable. New messages will remain only while this page stays open."
    await panel.get_by_text(notice, exact=True).wait_for()
    await ask("Typed after damaged read")
    await asyncio.sleep(0.3)
    assert await get_session(S) == "{damaged"
    await storage.select_option("persistent")
    await panel.get_by_text("Persistent follow-up", exact=True).wait_for()
    await page.evaluate(
        "s=>{const original=Storage.prototype.getItem;window.__restoreGet=()=>Storage.prototype.getItem=original;Storage.prototype.getItem=function(k){if(k===s)throw new DOMException('denied','SecurityError');return original.call(this,k)}}",
        S,
    )
    await storage.select_option("session")
    await panel.get_by_text(notice, exact=True).wait_for()
    await page.evaluate("()=>{window.__restoreGet()}")
    await asyncio.sleep(0.3)
    assert await get_session(S) == "{damaged"
    assert await get_local(P) == viewer_local
    print("PASS Assistant failed/damaged reads are never replaced by empty or in-memory history")

    # Preference write failure is announced; neither record is removed.
    await storage.select_option("persistent")
    await page.evaluate(
        "pref=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===pref)throw new DOMException('denied','QuotaExceededError');return original.call(this,k,v)}}",
        PREF,
    )
    await storage.select_option("session")
    await panel.get_by_text(notice, exact=True).wait_for()
    assert await get_local(P) == viewer_local
    assert await get_session(S) == "{damaged"
    assert not await page.evaluate("document.documentElement.scrollWidth>innerWidth")
    await page.screenshot(path=str(OUT / "assistant-en-375-storage-failure.png"))
    print("PASS Assistant preference storage failure is announced without removing any history")
    await context.unroute_all(behavior="ignoreErrors")
    await context.close()
    assert not errors and not blocked, (errors, blocked)


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=True)
        try:
            await settings_suite(browser)
            await assistant_suite(browser)
        finally:
            await browser.close()
    print("customer UX acceptance complete: disposable DB and synthetic local assistant only")


asyncio.run(main())
