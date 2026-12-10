"""UI quality gate: key pages in desktop light, desktop dark, laptop (1024 px) and phone, checked on every push.

Fails when a page has an axe WCAG 2.1 A/AA violation, scrolls sideways, has no single h1,
throws a page error, has a control smaller than 24px, has a control without a name, or (on
the phone) shows a row table (.table-stack) as a table instead of cards with column names.
Runs against the isolated app and the throwaway database only (see the .db.test.ts runner).
"""
import asyncio
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "security"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from playwright.async_api import async_playwright  # noqa: E402
from fixtures import APP, USERS, FakeBackend, seed_users, sql  # noqa: E402
from adopt_flow import go, sign_in  # noqa: E402

AXE = (Path(__file__).resolve().parents[2] / "node_modules/axe-core/axe.min.js").read_text()

ITEMS = [
    ("qa-argo", "Argo QA", "platforms", "adopt", "Approved", "Commercial", "2026-01-10"),
    ("qa-kafka", "Kafka QA", "platforms", "trial", "Pending review", "Opensource", "2099-03-01"),
    ("qa-react", "React QA", "languages", "adopt", "Approved", "Opensource", "2099-06-01"),
    ("qa-cobol", "Cobol QA", "languages", "hold", "Not approved", "Commercial", "2025-12-01"),
    ("qa-vault", "Vault QA", "tools", "assess", "Pending review", "Commercial", "2099-01-15"),
]

PAGES = [
    ("home", "/"),
    ("technologies", "/technologies"),
    ("tech-detail", "/tech/qa-argo"),
    ("compare", "/compare?ids=qa-argo,qa-kafka"),
    ("history", "/history"),
    ("dashboard", "/dashboard"),
    ("workbench", "/dashboard/technologies"),
    ("requests", "/requests"),
    ("reviews", "/reviews"),
    ("monitoring", "/monitoring"),
    ("security", "/security"),
    ("governance", "/manage/governance"),
    ("settings-technologies", "/manage?section=technologies"),
    ("settings-users", "/manage?section=users"),
    ("settings-features", "/manage?section=health&tab=features"),
    ("settings-appearance", "/manage?section=site-look&tab=look"),
    # Pages whose visible title was removed on 30 Nov 2026 (screen-reader h1 kept). Appended, so
    # the desktop-dark pass (first 8) is unchanged. A switched-off feature shows /unavailable,
    # which has its own single h1.
    ("trends", "/trends"),
    ("timeline", "/timeline"),
    ("inspector", "/inspector"),
    ("dependencies", "/dependencies"),
    ("ai-suggest", "/ai-suggest"),
    ("decisions", "/decisions"),
    ("notifications", "/notifications"),
    ("help", "/help"),
    # Added 1 Dec 2026: committee tabs, AI and usage pages, more Settings sections, public pages.
    ("committee", "/manage/committee"),
    ("committee-pipeline", "/manage/committee?tab=pipeline"),
    ("committee-decisions", "/manage/committee?tab=decisions"),
    ("committee-reports", "/manage/committee?tab=reports"),
    ("assistants", "/assistants"),
    ("usage", "/usage"),
    ("dependency-monitoring", "/dependency-monitoring"),
    ("cyber-review", "/cyber-review"),
    ("manage-report", "/manage/report"),
    ("manage-requests", "/manage/requests"),
    ("manage-integrations", "/manage/integrations"),
    ("settings-branding", "/manage?section=site-look&tab=identity"),
    ("settings-structure", "/manage?section=structure"),
    ("settings-teams", "/manage?section=users&tab=teams"),
    ("settings-permissions", "/manage?section=permissions"),
    ("settings-ai-tools", "/manage?section=ai&tab=tools"),
    ("settings-system-status", "/manage?section=health&tab=status"),
    ("settings-change-log", "/manage?section=activity&tab=log"),
    # Settings rebuild (1 Dec 2026): landing, merged tabs and an old link that redirects.
    ("settings-landing", "/manage"),
    ("settings-notifications-email", "/manage?section=notifications&tab=email"),
    ("settings-notifications-channels", "/manage?section=notifications&tab=channels"),
    ("settings-permission-changes", "/manage?section=activity&tab=permissions"),
    ("settings-monitoring", "/manage?section=health&tab=monitoring"),
    ("settings-architecture", "/manage?section=health&tab=architecture"),
    ("settings-code-map", "/manage?section=health&tab=code-map"),
    ("settings-old-link", "/manage?section=appearance"),
    ("whats-new", "/whats-new"),
    ("editions", "/editions"),
]

# Every alternative layout of the technology page and GovCom (Settings › Appearance › Page layouts).
QA_MEETING = "0a7e0000-0000-4000-8000-000000000a01"

LAYOUTS = [
    ("techPageLayout", "brief", "/tech/qa-argo"),
    ("techPageLayout", "dossier", "/tech/qa-argo"),
    ("techPageLayout", "board", "/tech/qa-argo"),
    ("govcomLayout", "mission", "/manage/committee"),
    ("govcomLayout", "boardroom", "/manage/committee"),
    # Requests page, GovCom parts and reports views (objects; the last one set stays in force).
    ("requestsLayout", {"queue": "inbox"}, "/requests?tab=review"),
    ("requestsLayout", {"queue": "board", "filters": "menu", "activity": "tabs"}, "/requests?tab=review"),
    ("requestsLayout", {"wizardSteps": "described"}, "/requests?tab=new"),
    ("govcomParts", {"team": "cards"}, "/manage/committee?tab=team"),
    ("govcomParts", {"targets": "rings"}, "/manage/committee?tab=targets"),
    ("govcomParts", {"execution": "timeline", "decisionQuarters": True}, "/manage/committee?tab=execution"),
    ("govcomParts", {"meetingSteps": "track", "attendance": "faces", "minutes": "formatted"},
     f"/manage/committee?tab=meetings&meeting={QA_MEETING}"),
    ("reportsViews", {"mix": "waffle", "quarterCompare": True}, "/manage?section=activity&tab=reports&rview=mix:waffle"),
    ("reportsViews", {"figures": "trend", "daily": "heatmap"}, "/manage?section=activity&tab=reports&rview=daily:heatmap"),
]


def set_layout(key, value):
    # Fixed test values only (no user input). Objects are stored as JSON, strings as strings.
    val = f"'{json.dumps(value)}'::jsonb" if isinstance(value, dict) else f"to_jsonb('{value}'::text)"
    sql("update public.radar_config set value = value || "
        f"jsonb_build_object('{key}', {val}) where key = 'settings'")


CHECK = """async () => {
  const r = await axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa']}});
  const vw = document.documentElement.clientWidth;
  const shown = (e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !e.closest('.sr-only,[aria-hidden=true]'); };
  // Buttons and form fields; links in running text and checkboxes in spaced rows are WCAG 2.5.8 exceptions.
  // Exempt: the radar drawing (its blips and legend are governed by the radar rules) and sliders.
  const controls = [...document.querySelectorAll('main button, main [role=button], main select, main input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range])')]
    .filter(shown).filter((e) => !e.closest('svg, [data-radar-canvas], .radar-stage, [role=slider]'));
  const small = controls.filter((e) => { const b = e.getBoundingClientRect(); return Math.min(b.width, b.height) < 23.5; })
    .slice(0, 5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height));
  // Touch screens (the phone view emulates one): buttons and tabs need a 44px tap area. An
  // absolutely placed ::before that reaches past the element (.touch-hit) counts toward it.
  const coarse = matchMedia('(pointer: coarse)').matches;
  const tap = (e) => { const b = e.getBoundingClientRect(); const p = getComputedStyle(e, '::before');
    const grow = p.content !== 'none' && p.position === 'absolute'
      ? Math.max(0, -parseFloat(p.top) || 0) + Math.max(0, -parseFloat(p.bottom) || 0) : 0;
    return b.height + grow; };
  const touchSmall = coarse ? controls.concat([...document.querySelectorAll('main [role=tab], main a.ui-button, main a.touch-hit')].filter(shown))
    .filter((e) => e.matches('button, [role=button], [role=tab], a') && tap(e) < 43.5)
    .slice(0, 5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40) + ' ' + Math.round(tap(e)) + 'px') : [];
  const name = (e) => (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title') || e.textContent || (e.labels && e.labels.length) || e.getAttribute('placeholder') || '').toString().trim();
  const unnamed = [...document.querySelectorAll('main a[href], main button, main [role=button], main select, main input:not([type=hidden])')]
    .filter(shown).filter((e) => !name(e) && !e.querySelector('img[alt]:not([alt=""]), svg[aria-label]')).slice(0, 5).map((e) => e.outerHTML.slice(0, 90));
  // Phones: every row table (.table-stack) is cards that fit the screen, with column names on cells.
  const stacked = vw < 640 ? [...document.querySelectorAll('main table.table-stack')].filter(shown) : [];
  const tables = stacked.filter((t) => getComputedStyle(t).display !== 'block' || t.getBoundingClientRect().right > vw + 1
      || ((t.tBodies[0]?.rows[0]?.cells.length ?? 0) > 2 && !t.querySelector('tbody [data-label]')))
    .slice(0, 3).map((t) => ((t.caption && t.caption.textContent) || (t.tHead && t.tHead.textContent) || 'table').trim().slice(0, 40));
  // Inside a box that clips and fits the screen (a scroll box, a visually hidden table header),
  // an element cannot widen the page, so it is not named as the cause.
  const clipped = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
    const st = getComputedStyle(a);
    if ((st.overflowX !== 'visible' || st.clipPath !== 'none') && a.getBoundingClientRect().right <= vw + 1) return true; }
    return false; };
  return {
    axe: r.violations.map((v) => v.id + ' (' + v.nodes.length + ') ' + v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')),
    // Names the innermost elements that stick out, so a sideways-scroll report says what to fix.
    hscroll: document.documentElement.scrollWidth > vw + 1 && ([...document.querySelectorAll('body *')]
      .filter((e) => shown(e) && !clipped(e) && e.getBoundingClientRect().right > vw + 1
        && ![...e.children].some((c) => c.getBoundingClientRect().right > vw + 1))
      .slice(0, 3).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).trim().split(/ +/).slice(0, 4).join('.')
        + ' ' + Math.round(e.getBoundingClientRect().right) + 'px').join(' | ') || 'yes'),
    h1: document.querySelectorAll('h1').length,
    small, touchSmall, unnamed, tables,
  };
}"""


def seed():
    seed_users()
    sql("insert into public.radar_config(key, value) values ('settings', '{\"title\":\"Tech Radar\"}'::jsonb) "
        "on conflict (key) do nothing")
    cats = [{"id": "techniques", "name": "Techniques"}, {"id": "platforms", "name": "Platforms"},
            {"id": "tools", "name": "Tools"}, {"id": "languages", "name": "Languages & Frameworks"}]
    sql("insert into public.radar_config(key, value) values ('categories', "
        f"'{json.dumps(cats)}'::jsonb) on conflict (key) do nothing")
    for item_id, name, quad, ring, sec, lic, review in ITEMS:
        data = {"id": item_id, "name": name, "quadrant": quad, "ring": ring, "securityStatus": sec,
                "license": lic, "nextReviewDate": review, "techChampion": "QA Owner — Architect",
                "description": f"{name} is used for UI quality checks.", "tags": ["qa"]}
        sql("insert into public.radar_items(id, data) values ("
            f"'{item_id}', '{json.dumps(data)}'::jsonb) on conflict (id) do update set data = excluded.data")
    # Rows the layout options draw: a waiting request, committee members, a target and a meeting.
    viewer = USERS["viewer"].id
    sql("SET session_replication_role = replica; "
        "insert into public.technology_requests(id, user_id, kind, payload) values "
        f"('0a7e0000-0000-4000-8000-00000000a001', '{viewer}', 'add', "
        "'{\"name\":\"QA Kafka\",\"requesterName\":\"QA Viewer\",\"reason\":\"UI quality\"}'::jsonb) "
        "on conflict (id) do nothing; "
        "insert into public.gov_members(id, name, role) values "
        "('0a7e0000-0000-4000-8000-00000000b001', 'QA Chair', 'chair'), "
        "('0a7e0000-0000-4000-8000-00000000b002', 'QA Member', 'member') on conflict (id) do nothing; "
        "insert into public.gov_targets(id, period, title, metric, target, manual_value) values "
        "('0a7e0000-0000-4000-8000-00000000c001', "
        "extract(year from now())::int || '-Q' || extract(quarter from now())::int, "
        "'QA decide quickly', 'manual', 100, 60) on conflict (id) do nothing; "
        "insert into public.gov_meetings(id, title, scheduled_at, stage) values "
        f"('{QA_MEETING}', 'QA board', now(), 'minutes') on conflict (id) do nothing; "
        # A closed (rejected) request for the requests regression checks below.
        "insert into public.technology_requests(id, user_id, kind, status, decided_at, payload) values "
        f"('{QA_REJECTED}', '{viewer}', 'add', 'rejected', now() - interval '2 days', "
        "'{\"name\":\"QA Pulsar\",\"requesterName\":\"QA Viewer\",\"reason\":\"UI quality\"}'::jsonb) "
        "on conflict (id) do nothing; "
        "SET session_replication_role = origin;")


QA_REJECTED = "0a7e0000-0000-4000-8000-00000000a002"

REQUEST_STATE = """() => {
  const tabs = [...document.querySelectorAll('[role=tab]')];
  const vw = document.documentElement.clientWidth;
  const panel = document.querySelector('[role=tabpanel]');
  return {
    selected: tabs.filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.textContent.trim()),
    offscreen: tabs.filter((t) => { const b = t.getBoundingClientRect(); return b.right > vw + 1 || b.left < -1; })
      .map((t) => t.textContent.trim()),
    panel: panel ? panel.innerText.length : 0,
    text: document.querySelector('main') ? document.querySelector('main').innerText : '',
  };
}"""


async def settle(page, selector):
    """Wait up to 45 s for `selector` on a slow machine; a missing one is reported by the checks."""
    try:
        await page.wait_for_selector(selector, state="attached", timeout=45000)
    except Exception:
        pass
    await page.wait_for_timeout(1000)


async def settings_tab_back(page, variant):
    """Back after switching a Settings tab returns to the previous tab, not out of Settings
    (tab switches replaced the history entry until 3 Dec 2026)."""
    try:
        await go(page, "/manage?section=site-look&tab=identity")
        await settle(page, "[role=tab]")
        await page.get_by_role("tab", name="Themes & style", exact=True).click()
        await page.wait_for_url("**tab=look**", timeout=45000)
        await page.go_back()
        await page.wait_for_url("**section=site-look**tab=identity**", timeout=45000)
        await page.get_by_role("tab", name="Name, logo & About", selected=True).wait_for(timeout=45000)
        return []
    except Exception as e:
        return [f"{variant} Settings tab Back: did not return to the previous tab ({str(e)[:120]})"]


async def request_checks(page, variant):
    """Regressions found on the live Requests pages (29 Nov 2026)."""
    issues = []
    # An unknown ?tab= (old links used tab=queue) must open a real tab, not a blank panel.
    await go(page, "/requests?tab=queue")
    try:
        await page.wait_for_function(
            "() => (document.querySelector('[role=tabpanel]')?.innerText.length ?? 0) >= 20", timeout=45000)
    except Exception:
        pass
    await page.wait_for_timeout(1000)
    s = await page.evaluate(REQUEST_STATE)
    if len(s["selected"]) != 1 or s["panel"] < 20:
        issues.append(f"/requests?tab=queue: selected {s['selected']}, panel text {s['panel']} chars;"
                      f" main: {s['text'][:160]!r}")
    # Every tab stays on screen (the tab bar wraps; nothing hidden behind a sideways scroll).
    if s["offscreen"]:
        issues.append(f"/requests tabs off screen: {s['offscreen']}")
    # A closed request states its outcome, not a percentage or a wait.
    await go(page, f"/requests/{QA_REJECTED}")
    await settle(page, "text=Closed: rejected")
    s = await page.evaluate(REQUEST_STATE)
    if "Closed: rejected" not in s["text"]:
        issues.append(f"/requests/{QA_REJECTED}: no 'Closed: rejected'; main: {s['text'][:240]!r}")
    if "of the way" in s["text"] or re.search(r"Waiting \d+ days?", s["text"]):
        issues.append(f"/requests/{QA_REJECTED}: closed request shows progress or waiting time")
    print(f"{variant:14} {'requests regressions':52} {'OK' if not issues else str(len(issues)) + ' issue(s)'}", flush=True)
    for i in issues:
        print(f"{'':16}- {i}", flush=True)
    return [f"{variant} {i}" for i in issues]


VARIANTS = [
    ("desktop-light", (1440, 900), "light", None),
    ("desktop-dark", (1440, 900), "dark", 8),
    # 1024 px is where the full top-bar menu first appears; it once overflowed there (30 Nov 2026).
    ("laptop", (1024, 768), "light", 8),
    ("phone", (375, 812), "light", None),
]
# Layout options and the Requests regressions change shared settings, so they run one view at a time.
FULL = ("desktop-light", "phone")


CODE_MAP = "/manage?section=health&tab=code-map"


async def code_map_checks(page, variant):
    """The component map really loads through the admin server function (an error notice would
    still pass the page checks), search finds a file, and picking it shows its change impact."""
    issues = []
    shots = Path(os.environ.get("TMPDIR") or os.environ.get("TEMP") or "/tmp") / "ui-gate-code-map"
    shots.mkdir(parents=True, exist_ok=True)
    await go(page, CODE_MAP)
    try:
        await page.get_by_role("heading", name="Files and change impact").wait_for(timeout=60000)
    except Exception:
        alert = await page.locator("main [role=alert]").all_inner_texts()
        return [f"{variant} component map: did not load ({'; '.join(alert) or 'no content'})"]
    await page.get_by_label("Find a file, page, server function or table").fill("manage-sections")
    await page.get_by_role("button", name="lib/manage-sections.ts").first.click()
    await page.wait_for_timeout(500)
    main = await page.locator("main").inner_text()
    if "src/lib/manage-sections.ts" not in main:
        issues.append("picking a search match did not select it")
    if not re.search(r"A change to this file can affect \d+ files and \d+ routes", main):
        issues.append("no change-impact summary")
    focused = await page.evaluate("() => document.activeElement && document.activeElement.textContent")
    if "Files and change impact" not in (focused or ""):
        issues.append(f"focus did not move to the file card heading ({(focused or '')[:40]!r})")
    if await page.locator("main [role=alert]").count():
        issues.append("an alert is shown")
    await page.screenshot(path=str(shots / f"{variant}.png"), full_page=True)
    # Every view of the Views card renders (picture or HTML view) and passes the page checks.
    views = await page.get_by_label("View", exact=True).evaluate(
        "s => [...s.options].map(o => o.value)")
    if len(views) < 8:
        issues.append(f"view menu has {len(views)} views")
    for v in views:
        await page.get_by_label("View", exact=True).select_option(v)
        shape = {"matrix": "table:has(caption:text('Number of imports'))",
                 "tree": "[data-code-map-tree] details"}.get(v, f"svg[data-code-map-picture={v}]")
        try:
            await page.locator(shape).first.wait_for(state="attached", timeout=15000)
        except Exception:
            issues.append(f"view {v} did not render")
            continue
        try:
            res = await run_check(page)
        except asyncio.TimeoutError:
            issues.append(f"view {v}: page did not answer within {CHECK_SECONDS} s")
            continue
        issues += [f"view {v}: axe: {a}" for a in res["axe"]]
        if res["hscroll"]:
            issues.append(f"view {v}: page scrolls sideways: {res['hscroll']}")
        issues += [f"view {v}: target under 24px: {t}" for t in res["small"]]
        issues += [f"view {v}: touch target under 44px: {t}" for t in res["touchSmall"]]
        issues += [f"view {v}: control without a name: {u}" for u in res["unnamed"]]
        if v in ("graph", "treemap", "bundle"):
            await page.screenshot(path=str(shots / f"{variant}-{v}.png"), full_page=True)
    print(f"{variant:14} {CODE_MAP + ' [content]':52} {'OK' if not issues else str(len(issues)) + ' issue(s)'}",
          flush=True)
    return [f"{variant} component map: {i}" for i in issues]


async def new_page(browser, backend, size, theme):
    # bypass_csp only lets this test inject axe; the app itself still sends its strict CSP.
    # Phone-sized views are touch screens, so touch-only rules (44px targets) apply and are checked.
    phone = size[0] < 640
    ctx = await browser.new_context(bypass_csp=True, viewport={"width": size[0], "height": size[1]},
                                    reduced_motion="reduce", has_touch=phone, is_mobile=phone)
    # The dev server compiles each page on its first visit; slow machines need more than 20 s.
    ctx.set_default_timeout(45000)
    await ctx.add_init_script(
        f"try{{localStorage.setItem('radar-night-mode-v1','{theme}');"
        "localStorage.setItem('e20e-radar-tour-v1','done')}catch(e){}")
    await ctx.route("**/*", backend.handle)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:160]))
    await sign_in(page, USERS["admin"])
    return ctx, page, errors


async def close(ctx):
    # Requests still in flight when the window closes must not crash the run.
    await ctx.unroute_all(behavior="ignoreErrors")
    await ctx.close()


# A page stuck in a script loop never answers page.evaluate, which has no time limit; one did
# for an hour on 2 Dec 2026 and the whole gate hung without saying where.
CHECK_SECONDS = 120


def note_progress(line):
    # UI_GATE_PROGRESS=<file>: the page about to be checked, written at once (the test runner
    # shows the gate's own output only when it ends).
    target = os.environ.get("UI_GATE_PROGRESS")
    if target:
        with open(target, "a", encoding="utf-8") as f:
            f.write(line + "\n")


async def run_check(page):
    await asyncio.wait_for(page.add_script_tag(content=AXE), CHECK_SECONDS)
    return await asyncio.wait_for(page.evaluate(CHECK), CHECK_SECONDS)


async def check_runs(page, errors, variant, runs):
    problems = []
    for name, path, layout in runs:
        errors.clear()
        where = f"{path} [{name}]" if layout else path
        note_progress(f"{variant} {where}")
        if layout:
            set_layout(*layout)
        await go(page, path)
        # Lazily loaded pages render their heading after the first paint; on a loaded
        # machine that can take seconds. Wait for it (the count is still checked below).
        await settle(page, "h1")
        try:
            res = await run_check(page)
        except asyncio.TimeoutError:
            issue = f"page did not answer within {CHECK_SECONDS} s (busy script?)"
            problems.append(f"{variant} {where}: {issue}")
            print(f"{variant:14} {where:52} 1 issue(s)\n{'':16}- {issue}", flush=True)
            note_progress(f"  {issue}")
            if layout:
                set_layout(layout[0], "classic")
            continue
        if res["h1"] != 1:
            # A loaded machine can be between a loading screen and the page; look once more
            # before reporting (a page that really has no single h1 still fails).
            try:
                await page.wait_for_function("() => document.querySelectorAll('h1').length === 1",
                                             timeout=30000)
            except Exception:
                pass
            res = await asyncio.wait_for(page.evaluate(CHECK), CHECK_SECONDS)
        issues = [f"axe: {a}" for a in res["axe"]]
        if res["hscroll"]:
            issues.append(f"page scrolls sideways: {res['hscroll']}")
        if res["h1"] != 1:
            issues.append(f"{res['h1']} h1 elements (expected 1)")
        issues += [f"target under 24px: {s}" for s in res["small"]]
        issues += [f"touch target under 44px: {s}" for s in res["touchSmall"]]
        issues += [f"control without a name: {u}" for u in res["unnamed"]]
        issues += [f"phone table not shown as cards: {t}" for t in res["tables"]]
        issues += [f"page error: {e}" for e in errors]
        problems += [f"{variant} {where}: {i}" for i in issues]
        print(f"{variant:14} {where:52} {'OK' if not issues else str(len(issues)) + ' issue(s)'}", flush=True)
        for i in issues:
            print(f"{'':16}- {i}", flush=True)
        if layout:
            set_layout(layout[0], "classic")
    return problems


async def main():
    # Local re-runs only (both default to everything):
    #   UI_GATE_ONLY=/manage           pages whose URL contains this text ("=/manage": exactly)
    #   UI_GATE_VARIANTS=phone,laptop  views to check
    only = os.environ.get("UI_GATE_ONLY", "")
    wanted = [v for v in os.environ.get("UI_GATE_VARIANTS", "").split(",") if v]
    variants = [v for v in VARIANTS if not wanted or v[0] in wanted]
    # A leading "=" asks for that exact address ("=/manage" is only the Settings home).
    match = (lambda u: u == only[1:]) if only.startswith("=") else (lambda u: only in u)
    pages = [pg for pg in PAGES if match(pg[1])]
    layouts = [lt for lt in LAYOUTS if match(lt[2])]

    def allowed(variant, path):
        return variant != "phone" or path.split("?", 1)[0] != "/manage"

    if not any(allowed(variant, path) for variant, _, _, limit in variants for _, path in pages[:limit]):
        sys.exit(f"Nothing to check (UI_GATE_ONLY={only!r}, UI_GATE_VARIANTS={wanted!r})")
    print(f"Checking {len(pages)} pages, {len(layouts)} layout pages in: "
          f"{', '.join(v[0] for v in variants)}", flush=True)
    seed()
    backend = FakeBackend()
    backend.serve()
    problems = []
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        # Cold dev server: the first signed-in page compiles most of the app. Give it time once
        # here so the per-page 45 s limits measure pages, not the first compile.
        ctx, page, _ = await new_page(browser, backend, (1440, 900), "light")
        await page.goto(APP + "/", wait_until="domcontentloaded", timeout=300000)
        try:
            await page.wait_for_selector("h1", state="attached", timeout=300000)
        except Exception:
            pass
        await close(ctx)

        # Plain pages: the views run side by side, each in its own window (1 Dec 2026: one
        # after another took over two hours on a slow Windows machine).
        async def plain(variant, size, theme, limit):
            runs = [(name, path, None) for name, path in pages[:limit] if allowed(variant, path)]
            if not runs:
                return []
            ctx, page, errors = await new_page(browser, backend, size, theme)
            try:
                return await check_runs(page, errors, variant, runs)
            finally:
                await close(ctx)

        for found in await asyncio.gather(*(plain(*v) for v in variants)):
            problems += found

        for variant, size, theme, _ in variants:
            if variant not in FULL:
                continue
            ctx, page, errors = await new_page(browser, backend, size, theme)
            try:
                runs = [(f"{k}={v}", path, (k, v)) for k, v, path in layouts if allowed(variant, path)]
                problems += await check_runs(page, errors, variant, runs)
                if allowed(variant, "/manage") and (not only or match("/manage?section=site-look")):
                    problems += await settings_tab_back(page, variant)
                if allowed(variant, CODE_MAP) and (not only or match(CODE_MAP)):
                    problems += await code_map_checks(page, variant)
                if not only or match("/requests"):
                    errors.clear()
                    problems += await request_checks(page, variant)
                    problems += [f"{variant} requests regressions: page error: {e}" for e in errors]
            finally:
                await close(ctx)
        await browser.close()
    if problems:
        print("\n".join(problems))
        sys.exit(1)
    print("UI quality gate passed")


if __name__ == "__main__":
    asyncio.run(main())
